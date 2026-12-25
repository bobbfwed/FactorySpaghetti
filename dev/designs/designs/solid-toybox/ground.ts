// Toy Box: the felt mat every piece lies on, the wooden dock plates at the connection points, the
// bare wooden track of inputs, outputs and ore exits, embroidery, and the toys left lying on blanks.

import * as THREE from 'three';
import { Builder, beltDistance, hexGround } from '../../lib/solid';
import { edgeFrame, edgeSymmetricNoise, portDistance, smoothstep } from '../../lib/noise';
import type { P2, PieceBelt, PieceInfo } from '../../lib/types';
import { C, M, TOP, ball, chevron, cone, drum, rbox, ribbon, ring, scaleUv, upright } from './kit';

const col = new THREE.Color(), col2 = new THREE.Color();

export interface Patch { readonly x: number; readonly z: number; readonly r: number; readonly color: string; readonly strength?: number; readonly rz?: number }

/** The felt: oat coloured, mottled, the same along every edge. `patches` are soft tints (appliqué), `hills` gentle bumps. */
export function felt(b: Builder, p: PieceInfo, seed: number, o: { patches?: readonly Patch[]; hills?: readonly { x: number; z: number; r: number; h: number }[]; belts?: readonly PieceBelt[]; step?: number } = {}): void {
  const n = edgeSymmetricNoise(p, { size: 15, seed, octaves: 3 });
  const base = new THREE.Color(C.felt), deep = new THREE.Color(C.feltDeep), side = new THREE.Color(C.feltSide);
  const hills = o.hills ?? [], belts = o.belts ?? [];
  const height = (x: number, z: number): number => {
    let y = TOP;
    for (const h of hills) { const d = Math.hypot(x - h.x, z - h.z) / h.r; if (d < 1) y += h.h * (1 - d * d) ** 2; }
    if (y > TOP && belts.length) y = TOP + (y - TOP) * smoothstep(6, 12, beltDistance(belts, x, z));
    return y;
  };
  b.add(M.felt, hexGround(p, {
    height, step: o.step ?? 4.2,
    color: (x, z, y, slope) => {
      if (slope > 0.99) return y < 1 ? col.copy(side).multiplyScalar(0.86) : side;
      col.copy(deep).lerp(base, 0.25 + n(x, z) * 0.95);
      const fade = smoothstep(2, 8, edgeFrame(p, x, z).d);
      for (const q of o.patches ?? []) {
        const d = Math.hypot(x - q.x, (z - q.z) * (q.r / (q.rz ?? q.r))), w = smoothstep(q.r + 2.5, q.r - 2.5, d) * fade * (q.strength ?? 0.5);
        if (w > 0) col.lerp(col2.set(q.color), w);
      }
      if (y > TOP + 0.05) col.lerp(col2.set('#efe6d2'), Math.min(0.5, (y - TOP) * 0.35));
      return col;
    },
  }));
}

/**
 * The socket at a connection point: a bracket of stitches open towards the edge and a wooden peg.
 * Belts, inputs, outputs and ore exits all end on one; two of them make a sewn square with two pegs
 * across a seam, and a belt laid there covers it.
 */
export function dock(b: Builder, q: { x: number; z: number; nx: number; nz: number }): void {
  const yaw = Math.atan2(q.nx, q.nz), tx = -q.nz, tz = q.nx;
  const at = (along: number, inwards: number): { x: number; z: number } => ({ x: q.x - q.nx * inwards + tx * along, z: q.z - q.nz * inwards + tz * along });
  for (const u of [-3.3, 0, 3.3]) b.add(M.paint, stitch(2.1), { ...at(u, 5.0), y: TOP - 0.06, yaw: yaw + Math.PI / 2 }, C.thread);
  for (const u of [-5.1, 5.1]) for (const d of [1.5, 4.0]) b.add(M.paint, stitch(1.7), { ...at(u, d), y: TOP - 0.06, yaw }, C.thread);
  b.add(M.wood, peg, { ...at(0, 1.75), y: TOP - 0.1 }, C.beech);
}
const peg = new THREE.CylinderGeometry(1.05, 1.2, 0.8, 7).translate(0, 0.4, 0);

