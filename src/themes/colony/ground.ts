// Regolith Colony: the ground of a piece. Flat regolith at the height belts lie on, with craters
// that only go DOWN (their rims rise less than a belt is high), so a belt can be laid anywhere
// without the ground knowing: it bridges a crater on its legs. That makes the ground of a kind and
// variant always the same, and it is made once and kept.
//
// The mesh is not a grid: points are set where the shape needs them (rings round each crater, a
// loose lattice between for the changes of tone, the outline) and joined to triangles. A blank is
// about 700 triangles near, about 70 far; far has the same colours on a flat face.

import * as THREE from 'three';
import { beltCurve, sampleCurve } from '../../table/layout';
import { within } from '../lib/solid';
import { clamp, edgeFrame, edgeSymmetricNoise, makeRng, poissonPoints, portDistance, smoothstep } from '../lib/noise';
import { localPiece } from '../lib/pieceInfo';
import type { P2, PieceInfo, Port } from '../lib/types';
import { outsideSlot, slotCorners } from '../lib/underground';
import { TAU, TOP } from '../shared-colony/kit';
import { ground } from './materials';
import { triangulate } from './triangulate';

export interface Crater { readonly x: number; readonly z: number; readonly r: number; readonly turn: number }
export interface GroundSpec {
  readonly seed: number;
  /** How many small craters at most, and the radius of one great crater near the middle. */
  readonly craters: number; readonly big?: number;
  /** Where a crater of radius r may be. */
  readonly keep?: (x: number, z: number, r: number) => boolean;
  /** Extra height (dug in: negative). Must be 0 within 6 mm of the edges. With `points`: where the mesh needs corners for it (`farPoints`: the few the far mesh needs for its colour). */
  readonly dig?: (x: number, z: number) => number;
  readonly points?: readonly P2[]; readonly farPoints?: readonly P2[];
  /** A change of lightness (spoil, scorched pads, the bed of a rille). */
  readonly shade?: (x: number, z: number) => number;
  /** Discs the ground is left out of (a mine's pit). */
  readonly holes?: readonly { readonly x: number; readonly z: number; readonly r: number }[];
  /** Belt points whose slot is cut out of the ground (lib/underground.ts). */
  readonly slots?: readonly Port[];
  /** Hidden under something: no corners are spent there. */
  readonly bare?: (x: number, z: number) => boolean;
}
export interface Ground {
  readonly mesh: THREE.Mesh;
  /** The height at a place. */
  readonly height: (x: number, z: number) => number;
  readonly craters: readonly Crater[];
}

const LIGHT = new THREE.Color('#b4b3b0'), DARK = new THREE.Color('#76777c'), DUST = new THREE.Color('#9a958d');

function bowl(c: Crater, x: number, z: number): { h: number; light: number } {
  const t = Math.hypot(x - c.x, z - c.z) / c.r;
  if (t > 2.7) return { h: 0, light: 0 };
  const depth = Math.min(2.5, c.r * 0.3), rim = Math.min(0.7, depth * 0.42) * Math.exp(-(((t - 1) / 0.28) ** 2));
  const a = Math.atan2(z - c.z, x - c.x) + c.turn, ray = Math.max(0, Math.sin(a * 5) * Math.sin(a * 3 + 1)) ** 2;
  return {
    h: (t < 1 ? -depth * (1 - t * t) : 0) + rim,
    light: (t < 0.95 ? -0.22 * (1 - t) - 0.06 : 0) + 0.2 * Math.exp(-(((t - 1.05) / 0.2) ** 2)) + (t > 1 ? 0.22 * ray * (1 - (t - 1) / 1.7) : 0),
  };
}

