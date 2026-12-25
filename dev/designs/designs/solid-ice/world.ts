// Frost Moon: the materials (faceted ice with a light of its own, clear glass, things that give
// light), the night snow with light under it, and the fittings every piece shares.

import * as THREE from 'three';
import { beltCrossings, canvasTexture, hexGround, portalFrame, sweepBelt, tunnelMaterial } from '../../lib/solid';
import { clamp, edgeFrame, edgeSymmetricNoise, makeRng, smoothstep } from '../../lib/noise';
import type { P2, PieceBelt, PieceInfo, Port, Stub } from '../../lib/types';
import { Atlas, Kit, TAU, lathe, pathBelt, pathBolt, pathMaterial, pathPlus, pathSquares, type At } from '../_shared-D/kit';

export const TOP = 3;
export const BELT = { width: 7.2, height: 1.3 } as const;
/** Goods float this far above a ribbon's underside. */
export const FLOAT = 2.1;
export const SPEED = 12;

export const C = {
  snow: '#7b83a1', snowShade: '#5c6088', clear: '#414d74', side: '#333d62',
  navy: '#18213a', navyLight: '#2c3a5e', deep: '#16203f', steel: '#8fa0b8', frost: '#f1f6fc', silver: '#d5dde8', plaque: '#c6d4ec',
  light: '#e9fbff', dim: '#7f95ab', vein: '#b8f4ff', gold: '#ffd95a', goldDim: '#8d8660',
  iceBase: '#3a56a4', iceTop: '#9dc0f1', iceBaseLit: '#4a6fc2', iceTopLit: '#c4e2ff', cap: '#e2eaf7',
  oreBase: '#2f8a4d', oreTop: '#a9ef9b',
  ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218', bolt: '#f8dc3a', upgrade: '#3aa0e6',
} as const;