export function docks(b: Builder, p: PieceInfo): void {
  for (const q of p.ports) if (q.role !== 'disabled') dock(b, q);
}

/** Bare wooden track on the ground along a line: bed, two rails, dark arrow heads pointing with the flow. */
export function track(b: Builder, pts: readonly P2[], o: { reverse?: boolean; every?: number; first?: number; last?: number } = {}): void {
  b.add(M.wood, scaleUv(ribbon(pts, 6.6, TOP - 0.05, 0.55), 1 / 20, 1 / 6.6), undefined, C.maple);
  for (const s of [-1, 1]) b.add(M.wood, scaleUv(ribbon(offset(pts, s * 3.75), 1.25, TOP - 0.05, 1.0), 1 / 20, 1 / 4), undefined, C.beech);
  // Arrow heads.
  const len: number[] = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z));
  const total = len[len.length - 1]!, every = o.every ?? 5.2;
  for (let s = o.first ?? 3.4; s <= total - (o.last ?? 2.5); s += every) {
    let i = 1;
    while (i < pts.length - 1 && len[i]! < s) i++;
    const a = pts[i - 1]!, c = pts[i]!, t = (s - len[i - 1]!) / (len[i]! - len[i - 1]! || 1), dx = c.x - a.x, dz = c.z - a.z;
    b.add(M.paint, chevron, { x: a.x + dx * t, y: TOP + 0.5, z: a.z + dz * t, yaw: Math.atan2(dx, dz) + (o.reverse ? Math.PI : 0), scale: 0.86 }, '#62574e');
  }
}

export function offset(pts: readonly P2[], d: number): P2[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)]!, c = pts[Math.min(pts.length - 1, i + 1)]!, l = Math.hypot(c.x - a.x, c.z - a.z) || 1;
    return { x: p.x - ((c.z - a.z) / l) * d, z: p.z + ((c.x - a.x) / l) * d };
  });
}

/** Embroidery: a dashed line of thread along points. */
export function stitches(b: Builder, pts: readonly P2[], o: { color?: string; ok?: (x: number, z: number) => boolean; dash?: number; gap?: number } = {}): void {
  const dash = o.dash ?? 1.9, gap = o.gap ?? 1.5, g = stitch(dash);
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, c = pts[i]!, l = Math.hypot(c.x - a.x, c.z - a.z), yaw = Math.atan2(c.x - a.x, c.z - a.z);
    let s = carry;
    for (; s < l; s += dash + gap) {
      const x = a.x + ((c.x - a.x) * s) / l, z = a.z + ((c.z - a.z) * s) / l;
      if (!o.ok || o.ok(x, z)) b.add(M.paint, g, { x, y: TOP - 0.06, z, yaw }, o.color ?? C.thread);
    }
    carry = s - l;
  }
}
const stitchGeo = new Map<number, THREE.BufferGeometry>();
function stitch(dash: number): THREE.BufferGeometry {
  let g = stitchGeo.get(dash);
  if (!g) stitchGeo.set(dash, g = new THREE.PlaneGeometry(0.62, dash).rotateX(-Math.PI / 2).translate(0, 0.2, 0));
  return g;
}
export const circle = (x: number, z: number, r: number, n = 48, rz = r): P2[] => Array.from({ length: n + 1 }, (_, i) => ({ x: x + Math.cos((i / n) * Math.PI * 2) * r, z: z + Math.sin((i / n) * Math.PI * 2) * rz }));

// ── Toys left on the mat ────────────────────────────────────────────────────────────────────────

const roof = upright([[-3.2, 0], [3.2, 0], [0, 3.6]], 6, 0.35);
const archBlock = ((): THREE.BufferGeometry => {
  const s = new THREE.Shape();
  s.moveTo(-4, 0); s.lineTo(-4, 4.6); s.lineTo(4, 4.6); s.lineTo(4, 0); s.lineTo(2.3, 0); s.absarc(0, 0, 2.3, 0, Math.PI, false); s.lineTo(-4, 0);
  return new THREE.ExtrudeGeometry(s, { depth: 3.4, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 1, curveSegments: 8 }).translate(0, 0, -1.95);
})();

