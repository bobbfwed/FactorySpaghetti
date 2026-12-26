// Shared tools of the two "planet, part 1" 3D designs (solid-colony, solid-redrock): the game's
// symbols as shapes, prisms from a ground plan, paths that behave like belts (for stubs and ore
// tracks), a record of roof heights, and the ribbon of light that follows a hidden belt over a roof.
// Only tools: nothing here decides how a design looks.

import * as THREE from 'three';
import { MATERIAL_COLOR } from '../../table/materialColors';
import type { Material, P2, PieceBelt, PieceInfo, Stub } from '../lib/types';

export const GREEN: Readonly<Record<Material, string>> = MATERIAL_COLOR;
export const TOP = 3;
export const TAU = Math.PI * 2;

// ── Symbols ─────────────────────────────────────────────────────────────────────────────────────
// Shapes are drawn x right, y up, centred. lay() puts them flat on the piece: shape y points to -z
// (the far side as a piece lies unturned), as on the printed tiles.

type XY = readonly [number, number];

/** A polygon with rounded corners. */
export function roundedPoly(pts: readonly XY[], r: number): THREE.Shape {
  const s = new THREE.Shape(), n = pts.length;
  const cut = (a: XY, b: XY): XY => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.min(r, l / 2) / l; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; };
  for (let i = 0; i < n; i++) {
    const p = pts[i]!, before = pts[(i + n - 1) % n]!, after = pts[(i + 1) % n]!;
    const a = cut(p, before), b = cut(p, after);
    if (i === 0) s.moveTo(a[0], a[1]); else s.lineTo(a[0], a[1]);
    s.quadraticCurveTo(p[0], p[1], b[0], b[1]);
  }
  s.closePath();
  return s;
}

/** The game's symbol of a material, `size` mm across: triangle, parallelogram, circle, four-point star. */
export function symbolShape(m: Material, size: number): THREE.Shape {
  const h = size / 2;
  if (m === 'ore') return roundedPoly([[0, h * 0.92], [h * 1.02, -h * 0.82], [-h * 1.02, -h * 0.82]], size * 0.1);
  if (m === 'plate') return roundedPoly([[-h * 0.42, h * 0.66], [h * 1.06, h * 0.66], [h * 0.42, -h * 0.66], [-h * 1.06, -h * 0.66]], size * 0.08);
  if (m === 'sphere') { const s = new THREE.Shape(); s.absarc(0, 0, h * 0.9, 0, TAU, false); return s; }
  const s = new THREE.Shape(), k = h * 0.24;
  s.moveTo(0, h); s.lineTo(k, k); s.lineTo(h, 0); s.lineTo(k, -k); s.lineTo(0, -h); s.lineTo(-k, -k); s.lineTo(-h, 0); s.lineTo(-k, k); s.closePath();
  return s;
}

/** The power bolt, `size` mm tall. */
export function boltShape(size: number): THREE.Shape {
  const k = size / 14.8, s = new THREE.Shape();
  ([[13.6, 4.6], [7.6, 13], [11.2, 13], [9.6, 19.4], [16.2, 10.4], [12.5, 10.4], [14.4, 4.6]] as const).forEach(([x, y], i) => { const X = (x - 10.6) * k, Y = -(y - 12) * k; if (i) s.lineTo(X, Y); else s.moveTo(X, Y); });
  s.closePath();
  return s;
}

export function plusShape(size: number, t = size * 0.22): THREE.Shape {
  const h = size / 2, w = t / 2;
  return roundedPoly([[-w, h], [w, h], [w, w], [h, w], [h, -w], [w, -w], [w, -h], [-w, -h], [-w, -w], [-h, -w], [-h, w], [-w, w]], 0);
}

export function rectShape(w: number, h: number, r = 0): THREE.Shape {
  return roundedPoly([[-w / 2, h / 2], [w / 2, h / 2], [w / 2, -h / 2], [-w / 2, -h / 2]], r);
}

