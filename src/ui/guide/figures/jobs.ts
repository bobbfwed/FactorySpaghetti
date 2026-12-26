// What a 3D picture asks the renderer for, and the shared cache that renders each picture once.
// Pure (no DOM, no Three.js): the renderer is injected, so the tests use a fake one.

import type { CalloutAt, FigColor, FigIcon, FigModel, SceneSpec } from './types';
import type { GameState } from '../../../engine/state';
import type { AnimStep } from '../../../table/transition';
import type { Ghost, Target } from '../../../table/types';
import type { PlayLayout } from './play';
import { UNSAID_THEME, type ThemeId } from '../../../themes';

/** A 3D picture to draw: one model, or a staged scene. Sizes are CSS pixels. */
export type FigureJob =
  | { readonly t: 'model'; readonly model: FigModel; readonly color?: FigColor; readonly numeral?: number; readonly yaw?: number; readonly orElse?: SceneSpec; readonly w: number; readonly h: number }
  | { readonly t: 'scene'; readonly scene: SceneSpec; readonly marks?: readonly CalloutAt[]; readonly w: number; readonly h: number };

/** A drawn picture: an image address and where each marker sits (fractions of width and height). */
export interface Rendered {
  readonly url: string;
  /** The look it was drawn in (missing: the one asked for): another one stands in for a look that cannot be had. */
  readonly look?: ThemeId;
  readonly marks: readonly { readonly x: number; readonly y: number }[];
}

/** How an animated example looks for its whole length: colours, camera frame, what stands beside the board. */
export interface PlayLook {
  /** CSS colour per player number. */
  readonly colors: readonly string[];
  readonly layout: PlayLayout;
  /** Size of the picture in CSS pixels (drawn at up to twice that in device pixels). */
  readonly w: number;
  readonly h: number;
}

/** What glows and what is previewed at a still moment. */
export interface PlayOverlay {
  readonly glow?: readonly Target[];
  readonly glowColor?: string;
  readonly ghost?: Ghost | null;
  /** A belt route being tried (table/preview.ts), in glowColor. */
  readonly route?: readonly { readonly pieceId: string; readonly from: number; readonly to: number }[];
}

/** Where a Control Module is on the picture: its middle, its width and its height as seen, and how wide a millimetre is there (all in picture widths, but `y` and `h` in heights). */
export interface ModuleOnPicture { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly mm: number }

/**
 * A live view for the animated examples in one look, drawn by the table's renderer with the game's
 * own TableScene and Animator. One example uses it at a time.
 */
export interface PlayView {
  /** False once it has been let go (the guide closed or sat idle, or the graphics context was lost): ask again. */
  readonly alive: boolean;
  /** Switch to an example's look (colours, frame); the next show starts it afresh. */
  use(look: PlayLook): void;
  /** Show `game` at once. `settle`: pieces may still settle (a piece turning face up on its pile). */
  show(game: GameState, overlay: PlayOverlay, now: number, settle?: boolean): void;
  /** Play the game's animation of one move from the state shown to `next` (steps from planTransition). */
  animate(next: GameState, steps: readonly AnimStep[], scale: number, now: number): void;
  /** Draw the moment `now` into `out` (sized to the picture). True while something still moves. */
  draw(now: number, out: CanvasRenderingContext2D): boolean;
  /** Where a marker or a table target is on the picture, as fractions of its width and height. */
  where(at: CalloutAt | Target, game: GameState): { x: number; y: number } | null;
  /** Where the look draws a building's first Control Module (or would, were it there). */
  module(pieceId: string, game: GameState): ModuleOnPicture | null;
  /** Device pixels per CSS pixel the view draws at. */
  readonly ratio: number;
}

/** Draws pictures. Returns null when it cannot (no WebGL, a model missing or failing to load). */
export interface FigureRenderer {
  /** `drawn`: called when the next picture may be drawn already, while this one is still being read back and packed. */
  render(job: FigureJob, look: ThemeId, drawn?: () => void): Promise<Rendered | null>;
  /** The live view for animated examples in a look, with everything ready that these states show (null when 3D cannot be drawn). */
  stage?(look: ThemeId, states: readonly GameState[], colors: readonly string[]): Promise<PlayView | null>;
  dispose(): void;
}

