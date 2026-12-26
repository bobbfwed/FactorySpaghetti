// Belts on a piece with a building run under the ground in the 3D themes: a belt has nothing to do with
// the building it passes. It enters at the tile's edge at full height (so it joins its neighbour as
// everywhere), dips at once into a slot in the ground, and comes up again before its other end. Between
// the slots its path is drawn on the ground, partly transparent. Pure numbers: no drawing here.

import { clamp } from './noise';
import type { P2, PieceBelt, PieceInfo, Port } from './types';

/** All in mm from the tile's edge inwards: the belt is level up to `flat`, the slot begins there and ends at `lip`, where the belt is `depth` lower and wholly under the ground. `half`: half the slot's width. */
export const SLOT = { flat: 1.6, lip: 8.6, depth: 3.3, half: 5 } as const;
/** A little further in than the lip: how far a belt itself is drawn. */
export const SLOT_END = SLOT.lip + 0.8;

/** Does a belt on this piece run underground? */
export const buries = (p: Pick<PieceInfo, 'moduleSquare'>): boolean => p.moduleSquare !== null;

/** How far a belt has gone down, 0 to 1, `e` mm in from the edge. */
export function dip(e: number): number {
  const t = clamp((e - SLOT.flat) / (SLOT.lip - SLOT.flat));
  return t * t * (1.6 - 0.6 * t);
}

/** How far a place on a belt is from the nearer end of the belt: that is, from the tile's edge. */
export const fromEdge = (b: Pick<PieceBelt, 's0' | 's1'>, s: number): number => Math.min(s - b.s0, b.s1 - s);

/** How far material riding there is under the ground: 0 on top of the ground, 1 out of sight. */
export const under = (b: Pick<PieceBelt, 's0' | 's1' | 'buried'>, s: number): number => (b.buried ? clamp((fromEdge(b, s) - 2.5) / (SLOT.lip - 3)) : 0);
/** Material sinks this much deeper than the belt, and shrinks to this part of its size, so that it is out of sight under the thin ground. */
export const SINK = 7, SHRINK = 0.6;

/** The four corners of the slot at a belt point, clockwise from the tile's edge. `grow`: that much larger. */
export function slotCorners(q: Pick<Port, 'x' | 'z' | 'nx' | 'nz'>, grow = 0): P2[] {
  const at = (e: number, u: number): P2 => ({ x: q.x - q.nx * e - q.nz * u, z: q.z - q.nz * e + q.nx * u }), a = SLOT.flat - grow, b = SLOT.lip + grow, h = SLOT.half + grow;
  return [at(a, -h), at(a, h), at(b, h), at(b, -h)];
}
/** How far a place is outside the slot at a belt point (negative: inside). */
export function outsideSlot(q: Pick<Port, 'x' | 'z' | 'nx' | 'nz'>, x: number, z: number): number {
  const e = -(x - q.x) * q.nx - (z - q.z) * q.nz, u = Math.abs(-(x - q.x) * q.nz + (z - q.z) * q.nx);
  const a = Math.max(SLOT.flat - e, e - SLOT.lip), b = u - SLOT.half;
  return a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b);
}
/** The belt points in use, whose slots are open. */
export function openSlots(p: PieceInfo, belts: readonly Pick<PieceBelt, 'from' | 'to'>[]): Port[] {
  const used = new Set(belts.flatMap(b => [b.from, b.to]));
  return buries(p) ? p.ports.filter(q => used.has(q.pos)) : [];
}
