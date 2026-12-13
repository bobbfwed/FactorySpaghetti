// The start menu's backdrop: real games played by bots on the 3D table behind the start menu and
// the lobby, the camera drifting slowly after the play (beside the menu's column on a desktop; each
// clip opens with Mine 1 at that place), one short clip after another with a fade to
// black between them (the reel, ./reel.ts, prepares each clip in slices while the page stays
// responsive). No rules here: each move is drawn with the table's own transition plan. No sound.
//
// DOM-free and clock-free, so it is tested with a fake table and a fake clock; backdropMount.ts
// wires it to the page (the layer behind the screens, the shared table, the browser's clock).
//
//   loading   the table is borrowed and the first clip prepared in idle time; until then (and for
//             good if the table cannot be made) the menu looks as it always did
//   playing   moves at normal speed, a rest after each move that showed something; after about
//             CLIP_MS the clip ends at the next start of a turn (HARD_MS at most, or the game's end)
//   switching fade to black, the next clip's opening position, fade back in
//   still     animation Off (or a device too slow to keep up): one position, nothing moves
//   paused    the tab hidden, the guide or the introduction open, or another screen: nothing runs
//
// When a game starts from the menu or the lobby, the game screen asks handOver() for the board on
// screen: with it, the game's setup clears that board away around Mine 1 (stage.ts clearFirst).

import type { GameState } from '../../engine/state';
import type { AnimSpeed } from '../../table/playback';
import type { AnimStep } from '../../table/transition';
import type { Target } from '../../table/types';
import type { TableEvent } from '../../session/room';
import type { Show, ShowPrep, ShowSpec } from './reel';

/** All the backdrop's numbers (ms and CSS px). */
export const BACKDROP = {
  /** A clip plays at least this long, then ends at the next start of a turn. */
  clipMs: 35_000,
  /** ... and at most this long (if the next clip is ready). */
  hardMs: 60_000,
  /** Rest after a move that showed something. */
  restMs: 1000,
  /** The board fades to black (and back in) this long. */
  fadeMs: 350,
  /** The board layer fades in this long when it first shows (and is not handed to a game before). */
  showMs: 600,
  /** The first board fades in this long before the first move. */
  firstMs: 900,
  /** Work slices of the clip preparation. */
  sliceMs: 6,
  /** Average time between frames while moves animate above which the device counts as too slow. */
  slowFrameMs: 40,
  /** ... measured over at least this many frames. */
  minFrames: 40,
  /** After leaving the menu or lobby, the board can be handed to a game this long; then the table is given back. */
  graceMs: 4000,
  /** One board space across its flats: on a phone, and on a screen at least WIDE_PX wide. */
  phoneSpacePx: 78,
  wideSpacePx: 135,
  widePx: 900,
  /** The camera follows the play: the middle of the focuses of this many last moves that showed something... */
  followMoves: 3,
  /** ... approached smoothly over about this long (a critically damped follow)... */
  followSmoothMs: 2500,
  /** ... never faster than this on the screen (CSS px a second)... */
  followMaxPx: 120,
  /** ... and not at all while the aim is closer than this to its place on the screen (CSS px). */
  followDeadPx: 40,
  /** A side of the screen beside the menu's (or lobby's) column this wide or wider shows the play (CSS px); else the middle of the screen does. */
  sideMinPx: 220,
  /** Give up for the visit after this many clips the reel could not make. */
  maxErrors: 12,
};
export type BackdropConfig = typeof BACKDROP;

export const MINE_1: Target = { kind: 'piece', pieceId: 'mine-1' };

/** What the backdrop needs of the 3D table (a lease of the shared table, tableHost.ts). */
export interface BackdropTable {
  setGame(game: GameState | null): void;
  animateTo(game: GameState, steps: readonly AnimStep[], scale?: number): void;
  finishAnimation(): void;
  isAnimating(): boolean;
  onAnimationEnd(fn: () => void): () => void;
  onFrame(fn: () => void): () => void;
  pinView(opts: { at: Target | { x: number; y: number; z: number }; screen: { x: number; y: number }; pxPerSpace: number }): boolean;
  followView(opts: { at: Target | { x: number; y: number; z: number }; screen: { x: number; y: number }; smoothMs: number; maxSpeedPx: number; deadPx: number } | null): boolean;
  setAutoFrame(on: boolean): void;
  setCovered(on: boolean): void;
  setPortalMotion(on: boolean | null): void;
  resize(): void;
  screenPosition(of: Target): { x: number; y: number } | null;
  dispose(): void;
}

