// Pure table geometry: where every engine thing sits on the 3D table, in millimetres.
// No Three.js here, so the maths can be tested without WebGL.
//
// World frame (matches the models in public/models): Y up, the board lies in the XZ plane.
// Seen from above with -Z at the top of the screen, +X is right and +Z is down, exactly like the
// old 2D client's pixel frame (x right, y down). So "clockwise" below means clockwise as seen from
// above, and a pointy-top hex has flat sides facing +X and -X.
//
// Engine conventions reproduced here (see src/engine/rules/flow.ts adjAt and the old 2D renderer):
//   - Vertex edge ve (0-5) runs from corner ve to corner ve+1, corners at angle 60*ve - 30 degrees;
//     its outward normal points at angle 60*ve: 0 = E, 1 = SE, 2 = SW, 3 = W, 4 = NW, 5 = NE.
//   - Single-hex piece, template edge e (positions 2e, 2e+1): ve = (e + rotation + 3) % 6.
//   - Mine hex 0 (positions 0-11): ve = HEX_DIR_TO_VERTEX_EDGE[(e + rotation) % 6].
//   - Mine hex 1 (positions 12-23): ve = (HEX_DIR_TO_VERTEX_EDGE[rotation ^ 1] + LEAN_EDGE_TO_OFFSET[e]) % 6.
//   - Within an edge, w = 0 is the first point going clockwise, w = 1 the second.

import type { BoardPiece, GameState, HexCoord, PieceType } from '../engine/state';
import type { PointRole } from '../engine/config';
import {
  MAX_PLAYERS, MIN_PLAYERS, PIECE_TEMPLATES, STACK_COMPOSITION, STARTING_PIECES_PER_PLAYER, pieceTemplate, type PieceTemplate, type PlayerCount,
} from '../engine/config';

/**
 * The layout of a piece: a piece type uses its type's layout (a mine type: Mine 1's); a piece
 * (type and id) uses its own, so Mines 2 and 3 have no ore exits on their lean half.
 */
export type PieceRef = PieceType | { readonly type: PieceType; readonly id: string };
const templateOf = (p: PieceRef): PieceTemplate => (typeof p === 'string' ? PIECE_TEMPLATES[p] : pieceTemplate(p));
import { mineSecondaryCoord } from '../engine/rules/pieces';
import { teleporterOn } from '../engine/rules/teleporters';

export interface XZ { readonly x: number; readonly z: number }

// ── Measured model dimensions (public/models, see docs/models/README.md) ───────────────────────

/** Tile width across the flat sides, from the model bounding boxes. */
export const ACROSS_FLATS = 68.849;
export const APOTHEM = ACROSS_FLATS / 2;
/** Corner radius of the ideal hexagon (the printed corners are rounded slightly inside it). */
export const HEX_RADIUS = ACROSS_FLATS / Math.sqrt(3);
/** Tiles touch edge to edge on the real table, so the centre spacing is exactly the width. */
export const HEX_PITCH = ACROSS_FLATS;
/** Top face of a board tile or mine. */
export const TILE_TOP = 3;
/** The camera's usual height angle above the table (the "isometric" view). */
export const VIEW_ELEVATION = Math.PI / 4;

/**
 * Where the two connection points of an edge sit along it, as a fraction from the edge's first
 * corner (clockwise order). Measured from the 12 belt holes of tile-blank.glb (hole centres at
 * 0.270 and 0.730) and the ends of the factory stubs and mine rays/tracks (same fractions).
 */
export const POINT_T: readonly [number, number] = [0.27, 0.73];
/** Distance of a hole centre in from the tile edge (holes span 2.17-7.13 mm in from the edge). */
export const POINT_INSET = 4.65;
/** Distance from the edge at which the black stubs and tracks stop (measured: 2.17 mm). */
export const STUB_END_INSET = 2.17;
/**
 * Material pieces in a buffer sit on the stub end, this far in from the edge. Kept close to the
 * edge because the Tesseract Factory's inputs at positions 0 and 11 converge further in.
 */
export const BUFFER_INSET = 6.5;
/** Material pieces are drawn a little smaller than printed so three fit on one factory. */
export const BUFFER_MATERIAL_SCALE = 0.8;

// ── Hex basics ──────────────────────────────────────────────────────────────────────────────────

const SQRT3 = Math.sqrt(3);

/** Axial (q, r) to world (x, z), pointy-top, same layout as src/table/hex.ts hexToPixel. */
export function axialToWorld(c: HexCoord): XZ {
  return { x: HEX_PITCH * (c.q + c.r / 2), z: HEX_PITCH * (SQRT3 / 2) * c.r };
}

/** Nearest axial cell to a world point. */
export function worldToAxial(x: number, z: number): HexCoord {
  const r = z / (HEX_PITCH * SQRT3 / 2);
  const q = x / HEX_PITCH - r / 2;
  const s = -q - r;
  let rq = Math.round(q), rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return { q: rq + 0, r: rr + 0 }; // + 0 turns -0 into 0
}

/** Corner i (0-5) of the hex centred at c, at angle 60*i - 30 degrees. */
export function hexCorner(c: XZ, i: number, radius = HEX_RADIUS): XZ {
  const a = (Math.PI / 3) * (((i % 6) + 6) % 6) - Math.PI / 6;
  return { x: c.x + radius * Math.cos(a), z: c.z + radius * Math.sin(a) };
}

/** Outward unit normal of vertex edge ve. */
export function edgeNormal(ve: number): XZ {
  const a = (Math.PI / 3) * (((ve % 6) + 6) % 6);
  return { x: Math.cos(a), z: Math.sin(a) };
}

// ── Engine direction tables (copied from src/engine/rules/flow.ts; the engine does not export them) ─

/** HEX_DIRECTIONS index (pieces.ts) to vertex edge. */
export const HEX_DIR_TO_VERTEX_EDGE: readonly number[] = [0, 3, 1, 4, 5, 2];
/** Mine lean hex: template edge to vertex-edge offset from the internal edge. */
export const LEAN_EDGE_TO_OFFSET: readonly number[] = [2, 5, 3, 0, 4, 1];

/** Where a connection point is, in engine terms: which hex of the piece, which vertex edge, which half. */
export interface PointFrame { readonly hex: 0 | 1; readonly ve: number; readonly w: 0 | 1 }

