// Flat designs: the chit-board piece (body with its real belt holes, pressed edge and cut core),
// the picture on its face, and the numeric seam check.
//
// ── INTERFACE FOR THE TABLE (kept stable) ───────────────────────────────────────────────────────
// Everything is in the model frame of lib/types.ts: millimetres, x right, z down as seen from above,
// y up; the table is y = 0 and the face is y = CHIT.top (3, as the printed tiles, so belts fit).
//
//   chitBody(info, detail)        { face, body }: two geometries per kind of piece, made once and
//                                 kept (never dispose them). `face` is the printed sheet: the top
//                                 and the pressed, rounded edge round the outline; uv = the place in the face picture (bleed included), uv1 =
//                                 millimetres / FLAW_MM for the shared paper textures. `body` is the
//                                 cut core: the wall round the outline and inside every hole; uv =
//                                 (way round the cut in mm / CORE_MM, height 0..1). No bottom.
//                                 near: 610 triangles on a blank (fewer on the others); far: about
//                                 110, the same outline and holes, no rounded edge, no walls in
//                                 the holes. A mine is one double piece.
//   chitHoles(info)               the D-shaped belt holes of a kind (lib/flat.ts: HOLE, holeOutline):
//                                 one per connection position with role 'belt', none elsewhere.
//   chitMaterials(look, opts)     { body, face(map), dispose() }: ONE body material for every piece,
//                                 and a face material per picture; all of them share one set of
//                                 paper textures (normal + roughness), kept by this module. Standard
//                                 materials without shader changes: they instance and batch as is.
//   faceTexture(design, kind, v)  the picture of a face as a texture, ready for chitMaterials.face:
//                                 the baked file public/themes/<dir>/<kind>-<v>.webp. Rejects when it
//                                 cannot be loaded (offline, say); ask again later, nothing of a
//                                 failure is kept. Painting takes far too long for a game: only with
//                                 `baked: false`, and for designs that have no baked faces (the
//                                 viewer's own). faceSource gives the bare picture (image or canvas)
//                                 with its size in mm.
//   releaseChit()                 frees the shared textures (after the last flat theme has gone).
//   flatTile(design, kind, v, a)  all of it as one Group of two meshes, painted now (the viewer).
//
// What the picture holds: the design's own art (paintFace: also the print file and the seam check),
// and for the table `finishFace` over it: the cut wandering by up to 0.25 mm, a slightly darker cut
// line, and tiny whitened wear on some corners and edges, different for every variant of a kind.

import * as THREE from 'three';
import { HOLE, hexPath, holeOutline, holePath, outlinePoints } from './flat';
import { hashString, makeRng } from './noise';
import { pieceInfo } from './pieceInfo';
import { PIECE_KINDS, type FlatDesign, type Look, type P2, type PieceInfo, type PieceKind, type Port } from './types';

export { HOLE, holeOutline, holePath };
export type Detail = 'near' | 'far';

export const BLEED = 3;
/** Pixels per mm of the face textures painted for the table. */
export const FACE_PX = 14;
/** Pixels per mm of the baked face pictures (tools/designs/bake.mjs). */
export const BAKE_PX = 10;
/** The chit board: thickness, radius of the cut corners, and the pressed edge round the outline (how far in it starts, how far it drops). */
export const CHIT = { top: 3, corner: 1.6, bevel: 0.45, drop: 0.4 } as const;
/** The paper textures repeat every FLAW_MM; the core's layers every CORE_MM along the cut. */
export const FLAW_MM = 32, CORE_MM = 24;

export const variantsOf = (d: { variants: Partial<Record<PieceKind, number>> }, k: PieceKind): number => Math.max(1, Math.floor(d.variants[k] ?? 1));
/** The random stream of a (kind, variant): the same every time. */
export const pieceRng = (kind: PieceKind, variant: number): (() => number) => makeRng(hashString(`${kind}#${variant}`));

/** The face with its bleed, on a canvas of `pxPerMm`: the design's art alone (print, seam check). */
export function paintFace(d: FlatDesign, kind: PieceKind, variant: number, pxPerMm = FACE_PX): HTMLCanvasElement {
  const info = pieceInfo(kind), { hx, hz } = extent(info);
  const c = document.createElement('canvas');
  c.width = Math.round(hx * 2 * pxPerMm); c.height = Math.round(hz * 2 * pxPerMm);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.setTransform(pxPerMm, 0, 0, pxPerMm, c.width / 2, c.height / 2);
  hexPath(ctx, info, BLEED);
  ctx.clip();
  ctx.beginPath();
  ctx.save();
  d.draw(ctx, info, variant, pieceRng(kind, variant));
  ctx.restore();
  return c;
}

