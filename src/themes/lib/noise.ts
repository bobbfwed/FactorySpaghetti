// Seeded noise and the seam rule. Pure maths: used by flat art and by 3D ground alike.
//
// THE SEAM RULE. Any edge of any piece can lie against any edge of any other, so whatever a design
// shows at the edge must be the same along every edge of every piece and mirror-symmetric about the
// edge's middle. edgeSymmetricNoise and seamless() give fields that do so by themselves: free noise
// inside the tile, one shared mirrored pattern in the outer few millimetres. It is worked out from
// "how far to the nearest edge" and "how far along it from its middle", which by the hexagon's own
// symmetry also joins up at the corners, where three pieces meet.

import type { P2, PieceInfo } from './types';

export const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** A repeatable random stream (mulberry32): numbers in [0, 1). */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Random value in [0, 1) of an integer lattice point. */
function lattice(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
}

export type Noise2 = (x: number, y: number) => number;

/** Smooth value noise, 0 to 1, features about `size` mm across. */
export function valueNoise(size: number, seed = 1): Noise2 {
  return (x, y) => {
    const fx = x / size, fy = y / size, ix = Math.floor(fx), iy = Math.floor(fy);
    const u = fx - ix, v = fy - iy;
    const su = u * u * u * (u * (u * 6 - 15) + 10), sv = v * v * v * (v * (v * 6 - 15) + 10);
    return lerp(lerp(lattice(ix, iy, seed), lattice(ix + 1, iy, seed), su), lerp(lattice(ix, iy + 1, seed), lattice(ix + 1, iy + 1, seed), su), sv);
  };
}

/** Layered value noise, 0 to 1 (mostly 0.25 to 0.75): `octaves` layers, each half the size and `gain` the strength. */
export function fbm(size: number, seed = 1, octaves = 4, gain = 0.5): Noise2 {
  const layers = Array.from({ length: octaves }, (_, i) => valueNoise(size / 2 ** i, seed + i * 101));
  const total = layers.reduce((s, _, i) => s + gain ** i, 0);
  return (x, y) => {
    let v = 0, a = 1;
    // Each layer turned a little, so the lattice does not show.
    let px = x, py = y;
    for (const n of layers) { v += a * n(px, py); a *= gain; const q = px * 0.8 - py * 0.6; py = px * 0.6 + py * 0.8; px = q; }
    return v / total;
  };
}

/** Ridges: fbm folded so its middle values become sharp crests at 1. */
export function ridged(size: number, seed = 1, octaves = 4): Noise2 {
  const n = fbm(size, seed, octaves);
  return (x, y) => 1 - clamp(Math.abs(n(x, y) - 0.5) * 4);
}

export interface Cell { /** Distance to the nearest and second nearest point, in cells of `size`. */ readonly f1: number; readonly f2: number; /** A random number of the nearest cell, 0 to 1. */ readonly id: number; /** The nearest point. */ readonly x: number; readonly y: number }

/** Worley (cell) noise: cracked ground, scales, crystals. f2 - f1 is near 0 on the borders between cells. */
export function worley(size: number, seed = 1, jitter = 1): (x: number, y: number) => Cell {
  return (x, y) => {
    const fx = x / size, fy = y / size, cx = Math.floor(fx), cy = Math.floor(fy);
    let f1 = 9, f2 = 9, id = 0, nx = 0, ny = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = cx + i, gy = cy + j;
      const px = gx + 0.5 + (lattice(gx, gy, seed) - 0.5) * jitter, py = gy + 0.5 + (lattice(gx, gy, seed + 57) - 0.5) * jitter;
      const d = Math.hypot(px - fx, py - fy);
      if (d < f1) { f2 = f1; f1 = d; id = lattice(gx, gy, seed + 113); nx = px * size; ny = py * size; } else if (d < f2) f2 = d;
    }
    return { f1, f2, id, x: nx, y: ny };
  };
}

// ── Edges ───────────────────────────────────────────────────────────────────────────────────────

export interface EdgeFrame {
  /** Distance to the nearest outer edge, positive inside the piece (negative in the bleed). */
  readonly d: number;
  /** Distance along that edge from its middle (the corners are at about -19.9 and +19.9). */
  readonly u: number;
  /** Which edge (index into info.edges). */
  readonly edge: number;
}
/** Length of a hexagon's side. */
export const SIDE = 68.849 / Math.sqrt(3);