/** Give a standard material a light of its own, in the colour each corner is painted. */
function ownLight<T extends THREE.Material>(m: T, amount: number): T {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * ${amount.toFixed(3)};`);
  };
  m.customProgramCacheKey = () => `${key}|own${amount}`;
  return m;
}
const frost = (): THREE.MeshPhysicalMaterial => new THREE.MeshPhysicalMaterial({
  vertexColors: true, flatShading: true, roughness: 0.2, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.07,
  sheen: 1, sheenColor: '#cfe4ff', sheenRoughness: 0.35, iridescence: 0.3, iridescenceIOR: 1.3, envMapIntensity: 1.2,
});
/** Ice: solid, faceted, painted corner by corner (see iced), glowing a little from within. */
export const FROST = ownLight(frost(), 0.2);
FROST.name = 'ice';
/** Ice that belts are bored through: the bore's walls are lit. */
export const BORE = { width: BELT.width + 2.4, height: 8.2 } as const;
export function bored(belts: readonly PieceBelt[]): { ice: THREE.Material; glow: THREE.Material } {
  const ice = ownLight(tunnelMaterial(frost(), belts, { ...BORE, round: true, inside: '#a4d4ff' }), 0.2);
  ice.name = 'ice';
  const glow = tunnelMaterial(GLOW, belts, { ...BORE, round: true, inside: '#e6f6ff' });
  return { ice, glow };
}
/** Clear glass: domes, cases, the tubes round belts inside buildings. */
export const GLASS = new THREE.MeshPhysicalMaterial({ color: '#f4faff', roughness: 0.03, metalness: 0, transmission: 1, thickness: 0.4, ior: 1.12, envMapIntensity: 1.1, sheen: 0.35, sheenColor: '#dff0ff', sheenRoughness: 0.3 });
GLASS.name = 'glass';
/** Everything solid that is not ice: coloured shape by shape. */
export const SOLID = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1, flatShading: true });
SOLID.name = 'solid';
/** Everything that gives light. */
export const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
GLOW.name = 'glow';
/** Glass and light throw no shadow. */
export const noShadow = (g: THREE.Object3D): void => g.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m && (m.name === 'glass' || m.name === 'glow' || m.name === 'signs')) o.userData['shadow'] = false; });

const hash = (a: number, b: number, c: number, seed: number): number => {
  let h = Math.imul(Math.round(a * 31), 374761393) ^ Math.imul(Math.round(b * 31), 668265263) ^ Math.imul(Math.round(c * 31), 2147483647) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export interface IceOptions { y0?: number; y1?: number; lit?: boolean; cap?: boolean; seed?: number; base?: string; top?: string }
/**
 * Paint a shape as ice: deep blue at its foot, pale towards its top, every facet a little lighter
 * or darker than its neighbours, snow lying on whatever faces up. For FROST.
 */
export function iced(g0: THREE.BufferGeometry, o: IceOptions = {}): THREE.BufferGeometry {
  const g = g0.index ? g0.toNonIndexed() : g0, p = g.getAttribute('position'), a = new Float32Array(p.count * 3);
  g.computeBoundingBox();
  const y0 = o.y0 ?? g.boundingBox!.min.y, y1 = o.y1 ?? g.boundingBox!.max.y, seed = o.seed ?? 1;
  const base = new THREE.Color(o.base ?? (o.lit ? C.iceBaseLit : C.iceBase)), top = new THREE.Color(o.top ?? (o.lit ? C.iceTopLit : C.iceTop)), cap = new THREE.Color(C.cap), c = new THREE.Color();
  const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1); D.fromBufferAttribute(p, i + 2);
    n.copy(B).sub(A).cross(D.clone().sub(A)).normalize();
    const cy = (A.y + B.y + D.y) / 3;
    if (o.cap !== false && n.y > 0.8) c.copy(cap).multiplyScalar(0.88 + 0.12 * hash(n.x, cy, n.z, seed));
    else c.copy(base).lerp(top, smoothstep(y0, y1, cy)).multiplyScalar(0.8 + 0.4 * hash(n.x, n.y, n.z, seed));
    for (let j = 0; j < 3; j++) a.set([c.r, c.g, c.b], (i + j) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// ── Symbols: lit glyphs ─────────────────────────────────────────────────────────────────────────

type Ctx = CanvasRenderingContext2D;
const INKY = '#14203c';
function lit(g: Ctx, path: Path2D, fill: string, line = 0.075): void {
  g.lineJoin = 'round';
  g.strokeStyle = INKY; g.lineWidth = line * 2; g.stroke(path);
  g.fillStyle = fill; g.fill(path);
}
const withPlus = (m: 'ore' | 'plate' | 'sphere') => (g: Ctx): void => {
  lit(g, pathMaterial(m, 1.75), C[m]);
  g.fillStyle = m === 'ore' ? INKY : '#f2fff4'; g.fill(pathPlus(0.8, 0.2, 0, m === 'ore' ? 0.2 : 0));
};
const squares = (n: number) => (g: Ctx): void => {
  for (const q of pathSquares(n, 1.6)) lit(g, q, C.upgrade, 0.06);
  const off = (1.6 * 0.13 * (n - 1)) / 2;
  g.fillStyle = '#f4fbff'; g.fill(pathPlus(0.74, 0.19, off, off));
};
export const SIGNS = new Atlas({
  ore: g => lit(g, pathMaterial('ore', 1.8), C.ore),
  plate: g => lit(g, pathMaterial('plate', 1.8), C.plate),
  sphere: g => lit(g, pathMaterial('sphere', 1.7), C.sphere),
  tesseract: g => lit(g, pathMaterial('tesseract', 1.9), C.tesseract),
  bolt: g => lit(g, pathBolt(1.8), C.bolt, 0.07),
  boltPlus: (g) => { lit(g, pathBolt(1.7, -0.25, 0), C.bolt, 0.07); g.fillStyle = INKY; g.fill(pathPlus(0.62, 0.17, 0.55, -0.38)); },
  orePlus: withPlus('ore'), platePlus: withPlus('plate'), spherePlus: withPlus('sphere'),
  sq2: squares(2), sq3: squares(3), sq4: squares(4),
  chevron: (g) => { g.strokeStyle = '#dff6ff'; g.lineWidth = 0.26; g.lineJoin = 'miter'; g.beginPath(); g.moveTo(-0.4, -0.66); g.lineTo(0.32, 0); g.lineTo(-0.4, 0.66); g.stroke(); },
  chevronGreen: (g) => { g.strokeStyle = '#8fd49b'; g.lineWidth = 0.24; g.lineJoin = 'miter'; g.beginPath(); g.moveTo(-0.4, -0.66); g.lineTo(0.32, 0); g.lineTo(-0.4, 0.66); g.stroke(); },
  ring: (g) => { g.strokeStyle = '#e4f8ff'; g.lineWidth = 0.16; g.beginPath(); g.arc(0, 0, 0.72, 0, TAU); g.stroke(); g.fillStyle = '#e4f8ff'; g.beginPath(); g.arc(0, 0, 0.2, 0, TAU); g.fill(); },
});
export const DECAL = new THREE.MeshBasicMaterial({ map: SIGNS.texture, alphaTest: 0.4, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
DECAL.name = 'signs';
export type Sign = Parameters<typeof SIGNS.quad>[0];

// ── The snow ────────────────────────────────────────────────────────────────────────────────────

const DETAIL = 56;
const detail = canvasTexture(512, 512, (g, w) => {
  const r = makeRng(12), px = w / DETAIL;
  g.fillStyle = '#e6e6e6'; g.fillRect(0, 0, w, w);
  for (let i = 0; i < 60; i++) { const x = r() * w, y = r() * w, s = (1.5 + r() * 4) * px; for (const dx of [-w, 0, w]) for (const dy of [-w, 0, w]) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.4)' : 'rgba(120,130,170,0.22)'; g.beginPath(); g.ellipse(x + dx, y + dy, s, s * 0.6, r() * 3, 0, TAU); g.fill(); } }
  // Hair cracks in the ice, glitter on the snow.
  g.lineCap = 'round';
  for (let i = 0; i < 30; i++) {
    let x = r() * w, y = r() * w, a = r() * TAU;
    g.strokeStyle = 'rgba(70,84,130,0.55)'; g.lineWidth = 0.14 * px;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5; k++) { a += (r() - 0.5) * 1.2; x += Math.cos(a) * 1.6 * px; y += Math.sin(a) * 1.6 * px; g.lineTo(x, y); }
    g.stroke();
  }
  for (let i = 0; i < 520; i++) { g.fillStyle = r() < 0.75 ? 'rgba(255,255,255,0.95)' : 'rgba(110,125,170,0.5)'; g.beginPath(); g.arc(r() * w, r() * w, (0.07 + r() * 0.12) * px, 0, TAU); g.fill(); }
}, { repeat: true });
detail.repeat.set(1 / DETAIL, 1 / DETAIL);
/** The ground: night snow, plus its own light given vertex by vertex (the `glow` attribute). */
export const GROUND = new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 0.55, metalness: 0 });
GROUND.name = 'ground';
GROUND.onBeforeCompile = (shader) => {
  shader.vertexShader = `attribute vec3 glow;\nvarying vec3 vGlow;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;')}`;
  shader.fragmentShader = `varying vec3 vGlow;\n${shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow;')}`;
};
GROUND.customProgramCacheKey = () => 'frost-ground';

