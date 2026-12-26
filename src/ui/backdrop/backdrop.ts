// The start menu's backdrop: real games played by bots on the 3D table behind the start menu and
// the lobby, the camera drifting slowly after the play (in the middle of the screen, behind the
// menu; each clip opens with Mine 1 there), one short clip after another with a fade to
// black between them (the reel, ./reel.ts, prepares each clip in slices while the page stays
// responsive). No rules here: each move is drawn with the table's own transition plan. No sound.
//
// DOM-free and clock-free, so it is tested with a fake table and a fake clock; backdropMount.ts
// wires it to the page (the layer behind the screens, the shared table, the browser's clock).
//
//   loading   the table is borrowed and the reel loaded, side by side; the visit's first clip opens
//             on a newly set-up game, made at once, so the board shows as soon as the table can draw
//             (with Animation Off the one still picture is a game under way, prepared in idle time
//             as the later clips are); until then (and for good if the table cannot be made) the
//             menu looks as it always did
//   revealing the board's first picture is put on the table and drawn out of sight; once the table
//             says it is fully drawn (whenDrawn), the board and the menu's see-through look fade in
//             together (showMs; quickShowMs with Animation Off or reduced motion)
//   playing  moves at normal speed, a rest after each move that showed something; after about
//             clipMs (startClipMs for the newly set-up game) the clip ends at the next start of a
//             turn, once the next clip is ready (hardMs at most, or the game's end)
//   switching fade to black, the next clip's opening position, fade back in
//   still     animation Off (or a device too slow to keep up): one position, nothing moves
//   looks     the board is drawn in each look of the board in turn (looks.ts), beginning with the look
//             of new games; the board first shows once that look is ready (lookWaitMs at most). The
//             change is a cross-fade of the picture (dissolve.ts) while the game goes on. In the lobby
//             and the solo set-up the look chosen there stays (setLook)
//   paused    the tab hidden, the guide or the introduction open, or another screen: nothing runs
//
// When a game starts from the menu or the lobby, the game screen asks handOver() for the board on
// screen: with it, and when it is drawn in the game's own look, the game's setup clears that board
// away around Mine 1 (stage.ts clearFirst).

import type { GameState } from '../../engine/state';
import type { AnimSpeed } from '../../table/playback';
import type { AnimStep } from '../../table/transition';
import type { Target } from '../../table/types';
import type { TableEvent } from '../../session/room';
import type { ThemeId } from '../../themes';
import { LookTurn } from './looks';
import type { Show, ShowPrep, ShowSpec } from './reel';

