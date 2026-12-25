// Frost Moon: the materials (ice you can see through, clear glass, things that give light), the
// snow with light under it, and the fittings every piece shares.

import * as THREE from 'three';
import { beltCrossings, canvasTexture, hexGround, portalFrame, sweepBelt } from '../../lib/solid';
import { clamp, edgeFrame, edgeSymmetricNoise, makeRng, ridged, seamless, smoothstep } from '../../lib/noise';
import type { P2, PieceBelt, PieceInfo, Port, Stub } from '../../lib/types';
import { Atlas, Kit, TAU, lathe, pathBelt, pathBolt, pathMaterial, pathPlus, pathSquares } from '../_shared-D/kit';

export const TOP = 3;
export const BELT = { width: 7.2, height: 1.3 } as const;
/** Goods float this far above a ribbon's underside. */
export const FLOAT = 2.1;
export const SPEED = 12;

export const C = {
  snow: '#dfe4ec', snowShade: '#c6cedb', clear: '#a9b6ca', side: '#8196b4',
  navy: '#18213a', navyLight: '#2c3a5e', steel: '#8fa0b8', frost: '#f4f8fc', silver: '#d5dde8',
  light: '#e9fbff', dim: '#7f95ab', vein: '#b8f4ff', gold: '#ffd95a', goldDim: '#8d8660',
  ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218', bolt: '#f8dc3a', upgrade: '#3aa0e6',
} as const;

/** Frosted ice: light goes through it, softened; whatever glows inside or runs behind shows. */
export const ICE = new THREE.MeshPhysicalMaterial({
  color: '#a4cdf6', roughness: 0.1, metalness: 0, transmission: 1, thickness: 1.2, ior: 1.31, attenuationColor: '#6fa9ee', attenuationDistance: 14,
  emissive: '#5aa4ff', emissiveIntensity: 0.12,
  sheen: 1, sheenColor: '#eaf6ff', sheenRoughness: 0.4, iridescence: 0.45, iridescenceIOR: 1.25, envMapIntensity: 1.7, flatShading: true,
});
ICE.name = 'ice';
/** Clear glass: domes and cases. */
export const GLASS = new THREE.MeshPhysicalMaterial({ color: '#f1faff', roughness: 0.02, metalness: 0, transmission: 1, thickness: 0.5, ior: 1.18, envMapIntensity: 2.0, sheen: 0.6, sheenColor: '#ffffff', sheenRoughness: 0.3 });
GLASS.name = 'glass';
/** Everything solid that is not ice: coloured shape by shape. */
export const SOLID = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.1, flatShading: true });
SOLID.name = 'solid';
/** Everything that gives light. */
export const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
GLOW.name = 'glow';
/** Ice and glass throw no shadow: their light would be lost under them. */
export const noShadow = (g: THREE.Object3D): void => g.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m === ICE || m === GLASS || m === GLOW) o.userData['shadow'] = false; });

// ── Symbols: lit glyphs ─────────────────────────────────────────────────────────────────────────

