// Where a building's Control Modules lie on its tile. The number on a Control Module decides when
// the building runs, so no belt may ever cover it:
//   1. 'middle': in the middle of the tile, inside the printed square, when no belt comes near them.
//   2. 'clear': a belt would cover one, so the modules move together to the nearest place on the
//      tile that is clear of every belt, the stubs and their material, the Teleporters, the meeple's
//      place and the free belt holes; they may shrink a little (never below MODULE_MIN_SCALE).
//   3. 'onTop': no such place, so they lie flat on top of the belts, where they hide the least of them.
//
// One place for everyone, whatever the camera: modules turn about the middle of their group to face
// the viewer, so the group is treated as the circle it turns in (moduleReach) and what is clear at
// one camera angle is clear at all of them. The place follows from the state alone (building type, how many
// claims, its belts in laying order, its Teleporters), is worked out in the tile's own frame (it
// turns with the tile) and is remembered, so it costs nothing until one of those changes.
// Everything that draws or points at a module reads it from here (modulePlace, modulePoses).
// Pure maths on the layout (no Three.js), so it can be tested without WebGL.

import type { Belt, BoardPiece, GameState, PieceType } from '../engine/state';
import { teleporterOn } from '../engine/rules/teleporters';
import { BELT_WIDTH, liftAtFraction, liftProfiles, type LiftProfile } from './beltLift';
import {
  APOTHEM, BELT_THICKNESS, BUFFER_MATERIAL_SCALE, MODULE_SIZE, MODULE_SQUARE, STUB_END_INSET, TELEPORTER_HALF_LENGTH,
  TELEPORTER_HALF_WIDTH, TELEPORTER_HEIGHT, TELEPORTER_SCALE, TILE_TOP,
  beltCurve, bufferSlotWorld, buildingMeepleWorld, claimLayout, edgeNormal, modelToWorld, piecePlacement, pointNormal,
  pointRole, pointWorld, positionsWithRole, sampleCurve, stubLine, teleporterPlacement, type XZ,
} from './layout';

/** The smallest the modules are drawn, as a share of their usual size (claimLayout). */
export const MODULE_MIN_SCALE = 0.8;
/** Thickness of a Control Module at full size (measured from control-module.glb). */
export const MODULE_THICKNESS = 2;
/** Radius of its rounded corners (measured: its corners lie 10.48 mm from its middle). */
const MODULE_CORNER = 2;
/** Smallest gap between the modules and a belt beside them (mm). */
export const MODULE_BELT_GAP = 0.4;
/** Gap between the highest belt under the modules and the modules on top of it (mm). */
export const MODULE_TOP_GAP = 0.15;
/** Gap between the modules and everything else on the tile (mm). */
const THING_GAP = 1;
/** Gap between the modules and the tile's edge (mm). */
const EDGE_GAP = 1;
/** The meeple turns to face the viewer too: the circle it turns in (measured from meeple.glb). */
export const MEEPLE_REACH = 11.45;
/** Footprint of the largest material piece in a buffer (half sizes, as drawn, lying as the tile does). */
const MATERIAL_HALF: XZ = { x: 8.23 * BUFFER_MATERIAL_SCALE, z: 7 * BUFFER_MATERIAL_SCALE };
/** Height of a Tesseract in a Tesseract Factory's output as drawn: the one material taller than a module by much. */
const TESSERACT_HEIGHT = 11.5 * BUFFER_MATERIAL_SCALE;
/** A free belt hole and the glow on it when it can be chosen keep this much room (mm from its middle). */
const HOLE_REACH = 4.5;
/** Half the width of a stub's printed black bar (mm). */
const STUB_HALF = 3.3;
/** Seen at the usual height angle (45 degrees), a thing hides as much ground behind it as it is tall; the numeral starts this far in from the module's edge. */
const NUMERAL_INSET = 2.5;
/** The straight, rigid end of a drawn belt, from its hole inwards (scene.ts bendBeltItems: half a peg plus 0.6 mm). */
const BELT_RIGID = 2.9;
/** Millimetres further from the middle the modules go rather than shrink by all of their size (0.1 smaller = 4 mm). */
const SHRINK_COST = 40;
/** A module's square covers about as much belt as a circle this share of the one it turns in. */
const SQUARE_PART = 0.86;
/** Spacing of the places tried (mm). */
const STEP = 1.5;