export function pointFrame(type: PieceType, rotation: number, pos: number): PointFrame {
  const rot = ((rotation % 6) + 6) % 6;
  if (type === 'mine' && pos >= 12) {
    const p = pos - 12;
    const e = Math.floor(p / 2);
    const iv = HEX_DIR_TO_VERTEX_EDGE[(rot ^ 1) % 6]!;
    return { hex: 1, ve: (iv + LEAN_EDGE_TO_OFFSET[e]!) % 6, w: (p % 2) as 0 | 1 };
  }
  const e = Math.floor(pos / 2);
  const w = (pos % 2) as 0 | 1;
  if (type === 'mine') return { hex: 0, ve: HEX_DIR_TO_VERTEX_EDGE[(e + rot) % 6]!, w };
  return { hex: 0, ve: (e + rot + 3) % 6, w };
}

/** World centre of hex 0 or hex 1 (mine second hex) of a piece. */
export function hexCentreOf(piece: Pick<BoardPiece, 'type' | 'coord' | 'rotation'>, hex: 0 | 1): XZ {
  if (hex === 1) return axialToWorld(mineSecondaryCoord(piece.coord, piece.rotation ?? 0));
  return axialToWorld(piece.coord);
}

/** The point on a hex edge at fraction t, moved `inset` mm towards the hex centre. */
export function edgePoint(centre: XZ, ve: number, t: number, inset: number): XZ {
  const a = hexCorner(centre, ve);
  const b = hexCorner(centre, ve + 1);
  const n = edgeNormal(ve);
  return { x: a.x + (b.x - a.x) * t - n.x * inset, z: a.z + (b.z - a.z) * t - n.z * inset };
}

/** Number of connection positions on a piece (12, or 24 for a mine). */
export function pointCount(piece: PieceRef): number {
  return templateOf(piece).hexCount * 12;
}

/** World position of connection point `pos` (the centre of its hole), `inset` mm in from the edge. */
export function pointWorld(
  piece: Pick<BoardPiece, 'type' | 'coord' | 'rotation'>,
  pos: number,
  inset = POINT_INSET,
): XZ {
  const f = pointFrame(piece.type, piece.rotation ?? 0, pos);
  return edgePoint(hexCentreOf(piece, f.hex), f.ve, POINT_T[f.w], inset);
}

/** The two corners of the edge a connection point lies on (for tests and debug drawing). */
export function pointEdge(piece: Pick<BoardPiece, 'type' | 'coord' | 'rotation'>, pos: number): [XZ, XZ] {
  const f = pointFrame(piece.type, piece.rotation ?? 0, pos);
  const c = hexCentreOf(piece, f.hex);
  return [hexCorner(c, f.ve), hexCorner(c, f.ve + 1)];
}

export function pointRole(piece: PieceRef, pos: number): PointRole {
  const def = templateOf(piece).points.find(p => p.position === pos);
  return def && def.enabled ? def.role : 'disabled';
}

// ── Models and their placement ──────────────────────────────────────────────────────────────────

export type ModelName =
  | 'tile-blank' | 'tile-plate-factory' | 'tile-sphere-factory' | 'tile-tesseract-factory'
  | 'tile-power-plant' | 'mine-1' | 'mine-2' | 'mine-3';

export const TILE_MODEL: Readonly<Record<Exclude<PieceType, 'mine'>, ModelName>> = {
  blank: 'tile-blank',
  plateFact: 'tile-plate-factory',
  sphereFact: 'tile-sphere-factory',
  tesseractFact: 'tile-tesseract-factory',
  powerPlant: 'tile-power-plant',
};

/** Which mine model draws a mine piece: ids are 'mine-1', 'mine-2', 'mine-3' (setup.ts). */
export function mineModel(pieceId: string): ModelName {
  return pieceId === 'mine-2' || pieceId === 'mine-3' ? pieceId : 'mine-1';
}

export function modelFor(piece: Pick<BoardPiece, 'type' | 'id'>): ModelName {
  return piece.type === 'mine' ? mineModel(piece.id) : TILE_MODEL[piece.type];
}

/**
 * Model orientation table: extra 60-degree clockwise steps needed so that a model drawn at engine
 * rotation 0 shows its features at the engine's rotation-0 positions. Measured, not guessed
 * (src/table/__tests__/models.test.ts reads the .glb files and checks it):
 *   - Plate Factory stubs meet the left edge at 0.27 (position 0) and the right edge at 0.73
 *     (position 7); Sphere adds the upper-left edge at 0.27 (2); Tesseract adds the lower-left
 *     edge at 0.73 (11); Power Plant has one stub at position 0. All match with 0 steps.
 *   - Mines: the rayed hex is at model x = -34.4 and the second hex at +34.4, so model +X points
 *     from hex 0 to hex 1. Mine 1's three track ends on the second hex sit at the engine's ore
 *     positions 15, 17 and 23 with no extra turn.
 */
export const MODEL_ROTATION_OFFSET: Readonly<Record<ModelName, number>> = {
  'tile-blank': 0,
  'tile-plate-factory': 0,
  'tile-sphere-factory': 0,
  'tile-tesseract-factory': 0,
  'tile-power-plant': 0,
  'mine-1': 0,
  'mine-2': 0,
  'mine-3': 0,
};

/** Mine model: centres of its two hexes in model space (manifest notes). */
export const MINE_HEX_MODEL_X: readonly [number, number] = [-APOTHEM, APOTHEM];

/**
 * Where to put a model: translate to (x, z) and turn by `yaw` radians about +Y, using Three.js's
 * convention (rotation.y = yaw maps model (x, z) to (x cos + z sin, -x sin + z cos)).
 */
export interface Placement { readonly x: number; readonly z: number; readonly yaw: number }

export function piecePlacement(piece: Pick<BoardPiece, 'type' | 'id' | 'coord' | 'rotation'>): Placement {
  const rot = (((piece.rotation ?? 0) % 6) + 6) % 6;
  const offset = MODEL_ROTATION_OFFSET[modelFor(piece)];
  if (piece.type === 'mine') {
    const a = axialToWorld(piece.coord);
    const b = axialToWorld(mineSecondaryCoord(piece.coord, rot));
    // Model +X must point from hex 0 to hex 1, which lies at angle HEX_DIR_TO_VERTEX_EDGE[rot] * 60.
    const steps = HEX_DIR_TO_VERTEX_EDGE[rot]! + offset;
    return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yaw: -steps * Math.PI / 3 };
  }
  const c = axialToWorld(piece.coord);
  return { x: c.x, z: c.z, yaw: -(rot + offset) * Math.PI / 3 };
}