type Ctx = CanvasRenderingContext2D;
function lit(g: Ctx, path: Path2D, fill: string, edge = '#eafff0', line = 0.09): void {
  g.lineJoin = 'round';
  g.strokeStyle = edge; g.lineWidth = line * 2; g.stroke(path);
  g.fillStyle = fill; g.fill(path);
}
const withPlus = (m: 'ore' | 'plate' | 'sphere') => (g: Ctx): void => {
  lit(g, pathMaterial(m, 1.75), C[m]);
  g.fillStyle = m === 'ore' ? '#12331a' : '#f2fff4'; g.fill(pathPlus(0.8, 0.2, 0, m === 'ore' ? 0.2 : 0));
};
const squares = (n: number) => (g: Ctx): void => {
  for (const q of pathSquares(n, 1.6)) lit(g, q, C.upgrade, '#e6f6ff', 0.06);
  const off = (1.6 * 0.13 * (n - 1)) / 2;
  g.fillStyle = '#f4fbff'; g.fill(pathPlus(0.74, 0.19, off, off));
};
export const SIGNS = new Atlas({
  ore: g => lit(g, pathMaterial('ore', 1.8), C.ore),
  plate: g => lit(g, pathMaterial('plate', 1.8), C.plate),
  sphere: g => lit(g, pathMaterial('sphere', 1.7), C.sphere),
  tesseract: g => lit(g, pathMaterial('tesseract', 1.9), C.tesseract, '#c9f7cf', 0.1),
  bolt: g => lit(g, pathBolt(1.8), C.bolt, '#fffbe0', 0.07),
  boltPlus: (g) => { lit(g, pathBolt(1.7, -0.25, 0), C.bolt, '#fffbe0', 0.07); g.fillStyle = '#fffbe0'; g.fill(pathPlus(0.62, 0.17, 0.55, -0.38)); },
  orePlus: withPlus('ore'), platePlus: withPlus('plate'), spherePlus: withPlus('sphere'),
  sq2: squares(2), sq3: squares(3), sq4: squares(4),
  chevron: (g) => { g.strokeStyle = '#dff6ff'; g.lineWidth = 0.26; g.lineJoin = 'miter'; g.beginPath(); g.moveTo(-0.4, -0.66); g.lineTo(0.32, 0); g.lineTo(-0.4, 0.66); g.stroke(); },
  ring: (g) => { g.strokeStyle = '#e4f8ff'; g.lineWidth = 0.16; g.beginPath(); g.arc(0, 0, 0.72, 0, TAU); g.stroke(); g.fillStyle = '#e4f8ff'; g.beginPath(); g.arc(0, 0, 0.2, 0, TAU); g.fill(); },
});
export const DECAL = new THREE.MeshBasicMaterial({ map: SIGNS.texture, alphaTest: 0.4, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
DECAL.name = 'signs';
export type Sign = Parameters<typeof SIGNS.quad>[0];

// ── The snow ────────────────────────────────────────────────────────────────────────────────────

const DETAIL = 56;
const detail = canvasTexture(512, 512, (g, w) => {
  const r = makeRng(12), px = w / DETAIL;
  g.fillStyle = '#f0f0f0'; g.fillRect(0, 0, w, w);
  for (let i = 0; i < 60; i++) { const x = r() * w, y = r() * w, s = (1.5 + r() * 4) * px; for (const dx of [-w, 0, w]) for (const dy of [-w, 0, w]) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(190,200,220,0.16)'; g.beginPath(); g.ellipse(x + dx, y + dy, s, s * 0.6, r() * 3, 0, TAU); g.fill(); } }
  // Hair cracks in the ice, glitter on the snow.
  g.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    let x = r() * w, y = r() * w, a = r() * TAU;
    g.strokeStyle = 'rgba(150,170,205,0.5)'; g.lineWidth = 0.14 * px;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5; k++) { a += (r() - 0.5) * 1.2; x += Math.cos(a) * 1.6 * px; y += Math.sin(a) * 1.6 * px; g.lineTo(x, y); }
    g.stroke();
  }
  for (let i = 0; i < 420; i++) { g.fillStyle = r() < 0.7 ? 'rgba(255,255,255,0.95)' : 'rgba(170,185,215,0.5)'; g.beginPath(); g.arc(r() * w, r() * w, (0.08 + r() * 0.13) * px, 0, TAU); g.fill(); }
}, { repeat: true });
detail.repeat.set(1 / DETAIL, 1 / DETAIL);
/** The ground: lit snow, plus its own light given vertex by vertex (the `glow` attribute). */
export const GROUND = new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 0.62, metalness: 0 });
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

export function scout(p: PieceInfo, belts: readonly PieceBelt[]): Scout & { readonly pts: number[][]; readonly joints: number[] } {
  const pts = belts.map((b) => { const l: number[] = []; for (let s = b.s0 + (b.prev.joins === 'none' ? 6 : 0); s <= b.s1 - (b.next.joins === 'none' ? 6 : 0); s += 1.1) { const f = b.at(s); l.push(f.x, f.z); } return l; }), flats: { x: number; z: number; r: number }[] = [];
  // Where a ribbon runs on into the next piece's ribbon: its light may cross the seam there.
  const joints: number[] = [];
  for (const b of belts) for (const [e, s] of [[b.prev, b.s0], [b.next, b.s1]] as const) if (e.joins === 'belt') { const f = b.at(s); joints.push(f.x, f.z); }
  const near = (x: number, z: number): number => { let d = 1e9; for (const l of pts) for (let i = 0; i < l.length; i += 2) { const dx = l[i]! - x, dz = l[i + 1]! - z, q = dx * dx + dz * dz; if (q < d) d = q; } return Math.sqrt(d); };
  return { near, flats, pts, joints, free: (x, z, margin = 6.5) => near(x, z) > margin && stubDistance(p, x, z) > margin && flats.every(f => Math.hypot(x - f.x, z - f.z) > f.r + margin - 4.5) };
}