/** An arrow head (a chevron) pointing along +x: `w` across, `l` long, `t` thick. */
export function chevronShape(w: number, l: number, t: number): THREE.Shape {
  const h = w / 2;
  return roundedPoly([[-l / 2, h], [-l / 2 + t, h], [l / 2, 0], [-l / 2 + t, -h], [-l / 2, -h], [l / 2 - t, 0]], 0);
}

/** A shape laid flat, `thick` mm high from y = 0: shape x stays x, shape y points to -z. */
export function lay(shape: THREE.Shape, thick = 0.3, segments = 10): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: segments }).rotateX(-Math.PI / 2);
}

/** A shape standing upright in the x-y plane, `thick` mm deep, centred on z. */
export function stand(shape: THREE.Shape, thick = 0.3, segments = 10): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: segments }).translate(0, 0, -thick / 2);
}

/** The upgrade symbol's squares: `n` rounded squares fanned down to the right, `size` mm across in all; each as [shape, x, z]. */
export function stackedSquares(n: number, size: number): { shape: THREE.Shape; x: number; z: number }[] {
  const step = size * 0.14, s = size - step * (n - 1);
  return Array.from({ length: n }, (_, i) => ({ shape: rectShape(s, s, s * 0.16), x: -size / 2 + i * step + s / 2, z: -size / 2 + i * step + s / 2 }));
}

/** What each input of a building shows: the printed pieces' symbols (Plate: Ore; Sphere: Ore and Plate; Tesseract: Sphere, Ore and Plate). */
export function recipeSymbols(p: PieceInfo): Material[] {
  if (!p.recipe) return [];
  const all = new Set(p.recipe.inputs.flat());
  return (['sphere', 'ore', 'plate'] as const).filter(m => all.has(m));
}

// ── Ground plans ────────────────────────────────────────────────────────────────────────────────

/** A regular polygon; `squash` narrows it along z. */
export function ngon(n: number, r: number, o: { x?: number; z?: number; turn?: number; squash?: number } = {}): P2[] {
  return Array.from({ length: n }, (_, i) => { const a = (o.turn ?? 0) + (i / n) * TAU; return { x: (o.x ?? 0) + r * Math.cos(a), z: (o.z ?? 0) + r * Math.sin(a) * (o.squash ?? 1) }; });
}

/** A rectangle hx x hz (half sizes) with its corners cut by `c`, or rounded with `round` points each. */
export function cutRect(hx: number, hz: number, c: number, round = 0): P2[] {
  if (round <= 0) return [{ x: -hx + c, z: -hz }, { x: hx - c, z: -hz }, { x: hx, z: -hz + c }, { x: hx, z: hz - c }, { x: hx - c, z: hz }, { x: -hx + c, z: hz }, { x: -hx, z: hz - c }, { x: -hx, z: -hz + c }];
  const out: P2[] = [];
  for (const [sx, sz, a0] of [[1, -1, -Math.PI / 2], [1, 1, 0], [-1, 1, Math.PI / 2], [-1, -1, Math.PI]] as const) {
    for (let i = 0; i <= round; i++) { const a = a0 + (i / round) * (Math.PI / 2); out.push({ x: sx * (hx - c) + c * Math.cos(a), z: sz * (hz - c) + c * Math.sin(a) }); }
  }
  return out;
}

const area = (poly: readonly P2[]): number => poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]!; return s + p.x * q.z - q.x * p.z; }, 0) / 2;

/** How far a point is outside a convex ground plan (negative inside). */
export function outside(poly: readonly P2[], x: number, z: number): number {
  const sign = area(poly) > 0 ? 1 : -1;
  let d = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!, l = Math.hypot(b.x - a.x, b.z - a.z);
    d = Math.max(d, (sign * ((x - a.x) * (b.z - a.z) - (z - a.z) * (b.x - a.x))) / l);
  }
  return d;
}