/** Placement of a ghost (a piece about to be placed) at a cell with a rotation. */
export function ghostPlacement(type: PieceType, q: number, r: number, rotation: number, mineId = 'mine-2'): Placement {
  return piecePlacement({ type, id: type === 'mine' ? mineId : 'ghost', coord: { q, r }, rotation });
}

/** Model-space point to world, with a placement. */
export function modelToWorld(p: Placement, mx: number, mz: number): XZ {
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  return { x: p.x + mx * c + mz * s, z: p.z - mx * s + mz * c };
}

/** World point to model space, with a placement. */
export function worldToModel(p: Placement, wx: number, wz: number): XZ {
  const dx = wx - p.x, dz = wz - p.z;
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

/** All hex cells a piece covers. */
export function pieceCells(piece: Pick<BoardPiece, 'type' | 'coord' | 'rotation'>): HexCoord[] {
  return piece.type === 'mine'
    ? [piece.coord, mineSecondaryCoord(piece.coord, piece.rotation ?? 0)]
    : [piece.coord];
}

// ── Things that sit on pieces ───────────────────────────────────────────────────────────────────

/** Engine positions of a role, sorted ascending (this is the engine's slot order, see flow.ts). */
export function positionsWithRole(piece: PieceRef, role: PointRole): number[] {
  return templateOf(piece).points
    .filter(p => p.enabled && p.role === role)
    .map(p => p.position)
    .sort((a, b) => a - b);
}

/**
 * A piece as the buffer helpers need it: where it is, and (when known) its buffers, because the
 * material of a stub that carries a teleporter moves aside for it (teleportedMaterialWorld).
 */
export type BufferPiece = Pick<BoardPiece, 'type' | 'id' | 'coord' | 'rotation'> & Partial<Pick<BoardPiece, 'input' | 'output'>>;

/**
 * Where material in buffer slot `slot` sits. Input slot i belongs to the i-th input position
 * (engine order); the output slot sits on the output stub. Extra slots beyond the stubs line up
 * further in along the last stub. Mines (output buffer only, no stub) use the rayed hex's disc.
 * When the stub carries a teleporter, the teleporter stands where the material would be and the
 * material lies beside it (TELEPORTED_MATERIAL_SPOTS).
 */
export function bufferSlotWorld(
  piece: BufferPiece,
  buffer: 'input' | 'output',
  slot: number,
): XZ {
  if (piece.type === 'mine') {
    const pl = piecePlacement(piece);
    return modelToWorld(pl, MINE_HEX_MODEL_X[0] + slot * 12, 0);
  }
  const positions = positionsWithRole(piece, buffer === 'input' ? 'input_buffer' : 'output_buffer');
  if (positions.length === 0) return axialToWorld(piece.coord);
  const i = Math.min(slot, positions.length - 1);
  const extra = slot - i;
  if (extra === 0 && teleporterOn(buffer === 'input' ? piece.input : piece.output, i) !== null) {
    return teleportedMaterialWorld(piece, buffer, i);
  }
  return pointWorld(piece, positions[i]!, BUFFER_INSET + extra * 13);
}

/** Anchor of a whole buffer (for popovers and picking): centre of its slots. */
export function bufferAnchorWorld(
  piece: BufferPiece,
  buffer: 'input' | 'output',
): XZ {
  const buf = buffer === 'input' ? piece.input : piece.output;
  const n = Math.max(1, buf?.slots.length ?? 1);
  let x = 0, z = 0;
  for (let i = 0; i < n; i++) {
    const p = bufferSlotWorld(piece, buffer, i);
    x += p.x; z += p.z;
  }
  return { x: x / n, z: z / n };
}

/**
 * Teleporter model (public/models/teleporter.glb, from the designer's Teleporter.3mf): a little
 * arched block 15 mm long (model X) x 10.4 mm wide x 11.9 mm tall, with the round portal on its +X
 * end. On the table it stands on its own stub near the tile edge, lying along the stub's printed
 * black line with its portal facing the building (the owner's decisions of 2026-11-27), drawn at
 * three quarters of the print: about 11.3 x 7.8 x 8.9 mm.
 */
export const TELEPORTER_SCALE = 0.75;
/** Measured from teleporter.glb (unscaled): half its length (model X), half its width (Z), height. */
export const TELEPORTER_HALF_LENGTH = 7.5;
export const TELEPORTER_HALF_WIDTH = 5.2;
export const TELEPORTER_HEIGHT = 11.88;
/** Gap between the tile edge and the nearest corner of the teleporter's back end: near the edge, not against it. */
export const TELEPORTER_EDGE_GAP = 1.2;

/**
 * The portal on the teleporter's +X end, measured from teleporter.glb (model units, before
 * TELEPORTER_SCALE; checked by teleporter.test.ts): the round recess in the end face x = 7.5 is
 * centred 5.084 mm up, on the model's centre line (z = 0), with radius 4.384 mm; its swirl relief
 * rises from the floor at x = 4.0 to x = 6.5. The end face's outward normal is +X.
 */
export const PORTAL = { faceX: TELEPORTER_HALF_LENGTH, centreY: 5.084, radius: 4.384, reliefTopX: 6.5 } as const;

const unit = (x: number, z: number): XZ => { const l = Math.hypot(x, z) || 1; return { x: x / l, z: z / l }; };

/**
 * A printed stub's black line, near the tile edge: `angle` degrees from square to its edge,
 * towards the middle of the edge, and where its centre line crosses the stub's end (STUB_END_INSET
 * in from the edge): `cross` mm along the edge from the connection point, towards the middle.
 */
export interface StubLine { readonly angle: number; readonly cross: number }
const SQUARE_STUB: StubLine = { angle: 0, cross: 0 };
/**
 * The stubs that are not square to their edge, by input slot, measured from the tiles' black inlay
 * (the inlay-black part of tile-*.glb: the centre of the bar between the stub's end and the module
 * square, fitted along its length, leaving out the arrow barbs; teleporter.test.ts measures it
 * again from the model and checks this table within a degree). The Sphere Factory's input 2 and the
 * Tesseract Factory's inputs 2 and 3 slant towards the middle of their edge; every other input and
 * every output is square to its edge.
 */
export const STUB_LINES: Partial<Record<PieceType, ReadonlyArray<StubLine | undefined>>> = {
  sphereFact: [undefined, { angle: 21.5, cross: -0.61 }],
  tesseractFact: [undefined, { angle: 21.5, cross: -0.61 }, { angle: 16.5, cross: -0.47 }],
};

/** The stub frame of connection point `pos`: its hole on the edge, the inward unit vector, and the unit vector along the edge towards its middle. */
function stubFrame(piece: Pick<BoardPiece, 'type' | 'coord' | 'rotation'>, pos: number): { hole: XZ; inward: XZ; mid: XZ } {
  const f = pointFrame(piece.type, piece.rotation ?? 0, pos);
  const hole = pointWorld(piece, pos, 0);
  const middle = edgePoint(hexCentreOf(piece, f.hex), f.ve, 0.5, 0);
  const n = edgeNormal(f.ve);
  return { hole, inward: { x: -n.x, z: -n.z }, mid: unit(middle.x - hole.x, middle.z - hole.z) };
}

/**
 * The printed line of a stub (input `slot`, or the output) in world space: where its centre line
 * meets the stub's end (`start`), its inward unit direction along the line (`dir`), its slant from
 * square (`angle`, radians), and the stub frame (connection point, inward normal, towards the middle).
 */
export function stubLine(
  piece: Pick<BoardPiece, 'type' | 'id' | 'coord' | 'rotation'>, buffer: 'input' | 'output', slot = 0,
): { start: XZ; dir: XZ; angle: number; hole: XZ; inward: XZ; mid: XZ } {
  const positions = positionsWithRole(piece, buffer === 'input' ? 'input_buffer' : 'output_buffer');
  const i = Math.max(0, Math.min(slot, positions.length - 1));
  const s = stubFrame(piece, positions[i]!);
  const line = (buffer === 'input' ? STUB_LINES[piece.type]?.[i] : undefined) ?? SQUARE_STUB;
  const a = (line.angle * Math.PI) / 180;
  return {
    start: { x: s.hole.x + s.inward.x * STUB_END_INSET + s.mid.x * line.cross, z: s.hole.z + s.inward.z * STUB_END_INSET + s.mid.z * line.cross },
    dir: { x: s.inward.x * Math.cos(a) + s.mid.x * Math.sin(a), z: s.inward.z * Math.cos(a) + s.mid.z * Math.sin(a) },
    angle: a, ...s,
  };
}

/**
 * Teleporters that stand a little off the usual spot on their line (mm, by input slot): `along`
 * further in along the line, `side` across it towards the middle of the edge. On the Tesseract
 * Factory the lines of inputs 1 and 3 converge, and input 3's teleporter, on its line, would come
 * within 0.04 mm of input 1's material (when input 1 has no teleporter). Sliding along the line
 * does not help (the gap is across the line), so it stands 0.4 mm to the side, well inside the
 * 6.6 mm wide printed bar. Every other teleporter stands exactly on its line.
 */
export const TELEPORTER_NUDGE: Partial<Record<PieceType, ReadonlyArray<{ readonly along: number; readonly side: number } | undefined>>> = {
  tesseractFact: [undefined, undefined, { along: 0, side: 0.4 }],
};

/**
 * Where the material of a stub that carries a teleporter lies (the teleporter takes the
 * material's place on the stub): `in` mm in from the tile edge, `mid` mm along the edge towards
 * its middle (negative: towards its corner). The stub between the tile edge and the module square
 * is about 19 mm long, too short for a teleporter and a Plate one behind the other once a Control
 * Module turns to face the viewer, so the material lies beside the teleporter instead.
 */
interface MaterialSpot { readonly in: number; readonly mid: number }
const BESIDE_TELEPORTER: MaterialSpot = { in: BUFFER_INSET, mid: 10.2 };
/**
 * Spots that differ from BESIDE_TELEPORTER: the slanted stubs (input 2 of the Sphere Factory,
 * inputs 2 and 3 of the Tesseract Factory) leave room a little further in, and on the Tesseract
 * Factory the output's material goes the other way, clear of the meeple at the top right
 * (TESSERACT_MEEPLE_MODEL). Chosen so that, with a teleporter on any inputs and the output, the
 * material clears every teleporter, the other material, the Control Modules and the meeple at
 * every rotation and camera angle (teleporter.test.ts).
 */
const TELEPORTED_MATERIAL_SPOTS: Partial<Record<PieceType, { readonly input?: ReadonlyArray<MaterialSpot | undefined>; readonly output?: MaterialSpot }>> = {
  sphereFact: { input: [undefined, { in: 8.25, mid: 15.75 }] },
  tesseractFact: { input: [undefined, { in: 8.25, mid: 15.75 }, { in: 8.25, mid: 15.5 }], output: { in: 15.25, mid: -10.25 } },
};

/** Where the material of input `slot` (or of the output) lies when a teleporter stands on its stub. */
export function teleportedMaterialWorld(piece: Pick<BoardPiece, 'type' | 'id' | 'coord' | 'rotation'>, buffer: 'input' | 'output', slot = 0): XZ {
  const positions = positionsWithRole(piece, buffer === 'input' ? 'input_buffer' : 'output_buffer');
  const i = Math.max(0, Math.min(slot, positions.length - 1));
  const spots = TELEPORTED_MATERIAL_SPOTS[piece.type];
  const spot = (buffer === 'input' ? spots?.input?.[i] : spots?.output) ?? BESIDE_TELEPORTER;
  const s = stubFrame(piece, positions[i]!);
  return {
    x: s.hole.x + s.inward.x * spot.in + s.mid.x * spot.mid,
    z: s.hole.z + s.inward.z * spot.in + s.mid.z * spot.mid,
  };
}

/**
 * Where a teleporter stands: on its own stub (for an output, the output's stub; for an input, the
 * stub of input `slot`, the engine's slot order as bufferSlotWorld), centred on the stub's printed
 * black line and lying along it, its portal facing in towards the building, as near the tile edge
 * as leaves TELEPORTER_EDGE_GAP between the edge and its nearest back corner (6.8 mm in on a square
 * stub; TELEPORTER_NUDGE notes the one exception): material seems to come out of the portal into an
 * input, or to go from an output into it. The stub's material lies beside it
 * (teleportedMaterialWorld). It clears the material in the buffers, the Control Modules (one to
 * three), the meeple and the other teleporters on the building (checked by teleporter.test.ts).
 * Mines have no stubs and are never claimed, so they never carry a teleporter; the buffer's anchor
 * is used. Yaw is in Three.js's convention.
 */
export function teleporterPlacement(
  piece: BufferPiece,
  buffer: 'input' | 'output',
  slot = 0,
): Placement {
  const positions = piece.type === 'mine' ? [] : positionsWithRole(piece, buffer === 'input' ? 'input_buffer' : 'output_buffer');
  if (positions.length === 0) {
    const a = bufferAnchorWorld(piece, buffer);
    return { x: a.x, z: a.z, yaw: piecePlacement(piece).yaw };
  }
  const i = Math.max(0, Math.min(slot, positions.length - 1));
  const l = stubLine(piece, buffer, i);
  const hl = TELEPORTER_HALF_LENGTH * TELEPORTER_SCALE, hw = TELEPORTER_HALF_WIDTH * TELEPORTER_SCALE;
  const c = Math.cos(l.angle), s = Math.abs(Math.sin(l.angle));
  // Along the line from its start (STUB_END_INSET in) until the nearest back corner is the gap in.
  const nudge = (buffer === 'input' ? TELEPORTER_NUDGE[piece.type]?.[i] : undefined) ?? { along: 0, side: 0 };
  // Across the line, towards the middle of the edge (on a slanted line that also moves it in or
  // out a little, made up for along the line so the back corner keeps its gap).
  const w = { x: -l.dir.z, z: l.dir.x };
  const k = (w.x * l.mid.x + w.z * l.mid.z >= 0 ? 1 : -1) * nudge.side;
  const along = (TELEPORTER_EDGE_GAP - STUB_END_INSET + hl * c + hw * s - k * (w.x * l.inward.x + w.z * l.inward.z)) / c + nudge.along;
  const at = { x: l.start.x + l.dir.x * along + w.x * k, z: l.start.z + l.dir.z * along + w.z * k };
  // Model +X (the portal) maps to (cos yaw, -sin yaw): point it along the line, inwards.
  return { x: at.x, z: at.z, yaw: Math.atan2(-l.dir.z, l.dir.x) };
}

/**
 * The middle of the glowing portal of the Teleporter on that input (or the output), on the table
 * (mm): its +X end face, at the recess's centre height. Material supplied through the Teleporter
 * comes out here; a product sent to the owner goes in here.
 */
export function portalWorld(piece: BufferPiece, buffer: 'input' | 'output', slot = 0): { x: number; y: number; z: number } {
  const t = teleporterPlacement(piece, buffer, slot);
  const d = PORTAL.faceX * TELEPORTER_SCALE;
  return { x: t.x + Math.cos(t.yaw) * d, y: TILE_TOP + PORTAL.centreY * TELEPORTER_SCALE, z: t.z - Math.sin(t.yaw) * d };
}

/**
 * Meeple-slot icons on the mines' second hex, in model space (centres of the icon bounding boxes,
 * measured from the .glb files): slot 0 = the green material "+" (resource), slot 1 = the blue
 * stacked-squares "+" (upgrade). Checked by models.test.ts.
 */
export const MINE_SLOT_MODEL: Readonly<Record<'mine-1' | 'mine-2' | 'mine-3', readonly [XZ, XZ]>> = {
  'mine-1': [{ x: 12.7, z: -1.5 }, { x: 44.0, z: -1.5 }],
  'mine-2': [{ x: 13.05, z: -0.2 }, { x: 46.05, z: 0 }],
  'mine-3': [{ x: 12.95, z: 0.1 }, { x: 44.0, z: -1.45 }],
};

export function mineSlotWorld(piece: Pick<BoardPiece, 'type' | 'id' | 'coord' | 'rotation'>, slot: number): XZ {
  const m = mineModel(piece.id) as 'mine-1' | 'mine-2' | 'mine-3';
  const s = MINE_SLOT_MODEL[m][slot === 1 ? 1 : 0];
  return modelToWorld(piecePlacement(piece), s.x, s.z);
}

/**
 * The black square outline in the middle of a factory (where Control Modules sit), model space:
 * x -15..15, z -13..13 on all three factories; the Power Plant's panel block is the same size.
 */
export const MODULE_SQUARE = { halfX: 15, halfZ: 13 } as const;

/** Where a building's meeple stands, model space: below the module square, clear of the stubs. */
export const BUILDING_MEEPLE_MODEL: XZ = { x: 0, z: 21 };
/**
 * The Tesseract Factory's meeple stands at the top right instead: below the module square is
 * where the material of its third input lies when a teleporter stands on that input's stub
 * (RULES_CHANGES.md #55, TELEPORTED_MATERIAL_SPOTS), and the top right is the one place on that
 * tile clear of its three inputs, its output, their teleporters and their material.
 */
export const TESSERACT_MEEPLE_MODEL: XZ = { x: 17, z: -13 };

export function buildingMeepleWorld(piece: Pick<BoardPiece, 'type' | 'id' | 'coord' | 'rotation'>): XZ {
  const m = piece.type === 'tesseractFact' ? TESSERACT_MEEPLE_MODEL : BUILDING_MEEPLE_MODEL;
  return modelToWorld(piecePlacement(piece), m.x, m.z);
}

/** Control Module tile is 16 mm square; several claims shrink so they stay inside the square. */
export const MODULE_SIZE = 16;

/**
 * Offsets (in a frame turned to face the viewer) and scale for n claims on one building.
 * 1: full size in the middle. 2: side by side. 3: two over one. Always inside the 30 x 26 square,
 * where they lie unless a belt would cover them (modulePlace.ts: where the group lies, and its size).
 */
export function claimLayout(n: number): { readonly scale: number; readonly offsets: readonly XZ[] } {
  if (n <= 1) return { scale: 1, offsets: [{ x: 0, z: 0 }] };
  if (n === 2) return { scale: 0.82, offsets: [{ x: -7, z: 0 }, { x: 7, z: 0 }] };
  return { scale: 0.68, offsets: [{ x: -6, z: -5.8 }, { x: 6, z: -5.8 }, { x: 0, z: 5.8 }] };
}

// ── Belts ───────────────────────────────────────────────────────────────────────────────────────

export interface BeltCurve { readonly p0: XZ; readonly c0: XZ; readonly c1: XZ; readonly p1: XZ }

/**
 * Smooth curve for a belt between two connection points of one tile: leaves each hole heading
 * inwards. `inset` starts and ends the curve that far in from the hole centres, along the inward
 * normal (the straight, rigid end of a belt that holds its peg covers the first few millimetres).
 */
export function beltCurve(piece: Pick<BoardPiece, 'type' | 'coord' | 'rotation'>, from: number, to: number, inset = 0): BeltCurve {
  const n0 = edgeNormal(pointFrame(piece.type, piece.rotation ?? 0, from).ve);
  const n1 = edgeNormal(pointFrame(piece.type, piece.rotation ?? 0, to).ve);
  const h0 = pointWorld(piece, from);
  const h1 = pointWorld(piece, to);
  const p0 = { x: h0.x - n0.x * inset, z: h0.z - n0.z * inset };
  const p1 = { x: h1.x - n1.x * inset, z: h1.z - n1.z * inset };
  const d = Math.hypot(p1.x - p0.x, p1.z - p0.z);
  const k = d * 0.42;
  return {
    p0,
    c0: { x: p0.x - n0.x * k, z: p0.z - n0.z * k },
    c1: { x: p1.x - n1.x * k, z: p1.z - n1.z * k },
    p1,
  };
}

/**
 * How far a belt's ends reach past the tile edge onto the neighbouring piece (mm). The print's belt
 * reaches ~0.5 mm past the edge when its pegs sit in the holes; drawn a little longer so two belts
 * meeting at a shared edge visibly overlap and read as one chain.
 */
export const BELT_SPILL = 1.6;
/** The part of a belt end past the tile edge dips this far (mm) so it tucks under a belt it meets. */
export const BELT_TUCK = 0.3;
/** Thickness of the belt chain lying on a tile (measured from belt.glb; its pegs go down into the holes). */
export const BELT_THICKNESS = 1.5;

/** Outward edge normal at a connection point (the direction a belt end points). */
export function pointNormal(piece: Pick<BoardPiece, 'type' | 'coord' | 'rotation'>, pos: number): XZ {
  return edgeNormal(pointFrame(piece.type, piece.rotation ?? 0, pos).ve);
}

export function bezierAt(c: BeltCurve, t: number): XZ {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, e = t * t * t;
  return {
    x: a * c.p0.x + b * c.c0.x + d * c.c1.x + e * c.p1.x,
    z: a * c.p0.z + b * c.c0.z + d * c.c1.z + e * c.p1.z,
  };
}

/** Arc-length table: `n + 1` samples with cumulative length, for even spacing along the belt. */
export function sampleCurve(c: BeltCurve, n = 64): { readonly pts: XZ[]; readonly len: number[] } {
  const pts: XZ[] = [];
  const len: number[] = [];
  let acc = 0;
  for (let i = 0; i <= n; i++) {
    const p = bezierAt(c, i / n);
    if (i > 0) acc += Math.hypot(p.x - pts[i - 1]!.x, p.z - pts[i - 1]!.z);
    pts.push(p);
    len.push(acc);
  }
  return { pts, len };
}

/** Point and unit tangent at arc-length fraction s (0..1) of a sampled curve. */
export function curveFrameAt(sample: { readonly pts: XZ[]; readonly len: number[] }, s: number): { p: XZ; t: XZ } {
  const total = sample.len[sample.len.length - 1]!;
  const target = Math.min(Math.max(s, 0), 1) * total;
  let i = 1;
  while (i < sample.len.length - 1 && sample.len[i]! < target) i++;
  const l0 = sample.len[i - 1]!, l1 = sample.len[i]!;
  const f = l1 > l0 ? (target - l0) / (l1 - l0) : 0;
  const a = sample.pts[i - 1]!, b = sample.pts[i]!;
  const dx = b.x - a.x, dz = b.z - a.z;
  const dl = Math.hypot(dx, dz) || 1;
  return { p: { x: a.x + dx * f, z: a.z + dz * f }, t: { x: dx / dl, z: dz / dl } };
}

/** Distance from a world point to a belt's curve (for picking). */
export function distanceToCurve(c: BeltCurve, x: number, z: number, n = 32): number {
  let best = Infinity;
  let prev = bezierAt(c, 0);
  for (let i = 1; i <= n; i++) {
    const p = bezierAt(c, i / n);
    best = Math.min(best, distToSegment(x, z, prev, p));
    prev = p;
  }
  return best;
}

export function distToSegment(x: number, z: number, a: XZ, b: XZ): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
  return Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
}