/** Where the modules of a building lie, in its tile's own frame (model space, as at rotation 0). */
export interface ModuleSpot {
  readonly kind: 'middle' | 'clear' | 'onTop';
  /** The middle of the group. */
  readonly x: number;
  readonly z: number;
  /** Their size, as a share of claimLayout's for that many. */
  readonly scale: number;
  /** How far above the tile they lie (0 unless on top of belts). */
  readonly up: number;
}

/** Radius of the circle `n` modules turn in about the middle of their group, at claimLayout's size. */
export function moduleReach(n: number): number {
  const lay = claimLayout(n);
  const k = MODULE_SIZE / 2 - MODULE_CORNER;
  let r = 0;
  for (const o of lay.offsets) r = Math.max(r, Math.hypot(Math.abs(o.x) + k * lay.scale, Math.abs(o.z) + k * lay.scale) + MODULE_CORNER * lay.scale);
  return r;
}

type Local = Pick<BoardPiece, 'type' | 'id' | 'coord' | 'rotation'>;
/** One belt's drawn centre line: points with the height of the belt's top above the tile there. */
interface Strip { readonly pts: readonly { readonly x: number; readonly z: number; readonly top: number }[] }

/** A belt as drawn: straight ends out to the tile's edge and the curve between them. */
function stripOf(piece: Local, from: number, to: number, lift: LiftProfile | null): Strip {
  const h0 = pointWorld(piece, from), h1 = pointWorld(piece, to);
  const h = Math.min(BELT_RIGID, Math.hypot(h1.x - h0.x, h1.z - h0.z) * 0.3);
  const s = sampleCurve(beltCurve(piece, from, to, h), 40);
  const len = s.len[s.len.length - 1]!;
  const end = (p: XZ, pos: number): { x: number; z: number; top: number } => {
    const n = pointNormal(piece, pos);
    return { x: p.x + n.x * 4.65, z: p.z + n.z * 4.65, top: BELT_THICKNESS };
  };
  return {
    pts: [
      end(h0, from),
      ...s.pts.map((p, i) => ({ x: p.x, z: p.z, top: BELT_THICKNESS + (lift ? liftAtFraction(lift, (h + s.len[i]!) / (2 * h + len)) : 0) })),
      end(h1, to),
    ],
  };
}

/** Something the modules keep clear of: distance to its footprint, and the gap to keep (mm). */
interface Keep { readonly dist: (x: number, z: number) => number; readonly gap: number }

/** A box turned as Three.js's yaw turns a model. */
function box(c: XZ, yaw: number, hx: number, hz: number, gap: number): Keep {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  return {
    gap,
    dist: (x, z): number => {
      const dx = x - c.x, dz = z - c.z;
      const u = Math.abs(dx * cos - dz * sin) - hx, v = Math.abs(dx * sin + dz * cos) - hz;
      return u > 0 && v > 0 ? Math.hypot(u, v) : Math.max(u, v);
    },
  };
}
const disc = (c: XZ, r: number, gap: number): Keep => ({ gap, dist: (x, z): number => Math.hypot(x - c.x, z - c.z) - r });

/** Extra room beside a thing `h` mm tall, so it does not hide a numeral behind it at the usual view. */
const behind = (h: number): number => Math.max(0, h - MODULE_THICKNESS - NUMERAL_INSET);