/** Half width and height of the picture of a face, bleed included. */
export function extent(info: PieceInfo): { hx: number; hz: number } {
  const p = outlinePoints(info, BLEED);
  return { hx: Math.max(...p.map(q => q.x)), hz: Math.max(...p.map(q => q.z)) };
}

// ── The body ────────────────────────────────────────────────────────────────────────────────────

export interface ChitHole {
  /** Engine position of the connection point. */
  readonly pos: number;
  /** Middle of the hole (of its bounding box): where a belt's end is centred, 4.65 mm in from the edge. */
  readonly x: number; readonly z: number;
  /** Outward unit normal of its edge: the hole's straight side faces that way. */
  readonly nx: number; readonly nz: number;
  readonly port: Port;
}

/** The belt holes of a kind of piece: one per connection position a belt may end at. */
export function chitHoles(info: PieceInfo): ChitHole[] {
  return info.ports.filter(q => q.role === 'belt').map(q => ({ pos: q.pos, x: q.hole.x, z: q.hole.z, nx: q.nx, nz: q.nz, port: q }));
}

/** The outline moved inwards by `inset`, its corners rounded, clockwise from above; the same number of points whatever the inset. */
function outlineLoop(info: PieceInfo, inset: number, segments: number): P2[] {
  const p = outlinePoints(info, -inset), n = p.length, out: P2[] = [];
  p.forEach((q, i) => {
    const a = p[(i + n - 1) % n]!, b = p[(i + 1) % n]!;
    const u = { x: a.x - q.x, z: a.z - q.z }, v = { x: b.x - q.x, z: b.z - q.z }, lu = Math.hypot(u.x, u.z), lv = Math.hypot(v.x, v.z);
    // A corner that sticks out keeps its middle: its radius shrinks with the inset; the two inner corners of a mine grow.
    const convex = (q.x - a.x) * (b.z - q.z) - (q.z - a.z) * (b.x - q.x) > 0, r = convex ? Math.max(0.05, CHIT.corner - inset) : CHIT.corner + inset;
    // Every corner turns by 60 degrees, so the arc begins r * tan(30) from it.
    const k = r * Math.tan(Math.PI / 6), s = { x: q.x + (u.x / lu) * k, z: q.z + (u.z / lu) * k }, e = { x: q.x + (v.x / lv) * k, z: q.z + (v.z / lv) * k };
    for (let j = 0; j <= segments; j++) {
      const t = j / segments, w = 1 - t; // a quadratic is within 0.02 mm of the arc here
      out.push({ x: w * w * s.x + 2 * w * t * q.x + t * t * e.x, z: w * w * s.z + 2 * w * t * q.z + t * t * e.z });
    }
  });
  return out;
}

/** Collects triangles with position, normal and two sets of uv. */
class Soup {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly uv: number[] = []; readonly uv1: number[] = [];
  constructor(private readonly uvOf: (x: number, y: number, z: number, along: number) => readonly [number, number, number, number]) {}
  private vertex(p: readonly [number, number, number], n: readonly [number, number, number], along: number): void {
    this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]);
    const t = this.uvOf(p[0], p[1], p[2], along);
    this.uv.push(t[0], t[1]); this.uv1.push(t[2], t[3]);
  }
  /** A triangle, turned so that its front is on the side of its normals. */
  tri(a: readonly [number, number, number], b: readonly [number, number, number], c: readonly [number, number, number], na: readonly [number, number, number], nb = na, nc = na, sa = 0, sb = 0, sc = 0): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const front = (uy * vz - uz * vy) * (na[0] + nb[0] + nc[0]) + (uz * vx - ux * vz) * (na[1] + nb[1] + nc[1]) + (ux * vy - uy * vx) * (na[2] + nb[2] + nc[2]) > 0;
    this.vertex(a, na, sa);
    if (front) { this.vertex(b, nb, sb); this.vertex(c, nc, sc); } else { this.vertex(c, nc, sc); this.vertex(b, nb, sb); }
  }
  get triangles(): number { return this.pos.length / 9; }
  geometry(second: boolean): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (second) g.setAttribute('uv1', new THREE.Float32BufferAttribute(this.uv1, 2));
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
}

/**
 * A band between two loops with the same number of points (both clockwise from above), from
 * `upper` at height y0 down to `lower` at y1. `side` 1: the solid is inside the loops (the outline);
 * -1: outside them (a hole). `lean` turns the normals of the two rims from level (0) towards
 * straight up (1): a pressed, rounded edge is [1, 0.35], a wall [0, 0]. Round parts are shaded
 * smooth, corners of 45 degrees and more stay sharp.
 */
