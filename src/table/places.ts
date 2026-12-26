// Where the things that stand on the board pieces are, as the theme draws them. The printed set
// uses the printed places (layout.ts, modulePlace.ts, beltLift.ts), and so do the chit-board themes
// but for the Teleporters (themed/stubPlaces.ts); a 3D theme has places of its own
// (themed/solidPlaces.ts). Everything that draws, animates, lights, points at
// or picks one of these things asks here, so they cannot drift apart. Pure: no Three.js.

import type { Belt, BoardPiece, GameState } from '../engine/state';
import type { Seat } from '../themes/lib/types';
import {
  BELT_THICKNESS, BUFFER_MATERIAL_SCALE, TILE_TOP, bufferSlotWorld, buildingMeepleWorld, mineSlotWorld,
  portalWorld, teleporterPlacement, type BufferPiece, type XZ,
} from './layout';
import { BELT_WIDTH, beltLifts, plannedLifts, type LiftProfile } from './beltLift';
import type { FlowPoint } from './flowPath';
import { modulePose } from './modulePlace';

export interface XYZ { readonly x: number; readonly y: number; readonly z: number }

/** One Control Module on the table: its middle, the height of its underside, its size (1: as made). */
export interface ModuleAt extends XYZ {
  readonly s: number;
  /** Turn about the upright axis (radians). */
  readonly yaw: number;
  /** Lean of its top towards the way it faces (radians). */
  readonly tilt: number;
  /** A 3D theme's own place for it, or null (lying flat on the tile, as printed). */
  readonly seat: Seat | null;
}

type Placed = Pick<BoardPiece, 'type' | 'id' | 'coord' | 'rotation'>;
type Game = Pick<GameState, 'board' | 'belts'>;
export interface PlannedBelt { readonly pieceId: string; readonly from: number; readonly to: number }

export interface Places {
  /** False: Control Modules lie flat on the tile and move out of the belts' way (modulePlace.ts). True: they have seats and stay there. */
  readonly seated: boolean;
  /** Control Module `index` of `n` on a building, for a viewer at camera azimuth `az`. */
  module(game: Pick<GameState, 'belts'> | null, piece: BoardPiece, index: number, az: number, n?: number): ModuleAt;
  /** Material in a buffer slot: where its underside is, and its size. */
  material(piece: BufferPiece, buffer: 'input' | 'output', slot: number): XYZ & { readonly s: number };
  /** The feet of a meeple on a building, or on slot 0 or 1 of a Mine. */
  meeple(piece: Placed, slot: number | null): XYZ;
  /** The foot of the Teleporter on an input or the output. */
  teleporter(piece: BufferPiece, buffer: 'input' | 'output', slot: number): XYZ & { readonly yaw: number };
  /** The middle of that Teleporter's glowing portal. */
  portal(piece: BufferPiece, buffer: 'input' | 'output', slot: number): XYZ;
  /** Every belt's height above the tile's top, along its stored fromPoint -> toPoint. Where a 3D theme's belt runs under the ground: that of its path on the ground (negative). */
  lifts(game: Game): ReadonlyMap<string, LiftProfile>;
  /** The same for belts not laid yet, each along its own from -> to. */
  planned(game: Game | null, segs: readonly PlannedBelt[]): LiftProfile[];
  /** Width of a belt, and height of the surface material rides on above the belt's underside (mm). */
  readonly beltWidth: number;
  readonly beltTop: number;
  /** A drawn way (flowPath.ts) as material travels it in this theme: `lift` over TILE_TOP + BELT_THICKNESS, `under` where it is under the ground. */
  flow(game: Game, path: readonly XZ[]): readonly FlowPoint[];
  /** The height a pop-over about the whole piece points at. */
  top(piece: Placed): number;
}

const FLAT: LiftProfile = { len: 1, max: 0, lift: [], slope: [] };
export const liftOf = (places: Places, game: Game, beltId: string): LiftProfile => places.lifts(game).get(beltId) ?? FLAT;
export type { Belt };

/** The printed set. */
export const PRINTED_PLACES: Places = {
  seated: false,
  module(game, piece, index, az, n) {
    const m = modulePose(game, piece, index, az, n);
    return { x: m.x, y: m.y, z: m.z, s: m.s, yaw: az, tilt: 0, seat: null };
  },
  material(piece, buffer, slot) {
    const p = bufferSlotWorld(piece, buffer, slot);
    return { x: p.x, y: TILE_TOP + 0.05, z: p.z, s: BUFFER_MATERIAL_SCALE };
  },
  meeple(piece, slot) {
    const p = piece.type === 'mine' ? mineSlotWorld(piece, slot ?? 0) : buildingMeepleWorld(piece);
    return { x: p.x, y: TILE_TOP + 0.05, z: p.z };
  },
  teleporter(piece, buffer, slot) {
    const t = teleporterPlacement(piece, buffer, slot);
    return { x: t.x, y: TILE_TOP, z: t.z, yaw: t.yaw };
  },
  portal: portalWorld,
  lifts: beltLifts,
  planned: plannedLifts,
  beltWidth: BELT_WIDTH,
  beltTop: BELT_THICKNESS,
  flow: (_game, path) => path,
  top: () => TILE_TOP,
};
