// Public types of the 3D table (re-exported by src/table/index.ts).

import type { GameState, PieceType } from '../engine/state';
import type { AnimStep } from './transition';
import type { ThemeId } from '../themes';
import type { WebGLRenderer } from 'three';
import type { ModelLib } from './models';

// The player colours are defined once, in session/playerColors.ts.
import type { PlayerColor } from '../session/playerColors';
export { PLAYER_COLOR_HEX, type PlayerColor } from '../session/playerColors';

export type Target =
  | { kind: 'cell'; q: number; r: number }                          // an empty board space
  | { kind: 'piece'; pieceId: string }                               // a placed tile or mine
  | { kind: 'point'; pieceId: string; point: number }                // a connection point
  // A building's input or output buffer; with `slot`, one input of it (its stub, its material and
  // the teleporter on it: each input of a Sphere or Tesseract Factory is its own target, #55).
  // `portal`: where a token flies to or from, not something to tap: the glowing end of the
  // Teleporter on that input (or the output) instead of the buffer itself.
  | { kind: 'buffer'; pieceId: string; buffer: 'input' | 'output'; slot?: number; portal?: true }
  | { kind: 'mineSlot'; pieceId: string; slot: number }
  | { kind: 'belt'; beltId: string }
  | { kind: 'stack'; index: number }
  | { kind: 'deck' }
  // The discard pile: tapped only to look at the Leverage cards played (never a move, never lit).
  | { kind: 'discard' };

export interface ViewInsets { top: number; right: number; bottom: number; left: number }

/** How a planned belt is drawn: 'own' solid (belts the player has), 'buy' translucent (could buy now), 'cant' translucent, fading in and out (cannot afford yet). */
export type RouteTier = 'own' | 'buy' | 'cant';
/** One belt of a planned route: on board piece `pieceId`, between connection points `from` and `to`. */
export interface RouteSegment { pieceId: string; from: number; to: number; tier: RouteTier }
/**
 * Another player's belt being planned (Lay a belt): the start point they chose (null once a route
 * is planned), and the route they look at (the pointer over an end point) or have planned, waiting
 * for Place (`planned`). Each belt on board piece `pieceId`, between connection points.
 */
export interface RoutePreview {
  start: { pieceId: string; point: number } | null;
  segments: readonly { pieceId: string; from: number; to: number }[];
  planned: boolean;
}
/** A player's unconfirmed choice, shown to everyone in that player's colour. */
export type Preview =
  // A board piece or mine a player is considering at a space. `pieceId`: which one, when known (a look may have several versions of a kind).
  | { k: 'piece'; pieceType: PieceType; q: number; r: number; rotation: number; pieceId?: string }
  | { k: 'meeple'; pieceId: string; slot: 0 | 1 | null };                       // a meeple a player is considering on a building (slot null) or a mine slot

export interface Ghost { pieceType: PieceType; q: number; r: number; rotation: number; valid: boolean; pieceId?: string }

/** Numbers for performance checks (renderer.info of the last frame, and how long it took). */
export interface TableStats {
  readonly calls: number;
  readonly triangles: number;
  readonly frameMs: number;
  readonly frames: number;
  /** Draw calls / triangles of the visible pass alone (no shadow map), filled in by renderNow(). */
  readonly mainCalls?: number;
  readonly mainTriangles?: number;
}

