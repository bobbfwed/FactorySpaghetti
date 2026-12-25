// One-Eyed Tom's Landing: the colours, the toon materials and the things every piece is made of
// (ground with craters, plank chutes, docks for belts, ragged holes, hatches, smoke).

import * as THREE from 'three';
import { beltCrossings, canvasTexture, hexGround, sweepBelt, tunnelMaterial, type Crossing } from '../../lib/solid';
import { clamp, edgeSymmetricNoise, lerp, makeRng, smoothstep } from '../../lib/noise';
import type { P2, PieceBelt, PieceInfo, Port, Stub } from '../../lib/types';
import { Atlas, Kit, TAU, bar, box, cyl, disc, pathBelt, pathBolt, pathMaterial, pathPlus, pathSquares, stroke, wobble } from '../_shared-D/kit';

export const TOP = 3;
export const BELT = { width: 8.6, height: 2 } as const;
/** Height of the cloth the material rides on, above a belt's underside. */
export const CLOTH = 1.7;
export const SPEED = 11;

export const C = {
  ink: '#2b2233',
  sand: '#dccfb9', sandDark: '#c8b8a2', lilac: '#bdb1bb', scorch: '#8d8292', pit: '#746a7c', drift: '#bfae97', driftDark: '#a8967f',
  cream: '#f3ebd9', bone: '#d8cdb8', rust: '#b0663f', rustDark: '#80492f', mustard: '#e4b23a', charcoal: '#4b4954', coal: '#35323d',
  steel: '#7f8696', steelLight: '#c3c6d1', olive: '#7b8060', wood: '#b78a5a', woodDark: '#7f5f41', woodLight: '#d3ad7c', rope: '#ead9b0',
  night: '#3c4763', nightLight: '#6a7896', smoke: '#f6f2ec', lamp: '#ffe28a', lampOff: '#6c6470', glass: '#cfeaf2',
  ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218', bolt: '#f5d21f', upgrade: '#2f9bd8',
} as const;

// Three flat tones: lit, half, shade.
const gradient = new THREE.DataTexture(new Uint8Array([150, 205, 255]), 3, 1, THREE.RedFormat);
gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
gradient.needsUpdate = true;
export const GRADIENT = gradient;

/** Everything solid: one material, coloured shape by shape. */
export const PAINT = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: gradient });
PAINT.name = 'paint';
/** The outline: the shapes again, a little fatter, back faces only. */
export const INK = new THREE.MeshBasicMaterial({ color: C.ink, side: THREE.BackSide });
INK.name = 'ink';
/** Things that give light: lit windows, bulbs. */
export const LAMP = new THREE.MeshBasicMaterial({ vertexColors: true });
LAMP.name = 'lamp';