/** Line-up pictures: 4:3, a Mine twice as wide. Scenes: up to the page width. */
export const ITEM_W = 150;
export const ITEM_H = 112;
/** How much larger a 'big' line-up picture is drawn than a normal one. */
export const BIG_SCALE = 1.5;
export const SCENE_W = 680;

export function jobKey(job: FigureJob): string {
  return JSON.stringify(job);
}

/** The interface icon that stands in for a model when its picture cannot be drawn. */
export function modelIcon(model: FigModel): FigIcon | undefined {
  switch (model) {
    case 'ore': return 'ore';
    case 'plate': return 'plate';
    case 'sphere': return 'sphere';
    case 'tesseract': return 'tess';
    case 'power-token': return 'power';
    case 'mine-1': case 'mine-2': case 'mine-3': return 'mine';
    case 'belt': return 'belt';
    case 'teleporter': return 'teleporter';
    case 'meeple': return 'meeple';
    default: return undefined;
  }
}

/**
 * How a model picture is drawn, given the models listed in public/models/manifest.json: the model
 * itself, its stand-in scene (for a model not in the manifest), or nothing (the
 * picture then shows its icon).
 */
export function modelPlan(job: Extract<FigureJob, { t: 'model' }>, available: ReadonlySet<string>): 'model' | 'orElse' | 'none' {
  if (available.has(job.model)) return 'model';
  return job.orElse ? 'orElse' : 'none';
}

/** A picture asked for. `dropped`: the guide closed before it was there. */
interface Entry { readonly done: Map<string, Promise<Rendered | null>>; readonly key: string; dropped: boolean }

/** The pictures of so many looks are kept (the guide's and the introduction's), besides the 3D-printed one's. */
export const LOOKS_KEPT = 2;

export interface CacheOptions {
  /** Lets go of a picture (its address is not used any more). */
  readonly revoke?: (url: string) => void;
  /** Dispose the renderer after this long without a picture to draw (ms). */
  readonly idleMs?: number;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (t: unknown) => void;
}

/**
 * Renders each picture once per session and look, one at a time, with one renderer made on demand and
 * disposed after a quiet spell or when the guide closes. A failure is null (the picture then shows its
 * fallback) and is never thrown. It is remembered until the guide closes and then asked for again, as is
 * a picture in which another look stands in. Pictures still waiting when the guide closes are not drawn.
 */
export class FigureCache {
  /** By look (the one asked for last comes last), then by picture. */
  private readonly done = new Map<ThemeId, Map<string, Promise<Rendered | null>>>();
  private renderer: Promise<FigureRenderer | null> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private pending = 0;
  private holds = 0;
  private timer: unknown = null;
  private readonly idleMs: number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (t: unknown) => void;
  private readonly revoke: (url: string) => void;
  /** How many pictures have been drawn (for tests and checks). */
  renders = 0;

  constructor(private readonly make: () => Promise<FigureRenderer | null>, opts: CacheOptions = {}) {
    this.idleMs = opts.idleMs ?? 20000;
    this.setTimer = opts.setTimer ?? ((fn, ms): unknown => setTimeout(fn, ms));
    this.clearTimer = opts.clearTimer ?? ((t): void => clearTimeout(t as ReturnType<typeof setTimeout>));
    this.revoke = opts.revoke ?? ((url): void => URL.revokeObjectURL(url));
  }

  /** The pictures of a look; those of the look not asked for the longest go. The 3D-printed one's stay (ui/game/placePreview.ts keeps their addresses). */
  private of(look: ThemeId): Map<string, Promise<Rendered | null>> {
    const mine = this.done.get(look) ?? new Map<string, Promise<Rendered | null>>();
    this.done.delete(look);
    this.done.set(look, mine);
    const others = [...this.done.keys()].filter(l => l !== UNSAID_THEME);
    for (const old of others.slice(0, Math.max(0, others.length - LOOKS_KEPT))) {
      for (const p of this.done.get(old)!.values()) void p.then(r => { if (r) this.revoke(r.url); });
      this.done.delete(old);
    }
    return mine;
  }

