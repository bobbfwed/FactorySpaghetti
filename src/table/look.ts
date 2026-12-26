// What the pieces on the table look like. TableScene decides where everything is and when (the state,
// transitions, piles, drop-ins) and hands each thing to the look of the chosen theme, which draws it:
//   printedLook.ts       the designer's 3D-printed models, and today's table
//   themed/flatLook.ts   chit-board tiles with full-colour art, everything else as printed
//   themed/solidLook.ts  a 3D theme: every piece and part its own
// The themed ones are loaded only when a theme is chosen (themed/index.ts).

import type * as THREE from 'three';
import type { Belt, BoardPiece, GameState, Material, PieceType } from '../engine/state';
import type { Leaving } from './animator';
import type { ModuleAt, Places, PlannedBelt, XYZ } from './places';

/** A piece by what it is: the board piece, the drawn one, or one being tried somewhere. */
export interface PieceLike { readonly type: PieceType; readonly id: string }

/** One mesh of a thing, for drawing a see-through copy of it. `player`: it takes the owner's colour. */
export interface LookPart { readonly geometry: THREE.BufferGeometry; readonly mat: THREE.Material; readonly player: boolean }

/** Things made for one use (a ghost, a planned route). Call `dispose` when it is gone. */
export interface MadeParts {
  readonly parts: readonly LookPart[];
  /** Only a stand-in: the look has not got everything for it yet (a chit-board piece without its picture). Make it again when `Look.newer` has moved on. */
  readonly standIn?: boolean;
  dispose(): void;
}

export interface Owner { readonly id: number; readonly color: THREE.Color }

export interface LookFrame {
  readonly game: GameState | null;
  readonly az: number;
  colorOf(owner: number): THREE.Color;
  /** Changes when the players' colours do. */
  readonly colorKey: string;
}

export interface Look {
  readonly root: THREE.Object3D;
  readonly places: Places;
  /** What may be touched gets a light rim in a dark edge (glow.ts); missing: the soft glow of the printed set. */
  readonly rim?: boolean;
  /** Its pieces throw their own shadow; otherwise the scene puts plain prisms under them that do. */
  readonly castsShadow: boolean;
  /** Buildings stand up from their tile: one turning over on its pile grows out of it. */
  readonly tall: boolean;

  /** The camera's height angle now (radians), for a look whose surfaces depend on it. */
  setElevation?(el: number): void;

  /** Far or near detail. True when what is drawn changed. */
  setFar(far: boolean): boolean;

  // One rebuild: begin, any number of these, end.
  begin(f: LookFrame): void;
  /** A piece. `on`: it lies on the board as this piece says (its belts, Control Modules and Teleporters are on it: only those Teleporters that have landed). */
  tile(piece: PieceLike, m: THREE.Matrix4, on: BoardPiece | null): void;
  /** A Control Module with number `n`; `skipped`: it can never be rolled now, so it is greyed out. */
  module(at: ModuleAt, n: number, owner: Owner, skipped: boolean): void;
  material(m: Material, at: THREE.Matrix4): void;
  /** Material under the ground, as it is seen through it (a 3D theme's belt passing under a building); missing: it is not. */
  buried?(m: Material, at: THREE.Matrix4): void;
  meeple(at: THREE.Matrix4, owner: Owner): void;
  /** `k`: its size (1: as it stands on the table). */
  teleporter(at: { x: number; y: number; z: number; yaw: number }, k: number, owner: Owner, buffer: 'input' | 'output'): void;
  /** Belts that lie, belts dropping in (height above their place), and belts leaving the table. */
  belts(laid: readonly Belt[], dropping: ReadonlyMap<string, number>, gone: Leaving['belts']): void;
  /**
   * Close off what connects to nothing (openEnds.ts): a barrier with its origin on each of these places,
   * and nowhere else. May be asked at any time, also between rebuilds. Missing: the look has none.
   */
  barriers?(at: readonly THREE.Matrix4[]): void;
  /** Face-down pieces in a pile: tile `k` from the bottom, and the top one, turned over. */
  layer(m: THREE.Matrix4, k: number): void;
  back(m: THREE.Matrix4): void;
  /** A die showing `value`, its middle at the matrix's origin. False: it has no dice of its own. */
  die(value: number, m: THREE.Matrix4): boolean;
  end(): void;

  /** The back of a Leverage card, or null for the printed one. */
  readonly cardBack: THREE.Texture | null;

  /** The piece whose building a ray meets first, for a look whose buildings stand up; missing: none do. */
  bodyAt?(from: XYZ, direction: XYZ): string | null;

  // ── Copies for ghosts, previews and planned routes ──
  /** Goes up when something arrived that copies made before may lack (missing: nothing ever does). */
  readonly newer?: number;
  /** `detail`: 'near' for a picture of its own; missing: as the table shows its pieces now. */
  copyPiece(piece: PieceLike, detail?: 'near'): MadeParts;
  copyMeeple(color: THREE.Color): MadeParts;
  /** Belts not laid yet, in table millimetres, one set of parts per call. `color`: '#rrggbb'. */
  copyBelts(game: GameState | null, segs: readonly PlannedBelt[], which: (i: number) => boolean, color: THREE.Color): MadeParts;

  // ── Motion ──
  /** Portals or other things on the table that move by themselves now. */
  readonly moving: number;
  /** The time those things show (seconds); `still`: motion is off, show a good still picture. */
  setTime(t: number): void;

  // ── Building in slices ──
  /** Shapes still to be made: all, and the ones something on the table waits for. */
  readonly pending: number;
  readonly waiting: number;
  /** While set, a rebuild builds nothing: what is missing is only noted, to be made in `work` (getting ready). */
  dry: boolean;
  /** Work on them for about `ms`; true when something drawn now has a new shape. */
  work(ms: number): boolean;

  dispose(): void;
}