// The ground's pen work: hatching, dots and pebbles, the same on every piece, 64 mm to a repeat.
const DETAIL = 64;
const detail = canvasTexture(512, 512, (g, w) => {
  const r = makeRng(77), px = w / DETAIL;
  g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, w, w);
  g.lineCap = 'round';
  const wrap = (f: (dx: number, dy: number) => void): void => { for (const dx of [-w, 0, w]) for (const dy of [-w, 0, w]) f(dx, dy); };
  // Soft lighter and darker blots.
  for (let i = 0; i < 26; i++) {
    const x = r() * w, y = r() * w, s = (2 + r() * 5) * px, light = r() < 0.5;
    wrap((dx, dy) => { g.fillStyle = light ? 'rgba(255,255,255,0.5)' : 'rgba(120,100,120,0.10)'; g.beginPath(); g.ellipse(x + dx, y + dy, s, s * (0.5 + r() * 0.4), r() * 3, 0, TAU); g.fill(); });
  }
  // Hatching in threes.
  for (let i = 0; i < 16; i++) {
    const x = r() * w, y = r() * w, a = -0.5 + r() * 0.5, l = (1.4 + r() * 1.8) * px;
    g.strokeStyle = 'rgba(70,52,78,0.24)'; g.lineWidth = 0.2 * px;
    wrap((dx, dy) => { for (let k = 0; k < 3; k++) { const ox = k * 0.75 * px * Math.sin(a) * -1, oy = k * 0.75 * px * Math.cos(a), ll = l * (1 - k * 0.22); g.beginPath(); g.moveTo(x + dx + ox, y + dy + oy); g.lineTo(x + dx + ox + Math.cos(a) * ll, y + dy + oy + Math.sin(a) * ll); g.stroke(); } });
  }
  // Pebbles and pock marks.
  for (let i = 0; i < 22; i++) {
    const x = r() * w, y = r() * w, s = (0.3 + r() * 0.55) * px, pock = r() < 0.45;
    wrap((dx, dy) => {
      g.beginPath(); g.ellipse(x + dx, y + dy, s, s * 0.8, 0, 0, TAU);
      if (pock) { g.fillStyle = 'rgba(80,62,90,0.30)'; g.fill(); g.strokeStyle = 'rgba(60,44,70,0.55)'; g.lineWidth = 0.16 * px; g.beginPath(); g.arc(x + dx, y + dy, s * 1.25, 3.5, 5.6); g.stroke(); }
      else { g.fillStyle = 'rgba(255,255,255,0.75)'; g.fill(); g.strokeStyle = 'rgba(60,44,70,0.6)'; g.lineWidth = 0.18 * px; g.stroke(); }
    });
  }
  for (let i = 0; i < 160; i++) { g.fillStyle = 'rgba(70,52,78,0.32)'; g.beginPath(); g.arc(r() * w, r() * w, (0.1 + r() * 0.12) * px, 0, TAU); g.fill(); }
}, { repeat: true });
detail.repeat.set(1 / DETAIL, 1 / DETAIL);
export const GROUND = new THREE.MeshToonMaterial({ vertexColors: true, map: detail, gradientMap: gradient });
GROUND.name = 'ground';

// ── Symbols ─────────────────────────────────────────────────────────────────────────────────────