/** Distance to the nearest input or output channel. */
export function stubDistance(p: PieceInfo, x: number, z: number): number {
  let d = Infinity;
  for (const s of p.stubs) {
    const ax = s.start.x - s.dir.x * 2.2, az = s.start.z - s.dir.z * 2.2, l = s.length + 2.2;
    const t = clamp(((x - ax) * s.dir.x + (z - az) * s.dir.z) / l, 0, 1) * l;
    d = Math.min(d, Math.hypot(x - ax - s.dir.x * t, z - az - s.dir.z * t));
  }
  return d;
}

export interface Light { x: number; z: number; r: number; color: string; power: number }
export interface Pit { x: number; z: number; r: number; depth: number; steps: number }
export interface Scout { near(x: number, z: number): number; free(x: number, z: number, margin?: number): boolean; readonly flats: { x: number; z: number; r: number }[] }
export interface Land extends Scout { height(x: number, z: number): number }
export type Scouted = Scout & { readonly pts: number[][] };

export function scout(p: PieceInfo, belts: readonly PieceBelt[]): Scouted {
  const flats: { x: number; z: number; r: number }[] = [];
  // A ribbon's light on the snow: none near an end that no other ribbon carries on from, so it never stops dead at a seam.
  const pts = belts.map((b) => { const l: number[] = []; for (let s = b.s0 + (b.prev.joins === 'belt' ? 0 : 7); s <= b.s1 - (b.next.joins === 'belt' ? 0 : 7); s += 1.1) { const f = b.at(s); l.push(f.x, f.z); } return l; });
  const all: number[] = [];
  for (const b of belts) for (let s = b.s0; s <= b.s1; s += 1.1) { const f = b.at(s); all.push(f.x, f.z); }
  const near = (x: number, z: number): number => { let d = 1e9; for (let i = 0; i < all.length; i += 2) { const dx = all[i]! - x, dz = all[i + 1]! - z, q = dx * dx + dz * dz; if (q < d) d = q; } return Math.sqrt(d); };
  return { near, flats, pts, free: (x, z, margin = 6.5) => near(x, z) > margin && stubDistance(p, x, z) > margin && flats.every(f => Math.hypot(x - f.x, z - f.z) > f.r + margin - 4.5) };
}