// ── Whole-board extents and the things beside the board ────────────────────────────────────────

export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number }

export function unionBounds(a: Bounds, b: Bounds): Bounds {
  return { minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX), minZ: Math.min(a.minZ, b.minZ), maxZ: Math.max(a.maxZ, b.maxZ) };
}

/** True when `inner` lies inside `outer` (within eps mm). */
export function containsBounds(outer: Bounds, inner: Bounds, eps = 0.01): boolean {
  return inner.minX >= outer.minX - eps && inner.maxX <= outer.maxX + eps && inner.minZ >= outer.minZ - eps && inner.maxZ <= outer.maxZ + eps;
}

export function boardBounds(board: ReadonlyArray<Pick<BoardPiece, 'type' | 'coord' | 'rotation'>>): Bounds {
  const b: Bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const p of board) {
    for (const cell of pieceCells(p)) {
      const c = axialToWorld(cell);
      b.minX = Math.min(b.minX, c.x - APOTHEM);
      b.maxX = Math.max(b.maxX, c.x + APOTHEM);
      b.minZ = Math.min(b.minZ, c.z - HEX_RADIUS);
      b.maxZ = Math.max(b.maxZ, c.z + HEX_RADIUS);
    }
  }
  if (!Number.isFinite(b.minX)) return { minX: -HEX_RADIUS, maxX: HEX_RADIUS, minZ: -HEX_RADIUS, maxZ: HEX_RADIUS };
  return b;
}