function makeGround(p: PieceInfo, o: GroundSpec, far: boolean): Ground {
  const rng = makeRng(o.seed);
  const tone = edgeSymmetricNoise(p, { size: 22, seed: Math.floor(rng() * 1e6), octaves: 4 });
  const patch = edgeSymmetricNoise(p, { size: 7, seed: Math.floor(rng() * 1e6), octaves: 2, edgeSeed: 99 });

  // Craters: clear of the edges and of every connection point.
  const craters: Crater[] = [];
  const fits = (x: number, z: number, r: number): boolean => edgeFrame(p, x, z).d > r * 1.75 + 3.5 && portDistance(p, x, z) > r + 7 && (o.keep?.(x, z, r) ?? true);
  if (o.big) {
    for (let i = 0; i < 40 && craters.length === 0; i++) { const x = (rng() - 0.5) * 16, z = (rng() - 0.5) * 16; if (fits(x, z, o.big)) craters.push({ x, z, r: o.big, turn: rng() * TAU }); }
  }
  for (const q of poissonPoints(p, rng, 12, { margin: 8, max: o.craters })) {
    let r = 2.8 + rng() * rng() * 6.2;
    const turn = rng() * TAU;
    while (r > 2.4 && !(fits(q.x, q.z, r) && craters.every(c => Math.hypot(c.x - q.x, c.z - q.z) > (c.r + r) * 1.8 + 1))) r -= 0.9;
    if (r > 2.4) craters.push({ x: q.x, z: q.z, r, turn });
  }

  const height = (x: number, z: number): number => {
    let h = o.dig?.(x, z) ?? 0;
    for (const c of craters) h += bowl(c, x, z).h;
    return TOP + h;
  };
  const up = new THREE.Vector3(), col = new THREE.Color();
  const normal = (x: number, z: number): THREE.Vector3 => { const e = 0.4; return up.set(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize(); };
  const colour = (x: number, z: number, slope: number): THREE.Color => {
    let v = 0.5 + (tone(x, z) - 0.5) * 0.9 + (patch(x, z) - 0.5) * 0.3, extra = o.shade?.(x, z) ?? 0;
    for (const c of craters) extra += bowl(c, x, z).light;
    v += (extra - slope * 0.5) * smoothstep(0, 5, edgeFrame(p, x, z).d);
    return col.copy(DARK).lerp(LIGHT, clamp(v, -0.5, 1.4)).lerp(DUST, 0.25 * patch(z, x));
  };

  // The corners of the mesh.
  const pts: P2[] = [], rim: number[] = [], shake = makeRng(o.seed + 17);
  const perEdge = far ? 1 : 6;
  for (const e of p.edges) for (let i = 0; i < perEdge; i++) { rim.push(pts.length); pts.push({ x: e.a.x + ((e.b.x - e.a.x) * i) / perEdge, z: e.a.z + ((e.b.z - e.a.z) * i) / perEdge }); }
  const shown = far ? [...craters].sort((a, b) => b.r - a.r).filter(c => c.r >= 3.4).slice(0, 3) : craters;
  const reach = (c: Crater): number => (far ? c.r * 1.1 + 2.5 : c.r * 1.75 + 1.6);
  const holes = o.holes ?? [], slots = o.slots ?? [];
  const open = (x: number, z: number): boolean => shown.every(c => Math.hypot(c.x - x, c.z - z) > reach(c)) && holes.every(h => Math.hypot(h.x - x, h.z - z) > h.r + (far ? 4 : 2.2));
  const gap = far ? 19 : 6.6, xs = p.outline.map(q => q.x), zs = p.outline.map(q => q.z);
  for (let j = Math.floor(Math.min(...zs) / (gap * 0.866)); j * gap * 0.866 <= Math.max(...zs); j++) {
    for (let i = Math.floor(Math.min(...xs) / gap) - 1; i * gap <= Math.max(...xs); i++) {
      const x = (i + (j & 1 ? 0.5 : 0) + (shake() - 0.5) * 0.3) * gap, z = (j + (shake() - 0.5) * 0.3) * gap * 0.866;
      if (edgeFrame(p, x, z).d < gap * 0.55 || !within(p.outline, { x, z }) || !open(x, z) || o.bare?.(x, z) || slots.some(q => outsideSlot(q, x, z) < (far ? 3 : 1.6))) continue;
      if (((far ? o.farPoints : o.points) ?? []).some(q => Math.hypot(q.x - x, q.z - z) < (far ? 6 : 2.4))) continue;
      pts.push({ x, z });
    }
  }
  for (const c of shown) {
    const rings = far ? [0.55, 1.06] : c.r >= 9 ? [0.3, 0.6, 0.86, 1.02, 1.24, 1.72] : c.r >= 4 ? [0.5, 0.86, 1.02, 1.26, 1.72] : [0.58, 1.02, 1.66];
    const n = far ? 6 : Math.round(clamp(6 + c.r * 1.1, 8, 20));
    pts.push({ x: c.x, z: c.z });
    rings.forEach((f, k) => {
      for (let i = 0; i < n; i++) { const a = ((i + (k & 1 ? 0.5 : 0) + (shake() - 0.5) * 0.2) / n) * TAU, r = c.r * f * (1 + (shake() - 0.5) * 0.03); pts.push({ x: c.x + r * Math.cos(a), z: c.z + r * Math.sin(a) }); }
    });
  }
  for (const h of holes) {
    const n = far ? 12 : 28;
    for (let i = 0; i < n; i++) { const a = ((i + (shake() - 0.5) * 0.2) / n) * TAU, r = h.r + (shake() - 0.5) * 0.2; pts.push({ x: h.x + r * Math.cos(a), z: h.z + r * Math.sin(a) }); }
  }
  // The slots' edges, set so close that the triangles follow them.
  for (const q of slots) slotCorners(q).forEach((a, i, all) => {
    const b = all[(i + 1) % 4]!, m = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (far ? 3.4 : 1.8));
    for (let j = 0; j < m; j++) pts.push({ x: a.x + ((b.x - a.x) * j) / m, z: a.z + ((b.z - a.z) * j) / m });
  });
  const extra = (far ? o.farPoints : o.points) ?? [];
  for (const q of extra) pts.push(q);

  const tris = triangulate(pts), index: number[] = [];
  for (let t = 0; t < tris.length; t += 3) {
    const a = pts[tris[t]!]!, b = pts[tris[t + 1]!]!, c = pts[tris[t + 2]!]!, x = (a.x + b.x + c.x) / 3, z = (a.z + b.z + c.z) / 3;
    if (holes.some(h => Math.hypot(h.x - x, h.z - z) < h.r - 0.4) || slots.some(q => outsideSlot(q, x, z) < -1e-3)) continue;
    if (p.hexCentres.length > 1 && !within(p.outline, { x, z })) continue;
    index.push(tris[t]!, tris[t + 1]!, tris[t + 2]!);
  }

  const pos: number[] = [], nor: number[] = [], uv: number[] = [], tint: number[] = [];
  for (const q of pts) {
    const w = smoothstep(0, 6, edgeFrame(p, q.x, q.z).d), n = normal(q.x, q.z), k = colour(q.x, q.z, 1 - n.y);
    pos.push(q.x, far ? TOP : TOP + (height(q.x, q.z) - TOP) * w, q.z);
    if (far) nor.push(0, 1, 0); else nor.push(n.x, n.y, n.z);
    uv.push(q.x, q.z); tint.push(k.r, k.g, k.b);
  }
  // The side of the slab, down to the table.
  const sideOf = (q: P2): THREE.Color => colour(q.x, q.z, 0).multiplyScalar(0.8);
  rim.forEach((i, k) => {
    const j = rim[(k + 1) % rim.length]!, a = pts[i]!, b = pts[j]!, e = p.edges[Math.floor(k / perEdge)]!, first = pos.length / 3;
    for (const [q, y] of [[a, 0], [a, TOP], [b, TOP], [b, 0]] as const) { const c = sideOf(q); pos.push(q.x, y, q.z); nor.push(e.nx, 0, e.nz); uv.push(q.x, q.z); tint.push(c.r, c.g, c.b); }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  });

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, ground);
  mesh.name = 'ground';
  return { mesh, height: (x: number, z: number): number => { const w = smoothstep(0, 6, edgeFrame(p, x, z).d); return w <= 0 ? TOP : TOP + (height(x, z) - TOP) * w; }, craters };
}