/** The page side: the layer behind the screens. */
export interface BackdropView {
  /** The board layer shows (with the menu's see-through look) or not (the menu as it always was). */
  showBoard(on: boolean): void;
  /** The black layer over the board fades in (on) or out over BACKDROP.fadeMs. */
  black(on: boolean): void;
  /** The canvas's size (CSS px). */
  size(): { w: number; h: number };
  /** Where the screen's column (the menu or the lobby) stands across the canvas (CSS px), or null. */
  column(): { left: number; right: number } | null;
}

/**
 * Where on the screen the play is shown (the "stage point"): beside the column (the menu's glass
 * column on a desktop) when a side at least `sideMinPx` wide is free - side `prefer` if it is, else
 * the other - in that side's middle; otherwise the middle of the screen. Half way down either way.
 */
export function stagePoint(size: { w: number; h: number }, column: { left: number; right: number } | null, prefer: 'left' | 'right', cfg: Pick<BackdropConfig, 'sideMinPx' | 'widePx'>): { x: number; y: number } {
  const { w, h } = size;
  const mid = { x: w / 2, y: h / 2 };
  if (!column || w < cfg.widePx) return mid;
  const left = Math.max(0, column.left), right = Math.max(0, w - column.right);
  const sides = { left: left >= cfg.sideMinPx ? { x: left / 2, y: h / 2 } : null, right: right >= cfg.sideMinPx ? { x: w - right / 2, y: h / 2 } : null };
  return sides[prefer] ?? sides[prefer === 'left' ? 'right' : 'left'] ?? mid;
}

export interface BackdropClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  /** Run `fn` when the page is idle (or soon); returns the way to cancel. */
  idle(fn: () => void): () => void;
}

export interface ReelApi {
  createSpecPicker(seed: number): () => ShowSpec;
  prepareShow(spec: ShowSpec): ShowPrep;
}

export interface BackdropDeps {
  clock: BackdropClock;
  view: BackdropView;
  /** Borrow the shared table (null: someone else got it first). Rejects when there is no table. */
  borrow(onLost: () => void): Promise<BackdropTable | null>;
  loadReel(): Promise<ReelApi>;
  /** The table steps that draw a move (none: the move shows nothing). */
  plan(prev: GameState, next: GameState, events: readonly TableEvent[]): readonly AnimStep[];
  /** The player's Animation setting. */
  speed(): AnimSpeed;
  /** The player's "Moving Teleporter portals" setting. */
  portals(): boolean;
  /** Where on the board a move that shows something happens (table/focus.ts), or null. */
  focus(prev: GameState, next: GameState, steps: readonly AnimStep[]): { x: number; z: number } | null;
  seed: number;
}

interface Clip {
  show: Show;
  started: number;
  /** Time spent paused since `started`. */
  paused: number;
  pausedAt: number | null;
  moves: number;
  /** The last move made started a player's turn (a clean place to cut). */
  turnStart: boolean;
  /** No more moves (the game is over). */
  over: boolean;
  /** Frames drawn while moves animated, and the time between them. */
  frames: number;
  frameMs: number;
}

/** What a game screen gets from handOver(). */
export interface BackdropHandover {
  /** The position on the table, fully in view: the setup can clear it away. Null: nothing to keep (fade instead). */
  board: GameState | null;
}

/**
 * How a game screen opens (tableGameView.ts): 'keep' the board the menu showed when the game's
 * setup is about to play (the setup clears it away round Mine 1); 'fade' in from black any other
 * way from the menu or lobby; 'plain' (as before the backdrop) when the screen before was another
 * one, or with Animation Off after the menu.
 */
export function gameEntry(from: BackdropHandover | null, setupWillPlay: boolean, animationOff: boolean): 'keep' | 'fade' | 'plain' {
  if (from?.board && setupWillPlay) return 'keep';
  if (from && !animationOff) return 'fade';
  return 'plain';
}