/** The upright walls of a ground plan from y0 to y1, facing outwards. uv: mm along the wall and up, times `uv`. */
export function walls(poly: readonly P2[], y0: number, y1: number, uv = 1 / 8, lean = 0): THREE.BufferGeometry {
  const pos: number[] = [], tex: number[] = [], ccw = area(poly) < 0;
  const cx = poly.reduce((s, p) => s + p.x, 0) / poly.length, cz = poly.reduce((s, p) => s + p.z, 0) / poly.length;
  const up = (p: P2): P2 => ({ x: cx + (p.x - cx) * (1 - lean), z: cz + (p.z - cz) * (1 - lean) });
  let u = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!, l = Math.hypot(b.x - a.x, b.z - a.z), A = up(a), B = up(b);
    const quad: (readonly [number, number, number, number, number])[] = [[a.x, y0, a.z, u, y0], [b.x, y0, b.z, u + l, y0], [B.x, y1, B.z, u + l, y1], [a.x, y0, a.z, u, y0], [B.x, y1, B.z, u + l, y1], [A.x, y1, A.z, u, y1]];
    for (const [x, y, z, s, t] of ccw ? quad : [quad[0]!, quad[2]!, quad[1]!, quad[3]!, quad[5]!, quad[4]!]) { pos.push(x, y, z); tex.push(s * uv, t * uv); }
    u += l;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  g.computeVertexNormals();
  return g;
}

/** The flat top of a ground plan at height y (facing up). uv: mm times `uv`. */
export function lid(poly: readonly P2[], y: number, uv = 1 / 8, grow = 1): THREE.BufferGeometry {
  const cx = poly.reduce((s, p) => s + p.x, 0) / poly.length, cz = poly.reduce((s, p) => s + p.z, 0) / poly.length;
  const pts = poly.map(p => new THREE.Vector2(cx + (p.x - cx) * grow, -(cz + (p.z - cz) * grow)));
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts)).rotateX(-Math.PI / 2).translate(0, y, 0);
  const a = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * uv, a.getY(i) * uv);
  return g;
}

/** Walls and lid in one: a solid block on a ground plan. `lean` draws the top in (0.1 = by a tenth). */
export function prism(poly: readonly P2[], y0: number, y1: number, o: { uv?: number; lean?: number } = {}): THREE.BufferGeometry[] {
  return [walls(poly, y0, y1, o.uv, o.lean ?? 0), lid(poly, y1, o.uv, 1 - (o.lean ?? 0))];
}

// ── Paths that behave like belts ────────────────────────────────────────────────────────────────

/** A line through points that sweepBelt and the like take for a belt (underside at `y`). */
export function pathBelt(points: readonly P2[], y = TOP, size = { width: 9, height: 2 }): PieceBelt {
  const len: number[] = [0];
  for (let i = 1; i < points.length; i++) len.push(len[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z));
  const total = len[len.length - 1]!;
  const place = (s: number): P2 => {
    const v = Math.min(total, Math.max(0, s));
    let i = 1;
    while (i < len.length - 1 && len[i]! < v) i++;
    const a = points[i - 1]!, b = points[i]!, t = (v - len[i - 1]!) / Math.max(1e-9, len[i]! - len[i - 1]!);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  };
  const at = (s: number): { x: number; z: number; tx: number; tz: number; y: number; slope: number } => {
    const p = place(s), a = place(Math.max(0, s - 0.8)), b = place(Math.min(total, s + 0.8)), l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: p.x, z: p.z, tx: (b.x - a.x) / l, tz: (b.z - a.z) / l, y, slope: 0 };
  };
  return { id: 'path', index: 0, from: 0, to: 0, owner: 'blue', color: '#000000', length: total, s0: 0, s1: total, at, chainStart: 0, chainLength: 0, buried: null, size, cargo: [], prev: { pos: 0, joins: 'none' }, next: { pos: 0, joins: 'none' }, curve: null as unknown as PieceBelt['curve'] };
}

