// Shared by the two designs of package D (solid-wreck, solid-ice): a builder that can draw ink
// outlines, small shapes, a path that the library's sweepBelt can follow, and a sheet of symbols.
// Nothing in here decides how a design looks.

import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Builder, canvasTexture, placed, type Place } from '../lib/solid';
import { ICON_PATH } from '../lib/flat';
import type { Material, P2, PieceBelt } from '../lib/types';

export type At = Place | THREE.Matrix4;
export const matrixOf = (at: At): THREE.Matrix4 => (at instanceof THREE.Matrix4 ? at : placed(at));
export const TAU = Math.PI * 2;

/** The same shape grown by `w` mm along its smoothed normals: drawn with its back faces only, it is an ink outline. */
export function hull(g: THREE.BufferGeometry, w: number): THREE.BufferGeometry {
  const p = new THREE.BufferGeometry();
  p.setAttribute('position', g.getAttribute('position').clone());
  if (g.index) p.setIndex(g.index.clone());
  const m = mergeVertices(p, 1e-3);
  m.computeVertexNormals();
  const pos = m.getAttribute('position'), nor = m.getAttribute('normal');
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) + nor.getX(i) * w, pos.getY(i) + nor.getY(i) * w, pos.getZ(i) + nor.getZ(i) * w);
  return m;
}

export interface AddOptions {
  /** Outline width in mm, or false for none (default: the kit's width). */
  ink?: number | false;
  /** The outline's material when it is not the kit's (a tunnelled copy, say). */
  inkMat?: THREE.Material;
}

/** Collects shapes by material, as the library's Builder does, and an outline hull for each when the kit has ink. */
export class Kit {
  private readonly b = new Builder();
  private readonly inks = new Map<THREE.Material, THREE.BufferGeometry[]>();
  constructor(private readonly ink: THREE.Material | null = null, private readonly width = 0.45) {}

  add(m: THREE.Material, geometry: THREE.BufferGeometry, at?: At, color?: THREE.ColorRepresentation, o: AddOptions = {}): this {
    const g = at ? geometry.clone().applyMatrix4(matrixOf(at)) : geometry;
    this.b.add(m, g, undefined, color);
    if (this.ink && o.ink !== false) {
      const im = o.inkMat ?? this.ink, l = this.inks.get(im), h = hull(g, o.ink ?? this.width);
      if (l) l.push(h); else this.inks.set(im, [h]);
    }
    return this;
  }
  box(m: THREE.Material, w: number, h: number, d: number, at?: At, color?: THREE.ColorRepresentation, o?: AddOptions): this { return this.add(m, box(w, h, d), at, color, o); }
  cyl(m: THREE.Material, r: number, h: number, at?: At, color?: THREE.ColorRepresentation, o: AddOptions & { top?: number; sides?: number } = {}): this { return this.add(m, cyl(r, h, o.top ?? r, o.sides ?? 14), at, color, o); }
  ball(m: THREE.Material, r: number, at?: At, color?: THREE.ColorRepresentation, o: AddOptions & { w?: number; h?: number } = {}): this { return this.add(m, new THREE.SphereGeometry(r, o.w ?? 12, o.h ?? 8), at, color, o); }

  build(name = ''): THREE.Group {
    const out = this.b.build(name);
    for (const [m, gs] of this.inks) {
      const b = new Builder();
      for (const g of gs) b.add(m, g);
      const mesh = b.build().children[0] as THREE.Mesh;
      mesh.name = 'ink';
      mesh.userData['shadow'] = false;
      out.add(mesh);
    }
    return out;
  }
}

// ── Shapes (all stand on y = 0 unless said otherwise) ───────────────────────────────────────────