  /**
   * The picture for a job in a look: drawn the first time, from memory after that. Without a look it is
   * the game screen's own (placePreview.ts: a 3D-printed piece), which the guide's closing leaves alone.
   */
  get(job: FigureJob, asked?: ThemeId): Promise<Rendered | null> {
    const look = asked ?? UNSAID_THEME, key = jobKey(job), done = this.of(look);
    const hit = done.get(key);
    if (hit) return hit;
    const entry: Entry = { done, key, dropped: false };
    if (asked !== undefined) this.under.add(entry);
    this.pending++;
    this.stopIdle();
    let next: () => void = () => undefined;
    const drawn = new Promise<void>(resolve => { next = resolve; });
    const p = this.queue.then(() => this.draw(job, look, next, entry)).catch(() => null).then((r) => {
      this.under.delete(entry);
      if (entry.dropped) { if (r) this.revoke(r.url); return null; }
      // Failed, or not in the look asked for: only until the guide closes.
      if (!r || (r.look && r.look !== look)) this.passing.push({ ...entry, url: r?.url ?? null });
      return r;
    }).finally(() => {
      next();
      this.pending--;
      if (this.pending === 0) this.startIdle();
    });
    this.queue = this.queue.then(() => drawn);
    done.set(key, p);
    return p;
  }
  /** The guide's and the introduction's pictures waiting or being drawn now. */
  private readonly under = new Set<Entry>();
  /** What is not kept when the guide closes. */
  private passing: (Entry & { readonly url: string | null })[] = [];

  /** Already drawn (or failed), without drawing. */
  peek(job: FigureJob, look: ThemeId = UNSAID_THEME): Promise<Rendered | null> | undefined {
    return this.done.get(look)?.get(jobKey(job));
  }

  /**
   * The live view for animated examples in a look, from the same renderer (made on demand), ready for
   * these states. Null when 3D cannot be drawn. Never throws. Starts the quiet-spell countdown
   * unless something holds it.
   */
  async view(look: ThemeId = UNSAID_THEME, states: readonly GameState[] = [], colors: readonly string[] = []): Promise<PlayView | null> {
    this.stopIdle();
    try {
      this.renderer ??= this.make().catch(() => null);
      const r = await this.renderer;
      return r?.stage ? await r.stage(look, states, colors) : null;
    } catch {
      return null;
    } finally {
      if (this.pending === 0) this.startIdle();
    }
  }

  /** An example is playing: keep the renderer until unhold(). */
  hold(): void {
    this.holds++;
    this.stopIdle();
  }

  unhold(): void {
    this.holds = Math.max(0, this.holds - 1);
    if (this.holds === 0 && this.pending === 0) this.startIdle();
  }

  private async draw(job: FigureJob, look: ThemeId, drawn: () => void, entry: Entry): Promise<Rendered | null> {
    // The guide closed while it waited: no renderer is made for it any more.
    if (entry.dropped) return null;
    this.renderer ??= this.make().catch(() => null);
    const r = await this.renderer;
    if (!r || entry.dropped) return null;
    const out = await r.render(job, look, drawn);
    if (out) this.renders++;
    return out;
  }

  private stopIdle(): void {
    if (this.timer !== null) { this.clearTimer(this.timer); this.timer = null; }
  }

  private startIdle(): void {
    this.stopIdle();
    if (this.holds > 0) return;
    this.timer = this.setTimer(() => { this.timer = null; this.release(); }, this.idleMs);
  }

  /** The guide has closed: what is still waiting is not drawn, and failures and stand-ins are not kept. */
  closed(): void {
    for (const e of this.under) { e.dropped = true; e.done.delete(e.key); }
    this.under.clear();
    for (const s of this.passing) { s.done.delete(s.key); if (s.url !== null) this.revoke(s.url); }
    this.passing = [];
    this.release();
  }

  /** Let go of the boards now (the guide closed or nothing was drawn for a while). Pictures stay cached. */
  release(): void {
    this.stopIdle();
    this.holds = 0;
    const r = this.renderer;
    this.renderer = null;
    if (!r) return;
    // Wait for the picture being drawn, if any, before disposing.
    const drop = (): void => { void r.then(x => x?.dispose()).catch(() => undefined); };
    void this.queue.then(drop, drop);
  }
}