/** A way as a path from the tile's edge inwards, and straight on for `into` mm past its end (negative: that much shorter). */
export function wayPath(way: readonly P2[], into = 0, y = TOP): PieceBelt {
  if (into < 0) { const all = pathBelt(way, y); return pathBelt(Array.from({ length: 25 }, (_, i) => { const f = all.at(((all.length + into) * i) / 24); return { x: f.x, z: f.z }; }), y); }
  const a = way[way.length - 2]!, b = way[way.length - 1]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return pathBelt(into > 0 ? [...way, { x: b.x + ((b.x - a.x) / l) * into, z: b.z + ((b.z - a.z) / l) * into }] : way, y);
}
/** A stub as a path from the tile's edge inwards, `into` mm past where it meets the module square. */
export const stubPath = (stub: Stub, into = 0, y = TOP): PieceBelt => wayPath(stub.path, into, y);

/** The same path walked the other way. */
export function reversed(b: PieceBelt): PieceBelt {
  return { ...b, at: (s) => { const f = b.at(b.s0 + b.s1 - s); return { ...f, tx: -f.tx, tz: -f.tz, slope: -f.slope }; } };
}

const sampled = new WeakMap<PieceBelt, Map<number, Float32Array>>();
/** Distance from a point to a path's centre line. (The path's points are worked out once and kept: a path never changes.) */
export function pathDistance(b: PieceBelt, x: number, z: number, step = 1.5): number {
  let steps = sampled.get(b);
  if (!steps) sampled.set(b, steps = new Map());
  let pts = steps.get(step);
  if (!pts) {
    const list: number[] = [];
    for (let s = b.s0; s <= b.s1; s += step) { const f = b.at(s); list.push(f.x, f.z); }
    steps.set(step, pts = new Float32Array(list));
  }
  let d = Infinity;
  for (let i = 0; i < pts.length; i += 2) { const dx = pts[i]! - x, dz = pts[i + 1]! - z, q = dx * dx + dz * dz; if (q < d) d = q; }
  return Math.sqrt(d);
}

// ── Roofs ───────────────────────────────────────────────────────────────────────────────────────

/** Keeps the height of everything a building is made of, so a ribbon can be laid over it. */
export class Roofs {
  private readonly tops: ((x: number, z: number) => number)[] = [];
  constructor(private readonly base = TOP) {}
  /** A block on a ground plan. */
  plan(poly: readonly P2[], top: number): this { this.tops.push((x, z) => (outside(poly, x, z) <= 0 ? top : -Infinity)); return this; }
  box(x: number, z: number, hx: number, hz: number, top: number, yaw = 0): this {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.tops.push((px, pz) => { const dx = px - x, dz = pz - z, u = dx * c - dz * s, v = dx * s + dz * c; return Math.abs(u) <= hx && Math.abs(v) <= hz ? top : -Infinity; });
    return this;
  }
  /** An upright cylinder or cone: radius r at height y0, rTop at `top`. */
  cyl(x: number, z: number, r: number, top: number, rTop = r, y0 = top): this {
    this.tops.push((px, pz) => { const d = Math.hypot(px - x, pz - z); return d <= rTop ? top : d <= r ? top - ((d - rTop) / (r - rTop)) * (top - y0) : -Infinity; });
    return this;
  }
  /** Part of a ball of radius r with its middle at height cy. */
  ball(x: number, z: number, r: number, cy: number): this {
    this.tops.push((px, pz) => { const d = Math.hypot(px - x, pz - z); return d < r ? cy + Math.sqrt(r * r - d * d) : -Infinity; });
    return this;
  }
  /** A lying cylinder from a to b, radius r, its axis at height cy. */
  barrel(a: P2, b: P2, r: number, cy: number): this {
    const l = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / l, uz = (b.z - a.z) / l;
    this.tops.push((px, pz) => { const t = (px - a.x) * ux + (pz - a.z) * uz, d = Math.abs((px - a.x) * uz - (pz - a.z) * ux); return t >= 0 && t <= l && d < r ? cy + Math.sqrt(r * r - d * d) : -Infinity; });
    return this;
  }
  /** A ridged roof on a box: the ridge runs along its x (before turning), from `eaves` up to `ridge`. */
  gable(x: number, z: number, hx: number, hz: number, eaves: number, ridge: number, yaw = 0): this {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.tops.push((px, pz) => { const dx = px - x, dz = pz - z, u = dx * c - dz * s, v = dx * s + dz * c; return Math.abs(u) <= hx && Math.abs(v) <= hz ? eaves + (ridge - eaves) * (1 - Math.abs(v) / hz) : -Infinity; });
    return this;
  }
  /** Anything else: a function that gives the top at a place (-Infinity where it is not). */
  add(top: (x: number, z: number) => number): this { this.tops.push(top); return this; }
  y(x: number, z: number): number { let h = this.base; for (const t of this.tops) h = Math.max(h, t(x, z)); return h; }
}