/** Everything on a building the modules keep clear of, apart from its belts. */
function keepsOf(piece: BoardPiece, used: ReadonlySet<number>): Keep[] {
  const out: Keep[] = [disc(buildingMeepleWorld(piece), MEEPLE_REACH, 0.5)];
  for (const which of ['input', 'output'] as const) {
    const positions = positionsWithRole(piece, which === 'input' ? 'input_buffer' : 'output_buffer');
    positions.forEach((_, slot) => {
      const at = bufferSlotWorld(piece, which, slot);
      const tall = piece.type === 'tesseractFact' && which === 'output';
      out.push(box(at, 0, MATERIAL_HALF.x, MATERIAL_HALF.z, THING_GAP + (tall ? behind(TESSERACT_HEIGHT) : 0)));
      // The stub's black bar, from the tile's edge to the printed square.
      const l = stubLine(piece, which, slot);
      let len = 0;
      while (len < 30) {
        const x = l.start.x + l.dir.x * len, z = l.start.z + l.dir.z * len;
        if (Math.abs(x) <= MODULE_SQUARE.halfX && Math.abs(z) <= MODULE_SQUARE.halfZ) break;
        len += 0.5;
      }
      const a = -STUB_END_INSET;
      const mid = { x: l.start.x + (l.dir.x * (len + a)) / 2, z: l.start.z + (l.dir.z * (len + a)) / 2 };
      out.push(box(mid, Math.atan2(-l.dir.z, l.dir.x), (len - a) / 2, STUB_HALF, 0.3));
      if (teleporterOn(which === 'input' ? piece.input : piece.output, slot) !== null) {
        const t = teleporterPlacement(piece, which, slot);
        out.push(box(t, t.yaw, TELEPORTER_HALF_LENGTH * TELEPORTER_SCALE, TELEPORTER_HALF_WIDTH * TELEPORTER_SCALE, THING_GAP + behind(TELEPORTER_HEIGHT * TELEPORTER_SCALE)));
      }
    });
  }
  // Belt holes still free: a belt can be laid there, and the hole lights when it can be chosen.
  for (let pos = 0; pos < 12; pos++) {
    if (!used.has(pos) && pointRole(piece, pos) === 'belt') out.push(disc(pointWorld(piece, pos), HOLE_REACH, 0));
  }
  return out;
}

/** Distance from a point to a segment, and how far along it (0..1). */
function toSegment(x: number, z: number, a: XZ, b: XZ): { d: number; t: number } {
  const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
  return { d: Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)), t };
}

const NORMALS = [0, 1, 2, 3, 4, 5].map(edgeNormal);

/** The room round (x, z) up to the belts: the largest circle that keeps clear of them all. */
function beltRoom(strips: readonly Strip[], x: number, z: number): number {
  let room = Infinity;
  for (const s of strips) {
    for (let i = 1; i < s.pts.length; i++) {
      const a = s.pts[i - 1]!, b = s.pts[i]!;
      const { d } = toSegment(x, z, a, b);
      // An arch taller than a module also hides a little of the ground behind it.
      const extra = Math.max(0, Math.max(a.top, b.top) - MODULE_THICKNESS * MODULE_MIN_SCALE * 0.68 - 0.5);
      room = Math.min(room, d - BELT_WIDTH / 2 - Math.max(MODULE_BELT_GAP, extra));
    }
  }
  return room;
}

function thingRoom(keeps: readonly Keep[], x: number, z: number): number {
  let room = Infinity;
  for (const n of NORMALS) room = Math.min(room, APOTHEM - EDGE_GAP - (x * n.x + z * n.z));
  for (const k of keeps) room = Math.min(room, k.dist(x, z) - k.gap);
  return room;
}

/** Millimetres of belt a circle of radius `r * SQUARE_PART` covers, and the highest belt top the circle of radius `r` reaches. */
function covered(strips: readonly Strip[], x: number, z: number, r: number): { hidden: number; top: number } {
  let hidden = 0, top = 0;
  for (const s of strips) {
    for (let i = 1; i < s.pts.length; i++) {
      const a = s.pts[i - 1]!, b = s.pts[i]!;
      const { d } = toSegment(x, z, a, b);
      if (d < r + BELT_WIDTH / 2 + 1) top = Math.max(top, a.top, b.top);
      if (d < r * SQUARE_PART) hidden += Math.hypot(b.x - a.x, b.z - a.z);
    }
  }
  return { hidden, top };
}

