// Regolith Colony: how its shapes are collected and made. A Bag gathers triangles for one material
// (position, normal, uv, colour) straight into arrays, so a piece of a hundred shapes costs one mesh
// per material and no copies on the way. Below it: the few solids everything is built from, each
// with only the faces that can be seen, and the trough that is swept along a conveyor.

import * as THREE from 'three';
import { fitted } from '../lib/belts';
import { placed, type Place } from '../lib/solid';
import type { Detail, PieceBelt } from '../lib/types';
import { ALONG, BELT, BELT_PLAIN, C, FINISH, LIT, SURFACE, UNROLLED, belt, hull, lamp, troughV, type Rect, type UV } from './materials';

const colours = new Map<string, THREE.Color>();
export function colourOf(c: string | THREE.Color): THREE.Color {
  if (typeof c !== 'string') return c;
  let k = colours.get(c);
  if (!k) colours.set(c, k = new THREE.Color(c));
  return k;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _e = new THREE.Vector3(), _nm = new THREE.Matrix3();
const _v = [_a, _b, _c] as const;

/** Triangles of one material. */
export class Bag {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  constructor(readonly material: THREE.Material, private readonly plain: UV) {}

  /**
   * A shape in one colour. `uv`: a finish (the same place of the picture for every corner; default:
   * the bag's plain one), a rectangle the shape's own uv (0 to 1) are fitted into, or 'own' to keep
   * them. `flat`: every face flat (stones, crystals, facets) whatever the shape's normals are.
   */
  add(g: THREE.BufferGeometry, color: string | THREE.Color, at?: Place | THREE.Matrix4 | null, uv: UV | Rect | 'own' = this.plain, flat = false): this {
    const m = at ? (at instanceof THREE.Matrix4 ? at : placed(at)) : null;
    const P = g.getAttribute('position') as THREE.BufferAttribute, index = g.index;
    let N = flat ? null : g.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (!flat && !N) { g.computeVertexNormals(); N = g.getAttribute('normal') as THREE.BufferAttribute; }
    const U = g.getAttribute('uv') as THREE.BufferAttribute | undefined, k = colourOf(color), n = index ? index.count : P.count;
    if (m && N) _nm.getNormalMatrix(m);
    for (let t = 0; t + 2 < n; t += 3) {
      for (let j = 0; j < 3; j++) { _v[j]!.fromBufferAttribute(P, index ? index.getX(t + j) : t + j); if (m) _v[j]!.applyMatrix4(m); }
      if (!N) _n.subVectors(_b, _a).cross(_e.subVectors(_c, _a)).normalize();
      for (let j = 0; j < 3; j++) {
        const i = index ? index.getX(t + j) : t + j, p = _v[j]!;
        this.pos.push(p.x, p.y, p.z);
        if (N) { _n.fromBufferAttribute(N, i); if (m) _n.applyMatrix3(_nm); _n.normalize(); }
        this.nor.push(_n.x, _n.y, _n.z);
        if (uv === 'own') this.uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
        else if (uv.length === 2) this.uv.push(uv[0], uv[1]);
        else this.uv.push(uv[0] + (U ? U.getX(i) : 0.5) * (uv[2] - uv[0]), uv[1] + (U ? U.getY(i) : 0.5) * (uv[3] - uv[1]));
        this.col.push(k.r, k.g, k.b);
      }
    }
    return this;
  }

  /** One flat triangle or four-cornered face from points [x, y, z], counter-clockwise as seen from outside. */
  face(points: readonly (readonly [number, number, number])[], color: string | THREE.Color, uv: UV = this.plain, uvs?: readonly UV[]): this {
    const k = colourOf(color), [p0, p1, p2] = points as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
    _n.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]).cross(_e.set(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2])).normalize();
    for (const i of points.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) {
      const p = points[i]!, w = uvs?.[i] ?? uv;
      this.pos.push(p[0], p[1], p[2]); this.nor.push(_n.x, _n.y, _n.z); this.uv.push(w[0], w[1]); this.col.push(k.r, k.g, k.b);
    }
    return this;
  }

  get triangles(): number { return this.pos.length / 9; }

  mesh(): THREE.Mesh | null {
    if (this.pos.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    const mesh = new THREE.Mesh(g, this.material);
    mesh.name = this.material.name;
    return mesh;
  }
}