/** All the backdrop's numbers (ms and CSS px). */
export const BACKDROP = {
  /** A clip plays at least this long, then ends at the next start of a turn. */
  clipMs: 35_000,
  /** ... but a clip that opens on a newly set-up game (the visit's first) only this long, if the next clip is ready. */
  startClipMs: 12_000,
  /** ... and at most this long (if the next clip is ready). */
  hardMs: 60_000,
  /** Rest after a move that showed something. */
  restMs: 1000,
  /** The board fades to black (and back in) this long. */
  fadeMs: 350,
  /**
   * The board layer, and with it the menu's see-through look, fades in this long when it first shows
   * (and is not handed to a game before). The fade starts only once the board's first picture is
   * fully drawn (BackdropTable.whenDrawn), so nothing appears in one step.
   */
  showMs: 800,
  /** ... this long instead with Animation Off or the device's reduced-motion setting. */
  quickShowMs: 150,
  /** The longest wait for the first picture to be drawn: the board shows anyway after this (a safety net). */
  drawWaitMs: 3000,
  /** The first board fades in this long before the first move. */
  firstMs: 900,
  /** Work slices of the clip preparation. */
  sliceMs: 6,
  /** ... while no board shows (nothing animates yet): longer, but well under the 50 ms that would make the menu feel stuck. */
  quietSliceMs: 25,
  /** Average time between frames while moves animate above which the device counts as too slow. */
  slowFrameMs: 40,
  /** ... measured over at least this many frames. */
  minFrames: 40,
  /** After leaving the menu or lobby, the board can be handed to a game this long; then the table is given back. */
  graceMs: 4000,
  /** One board space across its flats on a phone (a screen narrower than widePx). */
  phoneSpacePx: 78,
  /** A screen at least this wide counts as wide: the size of a space follows the window (spacePx). */
  widePx: 900,
  /** On a wide screen about this many spaces fit down the window... */
  wideSpacesDown: 5,
  /** ... and about this many across it (the smaller size of the two counts)... */
  wideSpacesAcross: 7.5,
  /** ... but a space is never smaller than this (CSS px)... */
  wideSpaceMinPx: 150,
  /** ... nor larger than this (CSS px). */
  wideSpaceMaxPx: 300,
  /** The camera follows the play: the middle of the focuses of this many last moves that showed something... */
  followMoves: 3,
  /** ... approached smoothly over about this long (a critically damped follow)... */
  followSmoothMs: 2500,
  /** ... never faster than this on the screen (CSS px a second)... */
  followMaxPx: 120,
  /** ... and not at all while the aim is closer than this to its place on the screen (CSS px). */
  followDeadPx: 40,
  /** A look of the board stays this long before the next one is got ready (which takes a second or two more). */
  lookMs: 22_000,
  /** One look fades into the next this long... */
  lookFadeMs: 1200,
  /** ... the bots wait at most this long with their next move while it is got ready... */
  lookRestMs: 2500,
  /** ... and the board waits at most this long for its first look; then it shows as the table has it. */
  lookWaitMs: 12_000,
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
  /**
   * Call `fn` once the picture asked for last (a new position, a new view) has been drawn and is
   * ready on the screen, the heavy first-frame work (shaders, uploads) included; returns the way
   * to cancel.
   */
  whenDrawn(fn: () => void): () => void;
  /**
   * Change the look of the board once the new one is ready, the old picture fading over `fadeMs()` (asked
   * at the change; 0: at once, the board is out of sight). False: it could not be loaded, or a later call came.
   */
  changeLook(id: ThemeId, fadeMs: () => number): Promise<boolean>;
  /** The picture of the look before still lies over the board, fading. */
  lookFading(): boolean;
  /** Take that picture away at once (the board is out of sight). */
  dropPicture(): void;
  dispose(): void;
}

/** The page side: the layer behind the screens. */
export interface BackdropView {
  /**
   * The board layer shows (with the menu's see-through look), fading in over `fadeMs`, or not (the
   * menu as it always was, at once).
   */
  showBoard(on: boolean, fadeMs?: number): void;
  /** The black layer over the board fades in (on) or out over BACKDROP.fadeMs. */
  black(on: boolean): void;
  /** The canvas's size (CSS px). */
  size(): { w: number; h: number };
}

/** Where on the screen the play is shown (the "stage point"): the middle of the screen, behind the menu, at every width. */
export function stagePoint(size: { w: number; h: number }): { x: number; y: number } {
  return { x: size.w / 2, y: size.h / 2 };
}

/**
 * The size of one board space across its flats (CSS px): `phoneSpacePx` on a phone; on a wide
 * screen it follows the window, so that about `wideSpacesDown` spaces fit down it and
 * `wideSpacesAcross` across it (the smaller of the two), between `wideSpaceMinPx` and `wideSpaceMaxPx`.
 */
export function spacePx(size: { w: number; h: number }, cfg: Pick<BackdropConfig, 'widePx' | 'phoneSpacePx' | 'wideSpacesDown' | 'wideSpacesAcross' | 'wideSpaceMinPx' | 'wideSpaceMaxPx'>): number {
  const { w, h } = size;
  if (w < cfg.widePx) return cfg.phoneSpacePx;
  const fit = Math.min(h / cfg.wideSpacesDown, w / cfg.wideSpacesAcross);
  return Math.round(Math.min(cfg.wideSpaceMaxPx, Math.max(cfg.wideSpaceMinPx, fit)));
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
  /** A clip that opens on a newly set-up game, made at once (reel.ts startShow). */
  startShow(seed: number): Show;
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
  /** The device asks for reduced motion (the board then fades in quickly). */
  reducedMotion?(): boolean;
  /** Fetch a look's code ahead of its turn. */
  warmLook?(id: ThemeId): void;
  /** The browser asks to save data. */
  saveData?(): boolean;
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
  /** The look it is drawn in (null: not known, or changing). */
  look: ThemeId | null;
}

