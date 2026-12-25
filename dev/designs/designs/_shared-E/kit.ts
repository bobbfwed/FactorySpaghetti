// Tools shared by the two designs of package E (solid-clockwork, solid-reef): tops painted on a
// canvas (colour, and optionally roughness / metal / relief), the game's symbols as shapes,
// sweeping along any line, lathes and numerals. Nothing here decides how a design looks.

import * as THREE from 'three';
import { outlinePoints } from '../../lib/flat';
import type { Material, P2, PieceInfo } from '../../lib/types';

// ── Painted tops ────────────────────────────────────────────────────────────────────────────────

export type Ctx = CanvasRenderingContext2D;
export interface Painted {
  readonly color: THREE.CanvasTexture;
  /** R = relief (128 level), G = roughness, B = metal: usable as bumpMap, roughnessMap and metalnessMap at once. */
  readonly data: THREE.CanvasTexture | null;
  readonly hx: number; readonly hz: number;
}
const GROW = 1;

/** Half width and height of the painted picture of a piece's top. */
export function extentOf(info: PieceInfo): { hx: number; hz: number } {
  const p = outlinePoints(info, GROW);
  return { hx: Math.max(...p.map(q => q.x)), hz: Math.max(...p.map(q => q.z)) };
}

/**
 * Paint the top of a piece, in millimetres (x right, y = the model frame's z, origin at the piece's
 * centre). `paint` is called once for the colours and, with `data`, once more for the data picture.
 */
export function paintTop(info: PieceInfo, pxPerMm: number, paint: (ctx: Ctx, data: boolean) => void, withData = false): Painted {
  const { hx, hz } = extentOf(info);
  const one = (data: boolean): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = Math.round(hx * 2 * pxPerMm); c.height = Math.round(hz * 2 * pxPerMm);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(pxPerMm, 0, 0, pxPerMm, c.width / 2, c.height / 2);
    ctx.save();
    paint(ctx, data);
    ctx.restore();
    const t = new THREE.CanvasTexture(c);
    if (!data) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  };
  return { color: one(false), data: withData ? one(true) : null, hx, hz };
}

/** Give a geometry whose uv is (x, z) in mm (hexGround, flatTop) the uv of a painted top. */
export function mapUv(g: THREE.BufferGeometry, t: { hx: number; hz: number }): THREE.BufferGeometry {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + t.hx) / (2 * t.hx), 1 - (uv.getY(i) + t.hz) / (2 * t.hz));
  uv.needsUpdate = true;
  return g;
}

/** The flat top face of a piece at height y, uv = (x, z) in mm, with `holes` (closed lines of points) left open. */
export function flatTop(info: PieceInfo, y = 3, holes: readonly (readonly P2[])[] = []): THREE.BufferGeometry {
  const rim = info.outline.map(p => new THREE.Vector2(p.x, p.z)), hs = holes.map(h => h.map(p => new THREE.Vector2(p.x, p.z)));
  const pts = [...rim, ...hs.flat()];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap(p => [p.x, y, p.y]), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pts.flatMap(() => [0, 1, 0]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(pts.flatMap(p => [p.x, p.y]), 2));
  g.setIndex(THREE.ShapeUtils.triangulateShape(rim, hs).flatMap(([a, b, c]) => {
    const A = pts[a!]!, B = pts[b!]!, C = pts[c!]!;
    return (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) < 0 ? [a!, b!, c!] : [a!, c!, b!];
  }));
  return g.toNonIndexed();
}

/** A circle as a closed line of points. */
export function circle(x: number, z: number, r: number, n = 40): P2[] {
  return Array.from({ length: n }, (_, i) => ({ x: x + r * Math.cos((i / n) * Math.PI * 2), z: z + r * Math.sin((i / n) * Math.PI * 2) }));
}

