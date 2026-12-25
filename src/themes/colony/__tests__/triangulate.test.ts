import { describe, expect, it } from 'vitest';
import { makeRng } from '../../lib/noise';
import { triangulate } from '../triangulate';

interface P2 { x: number; z: number }
const area = (a: P2, b: P2, c: P2): number => ((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) / 2;

/** A hexagon as the ground has it: corners and points along its edges, a shaken lattice inside, and rings of points as round a crater. */
function groundLike(seed: number): { pts: P2[]; hexArea: number } {
  const r = makeRng(seed), R = 39.75, pts: P2[] = [];
  const corner = (i: number): P2 => ({ x: R * Math.cos((Math.PI / 3) * i - Math.PI / 6), z: R * Math.sin((Math.PI / 3) * i - Math.PI / 6) });
  for (let i = 0; i < 6; i++) for (let k = 0; k < 6; k++) { const a = corner(i), b = corner(i + 1); pts.push({ x: a.x + ((b.x - a.x) * k) / 6, z: a.z + ((b.z - a.z) * k) / 6 }); }
  const inside = (q: P2): boolean => { for (let i = 0; i < 6; i++) if (area(corner(i), corner(i + 1), q) < 12) return false; return true; };
  const cx = (r() - 0.5) * 20, cz = (r() - 0.5) * 20, cr = 4 + r() * 8;
  for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) {
    const q = { x: (i + (j & 1 ? 0.5 : 0) + (r() - 0.5) * 0.3) * 6.6, z: (j + (r() - 0.5) * 0.3) * 5.7 };
    if (inside(q) && Math.hypot(q.x - cx, q.z - cz) > cr * 1.75 + 1.6) pts.push(q);
  }
  pts.push({ x: cx, z: cz });
  [0.5, 0.86, 1.02, 1.26, 1.72].forEach((f, k) => { for (let i = 0; i < 12; i++) { const a = ((i + (k & 1 ? 0.5 : 0) + (r() - 0.5) * 0.2) / 12) * Math.PI * 2, d = cr * f * (1 + (r() - 0.5) * 0.03); pts.push({ x: cx + d * Math.cos(a), z: cz + d * Math.sin(a) }); } });
  return { pts, hexArea: (3 * Math.sqrt(3) / 2) * R * R };
}

describe('Regolith Colony: triangles of the ground', () => {
  it('covers the whole hexagon exactly once, for many grounds', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { pts, hexArea } = groundLike(seed), t = triangulate(pts);
      let sum = 0;
      for (let i = 0; i < t.length; i += 3) sum += Math.abs(area(pts[t[i]!]!, pts[t[i + 1]!]!, pts[t[i + 2]!]!));
      expect(Math.abs(sum - hexArea) / hexArea, `seed ${seed}`).toBeLessThan(1e-6);
      // Every point is a corner of some triangle.
      expect(new Set(t).size, `seed ${seed}`).toBe(pts.length);
    }
  });

  it('turns every triangle the same way: facing up in a frame with y up and z towards the viewer', () => {
    const { pts } = groundLike(7), t = triangulate(pts);
    for (let i = 0; i < t.length; i += 3) expect(area(pts[t[i]!]!, pts[t[i + 1]!]!, pts[t[i + 2]!]!)).toBeLessThan(0);
  });

  it('leaves no point inside the circle through another triangle\'s corners', () => {
    const { pts } = groundLike(3), t = triangulate(pts);
    let inside = 0;
    for (let i = 0; i < t.length; i += 3) {
      const a = pts[t[i]!]!, b = pts[t[i + 1]!]!, c = pts[t[i + 2]!]!, d = 2 * (a.x * (b.z - c.z) + b.x * (c.z - a.z) + c.x * (a.z - b.z));
      const a2 = a.x * a.x + a.z * a.z, b2 = b.x * b.x + b.z * b.z, c2 = c.x * c.x + c.z * c.z;
      const x = (a2 * (b.z - c.z) + b2 * (c.z - a.z) + c2 * (a.z - b.z)) / d, z = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d, r2 = (a.x - x) ** 2 + (a.z - z) ** 2;
      for (const q of pts) if ((q.x - x) ** 2 + (q.z - z) ** 2 < r2 * (1 - 1e-6)) inside++;
    }
    expect(inside).toBe(0);
  });

  it('is the same every time', () => {
    const { pts } = groundLike(11);
    expect(triangulate(pts)).toEqual(triangulate(pts));
  });
});