export class BackdropPlayer {
  readonly cfg: BackdropConfig;
  private started = false;
  private active = false;
  private hidden = false;
  private covered = false;
  private failed = false;
  private table: BackdropTable | null = null;
  private borrowing = false;
  private offs: (() => void)[] = [];
  private reel: ReelApi | null = null;
  private reelLoading = false;
  private picker: (() => ShowSpec) | null = null;
  private prep: { spec: ShowSpec; prep: ShowPrep } | null = null;
  private ready: Show | null = null;
  private clip: Clip | null = null;
  private shown: GameState | null = null;
  private visible = false;
  /** When the board layer last started to show (it fades in over BACKDROP.showMs). */
  private visibleSince = 0;
  private fade: 'out' | 'in' | null = null;
  private animating = false;
  private lastFrameAt: number | null = null;
  private still: 'off' | 'slow' | null = null;
  private moveTimer: unknown = null;
  private fadeTimer: unknown = null;
  private releaseTimer: unknown = null;
  private cancelPrep: (() => void) | null = null;
  /** When the screen left the menu or lobby, and whether the board was fully in view then. */
  private left: { at: number; board: GameState | null } | null = null;
  /** Where the last few moves that showed something happened (the camera follows their middle). */
  private recent: { x: number; z: number }[] = [];
  /** For checks and reports. */
  readonly stats = {
    /** Clips shown: their spec, and the time they appeared. */
    clips: [] as { spec: ShowSpec; at: number }[],
    moves: 0,
    animated: 0,
    errors: 0,
    /** Fades to black between clips. */
    fades: 0,
    /** The first board fully drawn and showing (clock ms), or null. */
    boardAt: null as number | null,
    /** The longest stretch of backdrop work in one go (a slice of preparation or one bot move), ms. */
    longestBlockMs: 0,
    /** The same, by kind: slices of preparation and bot moves of a clip playing (ms; counts); putting a clip's opening position on the table. */
    blocks: { slices: 0, slicesOver40: 0, longestSlice: 0, moves: 0, movesOver40: 0, longestMove: 0, longestPut: 0 },
    /** Average time between frames over the last clip with enough frames (ms), or null. */
    frameMs: null as number | null,
  };

  constructor(private readonly deps: BackdropDeps, cfg?: Partial<BackdropConfig>) {
    this.cfg = { ...BACKDROP, ...cfg };
  }

  // ── What the page tells it ────────────────────────────────────────────────────────────────────