function band(out: Soup, upper: readonly P2[], lower: readonly P2[], y0: number, y1: number, side: 1 | -1, lean: readonly [number, number]): void {
  const n = lower.length, seg = (i: number): P2 => {
    const a = lower[i % n]!, b = lower[(i + 1) % n]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: (side * (b.z - a.z)) / l, z: (-side * (b.x - a.x)) / l };
  };
  const normals = Array.from({ length: n }, (_, i) => seg(i)), run: number[] = [0];
  for (let i = 0; i < n; i++) run.push(run[i]! + Math.hypot(lower[(i + 1) % n]!.x - lower[i]!.x, lower[(i + 1) % n]!.z - lower[i]!.z));
  /** The level normal at point i, as seen from segment `s` (i or i - 1). */
  const at = (i: number, s: number): P2 => {
    const own = normals[(s + n) % n]!, other = normals[(s === i ? i - 1 + n : i) % n]!;
    if (own.x * other.x + own.z * other.z < Math.SQRT1_2) return own;
    const l = Math.hypot(own.x + other.x, own.z + other.z) || 1;
    return { x: (own.x + other.x) / l, z: (own.z + other.z) / l };
  };
  const tilt = (h: P2, k: number): [number, number, number] => { const c = Math.cos((k * Math.PI) / 2), s = Math.sin((k * Math.PI) / 2); return [h.x * c, s, h.z * c]; };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ha = at(i, i), hb = at(j, i);
    const a0: [number, number, number] = [upper[i]!.x, y0, upper[i]!.z], b0: [number, number, number] = [upper[j]!.x, y0, upper[j]!.z];
    const a1: [number, number, number] = [lower[i]!.x, y1, lower[i]!.z], b1: [number, number, number] = [lower[j]!.x, y1, lower[j]!.z];
    out.tri(a0, a1, b1, tilt(ha, lean[0]), tilt(ha, lean[1]), tilt(hb, lean[1]), run[i], run[i], run[i + 1]);
    out.tri(a0, b1, b0, tilt(ha, lean[0]), tilt(hb, lean[1]), tilt(hb, lean[0]), run[i], run[i + 1], run[i + 1]);
  }
}

export interface ChitBody { readonly face: THREE.BufferGeometry; readonly body: THREE.BufferGeometry }
const bodies = new Map<string, ChitBody>();

/** The two geometries of a kind of piece (see the top of this file). Made once and kept. */
export function chitBody(info: PieceInfo, detail: Detail = 'near'): ChitBody {
  const key = `${info.kind}|${detail}`;
  let g = bodies.get(key);
  if (g) return g;
  const near = detail === 'near', { hx, hz } = extent(info), top = CHIT.top;
  const face = new Soup((x, _y, z) => [(x + hx) / (2 * hx), 1 - (z + hz) / (2 * hz), x / FLAW_MM, z / FLAW_MM]);
  const body = new Soup((_x, y, _z, along) => [along / CORE_MM, y / top, 0, 0]);
  const up = [0, 1, 0] as const;
  const cut = outlineLoop(info, 0, near ? 3 : 1), rim = near ? outlineLoop(info, CHIT.bevel, 3) : cut;
  // A hole is punched clean: round enough to look round at five times the board's size, no pressed edge of its own.
  const holes = chitHoles(info).map(h => holeOutline(h.port, 0, near ? 12 : 4));
  // The flat top, with the holes left out.
  const flat = [rim, ...holes].map(l => l.map(p => new THREE.Vector2(p.x, p.z))), all = flat.flat();
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat[0]!, flat.slice(1))) {
    const A = all[a!]!, B = all[b!]!, C = all[c!]!;
    face.tri([A.x, top, A.y], [B.x, top, B.y], [C.x, top, C.y], up);
  }
  if (near) band(face, rim, cut, top, top - CHIT.drop, 1, [1, 0.35]);
  band(body, cut, cut, near ? top - CHIT.drop : top, 0, 1, [0, 0]);
  if (near) for (const h of holes) band(body, h, h, top, 0, -1, [0, 0]);
  g = { face: face.geometry(true), body: body.geometry(false) };
  g.face.name = `chit-face-${key}`; g.body.name = `chit-body-${key}`;
  bodies.set(key, g);
  return g;
}

// ── Paper, sheen and the cut core: one set of textures for every piece ──────────────────────────

/** Mean of the roughness texture, so that Look.faceRoughness stays the face's roughness on average. */
const ROUGH_MEAN = 0.9;
let shared: { normal: THREE.CanvasTexture; rough: THREE.CanvasTexture; core: THREE.CanvasTexture } | null = null;