/**
 * The snow of a piece, at night, kept calm so that belts and buildings stand out. Every belt
 * throws its own colour on the snow close beside it; `lights` add pools of light, `dark`
 * patches of clear dark ice, `pit` an open pit.
 */
export function ground(root: THREE.Group, p: PieceInfo, belts: readonly PieceBelt[], sc: Scouted, seed: number, o: { lights?: readonly Light[]; dark?: readonly { x: number; z: number; r: number }[]; pit?: Pit; drift?: number; pitColor?: string } = {}): Land {
  const blot = edgeSymmetricNoise(p, { size: 30, seed, edgeSeed: 6001, octaves: 3, band: 9 });
  const drift = edgeSymmetricNoise(p, { size: 22, seed: seed + 3, edgeSeed: 6002, octaves: 2, band: 9 });
  const way = (x: number, z: number): number => {
    let w = smoothstep(4.4, 8.5, Math.min(sc.near(x, z), stubDistance(p, x, z)));
    for (const f of sc.flats) w = Math.min(w, smoothstep(f.r, f.r + 3, Math.hypot(x - f.x, z - f.z)));
    return w;
  };
  const pit = o.pit;
  const inPit = (x: number, z: number): number => { if (!pit) return 0; const d = Math.hypot(x - pit.x, z - pit.z) / pit.r; return d >= 1 ? 0 : Math.min(1, Math.floor((1 - d) * pit.steps + 0.35) / (pit.steps - 1)); };
  const height = (x: number, z: number): number => TOP + (drift(x, z) - 0.5) * (o.drift ?? 1.3) * way(x, z) - (pit ? pit.depth * inPit(x, z) : 0);
  const c = new THREE.Color(), snow = new THREE.Color(C.snow), shade = new THREE.Color(C.snowShade), clear = new THREE.Color(C.clear), side = new THREE.Color(C.side), t = new THREE.Color();
  const g = hexGround(p, {
    height, step: 2.5, band: 5,
    color: (x, z, y) => {
      // Only the foot of the piece's side is dark: its top is the snow's colour, so no line shows between two pieces.
      if (y < 0.01) return c.copy(side);
      const v = blot(x, z);
      c.copy(snow).lerp(shade, smoothstep(0.52, 0.4, v) * 0.7).lerp(clear, smoothstep(0.62, 0.72, v) * 0.5);
      for (const s of o.dark ?? []) c.lerp(clear, 0.9 * smoothstep(s.r + 1.5, s.r - 1.5, Math.hypot(x - s.x, z - s.z)));
      if (pit) c.lerp(t.set(o.pitColor ?? '#243a4e'), Math.min(1, inPit(x, z) * 1.6) * 0.85);
      return c;
    },
  });
  // The light of its own, vertex by vertex.
  const pos = g.getAttribute('position'), glow = new Float32Array(pos.count * 3), beltC = belts.map(b => new THREE.Color(b.color));
  const lights = (o.lights ?? []).map(l => ({ ...l, c: new THREE.Color(l.color) }));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    if (pos.getY(i) < 0.01) continue; // the skirt's foot
    let r = 0, gg = 0, b = 0;
    const edgeD = edgeFrame(p, x, z).d;
    sc.pts.forEach((l, k) => {
      let d = 1e9;
      for (let j = 0; j < l.length; j += 2) { const dx = l[j]! - x, dz = l[j + 1]! - z, q = dx * dx + dz * dz; if (q < d) d = q; }
      const f = 0.6 * smoothstep(7.2, 2.6, Math.sqrt(d)), bc = beltC[k]!;
      r += bc.r * f; gg += bc.g * f; b += bc.b * f;
    });
    if (lights.length) {
      // Pools of light die away before the edge: the next piece knows nothing of them.
      const edge = smoothstep(1, 7, edgeD);
      for (const l of lights) { const f = edge * l.power * smoothstep(l.r, l.r * 0.15, Math.hypot(x - l.x, z - l.z)); r += l.c.r * f; gg += l.c.g * f; b += l.c.b * f; }
    }
    glow[i * 3] = r; glow[i * 3 + 1] = gg; glow[i * 3 + 2] = b;
  }
  g.setAttribute('glow', new THREE.BufferAttribute(glow, 3));
  const mesh = new THREE.Mesh(g, GROUND);
  mesh.name = 'ground';
  root.add(mesh);
  return { ...sc, height };
}
/** Inside one hexagon about (cx, 0), `margin` mm from its edge. */
export const inHex = (q: P2, margin = 0, cx = 0): boolean => { const x = Math.abs(q.x - cx), z = Math.abs(q.z); return x < 34.42 - margin && x * 0.5 + z * 0.8660254 < 34.42 - margin; };