  /** Begin (after the menu's first paint). */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.sync();
  }

  /** The screen is the menu or the lobby. */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    const c = this.deps.clock;
    if (on) {
      this.left = null;
      if (this.releaseTimer !== null) { c.clearTimeout(this.releaseTimer); this.releaseTimer = null; }
      if (this.table && this.clip) {
        this.showBoard();
        this.pin();
      }
      this.sync();
      return;
    }
    // Only a board fully in view (not fading to black, not still fading in) can be handed to a game.
    const inView = this.table && this.visible && !this.fade && this.clip && c.now() - this.visibleSince >= this.cfg.showMs;
    this.left = { at: c.now(), board: inView ? this.shown : null };
    this.halt();
    this.unfollow();
    if (this.animating) { this.animating = false; this.table?.finishAnimation(); }
    if (this.visible) { this.deps.view.showBoard(false); this.visible = false; }
    // Not taken by a game in time (the text view, the replay's text mode...): give the table back.
    this.releaseTimer = c.setTimeout(() => { this.releaseTimer = null; this.giveBack(); }, this.cfg.graceMs);
  }

  setHidden(hidden: boolean): void { if (hidden !== this.hidden) { this.hidden = hidden; this.pauseChanged(); } }
  /** The guide or the introduction covers the screen. */
  setCovered(covered: boolean): void {
    if (covered === this.covered) return;
    this.covered = covered;
    this.table?.setCovered(covered);
    this.pauseChanged();
  }

  /**
   * The Teleporters' portals swirl as the player's setting says, but never on a still board
   * (nothing redraws while the menu shows a still picture).
   */
  portalsChanged(): void {
    this.table?.setPortalMotion(this.still ? false : this.deps.portals());
  }

  /** The window changed size or turned: the play back at its place on the screen, at the size for the new width. */
  resize(): void {
    if (!this.table) return;
    this.table.resize();
    this.pin();
    this.follow();
  }

  /** The screen changed between the menu and the lobby (another column): the play drifts to its new place. */
  layoutChanged(): void {
    this.follow();
  }

  /** Where the play is shown on the screen now (stagePoint; clips alternate between the sides). */
  stage(): { x: number; y: number } {
    const prefer = this.stats.clips.length % 2 === 1 ? 'left' : 'right';
    return stagePoint(this.deps.view.size(), this.deps.view.column(), prefer, this.cfg);
  }

  /** What the camera aims at: the middle of the last moves' focuses, or Mine 1 before any. */
  private aim(): Target | { x: number; y: number; z: number } {
    const c = this.recent;
    if (c.length === 0) return MINE_1;
    return { x: c.reduce((s, p) => s + p.x, 0) / c.length, y: 0, z: c.reduce((s, p) => s + p.z, 0) / c.length };
  }

  /** Drift slowly towards the aim (not in still mode, not while paused or away). */
  private follow(): void {
    const t = this.table;
    if (!t || !this.clip || this.still || !this.running() || this.fade) return;
    const c = this.cfg;
    t.followView({ at: this.aim(), screen: this.stage(), smoothMs: c.followSmoothMs, maxSpeedPx: c.followMaxPx, deadPx: c.followDeadPx });
  }

  private unfollow(): void {
    this.table?.followView(null);
  }

  /**
   * A game screen opens after the menu or lobby: the board on screen if it was fully in view
   * (the game's setup clears it away around Mine 1), else null (no board: the game fades in).
   * Null altogether when the screen before was not the menu or lobby. The backdrop stops here;
   * the game screen borrows the table next.
   */
  handOver(): BackdropHandover | null {
    const l = this.left;
    if (this.active || !l || this.deps.clock.now() - l.at > this.cfg.graceMs) return null;
    this.left = null;
    return { board: this.table ? l.board : null };
  }

  /** Where the camera aims (for checks): null for Mine 1 (no move has shown anything yet). */
  aimPoint(): { x: number; z: number } | null {
    const a = this.aim();
    return 'kind' in a ? null : { x: a.x, z: a.z };
  }

  /** Where Mine 1 is on the canvas (for checks). */
  mine(): { x: number; y: number } | null { return this.table?.screenPosition(MINE_1) ?? null; }
  /** What the backdrop is doing (for checks). */
  get phase(): 'off' | 'failed' | 'loading' | 'playing' | 'fading' | 'still' | 'paused' | 'away' {
    if (!this.started) return 'off';
    if (this.failed) return 'failed';
    if (!this.active) return 'away';
    if (!this.clip) return 'loading';
    if (this.fade) return 'fading';
    if (this.still) return 'still';
    if (this.paused()) return 'paused';
    return 'playing';
  }
  /** Why the board is still, if it is. */
  get stillReason(): 'off' | 'slow' | null { return this.still; }

  // ── The loop ──────────────────────────────────────────────────────────────────────────────────

  private showBoard(): void {
    this.deps.view.showBoard(true);
    this.visible = true;
    this.visibleSince = this.deps.clock.now();
  }

  private paused(): boolean { return this.hidden || this.covered; }
  private running(): boolean { return this.started && this.active && !this.failed && !this.paused(); }

  private sync(): void {
    if (!this.running()) return;
    if (!this.table) { this.borrow(); return; }
    if (!this.clip) {
      if (this.ready) this.present(); else this.prepare();
      return;
    }
    if (this.fade === 'out' && this.fadeTimer === null) { this.swap(); return; }
    if (this.fade === 'in' && this.fadeTimer === null) { this.fadedIn(); return; }
    if (this.fade || this.still) return;
    if (!this.ready) this.prepare();
    if (this.clip.over && this.ready) { this.endClip(); return; }
    if (this.moveTimer === null && !this.animating && !this.clip.over) this.schedule(this.cfg.restMs);
  }

  private pauseChanged(): void {
    const c = this.clip;
    const now = this.deps.clock.now();
    if (this.paused()) {
      this.halt();
      this.unfollow();
      this.lastFrameAt = null;
      if (c && c.pausedAt === null) c.pausedAt = now;
      return;
    }
    if (c && c.pausedAt !== null) { c.paused += now - c.pausedAt; c.pausedAt = null; }
    this.sync();
    this.follow();
  }

  /** Stop every timer (a fade in progress resumes from its next step). */
  private halt(): void {
    const c = this.deps.clock;
    if (this.moveTimer !== null) { c.clearTimeout(this.moveTimer); this.moveTimer = null; }
    if (this.fadeTimer !== null) { c.clearTimeout(this.fadeTimer); this.fadeTimer = null; }
    this.cancelPrep?.();
    this.cancelPrep = null;
  }

  private borrow(): void {
    if (this.borrowing) return;
    this.borrowing = true;
    this.deps.borrow(() => this.lost()).then((t) => {
      this.borrowing = false;
      // Someone else borrowed meanwhile (a game opened while the table loaded): if the menu is back
      // by now, ask again.
      if (!t) { if (this.active) this.sync(); return; }
      if (!this.active) { t.dispose(); return; }
      this.table = t;
      t.setAutoFrame(false);
      t.setCovered(this.covered);
      this.portalsChanged();
      this.offs = [
        t.onAnimationEnd(() => this.animationEnded()),
        t.onFrame(() => this.frameDrawn()),
      ];
      this.sync();
    }, () => {
      // No WebGL, or the models did not load: the menu stays as it always was, for this visit.
      this.borrowing = false;
      this.fail();
    });
  }

  /** Another screen took the table. */
  private lost(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.table = null;
    this.halt();
    this.clip = null;
    this.shown = null;
    this.animating = false;
    this.fade = null;
    if (this.visible) { this.deps.view.showBoard(false); this.visible = false; }
    this.deps.view.black(false);
  }

  private giveBack(): void {
    const t = this.table;
    this.lost();
    t?.dispose();
  }

  private fail(): void {
    this.failed = true;
    this.halt();
    if (this.visible) { this.deps.view.showBoard(false); this.visible = false; }
  }

  private block(ms: number, kind: 'slice' | 'move'): void {
    if (ms > this.stats.longestBlockMs) this.stats.longestBlockMs = ms;
    const b = this.stats.blocks;
    if (kind === 'slice') b.slices++; else b.moves++;
    if (ms > 40) { if (kind === 'slice') b.slicesOver40++; else b.movesOver40++; }
    if (kind === 'slice' && ms > b.longestSlice) b.longestSlice = ms;
    if (kind === 'move' && ms > b.longestMove) b.longestMove = ms;
  }

  // ── Preparing clips ───────────────────────────────────────────────────────────────────────────

  private prepare(): void {
    // A still board needs no next clip (only a first one).
    if (this.ready || this.cancelPrep || (this.still && this.clip)) return;
    if (!this.reel) {
      if (this.reelLoading) return;
      this.reelLoading = true;
      this.deps.loadReel().then((r) => {
        this.reel = r;
        this.picker = r.createSpecPicker(this.deps.seed);
        this.reelLoading = false;
        this.sync();
      }, () => { this.reelLoading = false; this.fail(); });
      return;
    }
    this.cancelPrep = this.deps.clock.idle(() => { this.cancelPrep = null; this.slice(); });
  }

  private slice(): void {
    if (!this.running() || this.ready || !this.reel || !this.picker) return;
    if (!this.prep) { const spec = this.picker(); this.prep = { spec, prep: this.reel.prepareShow(spec) }; }
    const c = this.deps.clock;
    const t0 = c.now();
    let show: Show | null = null;
    try {
      show = this.prep.prep.step(this.cfg.sliceMs);
    } catch {
      // The engine refused a move of this clip (a bug in a bot): on to another one.
      this.prep = null;
      this.stats.errors++;
      if (this.stats.errors >= this.cfg.maxErrors) { this.fail(); return; }
    }
    this.block(c.now() - t0, 'slice');
    if (show) {
      this.ready = show;
      this.prep = null;
      this.sync();
      return;
    }
    this.prepare();
  }

  // ── Showing clips ─────────────────────────────────────────────────────────────────────────────

  /** The aim (Mine 1 when a clip opens) put at once at its place on the screen, at the size for the width. */
  private pin(): void {
    const t = this.table;
    if (!t) return;
    const { w } = this.deps.view.size();
    t.followView(null);
    t.pinView({ at: this.aim(), screen: this.stage(), pxPerSpace: w >= this.cfg.widePx ? this.cfg.wideSpacePx : this.cfg.phoneSpacePx });
  }

  /** The ready clip's opening position on the table. */
  private put(): void {
    const t = this.table!;
    const show = this.ready!;
    this.ready = null;
    this.animating = false;
    const t0 = this.deps.clock.now();
    t.finishAnimation();
    // Emptied first, so the new position is drawn at once (no pieces dropping in).
    t.setGame(null);
    t.setGame(show.start);
    this.shown = show.start;
    // A new clip (on the other side of the column on a desktop) opens with Mine 1 at its place.
    this.stats.clips.push({ spec: show.spec, at: this.deps.clock.now() });
    this.recent = [];
    this.pin();
    const ms = this.deps.clock.now() - t0;
    if (ms > this.stats.blocks.longestPut) this.stats.blocks.longestPut = ms;
    this.clip = { show, started: this.deps.clock.now(), paused: 0, pausedAt: null, moves: 0, turnStart: true, over: false, frames: 0, frameMs: 0 };
    // The next clip is prepared in idle time while this one plays.
    this.prepare();
  }

  /** The first clip (or the first after coming back to the menu): the board fades in. */
  private present(): void {
    this.still = this.deps.speed() === 'off' ? 'off' : this.still === 'slow' ? 'slow' : null;
    this.portalsChanged();
    this.put();
    this.deps.view.black(false);
    this.showBoard();
    if (this.stats.boardAt === null) this.stats.boardAt = this.deps.clock.now();
    if (!this.still) this.schedule(this.cfg.firstMs);
  }

  /** The clip is over: fade to black. */
  private endClip(): void {
    const c = this.clip;
    if (!c || this.fade) return;
    if (c.frames >= this.cfg.minFrames) {
      this.stats.frameMs = c.frameMs / c.frames;
      // Too slow to animate well: the board stays as it is, still, for the rest of the visit.
      if (this.stats.frameMs > this.cfg.slowFrameMs) { this.still = 'slow'; this.portalsChanged(); this.unfollow(); return; }
    }
    this.halt();
    this.unfollow();
    this.fade = 'out';
    this.stats.fades++;
    this.deps.view.black(true);
    this.fadeTimer = this.deps.clock.setTimeout(() => { this.fadeTimer = null; if (this.running()) this.swap(); }, this.cfg.fadeMs);
  }

  /** Black: the next clip's opening position, then fade back in. */
  private swap(): void {
    if (!this.ready || !this.table) { this.sync(); return; }
    this.put();
    this.fade = 'in';
    this.deps.view.black(false);
    this.fadeTimer = this.deps.clock.setTimeout(() => { this.fadeTimer = null; if (this.running()) this.fadedIn(); }, this.cfg.fadeMs);
  }

  private fadedIn(): void {
    this.fade = null;
    this.sync();
  }

  private schedule(ms: number): void {
    const c = this.deps.clock;
    if (this.moveTimer !== null) c.clearTimeout(this.moveTimer);
    this.moveTimer = c.setTimeout(() => { this.moveTimer = null; this.step(); }, ms);
  }

  private elapsed(c: Clip): number {
    const now = this.deps.clock.now();
    return now - c.started - c.paused - (c.pausedAt !== null ? now - c.pausedAt : 0);
  }

  private step(): void {
    const c = this.clip;
    const t = this.table;
    if (!this.running() || !c || !t || this.still || this.fade || this.animating) return;
    const el = this.elapsed(c);
    if (this.ready && (el >= this.cfg.hardMs || (el >= this.cfg.clipMs && c.turnStart))) { this.endClip(); return; }
    const clock = this.deps.clock;
    const t0 = clock.now();
    let m = null;
    try { m = c.show.next(); } catch { this.stats.errors++; m = null; }
    this.block(clock.now() - t0, 'move');
    if (!m) {
      // The game is over (or a move failed): the final position stays until the next clip is ready.
      c.over = true;
      if (this.ready) this.endClip(); else this.prepare();
      return;
    }
    c.moves++;
    c.turnStart = m.turnStart;
    this.stats.moves++;
    this.shown = m.next;
    let steps: readonly AnimStep[] = [];
    try { steps = this.deps.plan(m.prev, m.next, m.events); } catch { steps = []; }
    if (steps.length === 0) {
      // A move that shows nothing on the table: the next follows at once.
      t.setGame(m.next);
      this.schedule(0);
      return;
    }
    this.stats.animated++;
    this.animating = true;
    this.lastFrameAt = null;
    t.animateTo(m.next, steps, 1);
    // The camera drifts after the play: towards the middle of where the last few moves happened.
    let f: { x: number; z: number } | null = null;
    try { f = this.deps.focus(m.prev, m.next, steps); } catch { f = null; }
    if (f) {
      this.recent = [...this.recent, f].slice(-this.cfg.followMoves);
      this.follow();
    }
    if (!t.isAnimating()) { this.animating = false; this.schedule(this.cfg.restMs); }
  }

  private animationEnded(): void {
    if (!this.animating) return;
    this.animating = false;
    this.lastFrameAt = null;
    if (this.running()) this.schedule(this.cfg.restMs);
  }

  private frameDrawn(): void {
    if (!this.animating) return;
    const now = this.deps.clock.now();
    const c = this.clip;
    if (c && this.lastFrameAt !== null) { c.frames++; c.frameMs += now - this.lastFrameAt; }
    this.lastFrameAt = now;
  }
}