export interface Table {
  setGame(game: GameState | null): void;            // full state every time; snaps to it (ends any animated transition)
  // ── Animated transitions (N8) ──
  /**
   * Show `game` like setGame, but play the change from the state shown now: the table steps of
   * `steps` (from planTransition(shown, game, events) in ./transition) at their times multiplied
   * by `scale` (1 = Normal speed, 0.5 = Fast; the playback queue also compresses). Steps the table
   * does not draw (toPlayer / fromPlayer, drawn by the interface) are ignored. The canvas renders
   * every frame until the transition ends, then stops again (rendering stays on demand).
   * A later setGame, animateTo or finishAnimation ends the transition at once.
   * `opts.from`: the state the steps start from, instead of the one shown now (the setup of the
   * board starts from the table before the setup, setup.ts). `opts.hold`: draw the transition's
   * first moment and keep it there, still, until the next setGame, animateTo or finishAnimation
   * (the setup waiting for the introduction); the camera and the piles are placed for `game`.
   * `opts.keepLayout`: the piles beside the board keep their places even if `game` counts as
   * another game. `opts.piles`: the piles lift and shrink away ('out', and stay gone until the next
   * setGame or animateTo) or grow in at their places ('in') over `ms` (the start menu's board
   * making way for a new game).
   */
  animateTo(game: GameState, steps: readonly AnimStep[], scale?: number, opts?: { from?: GameState; hold?: boolean; keepLayout?: boolean; piles?: { dir: 'out' | 'in'; ms: number } }): void;
  /** Jump the transition playing (if any) to its end. */
  finishAnimation(): void;
  /** True while an animated transition is playing. */
  isAnimating(): boolean;
  /** Called when a transition ends (played out, finished early, or replaced). */
  onAnimationEnd(fn: () => void): () => void;
  // ── ──
  /**
   * The look of the board and its parts (src/themes). The theme's code is loaded first; the table
   * keeps its present look until it can draw the new one, then changes at once. If loading fails
   * the present look stays; asking for it again tries again. The last call wins. Resolves when that
   * one is shown or has failed: true when `id` is the look shown then. Never rejects.
   */
  setTheme?(id: ThemeId): Promise<boolean>;
  /** The look shown now. */
  theme?(): ThemeId;
  /**
   * A picture of one piece by itself on this look's own table and in its light, as it would lie on
   * the board (its version follows from its id), seen from `azimuth` at the usual height angle: an
   * image address the caller lets go of (URL.revokeObjectURL). Drawn beside the table's own frames
   * and never in them. `w`, `h`: its size in CSS pixels. null: it cannot be drawn, the look has
   * changed meanwhile, or it is the printed look (the guide's renderer draws that one).
   */
  pictureOf?(piece: { readonly type: PieceType; readonly id: string; readonly rotation: number }, view: { readonly azimuth: number; readonly w: number; readonly h: number }): Promise<string | null>;
  setPlayerColors(colors: readonly PlayerColor[]): void;   // index = engine player id
  /** Soft glow on everything the player may touch. `quiet`: things that answer a tap without glowing (a tap nearer one of them picks it). */
  setTargets(targets: readonly Target[], color: PlayerColor, quiet?: readonly Target[]): void;
  /**
   * Snapping to lit connection points (while a belt's points are chosen): a tap or hover that does
   * not land on a lit target is taken as the nearest lit connection point within `touchPx` CSS
   * pixels on screen for a touch, `mousePx` for a mouse or pen (pick.ts snapToPoint); farther from
   * every lit point, or nearer the middle of the board space it is on, it stays the unlit hit it
   * was. null switches it off (the default; reset too).
   */
  setTapSnap(opts: { touchPx: number; mousePx: number } | null): void;
  setGhost(ghost: Ghost | null): void;              // translucent preview of a tile about to be placed
  /** A planned belt route in the player's colour. 'own' = solid (belts the player has); 'buy' = translucent (belts the player could buy now); 'cant' = translucent and slowly fading in and out (cannot afford yet). null clears it. `faint`: the route is only looked at (the pointer over an end point, not tapped yet): the same belts, lighter and see-through. */
  setRoute(segments: readonly RouteSegment[] | null, color: PlayerColor, faint?: boolean): void;
  /**
   * Tutorial mode's suggested line of belts: a dashed outline in the Tip's light blue, pointing
   * the way the material will run, so it is never taken for belts that are laid (tipLine.ts). It moves
   * slowly for a while after the last change or touch, then rests, as the portals do; `still`: it does
   * not move (animation off, reduced motion). null clears it.
   */
  setTipLine(segments: readonly Pick<RouteSegment, 'pieceId' | 'from' | 'to'>[] | null, still: boolean): void;
  /**
   * Another player's belt being planned, shown to everyone else in that player's colour: a marker on
   * the start point they chose and their route, see-through (lighter while they only look at it).
   * Belts laid in an animated transition leave it at once (animateTo). null removes it at once.
   */
  setRoutePreview(playerId: number, preview: RoutePreview | null): void;
  /** A player's unconfirmed choice, shown to everyone in that player's colour. Changes are animated: a piece lifts from the revealed pile (or glides from where it was last previewed) to the space and turns to the rotation; a meeple drops in from above the first time (as if leaving the player's supply) and hops from its previous preview spot after that. null removes it (the piece returns to the pile; the meeple lifts away). playerId is the engine player id (same index as setPlayerColors). */
  setPreview(playerId: number, preview: Preview | null): void;
  onPick(fn: (hit: Target | null, ev: { x: number; y: number }) => void): () => void;  // tap/click
  /**
   * The lit target under a mouse or pen pointer that hovers without a button down (never touch),
   * picked as a tap there would pick it, at most once per frame; told only when it changes. null:
   * nothing lit under the pointer, the pointer left the canvas, a button went down, or the view is
   * being dragged or zoomed.
   */
  onHover(fn: (hit: Target | null) => void): () => void;
  screenPosition(of: Target): { x: number; y: number } | null;      // canvas-relative CSS pixels, for HTML popovers
  rotateBy(steps: number): void;                    // 30-degree steps, animated; positive: the table turns anticlockwise on screen
  recenter(): void;                                 // frame the whole table (board and piles), keeping the rotation
  /**
   * Move the camera only if it must: when the board or the piles beside it have grown out of the
   * area last framed, or the board is out of view although it fits. Then it re-frames once, with
   * head-room, and never zooms in. Call it after the board grew or a panel came or went, unless the
   * player has taken control of the camera.
   */
  keepInView(): void;
  /**
   * The player's default view: from their own side of the table (seat.ts: seat k of n, null for a
   * spectator = the default side). Turns the view there at once (animated once a game is shown)
   * unless the player has already moved or turned the view; the rotate button turns on from it.
   */
  setHomeView(seat: number | null, seatCount: number): void;
  setTopDown(on: boolean): void;
  /**
   * Put a point of the table at a point of the canvas (CSS px from its top left) at a given size of
   * one board space (`pxPerSpace`: across its flats, in CSS px; absent: the size it has now),
   * keeping the view's angle. `at`: a target (placed the way screenPosition measures it) or a table
   * point in millimetres. `glideMs` > 0 glides there. False when the target is not on the table
   * (nothing moves).
   */
  pinView(opts: { at: Target | { x: number; y: number; z: number }; screen: { x: number; y: number }; pxPerSpace?: number; glideMs?: number }): boolean;
  /**
   * Whether the camera moves by itself (default on). Off: showing another game, recenter,
   * keepInView and the turn of setHomeView leave the camera where it is (pinView and the player's
   * own dragging still move it); a framing or turn asked for meanwhile is remembered. Switching it
   * on again does what was asked: turns to the home view and frames the game shown, gliding over
   * `glideMs` (0 or absent: at once).
   */
  setAutoFrame(on: boolean, opts?: { glideMs?: number }): void;
  /**
   * Drift the view slowly so that `at` (a target or a table point in mm) comes to canvas point
   * `screen`: a gentle approach taking about `smoothMs`, never faster than `maxSpeedPx` CSS px a
   * second, not starting while `at` is less than `deadPx` from its place. Scale and angle stay.
   * Calling it again retargets smoothly; null stops where the view is. The table draws frames only
   * while the view drifts. False when the target is not on the table.
   */
  followView(opts: { at: Target | { x: number; y: number; z: number }; screen: { x: number; y: number }; smoothMs: number; maxSpeedPx: number; deadPx: number } | null): boolean;
  /**
   * Glide to the view `game` gets when it is shown afresh (from the player's side, framed with its
   * piles), whatever the table shows now and even while the camera is held (setAutoFrame off): the
   * start menu's board making way for a new game. Takes `minMs` for a short way, up to `maxMs` when
   * Mine 1 travels a screen's diagonal or more; returns the time it takes (ms).
   */
  frameGame(game: GameState, opts: { minMs: number; maxMs: number }): number;
  /**
   * The table handed to another screen: no lit targets, ghost, routes or previews, no insets, the
   * portals following the device, nothing covered, debug points off, any transition finished, and
   * nothing remembered of the player's camera moves. `keepPicture`: the game shown and the camera
   * stay as they are. Otherwise the table is emptied as if new: default colours, the default angle,
   * automatic framing on, and the next game shown is framed afresh.
   */
  reset(keepPicture: boolean): void;
  /** The direction the camera looks from now (radians, as setHomeView and rotateBy turn it), e.g. to draw a picture the way the table shows it. */
  azimuth?(): number;
  resize(): void;
  dispose(): void;
  /**
   * The part of the canvas not covered by HTML panels (CSS pixels from each edge), and the smallest
   * size a board tile may be drawn at when framing. Re-centring frames the board inside that area.
   */
  setViewport(insets: ViewInsets, opts?: { minTilePx?: number }): void;
  /** Called after every drawn frame (camera moves, zoom, re-render), e.g. to move HTML anchored to pieces. */
  onFrame(fn: () => void): () => void;
  /**
   * Whether the Teleporters' portals swirl (the player's "Moving Teleporter portals" setting):
   * false shows a still swirl and draws no idle frames for them; null follows the device (still
   * with reduced motion). Takes effect at once.
   */
  setPortalMotion(on: boolean | null): void;
  /**
   * Something covers the whole table (the game guide): the portals' slow redraw stops until it is
   * uncovered. Frames asked for by anything else (an animation, a resize) are still drawn.
   */
  setCovered(on: boolean): void;
  /** The table's renderer and models, for the guide's and the introduction's pictures (studio.ts). */
  share?(): TableRenderer;
  // ── Additions (development aids) ──
  /** Draw a small marker on every connection point, coloured by engine role. */
  setDebugPoints(on: boolean): void;
  /** Draw calls / triangles of the last frame and its CPU time. */
  stats(): TableStats;
  /** How a theme's shapes are getting on: still to build in all, and those the table waits for (checks). */
  look?(): { readonly pending: number; readonly waiting: number; report?(): unknown };
  /** Draw one frame now (synchronously) — for screenshots and measurements. */
  renderNow(): void;
}

/** What the studio (studio.ts) draws its pictures with: the table's own, so there is one graphics context and one copy of every look's materials. */
export interface TableRenderer {
  readonly renderer: WebGLRenderer;
  readonly lib: ModelLib;
  /** Folder of the model files (TableOptions.modelsBase). */
  readonly modelsBase: string;
  /** The graphics context is gone. */
  lost(): boolean;
  /** How often it was lost so far. */
  losses(): number;
  /** The look the table draws with now. */
  theme(): ThemeId;
  /** Something else was drawn into the visible canvas, which is covered. */
  soil(): void;
  /** The table's own picture is put back at once if something else was drawn over it: call it when the cover goes, before the page is painted. */
  clean(): void;
}

export interface TableOptions {
  /** Folder holding manifest.json and the .glb files, relative to the page. Default './models'. */
  modelsBase?: string;
}