/** The upright sides of a piece from y0 to y1. */
export function sides(info: PieceInfo, y0: number, y1: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [];
  for (const e of info.edges) for (const [p, y] of [[e.a, y0], [e.a, y1], [e.b, y1], [e.a, y0], [e.b, y1], [e.b, y0]] as const) { pos.push(p.x, y, p.z); nor.push(e.nx, 0, e.nz); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return g;
}

// ── The game's symbols as shapes ────────────────────────────────────────────────────────────────

export type Sign = Material | 'bolt' | 'plus' | 'square';
/** Outlines on the 24 x 24 grid of the game's icons (y down), centred on (12, 12). */
const SIGN: Readonly<Record<Exclude<Sign, 'sphere' | 'square'>, readonly (readonly [number, number])[]>> = {
  ore: [[12, 3.4], [13.2, 4], [21.4, 18], [21.3, 19.4], [20.2, 20], [3.8, 20], [2.7, 19.4], [2.6, 18], [10.8, 4]],
  plate: [[8.2, 5.5], [21.4, 5.5], [22.3, 6.2], [22.2, 7.1], [16.7, 17.7], [15.5, 18.5], [2.6, 18.5], [1.7, 17.8], [1.8, 16.9], [7.1, 6.3]],
  tesseract: [[12, 2.5], [14.3, 9.7], [21.5, 12], [14.3, 14.3], [12, 21.5], [9.7, 14.3], [2.5, 12], [9.7, 9.7]],
  bolt: [[15, 2.6], [6.4, 13.4], [11.4, 13.4], [9, 21.4], [17.8, 10.4], [12.8, 10.4], [15.4, 2.6]],
  plus: [[10.2, 4], [13.8, 4], [13.8, 10.2], [20, 10.2], [20, 13.8], [13.8, 13.8], [13.8, 20], [10.2, 20], [10.2, 13.8], [4, 13.8], [4, 10.2], [10.2, 10.2]],
};

/** A symbol as a shape `size` mm across, in x (right) and y (up on the page): lay it down with `lying`. */
export function signShape(what: Sign, size: number): THREE.Shape {
  const k = size / 20, s = new THREE.Shape();
  if (what === 'sphere') { s.absarc(0, 0, 9 * k, 0, Math.PI * 2, false); return s; }
  if (what === 'square') {
    const h = 8.5 * k, r = 2 * k;
    s.moveTo(-h + r, -h); s.lineTo(h - r, -h); s.quadraticCurveTo(h, -h, h, -h + r); s.lineTo(h, h - r); s.quadraticCurveTo(h, h, h - r, h);
    s.lineTo(-h + r, h); s.quadraticCurveTo(-h, h, -h, h - r); s.lineTo(-h, -h + r); s.quadraticCurveTo(-h, -h, -h + r, -h);
    return s;
  }
  SIGN[what].forEach(([x, y], i) => { const px = (x - 12) * k, py = -(y - 12) * k; if (i) s.lineTo(px, py); else s.moveTo(px, py); });
  s.closePath();
  return s;
}

/** A shape as a slab lying on y = 0, `thick` high; its "up on the page" points to -z. */
export function lying(shape: THREE.Shape, thick: number, bevel = 0): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick - bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, bevelOffset: -bevel, curveSegments: 14 });
  return g.rotateX(-Math.PI / 2);
}

/** A shape as a slab standing upright in the x-y plane, `thick` deep, centred on z = 0. */
export function standing(shape: THREE.Shape, thick: number): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, -thick / 2);
}

// ── Lines and turned shapes ─────────────────────────────────────────────────────────────────────

export interface V3 { readonly x: number; readonly y: number; readonly z: number }

/**
 * Sweep a cross-section along a line of points (level sideways, like sweepBelt, for anything that
 * is not a belt): `profile` as [side, up] with + to the right of travel, joined in order and closed.
 * uv.x = mm along the line.
 */