/** Card size (standard poker card), for the Leverage deck and discard pile. */
export const CARD = { w: 63, d: 88, thickness: 0.32 } as const;
export const DIE_SIZE = 16;
/** A mine is two hexes side by side: 137.7 mm long. */
export const MINE_LENGTH = ACROSS_FLATS * 2;
/** Space between the ends of two mines lying on neighbouring piles. */
export const PILE_GAP = 14;

export interface SideLayout {
  readonly stacks: readonly [XZ, XZ, XZ];
  readonly deck: XZ;
  readonly discard: XZ;
  readonly dice: readonly XZ[];
  /** The dice drawn this many times the printed size (the introduction's pictures; the game: 1). */
  readonly diceScale?: number;
  /** The dice lie on the table only once rolled (the introduction's pictures; the game always shows them). */
  readonly diceRolledOnly?: boolean;
}

/** Space kept between the card piles and the board (they are at most ~15 mm tall). */
export const CARD_GAP = 22;
/** Extra room between a stack and the board beyond the ground the stack can hide. */
export const STACK_MARGIN = 8;

const pieceCount = (c: object): number => Object.values(c as Record<string, number | undefined>).reduce<number>((s, n) => s + (n ?? 0), 0);

/**
 * Height of the tallest pile at the start of a game: the fullest stack with a Mine lying on it,
 * or stack 1 (after the starting pieces left it) with its drawn piece floating above. Stacks only
 * shrink during a game, so this is the tallest a pile ever stands.
 */