/** Smooth noise that repeats every `period` cells: 0 to 1. */
function tiled(period: number, seed: number): (x: number, y: number) => number {
  const r = makeRng(seed), v = Float32Array.from({ length: period * period }, () => r());
  const at = (i: number, j: number): number => v[(((j % period) + period) % period) * period + (((i % period) + period) % period)]!;
  return (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), u = x - ix, w = y - iy, su = u * u * (3 - 2 * u), sw = w * w * (3 - 2 * w);
    return (at(ix, iy) * (1 - su) + at(ix + 1, iy) * su) * (1 - sw) + (at(ix, iy + 1) * (1 - su) + at(ix + 1, iy + 1) * su) * sw;
  };
}

function texture(c: HTMLCanvasElement, srgb: boolean, anisotropy: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = anisotropy;
  return t;
}

function sharedTextures(anisotropy: number): NonNullable<typeof shared> {
  if (shared) return shared;
  // Height of the printed sheet: a linen finish (threads 0.4 mm apart), paper grain, and a slow
  // unevenness of the board under it. Worked out on a grid that repeats, turned into normals.
  const N = 512, px = N / FLAW_MM, thread = N / 80;
  const grain = tiled(128, 11), fine = tiled(256, 12), slow = tiled(8, 13), slub = tiled(40, 14);
  const h = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const wx = Math.sin((i / thread) * Math.PI * 2), wy = Math.sin((j / thread) * Math.PI * 2), s = 0.6 + 0.8 * slub((i * 40) / N, (j * 40) / N);
    h[j * N + i] = 0.085 * s * (wx * (0.5 + 0.5 * wy) + wy * (0.5 - 0.5 * wx)) * 0.5 + 0.03 * (grain((i * 128) / N, (j * 128) / N) - 0.5) + 0.016 * (fine((i * 256) / N, (j * 256) / N) - 0.5) + 0.9 * (slow((i * 8) / N, (j * 8) / N) - 0.5);
  }
  const nc = document.createElement('canvas'); nc.width = nc.height = N;
  const ng = nc.getContext('2d')!, ni = ng.createImageData(N, N), H = (i: number, j: number): number => h[((j + N) % N) * N + ((i + N) % N)]!;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    // Heights are in mm, a pixel is 1 / px mm. The picture's y runs down while v runs up: flip dy.
    const dx = ((H(i + 1, j) - H(i - 1, j)) * px) / 2, dy = (-(H(i, j + 1) - H(i, j - 1)) * px) / 2, l = Math.hypot(dx, dy, 1), q = (j * N + i) * 4;
    ni.data[q] = 127.5 - (dx / l) * 127.5; ni.data[q + 1] = 127.5 - (dy / l) * 127.5; ni.data[q + 2] = 127.5 + (1 / l) * 127.5; ni.data[q + 3] = 255;
  }
  ng.putImageData(ni, 0, 0);
  // Sheen: a little rougher or smoother from place to place, as varnish over paper is.
  const R = 256, rc = document.createElement('canvas'); rc.width = rc.height = R;
  const rg = rc.getContext('2d')!, ri = rg.createImageData(R, R), blotch = tiled(6, 21), speck = tiled(64, 22);
  for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
    const v = ROUGH_MEAN + 0.16 * (blotch((i * 6) / R, (j * 6) / R) - 0.5) + 0.08 * (speck((i * 64) / R, (j * 64) / R) - 0.5), q = (j * R + i) * 4;
    ri.data[q] = ri.data[q + 1] = ri.data[q + 2] = Math.round(Math.min(1, Math.max(0, v)) * 255); ri.data[q + 3] = 255;
  }
  rg.putImageData(ri, 0, 0);
  // The cut core, seen from the side: grey board pressed from layers, a paper sheet on both faces.
  const W = 256, Hh = 32, cc = document.createElement('canvas'); cc.width = W; cc.height = Hh;
  const cg = cc.getContext('2d')!, ci = cg.createImageData(W, Hh), fibre = tiled(64, 31), layer = tiled(16, 32);
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    const t = 1 - (j + 0.5) / Hh; // 0 at the table, 1 at the top of the wall
    let v = 0.86 + 0.1 * (fibre((i * 64) / W, j * 0.9) - 0.5) + 0.07 * (layer((i * 16) / W, j * 0.5) - 0.5);
    // Five layers: a darker glue line between them, wavering a little.
    const k = t * 5 + 0.25 * (layer((i * 16) / W, 3) - 0.5), line = Math.abs(k - Math.round(k));
    if (Math.round(k) > 0 && Math.round(k) < 5 && line < 0.09) v -= 0.13 * (1 - line / 0.09);
    if (t < 0.07) v = 0.97; // the backing paper
    const q = (j * W + i) * 4;
    ci.data[q] = ci.data[q + 1] = ci.data[q + 2] = Math.round(Math.min(1, v) * 255); ci.data[q + 3] = 255;
  }
  cg.putImageData(ci, 0, 0);
  shared = { normal: texture(nc, false, anisotropy), rough: texture(rc, false, anisotropy), core: texture(cc, true, anisotropy) };
  shared.normal.channel = 1; shared.rough.channel = 1;
  return shared;
}