type Toy = (b: Builder, x: number, z: number, r: () => number) => void;
const tree: Toy = (b, x, z, r) => {
  const round = r() < 0.45, c = [C.sage, '#c9cfae', C.mint][Math.floor(r() * 3)]!, s = 0.85 + r() * 0.35;
  b.add(M.wood, drum(0.75, 3.2, 0.2, 10), { x, y: TOP - 0.2, z }, C.walnut);
  if (round) b.add(M.paint, ball(3 * s, 12), { x, y: TOP + 2.4, z }, c); else b.add(M.paint, cone(3.1 * s, 7.4 * s, 12), { x, y: TOP + 2.2, z }, c);
};
const spare: Toy = (b, x, z, r) => {
  const pick = Math.floor(r() * 4), yaw = r() * 6.3, c = [C.blush, C.powder, C.butter, C.cream, C.lilac, C.mint][Math.floor(r() * 6)]!;
  if (pick === 0) b.add(M.paint, rbox(5, 5, 5, 0.7), { x, y: TOP - 0.2, z, yaw }, c);
  else if (pick === 1) b.add(M.wood, drum(2.5, 5.4, 0.5, 18), { x, y: TOP - 0.2, z }, C.beech);
  else if (pick === 2) b.add(M.paint, roof, { x, y: TOP - 0.2, z, yaw }, c);
  else b.add(M.wood, archBlock, { x, y: TOP - 0.2, z, yaw }, C.cherry);
};
const stacker: Toy = (b, x, z) => {
  b.add(M.wood, drum(3.9, 0.9, 0.3, 20), { x, y: TOP - 0.2, z }, C.beech).add(M.wood, drum(0.7, 9.6, 0.3, 10), { x, y: TOP, z }, C.maple);
  [[3.1, C.blush], [2.6, C.butter], [2.1, C.powder], [1.65, C.lilac]].forEach(([rr, c], i) => b.add(M.paint, ring(rr as number, 1.02, 14), { x, y: TOP + 0.7 + i * 1.9, z }, c as string));
  b.add(M.wood, ball(1.25, 10), { x, y: TOP + 8.4, z }, C.cherry);
};
const duck: Toy = (b, x, z, r) => {
  const yaw = r() * 6.3, dx = Math.sin(yaw), dz = Math.cos(yaw);
  b.add(M.paint, new THREE.SphereGeometry(2.6, 12, 8).scale(0.8, 0.62, 1.15), { x, y: TOP + 1.5, z, yaw }, C.butter);
  b.add(M.paint, ball(1.5, 10), { x: x + dx * 2, y: TOP + 2, z: z + dz * 2 }, C.butter);
  b.add(M.paint, cone(0.6, 1.5, 8), { x: x + dx * 3.3, y: TOP + 3.1, z: z + dz * 3.3, yaw, pitch: Math.PI / 2 }, C.cherry);
  for (const s of [-1, 1]) b.add(M.wood, drum(0.9, 0.7, 0.2, 10), { x: x + dz * 1.9 * s, y: TOP + 0.9, z: z - dx * 1.9 * s, yaw, roll: Math.PI / 2 }, C.walnut);
};
const button: Toy = (b, x, z, r) => {
  const c = [C.cherry, C.cream, C.rose, C.maple][Math.floor(r() * 4)]!;
  b.add(M.paint, drum(2.3, 0.75, 0.3, 12), { x, y: TOP - 0.1, z }, c);
  for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.add(M.paint, dot, { x: x + i * 0.62, y: TOP + 0.67, z: z + j * 0.62, scale: 0.34 }, C.walnut);
};
/** A flat round patch of felt, radius 1. */
const dot = new THREE.CircleGeometry(1, 9).rotateX(-Math.PI / 2);
const flower: Toy = (b, x, z, r) => {
  const c = [C.blush, C.butter, C.cream][Math.floor(r() * 3)]!;
  for (let i = 0; i < 5; i++) b.add(M.paint, dot, { x: x + Math.cos(i * 1.2566) * 1.35, y: TOP + 0.3, z: z + Math.sin(i * 1.2566) * 1.35, scale: 1.08 }, c);
  b.add(M.paint, dot, { x, y: TOP + 0.42, z, scale: 0.85 }, C.sun);
};