type Ctx = CanvasRenderingContext2D;
/** Painted with a brush: the shape in its colour, an ink line round it. */
function daub(g: Ctx, path: Path2D, fill: string, line = 0.1): void {
  g.lineJoin = 'round';
  g.strokeStyle = C.ink; g.lineWidth = line * 2.4; g.stroke(path);
  g.fillStyle = fill; g.fill(path);
}
const withPlus = (m: 'ore' | 'plate' | 'sphere') => (g: Ctx): void => {
  daub(g, pathMaterial(m, 1.75), C[m]);
  g.fillStyle = C.ink; g.fill(pathPlus(0.8, 0.2, 0, m === 'ore' ? 0.2 : 0));
};
const squares = (n: number) => (g: Ctx): void => {
  for (const q of pathSquares(n, 1.6)) daub(g, q, C.upgrade, 0.07);
  const off = (1.6 * 0.13 * (n - 1)) / 2;
  g.fillStyle = C.ink; g.fill(pathPlus(0.74, 0.19, off, off));
};
export const SIGNS = new Atlas({
  ore: g => daub(g, pathMaterial('ore', 1.8), C.ore),
  plate: g => daub(g, pathMaterial('plate', 1.8), C.plate),
  sphere: g => daub(g, pathMaterial('sphere', 1.7), C.sphere),
  tesseract: g => daub(g, pathMaterial('tesseract', 1.9), C.tesseract),
  bolt: g => daub(g, pathBolt(1.8), C.bolt, 0.08),
  boltPlus: (g) => { daub(g, pathBolt(1.7, -0.25, 0), C.bolt, 0.08); g.fillStyle = C.ink; g.fill(pathPlus(0.62, 0.17, 0.55, -0.38)); },
  orePlus: withPlus('ore'), platePlus: withPlus('plate'), spherePlus: withPlus('sphere'),
  sq2: squares(2), sq3: squares(3), sq4: squares(4),
  chevron: (g) => { g.strokeStyle = C.coal; g.lineWidth = 0.34; g.lineJoin = 'miter'; g.beginPath(); g.moveTo(-0.45, -0.72); g.lineTo(0.35, 0); g.lineTo(-0.45, 0.72); g.stroke(); },
  cross: (g) => { g.strokeStyle = C.ink; g.lineWidth = 0.2; g.lineCap = 'round'; g.beginPath(); g.moveTo(-0.6, -0.6); g.lineTo(0.6, 0.6); g.moveTo(0.6, -0.6); g.lineTo(-0.6, 0.6); g.stroke(); },
  eye: (g) => { g.fillStyle = C.cream; g.strokeStyle = C.ink; g.lineWidth = 0.14; g.beginPath(); g.arc(0, 0, 0.8, 0, TAU); g.fill(); g.stroke(); g.fillStyle = C.ink; g.beginPath(); g.arc(0.18, 0.1, 0.36, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(0.3, -0.04, 0.12, 0, TAU); g.fill(); },
  star: (g) => { g.fillStyle = '#fff8d8'; g.fill(pathMaterial('tesseract', 1.9)); },
});
export const DECAL = new THREE.MeshToonMaterial({ map: SIGNS.texture, alphaTest: 0.5, gradientMap: gradient, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
DECAL.name = 'signs';
export type Sign = Parameters<typeof SIGNS.quad>[0];

// ── Ground ──────────────────────────────────────────────────────────────────────────────────────

export interface Bowl { x: number; z: number; r: number; depth: number; rim: number; /** Stepped like an open pit. */ steps?: number; floor?: string }

/** Distance to the nearest input or output chute. */
export function stubDistance(p: PieceInfo, x: number, z: number): number {
  let d = Infinity;
  for (const s of p.stubs) {
    const ax = s.start.x - s.dir.x * 2.2, az = s.start.z - s.dir.z * 2.2, l = s.length + 2.2;
    const t = clamp(((x - ax) * s.dir.x + (z - az) * s.dir.z) / l, 0, 1) * l;
    d = Math.min(d, Math.hypot(x - ax - s.dir.x * t, z - az - s.dir.z * t));
  }
  return d;
}

/** What is in the way on a piece: belts, chutes, and round places kept flat and clear (signs, floors). */
export interface Scout { /** Distance to the nearest belt. */ near(x: number, z: number): number; free(x: number, z: number, margin?: number): boolean; readonly flats: { x: number; z: number; r: number }[] }
export interface Land extends Scout { height(x: number, z: number): number }
export function scout(p: PieceInfo, belts: readonly PieceBelt[]): Scout {
  // The belts as points, measured once: asking each belt where it is costs far more.
  const pts: number[] = [], flats: { x: number; z: number; r: number }[] = [];
  for (const b of belts) for (let s = b.s0; s <= b.s1; s += 1.1) { const f = b.at(s); pts.push(f.x, f.z); }
  const near = (x: number, z: number): number => { let d = 1e9; for (let i = 0; i < pts.length; i += 2) { const dx = pts[i]! - x, dz = pts[i + 1]! - z, q = dx * dx + dz * dz; if (q < d) d = q; } return Math.sqrt(d); };
  return { near, flats, free: (x, z, margin = 6.5) => near(x, z) > margin && stubDistance(p, x, z) > margin && flats.every(f => Math.hypot(x - f.x, z - f.z) > f.r + margin - 4.5) };
}

/** The dusty ground of a piece, with craters; flat under belts and chutes. Gives back how high it is anywhere. */
export function ground(k: Kit, p: PieceInfo, sc: Scout, seed: number, bowls: readonly Bowl[] = []): Land {
  const near = sc.near, flat = sc.flats;
  const blot = edgeSymmetricNoise(p, { size: 26, seed, edgeSeed: 9001, octaves: 3, band: 9 });
  const fine = edgeSymmetricNoise(p, { size: 9, seed: seed + 5, edgeSeed: 9002, octaves: 2, band: 9 });
  const way = (x: number, z: number): number => {
    let w = smoothstep(4.8, 9, Math.min(near(x, z), stubDistance(p, x, z)));
    for (const f of flat) w = Math.min(w, smoothstep(f.r, f.r + 3, Math.hypot(x - f.x, z - f.z)));
    return w;
  };
  const dip = (x: number, z: number): { h: number; floor: number; rim: number; tint: string | undefined } => {
    let h = 0, floor = 0, rim = 0, tint: string | undefined;
    for (const b of bowls) {
      const d = Math.hypot(x - b.x, z - b.z) / b.r;
      if (d < 1.6) {
        let in_ = d < 1 ? 1 - d * d : 0;
        if (b.steps && d < 1) in_ = Math.min(1, Math.floor((1 - d) * b.steps + 0.35) / (b.steps - 1));
        h += -b.depth * in_ + b.rim * Math.exp(-(((d - 1) / 0.2) ** 2));
        const f = smoothstep(1.02, 0.9, d);
        if (f > floor) { floor = f; tint = b.floor; }
        rim = Math.max(rim, Math.exp(-(((d - 1.12) / 0.16) ** 2)));
      }
    }
    return { h, floor, rim, tint };
  };
  const height = (x: number, z: number): number => TOP + (dip(x, z).h + (fine(x, z) - 0.5) * 0.5) * way(x, z);
  const c = new THREE.Color(), sand = new THREE.Color(C.sand), dark = new THREE.Color(C.sandDark), lilac = new THREE.Color(C.lilac), scorch = new THREE.Color(C.scorch), light = new THREE.Color('#e9dfcc'), t = new THREE.Color();
  k.add(GROUND, hexGround(p, {
    height, step: 2.9, band: 5,
    color: (x, z, y) => {
      // Only the foot of the piece's side is dark: its top is the ground's colour, so no line shows between two pieces.
      if (y < 0.01) return c.set('#8a7d88');
      const v = blot(x, z), d = dip(x, z);
      c.copy(sand).lerp(lilac, smoothstep(0.5, 0.58, v)).lerp(dark, smoothstep(0.42, 0.36, v) * 0.8);
      if (d.rim > 0) c.lerp(light, d.rim * 0.7);
      if (d.floor > 0) c.lerp(d.tint ? t.set(d.tint) : scorch, d.floor * 0.92);
      return c;
    },
  }), undefined, undefined, { ink: false });
  return { ...sc, height };
}

/** A crater's pen line: a wobbly ring, a second arc inside it and a few cracks running out. */
export function craterInk(k: Kit, land: Land, b: Bowl, rng: () => number, o: { cracks?: number; skipNear?: (x: number, z: number) => boolean } = {}): void {
  const ph = rng() * TAU, wob = (a: number): number => b.r * (1 + 0.05 * Math.sin(3 * a + ph) + 0.035 * Math.sin(7 * a + ph * 2));
  const y = (q: P2): number => land.height(q.x, q.z) + 0.16;
  const ring: P2[] = [];
  for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU; ring.push({ x: b.x + Math.cos(a) * wob(a), z: b.z + Math.sin(a) * wob(a) }); }
  // Broken where a belt or a chute runs through.
  const runs: P2[][] = [[]];
  for (const q of [...ring, ring[0]!]) { if (!land.free(q.x, q.z, 5.4)) { if (runs[runs.length - 1]!.length) runs.push([]); } else runs[runs.length - 1]!.push(q); }
  for (const run of runs) if (run.length > 2) k.add(PAINT, stroke(run, t => 0.35 + 0.5 * Math.sin(Math.PI * t), y), undefined, C.ink, { ink: false });
  // The shaded side inside.
  const a0 = 3.4 + rng() * 0.4, arc: P2[] = [];
  for (let i = 0; i <= 14; i++) { const a = a0 + (i / 14) * 2.0; arc.push({ x: b.x + Math.cos(a) * wob(a) * 0.8, z: b.z + Math.sin(a) * wob(a) * 0.8 }); }
  const shown = arc.filter(q => land.free(q.x, q.z, 5.4));
  if (shown.length === arc.length) k.add(PAINT, stroke(arc, t => 0.5 * Math.sin(Math.PI * t), y), undefined, C.ink, { ink: false });
  for (let i = 0; i < (o.cracks ?? 4); i++) {
    const a = rng() * TAU, l = 3 + rng() * 5, pts: P2[] = [];
    let ang = a;
    for (let j = 0; j <= 4; j++) { const d = wob(a) * 1.12 + (l * j) / 4; pts.push({ x: b.x + Math.cos(ang) * d, z: b.z + Math.sin(ang) * d }); ang += (rng() - 0.5) * 0.22; }
    if (pts.every(q => land.free(q.x, q.z, 5) && inHex(q, 3.5) && !(o.skipNear?.(q.x, q.z)))) k.add(PAINT, stroke(pts, t => 0.5 * (1 - t) + 0.08, y), undefined, C.ink, { ink: false });
  }
}
/** Inside one hexagon about the origin, `margin` mm from its edge. */
export const inHex = (q: P2, margin = 0, cx = 0): boolean => { const x = Math.abs(q.x - cx), z = Math.abs(q.z); return x < 34.42 - margin && x * 0.5 + z * 0.8660254 < 34.42 - margin; };

/** A lumpy rock. */
export function rock(k: Kit, x: number, y: number, z: number, r: number, seed: number, color: string = C.lilac): void {
  k.add(PAINT, wobble(new THREE.IcosahedronGeometry(r, 0), r * 0.22, seed).scale(1, 0.62, 1), { x, y: y + r * 0.25, z, yaw: seed }, color, { ink: 0.32 });
}

// ── Belts' places ───────────────────────────────────────────────────────────────────────────────

/** Where a belt may be laid: two planks on the ground at the edge, a doorstep. The neighbour's meets it. */
export function dock(k: Kit, port: Port): void {
  const yaw = Math.atan2(port.nx, port.nz);
  for (const s of [-1, 1]) {
    const cx = port.x - port.nx * 3.4 + port.nz * s * 1.8, cz = port.z - port.nz * 3.4 - port.nx * s * 1.8;
    k.box(PAINT, 3.3, 0.42, 4.6, { x: cx - port.nx * -0.6, y: TOP - 0.05, z: cz - port.nz * -0.6, yaw }, s < 0 ? C.drift : C.driftDark, { ink: 0.26 });
  }
}

/** The cross-section every conveyor of this world has: dark sole, two wooden rails. The cloth goes between. */
const HW = BELT.width / 2;
const sole = (hw: number): [number, number][] => [[-hw, 0], [-hw, 0.9], [hw, 0.9], [hw, 0]];
const railProfile = (s: -1 | 1, hw: number): [number, number][] => (s < 0 ? [[-hw + 0.3, 0.3], [-hw + 0.3, BELT.height], [-hw + 1.0, BELT.height], [-hw + 1.0, 0.3]] : [[hw - 1.0, 0.3], [hw - 1.0, BELT.height], [hw - 0.3, BELT.height], [hw - 0.3, 0.3]]);
export const clothProfile = (hw = HW): [number, number][] => [[-hw + 1.0, CLOTH], [hw - 1.0, CLOTH]];
export const CLOTH_PROFILE = clothProfile();
/** Sole and rails along a path (a belt, or a pathBelt). */
export function conveyorFrame(k: Kit, b: PieceBelt, o: { s0?: number; s1?: number; step?: number; rail?: string; hw?: number } = {}): void {
  const w = { ...(o.s0 !== undefined ? { s0: o.s0 } : {}), ...(o.s1 !== undefined ? { s1: o.s1 } : {}), step: o.step ?? 2.2, caps: true }, hw = o.hw ?? HW;
  k.add(PAINT, sweepBelt(b, sole(hw), w), undefined, C.ink, { ink: false });
  for (const s of [-1, 1] as const) k.add(PAINT, sweepBelt(b, railProfile(s, hw), w), undefined, o.rail ?? C.woodDark, { ink: false });
}

/** An input or output: a plank chute with plain sailcloth from the tile's edge to the building, arrows painted on. */
export function chute(k: Kit, stub: Stub, o: { into?: number } = {}): void {
  const out = 2.17, a = { x: stub.start.x - stub.dir.x * out, z: stub.start.z - stub.dir.z * out }, l = stub.length + out + (o.into ?? 0);
  const b = pathBelt([a, { x: a.x + stub.dir.x * l, z: a.z + stub.dir.z * l }], TOP);
  conveyorFrame(k, b, { step: l, rail: C.wood });
  k.add(PAINT, sweepBelt(b, CLOTH_PROFILE, { closed: false, step: l }), undefined, C.bone, { ink: false });
  const yaw = Math.atan2(-stub.dir.z, stub.dir.x) + (stub.kind === 'input' ? 0 : Math.PI);
  for (const s of [l - 3.4 - (o.into ?? 0), l - 7.6 - (o.into ?? 0)]) k.add(DECAL, SIGNS.quad('chevron', 5.6), { x: a.x + stub.dir.x * s, y: TOP + CLOTH + 0.06, z: a.z + stub.dir.z * s, yaw }, undefined, { ink: false });
}

/** A painted sign lying on the ground (or anywhere flat). */
export function sign(k: Kit, what: Sign, x: number, y: number, z: number, size: number, yaw = 0, board: string | null = C.woodLight): void {
  if (board) {
    k.box(PAINT, size * 1.16, 0.5, size * 1.16, { x, y: y - 0.02, z, yaw }, board, { ink: 0.32 });
    k.add(DECAL, SIGNS.quad(what, size), { x, y: y + 0.55, z, yaw }, undefined, { ink: false });
  } else k.add(DECAL, SIGNS.quad(what, size), { x, y: y + 0.08, z, yaw }, undefined, { ink: false });
}

// ── Holes ───────────────────────────────────────────────────────────────────────────────────────

/** The opening belts punch through a hull, and the two materials cut by it. */
export const HOLE = { width: BELT.width + 2.6, height: 8.6 } as const;
export function punched(belts: readonly PieceBelt[]): { wall: THREE.Material; ink: THREE.Material } {
  const wall = tunnelMaterial(PAINT, belts, { ...HOLE, round: true, inside: '#3d3142' });
  const ink = tunnelMaterial(INK, belts, { width: HOLE.width - 0.5, height: HOLE.height - 0.25, round: true, inside: C.ink });
  ink.side = THREE.BackSide;
  return { wall, ink };
}

/** A thin plate of three corners, closed all round so that it takes an outline. */
function petal(a: THREE.Vector3, b: THREE.Vector3, tip: THREE.Vector3, thick: number): THREE.BufferGeometry {
  const n = b.clone().sub(a).cross(tip.clone().sub(a)).normalize().multiplyScalar(thick);
  const A = a.clone().add(n), B = b.clone().add(n), T = tip.clone().add(n.clone().multiplyScalar(0.3));
  const tri: THREE.Vector3[] = [A, B, T, a, tip, b, a, b, B, a, B, A, b, tip, T, b, T, B, tip, a, A, tip, A, T];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tri.flatMap(v => [v.x, v.y, v.z]), 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Torn metal round the holes belts punch through a hull: jagged petals bent outwards at every place
 * a belt crosses `footprint`. `lean` tips the wall inwards with height (a cone), in mm per mm.
 */
export function raggedHoles(k: Kit, belts: readonly PieceBelt[], footprint: readonly P2[], rng: () => number, o: { color?: string; lean?: number; height?: number } = {}): void {
  const cx = footprint.reduce((s, q) => s + q.x, 0) / footprint.length, cz = footprint.reduce((s, q) => s + q.z, 0) / footprint.length;
  // With three belts or more through one hull the tears are fewer and smaller, or nothing else could be seen.
  const thin = belts.length >= 3;
  for (const belt of belts) for (const c of beltCrossings(footprint, belt)) ragged(k, c, footprint, cx, cz, rng, { ...o, thin });
}
function ragged(k: Kit, c: Crossing, wall: readonly P2[], cx: number, cz: number, rng: () => number, o: { color?: string; lean?: number; height?: number; thin?: boolean }): void {
  const a = wall[c.side]!, b = wall[(c.side + 1) % wall.length]!, l = Math.hypot(b.x - a.x, b.z - a.z);
  let nx = (b.z - a.z) / l, nz = -(b.x - a.x) / l;
  if ((c.x - cx) * nx + (c.z - cz) * nz < 0) { nx = -nx; nz = -nz; }
  const ux = -nz, uz = nx; // along the wall
  const wider = 1 / Math.max(0.45, Math.abs(nx * c.tx + nz * c.tz)), hw = (HOLE.width / 2) * wider, H = o.height ?? HOLE.height, r = HOLE.width / 2, lean = o.lean ?? 0;
  // A point of the wall: u along it, v up from the belt's underside, out away from it.
  const at = (u: number, v: number, out: number): THREE.Vector3 => new THREE.Vector3(c.x + ux * u + nx * (out - lean * v), c.y + v, c.z + uz * u + nz * (out - lean * v));
  // The opening's outline: up one side, over the arch, down the other.
  const rim: [number, number][] = [];
  const top = H - r;
  for (let v = 0.4; v < top; v += 2.3) rim.push([-hw, v]);
  for (let i = 0; i <= 6; i++) { const t = Math.PI - (i / 6) * Math.PI; rim.push([Math.cos(t) * hw, top + Math.sin(t) * r]); }
  for (let v = top - 0.4; v > 0.4; v -= 2.3) rim.push([hw, v]);
  for (let i = 1; i < rim.length; i++) {
    const [u0, v0] = rim[i - 1]!, [u1, v1] = rim[i]!, mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
    // Away from the middle of the opening, in the wall's plane.
    let du = mu, dv = mv - top * 0.55;
    const dl = Math.hypot(du, dv) || 1;
    du /= dl; dv /= dl;
    const len = (1.2 + rng() * 1.7) * (o.thin ? 0.62 : 1), bend = 0.5 + rng() * 0.7;
    if (o.thin && i % 2 === 0) continue;
    const tip = at(mu + du * len * Math.cos(bend) + (rng() - 0.5) * 0.8, Math.max(0.2, mv + dv * len * Math.cos(bend)), len * Math.sin(bend) + 0.2);
    k.add(PAINT, petal(at(u0, v0, 0.1), at(u1, v1, 0.1), tip, 0.3), undefined, o.color ?? C.steelLight, { ink: 0.3 });
  }
}

// ── Fittings ────────────────────────────────────────────────────────────────────────────────────

/** A place on a tilted body: where a point of the body is in the piece, and which way its "up" points. */
export function seatOn(m: THREE.Matrix4, x: number, y: number, z: number, axis: readonly [number, number, number] = [0, 1, 0], scale = 0.8): { x: number; y: number; z: number; yaw: number; tilt: number; scale: number; faces: 'fixed' } {
  const q = new THREE.Vector3(x, y, z).applyMatrix4(m), a = new THREE.Vector3(...axis).transformDirection(m);
  return { x: q.x, y: q.y, z: q.z, yaw: Math.atan2(a.x, a.z), tilt: Math.acos(clamp(a.y, -1, 1)), scale, faces: 'fixed' };
}
/** The matrix of a seat, as the viewer makes it for a piece that is not turned. */
export function seatMatrix(s: { x: number; y: number; z: number; yaw: number; tilt: number; scale: number }): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY(s.yaw).scale(new THREE.Vector3(s.scale, s.scale, s.scale)).setPosition(s.x, s.y, s.z).multiply(new THREE.Matrix4().makeRotationX(s.tilt));
}
/** A hatch for a Control Module: a collar with a dark hole, hazard paint round it while it is empty. */
export function hatch(k: Kit, m: THREE.Matrix4, empty: boolean): void {
  k.add(PAINT, cyl(6.0, 1.3, 5.8, 16), m.clone().multiply(new THREE.Matrix4().makeTranslation(0, -0.5, 0)), empty ? C.mustard : C.charcoal, { ink: 0.4 });
  k.add(PAINT, disc(4.9, 16), m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.86, 0)), empty ? '#5d5466' : C.coal, { ink: false });
  if (empty) {
    k.add(PAINT, disc(3.3, 14), m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.9, 0)), C.coal, { ink: false });
    for (let i = 0; i < 6; i++) k.add(PAINT, box(1.5, 0.12, 1.1), m.clone().multiply(new THREE.Matrix4().makeRotationY((i / 6) * TAU)).multiply(new THREE.Matrix4().makeTranslation(0, 0.82, 5.3)), C.coal, { ink: false });
  }
}