export interface ChitMaterials {
  /** The cut core: one material for every piece of the table. */
  readonly body: THREE.MeshStandardMaterial;
  /** The printed sheet with this picture (from faceTexture). The caller keeps and disposes it. */
  face(map: THREE.Texture): THREE.MeshStandardMaterial;
  /** Frees `body` (not the shared textures: releaseChit; not the face materials or their pictures). */
  dispose(): void;
}

/** The materials of the chit board in a design's look (Look.core, Look.faceRoughness). */
export function chitMaterials(look: Look = {}, o: { anisotropy?: number } = {}): ChitMaterials {
  const t = sharedTextures(o.anisotropy ?? 4);
  const body = new THREE.MeshStandardMaterial({ color: look.core ?? '#cfc8ba', map: t.core, roughness: 0.95, metalness: 0 });
  body.name = 'chit-core';
  return {
    body,
    face(map): THREE.MeshStandardMaterial {
      const m = new THREE.MeshStandardMaterial({ map, roughness: Math.min(1, (look.faceRoughness ?? 0.62) / ROUGH_MEAN), roughnessMap: t.rough, normalMap: t.normal, metalness: 0 });
      m.normalScale.setScalar(0.7);
      m.name = 'chit-face';
      return m;
    },
    dispose: () => body.dispose(),
  };
}

/** Frees the shared paper textures; they are made again when next needed. */
export function releaseChit(): void {
  if (!shared) return;
  shared.normal.dispose(); shared.rough.dispose(); shared.core.dispose();
  shared = null;
}

// ── The picture on the face ─────────────────────────────────────────────────────────────────────

/** How far the cut has wandered on this copy, in mm (at most 0.25 each way): the art moves under the die by this much. */
export function cutShift(kind: PieceKind, variant: number): P2 {
  const r = makeRng(hashString(`cut:${kind}#${variant}`)), a = r() * Math.PI * 2, d = 0.08 + 0.17 * r();
  return { x: Math.cos(a) * d, z: Math.sin(a) * d };
}

/**
 * What handling does to a punched piece, painted over the art of a face (ctx in mm, origin at the
 * piece's centre): a slightly darker pressed line along the cut, and paper showing white on some
 * corners and short stretches of edge. Subtle: seen when zoomed in. Different for every variant.
 */
