// A Power Plant as a field of solar panels (Regolith Colony, Frost Moon): where its rows of panels
// stand. Rows run along x and are made of panels side by side. A panel stands only where nothing the
// game needs is: the tile's belt points, the way in with what lies and stands on it, the Control
// Modules, the meeple, the sign. And where a belt runs under the piece, the panels over it are left
// out, half a panel at a time: the belt's path shows on the ground from slot to slot, as under no
// other building, as a lane through the field. Pure numbers: no drawing here.

import type { P2, PieceBelt, PieceInfo } from './types';
import { SLOT, fromEdge } from './underground';

/** A rectangle by its middle and half sizes, and a disc. */
export interface FieldRect { readonly x: number; readonly z: number; readonly hx: number; readonly hz: number }
export interface FieldDisc { readonly x: number; readonly z: number; readonly r: number }

export interface FieldSpec {
  /** The middle lines of the rows (z), how deep a row is (along z) and how wide one panel (along x). */
  readonly rows: readonly number[]; readonly depth: number; readonly unit: number;
  /** How far panels keep from an edge of the tile that has belt points, and from one that has none. */
  readonly edge: number; readonly side: number;
  /** How far panels keep from the middle of a belt under the piece, and from it where it goes down into its slot. */
  readonly lane: number; readonly slot: number;
  /** Where no panel may be: these rectangles and discs as they are, and within `half` of these paths' middle lines. */
  readonly rects: readonly FieldRect[]; readonly discs: readonly FieldDisc[];
  readonly paths: readonly { readonly path: Pick<PieceBelt, 'at' | 's0' | 's1'>; readonly half: number }[];
}

/**
 * A stretch of a row: from x0 to x1 about the line z, and the panels on it, each from x0 to x1 and
 * showing the part u0 to u1 of a panel (a whole one: 0 to 1; half a panel: the left or the right half).
 */
export interface SolarRun { readonly z: number; readonly x0: number; readonly x1: number; readonly cells: readonly { readonly x0: number; readonly x1: number; readonly u0: number; readonly u1: number }[] }

/** The height of a field's panels at their back edge: there the material rests that lies beside a Teleporter on the way in (its place, as printed, is on the front row). */
export const panelTop = (top: number, f: { readonly foot: number; readonly rise: number }): number => top + f.foot + f.rise;

/** How far a point is from a rectangle (0 inside). */
const fromRect = (r: FieldRect, x: number, z: number): number => Math.hypot(Math.max(0, Math.abs(x - r.x) - r.hx), Math.max(0, Math.abs(z - r.z) - r.hz));

const slots = new WeakMap<FieldSpec, readonly (readonly P2[])[]>();
/** Where panels can stand whatever belts lie on the piece: for each stretch of a row, the middles of its panels. Worked out once for a spec. */
function slotsOf(p: PieceInfo, o: FieldSpec): readonly (readonly P2[])[] {
  const known = slots.get(o);
  if (known) return known;
  const { depth, unit } = o, out: P2[][] = [];
  const margin = p.edges.map((_, i) => (p.ports.some(q => q.edge === i && q.role === 'belt') ? o.edge : o.side));
  const lines = o.paths.map(({ path, half }) => { const pts: P2[] = []; for (let s = path.s0; s <= path.s1; s += 1) { const f = path.at(s); pts.push({ x: f.x, z: f.z }); } return { pts, half }; });
  /** May the ground from x - w to x + w about row z be covered? */
  const free = (x: number, z: number, w: number): boolean => {
    for (const dx of [-w, 0, w]) for (const dz of [-depth / 2, 0, depth / 2]) for (let i = 0; i < p.edges.length; i++) {
      const e = p.edges[i]!;
      if (((e.a.x + e.b.x) / 2 - x - dx) * e.nx + ((e.a.z + e.b.z) / 2 - z - dz) * e.nz < margin[i]!) return false;
    }
    const r = { x, z, hx: w, hz: depth / 2 };
    if (o.rects.some(q => Math.abs(x - q.x) < q.hx + w && Math.abs(z - q.z) < q.hz + depth / 2)) return false;
    if (o.discs.some(q => fromRect(r, q.x, q.z) < q.r)) return false;
    return lines.every(l => l.pts.every(f => fromRect(r, f.x, f.z) >= l.half));
  };
  for (const z of o.rows) {
    // The stretches of the row that are free, and as many panels as fit in each, in its middle.
    let from: number | null = null;
    for (let x = -36; x <= 36.001; x += 0.2) {
      const ok = x < 36 && free(x, z, 0.1);
      if (ok && from === null) from = x;
      if (!ok && from !== null) {
        const to = x - 0.2, n = Math.floor((to - from + 1e-6) / unit), x0 = (from + to) / 2 - (n * unit) / 2;
        if (n > 0) out.push(Array.from({ length: n }, (_, i) => ({ x: x0 + (i + 0.5) * unit, z })));
        from = null;
      }
    }
  }
  slots.set(o, out);
  return out;
}

/** The rows of the field with these belts under the piece. The same for the same belts, whichever way they run and in whatever order. */
export function solarRuns(p: PieceInfo, belts: readonly Pick<PieceBelt, 'at' | 's0' | 's1'>[], o: FieldSpec): SolarRun[] {
  const { depth, unit } = o, half = unit / 2;
  // Every belt as points along it, each with the room it needs: more where it goes down into its slot.
  const lines = belts.flatMap((b) => { const pts: FieldDisc[] = []; for (let s = b.s0; s <= b.s1 + 0.5; s += 1) { const at = Math.min(s, b.s1), f = b.at(at); pts.push({ x: f.x, z: f.z, r: fromEdge(b, at) < SLOT.lip + 1.5 ? o.slot : o.lane }); } return pts; });
  const clear = (x: number, z: number): boolean => lines.every(f => fromRect({ x, z, hx: half / 2, hz: depth / 2 }, f.x, f.z) >= f.r);
  const out: SolarRun[] = [];
  for (const row of slotsOf(p, o)) {
    // The halves of the row's panels that may stay, from left to right.
    const has = row.flatMap(q => [clear(q.x - half / 2, q.z), clear(q.x + half / 2, q.z)]), left = row[0]!.x - half, z = row[0]!.z;
    let from: number | null = null;
    for (let i = 0; i <= has.length; i++) {
      if (has[i] && from === null) from = i;
      if (has[i] || from === null) continue;
      const cells: SolarRun['cells'][number][] = [];
      for (let k = from; k < i; k++) {
        // A whole panel where both of its halves stand, else the half that does.
        const whole = k % 2 === 0 && k + 1 < i;
        cells.push({ x0: left + k * half, x1: left + (k + (whole ? 2 : 1)) * half, u0: whole || k % 2 === 0 ? 0 : 0.5, u1: whole || k % 2 === 1 ? 1 : 0.5 });
        if (whole) k++;
      }
      out.push({ z, x0: left + from * half, x1: left + i * half, cells });
      from = null;
    }
  }
  return out;
}