/** A puff of smoke (its own group, so it can be moved): `update` makes it billow. */
export function smoke(x: number, y: number, z: number, size = 1, name = 'smoke'): THREE.Group {
  const s = new Kit(INK, 0.32);
  const blobs: [number, number, number, number][] = [[0, 0, 0, 1.5], [1.2, 1.3, 0.3, 1.9], [-0.6, 2.9, -0.4, 2.3], [1.0, 4.6, 0.5, 1.7]];
  blobs.forEach(([bx, by, bz, r], i) => s.add(PAINT, wobble(new THREE.IcosahedronGeometry(r, 1), 0.2, i + 3), { x: bx, y: by + r * 0.6, z: bz }, i % 2 ? C.smoke : '#e6dfe6'));
  const g = s.build(name);
  g.position.set(x, y, z);
  g.scale.setScalar(size);
  for (const c of g.children) c.userData['shadow'] = false;
  return g;
}

/** A wooden prop: a beam leaning against something, its foot on a little plank. */
export function prop(k: Kit, foot: readonly [number, number, number], head: readonly [number, number, number], w = 1.1): void {
  k.add(PAINT, bar(foot, head, w), undefined, C.woodDark, { ink: 0.35 });
  k.box(PAINT, 3.2, 0.5, 2.2, { x: foot[0], y: foot[1] - 0.1, z: foot[2], yaw: Math.atan2(head[0] - foot[0], head[2] - foot[2]) }, C.wood, { ink: 0.3 });
}