/** The bags of one piece or part. */
export class Kit {
  readonly hull = new Bag(hull, FINISH.paint);
  readonly lamp = new Bag(lamp, LIT);
  readonly belt = new Bag(belt, [0, BELT_PLAIN]);
  readonly far: boolean;
  constructor(detail: Detail | undefined) { this.far = detail === 'far'; }
  /** The near or the far number. */
  n(near: number, far: number): number { return this.far ? far : near; }
  build(name: string, first?: THREE.Object3D | null): THREE.Group {
    const out = new THREE.Group();
    out.name = name;
    if (first) out.add(first);
    for (const b of [this.hull, this.lamp, this.belt]) { const m = b.mesh(); if (m) out.add(m); }
    return out;
  }
}

// ── Solids ──────────────────────────────────────────────────────────────────────────────────────

const boxes = new Map<boolean, THREE.BufferGeometry>();
/** A box standing on y = 0, `w` along x, `h` high, `d` along z; without its underside unless asked. Each face has uv 0 to 1. */
export function box(w: number, h: number, d: number, bottom = false): THREE.BufferGeometry {
  let unit = boxes.get(bottom);
  if (!unit) {
    unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    // The faces come in the order +x, -x, +y, -y, +z, -z: leave the fourth out.
    if (!bottom) { const i = unit.index!.array; unit.setIndex([...i.slice(0, 18), ...i.slice(24)]); }
    boxes.set(bottom, unit);
  }
  return unit.clone().scale(w, h, d);
}

/** A cylinder or cone standing on y = 0: radius `r` at the foot, `top` at the top. `caps`: 'top' (default), 'both' or 'none'. */
export function cyl(r: number, h: number, sides: number, o: { top?: number; caps?: 'top' | 'both' | 'none' } = {}): THREE.BufferGeometry {
  const top = o.top ?? r, caps = o.caps ?? 'top';
  const g = new THREE.CylinderGeometry(top, r, h, sides, 1, caps === 'none').translate(0, h / 2, 0);
  // Sides first, then the top cap, then the bottom one.
  if (caps === 'top') g.setIndex([...g.index!.array.slice(0, sides * 6 + (top > 0 ? sides * 3 : 0))]);
  return g;
}

/** A flat ring lying at y = 0, facing up. */
export const ring = (inner: number, outer: number, sides: number): THREE.BufferGeometry => new THREE.RingGeometry(inner, outer, sides, 1).rotateX(-Math.PI / 2);
/** A disc lying at y = 0, facing up. */
export const disc = (r: number, sides: number): THREE.BufferGeometry => new THREE.CircleGeometry(r, sides).rotateX(-Math.PI / 2);
/** A shape lying at y = 0, facing up: shape x stays x, shape y points to -z. No thickness. */
export const flat = (shape: THREE.Shape, segments = 3): THREE.BufferGeometry => new THREE.ShapeGeometry(shape, segments).rotateX(-Math.PI / 2);
/** A cap of a ball: radius r, from its top down to `angle` (radians from the top), its middle at y = 0. */
export const cap = (r: number, w: number, h: number, angle = Math.PI / 2): THREE.BufferGeometry => new THREE.SphereGeometry(r, w, h, 0, Math.PI * 2, 0, angle);
/** A stone: eight or twenty flat faces. */
export const stone = (r: number, fine: boolean): THREE.BufferGeometry => (fine ? new THREE.IcosahedronGeometry(r, 0) : new THREE.OctahedronGeometry(r, 0));