/**
 * The snow of a piece. Under it lie veins of light that run on from piece to piece; every belt
 * throws its own colour on the snow beside it; `lights` add pools of light, `shade` the soft dark
 * a building stands in, `pit` an open pit.
 */
export function ground(root: THREE.Group, p: PieceInfo, belts: readonly PieceBelt[], sc: ReturnType<typeof scout>, seed: number, o: { lights?: readonly Light[]; shade?: readonly { x: number; z: number; r: number }[]; pit?: Pit; drift?: number } = {}): Land {
  const blot = edgeSymmetricNoise(p, { size: 30, seed, edgeSeed: 6001, octaves: 3, band: 9 });
  const drift = edgeSymmetricNoise(p, { size: 22, seed: seed + 3, edgeSeed: 6002, octaves: 2, band: 9 });
  const vein = seamless(p, ridged(46, seed + 9, 2), ridged(46, 6003, 2), 10);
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
    color: (x, z, _y, slope) => {
      if (slope === 1) return c.copy(side);
      const v = blot(x, z);
      c.copy(snow).lerp(shade, smoothstep(0.52, 0.4, v)).lerp(clear, smoothstep(0.6, 0.7, v) * 0.85);
      for (const s of o.shade ?? []) c.lerp(clear, 0.5 * smoothstep(s.r + 5, s.r - 2, Math.hypot(x - s.x, z - s.z)));
      if (pit) c.lerp(t.set('#8ea2bd'), inPit(x, z) * 0.6);
      return c;
    },
  });
  // The light of its own, vertex by vertex.
  const pos = g.getAttribute('position'), glow = new Float32Array(pos.count * 3), veinC = new THREE.Color(C.vein), beltC = belts.map(b => new THREE.Color(b.color));
  const lights = (o.lights ?? []).map(l => ({ ...l, c: new THREE.Color(l.color) }));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    if (pos.getY(i) < 0.01) continue; // the skirt's foot
    let r = 0, gg = 0, b = 0;
    const v = Math.pow(vein(x, z), 4) * 0.42;
    r += veinC.r * v; gg += veinC.g * v; b += veinC.b * v;
    // A ribbon's light stops short of the seam, except where the ribbon itself runs on across it.
    let cross = 0;
    for (let j = 0; j < sc.joints.length; j += 2) cross = Math.max(cross, smoothstep(9, 4, Math.hypot(sc.joints[j]! - x, sc.joints[j + 1]! - z)));
    const edgeD = edgeFrame(p, x, z).d, reach = Math.max(cross, smoothstep(0.3, 3.6, edgeD));
    sc.pts.forEach((l, k) => {
      let d = 1e9;
      for (let j = 0; j < l.length; j += 2) { const dx = l[j]! - x, dz = l[j + 1]! - z, q = dx * dx + dz * dz; if (q < d) d = q; }
      const f = 0.55 * reach * smoothstep(8.5, 2.5, Math.sqrt(d)), bc = beltC[k]!;
      r += bc.r * f; gg += bc.g * f; b += bc.b * f;
    });
    const edge = smoothstep(0.5, 6, edgeD);
    for (const l of lights) { const f = edge * l.power * smoothstep(l.r, l.r * 0.15, Math.hypot(x - l.x, z - l.z)); r += l.c.r * f; gg += l.c.g * f; b += l.c.b * f; }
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
/** A crystal with a thread of light in its heart (seen through the ice). */
export function spire(k: Kit, r: number, h: number, at: Parameters<Kit['add']>[2], core: string = C.light): void {
  k.add(ICE, shard(r, h), at);
  k.add(GLOW, shard(Math.max(0.22, r * 0.2), h * 0.78), at, core);
}
/** A regular polygon about the origin, a corner (or with `turn` 0.5 a side) towards +x. */
export const ngon = (r: number, n: number, turn = 0, cx = 0, cz = 0): P2[] => Array.from({ length: n }, (_, i) => ({ x: cx + Math.cos(((i + turn) / n) * TAU) * r, z: cz + Math.sin(((i + turn) / n) * TAU) * r }));

