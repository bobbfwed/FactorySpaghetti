// Building helpers for 3D (solid) designs: ground, swept belts and rails, tunnels cut where belts
// pass, portal frames, merging. All in the piece's model frame (mm, y up). See ../README.md.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { edgeFrame, smoothstep, type Noise2 } from './noise';
import { outlinePoints } from './flat';
import type { P2, PieceBelt, PieceInfo } from './types';

export * from './noise';

// ── Merging ─────────────────────────────────────────────────────────────────────────────────────

/** Makes geometries fit to be merged: plain triangles with position, normal, uv and (if any has one) colour. */
function even(gs: readonly THREE.BufferGeometry[]): THREE.BufferGeometry[] {
  const colour = gs.some(g => g.hasAttribute('color'));
  return gs.map(g0 => {
    const g = g0.index ? g0.toNonIndexed() : g0.clone();
    const n = g.getAttribute('position').count;
    if (!g.hasAttribute('normal')) g.computeVertexNormals();
    if (!g.hasAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (colour && !g.hasAttribute('color')) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    g.morphAttributes = {};
    return g;
  });
}

export function merge(gs: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (gs.length === 0) return new THREE.BufferGeometry();
  const g = mergeGeometries(even(gs), false);
  if (!g) throw new Error('merge: the geometries do not fit together');
  return g;
}

export interface Place { x?: number; y?: number; z?: number; yaw?: number; pitch?: number; roll?: number; scale?: number | readonly [number, number, number] }
/** A matrix from a place: scaled, rolled (about z), pitched (about x), turned (about y), then moved. */
export function placed(p: Place): THREE.Matrix4 {
  const s = p.scale ?? 1;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(p.x ?? 0, p.y ?? 0, p.z ?? 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(p.pitch ?? 0, p.yaw ?? 0, p.roll ?? 0, 'YXZ')),
    typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s),
  );
}

/**
 * Collects shapes by material and gives back one mesh per material: a piece made of hundreds of
 * shapes stays a handful of draw calls. `add(material, geometry, place)` may be called in any order.
 */
export class Builder {
  private readonly by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(material: THREE.Material, geometry: THREE.BufferGeometry, at?: Place | THREE.Matrix4, color?: THREE.ColorRepresentation): this {
    let g = geometry;
    if (at || color !== undefined) g = geometry.clone();
    if (at) g.applyMatrix4(at instanceof THREE.Matrix4 ? at : placed(at));
    if (color !== undefined) tint(g, color);
    const l = this.by.get(material);
    if (l) l.push(g); else this.by.set(material, [g]);
    return this;
  }
  /** A box standing on y (its underside), `w` along x, `h` high, `d` along z, before turning. */
  box(material: THREE.Material, w: number, h: number, d: number, at: Place = {}, color?: THREE.ColorRepresentation): this {
    return this.add(material, new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), at, color);
  }
  /** A cylinder or cone standing on y: radius `r` at the foot, `top` at the top. */
  cylinder(material: THREE.Material, r: number, h: number, at: Place = {}, o: { top?: number; sides?: number; color?: THREE.ColorRepresentation; open?: boolean } = {}): this {
    return this.add(material, new THREE.CylinderGeometry(o.top ?? r, r, h, o.sides ?? 24, 1, o.open ?? false).translate(0, h / 2, 0), at, o.color);
  }
  build(name = ''): THREE.Group {
    const out = new THREE.Group();
    out.name = name;
    for (const [m, gs] of this.by) { const mesh = new THREE.Mesh(merge(gs), m); mesh.name = m.name; out.add(mesh); }
    return out;
  }
}

/** Give a geometry one colour (use a material with vertexColors: true). */
export function tint(g: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const c = new THREE.Color(color), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  return g.setAttribute('color', new THREE.BufferAttribute(a, 3));
}

// ── Shapes from the piece ───────────────────────────────────────────────────────────────────────