export function tallestPile(playerCount: number): number {
  const n = (Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(playerCount))) as PlayerCount);
  const [s1, s2, s3] = STACK_COMPOSITION[n].map(pieceCount) as [number, number, number];
  const first = stackHeight(Math.max(0, s1 - pieceCount(STARTING_PIECES_PER_PLAYER) * n)) + REVEAL_LIFT + TILE_TOP;
  const locked = stackHeight(Math.max(s2, s3)) + TILE_TOP;
  return Math.max(first, locked);
}

/**
 * Ground a pile of height h hides behind it, seen at the camera's elevation: h / tan(elevation).
 * The stacks keep this far (plus a margin) from the board, so seen from any side of the table,
 * even from across the board, no stack covers a board piece.
 */
export function stackGap(playerCount: number, elevation = VIEW_ELEVATION): number {
  return tallestPile(playerCount) / Math.tan(elevation) + STACK_MARGIN;
}

/**
 * Where the stacks, card piles and dice go, around `bounds` (the board area the piles leave room
 * for, see framing.ts sideAnchor): the three stacks in a row behind the board, far enough that the
 * tallest of them hides no board piece from any side (stackGap); the Leverage deck and discard
 * pile left of the board, the dice under them, growing away from the board.
 */
export function sideLayout(bounds: Bounds, diceCount: number, portrait = false, playerCount = 4): SideLayout {
  if (portrait) return portraitSide(bounds, diceCount, playerCount);
  const left = bounds.minX - CARD_GAP - CARD.w / 2;
  const midZ = (bounds.minZ + bounds.maxZ) / 2;
  const midX = (bounds.minX + bounds.maxX) / 2;
  // A locked stack carries its two-hex mine centred on it (half a hex overhanging on each side),
  // so neighbouring stacks are a mine's length apart plus a gap.
  const gapX = MINE_LENGTH + PILE_GAP;
  // Stacks and the mines on them reach HEX_RADIUS either side of their centre along Z.
  const rowZ = bounds.minZ - stackGap(playerCount) - HEX_RADIUS;
  const firstX = midX - gapX;
  const stacks: [XZ, XZ, XZ] = [
    { x: firstX, z: rowZ },
    { x: firstX + gapX, z: rowZ },
    { x: firstX + 2 * gapX, z: rowZ },
  ];
  const deck = { x: left, z: midZ - CARD.d * 0.58 };
  const discard = { x: left, z: midZ + CARD.d * 0.58 };
  const dice: XZ[] = [];
  // The first die where it always was; more dice go further left, never up to the board's edge.
  for (let i = 0; i < diceCount; i++) dice.push({ x: left - 22 - i * (DIE_SIZE * 2.1), z: discard.z + CARD.d / 2 + 28 + (i % 2) * 6 });
  return { stacks, deck, discard, dice };
}