/**
 * How a game screen opens (tableGameView.ts): 'keep' the board the menu showed when it is drawn in
 * the game's look and the game's setup is about to play (the setup clears it away round Mine 1); 'fade' in from black any other
 * way from the menu or lobby; 'plain' (as before the backdrop) when the screen before was another
 * one, or with Animation Off after the menu.
 */
export function gameEntry(from: BackdropHandover | null, look: ThemeId, setupWillPlay: boolean, animationOff: boolean): 'keep' | 'fade' | 'plain' {
  if (from?.board && from.look === look && setupWillPlay) return 'keep';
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
  /** Newly set-up games opened so far (each gets its own seed). */
  private starts = 0;
  /** Making a newly set-up game failed once: not tried again this visit. */
  private noStart = false;
  private prep: { spec: ShowSpec; prep: ShowPrep } | null = null;
  private ready: Show | null = null;
  private clip: Clip | null = null;
  private shown: GameState | null = null;
  private visible = false;
  /** When the board layer last started to show, and how long it fades in (showDuration). */
  private visibleSince = 0;
  private visibleFadeMs = 0;
  /** Waiting for the board's picture to be drawn before it shows: the ways to stop waiting. */
  private reveal: (() => void) | null = null;
  private fade: 'out' | 'in' | null = null;
  private animating = false;
  private lastFrameAt: number | null = null;
  private still: 'off' | 'slow' | null = null;
  private moveTimer: unknown = null;
  private fadeTimer: unknown = null;
  private releaseTimer: unknown = null;
  private cancelPrep: (() => void) | null = null;
  /** When the screen left the menu or lobby, and whether the board was fully in view then. */
  private left: ({ at: number } & BackdropHandover) | null = null;
  /** Where the last few moves that showed something happened (the camera follows their middle). */
  private recent: { x: number; z: number }[] = [];
  /** Which look the board is drawn in. */
  private readonly looks: LookTurn;
  private lookAsk = 0;
  /** The bots wait with their next move while a look whose turn came is got ready, and the timer that ends the wait. */
  private lookRest = false;
  private lookRestTimer: unknown = null;
  /** The board waits for its first look: the timer that ends the wait. */
  private lookWait: unknown = null;
  /** For checks and reports. */
  readonly stats = {
    /** Clips shown: their spec, and the time they appeared. */
    clips: [] as { spec: ShowSpec; at: number }[],
    moves: 0,
    animated: 0,
    errors: 0,
    /** Fades to black between clips. */
    fades: 0,
    /** The looks shown: which, and when (clock ms). */
    looks: [] as { id: ThemeId; at: number }[],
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
    this.looks = new LookTurn({
      clock: deps.clock,
      show: async (id, inTurn): Promise<boolean> => {
        const mine = ++this.lookAsk;
        // Making a look ready can hold up a frame or two: in turn it is done between two moves.
        if (inTurn && this.visible) await this.restForLook(() => mine === this.lookAsk);
        const ok = mine === this.lookAsk && await (this.table?.changeLook(id, () => (this.visible ? this.lookFade() : 0)) ?? false);
        if (mine === this.lookAsk) this.endLookRest();
        if (ok) { this.stats.looks.push({ id, at: deps.clock.now() }); this.restCamera(); }
        return ok;
      },
      mayTurn: (): boolean => !this.still && deps.speed() !== 'off' && !(deps.reducedMotion?.() ?? false) && !(deps.saveData?.() ?? false),
      next: (id): void => deps.warmLook?.(id),
      opened: (): void => this.lookReady(),
    }, () => this.cfg.lookMs);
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
      // The board left on the table shows again once drawn (sync, revealBoard).
      if (this.table && this.clip) this.pin();
      if (this.table) this.openLooks();
      this.sync();
      return;
    }
    // Only a board fully in view (not fading to black, not still fading in) can be handed to a game.
    const inView = this.table && this.visible && !this.fade && !this.table.lookFading() && this.clip && c.now() - this.visibleSince >= this.visibleFadeMs;
    this.left = { at: c.now(), board: inView ? this.shown : null, look: inView ? this.looks.shown : null };
    this.closeLooks();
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
   * The look chosen in the lobby or the solo set-up: the board changes to it and keeps it. Null (the
   * start menu): the looks come in turn, on from the one shown.
   */
  setLook(id: ThemeId | null): void { this.looks.hold(id); }

  private openLooks(): void {
    const c = this.deps.clock;
    if (this.lookWait !== null) c.clearTimeout(this.lookWait);
    this.lookWait = c.setTimeout(() => this.lookReady(), this.cfg.lookWaitMs);
    this.looks.open();
  }

  /** The first look is there (or takes too long, or none can be had): the board may show. */
  private lookReady(): void {
    if (this.lookWait === null) return;
    this.deps.clock.clearTimeout(this.lookWait);
    this.lookWait = null;
    // A frame to draw, which the board waits for before it shows.
    if (this.table && this.clip && !this.visible) this.pin();
    this.sync();
  }

  private closeLooks(): void {
    if (this.lookWait !== null) this.deps.clock.clearTimeout(this.lookWait);
    this.lookWait = null;
    this.lookAsk++;
    this.endLookRest();
    this.looks.close();
    this.table?.dropPicture();
  }

  /** How long one look fades into the next. */
  private lookFade(): number { return Math.min(this.cfg.lookFadeMs, this.showDuration() === this.cfg.quickShowMs ? this.cfg.quickShowMs : Infinity); }

  /**
   * The Teleporters' portals swirl as the player's setting says, but never on a still board
   * (nothing redraws while the menu shows a still picture).
   */
  portalsChanged(): void {
    this.table?.setPortalMotion(this.still ? false : this.deps.portals());
  }

  /** The window changed size or turned: the play back in the middle of the screen, at the size for the new window (spacePx). */
  resize(): void {
    if (!this.table) return;
    this.table.resize();
    this.pin();
    this.follow();
  }

  /** Where the play is shown on the screen now (stagePoint: the middle). */
  stage(): { x: number; y: number } {
    return stagePoint(this.deps.view.size());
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
    if (!t || !this.clip || this.still || !this.running() || this.fade || this.lookRest || t.lookFading()) return;
    const c = this.cfg;
    t.followView({ at: this.aim(), screen: this.stage(), smoothMs: c.followSmoothMs, maxSpeedPx: c.followMaxPx, deadPx: c.followDeadPx });
  }

  /** Wait for the end of the move on the table; from then on the bots and the camera rest (lookRestMs at most). */
  private async restForLook(wanted: () => boolean): Promise<void> {
    const c = this.deps.clock;
    this.lookRest = true;
    while (this.animating && wanted()) await new Promise<void>(res => { c.setTimeout(res, 50); });
    if (!wanted()) return;
    this.unfollow();
    this.lookRestTimer = c.setTimeout(() => this.endLookRest(), this.cfg.lookRestMs);
  }

  /** The game goes on. */
  private endLookRest(): void {
    if (this.lookRestTimer !== null) { this.deps.clock.clearTimeout(this.lookRestTimer); this.lookRestTimer = null; }
    if (!this.lookRest) return;
    this.lookRest = false;
    this.follow();
    if (this.visible && this.moveTimer === null && !this.animating) this.sync();
  }

  /** While one look fades into the next the camera rests, so that both pictures show every piece at the same place. */
  private restCamera(): void {
    if (!this.table?.lookFading()) return;
    this.unfollow();
    const on = (): void => { if (this.table?.lookFading()) this.deps.clock.setTimeout(on, 100); else this.follow(); };
    this.deps.clock.setTimeout(on, this.lookFade());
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
    return this.table ? { board: l.board, look: l.look } : { board: null, look: null };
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
    // Also while the first picture is drawn out of sight (revealBoard).
    if (!this.clip || !this.visible) return 'loading';
    if (this.fade) return 'fading';
    if (this.still) return 'still';
    if (this.paused()) return 'paused';
    return 'playing';
  }
  /** Why the board is still, if it is. */
  get stillReason(): 'off' | 'slow' | null { return this.still; }

  // ── The loop ──────────────────────────────────────────────────────────────────────────────────

  /** How long the board fades in when it shows: short with Animation Off or reduced motion. */
  showDuration(): number {
    const quick = this.deps.speed() === 'off' || (this.deps.reducedMotion?.() ?? false);
    return quick ? this.cfg.quickShowMs : this.cfg.showMs;
  }

  private showBoard(): void {
    this.visibleFadeMs = this.showDuration();
    this.deps.view.showBoard(true, this.visibleFadeMs);
    this.visible = true;
    this.visibleSince = this.deps.clock.now();
  }

  /**
   * The clip's position is on the table but the board does not show yet: wait until the table has
   * drawn it (or drawWaitMs at most), then let it fade in, and the moves begin firstMs later.
   */
  private revealBoard(): void {
    const t = this.table;
    if (this.reveal || !t || this.lookWait !== null) return;
    const c = this.deps.clock;
    let offDrawn: (() => void) | null = null;
    let timer: unknown = null;
    const stop = (): void => {
      offDrawn?.();
      offDrawn = null;
      if (timer !== null) { c.clearTimeout(timer); timer = null; }
      this.reveal = null;
    };
    const go = (): void => {
      if (this.reveal !== stop) return;
      stop();
      if (!this.running() || this.visible || !this.clip || this.table !== t) return;
      this.showBoard();
      if (this.stats.boardAt === null) this.stats.boardAt = c.now();
      if (!this.still && !this.fade && !this.animating && !this.clip.over) this.schedule(this.cfg.firstMs);
      this.sync();
    };
    this.reveal = stop;
    timer = c.setTimeout(() => { timer = null; go(); }, this.cfg.drawWaitMs);
    offDrawn = t.whenDrawn(go);
  }

  private paused(): boolean { return this.hidden || this.covered; }
  private running(): boolean { return this.started && this.active && !this.failed && !this.paused(); }

  private sync(): void {
    if (!this.running()) return;
    // The table and the reel load side by side: neither waits for the other.
    if (!this.reel) this.loadReel();
    if (!this.table) {
      this.borrow();
      // A still board shows a game under way, prepared as before: that can start now.
      if (!this.moving()) this.prepare();
      return;
    }
    if (!this.clip) {
      if (!this.ready) this.opening();
      if (this.ready) this.present(); else this.prepare();
      return;
    }
    // Back on the menu with the board still on the table: it shows again once drawn.
    if (!this.visible) { this.revealBoard(); return; }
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
    this.looks.pause(this.paused());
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
    // Waiting for the board to be drawn: asked again when the backdrop runs again (sync).
    this.reveal?.();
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
      this.openLooks();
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
    this.closeLooks();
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

  private loadReel(): void {
    if (this.reel || this.reelLoading) return;
    this.reelLoading = true;
    this.deps.loadReel().then((r) => {
      this.reel = r;
      this.picker = r.createSpecPicker(this.deps.seed);
      this.reelLoading = false;
      this.sync();
    }, () => { this.reelLoading = false; this.fail(); });
  }

  /** The board will move (not Animation Off, not a device found too slow): a newly set-up game can open the show. */
  private moving(): boolean {
    return this.deps.speed() !== 'off' && this.still !== 'slow';
  }

  /**
   * No clip is ready and a board is wanted: a newly set-up game, made at once (a few ms), so the
   * board shows as soon as the table can draw; the richer clips are prepared while it plays. Not
   * for a still board: its one picture is a game under way, prepared as before.
   */
  private opening(): void {
    if (!this.reel || !this.moving() || this.noStart) return;
    const c = this.deps.clock;
    const t0 = c.now();
    try {
      this.ready = this.reel.startShow((this.deps.seed + this.starts++) >>> 0);
    } catch {
      // A bug in a bot: clips are prepared the usual way instead, for the rest of the visit.
      this.stats.errors++;
      this.noStart = true;
    }
    this.block(c.now() - t0, 'slice');
  }

  private prepare(): void {
    // A still board needs no next clip (only a first one).
    if (this.ready || this.cancelPrep || (this.still && this.clip)) return;
    if (!this.reel) { this.loadReel(); return; }
    const c = this.deps.clock;
    // A board on the table that is not fully in view yet (being drawn, or fading in): the next clip
    // waits, so its work does not hold up the fade's frames (revealBoard calls again once it shows).
    if (this.clip) {
      if (!this.visible) return;
      const left = this.visibleSince + this.visibleFadeMs - c.now();
      if (left > 0) {
        const id = c.setTimeout(() => { this.cancelPrep = null; this.prepare(); }, left);
        this.cancelPrep = (): void => c.clearTimeout(id);
        return;
      }
    }
    this.cancelPrep = c.idle(() => { this.cancelPrep = null; this.slice(); });
  }

  private slice(): void {
    if (!this.running() || this.ready || !this.reel || !this.picker) return;
    if (!this.prep) { const spec = this.picker(); this.prep = { spec, prep: this.reel.prepareShow(spec) }; }
    const c = this.deps.clock;
    const t0 = c.now();
    let show: Show | null = null;
    try {
      show = this.prep.prep.step(this.visible ? this.cfg.sliceMs : this.cfg.quietSliceMs);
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

  /** The aim (Mine 1 when a clip opens) put at once in the middle of the screen, at the size for the window (spacePx). */
  private pin(): void {
    const t = this.table;
    if (!t) return;
    t.followView(null);
    t.pinView({ at: this.aim(), screen: this.stage(), pxPerSpace: spacePx(this.deps.view.size(), this.cfg) });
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
    // A new clip opens with Mine 1 in the middle of the screen.
    this.stats.clips.push({ spec: show.spec, at: this.deps.clock.now() });
    this.recent = [];
    this.pin();
    const ms = this.deps.clock.now() - t0;
    if (ms > this.stats.blocks.longestPut) this.stats.blocks.longestPut = ms;
    this.clip = { show, started: this.deps.clock.now(), paused: 0, pausedAt: null, moves: 0, turnStart: true, over: false, frames: 0, frameMs: 0 };
    // The next clip is prepared in idle time while this one plays.
    this.prepare();
  }

  /** The first clip (or the first after coming back to the menu): the board fades in once drawn. */
  private present(): void {
    this.still = this.deps.speed() === 'off' ? 'off' : this.still === 'slow' ? 'slow' : null;
    this.portalsChanged();
    this.put();
    this.deps.view.black(false);
    this.revealBoard();
  }

  /** The clip is over: fade to black. */
  private endClip(): void {
    const c = this.clip;
    if (!c || this.fade) return;
    if (c.frames >= this.cfg.minFrames) {
      this.stats.frameMs = c.frameMs / c.frames;
      // Too slow to animate well: the board stays still for the rest of the visit, as it is, or
      // (after a newly set-up game) on the opening position of the game under way that is ready.
      if (this.stats.frameMs > this.cfg.slowFrameMs) {
        this.still = 'slow';
        this.portalsChanged();
        this.unfollow();
        if (c.show.spec.stage !== 'start' || !this.ready) return;
      }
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
    this.table.dropPicture();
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
    // (A move held back for a look is made when the wait ends: endLookRest.)
    if (!this.running() || !c || !t || this.still || this.fade || this.animating || this.lookRest) return;
    const el = this.elapsed(c);
    const least = c.show.spec.stage === 'start' ? this.cfg.startClipMs : this.cfg.clipMs;
    if (this.ready && (el >= this.cfg.hardMs || (el >= least && c.turnStart))) { this.endClip(); return; }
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
    // Frames while a look is got ready or fades in say nothing about how well the device plays.
    if (this.looks.busy || this.table?.lookFading()) { this.lastFrameAt = null; return; }
    const now = this.deps.clock.now();
    const c = this.clip;
    if (c && this.lastFrameAt !== null) { c.frames++; c.frameMs += now - this.lastFrameAt; }
    this.lastFrameAt = now;
  }
}