/** A straight bar from a to b ([x, y, z]), `t` thick, square, without its ends (or with them); `three`: three-sided and open, the lightest bar there is. */
export function rod(a: readonly [number, number, number], b: readonly [number, number, number], t: number, ends = false, three = false): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), l = A.distanceTo(B);
  const g: THREE.BufferGeometry = three ? new THREE.CylinderGeometry(t * 0.62, t * 0.62, l, 3, 1, true) : new THREE.BoxGeometry(t, l, t);
  // +y and -y are the third and fourth faces of a box.
  if (!ends && !three) { const i = g.index!.array; g.setIndex([...i.slice(0, 12), ...i.slice(24)]); }
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  return g.applyQuaternion(q).translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
}

// ── Conveyors ───────────────────────────────────────────────────────────────────────────────────

const { wall: WALL, lip: LIP, band: BAND } = UNROLLED;
/** The trough across: [side, up, mm along the unrolled picture]. Near: wall, lip, band, lip, wall. Far: wall, a flat top, wall. */
const TROUGH_NEAR: readonly (readonly [number, number, number])[] = [[-4.5, 0, 0], [-4.5, 2, WALL], [-3.4, 1.3, WALL + LIP], [3.4, 1.3, WALL + LIP + BAND], [4.5, 2, WALL + 2 * LIP + BAND], [4.5, 0, 2 * WALL + 2 * LIP + BAND]];
const TROUGH_FAR: readonly (readonly [number, number, number])[] = [[-4.5, 0, 0], [-4.5, 1.7, WALL], [4.5, 1.7, WALL + 2 * LIP + BAND], [4.5, 0, 2 * WALL + 2 * LIP + BAND]];

/** How far apart the cross-sections of a swept shape are: close where the path rises or bends, far on a straight. */
export function stations(path: PieceBelt, s0: number, s1: number, far: boolean): number[] {
  const out = [s0], most = far ? 9 : 4.5, least = far ? 3 : 1.2;
  let s = s0, f = path.at(s0);
  while (s < s1 - 1e-6) {
    // The longest step that turns less than 0.13 (near) and leaves the height nearly straight.
    let step = Math.min(most, s1 - s);
    for (;;) {
      const g = path.at(s + step), mid = path.at(s + step / 2);
      const turn = Math.abs(Math.atan2(f.tx * g.tz - f.tz * g.tx, f.tx * g.tx + f.tz * g.tz)), sag = Math.abs(mid.y - (f.y + g.y) / 2);
      if (step <= least || (turn < (far ? 0.42 : 0.13) && sag < (far ? 0.3 : 0.07))) break;
      step = Math.max(least, step * 0.6);
    }
    s = Math.min(s1, s + step);
    if (s1 - s < least * 0.5) s = s1;
    out.push(s);
    f = path.at(s);
  }
  return out;
}

