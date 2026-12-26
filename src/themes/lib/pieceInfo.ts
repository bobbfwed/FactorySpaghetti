// PieceInfo of every kind of piece, worked out from the game's own geometry (src/table/layout.ts)
// and rules data (src/engine/config.ts), in the model frame.

import { FACTORY_POWER_COST, FACTORY_RECIPES } from '../../engine/config';
import type { BoardPiece } from '../../engine/state';
import { MINE_UPGRADE_REWARDS } from '../../engine';
import {
  MINE_SLOT_MODEL, MODULE_SQUARE, POINT_INSET, TELEPORTER_HALF_LENGTH, TELEPORTER_SCALE, bufferSlotWorld, buildingMeepleWorld, edgeNormal, hexCentreOf, hexCorner, piecePlacement,
  pointCount, pointFrame, pointRole, pointWorld, positionsWithRole, stubLine, worldToModel, type XZ,
} from '../../table/layout';
import { PIECE_KINDS, type Track, type Edge, type P2, type PieceInfo, type PieceKind, type Port, type Stub } from './types';

/** A piece of that kind lying at the origin, unturned. */
export function localPiece(kind: PieceKind): BoardPiece {
  const mine = kind.startsWith('mine');
  return { id: mine ? kind : `local-${kind}`, type: mine ? 'mine' : kind as BoardPiece['type'], coord: { q: 0, r: 0 }, rotation: 0, claims: [], input: null, output: null };
}

export const kindOf = (p: Pick<BoardPiece, 'type' | 'id'>): PieceKind =>
  (p.type === 'mine' ? (p.id === 'mine-2' || p.id === 'mine-3' ? p.id : 'mine-1') : p.type);

/**
 * The ways in and out of buildings and Mines are curves of the same family as the belts (beltCurve in
 * src/table/layout.ts): square to the tile's edge and straight as far as a belt's hole lies in from it,
 * then a cubic curve whose handles are BELT_HANDLE of the distance. So a way goes on across an edge as if
 * one belt ran through.
 */
export const JOIN_STRAIGHT = POINT_INSET;
const BELT_HANDLE = 0.42;

/** A cubic curve from `a` (leaving in direction `da`) to `b` (arriving in direction `db`), without its first point. `ka`, `kb`: the handles, as parts of the distance. */
function bend(a: P2, da: P2, b: P2, db: P2, ka = BELT_HANDLE, kb = BELT_HANDLE, n = 16): P2[] {
  const l = Math.hypot(b.x - a.x, b.z - a.z), p = { x: a.x + da.x * l * ka, z: a.z + da.z * l * ka }, q = { x: b.x - db.x * l * kb, z: b.z - db.z * l * kb };
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 1) / n, u = 1 - t, f = (k: 'x' | 'z'): number => u * u * u * a[k] + 3 * u * u * t * p[k] + 3 * u * t * t * q[k] + t * t * t * b[k];
    return i === n - 1 ? b : { x: f('x'), z: f('z') };
  });
}
/** A unit vector `deg` degrees from +x towards +z. */
const heading = (deg: number): P2 => ({ x: Math.cos((deg * Math.PI) / 180), z: Math.sin((deg * Math.PI) / 180) });

/**
 * The way from point `q` on a tile's edge (outward normal n) inwards to `to`, arriving in the direction
 * `into` (degrees from +x towards +z; missing: the direction a round arc arrives in).
 */
export function wayIn(q: P2, n: { nx: number; nz: number }, to: P2, into?: number): P2[] {
  const a = { x: q.x - n.nx * JOIN_STRAIGHT, z: q.z - n.nz * JOIN_STRAIGHT }, l = Math.hypot(to.x - a.x, to.z - a.z);
  if (l < 0.5) return [{ x: q.x, z: q.z }, a, to];
  // The start's direction, mirrored about the chord.
  const cx = (to.x - a.x) / l, cz = (to.z - a.z) / l, k = 2 * (-n.nx * cx - n.nz * cz);
  return [{ x: q.x, z: q.z }, a, ...bend(a, { x: -n.nx, z: -n.nz }, to, into === undefined ? { x: k * cx + n.nx, z: k * cz + n.nz } : heading(into))];
}
/** The way of a building's input or output to a place of the design's own on its wall, arriving there in the direction `into` (degrees from +x towards +z): square to the wall, as a rule. */
export function stubWay(p: Pick<PieceInfo, 'ports'>, stub: Pick<Stub, 'pos'>, to: P2, into?: number): P2[] {
  const q = p.ports.find(o => o.pos === stub.pos)!;
  return wayIn(q, q, to, into);
}