export function sweepLine(pts: readonly V3[], profile: readonly (readonly [number, number])[], o: { closed?: boolean; caps?: boolean; u0?: number } = {}): THREE.BufferGeometry {
  const prof = o.closed === false ? [...profile] : [...profile, profile[0]!];
  const n = pts.length, pos: number[] = [], uv: number[] = [];
  const ring = (i: number): THREE.Vector3[] => {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(n - 1, i + 1)]!, p = pts[i]!;
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, tx = (b.x - a.x) / l, tz = (b.z - a.z) / l;
    return prof.map(([w, h]) => new THREE.Vector3(p.x - tz * w, p.y + h, p.z + tx * w));
  };
  let u = o.u0 ?? 0, r0 = ring(0);
  for (let i = 1; i < n; i++) {
    const r1 = ring(i), u1 = u + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y, pts[i]!.z - pts[i - 1]!.z);
    let v = 0;
    for (let k = 1; k < prof.length; k++) {
      const p = r0[k - 1]!, q = r0[k]!, r = r1[k]!, t = r1[k - 1]!, v1 = v + Math.hypot(prof[k]![0] - prof[k - 1]![0], prof[k]![1] - prof[k - 1]![1]);
      for (const [w, a, b] of [[p, u, v], [q, u, v1], [r, u1, v1], [p, u, v], [r, u1, v1], [t, u1, v]] as const) { pos.push(w.x, w.y, w.z); uv.push(a, b); }
      v = v1;
    }
    r0 = r1; u = u1;
  }
  if (o.caps && o.closed !== false) {
    const tri = THREE.ShapeUtils.triangulateShape(profile.map(([w, h]) => new THREE.Vector2(w, h)), []);
    for (const [i, flip] of [[0, false], [n - 1, true]] as const) {
      const r = ring(i);
      for (const t of tri) { const [a, b, c] = t as [number, number, number]; for (const w of flip ? [r[a]!, r[b]!, r[c]!] : [r[a]!, r[c]!, r[b]!]) { pos.push(w.x, w.y, w.z); uv.push(0, 0); } }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** Points on the ground along a 2D line, at height y. */
export const onGround = (pts: readonly P2[], y: number): V3[] => pts.map(p => ({ x: p.x, y, z: p.z }));

/** A line of points made evenly spaced, about `step` mm apart, and smoothed. */
export function resample(pts: readonly P2[], step: number): P2[] {
  const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p.x, 0, p.z)), false, 'centripetal');
  const n = Math.max(2, Math.round(curve.getLength() / step));
  return curve.getSpacedPoints(n).map(v => ({ x: v.x, z: v.z }));
}

/** A round tube through points. */
export function tube(pts: readonly V3[], radius: number, o: { sides?: number; closed?: boolean; segments?: number; taper?: number } = {}): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p.x, p.y, p.z)), o.closed ?? false, 'centripetal');
  const seg = o.segments ?? Math.max(4, pts.length * 3), g = new THREE.TubeGeometry(curve, seg, radius, o.sides ?? 6, o.closed ?? false);
  if (o.taper !== undefined) {
    // Thinner towards the end: pull each ring towards its centre.
    const pos = g.getAttribute('position') as THREE.BufferAttribute, sidesN = (o.sides ?? 6) + 1, c = new THREE.Vector3();
    for (let i = 0; i <= seg; i++) {
      curve.getPointAt(i / seg, c);
      const k = 1 - (1 - o.taper) * (i / seg);
      for (let j = 0; j < sidesN; j++) { const q = i * sidesN + j; pos.setXYZ(q, c.x + (pos.getX(q) - c.x) * k, c.y + (pos.getY(q) - c.y) * k, c.z + (pos.getZ(q) - c.z) * k); }
    }
    g.computeVertexNormals();
  }
  return g;
}

/** A turned shape: points [radius, height] from the bottom up, turned about the upright axis. */
export function lathe(profile: readonly (readonly [number, number])[], segments = 20): THREE.BufferGeometry {
  // Faces must look outwards: the profile runs anticlockwise (radius to the right, height up), closed along the axis.
  const loop = [...profile, [0, profile[profile.length - 1]![1]] as const, [0, profile[0]![1]] as const];
  let area = 0;
  loop.forEach(([r, y], i) => { const [r1, y1] = loop[(i + 1) % loop.length]!; area += r * y1 - r1 * y; });
  const pts = (area < 0 ? [...profile].reverse() : profile).map(([r, y]) => new THREE.Vector2(Math.max(1e-4, r), y));
  return new THREE.LatheGeometry(pts, segments);
}