const kept = new Map<string, Ground>();
/** The ground of a kind and variant (`cut`: with which slots), made once. The mesh's geometry is shared by every piece that shows it. */
export function groundOf(p: PieceInfo, variant: number, far: boolean, spec: () => GroundSpec, cut = ''): Ground {
  const key = `${p.kind}|${variant}|${far ? 'far' : 'near'}|${cut}`;
  let g = kept.get(key);
  if (!g) kept.set(key, g = makeGround(p, spec(), far));
  // A mesh can stand in one place only: every piece gets its own, on the same geometry.
  const mesh = new THREE.Mesh(g.mesh.geometry, ground);
  mesh.name = 'ground';
  return { ...g, mesh };
}

// ── Where a belt can ever lie ───────────────────────────────────────────────────────────────────

const lines = new Map<string, readonly P2[]>();
/**
 * Distance from a place to the middle of the nearest belt that could ever be laid on a piece of this
 * kind: belts join two belt points more than two positions apart. Whatever stands further than a
 * belt's half width (4.5 mm) from all of them is never in a belt's way, so it need not know the belts.
 */
export function beltRoom(p: PieceInfo): (x: number, z: number) => number {
  let pts = lines.get(p.kind);
  if (!pts) {
    const all: P2[] = [], ends = p.ports.filter(q => q.role === 'belt'), n = p.ports.length ? Math.max(...p.ports.map(q => q.pos)) + 1 : 0, piece = localPiece(p.kind);
    for (const a of ends) for (const b of ends) {
      if (b.pos <= a.pos || Math.min(b.pos - a.pos, n - (b.pos - a.pos)) < 3) continue;
      all.push(...sampleCurve(beltCurve(piece, a.pos, b.pos), 40).pts);
    }
    for (const a of ends) for (let k = 0; k <= 5; k += 1.25) all.push({ x: a.hole.x + a.nx * k, z: a.hole.z + a.nz * k });
    lines.set(p.kind, pts = all);
  }
  const own = pts;
  return (x, z) => { let d = Infinity; for (const q of own) d = Math.min(d, (q.x - x) ** 2 + (q.z - z) ** 2); return Math.sqrt(d); };
}