/** Places to try, nearest the middle first (always in the same order). */
const TRIES: readonly XZ[] = ((): XZ[] => {
  const out: XZ[] = [];
  const n = Math.ceil(APOTHEM / STEP);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) out.push({ x: i * STEP, z: j * STEP });
  return out.filter((p) => Math.hypot(p.x, p.z) < APOTHEM).sort((a, b) => (a.x * a.x + a.z * a.z) - (b.x * b.x + b.z * b.z) || a.z - b.z || a.x - b.x);
})();

const MIDDLE: ModuleSpot = { kind: 'middle', x: 0, z: 0, scale: 1, up: 0 };

/** The place for `n` modules on `piece` (in the tile's own frame: rotation 0 at the origin) with these belts. */
function findSpot(piece: BoardPiece, n: number, belts: readonly { from: number; to: number }[]): ModuleSpot {
  const lifts = belts.length > 1 ? liftProfiles(belts.map(b => ({ piece, ...b }))) : [];
  const strips = belts.map((b, i) => stripOf(piece, b.from, b.to, lifts[i] ?? null));
  const reach = moduleReach(n);
  if (beltRoom(strips, 0, 0) >= reach) return MIDDLE;
  const keeps = keepsOf(piece, new Set(belts.flatMap(b => [b.from, b.to])));
  const least = reach * MODULE_MIN_SCALE;
  let clear: ModuleSpot | null = null, clearCost = Infinity;
  const open: { p: XZ; room: number }[] = [{ p: { x: 0, z: 0 }, room: Infinity }];
  for (const p of TRIES) {
    const dist = Math.hypot(p.x, p.z);
    const things = p.x === 0 && p.z === 0 ? Infinity : thingRoom(keeps, p.x, p.z);
    if (things < least) continue;
    if (dist > 0) open.push({ p, room: things });
    if (dist >= clearCost) continue;
    const room = Math.min(things, beltRoom(strips, p.x, p.z));
    if (room < least) continue;
    const scale = Math.min(1, room / reach);
    const cost = dist + SHRINK_COST * (1 - scale);
    if (cost < clearCost - 1e-6) { clearCost = cost; clear = { kind: 'clear', x: p.x, z: p.z, scale, up: 0 }; }
  }
  if (clear) return clear;
  // On top of the belts, where the modules hide the least of them, the nearer to the middle the better.
  let best: ModuleSpot | null = null, bestCost = Infinity;
  for (const { p, room } of open) {
    const scale = Math.min(1, room / reach);
    const { hidden, top } = covered(strips, p.x, p.z, reach * scale);
    const cost = hidden + 0.5 * Math.hypot(p.x, p.z) + SHRINK_COST * (1 - scale);
    if (cost < bestCost - 1e-6) { bestCost = cost; best = { kind: 'onTop', x: p.x, z: p.z, scale, up: top + MODULE_TOP_GAP }; }
  }
  return best!;
}

// ── The places of a game's buildings ──────────────────────────────────────────────────────────

/** Remembered places, by what decides them (never more than a few hundred in a game). */
const spots = new Map<string, ModuleSpot>();
const SPOTS_KEPT = 4000;

type Game = Pick<GameState, 'belts'>;
const beltsOn = new WeakMap<readonly Belt[], Map<string, { from: number; to: number }[]>>();

function beltsOf(game: Game, pieceId: string): readonly { from: number; to: number }[] {
  let by = beltsOn.get(game.belts);
  if (!by) {
    by = new Map();
    for (const b of game.belts) {
      const e = { from: b.fromPoint, to: b.toPoint };
      const list = by.get(b.pieceId);
      if (list) list.push(e); else by.set(b.pieceId, [e]);
    }
    beltsOn.set(game.belts, by);
  }
  return by.get(pieceId) ?? [];
}

const teleporterKey = (b: BoardPiece['input']): string => (b ? b.slots.map((_, i) => (teleporterOn(b, i) !== null ? '1' : '0')).join('') : '');