/** A blank: felt, twelve docks, and one of six little scenes kept clear of belts and docks. */
export function blank(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[]): THREE.Object3D {
  const b = new Builder(), seed = 100 + variant * 17;
  const free = (x: number, z: number, r: number): boolean => portDistance(p, x, z) > r + 6.5 && beltDistance(belts, x, z) > r + 6 && edgeFrame(p, x, z).d > r + 2;
  const at = (rmax: number): P2 => { const a = rng() * 6.283, r = Math.sqrt(rng()) * rmax; return { x: Math.cos(a) * r, z: Math.sin(a) * r }; };
  const place = (toy: Toy, q: P2, r: number): void => { const sub = rng(); if (free(q.x, q.z, r)) toy(b, q.x, q.z, (() => { let k = sub; return () => { k = (k * 9301 + 0.2371) % 1; return k; }; })()); };
  const patches: Patch[] = [], hills: { x: number; z: number; r: number; h: number }[] = [];
  const keep = (x: number, z: number): boolean => portDistance(p, x, z) > 5.5 && edgeFrame(p, x, z).d > 3;
  switch (variant % 6) {
    case 0: { // An embroidered path wandering across, and a button.
      const a = rng() * 6.283, w = 5 + rng() * 5;
      stitches(b, Array.from({ length: 40 }, (_, i) => { const t = (i / 39 - 0.5) * 52, s = Math.sin(i * 0.33 + a) * w; return { x: Math.cos(a) * t - Math.sin(a) * s, z: Math.sin(a) * t + Math.cos(a) * s }; }), { ok: keep });
      place(button, at(17), 2.4); place(flower, at(20), 2.5);
      break;
    }
    case 1: { // A little wood.
      patches.push({ x: 0, z: 0, r: 15, color: C.sage, strength: 0.42 });
      stitches(b, circle(0, 0, 17.5, 44), { ok: keep, color: C.threadDark });
      const c = at(4);
      for (let i = 0; i < 4; i++) { const a = i * 1.7 + rng() * 6.3, r = i === 0 ? 0 : 7 + rng() * 5; place(tree, { x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r }, 2.6); }
      break;
    }
    case 2: { // Blocks nobody tidied away.
      const c = at(8);
      for (let i = 0; i < 4; i++) { const a = i * 1.57 + rng() * 6.3, r = i === 0 ? 0 : 6.5 + rng() * 4; place(spare, { x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r }, 3.2); }
      place(button, at(22), 2.4);
      break;
    }
    case 3: { // A pond of pale felt with a duck.
      const c = at(7), rx = 12 + rng() * 3;
      patches.push({ x: c.x, z: c.z, r: rx, rz: rx * 0.72, color: '#c3d3da', strength: 0.75 });
      stitches(b, circle(c.x, c.z, rx + 1.6, 40, (rx + 1.6) * 0.72), { ok: keep });
      place(duck, { x: c.x + 1, z: c.z }, 3.4); place(flower, at(23), 2.5); place(flower, at(23), 2.5);
      break;
    }
    case 4: { // The ring stacker.
      patches.push({ x: 0, z: 0, r: 11, color: C.blush, strength: 0.3 });
      place(stacker, at(9), 4); place(spare, at(20), 3.2);
      stitches(b, circle(0, 0, 21, 52), { ok: keep, dash: 1.2, gap: 2.4 });
      break;
    }
    default: { // Felt hills, flowers and one tree.
      for (let i = 0; i < 2; i++) { const q = at(13); hills.push({ x: q.x, z: q.z, r: 11 + rng() * 4, h: 1.25 }); }
      for (let i = 0; i < 4; i++) place(flower, at(22), 2.5);
      place(tree, at(16), 2.6);
    }
  }
  felt(b, p, seed, { patches, hills, belts, step: hills.length ? 3.3 : 4.4 });
  docks(b, p);
  return b.build('blank');
}