/** A flat ring lying at y = 0 (top face only, both sides drawn if the material says so). */
export function ringFlat(r0: number, r1: number, segments = 32, a0 = 0, a1 = Math.PI * 2): THREE.BufferGeometry {
  return new THREE.RingGeometry(r0, r1, segments, 1, a0, a1 - a0).rotateX(-Math.PI / 2);
}

// ── Numerals ────────────────────────────────────────────────────────────────────────────────────

const numerals = new Map<string, THREE.CanvasTexture>();
/** A numeral 1-18 on a clear square, in its own colours (6 and 9 underlined), with an outline. */
export interface NumberStyle { fill: string; stroke?: string; font?: string; weight?: number; strokeWidth?: number; /** A ring of this many marks round the numeral, in the fill colour. */ ticks?: number; /** Size of the numeral, 1 = as usual. */ scale?: number }
export function numberTexture(n: number, o: NumberStyle): THREE.CanvasTexture {
  const key = `${n}|${JSON.stringify(o)}`;
  let t = numerals.get(key);
  if (t) return t;
  const px = 160, c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d')!, text = String(n), bar = n === 6 || n === 9;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.font = `${o.weight ?? 800} ${(text.length > 1 ? 0.6 : 0.76) * (o.scale ?? 1) * px}px ${o.font ?? 'Georgia, "Times New Roman", serif'}`;
  if (o.ticks) {
    g.strokeStyle = o.fill; g.lineCap = 'butt';
    for (let i = 0; i < o.ticks; i++) {
      const a = (i / o.ticks) * Math.PI * 2, big = i % (o.ticks / 12) === 0, r0 = px * (big ? 0.435 : 0.455), r1 = px * 0.485;
      g.lineWidth = px * (big ? 0.022 : 0.012);
      g.beginPath(); g.moveTo(px / 2 + r0 * Math.cos(a), px / 2 + r0 * Math.sin(a)); g.lineTo(px / 2 + r1 * Math.cos(a), px / 2 + r1 * Math.sin(a)); g.stroke();
    }
  }
  const y = px / 2 + (bar ? -0.05 : 0.03) * px;
  if (o.stroke) { g.strokeStyle = o.stroke; g.lineWidth = (o.strokeWidth ?? 0.07) * px; g.strokeText(text, px / 2, y); if (bar) g.strokeRect(px * 0.33, px * 0.82, px * 0.34, px * 0.07); }
  g.fillStyle = o.fill;
  g.fillText(text, px / 2, y);
  if (bar) g.fillRect(px * 0.33, px * 0.82, px * 0.34, px * 0.07);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  numerals.set(key, t);
  return t;
}

const numeralMats = new Map<string, THREE.Material>();
const squares = new Map<number, THREE.BufferGeometry>();
/** A numeral `size` mm across lying face up with its top at -z; unlit, so it reads in any light. */
export function numberFace(n: number, size: number, o: NumberStyle): THREE.Mesh {
  const key = `${n}|${JSON.stringify(o)}`;
  let m = numeralMats.get(key);
  if (!m) numeralMats.set(key, m = new THREE.MeshBasicMaterial({ map: numberTexture(n, o), alphaTest: 0.35, polygonOffset: true, polygonOffsetFactor: -2, toneMapped: false }));
  let g = squares.get(size);
  if (!g) squares.set(size, g = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2));
  const mesh = new THREE.Mesh(g, m);
  mesh.userData['shadow'] = false;
  return mesh;
}

/** One material per colour, made by `make` the first time. */
export function byColor<T extends THREE.Material>(make: (color: string) => T): (color: string) => T {
  const all = new Map<string, T>();
  return (color) => { let m = all.get(color); if (!m) all.set(color, m = make(color)); return m; };
}

export const TAU = Math.PI * 2;
/** Angle (rotation.y) that turns local +z to point along (dx, dz). */
export const yawTo = (dx: number, dz: number): number => Math.atan2(dx, dz);
