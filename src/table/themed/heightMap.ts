// How high a 3D theme's piece stands, on a coarse grid in its own frame: enough to know whether a
// tap that hits a building's body means that building (pick.ts), without keeping its triangles.

import { HEX_RADIUS, APOTHEM, worldToModel, type Placement } from '../layout';

const CELL = 2.5, HALF_X = 2 * APOTHEM + 1, HALF_Z = HEX_RADIUS + 1;
const NX = Math.ceil((2 * HALF_X) / CELL), NZ = Math.ceil((2 * HALF_Z) / CELL);

export interface HeightMap { readonly h: Float32Array; readonly max: number }
export interface V3 { readonly x: number; readonly y: number; readonly z: number }

/** From triangles (positions, and an index if there is one). */
export function heightMap(meshes: readonly { position: ArrayLike<number>; index: ArrayLike<number> | null }[]): HeightMap {
  const h = new Float32Array(NX * NZ);
  let max = 0;
  const put = (i: number, j: number, y: number): void => { if (i >= 0 && j >= 0 && i < NX && j < NZ && y > h[j * NX + i]!) { h[j * NX + i] = y; if (y > max) max = y; } };
  for (const { position: p, index } of meshes) {
    const n = index ? index.length : p.length / 3;
    for (let k = 0; k + 2 < n; k += 3) {
      const [a, b, c] = [0, 1, 2].map(o => (index ? index[k + o]! : k + o) * 3) as [number, number, number];
      const ax = (p[a]! + HALF_X) / CELL, az = (p[a + 2]! + HALF_Z) / CELL, bx = (p[b]! + HALF_X) / CELL, bz = (p[b + 2]! + HALF_Z) / CELL, cx = (p[c]! + HALF_X) / CELL, cz = (p[c + 2]! + HALF_Z) / CELL;
      put(Math.floor(ax), Math.floor(az), p[a + 1]!); put(Math.floor(bx), Math.floor(bz), p[b + 1]!); put(Math.floor(cx), Math.floor(cz), p[c + 1]!);
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(den) < 1e-9) continue;
      for (let j = Math.floor(Math.min(az, bz, cz)); j <= Math.max(az, bz, cz); j++) for (let i = Math.floor(Math.min(ax, bx, cx)); i <= Math.max(ax, bx, cx); i++) {
        const x = i + 0.5, z = j + 0.5, u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den;
        if (u >= 0 && v >= 0 && u + v <= 1) put(i, j, u * p[a + 1]! + v * p[b + 1]! + (1 - u - v) * p[c + 1]!);
      }
    }
  }
  return { h, max };
}

/**
 * How far along a ray (from `o`, direction `d`) it first meets the body of a piece standing at `at`,
 * counting only what stands higher than `floor`; null when it does not.
 */
export function hitBody(m: HeightMap, at: Placement, o: V3, d: V3, floor: number): number | null {
  if (m.max <= floor || d.y >= -1e-6) return null;
  const from = (m.max - o.y) / d.y, to = (floor - o.y) / d.y, level = Math.hypot(d.x, d.z);
  const step = level > 1e-6 ? 1 / level : to - from + 1;
  for (let t = Math.max(0, from); t <= to; t += step) {
    const p = worldToModel(at, o.x + d.x * t, o.z + d.z * t), i = Math.floor((p.x + HALF_X) / CELL), j = Math.floor((p.z + HALF_Z) / CELL);
    if (i < 0 || j < 0 || i >= NX || j >= NZ) continue;
    const y = m.h[j * NX + i]!;
    if (y > floor && o.y + d.y * t <= y) return t;
  }
  return null;
}