export { lerp };

/**
 * Painted on a roof in each belt's own colour: dashes that show where the belt runs underneath.
 * `roof` gives the place on the roof above a point of the ground, or null where there is none.
 */
export function roofMarks(k: Kit, belts: readonly PieceBelt[], footprint: readonly P2[], roof: (x: number, z: number) => THREE.Vector3 | null): void {
  const band = (pts: readonly { q: THREE.Vector3; tx: number; tz: number }[], w: number, up: number, color: THREE.ColorRepresentation): void => {
    const pos: number[] = [];
    const edge = (i: number, s: number): [number, number, number] => { const p = pts[i]!; return [p.q.x + -p.tz * s * w / 2, p.q.y + up, p.q.z + p.tx * s * w / 2]; };
    for (let i = 1; i < pts.length; i++) pos.push(...edge(i - 1, -1), ...edge(i - 1, 1), ...edge(i, 1), ...edge(i - 1, -1), ...edge(i, 1), ...edge(i, -1));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    k.add(PAINT, g, undefined, color, { ink: false });
  };
  for (const b of belts) {
    const cs = beltCrossings(footprint, b).sort((x, y) => x.s - y.s);
    for (let i = 0; i + 1 < cs.length; i += 2) {
      const a = cs[i]!.s + 1.4, e = cs[i + 1]!.s - 1.4, n = Math.max(1, Math.round((e - a + 1.8) / 5.6)), dash = (e - a + 1.8) / n - 1.8;
      for (let j = 0; j < n; j++) {
        const s0 = a + j * (dash + 1.8), pts: { q: THREE.Vector3; tx: number; tz: number }[] = [];
        for (let u = 0; u <= 4; u++) { const f = b.at(s0 + (dash * u) / 4), q = roof(f.x, f.z); if (!q) { pts.length = 0; break; } pts.push({ q, tx: f.tx, tz: f.tz }); }
        if (pts.length < 2) continue;
        band(pts, 3.7, 0.1, C.ink);
        band(pts, 2.5, 0.2, b.color);
      }
    }
  }
}
/** A roof function for roofMarks: the body's own shape `y(x, z)` (null: no roof there), in the body's frame `m`. */
export function drape(m: THREE.Matrix4, y: (x: number, z: number) => number | null, guess: number): (x: number, z: number) => THREE.Vector3 | null {
  const inv = m.clone().invert();
  return (x, z) => {
    let l = new THREE.Vector3(x, guess, z).applyMatrix4(inv);
    for (let i = 0; i < 2; i++) {
      const h = y(l.x, l.z);
      if (h === null) return null;
      const w = new THREE.Vector3(l.x, h, l.z).applyMatrix4(m);
      l = new THREE.Vector3(x, w.y, z).applyMatrix4(inv);
    }
    const h = y(l.x, l.z);
    return h === null ? null : new THREE.Vector3(l.x, h, l.z).applyMatrix4(m);
  };
}