export function finishFace(ctx: CanvasRenderingContext2D, info: PieceInfo, variant: number, look: Look = {}): void {
  const r = makeRng(hashString(`wear:${info.kind}#${variant}`)), cut = look.cutLine ?? 0.35;
  ctx.save();
  // The pressed edge: the sheet is stretched over it and catches less light at its foot.
  hexPath(ctx, info, 0, CHIT.corner);
  ctx.strokeStyle = `rgba(20,16,14,${cut * 0.6})`; ctx.lineWidth = 0.5; ctx.stroke();
  for (const h of chitHoles(info)) { holePath(ctx, h.port, 0); ctx.strokeStyle = `rgba(20,16,14,${cut * 0.5})`; ctx.lineWidth = 0.4; ctx.stroke(); }
  const paper = (a: number): string => `rgba(238,233,222,${a})`;
  // Corners: a small bright nick on about half of them.
  for (const q of outlinePoints(info, -0.35)) {
    if (r() > 0.55) { r(); r(); continue; }
    const rad = 0.4 + 0.5 * r(), a = 0.18 + 0.27 * r(), g = ctx.createRadialGradient(q.x, q.z, 0, q.x, q.z, rad);
    g.addColorStop(0, paper(a)); g.addColorStop(0.55, paper(a * 0.5)); g.addColorStop(1, paper(0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q.x, q.z, rad, 0, Math.PI * 2); ctx.fill();
  }
  // Edges: one or two short rubbed stretches on some, right on the cut, broken into flecks.
  ctx.lineCap = 'round';
  for (const e of info.edges) {
    const n = r() < 0.5 ? 0 : r() < 0.7 ? 1 : 2, len = Math.hypot(e.b.x - e.a.x, e.b.z - e.a.z), tx = (e.b.x - e.a.x) / len, tz = (e.b.z - e.a.z) / len;
    for (let k = 0; k < n; k++) {
      const s0 = 3 + r() * (len - 12), l = 1.5 + r() * 4.5, a = 0.1 + 0.18 * r();
      let s = s0;
      while (s < s0 + l) {
        const d = 0.2 + r() * 1.4, w = 0.12 + 0.16 * r();
        ctx.strokeStyle = paper(a * (0.5 + 0.5 * r())); ctx.lineWidth = w;
        ctx.beginPath(); ctx.moveTo(e.a.x + tx * s - e.nx * 0.06, e.a.z + tz * s - e.nz * 0.06); ctx.lineTo(e.a.x + tx * (s + d) - e.nx * 0.06, e.a.z + tz * (s + d) - e.nz * 0.06); ctx.stroke();
        s += d + 0.1 + r() * 1.1;
      }
    }
  }
  ctx.restore();
}

/** The face as the table shows it: the art, moved by the wandering cut, with the wear of this variant. */
export function finishedFace(d: FlatDesign, kind: PieceKind, variant: number, pxPerMm = FACE_PX): HTMLCanvasElement {
  const art = paintFace(d, kind, variant, pxPerMm), info = pieceInfo(kind), s = cutShift(kind, variant);
  const c = document.createElement('canvas'); c.width = art.width; c.height = art.height;
  const ctx = c.getContext('2d')!;
  // The bleed (3 mm) is far wider than the cut wanders, so the moved art still fills the piece.
  ctx.drawImage(art, s.x * pxPerMm, s.z * pxPerMm);
  // Beyond the bleed the picture would be empty, and the small copies of it that are drawn from far
  // away would mix that emptiness into the rim: the art's own rim is spread outwards under it.
  ctx.globalCompositeOperation = 'destination-over';
  for (const d of [2.4, 4.8, 7.2]) for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6; ctx.drawImage(art, (s.x + Math.cos(a) * d) * pxPerMm, (s.z + Math.sin(a) * d) * pxPerMm); }
  const e = info.edges[0]!, at = ctx.getImageData(Math.round(c.width / 2 + ((e.a.x + e.b.x) / 2 - e.nx) * pxPerMm), Math.round(c.height / 2 + ((e.a.z + e.b.z) / 2 - e.nz) * pxPerMm), 1, 1).data;
  ctx.fillStyle = `rgb(${at[0]},${at[1]},${at[2]})`; ctx.fillRect(0, 0, c.width, c.height);
  ctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(pxPerMm, 0, 0, pxPerMm, c.width / 2, c.height / 2);
  finishFace(ctx, info, variant, d.look);
  return c;
}

/** Folder under public/themes of the designs whose faces are baked. */
export const BAKED_DIR: Readonly<Record<string, string>> = { 'flat-survey': 'survey', 'flat-circuit': 'mainboard' };
export const faceFile = (kind: PieceKind, variant: number): string => `${kind}-${variant}.webp`;

export interface BakedFace { readonly file: string; readonly kind: PieceKind; readonly variant: number; readonly w: number; readonly h: number; /** Millimetres the picture covers (3 mm of bleed all round). */ readonly mmW: number; readonly mmH: number }
export interface BakeManifest {
  readonly design: string; readonly pxPerMm: number; readonly bleed: number;
  /** Hash of the drawing code the pictures were baked from: src/themes/__tests__/baked.test.ts says "bake again" when it no longer fits. */
  readonly source: string;
  readonly faces: readonly BakedFace[];
}

const manifests = new Map<string, Promise<BakeManifest>>();
const baseUrl = (): string => ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/');
async function fetchManifest(dir: string): Promise<BakeManifest> {
  const r = await fetch(`${baseUrl()}themes/${dir}/manifest.json`);
  if (!r.ok) throw new Error(`themes/${dir}/manifest.json: ${r.status}`);
  return await r.json() as BakeManifest;
}
/** Kept once it is here; one that did not come is asked for again the next time. */
function manifestOf(dir: string): Promise<BakeManifest> {
  let m = manifests.get(dir);
  if (!m) {
    m = fetchManifest(dir);
    manifests.set(dir, m);
    m.catch(() => { manifests.delete(dir); });
  }
  return m;
}

export interface FaceSource { readonly image: HTMLImageElement | HTMLCanvasElement; readonly baked: boolean; readonly mmW: number; readonly mmH: number }

/**
 * The picture of a face for the table: the baked file, and an error when it cannot be had now. A
 * design without baked faces is painted, and so is any with `baked: false` (the viewer, so that it
 * shows the code as it is). The picture covers the piece and 3 mm of bleed; chitBody's uv fit it.
 */