/** The piece's outline (grown by `grow` mm) as a THREE.Shape, for ExtrudeGeometry. Shape y = -z, so lie an extrusion down with rotateX(-Math.PI / 2). */
export function outlineShape(info: PieceInfo, grow = 0): THREE.Shape {
  return new THREE.Shape(outlinePoints(info, grow).map(p => new THREE.Vector2(p.x, -p.z)));
}

/** A flat slab in the shape of the piece, from y0 up to y1. */
export function slab(info: PieceInfo, y0: number, y1: number, grow = 0, bevel = 0): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(outlineShape(info, grow - bevel), { depth: y1 - y0 - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  return g.rotateX(-Math.PI / 2).translate(0, y0 + bevel, 0);
}

/**
 * Ground in the shape of the piece: a height field with a straight skirt down to y = 0.
 *   height(x, z)  the height wanted there (the top of a plain tile is 3).
 *   rim           height along every edge, the same on all pieces (default 3); `band` mm further in
 *                 the ground is free. For an uneven edge, build `height` with seamless() or
 *                 edgeSymmetricNoise() from noise.ts and set rim to null.
 *   color(x, z, y, slope)  optional vertex colour; use a material with vertexColors: true.
 *   step          triangle size in mm (default 2). A blank at 2 mm is about 2,400 triangles.
 */
export function hexGround(info: PieceInfo, o: {
  height: Noise2; rim?: number | null; band?: number; step?: number; skirt?: boolean;
  color?: (x: number, z: number, y: number, slope: number) => THREE.ColorRepresentation;
}): THREE.BufferGeometry {
  const rim = o.rim === undefined ? 3 : o.rim, band = o.band ?? 6;
  const h = (x: number, z: number): number => {
    if (rim === null) return o.height(x, z);
    const w = smoothstep(0, band, edgeFrame(info, x, z).d);
    return w <= 0 ? rim : rim + (o.height(x, z) - rim) * w;
  };
  const n = Math.max(2, Math.round(39.75 / (o.step ?? 2)));
  const pos: number[] = [], nor: number[] = [], col: number[] = [], uv: number[] = [];
  const normal = (x: number, z: number): THREE.Vector3 => {
    const e = 0.4;
    return new THREE.Vector3(h(x - e, z) - h(x + e, z), 2 * e, h(x, z - e) - h(x, z + e)).normalize();
  };
  const c = new THREE.Color();
  const put = (p: P2): void => {
    const y = h(p.x, p.z), nn = normal(p.x, p.z);
    pos.push(p.x, y, p.z); nor.push(nn.x, nn.y, nn.z); uv.push(p.x, p.z);
    if (o.color) { c.set(o.color(p.x, p.z, y, 1 - nn.y)); col.push(c.r, c.g, c.b); }
  };
  info.hexCentres.forEach((m) => {
    for (let k = 0; k < 6; k++) {
      const corner = (i: number): P2 => { const a = (Math.PI / 3) * i - Math.PI / 6; return { x: m.x + 39.75 * Math.cos(a), z: m.z + 39.75 * Math.sin(a) }; };
      const A = corner(k), B = corner(k + 1);
      const at = (i: number, j: number): P2 => ({ x: m.x + ((A.x - m.x) * (i - j) + (B.x - m.x) * j) / n, z: m.z + ((A.z - m.z) * (i - j) + (B.z - m.z) * j) / n });
      for (let i = 1; i <= n; i++) for (let j = 0; j < i; j++) {
        put(at(i - 1, j)); put(at(i, j + 1)); put(at(i, j));
        if (j < i - 1) { put(at(i - 1, j)); put(at(i - 1, j + 1)); put(at(i, j + 1)); }
      }
    }
  });
  if (o.skirt !== false) {
    for (const e of info.edges) for (let i = 0; i < n; i++) {
      const a = { x: e.a.x + ((e.b.x - e.a.x) * i) / n, z: e.a.z + ((e.b.z - e.a.z) * i) / n }, b = { x: e.a.x + ((e.b.x - e.a.x) * (i + 1)) / n, z: e.a.z + ((e.b.z - e.a.z) * (i + 1)) / n };
      const ya = h(a.x, a.z), yb = h(b.x, b.z);
      for (const [p, y] of [[a, 0], [a, ya], [b, yb], [a, 0], [b, yb], [b, 0]] as const) {
        pos.push(p.x, y, p.z); nor.push(e.nx, 0, e.nz); uv.push(p.x, p.z);
        if (o.color) { c.set(o.color(p.x, p.z, y, 1)); col.push(c.r, c.g, c.b); }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (o.color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// ── Belts: sweeping, crossings, tunnels ─────────────────────────────────────────────────────────

/**
 * Sweep a cross-section along a belt: conveyor beds, side rails, trestle decks, tunnel linings.
 * `profile`: points [side, up] in mm (side: + is to the RIGHT of travel, up: from the belt's
 * underside), joined in order, `closed` back to the first; list them clockwise as seen looking
 * along the travel for outward faces. From distance `s0` to `s1` (default the whole belt, edge to
 * edge). uv.x = distance along the whole chain in mm, uv.y = mm along the profile, so a repeating
 * texture runs on from belt to belt.
 */
export function sweepBelt(belt: PieceBelt, profile: readonly (readonly [number, number])[], o: { s0?: number; s1?: number; step?: number; closed?: boolean; caps?: boolean } = {}): THREE.BufferGeometry {
  const a = o.s0 ?? belt.s0, b = o.s1 ?? belt.s1, n = Math.max(1, Math.ceil((b - a) / (o.step ?? 1.6)));
  const prof = o.closed === false ? [...profile] : [...profile, profile[0]!];
  const ring = (s: number): THREE.Vector3[] => {
    const f = belt.at(s), up = 1 / Math.hypot(1, f.slope);
    // Right of travel, seen from above with z down: (-tz, tx). "Up" leans back on a slope.
    return prof.map(([w, h]) => new THREE.Vector3(f.x - f.tz * w - f.tx * h * f.slope * up, f.y + h * up, f.z + f.tx * w - f.tz * h * f.slope * up));
  };
  const along: number[] = [0];
  for (let i = 1; i < prof.length; i++) along.push(along[i - 1]! + Math.hypot(prof[i]![0] - prof[i - 1]![0], prof[i]![1] - prof[i - 1]![1]));
  const pos: number[] = [], uv: number[] = [];
  let r0 = ring(a);
  for (let i = 1; i <= n; i++) {
    const s = a + ((b - a) * i) / n, r1 = ring(s), u0 = belt.chainStart + (a + ((b - a) * (i - 1)) / n) - belt.s0, u1 = belt.chainStart + s - belt.s0;
    for (let k = 1; k < prof.length; k++) {
      const p = r0[k - 1]!, q = r0[k]!, r = r1[k]!, t = r1[k - 1]!, v0 = along[k - 1]!, v1 = along[k]!;
      for (const [w, u, v] of [[p, u0, v0], [q, u0, v1], [r, u1, v1], [p, u0, v0], [r, u1, v1], [t, u1, v0]] as const) { pos.push(w.x, w.y, w.z); uv.push(u, v); }
    }
    r0 = r1;
  }
  const g = new THREE.BufferGeometry();
  if (o.caps && o.closed !== false) {
    const tri = THREE.ShapeUtils.triangulateShape(profile.map(([w, h]) => new THREE.Vector2(w, h)), []);
    for (const [s, out] of [[a, -1], [b, 1]] as const) {
      const r = ring(s), f = belt.at(s);
      for (const t of tri) {
        const [i, j, k] = t as [number, number, number], e = r[j]!.clone().sub(r[i]!).cross(r[k]!.clone().sub(r[i]!));
        for (const w of (e.x * f.tx + e.z * f.tz) * out > 0 ? [r[i]!, r[j]!, r[k]!] : [r[i]!, r[k]!, r[j]!]) { pos.push(w.x, w.y, w.z); uv.push(0, 0); }
      }
    }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals(); // flat along, crisp across: the profile's corners stay sharp
  return g;
}

export interface Crossing {
  /** Distance along the belt, and its place and direction of travel there. */
  readonly s: number; readonly x: number; readonly z: number; readonly tx: number; readonly tz: number;
  /** The belt's underside there. */
  readonly y: number;
  /** True where the belt goes into the footprint, false where it comes out. */
  readonly entering: boolean;
  /** The footprint side crossed: from footprint[side] to footprint[side + 1]. */
  readonly side: number;
}

/** Where a belt's centre line crosses the sides of a footprint (a closed polygon in the model frame): put portal frames there. */
export function beltCrossings(footprint: readonly P2[], belt: PieceBelt): Crossing[] {
  const out: Crossing[] = [], step = 0.4;
  let p = belt.at(belt.s0);
  for (let s = belt.s0 + step; s <= belt.s1 + 1e-6; s += step) {
    const q = belt.at(s);
    footprint.forEach((a, side) => {
      const b = footprint[(side + 1) % footprint.length]!;
      const rx = q.x - p.x, rz = q.z - p.z, sx = b.x - a.x, sz = b.z - a.z, den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-12) return;
      const t = ((a.x - p.x) * sz - (a.z - p.z) * sx) / den, u = ((a.x - p.x) * rz - (a.z - p.z) * rx) / den;
      if (t < 0 || t >= 1 || u < 0 || u >= 1) return;
      const at = s - step + t * step, f = belt.at(at);
      const m = belt.at(at + 0.2);
      out.push({ s: at, x: f.x, z: f.z, tx: f.tx, tz: f.tz, y: f.y, entering: within(footprint, m), side });
    });
    p = q;
  }
  return out;
}

/** Is a point inside a polygon? */
export function within(poly: readonly P2[], p: P2): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a.z > p.z) !== (b.z > p.z) && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) hit = !hit;
  }
  return hit;
}

/** Distance from a point to the centre line of the nearest belt (Infinity without belts): keep trees and rocks off belts with it. */
export function beltDistance(belts: readonly PieceBelt[], x: number, z: number): number {
  let d = Infinity;
  for (const b of belts) for (let s = b.s0; s <= b.s1; s += 1.5) { const f = b.at(s); d = Math.min(d, Math.hypot(f.x - x, f.z - z)); }
  return d;
}

/**
 * An upright arch or square frame round a belt where it passes a wall: `width` x `height` clear
 * opening (from the belt's underside), `bar` mm thick, `depth` mm along the belt. Its legs reach
 * down `foot` mm below the belt (default to the table). It stands square to the belt; give `wall`, the
 * footprint the crossing came from, to lay it flat against that wall instead, as wide as the slanting
 * opening is there.
 */
export function portalFrame(c: Crossing, o: { width: number; height: number; bar?: number; depth?: number; round?: boolean; foot?: number; wall?: readonly P2[] }): THREE.BufferGeometry {
  // The way through it: along the belt, or straight through the wall.
  let nx = c.tx, nz = c.tz, wider = 1;
  if (o.wall) {
    const a = o.wall[c.side]!, b = o.wall[(c.side + 1) % o.wall.length]!, l = Math.hypot(b.x - a.x, b.z - a.z);
    nx = (b.z - a.z) / l; nz = -(b.x - a.x) / l;
    wider = 1 / Math.max(0.35, Math.abs(nx * c.tx + nz * c.tz));
  }
  const bar = o.bar ?? 1.2, depth = o.depth ?? 2, foot = o.foot ?? c.y, w = (o.width / 2) * wider, W = w + bar;
  const s = new THREE.Shape(), r = o.round ? Math.min(o.width / 2, o.height) : 0;
  s.moveTo(-W, -foot); s.lineTo(-W, o.height - r);
  if (o.round) s.absellipse(0, o.height - r, W, r + bar, Math.PI, 0, true); else { s.lineTo(-W, o.height + bar); s.lineTo(W, o.height + bar); }
  s.lineTo(W, -foot); s.lineTo(w, -foot); s.lineTo(w, o.height - r);
  if (o.round) s.absellipse(0, o.height - r, w, r, 0, Math.PI, false); else { s.lineTo(w, o.height); s.lineTo(-w, o.height); }
  s.lineTo(-w, -foot); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -depth / 2);
  return g.rotateY(Math.atan2(nx, nz)).translate(c.x, c.y, c.z);
}

const TUNNEL_POINTS = 20;
export interface TunnelOptions {
  /** Clear width and height of the opening (default: the belt's size + 2.4 and + 6). Height is measured from the belt's underside. */
  width?: number; height?: number;
  /** No ceiling: everything above the belt is cut away (a trench, or a slot through a low wall). */
  openTop?: boolean;
  /** An arched top instead of a square one. */
  round?: boolean;
  /** How far below the belt's underside to cut as well (default 0.05). */
  below?: number;
  /** Colour of the inside of walls seen through the opening (default a dark grey). */
  inside?: THREE.ColorRepresentation;
}

interface TunnelData { readonly belts: number; readonly uniforms: Record<string, THREE.IUniform>; readonly opts: Required<Omit<TunnelOptions, 'inside' | 'width' | 'height'>> }
/** Kept on material.userData.tunnel, so the viewer can cut the shadow too. */
export const tunnelOf = (m: THREE.Material): TunnelData | undefined => m.userData['tunnel'] as TunnelData | undefined;

/**
 * A copy of `material` with a clean opening wherever a belt passes: fragments inside the corridor
 * swept along each belt (following its arches and lifts) are not drawn, and the inside of the walls
 * shows dark. Use it for walls and roofs that belts go through; give the opening an edge with
 * portalFrame at beltCrossings. Without belts it is a plain copy (its walls still two-sided).
 *
 * The corridor is worked out in the piece's model frame. The viewer sees to that for any mesh with
 * this material (it bakes the mesh's place into its geometry), so such a mesh may stand anywhere in
 * what `build` returns, but must not be moved by `update`.
 */
export function tunnelMaterial<T extends THREE.Material>(material: T, belts: readonly PieceBelt[], o: TunnelOptions = {}): T {
  const m = material.clone() as T;
  m.side = THREE.DoubleSide;
  if (belts.length === 0) return m;
  const path: THREE.Vector4[] = [];
  const size: THREE.Vector2[] = [];
  for (const b of belts) {
    // A little past the edge, so nothing is left standing on the seam itself.
    for (let i = 0; i < TUNNEL_POINTS; i++) {
      const s = b.s0 + ((b.s1 - b.s0) * i) / (TUNNEL_POINTS - 1), f = b.at(s), over = i === 0 ? -1 : i === TUNNEL_POINTS - 1 ? 1 : 0;
      path.push(new THREE.Vector4(f.x + f.tx * over, f.y, f.z + f.tz * over, 0));
    }
    size.push(new THREE.Vector2((o.width ?? b.size.width + 2.4) / 2, o.height ?? b.size.height + 6));
  }
  const data: TunnelData = {
    belts: belts.length,
    uniforms: { uTunnel: { value: path }, uTunnelSize: { value: size }, uTunnelInside: { value: new THREE.Color(o.inside ?? 0x17181c) } },
    opts: { openTop: o.openTop ?? false, round: o.round ?? false, below: o.below ?? 0.05 },
  };
  m.userData = { ...m.userData, tunnel: data };
  cut(m, data, true);
  return m;
}

/** The same opening for the shadow. */
export function tunnelDepth(m: THREE.Material): THREE.Material | null {
  const d = tunnelOf(m);
  if (!d) return null;
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  cut(depth, d, false);
  return depth;
}

function cut(m: THREE.Material, d: TunnelData, shade: boolean): void {
  const before = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey();
  const n = d.belts, f = (v: number): string => v.toFixed(4);
  const test = d.opts.openTop ? 'true' : d.opts.round
    // Straight sides, then half an ellipse as wide as the opening.
    ? 'up < sz.y - sz.x || length(vec2(near, up - (sz.y - sz.x))) < sz.x' : 'up < sz.y';
  const head = `
varying vec3 vPiece;
uniform vec4 uTunnel[${n * TUNNEL_POINTS}];
uniform vec2 uTunnelSize[${n}];
uniform vec3 uTunnelInside;
bool inTunnel() {
  for (int b = 0; b < ${n}; b++) {
    float near = 1e9, h = 0.0;
    for (int i = 1; i < ${TUNNEL_POINTS}; i++) {
      vec3 p = uTunnel[b * ${TUNNEL_POINTS} + i - 1].xyz, q = uTunnel[b * ${TUNNEL_POINTS} + i].xyz;
      vec2 e = q.xz - p.xz;
      float t = clamp(dot(vPiece.xz - p.xz, e) / dot(e, e), 0.0, 1.0);
      float l = distance(vPiece.xz, p.xz + e * t);
      if (l < near) { near = l; h = mix(p.y, q.y, t); }
    }
    vec2 sz = uTunnelSize[b];
    float up = vPiece.y - h;
    if (near < sz.x && up > -${f(d.opts.below)} && (${test})) return true;
  }
  return false;
}
`;
  m.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, d.uniforms);
    shader.vertexShader = `varying vec3 vPiece;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPiece = position;')}`;
    let s = head + shader.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (inTunnel()) discard;');
    if (shade) s = s.replace('#include <opaque_fragment>', 'if (!gl_FrontFacing) outgoingLight = uTunnelInside;\n#include <opaque_fragment>');
    shader.fragmentShader = s;
  };
  m.customProgramCacheKey = () => `${key}|tunnel${n}${d.opts.openTop}${d.opts.round}${d.opts.below}${shade}`;
}