/** Narrow (portrait) screens: stacks behind the board as usual, cards and dice in front of it. */
function portraitSide(bounds: Bounds, diceCount: number, playerCount: number): SideLayout {
  const wide = sideLayout(bounds, 0, false, playerCount);
  const midX = (bounds.minX + bounds.maxX) / 2;
  const rowZ = bounds.maxZ + CARD_GAP + CARD.d / 2;
  const deck = { x: midX - CARD.w * 0.6 - 30, z: rowZ };
  const discard = { x: midX + CARD.w * 0.6 - 30, z: rowZ };
  const dice: XZ[] = [];
  for (let i = 0; i < diceCount; i++) dice.push({ x: discard.x + CARD.w / 2 + 26 + (i % 2) * 22, z: rowZ - 22 + i * 22 });
  return { stacks: wide.stacks, deck, discard, dice };
}

/** Space kept between the set-aside pile of the setup and the board's edge (mm). */
export const ASIDE_GAP = 14;

/**
 * Where the set-aside pile of the setup stands (setup.ts): the starting pieces lifted off stack 1
 * lie there face up for a moment before they go round the first Mine. It is not part of the game
 * state. Between the stacks and the board, in front of the gap between stacks 1 and 2 (towards the
 * Mine), close to the board's edge so it stays in view when a phone held upright frames little more
 * than the board. `board`: the bounds of the board in its starting position.
 */
export function asidePileAt(side: SideLayout, board: Bounds): XZ {
  const [s0, s1] = side.stacks;
  // The stacks' edge towards the board, and the nearest the pile's centre may come to each.
  const stacksFront = Math.max(s0.z, s1.z) + HEX_RADIUS;
  const nearBoard = board.minZ - ASIDE_GAP - HEX_RADIUS;
  const nearStacks = stacksFront + ASIDE_GAP + HEX_RADIUS;
  // Too little room for both gaps (never at the start of a game): halfway between.
  const z = nearBoard >= nearStacks ? nearBoard : (stacksFront + board.minZ) / 2;
  return { x: (s0.x + s1.x) / 2, z };
}

const AXIAL_DIRS: readonly HexCoord[] = [{ q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 }, { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 }];

/** A pile (a hex lying at `p`) keeps clear of the stacks (with a Mine lying across one), the card piles and the dice. */
export function asideClear(side: SideLayout, p: XZ): boolean {
  const hexClear = (c: XZ): boolean => Math.hypot(p.x - c.x, p.z - c.z) >= 2 * APOTHEM - 0.01;
  const boxClear = (c: XZ, hw: number, hd: number): boolean => Math.abs(p.x - c.x) >= HEX_RADIUS + hw || Math.abs(p.z - c.z) >= HEX_RADIUS + hd;
  for (const s of side.stacks) {
    if (!hexClear(s) || !hexClear({ x: s.x - APOTHEM, z: s.z }) || !hexClear({ x: s.x + APOTHEM, z: s.z })) return false;
  }
  if (!boxClear(side.deck, CARD.w / 2, CARD.d / 2) || !boxClear(side.discard, CARD.w / 2, CARD.d / 2)) return false;
  return side.dice.every(d => boxClear(d, DIE_SIZE, DIE_SIZE));
}