export const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
export const cyl = (r: number, h: number, top = r, sides = 14, open = false): THREE.BufferGeometry => new THREE.CylinderGeometry(top, r, h, sides, 1, open).translate(0, h / 2, 0);
/** Turned on a lathe: points [radius, height] from the bottom up. */
export const lathe = (pts: readonly (readonly [number, number])[], sides = 16): THREE.BufferGeometry => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), sides);
/** A polygon in the xz plane (clockwise or not), from y = 0 up to `h`. */
export function prism(poly: readonly P2[], h: number, bevel = 0): THREE.BufferGeometry {
  const s = new THREE.Shape(poly.map(p => new THREE.Vector2(p.x, -p.z)));
  return new THREE.ExtrudeGeometry(s, { depth: h - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 }).rotateX(-Math.PI / 2).translate(0, bevel, 0);
}
/** A round bar through points in space. */
export function tube(pts: readonly (readonly [number, number, number])[], r: number, sides = 6, o: { segs?: number; tension?: number; closed?: boolean } = {}): THREE.BufferGeometry {
  const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), o.closed ?? false, 'catmullrom', o.tension ?? 0.5);
  return new THREE.TubeGeometry(c, o.segs ?? Math.max(2, pts.length * 4), r, sides, o.closed ?? false);
}
/** A straight bar from a to b, `w` x `d` thick (square when d is left out). */
export function bar(a: readonly [number, number, number], b: readonly [number, number, number], w: number, d = w): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), l = A.distanceTo(B);
  const g = new THREE.BoxGeometry(w, l, d).translate(0, l / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  return g.applyQuaternion(q).translate(A.x, A.y, A.z);
}
/** A flat stroke lying at height y: a line through points, `width` mm wide (a function of 0..1 along it for a tapered one). */
export function stroke(pts: readonly P2[], width: number | ((t: number) => number), y: number | ((p: P2) => number), closed = false): THREE.BufferGeometry {
  const n = pts.length, pos: number[] = [], at = (i: number): P2 => (closed ? pts[(i + n) % n]! : pts[Math.min(n - 1, Math.max(0, i))]!);
  const side: [number, number, number][][] = [];
  const count = closed ? n + 1 : n;
  for (let i = 0; i < count; i++) {
    const p = at(i), a = at(i - 1), b = at(i + 1);
    let tx = b.x - a.x, tz = b.z - a.z;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l; tz /= l;
    const w = (typeof width === 'number' ? width : width(i / (count - 1))) / 2, h = typeof y === 'number' ? y : y(p);
    side.push([[p.x + tz * w, h, p.z - tx * w], [p.x - tz * w, h, p.z + tx * w]]);
  }
  for (let i = 1; i < side.length; i++) {
    const [a, b] = side[i - 1] as [[number, number, number], [number, number, number]], [c, d] = side[i] as [[number, number, number], [number, number, number]];
    pos.push(...a, ...b, ...d, ...a, ...d, ...c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // Whichever way it was wound, it faces up.
  const nor = g.getAttribute('normal');
  if (nor.count > 0 && nor.getY(0) < 0) { const idx = Array.from({ length: pos.length / 3 }, (_, i) => (i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i)); g.setIndex(idx); const f = g.toNonIndexed(); f.computeVertexNormals(); return f; }
  return g;
}
/** A flat disc or ring lying at y = 0, facing up. */
export function disc(r: number, sides = 20, inner = 0): THREE.BufferGeometry {
  return (inner > 0 ? new THREE.RingGeometry(inner, r, sides) : new THREE.CircleGeometry(r, sides)).rotateX(-Math.PI / 2);
}
/** A flat triangle fan / polygon from points in space, visible from both sides. */
export function shard(pts: readonly (readonly [number, number, number])[]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 1; i < pts.length - 1; i++) { pos.push(...pts[0]!, ...pts[i]!, ...pts[i + 1]!); pos.push(...pts[0]!, ...pts[i + 1]!, ...pts[i]!); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

const hash3 = (x: number, y: number, z: number, seed: number): number => {
  let h = Math.imul(Math.round(x * 97), 374761393) ^ Math.imul(Math.round(y * 97), 668265263) ^ Math.imul(Math.round(z * 97), 2147483647) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Knock every corner out of place by up to `amount` mm (the same for corners that share a place, so nothing tears). */
export function wobble(g: THREE.BufferGeometry, amount: number, seed = 1, keepY = false): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(i, x + (hash3(x, y, z, seed) - 0.5) * 2 * amount, y + (keepY ? 0 : (hash3(x, y, z, seed + 7) - 0.5) * 2 * amount), z + (hash3(x, y, z, seed + 13) - 0.5) * 2 * amount);
  }
  g.computeVertexNormals();
  return g;
}
/** Facets instead of smooth shading. */
export function faceted(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const f = g.index ? g.toNonIndexed() : g;
  f.computeVertexNormals();
  return f;
}

// ── Paths ───────────────────────────────────────────────────────────────────────────────────────

/** A line through points, as something sweepBelt can follow: chutes, tracks, stubs. `y` is the height of its underside. */
export function pathBelt(pts: readonly P2[], y: number | ((s: number, total: number) => number) = 3): PieceBelt {
  const len: number[] = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z));
  const total = len[len.length - 1]!;
  const dir = (i: number): P2 => { const a = pts[Math.max(0, Math.min(pts.length - 2, i))]!, b = pts[Math.max(0, Math.min(pts.length - 2, i)) + 1]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return { x: (b.x - a.x) / l, z: (b.z - a.z) / l }; };
  const h = (s: number): number => (typeof y === 'number' ? y : y(s, total));
  const at = (s0: number): { x: number; z: number; tx: number; tz: number; y: number; slope: number } => {
    const s = Math.min(total, Math.max(0, s0));
    let i = 1;
    while (i < pts.length - 1 && len[i]! < s) i++;
    const a = pts[i - 1]!, b = pts[i]!, t = (s - len[i - 1]!) / ((len[i]! - len[i - 1]!) || 1);
    // The direction blends over the corners, so swept shapes do not pinch.
    const d0 = dir(i - 1), d = t < 0.5 ? dir(i - 2) : dir(i), w = t < 0.5 ? 0.5 - t : t - 0.5;
    let tx = d0.x * (1 - w) + d.x * w, tz = d0.z * (1 - w) + d.z * w;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l; tz /= l;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx, tz, y: h(s), slope: (h(Math.min(total, s + 0.25)) - h(Math.max(0, s - 0.25))) / 0.5 };
  };
  return { id: 'path', index: 0, from: 0, to: 0, owner: 'blue', color: '#000000', curve: null as unknown as PieceBelt['curve'], length: total, s0: 0, s1: total, at, prev: { pos: 0, joins: 'none' }, next: { pos: 0, joins: 'none' }, chainStart: 0, chainLength: 0, buried: null, size: { width: 6.6, height: 1.5 }, cargo: [] };
}