/** Where the ways that do not run straight in meet the module square: at its corners, and on the Tesseract Factory, whose three inputs come together there, spread along its side. By input slot. */
const STUB_ENDS: Partial<Record<PieceKind, readonly (readonly [x: number, z: number, into: number] | undefined)[]>> = {
  sphereFact: [undefined, [-13.2, -12.2, 42]],
  tesseractFact: [[-15, 5, 0], [-13.2, -12.2, 42], [-13.2, 12.4, -46]],
};

/**
 * Mine 1's three ways through its second hex, as printed: past the two mine slots, 15 and 17 as one way
 * that forks at that place. Each goes from the disc by a place between (x, z, its direction there) to its exit, with
 * the handles of the four ends: found by trying for the widest bends that keep 14.6 mm and more between
 * the way's middle and that of a slot.
 */
const WINDING: Readonly<Record<number, { readonly by: P2; readonly dir: number; readonly k: readonly [number, number, number, number] }>> = {
  15: { by: { x: 7.51, z: 12.19 }, dir: 12.9, k: [0.33, 0.35, 0.45, 0.4] },
  17: { by: { x: 7.51, z: 12.19 }, dir: 12.9, k: [0.33, 0.35, 0.7, 0.32] },
  23: { by: { x: 15.91, z: -16.56 }, dir: 15.9, k: [0.43, 0.35, 0.54, 0.47] },
};

/** The radius of a Mine's disc, and how far (degrees) from the middle of an edge the two ways to it leave the disc. */
const MINE_DISC = 15, MINE_FAN = 14.9;

const clean = (v: number): number => (Math.abs(v) < 1e-9 ? 0 : v);