/**
 * A ribbon that lies on the roofs above a belt from distance a to b: it climbs walls and follows
 * domes, so a hidden belt can be followed across a building.
 */
export function roofRibbon(belt: PieceBelt, a: number, b: number, roof: (x: number, z: number) => number, o: { half?: number; above?: number; step?: number } = {}): THREE.BufferGeometry {
  const half = o.half ?? 1, above = o.above ?? 0.14, step = o.step ?? 0.6;
  interface Ring { lx: number; lz: number; rx: number; rz: number; y: number }
  const ring = (s: number, y?: number): Ring => {
    const f = belt.at(s);
    const lx = f.x + f.tz * half, lz = f.z - f.tx * half, rx = f.x - f.tz * half, rz = f.z + f.tx * half;
    return { lx, lz, rx, rz, y: y ?? Math.max(roof(f.x, f.z), roof(lx, lz), roof(rx, rz)) + above };
  };
  const rings: Ring[] = [];
  let before = ring(a), sBefore = a;
  rings.push(before);
  const n = Math.max(1, Math.ceil((b - a) / step));
  for (let i = 1; i <= n; i++) {
    const s = a + ((b - a) * i) / n, now = ring(s);
    if (Math.abs(now.y - before.y) > 0.9) {
      // A wall between the two: find it, and go straight up (or down) just outside it.
      let lo = sBefore, hi = s;
      for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (Math.abs(ring(m).y - before.y) > 0.9) hi = m; else lo = m; }
      const rising = now.y > before.y, at = rising ? lo - 0.12 : hi + 0.12;
      rings.push(ring(at, before.y), ring(at, ring(hi).y));
    }
    rings.push(now);
    before = now; sBefore = s;
  }
  const pos: number[] = [];
  for (let i = 1; i < rings.length; i++) {
    const p = rings[i - 1]!, q = rings[i]!;
    pos.push(p.lx, p.y, p.lz, p.rx, p.y, p.rz, q.rx, q.y, q.rz, p.lx, p.y, p.lz, q.rx, q.y, q.rz, q.lx, q.y, q.lz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// ── Small things ────────────────────────────────────────────────────────────────────────────────

/** A tube through points [x, y, z]. */
export function pipe(points: readonly (readonly [number, number, number])[], r: number, o: { sides?: number; smooth?: boolean } = {}): THREE.BufferGeometry {
  const pts = points.map(p => new THREE.Vector3(p[0], p[1], p[2]));
  const curve = o.smooth === false ? new THREE.CurvePath<THREE.Vector3>() : new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.25);
  if (o.smooth === false) for (let i = 1; i < pts.length; i++) (curve as THREE.CurvePath<THREE.Vector3>).add(new THREE.LineCurve3(pts[i - 1]!, pts[i]!));
  return new THREE.TubeGeometry(curve, Math.max(2, (points.length - 1) * (o.smooth === false ? 1 : 6)), r, o.sides ?? 6, false);
}

/** A straight bar from a to b ([x, y, z]), `t` thick (square, or round with `sides`). */
export function bar(a: readonly [number, number, number], b: readonly [number, number, number], t: number, sides = 4): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), l = A.distanceTo(B);
  const g = sides === 4 ? new THREE.BoxGeometry(t, l, t) : new THREE.CylinderGeometry(t / 2, t / 2, l, sides);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  return g.applyQuaternion(q).translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
}