// ── Shapes of ice ───────────────────────────────────────────────────────────────────────────────

/** A crystal: six sides, a point, standing on y = 0. */
export const shard = (r: number, h: number, sides = 6): THREE.BufferGeometry => lathe([[r * 0.82, 0], [r, h * 0.22], [r * 0.78, h * 0.7], [0.001, h]], sides);
/** A crystal of ice: dark at its foot, bright at its tip. */
export function spire(k: Kit, r: number, h: number, at: At | undefined, o: IceOptions & { material?: THREE.Material } = {}): void {
  k.add(o.material ?? FROST, iced(shard(r, h), { cap: false, top: o.lit ? '#e8f6ff' : '#b9d6f7', seed: Math.round(r * 37 + h * 11), ...o }), at);
}
/** A regular polygon about the origin, a corner (or with `turn` 0.5 a side) towards +x. */
export const ngon = (r: number, n: number, turn = 0, cx = 0, cz = 0): P2[] => Array.from({ length: n }, (_, i) => ({ x: cx + Math.cos(((i + turn) / n) * TAU) * r, z: cz + Math.sin(((i + turn) / n) * TAU) * r }));

// ── Belts' places ───────────────────────────────────────────────────────────────────────────────

/** Where a ribbon may begin: a stud of dark glass in the snow with a ring of light in it. */
export function stud(k: Kit, port: Port): void {
  const x = port.hole.x + port.nx * 1.2, z = port.hole.z + port.nz * 1.2, yaw = Math.atan2(port.nx, port.nz);
  k.add(SOLID, new THREE.CylinderGeometry(2.3, 2.7, 0.5, 6).translate(0, 0.25, 0), { x, y: TOP - 0.1, z, yaw }, '#2a3558');
  k.add(DECAL, SIGNS.quad('ring', 4.0), { x, y: TOP + 0.46, z, yaw });
}

