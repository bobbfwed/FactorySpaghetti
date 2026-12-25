// Floating World: the rivers that cross the middle of every edge, and the grain of the paper.

import { edgeFrame, fbm, seamless } from '../../lib/noise';
import type { Edge, P2, PieceInfo } from '../../lib/types';
import { TAU, between, edgePoint, paintVeil, type Ctx, type Rng } from '../_shared-B/kit';
import { mist, reeds, rocks, smooth, water } from './ink';

export const RIVER = 4.4;

/** The grain of the paper and of the printing: laid over everything but the signs. The same along every edge. */
export function paperGrain(ctx: Ctx, p: PieceInfo, seed: number, rng: Rng): void {
  const g = seamless(p, fbm(0.9, seed + 3, 2), fbm(0.9, 606, 2), 7), streak = seamless(p, fbm(9, seed + 8, 2), fbm(9, 707, 2), 9);
  paintVeil(ctx, p, (x, z) => {
    const v = g(x, z) - 0.5 + (streak(x, z) - 0.5) * 0.5;
    return v > 0 ? [255, 250, 236, Math.min(0.2, v * 0.5)] : [70, 52, 30, Math.min(0.14, -v * 0.34)];
  }, 6);
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 110; i++) {
    const x = between(rng, -72, 72), z = between(rng, -44, 44), a = rng() * TAU, l = between(rng, 0.8, 2.6);
    if (edgeFrame(p, x, z).d < 4) continue;
    ctx.strokeStyle = rng() < 0.5 ? 'rgba(255,250,236,0.22)' : 'rgba(96,72,40,0.14)'; ctx.lineWidth = 0.16;
    ctx.beginPath(); ctx.moveTo(x, z); ctx.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 0.3, z + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, z + Math.sin(a) * l); ctx.stroke();
  }
  ctx.restore();
}

/** Where a river comes in over the middle of an edge: straight and square for the first few millimetres. */
export const mouth = (e: Edge): P2[] => [edgePoint(e, 0, -3.9), edgePoint(e, 0, 0), edgePoint(e, 0, 3.2)];
export const quietNear = (p: PieceInfo) => (x: number, z: number): boolean => edgeFrame(p, x, z).d < 4.4;
/** The unit vector from a piece's middle towards the middle between two of its edges' middles. */
function between2(e0: Edge, e1: Edge): P2 { const x = e0.nx + e1.nx, z = e0.nz + e1.nz, l = Math.hypot(x, z) || 1; return { x: x / l, z: z / l }; }

export function riverJoin(ctx: Ctx, p: PieceInfo, e0: Edge, e1: Edge, reach: number, rng: Rng, sway = 0): void {
  const b = between2(e0, e1), mid = { x: b.x * reach - b.z * sway, z: b.z * reach + b.x * sway };
  water(ctx, smooth([...mouth(e0), mid, ...mouth(e1).reverse()]), RIVER, rng, { quiet: quietNear(p) });
}
export function riverThrough(ctx: Ctx, p: PieceInfo, e0: Edge, e1: Edge, rng: Rng, sway = 5): void {
  const t = { x: -e0.nz, z: e0.nx };
  water(ctx, smooth([...mouth(e0), { x: e0.nx * 13 + t.x * sway, z: e0.nz * 13 + t.z * sway }, { x: -t.x * sway * 0.6, z: -t.z * sway * 0.6 }, { x: e1.nx * 13 + t.x * sway, z: e1.nz * 13 + t.z * sway }, ...mouth(e1).reverse()]), RIVER, rng, { quiet: quietNear(p) });
}
/** A river that runs `a` mm in and is lost under bands of mist, as rivers are in every print. */
export function riverEnd(ctx: Ctx, p: PieceInfo, e: Edge, a: number, rng: Rng, o: { len?: number; bars?: number; dress?: 'reeds' | 'rocks' | 'none'; r?: number } = {}): void {
  const end = edgePoint(e, 0, a), bars = o.bars ?? 3, len = o.len ?? 12;
  water(ctx, smooth([...mouth(e), end]), RIVER, rng, { quiet: quietNear(p), marks: a > 10 });
  const mid = edgePoint(e, between(rng, -0.8, 0.8), a - (bars * 2.5) / 2 + 1.2);
  mist(ctx, mid.x, mid.z, len, Math.atan2(e.nx, -e.nz), bars);
  const side = edgePoint(e, (rng() < 0.5 ? -1 : 1) * (len * 0.5 + 1), a - 2.5);
  if (o.dress === 'rocks') rocks(ctx, side.x, side.z, 1.6, rng);
  else if (o.dress === 'reeds') reeds(ctx, side.x, side.z, 4.2, Math.atan2(-e.nz, -e.nx) - Math.PI / 2, rng);
}