export function edgeFrame(info: PieceInfo, x: number, z: number): EdgeFrame {
  // On a mine, look only at the hexagon the point is on: across the middle the picture mirrors.
  const hex = info.hexCentres.length > 1 && x > 0 ? 1 : 0;
  let d = Infinity, u = 0, edge = 0;
  for (let i = 0; i < info.edges.length; i++) {
    const e = info.edges[i]!;
    if (e.hex !== hex) continue;
    const mx = (e.a.x + e.b.x) / 2, mz = (e.a.z + e.b.z) / 2;
    const di = (mx - x) * e.nx + (mz - z) * e.nz;
    if (di < d) { d = di; edge = i; u = (x - mx) * -e.nz + (z - mz) * e.nx; }
  }
  return { d, u, edge };
}

/** True when a point is on the piece, `margin` mm or more in from its edges. */
export const inside = (info: PieceInfo, x: number, z: number, margin = 0): boolean => edgeFrame(info, x, z).d >= margin;

/** Makes a noise mirror-symmetric in both u and d without a crease (and about as strong as before). */
const mirrored = (n: Noise2) => (u: number, d: number): number => {
  const m = (n(u, d) + n(-u, d) + n(u, -d) + n(-u, -d)) / 4;
  return clamp(0.5 + (m - 0.5) * 1.6);
};

/**
 * Blend any scalar field into the seam rule: `free` rules the inside; the outer `band` mm turn into
 * `edge(u, d)`, a pattern shared by every edge and mirrored about its middle. Works for heights,
 * colour weights, anything. Give every piece the same `edge` (same size and seed!).
 */
export function seamless(info: PieceInfo, free: Noise2, edge: Noise2, band = 9): Noise2 {
  const shared = mirrored(edge);
  return (x, z) => {
    const f = edgeFrame(info, x, z);
    const w = smoothstep(0, band, f.d);
    return w >= 1 ? free(x, z) : lerp(shared(f.u, f.d), free(x, z), w);
  };
}

/**
 * Ground noise (0 to 1) that joins up across any two edges of any two pieces: layered noise of
 * feature size `size`, different inside each piece (`seed`), the same along all edges (`edgeSeed`:
 * keep it the same for all pieces of a design).
 */
export function edgeSymmetricNoise(info: PieceInfo, o: { size: number; seed?: number; edgeSeed?: number; octaves?: number; band?: number }): Noise2 {
  const oct = o.octaves ?? 4;
  return seamless(info, fbm(o.size, o.seed ?? 1, oct), fbm(o.size, o.edgeSeed ?? 4242, oct), o.band ?? 9);
}

/** 0 on the edge, 1 from `band` mm inwards: multiply anything that must fade out before the seam. */
export const edgeFade = (info: PieceInfo, band = 6, from = 0): Noise2 => (x, z) => smoothstep(from, band, edgeFrame(info, x, z).d);

// ── Scatter ─────────────────────────────────────────────────────────────────────────────────────

/**
 * Points spread evenly but irregularly over the piece, no two closer than `gap` mm and none within
 * `margin` mm of an edge (default gap / 2). `ok` can refuse places (near ports, under the modules).
 */
export function poissonPoints(info: PieceInfo, rng: () => number, gap: number, o: { margin?: number; ok?: (x: number, z: number) => boolean; tries?: number; max?: number } = {}): P2[] {
  const margin = o.margin ?? gap / 2, out: P2[] = [];
  const hx = Math.max(...info.outline.map(p => p.x)), hz = Math.max(...info.outline.map(p => p.z));
  const cell = gap / Math.SQRT2, grid = new Map<string, P2>();
  const tries = o.tries ?? Math.ceil((hx * hz * 4) / (gap * gap)) * 12;
  for (let i = 0; i < tries && out.length < (o.max ?? Infinity); i++) {
    const p = { x: (rng() * 2 - 1) * hx, z: (rng() * 2 - 1) * hz };
    if (!inside(info, p.x, p.z, margin) || (o.ok && !o.ok(p.x, p.z))) continue;
    const cx = Math.floor(p.x / cell), cz = Math.floor(p.z / cell);
    let free = true;
    for (let a = -2; a <= 2 && free; a++) for (let b = -2; b <= 2; b++) {
      const q = grid.get(`${cx + a},${cz + b}`);
      if (q && Math.hypot(q.x - p.x, q.z - p.z) < gap) { free = false; break; }
    }
    if (!free) continue;
    grid.set(`${cx},${cz}`, p);
    out.push(p);
  }
  return out;
}

/** Distance to the nearest connection position that is used for something (belt ends, inputs, outputs, ore exits): keep art clear of them. */
export function portDistance(info: PieceInfo, x: number, z: number): number {
  let d = Infinity;
  for (const p of info.ports) if (p.role !== 'disabled') d = Math.min(d, Math.hypot(p.hole.x - x, p.hole.z - z));
  return d;
}