export async function faceSource(d: FlatDesign, kind: PieceKind, variant: number, o: { baked?: boolean; pxPerMm?: number } = {}): Promise<FaceSource> {
  const { hx, hz } = extent(pieceInfo(kind)), size = { mmW: hx * 2, mmH: hz * 2 }, dir = BAKED_DIR[d.id];
  if (dir && o.baked !== false) {
    const f = (await manifestOf(dir)).faces.find(x => x.kind === kind && x.variant === variant);
    if (!f) throw new Error(`No baked face ${kind} ${variant} in themes/${dir}: run tools/designs/bake.mjs`);
    const img = new Image();
    img.src = `${baseUrl()}themes/${dir}/${f.file}`;
    await img.decode();
    return { image: img, baked: true, ...size };
  }
  return { image: finishedFace(d, kind, variant, o.pxPerMm ?? FACE_PX), baked: false, ...size };
}

/** The picture as a texture for chitMaterials().face. The caller disposes it. */
export async function faceTexture(d: FlatDesign, kind: PieceKind, variant: number, o: { baked?: boolean; pxPerMm?: number; anisotropy?: number } = {}): Promise<THREE.Texture> {
  return asTexture((await faceSource(d, kind, variant, o)).image, o.anisotropy ?? 4);
}
function asTexture(image: HTMLImageElement | HTMLCanvasElement, anisotropy: number): THREE.Texture {
  const map = image instanceof HTMLCanvasElement ? new THREE.CanvasTexture(image) : new THREE.Texture(image);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

/** The chit-board piece with this face, painted now: a Group of the printed sheet and the cut core (the design viewer). */
export function flatTile(d: FlatDesign, kind: PieceKind, variant: number, anisotropy: number, detail: Detail = 'near'): THREE.Group {
  const info = pieceInfo(kind), mats = materialsOf(d, anisotropy), geo = chitBody(info, detail);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo.face, mats.face(asTexture(finishedFace(d, kind, variant), anisotropy))));
  g.add(new THREE.Mesh(geo.body, mats.body));
  return g;
}
const viewerMaterials = new WeakMap<FlatDesign, ChitMaterials>();
function materialsOf(d: FlatDesign, anisotropy: number): ChitMaterials {
  let m = viewerMaterials.get(d);
  if (!m) { m = chitMaterials(d.look, { anisotropy }); viewerMaterials.set(d, m); }
  return m;
}

// ── For a real print ────────────────────────────────────────────────────────────────────────────

/**
 * The die line of a kind of piece as an SVG in millimetres, the size of its print file (the piece
 * with 3 mm of bleed all round, the origin at the piece's centre): the cut round the outline with
 * its rounded corners, one cut per D-shaped belt hole (true arcs), and, as a guide that is not cut,
 * the edge of the bleed.
 */
export function dieLineSvg(info: PieceInfo): string {
  const { hx, hz } = extent(info), f = (v: number): string => (Math.round(v * 1000) / 1000).toString();
  const p = info.outline, n = p.length;
  let outline = '';
  p.forEach((q, i) => {
    const a = p[(i + n - 1) % n]!, b = p[(i + 1) % n]!, lu = Math.hypot(a.x - q.x, a.z - q.z), lv = Math.hypot(b.x - q.x, b.z - q.z);
    const convex = (q.x - a.x) * (b.z - q.z) - (q.z - a.z) * (b.x - q.x) > 0, k = CHIT.corner * Math.tan(Math.PI / 6);
    const s = { x: q.x + ((a.x - q.x) / lu) * k, z: q.z + ((a.z - q.z) / lu) * k }, e = { x: q.x + ((b.x - q.x) / lv) * k, z: q.z + ((b.z - q.z) / lv) * k };
    // The outline runs clockwise on the sheet (y down), so a corner that sticks out turns with sweep 1.
    outline += `${i ? 'L' : 'M'}${f(s.x)} ${f(s.z)}A${CHIT.corner} ${CHIT.corner} 0 0 ${convex ? 1 : 0} ${f(e.x)} ${f(e.z)}`;
  });
  const holes = chitHoles(info).map(h => {
    const o = holeOutline(h.port, 0, 2), a = o[0]!, b = o[o.length - 1]!;
    return `  <path id="hole-${h.pos}" d="M${f(a.x)} ${f(a.z)}A${HOLE.radius} ${HOLE.radius} 0 1 1 ${f(b.x)} ${f(b.z)}Z"/>`;
  });
  const bleed = outlinePoints(info, BLEED).map((q, i) => `${i ? 'L' : 'M'}${f(q.x)} ${f(q.z)}`).join('') + 'Z';
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(hx * 2)}mm" height="${f(hz * 2)}mm" viewBox="${f(-hx)} ${f(-hz)} ${f(hx * 2)} ${f(hz * 2)}">`,
    `<title>Die line: ${info.kind}. Millimetres. Magenta: cut. Cyan, dashed: edge of the ${BLEED} mm bleed (not cut).</title>`,
    `<path id="bleed" d="${bleed}" fill="none" stroke="#00aeef" stroke-width="0.1" stroke-dasharray="1 1"/>`,
    `<g id="cut" fill="none" stroke="#ec008c" stroke-width="0.1">`,
    `  <path id="outline" d="${outline}Z"/>`,
    ...holes,
    `</g>`,
    `</svg>`,
  ].join('\n') + '\n';
}