/**
 * Spots for the set-aside pile of the setup, best first: asidePileAt, then the free spaces right
 * next to the board, nearest stack 1 first, each clear of the stacks, the card piles and the dice.
 * The table takes the first one in view (a phone held upright may frame little more than the board).
 */
export function asideCandidates(side: SideLayout, board: ReadonlyArray<Pick<BoardPiece, 'type' | 'coord' | 'rotation'>>): XZ[] {
  const first = asidePileAt(side, boardBounds(board));
  const taken = new Set(board.flatMap(p => pieceCells(p)).map(c => `${c.q},${c.r}`));
  const free = new Map<string, XZ>();
  for (const k of taken) {
    const [q, r] = k.split(',').map(Number) as [number, number];
    for (const d of AXIAL_DIRS) {
      const key = `${q + d.q},${r + d.r}`;
      if (!taken.has(key)) free.set(key, axialToWorld({ q: q + d.q, r: r + d.r }));
    }
  }
  const s0 = side.stacks[0];
  const next = [...free.values()].filter(p => asideClear(side, p))
    .sort((a, b) => Math.hypot(a.x - s0.x, a.z - s0.z) - Math.hypot(b.x - s0.x, b.z - s0.z) || a.x - b.x || a.z - b.z);
  return [first, ...next];
}

/** Height of a face-down stack of n tiles. */
export function stackHeight(n: number): number {
  return n * TILE_TOP;
}

// ── Draw piles: which top piece is face-up ──────────────────────────────────────────────────────

/** How far above its pile a drawn (face-up) piece floats, as if held in the hand. */
export const REVEAL_LIFT = 16;

/**
 * The state fields revealedStack reads. `drawnStackIndex` is optional so this compiles whether or
 * not the engine's GameState has the field yet.
 */
export interface RevealInput {
  readonly phase: string;
  readonly pendingMineIds: ReadonlyArray<string>;
  readonly stacks: ReadonlyArray<{ readonly available: boolean; readonly pieces: ReadonlyArray<unknown> }>;
  readonly drawnStackIndex?: number | null;
}

/**
 * Which pile's top piece is face-up for everyone (the piece drawn this turn), or null when every
 * pile is face-down. Only in the 'placePiece' phase with no mine waiting to be placed: the pile the
 * player drew from (drawnStackIndex), otherwise the single open non-empty pile if there is exactly
 * one. Mirrors the engine's revealedStack(state).
 */
export function revealedStack(state: RevealInput): 0 | 1 | 2 | null {
  if (state.phase !== 'placePiece' || state.pendingMineIds.length > 0) return null;
  const drawn = state.drawnStackIndex;
  if (drawn === 0 || drawn === 1 || drawn === 2) return (state.stacks[drawn]?.pieces.length ?? 0) > 0 ? drawn : null;
  const open: number[] = [];
  state.stacks.forEach((s, i) => { if (s.available && s.pieces.length > 0) open.push(i); });
  return open.length === 1 && open[0]! <= 2 ? open[0] as 0 | 1 | 2 : null;
}

/**
 * Height of the top of pile i: including the drawn piece floating above it, or a Mine lying on it
 * (for picking, the glow and framing; TableScene.stackTopY).
 */
export function pileTopY(game: RevealInput & Pick<GameState, 'stacks' | 'unplacedMines' | 'pendingMineIds'>, i: number): number {
  const n = game.stacks[i]?.pieces.length ?? 0;
  const rev = revealedStack(game);
  const top = rev === null ? undefined : game.stacks[rev]?.pieces[0];
  if (rev === i && top && top.type !== 'mine') return stackHeight(n - 1) + REVEAL_LIFT + TILE_TOP;
  const lockedBy = [...game.unplacedMines.map(m => m.id), ...game.pendingMineIds].some(id => id.endsWith(String(i + 1)));
  return stackHeight(n) + (lockedBy && i > 0 ? TILE_TOP : 0);
}

/** A mine that has dropped but is not placed yet hovers this far above its pile. */
export const PENDING_MINE_LIFT = 8;

/**
 * Where a mine lying on its pile sits (mine 2 on pile 2, mine 3 on pile 3): centred over the pile
 * (model origin, between its two hexes, over the pile centre), y = top of the pile.
 */
export function minePileAt(side: SideLayout, game: Pick<GameState, 'stacks'>, mineId: string): { x: number; y: number; z: number } {
  const idx = Math.min(2, Math.max(0, Number(/(\d+)$/.exec(mineId)?.[1] ?? '2') - 1));
  const at = side.stacks[idx]!;
  return { x: at.x, y: stackHeight(game.stacks[idx]?.pieces.length ?? 0), z: at.z };
}

/** Where the drawn piece floats: over pile `index` whose pile (including the drawn piece) holds n tiles. */
export function revealedPose(side: SideLayout, index: number, n: number): { x: number; y: number; z: number } {
  const at = side.stacks[index] ?? { x: 0, z: 0 };
  return { x: at.x, y: stackHeight(Math.max(0, n - 1)) + REVEAL_LIFT, z: at.z };
}

/**
 * Every piece on the board plus everything beside it, for framing the camera. `area` is the board
 * area the piles are laid out around (default: the board's own bounds); it is included too.
 */
export function tableBounds(
  game: Pick<GameState, 'board' | 'mineCount'> & { readonly players?: ReadonlyArray<unknown> },
  portrait = false,
  area?: Bounds,
): Bounds {
  const board = boardBounds(game.board);
  const b = area ? unionBounds(board, area) : board;
  const side = sideLayout(b, game.mineCount, portrait, game.players?.length ?? 4);
  const out = { ...b };
  const grow = (p: XZ, rx: number, rz: number): void => {
    out.minX = Math.min(out.minX, p.x - rx);
    out.maxX = Math.max(out.maxX, p.x + rx);
    out.minZ = Math.min(out.minZ, p.z - rz);
    out.maxZ = Math.max(out.maxZ, p.z + rz);
  };
  // A locked stack carries its mine centred on it, reaching half a hex past the pile on each side.
  for (const s of side.stacks) grow(s, MINE_LENGTH / 2 + 3, HEX_RADIUS * 1.05);
  grow(side.deck, CARD.w / 2, CARD.d / 2);
  grow(side.discard, CARD.w / 2, CARD.d / 2);
  for (const d of side.dice) grow(d, DIE_SIZE, DIE_SIZE);
  return out;
}