/** The same path walked the other way. */
export function reversed(b: PieceBelt): PieceBelt {
  return { ...b, at: (s) => { const f = b.at(b.s0 + b.s1 - s); return { ...f, tx: -f.tx, tz: -f.tz, slope: -f.slope }; } };
}

// ── Symbols ─────────────────────────────────────────────────────────────────────────────────────

type Ctx = CanvasRenderingContext2D;
/**
 * A sheet of symbols on one texture. Each painter draws in a square from -1 to 1 (x right, y down).
 * quad() gives a rectangle lying face up with its top at -z that shows one of them.
 */
export class Atlas<K extends string> {
  readonly texture: THREE.CanvasTexture;
  private readonly place = new Map<string, number>();
  private readonly n: number;
  constructor(glyphs: Readonly<Record<K, (g: Ctx) => void>>, px = 192) {
    const keys = Object.keys(glyphs) as K[];
    this.n = Math.ceil(Math.sqrt(keys.length));
    keys.forEach((k, i) => this.place.set(k, i));
    this.texture = canvasTexture(this.n * px, this.n * px, (g) => {
      keys.forEach((k, i) => {
        g.save();
        g.translate(((i % this.n) + 0.5) * px, (Math.floor(i / this.n) + 0.5) * px);
        g.scale((px / 2) * 0.94, (px / 2) * 0.94);
        glyphs[k](g);
        g.restore();
      });
    });
  }
  quad(k: K, w: number, h = w): THREE.BufferGeometry {
    const g = new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const i = this.place.get(k)!, cx = i % this.n, cy = Math.floor(i / this.n);
    for (let j = 0; j < uv.count; j++) uv.setXY(j, (cx + uv.getX(j)) / this.n, 1 - (cy + 1 - uv.getY(j)) / this.n);
    return g;
  }
}

/** The game's material symbol, `size` units across, centred on the origin. */
export function pathMaterial(m: Material, size: number): Path2D {
  const q = new Path2D();
  q.addPath(new Path2D(ICON_PATH[m]), new DOMMatrix().scale(size / 20).translate(-12, -12));
  return q;
}
/** The power bolt, `size` units tall, centred on the origin. */
export function pathBolt(size: number, dx = 0, dy = 0): Path2D {
  const q = new Path2D(), k = size / 14.8;
  ([[13.6, 4.6], [7.6, 13], [11.2, 13], [9.6, 19.4], [16.2, 10.4], [12.5, 10.4], [14.4, 4.6]] as const).forEach(([a, b], i) => { const x = (a - 10.6) * k + dx, y = (b - 12) * k + dy; if (i) q.lineTo(x, y); else q.moveTo(x, y); });
  q.closePath();
  return q;
}
/** The upgrade symbol: n rounded squares fanned down to the right, `size` units across in all. */
export function pathSquares(n: number, size: number): Path2D[] {
  const step = size * 0.13, s = size - step * (n - 1);
  return Array.from({ length: n }, (_, i) => { const q = new Path2D(); q.roundRect(-size / 2 + i * step, -size / 2 + i * step, s, s, s * 0.16); return q; });
}
export function pathPlus(size: number, width = size * 0.2, dx = 0, dy = 0): Path2D {
  const q = new Path2D();
  q.rect(dx - size / 2, dy - width / 2, size, width); q.rect(dx - width / 2, dy - size / 2, width, size);
  return q;
}

/** One shared material per colour (or other key). */
export function cached<M extends THREE.Material>(make: (key: string) => M): (key: string) => M {
  const all = new Map<string, M>();
  return (key) => { let m = all.get(key); if (!m) all.set(key, m = make(key)); return m; };
}

/** A colour moved towards another: t 0 = a, 1 = b. */
export const blend = (a: THREE.ColorRepresentation, b: THREE.ColorRepresentation, t: number): THREE.Color => new THREE.Color(a).lerp(new THREE.Color(b), t);
