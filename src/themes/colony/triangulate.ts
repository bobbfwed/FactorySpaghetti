// Regolith Colony: triangles from points, for the ground. Plain arithmetic: nothing of three.js or the page here.

interface P2 { readonly x: number; readonly z: number }

/**
 * Joins points to triangles so that no point lies inside the circle through another triangle's
 * corners (Delaunay, by adding one point after another). Returns corner indices, three per triangle,
 * each turned so that it faces up (y up, z towards the viewer). Points must not lie exactly on one
 * circle in fours: shake them a little.
 */
export function triangulate(pts: readonly P2[]): number[] {
  const n = pts.length, far = 1e5, all = [...pts, { x: -3 * far, z: -far }, { x: 3 * far, z: -far }, { x: 0, z: 3 * far }];
  interface Tri { a: number; b: number; c: number; x: number; z: number; r2: number }
  const make = (a: number, b: number, c: number): Tri => {
    const A = all[a]!, B = all[b]!, C = all[c]!, d = 2 * (A.x * (B.z - C.z) + B.x * (C.z - A.z) + C.x * (A.z - B.z));
    if (Math.abs(d) < 1e-12) return { a, b, c, x: 0, z: 0, r2: Infinity };
    const a2 = A.x * A.x + A.z * A.z, b2 = B.x * B.x + B.z * B.z, c2 = C.x * C.x + C.z * C.z;
    const x = (a2 * (B.z - C.z) + b2 * (C.z - A.z) + c2 * (A.z - B.z)) / d, z = (a2 * (C.x - B.x) + b2 * (A.x - C.x) + c2 * (B.x - A.x)) / d;
    return { a, b, c, x, z, r2: (A.x - x) ** 2 + (A.z - z) ** 2 };
  };
  let tris: Tri[] = [make(n, n + 1, n + 2)];
  const edges = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const p = all[i]!, keep: Tri[] = [];
    edges.clear();
    const edge = (u: number, v: number): void => { const k = u < v ? u * 100003 + v : v * 100003 + u; edges.set(k, edges.has(k) ? -1 : u * 100003 + v); };
    for (const t of tris) {
      if ((p.x - t.x) ** 2 + (p.z - t.z) ** 2 < t.r2 * (1 - 1e-12)) { edge(t.a, t.b); edge(t.b, t.c); edge(t.c, t.a); } else keep.push(t);
    }
    for (const e of edges.values()) if (e >= 0) keep.push(make(Math.floor(e / 100003), e % 100003, i));
    tris = keep;
  }
  const out: number[] = [];
  for (const t of tris) {
    if (t.a >= n || t.b >= n || t.c >= n) continue;
    const A = all[t.a]!, B = all[t.b]!, C = all[t.c]!, area = (B.x - A.x) * (C.z - A.z) - (B.z - A.z) * (C.x - A.x);
    if (Math.abs(area) < 1e-6) continue;
    // Counter-clockwise in (x, z) faces down in a frame with y up: turn it, so it faces up.
    if (area > 0) out.push(t.a, t.c, t.b); else out.push(t.a, t.b, t.c);
  }
  return out;
}