function make(kind: PieceKind): PieceInfo {
  const piece = localPiece(kind);
  const pl = piecePlacement(piece);
  const model = (w: XZ): P2 => { const m = worldToModel(pl, w.x, w.z); return { x: clean(m.x), z: clean(m.z) }; };
  const mine = piece.type === 'mine';
  const hexes = mine ? [0, 1] as const : [0] as const;
  const hexCentres = hexes.map(h => model(hexCentreOf(piece, h)));
  // Outer edges, clockwise. A mine's two hexes share an edge (hex 0's edge 0, hex 1's edge 3).
  const edges: Edge[] = [];
  const edgeAt = new Map<string, number>();
  const order: [0 | 1, number][] = mine
    ? [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 4], [1, 5], [1, 0], [1, 1], [1, 2]]
    : [0, 1, 2, 3, 4, 5].map((ve): [0 | 1, number] => [0, ve]);
  for (const [hex, ve] of order) {
    const c = hexCentres[hex]!, n = edgeNormal(ve);
    edgeAt.set(`${hex}:${ve}`, edges.length);
    edges.push({ a: hexCorner(c, ve), b: hexCorner(c, ve + 1), nx: clean(n.x), nz: clean(n.z), hex });
  }
  const ports: Port[] = [];
  for (let pos = 0; pos < pointCount(piece); pos++) {
    const f = pointFrame(piece.type, 0, pos);
    const edge = edgeAt.get(`${f.hex}:${f.ve}`);
    if (edge === undefined) continue; // the edge inside a mine
    const at = model(pointWorld(piece, pos, 0)), n = edges[edge]!;
    ports.push({ pos, role: pointRole(piece, pos), ...at, hole: model(pointWorld(piece, pos)), nx: n.nx, nz: n.nz, edge, w: f.w });
  }
  const stubs: Stub[] = [];
  if (!mine) {
    for (const kindOfStub of ['input', 'output'] as const) {
      positionsWithRole(piece, kindOfStub === 'input' ? 'input_buffer' : 'output_buffer').forEach((pos, slot) => {
        const l = stubLine(piece, kindOfStub, slot);
        let length = 0;
        while (length < 30 && (Math.abs(l.start.x + l.dir.x * length) > MODULE_SQUARE.halfX || Math.abs(l.start.z + l.dir.z * length) > MODULE_SQUARE.halfZ)) length += 0.1;
        const q = ports.find(o => o.pos === pos)!, s0 = model(l.start), way = Math.round(length * 10) / 10;
        const own = kindOfStub === 'input' ? STUB_ENDS[kind]?.[slot] : undefined;
        const foot = TELEPORTER_HALF_LENGTH * TELEPORTER_SCALE + 0.4; // as near the edge as it goes: the Tesseract Factory's inputs come together further in
        stubs.push({
          path: own ? wayIn(q, q, { x: own[0], z: own[1] }, own[2]) : [{ x: q.x, z: q.z }, { x: s0.x + l.dir.x * way, z: s0.z + l.dir.z * way }],
          kind: kindOfStub, slot, pos, start: s0, dir: l.dir, length: way,
          material: model(bufferSlotWorld(piece, kindOfStub, slot)),
          // On the straight part of the way, square to the edge, its portal inwards.
          teleporter: { x: clean(q.x - q.nx * foot), z: clean(q.z - q.nz * foot), yaw: Math.atan2(clean(q.nz), clean(-q.nx)) },
        });
      });
    }
  }
  const tracks = ports.filter(p => p.role === 'ore_output').map((p): Track => {
    const c = hexCentres[0]!, wind = WINDING[p.pos];
    if (wind) {
      const out = heading(p.pos === 23 ? -MINE_FAN : MINE_FAN), hole = { x: p.x - p.nx * JOIN_STRAIGHT, z: p.z - p.nz * JOIN_STRAIGHT }, [a, b, d, e] = wind.k;
      const from = { x: c.x + out.x * MINE_DISC, z: c.z + out.z * MINE_DISC }, by = heading(wind.dir);
      return { pos: p.pos, points: [from, ...bend(from, out, wind.by, by, a, b), ...bend(wind.by, by, hole, { x: p.nx, z: p.nz }, d, e), { x: p.x, z: p.z }] };
    }
    // Straight out from the disc's middle, then round to its exit.
    const d = Math.hypot(p.x - c.x, p.z - c.z), u = { x: (p.x - c.x) / d, z: (p.z - c.z) / d }, a = (Math.atan2(-u.z, -u.x) * 180) / Math.PI;
    return { pos: p.pos, points: wayIn(p, p, { x: c.x + u.x * MINE_DISC, z: c.z + u.z * MINE_DISC }, a).reverse() };
  });
  const building = !mine && kind !== 'blank';
  const recipe = mine ? undefined : FACTORY_RECIPES[kind as keyof typeof FACTORY_RECIPES];
  const n = mine ? Number(kind.slice(-1)) : 0;
  const slots = mine ? MINE_SLOT_MODEL[kind as 'mine-1' | 'mine-2' | 'mine-3'] : null;
  return {
    kind, hexCentres, outline: edges.map(e => e.a), edges, ports, stubs,
    moduleSquare: building ? { halfX: 15, halfZ: 13 } : null,
    meeple: building ? model(buildingMeepleWorld(piece)) : null,
    mineSlots: slots ? [
      { ...slots[0], what: 'resource', material: (['ore', 'plate', 'sphere'] as const)[n - 1]! },
      { ...slots[1], what: 'upgrade', squares: MINE_UPGRADE_REWARDS[n - 1]! },
    ] : [],
    tracks,
    power: recipe ? (FACTORY_POWER_COST[recipe.product as 'plate' | 'sphere' | 'tesseract'] as 1 | 2 | 3) : 0,
    recipe: recipe ? { inputs: recipe.inputs, product: recipe.product } : null,
  };
}

const infos = new Map<PieceKind, PieceInfo>(PIECE_KINDS.map(k => [k, make(k)]));
export const pieceInfo = (kind: PieceKind): PieceInfo => infos.get(kind)!;