// ── The seam check ──────────────────────────────────────────────────────────────────────────────

export interface SeamResult {
  readonly piece: string;
  /** Colour difference (0-255 per channel, root mean square of the three) between this piece's edges and the design's average edge: mean and worst place. */
  readonly mean: number; readonly worst: number;
  /** The same without the 6 mm round inputs, outputs and mine exits. */
  readonly groundMean: number; readonly groundWorst: number;
  /** How far the edges are from their own mirror image (ground only, mean). */
  readonly mirror: number;
  /** Where the worst ground place is: edge number, mm from the edge's middle. */
  readonly at: string;
}

const N = 180, INSET = 0.4, HALF = 17.6;

/** Samples every edge of every kind and variant 0.4 mm in, and compares it with the average edge (mirrored). */
export function seamCheck(d: FlatDesign): SeamResult[] {
  const rows: { piece: string; edges: { rgb: Float32Array; ground: Uint8Array }[] }[] = [];
  for (const kind of PIECE_KINDS) for (let v = 0; v < variantsOf(d, kind); v++) {
    const info = pieceInfo(kind), px = 10, c = paintFace(d, kind, v, px), { hx, hz } = extent(info);
    const img = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    const edges = info.edges.map((e, ei) => {
      const rgb = new Float32Array(N * 3), ground = new Uint8Array(N), mx = (e.a.x + e.b.x) / 2 - e.nx * INSET, mz = (e.a.z + e.b.z) / 2 - e.nz * INSET;
      for (let i = 0; i < N; i++) {
        const u = -HALF + (2 * HALF * i) / (N - 1), x = mx - e.nz * u, z = mz + e.nx * u;
        const cx = Math.round((x + hx) * px), cz = Math.round((z + hz) * px);
        let r = 0, g = 0, b = 0;
        for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const q = ((cz + j) * c.width + cx + k) * 4; r += img.data[q]!; g += img.data[q + 1]!; b += img.data[q + 2]!; }
        rgb.set([r / 9, g / 9, b / 9], i * 3);
        ground[i] = info.ports.some(p => p.edge === ei && p.role !== 'belt' && p.role !== 'disabled' && Math.hypot(p.x - x, p.z - z) < 6) ? 0 : 1;
      }
      return { rgb, ground };
    });
    rows.push({ piece: variantsOf(d, kind) > 1 ? `${kind} ${v + 1}` : kind, edges });
  }
  // The average edge and its mirror image, from the ground of every piece.
  const sum = new Float64Array(N * 3), count = new Float64Array(N);
  for (const r of rows) for (const e of r.edges) for (let i = 0; i < N; i++) if (e.ground[i]) for (const j of [i, N - 1 - i]) { count[j]!++; for (let k = 0; k < 3; k++) sum[j * 3 + k]! += e.rgb[i * 3 + k]!; }
  const ref = sum.map((s, i) => s / Math.max(1, count[Math.floor(i / 3)]!));
  const diff = (a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number): number => Math.sqrt([0, 1, 2].reduce((s, k) => s + (a[i * 3 + k]! - b[j * 3 + k]!) ** 2, 0) / 3);
  const round = (v: number): number => Math.round(v * 10) / 10;
  return rows.map(r => {
    let all = 0, n = 0, worst = 0, ga = 0, gn = 0, gw = 0, mir = 0, mn = 0, at = '';
    r.edges.forEach((e, ei) => {
      for (let i = 0; i < N; i++) {
        const v = diff(e.rgb, i, ref, i);
        all += v; n++; worst = Math.max(worst, v);
        if (!e.ground[i]) continue;
        ga += v; gn++;
        if (e.ground[N - 1 - i]) { mir += diff(e.rgb, i, e.rgb, N - 1 - i); mn++; }
        if (v > gw) { gw = v; at = `edge ${ei}, ${round(-HALF + (2 * HALF * i) / (N - 1))} mm`; }
      }
    });
    return { piece: r.piece, mean: round(all / n), worst: round(worst), groundMean: round(ga / Math.max(1, gn)), groundWorst: round(gw), mirror: round(mir / Math.max(1, mn)), at };
  });
}