const HW = 3.3;
/**
 * A trench cut in the ice along a path: a floor of dark clear ice between two banks of frost, the
 * banks' inner walls lit. For inputs, outputs and the mines' tracks.
 */
export function trench(k: Kit, b: PieceBelt, o: { step?: number; wall?: string; lit?: boolean } = {}): void {
  const w = { step: o.step ?? b.length, caps: true };
  k.add(SOLID, sweepBelt(b, [[-HW, 0.06], [HW, 0.06]], { step: w.step, closed: false }), undefined, '#1c2850');
  for (const s of [-1, 1]) {
    const bank: [number, number][] = s < 0 ? [[-HW - 2.1, -0.1], [-HW - 1.3, 0.95], [-HW - 0.2, 0.95], [-HW, -0.1]] : [[HW, -0.1], [HW + 0.2, 0.95], [HW + 1.3, 0.95], [HW + 2.1, -0.1]];
    k.add(FROST, iced(sweepBelt(b, bank, w), { y0: TOP - 1.2, y1: TOP + 2.4, seed: 3, cap: false }));
    k.add(GLOW, sweepBelt(b, s < 0 ? [[-HW - 0.16, 0.86], [-HW + 0.02, 0.12]] : [[HW - 0.02, 0.12], [HW + 0.16, 0.86]], { step: w.step, closed: false }), undefined, o.wall ?? '#8fc0f0');
  }
}
/** An input or output: a trench from the tile's edge to the building, arrows of light on its floor. */
export function channel(k: Kit, stub: Stub, o: { into?: number } = {}): void {
  const out = 2.17, a = { x: stub.start.x - stub.dir.x * out, z: stub.start.z - stub.dir.z * out }, l = stub.length + out + (o.into ?? 0);
  trench(k, pathBelt([a, { x: a.x + stub.dir.x * l, z: a.z + stub.dir.z * l }], TOP));
  const yaw = Math.atan2(-stub.dir.z, stub.dir.x) + (stub.kind === 'input' ? 0 : Math.PI);
  for (const s of [l - 3.4 - (o.into ?? 0), l - 7.4 - (o.into ?? 0)]) k.add(DECAL, SIGNS.quad('chevron', 5.2), { x: a.x + stub.dir.x * s, y: TOP + 0.12, z: a.z + stub.dir.z * s, yaw });
}

/** A sign: a tablet of frosted ice lying in the snow, the symbol let into it in light. */
export function sign(k: Kit, what: Sign, x: number, y: number, z: number, size: number, yaw = 0): void {
  const r = size * 0.74, turn = ((x * 7 + z * 13) % 10) / 40;
  k.add(FROST, iced(new THREE.CylinderGeometry(r * 0.9, r, 0.9, 6).translate(0, 0.45, 0), { cap: false, base: '#7f9bd0', top: '#b9cdee', seed: Math.round(x + z) }), { x, y: y - 0.1, z, yaw: yaw + turn });
  k.add(SOLID, new THREE.CylinderGeometry(r * 0.82, r * 0.82, 0.1, 6).translate(0, 0.05, 0), { x, y: y + 0.78, z, yaw: yaw + turn }, C.plaque);
  k.add(DECAL, SIGNS.quad(what, size * 0.98), { x, y: y + 0.9, z, yaw });
}