/** Where the pips of a die face lie, in units of the face from -1 to 1. */
export function pips(value: number): XY[] {
  const a = 0.5;
  const at: Record<number, XY[]> = {
    1: [[0, 0]], 2: [[-a, -a], [a, a]], 3: [[-a, -a], [0, 0], [a, a]], 4: [[-a, -a], [a, -a], [-a, a], [a, a]],
    5: [[-a, -a], [a, -a], [0, 0], [-a, a], [a, a]], 6: [[-a, -a], [a, -a], [-a, 0], [a, 0], [-a, a], [a, a]],
  };
  return at[value] ?? [];
}

/** The six faces of a die with `value` up: [value, turn that brings +y (the face's own up) to its normal]. */
export function dieFaces(value: number): { value: number; q: THREE.Quaternion }[] {
  const rest = [1, 2, 3, 4, 5, 6].filter(v => v !== value && v !== 7 - value), l = rest[0]!, r = rest.find(v => v !== l && v !== 7 - l)!;
  const dirs: [number, number, number][] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  return [l, 7 - l, value, 7 - value, r, 7 - r].map((v, i) => ({ value: v, q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dirs[i]!)) }));
}

/** A colour from '#rrggbb', made lighter (t > 0, towards white) or darker (t < 0, towards black). */
export function shade(hex: string, t: number): THREE.Color {
  const c = new THREE.Color(hex);
  return t >= 0 ? c.lerp(new THREE.Color('#ffffff'), t) : c.lerp(new THREE.Color('#000000'), -t);
}

// ── Places to keep clear ────────────────────────────────────────────────────────────────────────

/**
 * What loose scenery (stones, craters, mesas, props) must stay off: signs, the works' own conveyors,
 * belt points, where material, meeple and Teleporters stand. Each entry gives the distance to it.
 */
export class Clear {
  private readonly tests: ((x: number, z: number) => number)[] = [];
  disc(x: number, z: number, r: number): this { this.tests.push((px, pz) => Math.hypot(px - x, pz - z) - r); return this; }
  /** A rectangle with half sizes hx, hz, turned by yaw. */
  rect(x: number, z: number, hx: number, hz: number, yaw = 0): this {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.tests.push((px, pz) => { const dx = px - x, dz = pz - z, u = Math.abs(dx * c - dz * s) - hx, v = Math.abs(dx * s + dz * c) - hz; return u <= 0 && v <= 0 ? Math.max(u, v) : Math.hypot(Math.max(u, 0), Math.max(v, 0)); });
    return this;
  }
  path(b: PieceBelt, half: number): this { this.tests.push((px, pz) => pathDistance(b, px, pz, 1.2) - half); return this; }
  plan(poly: readonly P2[]): this { this.tests.push((px, pz) => outside(poly, px, pz)); return this; }
  /** Distance to the nearest of them (negative inside one). */
  d(x: number, z: number): number { let d = Infinity; for (const t of this.tests) d = Math.min(d, t(x, z)); return d; }
  free(x: number, z: number, margin = 0): boolean { return this.d(x, z) > margin; }
}

/**
 * The places every piece keeps clear: its belt points, inputs and outputs with what stands on them,
 * the meeple's place, a mine's two slots and its ore tracks. `ways`: a design's own ways in and out.
 */
export function keepClear(p: PieceInfo, meeple?: P2 | null, ways?: readonly PieceBelt[]): Clear {
  const c = new Clear();
  for (const q of p.ports) if (q.role !== 'disabled') c.disc(q.hole.x, q.hole.z, 5.4);
  p.stubs.forEach((s, i) => {
    c.path(ways?.[i] ?? stubPath(s, 2), 6).disc(s.material.x, s.material.z, 8).disc(s.teleporter.x, s.teleporter.z, 8);
  });
  const m = meeple === undefined ? p.meeple : meeple;
  if (m) c.disc(m.x, m.z, 6.5);
  for (const s of p.mineSlots) c.disc(s.x, s.z, 12);
  for (const t of p.tracks) c.path(pathBelt(t.points), 6);
  return c;
}

/** A ground plan moved by (dx, dz). */
export const moved = (poly: readonly P2[], dx: number, dz: number): P2[] => poly.map(q => ({ x: q.x + dx, z: q.z + dz }));