// ── Belts' places ───────────────────────────────────────────────────────────────────────────────

/** Where a ribbon may begin: a stud of dark glass in the snow with a ring of light in it. */
export function stud(k: Kit, port: Port): void {
  const x = port.hole.x + port.nx * 1.2, z = port.hole.z + port.nz * 1.2, yaw = Math.atan2(port.nx, port.nz);
  k.add(SOLID, new THREE.CylinderGeometry(2.3, 2.7, 0.5, 6).translate(0, 0.25, 0), { x, y: TOP - 0.1, z, yaw }, '#53688a');
  k.add(DECAL, SIGNS.quad('ring', 4.0), { x, y: TOP + 0.46, z, yaw });
}

const HW = 3.3;
/** An input or output: a channel of dark glass let into the snow, lit along its edges, arrows of light in it. */
export function channel(k: Kit, stub: Stub, o: { into?: number } = {}): void {
  const out = 2.17, a = { x: stub.start.x - stub.dir.x * out, z: stub.start.z - stub.dir.z * out }, l = stub.length + out + (o.into ?? 0);
  const b = pathBelt([a, { x: a.x + stub.dir.x * l, z: a.z + stub.dir.z * l }], TOP);
  k.add(SOLID, sweepBelt(b, [[-HW - 0.5, -0.2], [-HW - 0.5, 0.5], [HW + 0.5, 0.5], [HW + 0.5, -0.2]], { step: l, caps: true }), undefined, C.navy);
  for (const s of [-1, 1]) k.add(GLOW, sweepBelt(b, [[s * HW - 0.28, 0.4], [s * HW - 0.28, 0.72], [s * HW + 0.28, 0.72], [s * HW + 0.28, 0.4]], { step: l, caps: true }), undefined, C.light);
  const yaw = Math.atan2(-stub.dir.z, stub.dir.x) + (stub.kind === 'input' ? 0 : Math.PI);
  for (const s of [l - 3.4 - (o.into ?? 0), l - 7.4 - (o.into ?? 0)]) k.add(DECAL, SIGNS.quad('chevron', 5.2), { x: a.x + stub.dir.x * s, y: TOP + 0.56, z: a.z + stub.dir.z * s, yaw });
}

/** A lit sign: a tile of dark glass with the symbol shining in it. */
export function sign(k: Kit, what: Sign, x: number, y: number, z: number, size: number, yaw = 0): void {
  const s = size * 1.18;
  k.add(SOLID, new THREE.CylinderGeometry(s * 0.62, s * 0.66, 0.5, 8).translate(0, 0.25, 0), { x, y: y - 0.05, z, yaw: yaw + Math.PI / 8 }, C.navy);
  k.add(DECAL, SIGNS.quad(what, size), { x, y: y + 0.5, z, yaw });
}

/** A frame of light round every place a belt goes into a building or comes out of it. */
export function portals(k: Kit, belts: readonly PieceBelt[], footprint: readonly P2[], color: string = C.light): void {
  for (const b of belts) for (const c of beltCrossings(footprint, b)) k.add(GLOW, portalFrame(c, { width: BELT.width + 1.4, height: 4.4, bar: 0.55, depth: 1.0, round: true, foot: 0.4, wall: footprint }), undefined, color);
}

/** A socket for a Control Module: a collar of dark glass, a ring of light once a crystal stands in it. */
export function socket(k: Kit, x: number, y: number, z: number, taken: boolean, scale = 1): void {
  k.add(SOLID, new THREE.CylinderGeometry(4.5 * scale, 4.9 * scale, 1.1, 6).translate(0, 0.55, 0), { x, y: y - 0.7, z }, '#3d4d73');
  k.add(SOLID, new THREE.CylinderGeometry(3.3 * scale, 3.3 * scale, 0.2, 6).translate(0, 0.1, 0), { x, y: y + 0.36, z }, taken ? C.navyLight : '#1c2743');
  k.add(GLOW, new THREE.RingGeometry(3.45 * scale, 4.1 * scale, 6).rotateX(-Math.PI / 2), { x, y: y + 0.47, z, yaw: Math.PI / 6 }, taken ? '#ffffff' : '#b9d6ee');
}

export { smoothstep };