// ── Textures ────────────────────────────────────────────────────────────────────────────────────

/** A texture painted on a canvas of w x h pixels. `repeat`: it repeats both ways. */
export function canvasTexture(w: number, h: number, paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, o: { repeat?: boolean; data?: boolean } = {}): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  if (!o.data) t.colorSpace = THREE.SRGBColorSpace;
  if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** A numeral 1-18 (6 and 9 underlined, as printed) on a clear square, for Control Modules. Tint it with the material's colour. */
export function numeralTexture(n: number, o: { font?: string; weight?: number; px?: number } = {}): THREE.CanvasTexture {
  const px = o.px ?? 128;
  return canvasTexture(px, px, (g, w) => {
    const text = String(n), bar = n === 6 || n === 9;
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${o.weight ?? 800} ${(text.length > 1 ? 0.6 : 0.74) * w}px ${o.font ?? '"Segoe UI", Roboto, Helvetica, Arial, sans-serif'}`;
    g.fillText(text, w / 2, w / 2 + (bar ? -0.05 : 0.02) * w);
    if (bar) g.fillRect(w * 0.33, w * 0.81, w * 0.34, w * 0.08);
  });
}

const numeralGeo = new Map<number, THREE.BufferGeometry>();
/** A ready numeral, `size` mm across, lying face up with its top at -z (tip it up with rotation.x = Math.PI / 2). */
export function numeral(n: number, size: number, color: THREE.ColorRepresentation = 0x111111, o: { font?: string; weight?: number; glow?: boolean } = {}): THREE.Mesh {
  let g = numeralGeo.get(size);
  if (!g) { g = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2); numeralGeo.set(size, g); }
  const map = numeralTexture(n, o);
  const m = o.glow
    ? new THREE.MeshBasicMaterial({ map, color, alphaTest: 0.45, polygonOffset: true, polygonOffsetFactor: -2, toneMapped: false })
    : new THREE.MeshStandardMaterial({ map, color, alphaTest: 0.45, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
  return new THREE.Mesh(g, m);
}