/** A frame of light round every place a belt goes into a building or comes out of it. */
export function portals(k: Kit, belts: readonly PieceBelt[], footprint: readonly P2[], color: string = C.light): void {
  for (const b of belts) for (const c of beltCrossings(footprint, b)) k.add(GLOW, portalFrame(c, { width: BORE.width, height: BORE.height - BORE.width / 2 + 0.2, bar: 0.5, depth: 0.9, round: true, foot: 0.4, wall: footprint }), undefined, color);
}
/** A tube of clear glass round every belt on its way through a building, a line of light along each side of it. */
export function tubes(k: Kit, belts: readonly PieceBelt[], footprint: readonly P2[]): void {
  const arch: [number, number][] = Array.from({ length: 9 }, (_, i): [number, number] => { const a = Math.PI - (i / 8) * Math.PI; return [Math.cos(a) * 4.3, 0.1 + Math.sin(a) * 4.9]; });
  for (const b of belts) {
    const cs = beltCrossings(footprint, b).sort((x, y) => x.s - y.s);
    for (let i = 0; i + 1 < cs.length; i += 2) {
      const s0 = Math.max(b.s0, cs[i]!.s - 1.6), s1 = Math.min(b.s1, cs[i + 1]!.s + 1.6);
      k.add(GLASS, sweepBelt(b, arch, { s0, s1, step: 2.2, closed: false }));
      for (const s of [-1, 1]) k.add(GLOW, sweepBelt(b, [[s * 4.3 - 0.16, 0.05], [s * 4.3 - 0.16, 0.4], [s * 4.3 + 0.16, 0.4], [s * 4.3 + 0.16, 0.05]], { s0, s1, step: 2.2 }), undefined, '#d8f1ff');
    }
  }
}
/** On a flat roof: a line of light in each belt's own colour, over where it runs through the building. */
export function roofLines(k: Kit, belts: readonly PieceBelt[], footprint: readonly P2[], y: number, glow: THREE.Material = GLOW): void {
  for (const b of belts) {
    const cs = beltCrossings(footprint, b).sort((x, z) => x.s - z.s);
    for (let i = 0; i + 1 < cs.length; i += 2) {
      const a = cs[i]!.s + 1.2, e = cs[i + 1]!.s - 1.2, pos: number[] = [];
      let prev: [number, number, number][] | null = null;
      for (let s = a; s <= e + 1e-6; s += Math.max(0.5, (e - a) / Math.ceil((e - a) / 2))) {
        const f = b.at(s), yy = y, cur: [number, number, number][] = [[f.x + f.tz * 0.9, yy, f.z - f.tx * 0.9], [f.x - f.tz * 0.9, yy, f.z + f.tx * 0.9]];
        if (prev) pos.push(...prev[0]!, ...prev[1]!, ...cur[1]!, ...prev[0]!, ...cur[1]!, ...cur[0]!);
        prev = cur;
      }
      if (pos.length === 0) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      k.add(glow, g, undefined, b.color);
    }
  }
}

/** A socket for a Control Module: a collar of dark glass, a ring of light, brighter once a crystal stands in it. */
export function socket(k: Kit, x: number, y: number, z: number, taken: boolean, scale = 1): void {
  k.add(SOLID, new THREE.CylinderGeometry(4.5 * scale, 4.9 * scale, 1.1, 6).translate(0, 0.55, 0), { x, y: y - 0.7, z }, '#33426b');
  k.add(SOLID, new THREE.CylinderGeometry(3.3 * scale, 3.3 * scale, 0.2, 6).translate(0, 0.1, 0), { x, y: y + 0.36, z }, taken ? C.navyLight : '#141d38');
  k.add(GLOW, new THREE.RingGeometry(3.45 * scale, 4.1 * scale, 6).rotateX(-Math.PI / 2), { x, y: y + 0.47, z, yaw: Math.PI / 6 }, taken ? '#ffffff' : '#a9cbe8');
}

export { smoothstep };