/** A conveyor along a path from s0 to s1, in one colour: the owner's, or the base's grey. `start`: millimetres of chain before s0 of the path, so the arrow heads run on from belt to belt (default: the path's own chain, fitted to the input it ends at). `open`: where a side (-1 left, 1 right of the travel) has no lip, because another way joins there; `drop`: this much lower, to lie under that one. */
export function trough(bag: Bag, path: PieceBelt, color: string | THREE.Color, far: boolean, o: { s0?: number; s1?: number; start?: number; open?: (s: number, side: -1 | 1) => boolean; drop?: number } = {}): void {
  const a = o.s0 ?? path.s0, b = o.s1 ?? path.s1, prof = far ? TROUGH_FAR : TROUGH_NEAR, drop = o.drop ?? 0;
  const at = o.open && !far ? Array.from({ length: Math.ceil(b - a) + 1 }, (_, i) => Math.min(b, a + i)) : stations(path, a, b, far);
  const start = o.start ?? path.chainStart - path.s0, fit = o.start === undefined ? fitted(path, ALONG) : 1;
  const cross = (s: number): { p: [number, number, number]; v: number }[] => {
    const f = path.at(s), up = 1 / Math.hypot(1, f.slope);
    return prof.map(([w, h0, mm]) => {
      // Where another way joins at the side, no lip: the band goes on to the edge.
      const flush = !far && h0 > SURFACE && !!o.open?.(s, w < 0 ? -1 : 1), h = (flush ? SURFACE : h0) - (h0 > 0 ? drop : 0);
      return { p: [f.x - f.tz * w - f.tx * h * f.slope * up, f.y + h * up, f.z + f.tx * w - f.tz * h * f.slope * up], v: troughV(flush ? WALL + LIP + (w < 0 ? 0.2 : BAND - 0.2) : mm) };
    });
  };
  let r0 = cross(at[0]!);
  for (let i = 1; i < at.length; i++) {
    const r1 = cross(at[i]!), u0 = ((start + at[i - 1]!) * fit) / ALONG, u1 = ((start + at[i]!) * fit) / ALONG;
    for (let k = 1; k < prof.length; k++) {
      const a0 = r0[k - 1]!, b0 = r0[k]!, b1 = r1[k]!, a1 = r1[k - 1]!;
      bag.face([a0.p, b0.p, b1.p, a1.p], color, undefined, [[u0, a0.v], [u0, b0.v], [u1, b1.v], [u1, a1.v]]);
    }
    r0 = r1;
  }
}

/** The ties of a conveyor that lies on the ground: one under every arrow head, reaching down into the ground, so over a crater it is a trestle. `from` to `to`: the stretch that shows; `start`: as for `trough`. */
export function ties(bag: Bag, path: PieceBelt, from: number, to: number, start: number): void {
  for (let u = Math.ceil((start + from + 1.2 - ALONG / 2) / ALONG) * ALONG + ALONG / 2; u - start <= to - 1.2; u += ALONG) tie(bag, path, u - start);
}
export function tie(bag: Bag, path: PieceBelt, s: number): void {
  const f = path.at(s);
  bag.add(box(BELT.width + 1.7, 3.4, 1.3), C.steel, { x: f.x, y: f.y - 2.5, z: f.z, yaw: Math.atan2(f.tx, f.tz) }, [0, BELT_PLAIN]);
}

/** A cross-section swept along a path: `profile` [side, up] in order, clockwise as seen looking along the travel. One colour, one finish. */
export function sweep(bag: Bag, path: PieceBelt, profile: readonly (readonly [number, number])[], s0: number, s1: number, color: string | THREE.Color, o: { far?: boolean; uv?: UV; lift?: number } = {}): void {
  const at = stations(path, s0, s1, o.far ?? false);
  const cross = (s: number): [number, number, number][] => { const f = path.at(s); return profile.map(([w, h]) => [f.x - f.tz * w, f.y + h + (o.lift ?? 0), f.z + f.tx * w]); };
  let r0 = cross(at[0]!);
  for (let i = 1; i < at.length; i++) {
    const r1 = cross(at[i]!);
    for (let k = 1; k < profile.length; k++) bag.face([r0[k - 1]!, r0[k]!, r1[k]!, r1[k - 1]!], color, o.uv);
    r0 = r1;
  }
}

/** A flat cross-section of a path at s, filled: `profile` as in sweep, facing along the travel (`ahead`) or against it. */
export function crossFace(bag: Bag, path: PieceBelt, profile: readonly (readonly [number, number])[], s: number, ahead: boolean, color: string | THREE.Color, uv?: UV): void {
  const f = path.at(s), pts = profile.map(([w, h]): [number, number, number] => [f.x - f.tz * w, f.y + h, f.z + f.tx * w]);
  // A fan from the first point: fine for the arches and boxes used here, which bulge outwards.
  for (let i = 1; i + 1 < pts.length; i++) bag.face(ahead ? [pts[0]!, pts[i]!, pts[i + 1]!] : [pts[0]!, pts[i + 1]!, pts[i]!], color, uv);
}