/** Where `n` modules (by default as many as claim it) lie on a building, in its tile's own frame. */
export function moduleSpot(game: Game | null, piece: BoardPiece, n = piece.claims.length): ModuleSpot {
  const belts = game ? beltsOf(game, piece.id) : [];
  if (belts.length === 0 || piece.type === 'mine') return MIDDLE;
  const count = Math.min(3, Math.max(1, n));
  const key = `${piece.type}|${count}|${teleporterKey(piece.input)}|${teleporterKey(piece.output)}|${belts.map(b => `${b.from}-${b.to}`).join(',')}`;
  let spot = spots.get(key);
  if (!spot) {
    spot = findSpot({ ...piece, type: piece.type as Exclude<PieceType, 'mine'>, coord: { q: 0, r: 0 }, rotation: 0 }, count, belts);
    if (spots.size >= SPOTS_KEPT) spots.clear();
    spots.set(key, spot);
  }
  return spot;
}

/** One module on the table: its middle (x, z), the height of its underside, and its size (1: as printed). */
export interface ModulePose { readonly x: number; readonly y: number; readonly z: number; readonly s: number }

/** Where the middle of a building's modules is on the table, the height of their underside, and their size (a share of claimLayout's). */
export function modulePlace(game: Game | null, piece: BoardPiece, n = piece.claims.length): ModulePose {
  const spot = moduleSpot(game, piece, n);
  const w = modelToWorld(piecePlacement(piece), spot.x, spot.z);
  return { x: w.x, y: TILE_TOP + spot.up, z: w.z, s: spot.scale };
}

/** Where module `index` of `n` on a building lies, for a viewer at camera azimuth `az`. */
export function modulePose(game: Game | null, piece: BoardPiece, index: number, az: number, n = piece.claims.length): ModulePose {
  const at = modulePlace(game, piece, n);
  const lay = claimLayout(Math.max(1, n));
  const off = lay.offsets[index] ?? { x: 0, z: 0 };
  const w = modelToWorld({ x: at.x, z: at.z, yaw: az }, off.x * at.s, off.z * at.s);
  return { x: w.x, y: at.y, z: w.z, s: lay.scale * at.s };
}

/** Whether the group of modules on a building lies elsewhere on its tile, higher or at another size than in an earlier state, for any reason but how many there are. */
export function modulesMoved(before: Game, was: BoardPiece, after: Game, now: BoardPiece): boolean {
  if (was.claims.length === 0 || now.claims.length === 0) return false;
  const a = moduleSpot(before, was), b = moduleSpot(after, now);
  return a.x !== b.x || a.z !== b.z || a.up !== b.up || a.scale !== b.scale;
}

/**
 * Whether a tap lands on a Control Module that does not lie in the middle of its tile. `at(h)`:
 * where the tap's ray is `h` mm above the tile's top (the module is hit on its upper face).
 */
export function onModule(game: Game, piece: BoardPiece, az: number, at: (h: number) => XZ): boolean {
  if (piece.claims.length === 0 || moduleSpot(game, piece).kind === 'middle') return false;
  return piece.claims.some((_, i) => {
    const m = modulePose(game, piece, i, az);
    const p = at(m.y - TILE_TOP + MODULE_THICKNESS * m.s);
    const dx = p.x - m.x, dz = p.z - m.z, half = (MODULE_SIZE / 2) * m.s;
    const cos = Math.cos(az), sin = Math.sin(az);
    return Math.abs(dx * cos - dz * sin) <= half && Math.abs(dx * sin + dz * cos) <= half;
  });
}

/**
 * How far material travelling along a belt rises over modules lying on top of the belts (mm above
 * a flat belt), so it passes over them instead of through them: a short ramp up to their upper
 * face. Null when the modules of this piece lie on no belt.
 */
export function liftOverModules(game: Game, piece: BoardPiece): ((p: XZ) => number) | null {
  if (piece.claims.length === 0 || moduleSpot(game, piece).kind !== 'onTop') return null;
  const n = Math.min(3, piece.claims.length), at = modulePlace(game, piece);
  const r = moduleReach(n) * at.s, h = at.y - TILE_TOP + MODULE_THICKNESS * claimLayout(n).scale * at.s - BELT_THICKNESS;
  const RAMP = 5;
  return (p) => {
    const t = Math.min(1, Math.max(0, (r + RAMP - Math.hypot(p.x - at.x, p.z - at.z)) / RAMP));
    return h * t * t * (3 - 2 * t);
  };
}
