// PieceInfo of every kind of piece, worked out from the game's own geometry (src/table/layout.ts)
// and rules data (src/engine/config.ts), in the model frame.

import { FACTORY_POWER_COST, FACTORY_RECIPES } from '../../../src/engine/config';
import type { BoardPiece } from '../../../src/engine/state';
import { MINE_UPGRADE_REWARDS } from '../../../src/engine';
import {
  MINE_SLOT_MODEL, MODULE_SQUARE, bufferSlotWorld, buildingMeepleWorld, edgeNormal, hexCentreOf, hexCorner, piecePlacement,
  pointCount, pointFrame, pointRole, pointWorld, positionsWithRole, stubLine, teleporterPlacement, worldToModel, type XZ,
} from '../../../src/table/layout';
import { PIECE_KINDS, type Track, type Edge, type P2, type PieceInfo, type PieceKind, type Port, type Stub } from './types';

/** A piece of that kind lying at the origin, unturned. */
export function localPiece(kind: PieceKind): BoardPiece {
  const mine = kind.startsWith('mine');
  return { id: mine ? kind : `local-${kind}`, type: mine ? 'mine' : kind as BoardPiece['type'], coord: { q: 0, r: 0 }, rotation: 0, claims: [], input: null, output: null };
}

export const kindOf = (p: Pick<BoardPiece, 'type' | 'id'>): PieceKind =>
  (p.type === 'mine' ? (p.id === 'mine-2' || p.id === 'mine-3' ? p.id : 'mine-1') : p.type);

/** Mine 1's three winding tracks, read off the printed piece (docs/reference/current-mine-1-starting.png). */
const WINDING: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  15: [[-20, 3.9], [-3, 9.6], [7, 13.3], [11.4, 18.5], [9.3, 25.2]],
  17: [[-20, 3.9], [-3, 9.6], [12, 16], [35, 19.8], [52.5, 16], [61, 10], [68.8, 9.1]],
  23: [[-20, -4.7], [-3, -10.2], [13.2, -18], [24.5, -20.3], [29.2, -25], [25.1, -34.4]],
};
function smooth(p: readonly (readonly [number, number])[]): P2[] {
  const out: P2[] = [], at = (i: number): readonly [number, number] => p[Math.min(p.length - 1, Math.max(0, i))]!;
  for (let i = 0; i < p.length - 1; i++) for (let j = 0; j < 8; j++) {
    const t = j / 8, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    const f = (k: 0 | 1): number => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
    out.push({ x: f(0), z: f(1) });
  }
  const e = p[p.length - 1]!;
  return [...out, { x: e[0], z: e[1] }];
}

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
        const t = teleporterPlacement(piece, kindOfStub, slot);
        stubs.push({
          kind: kindOfStub, slot, pos, start: model(l.start), dir: l.dir, length: Math.round(length * 10) / 10,
          material: model(bufferSlotWorld(piece, kindOfStub, slot)), teleporter: { ...model(t), yaw: t.yaw },
        });
      });
    }
  }
  const tracks = ports.filter(p => p.role === 'ore_output').map((p): Track => {
    if (WINDING[p.pos]) return { pos: p.pos, points: smooth(WINDING[p.pos]!) };
    const c = hexCentres[0]!, d = Math.hypot(p.x - c.x, p.z - c.z);
    return { pos: p.pos, points: [{ x: c.x + ((p.x - c.x) * 15) / d, z: c.z + ((p.z - c.z) * 15) / d }, { x: p.x, z: p.z }] };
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
