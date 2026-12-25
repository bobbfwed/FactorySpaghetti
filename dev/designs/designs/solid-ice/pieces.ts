// Frost Moon: the board pieces. Buildings are cut from ice you can see through: what works inside
// them glows, and every belt stays in sight on its way through. A slab with a press in it (Plate
// Factory), a glass dome over a floating pearl (Sphere Factory), a spired hall round a turning
// tesseract (Tesseract Factory), three horns holding a ball of lightning (Power Plant).

import * as THREE from 'three';
import { sweepBelt, portalFrame, type Crossing } from '../../lib/solid';
import type { P2, PieceBelt, PieceInfo, Seat, Stub } from '../../lib/types';
import { Kit, TAU, bar, box, cyl, disc, pathBelt, prism, tube } from '../_shared-D/kit';
import { BELT, C, DECAL, GLASS, GLOW, ICE, SIGNS, SOLID, TOP, channel, ground, inHex, ngon, noShadow, portals, scout, shard, sign, socket, spire, stubDistance, stud, type Land, type Light, type Scout, type Sign } from './world';

type Rng = () => number;
const M4 = THREE.Matrix4;
const mul = (...m: THREE.Matrix4[]): THREE.Matrix4 => m.reduce((a, b) => a.clone().multiply(b));
const move = (x: number, y: number, z: number): THREE.Matrix4 => new M4().makeTranslation(x, y, z);
const polar = (a: number, r: number): P2 => ({ x: Math.sin(a) * r, z: Math.cos(a) * r });

/** Glass with flat faces, for cases with corners. */
const GLASSF = GLASS.clone();
GLASSF.flatShading = true;
GLASSF.name = 'glass';
/** Ore where it grows: green crystal with its own light. */
export const GEM = new THREE.MeshStandardMaterial({ color: C.ore, emissive: C.ore, emissiveIntensity: 0.42, roughness: 0.2, flatShading: true });
GEM.name = 'ore';

// ── Where the Control Modules stand (the same for every variant) ────────────────────────────────

const SLAB = { z: 2.6, l: 32, d: 21, h: 11.5 };
const seat = (x: number, y: number, z: number, scale = 0.86): Seat => ({ x, y, z, scale, faces: 'fixed' });
export function seats(p: PieceInfo): Seat[] {
  switch (p.kind) {
    case 'plateFact': return [-10.3, 0, 10.3].map(x => seat(x, TOP + SLAB.h + 0.7, SLAB.z - 0.4));
    case 'sphereFact': return [0, 1, 2].map((i) => { const q = polar((i * TAU) / 3, 15.6); return seat(q.x, TOP + 8.6 + 0.7, q.z); });
    case 'tesseractFact': return [0, 1, 2].map((i) => { const q = polar((i * TAU) / 3, 14.6); return seat(q.x, TOP + 4 + 0.7, q.z, 0.8); });
    default: return [0, 1, 2].map((i) => { const q = polar((i * TAU) / 3, 12.6); return seat(q.x, TOP + 2.4 + 0.7, q.z); });
  }
}

// ── Shared ──────────────────────────────────────────────────────────────────────────────────────

type Plan = ((k: Kit) => void)[];
/** The lit signs beside the inputs and the output, and the bolts it costs to run: placed before the snow is made, so it lies flat under them. */
function signs(p: PieceInfo, land: Scout): Plan {
  const size = 7.4, plan: Plan = [];
  const place = (cands: P2[], what: Sign, s = size): void => {
    const studs = (q: P2): boolean => p.ports.every(o => o.role !== 'belt' || Math.hypot(o.hole.x + o.nx * 1.2 - q.x, o.hole.z + o.nz * 1.2 - q.z) > s * 0.62 + 2.6);
    const ok = (q: P2, m: number): boolean => land.free(q.x, q.z, m) && inHex(q, 5.5) && studs(q);
    const at = cands.find(q => ok(q, s * 0.6 + 4.4)) ?? cands.find(q => ok(q, 3.5)) ?? cands[0]!;
    land.flats.push({ x: at.x, z: at.z, r: s * 0.75 });
    plan.push(k => sign(k, what, at.x, TOP, at.z, s));
  };
  const beside = (st: Stub): P2[] => {
    const out: P2[] = [];
    for (const d of [st.length - 10.5, st.length - 13, st.length - 7, st.length - 4]) for (const side of [-1, 1]) for (const off of [9.4, 11.5, 13.5]) out.push({ x: st.start.x + st.dir.x * d + st.dir.z * side * off, z: st.start.z + st.dir.z * d - st.dir.x * side * off });
    return out;
  };
  const inputs = p.stubs.filter(s => s.kind === 'input'), output = p.stubs.find(s => s.kind === 'output');
  const want: Sign[] = p.kind === 'powerPlant' ? [] : p.kind === 'plateFact' ? ['ore'] : p.kind === 'sphereFact' ? ['ore', 'plate'] : ['ore', 'plate', 'sphere'];
  inputs.forEach((st, i) => { if (want[i]) place(beside(st), want[i]!); });
  if (output && p.recipe) place(beside(output), p.recipe.product);
  if (p.power > 0) {
    const n = p.power, w = n * 5.0 + 1.6;
    const rows: P2[] = [{ x: -15.5, z: 21 }, { x: 15.5, z: 21 }, { x: 14, z: -22 }, { x: -6, z: -24 }, { x: 0, z: 27 }, { x: -22, z: -8 }, { x: 22, z: -8 }];
    const ok = (q: P2, m: number): boolean => land.free(q.x, q.z, m) && land.free(q.x - w / 2, q.z, m - 2) && land.free(q.x + w / 2, q.z, m - 2) && inHex({ x: Math.abs(q.x) + w / 2, z: q.z }, 3.5);
    const at = rows.find(q => ok(q, 6.6)) ?? rows.find(q => ok(q, 4)) ?? rows[0]!;
    for (const dx of [-w / 4, w / 4]) land.flats.push({ x: at.x + dx, z: at.z, r: w / 4 + 2.2 });
    plan.push((k) => {
      k.box(SOLID, w, 0.5, 7.0, { x: at.x, y: TOP - 0.05, z: at.z }, C.navy);
      for (let i = 0; i < n; i++) k.add(DECAL, SIGNS.quad('bolt', 6.2), { x: at.x + (i - (n - 1) / 2) * 5.0, y: TOP + 0.5, z: at.z });
    });
  }
  return plan;
}

/** A ring of light where a channel meets a building. */
function gate(k: Kit, s: Stub, at = 0): void {
  const c: Crossing = { s: 0, x: s.start.x + s.dir.x * (s.length + at), z: s.start.z + s.dir.z * (s.length + at), tx: s.dir.x, tz: s.dir.z, y: TOP, entering: true, side: 0 };
  k.add(GLOW, portalFrame(c, { width: 7.4, height: 4.6, bar: 0.6, depth: 1.0, round: true, foot: 0.3 }), undefined, s.kind === 'input' ? C.light : '#d9ffe0');
}

/** A line of light along the edges of a shape, at a height. */
function frame(k: Kit, poly: readonly P2[], y: number, color: string, w = 0.36, inset = 0): void {
  const c = { x: poly.reduce((s, q) => s + q.x, 0) / poly.length, z: poly.reduce((s, q) => s + q.z, 0) / poly.length };
  const at = (q: P2): [number, number, number] => { const d = Math.hypot(q.x - c.x, q.z - c.z) || 1; return [q.x - ((q.x - c.x) / d) * inset, y, q.z - ((q.z - c.z) / d) * inset]; };
  poly.forEach((q, i) => k.add(GLOW, bar(at(q), at(poly[(i + 1) % poly.length]!), w), undefined, color));
}

/** A tapered horn through points in space. */
function horn(pts: readonly (readonly [number, number, number])[], r0: number, r1: number, sides = 6): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map(q => new THREE.Vector3(...q))), n = 10, fr = curve.computeFrenetFrames(n, false), pos: number[] = [];
  const ring = (i: number): THREE.Vector3[] => {
    const c = curve.getPointAt(i / n), r = r0 + (r1 - r0) * (i / n);
    return Array.from({ length: sides }, (_, j) => { const a = (j / sides) * TAU; return c.clone().addScaledVector(fr.normals[i]!, Math.cos(a) * r).addScaledVector(fr.binormals[i]!, Math.sin(a) * r); });
  };
  let a = ring(0);
  for (let i = 1; i <= n; i++) {
    const b = ring(i);
    for (let j = 0; j < sides; j++) { const p = a[j]!, q = a[(j + 1) % sides]!, r = b[(j + 1) % sides]!, s = b[j]!; for (const v of [p, r, q, p, s, r]) pos.push(v.x, v.y, v.z); }
    a = b;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** A cube inside a cube, corner tied to corner, in light. */
export function tesseractOfLight(size: number, color: string, core: string): THREE.Group {
  const s = new Kit(), a = size / 2, b = size * 0.24, t = size * 0.06;
  const corners = (h: number): [number, number, number][] => [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map((z): [number, number, number] => [x * h, y * h, z * h])));
  const A = corners(a), B = corners(b);
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if ([0, 1, 2].filter(q => A[i]![q] !== A[j]![q]).length === 1) s.add(GLOW, bar(A[i]!, A[j]!, t), undefined, color);
  for (let i = 0; i < 8; i++) s.add(GLOW, bar(A[i]!, B[i]!, t * 0.55), undefined, color);
  s.add(GLOW, new THREE.BoxGeometry(b * 2, b * 2, b * 2), undefined, core);
  const g = s.build('tesseract');
  for (const c of g.children) c.userData['shadow'] = false;
  return g;
}

/** A few crystals standing together. */
function cluster(k: Kit, x: number, z: number, y: number, size: number, rng: Rng, n = 4, material: THREE.Material = ICE): void {
  for (let i = 0; i < n; i++) {
    const a = rng() * TAU, d = i === 0 ? 0 : (0.5 + rng() * 0.6) * size, h = (i === 0 ? 1 : 0.4 + rng() * 0.45) * size * 2.3, r = (i === 0 ? 0.42 : 0.26 + rng() * 0.1) * size;
    k.add(material, shard(r, h), { x: x + Math.cos(a) * d, y: y - 0.3, z: z + Math.sin(a) * d, yaw: rng() * 3, roll: (rng() - 0.5) * (i === 0 ? 0.16 : 0.7), pitch: (rng() - 0.5) * (i === 0 ? 0.16 : 0.7) });
  }
}

interface Made { k: Kit; root: THREE.Group; land: Land; plan: Plan; lit: boolean }
/** What every building begins with: signs planned, snow laid, studs and channels set. */
function begin(root: THREE.Group, p: PieceInfo, rng: Rng, belts: readonly PieceBelt[], filled: number, r: number, cz: number, into: number, light: string = '#cfeaff'): Made {
  const k = new Kit(), seed = Math.floor(rng() * 1e6), sc = scout(p, belts), plan = signs(p, sc), lit = filled > 0;
  const lights: Light[] = [{ x: 0, z: cz, r: r + 12, color: light, power: lit ? 0.3 : 0.08 }];
  const land = ground(root, p, belts, sc, seed, { lights, shade: [{ x: 0, z: cz, r }], drift: 0.9 });
  for (const port of p.ports) if (port.role === 'belt') stud(k, port);
  for (const s of p.stubs) { channel(k, s, { into }); gate(k, s, into - 0.4); }
  return { k, root, land, plan, lit };
}
function end(m: Made, name: string): void {
  for (const f of m.plan) f(m.k);
  const g = m.k.build(name);
  noShadow(g);
  m.root.add(g);
}

// ── Blank ───────────────────────────────────────────────────────────────────────────────────────

function blank(root: THREE.Group, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[]): void {
  const k = new Kit(), seed = Math.floor(rng() * 1e6), sc = scout(p, belts);
  const spot = (rMax: number): P2 => { const a = rng() * TAU, r = Math.sqrt(rng()) * rMax; return { x: Math.cos(a) * r, z: Math.sin(a) * r }; };
  const f = spot(12), g2 = spot(20), lights: Light[] = [], shade: { x: number; z: number; r: number }[] = [];
  const clear = (q: P2, r: number): boolean => sc.free(q.x, q.z, r + 4.6);
  // What lies under the snow here: a pool of light, a frozen pond, a rift.
  if (variant === 0 || variant === 2 || variant === 3) lights.push({ ...f, r: variant === 0 ? 13 : 10, color: C.vein, power: variant === 0 ? 0.5 : 0.36 });
  if (variant === 1) { sc.flats.push({ ...f, r: 8 }); shade.push({ ...f, r: 9 }); lights.push({ ...f, r: 9, color: '#d5fbff', power: 0.5 }); }
  if (variant === 4) { const a = rng() * TAU; for (let i = -3; i <= 3; i++) lights.push({ x: f.x * 0.4 + Math.cos(a) * i * 4.6 + Math.sin(i * 1.7) * 1.6, z: f.z * 0.4 + Math.sin(a) * i * 4.6 + Math.cos(i * 2.3) * 1.6, r: 4.4, color: '#d5fbff', power: 0.6 - Math.abs(i) * 0.08 }); }
  if (variant === 5) lights.push({ ...g2, r: 8, color: C.vein, power: 0.3 });
  const land = ground(root, p, belts, sc, seed, { lights, shade });
  for (const port of p.ports) if (port.role === 'belt') stud(k, port);
  if (variant === 2 && clear(f, 5)) cluster(k, f.x, f.z, land.height(f.x, f.z), 3.6, rng, 5);
  if (variant === 3 && clear(f, 3.4)) {
    spire(k, 3.0, 12.5, { x: f.x, y: land.height(f.x, f.z) - 0.4, z: f.z, yaw: 0.4, roll: 0.07 });
    k.add(GLOW, new THREE.OctahedronGeometry(1.0, 0).scale(0.7, 1.5, 0.7), { x: f.x + 0.4, y: TOP + 15.6, z: f.z }, C.light);
  }
  if (variant === 5) for (let i = 0; i < 3; i++) { const q = i === 0 ? g2 : { x: g2.x + (rng() - 0.5) * 12, z: g2.z + (rng() - 0.5) * 12 }; if (clear(q, 2.4) && inHex(q, 8)) k.add(SOLID, new THREE.SphereGeometry(1, 10, 6).scale(3.2 + rng() * 1.6, 1.3, 2.6 + rng()), { x: q.x, y: land.height(q.x, q.z) - 0.3, z: q.z, yaw: rng() * 3 }, C.frost); }
  // Small crystals, wherever no belt runs.
  for (let i = 0; i < 4; i++) { const q = spot(27); if (clear(q, 1.6) && inHex(q, 9)) k.add(ICE, shard(0.7 + rng() * 0.7, 2.4 + rng() * 2.6), { x: q.x, y: land.height(q.x, q.z) - 0.3, z: q.z, yaw: rng() * 3, roll: (rng() - 0.5) * 0.5 }); }
  const g = k.build('blank');
  noShadow(g);
  root.add(g);
}

// ── Plate Factory: the slab ─────────────────────────────────────────────────────────────────────

function plateFactory(root: THREE.Group, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): void {
  const m = begin(root, p, rng, belts, filled, 17, SLAB.z, 1.6), { k, lit } = m, { l, d, h, z } = SLAB;
  const c = 3.2, foot: P2[] = [[-l / 2 + c, -d / 2], [l / 2 - c, -d / 2], [l / 2, -d / 2 + c], [l / 2, d / 2 - c], [l / 2 - c, d / 2], [-l / 2 + c, d / 2], [-l / 2, d / 2 - c], [-l / 2, -d / 2 + c]].map(([x, zz]) => ({ x: x!, z: zz! + z }));
  k.add(ICE, prism(foot, h, 1.1), { y: TOP - 0.3 });
  // The press inside: an anvil, the plate between, the ram above on two rods.
  const on = lit ? '#d4ffd8' : '#8ea4b8', edge = lit ? C.light : '#9db3c9';
  // Inside it a plate of light is pressed between two bars: the shape of what is made here.
  const pane: P2[] = [{ x: -7.6, z: -5.6 }, { x: 12.4, z: -5.6 }, { x: 7.6, z: 5.6 }, { x: -12.4, z: 5.6 }];
  k.add(GLOW, prism(pane, 0.8), { y: TOP + 5.0, z }, on);
  frame(k, pane.map(q => ({ x: q.x * 1.12, z: q.z * 1.12 + z })), TOP + 5.4, edge, 0.3);
  for (const sx of [-1, 1]) { k.box(SOLID, 1.6, 9.2, 13, { x: sx * 13.4, y: TOP + 0.6, z }, C.navy); k.box(GLOW, 0.5, 6.4, 0.5, { x: sx * 12.4, y: TOP + 2, z: z + 5.6 }, edge); k.box(GLOW, 0.5, 6.4, 0.5, { x: sx * 12.4, y: TOP + 2, z: z - 5.6 }, edge); }
  frame(k, foot, TOP + h - 0.1, edge, 0.42, 1.0);
  // Sockets on top; a line of light round the roof.
  seats(p).forEach((s, i) => socket(k, s.x, s.y, s.z, i < filled, s.scale));
  portals(k, belts, foot);
  // What makes this one different: crystals grown on a corner, a lower wing, a cap of snow.
  const v = variant % 3;
  if (v === 0) { spire(k, 2.4, 9, { x: -l / 2 + 1, y: TOP + 4, z: z - d / 2 + 1.5, roll: 0.35, pitch: -0.3 }, edge); spire(k, 1.6, 6, { x: -l / 2 + 4.5, y: TOP + 6, z: z - d / 2 - 0.2, roll: 0.1, pitch: -0.55 }, edge); }
  if (v === 1) for (const sx of [-1, 1]) spire(k, 2.0, 7.5, { x: sx * (l / 2 - 1.5), y: TOP + 5.5, z: z - d / 2 + 1, roll: sx * -0.5, pitch: -0.3 }, edge);
  if (v === 2) { k.add(SOLID, new THREE.SphereGeometry(1, 12, 6, 0, TAU, 0, Math.PI / 2).scale(7, 1.6, 4.2), { x: 5, y: TOP + h - 0.2, z: z - 6.6 }, C.frost); k.add(ICE, shard(1.8, 7), { x: l / 2 - 0.5, y: TOP + 5, z: z - d / 2 + 2, roll: -0.6, pitch: -0.2 }); }
  end(m, p.kind);
}

// ── Sphere Factory: the dome ────────────────────────────────────────────────────────────────────

function sphereFactory(root: THREE.Group, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): void {
  const m = begin(root, p, rng, belts, filled, 17.5, 0, 2.0), { k, lit } = m;
  const foot = ngon(16.6, 12, 0.5), edge = lit ? C.light : '#9db3c9';
  k.add(ICE, prism(foot, 5, 0.6), { y: TOP - 0.3 });
  frame(k, foot, TOP + 4.7, edge, 0.36, 0.8);
  // Three buttresses carry the sockets; a spire stands between each two.
  seats(p).forEach((s, i) => {
    k.add(ICE, prism(ngon(5.3, 6, 0.5), 8.9, 0.5), { x: s.x, y: TOP - 0.3, z: s.z, yaw: (i * TAU) / 3 });
    frame(k, ngon(5.3, 6, 0.5, s.x, s.z), TOP + 8.5, edge, 0.3, 0.6);
    socket(k, s.x, s.y, s.z, i < filled, s.scale);
  });
  const heights = ([[13, 9, 11], [9.5, 14, 8], [11, 8, 14.5]] as const)[variant % 3]!;
  heights.forEach((hh, i) => {
    const a = (i * TAU) / 3 + TAU / 6, q = polar(a, 16.0);
    spire(k, 2.7, hh, { x: q.x, y: TOP + 3.5, z: q.z, yaw: a, pitch: 0.2 }, edge);
    spire(k, 1.5, hh * 0.55, mul(move(q.x, TOP + 3.5, q.z), new M4().makeRotationY(a + 0.5), new M4().makeRotationX(0.5), move(2.2, 0, 0)), edge);
  });
  // The dome, and under it the pearl in its ring.
  const dy = TOP + 4.7;
  k.add(GLASS, new THREE.SphereGeometry(12.2, 28, 12, 0, TAU, 0, Math.PI / 2), { y: dy });
  k.add(SOLID, new THREE.TorusGeometry(12.2, 0.5, 6, 32).rotateX(Math.PI / 2), { y: dy + 0.2 }, C.silver);
  k.add(SOLID, new THREE.LatheGeometry([[3.4, 0], [1.2, 1.4], [1.0, 2.6], [1.9, 3.0]].map(([x, y]) => new THREE.Vector2(x, y)), 10), { y: dy }, C.steel);
  k.add(GLOW, new THREE.SphereGeometry(4.6, 22, 16), { y: dy + 7.6 }, lit ? '#d2fbd6' : '#8ea4b8');
  k.add(GLOW, new THREE.SphereGeometry(2.6, 14, 10), { x: -0.9, y: dy + 8.9, z: 1.5 }, lit ? '#ffffff' : '#a4b8ca');
  const orbit = new Kit();
  orbit.add(GLOW, new THREE.TorusGeometry(6.7, 0.2, 5, 36), undefined, lit ? C.light : '#93a7ba');
  orbit.add(GLOW, new THREE.SphereGeometry(0.75, 8, 6), { x: 6.7 }, lit ? '#ffffff' : '#93a7ba');
  const og = orbit.build('orbit');
  og.position.set(0, dy + 7.6, 0);
  og.rotation.set(1.15, 0, 0.3);
  for (const c of og.children) c.userData['shadow'] = false;
  const turn = new THREE.Group();
  turn.name = 'turn';
  turn.add(og);
  root.add(turn);
  portals(k, belts, foot);
  end(m, p.kind);
}

// ── Tesseract Factory: the spired hall ──────────────────────────────────────────────────────────

function tesseractFactory(root: THREE.Group, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): void {
  const m = begin(root, p, rng, belts, filled, 18, 0, 1.6, '#d6ffe0'), { k, lit } = m, on = lit ? '#c6ffd0' : C.dim;
  const foot = ngon(17, 12, 0.5);
  k.add(ICE, prism(foot, 4, 0.5), { y: TOP - 0.3 });
  k.add(ICE, prism(ngon(11.4, 6, 0.5), 9.4, 0.7), { y: TOP - 0.3 });
  // Lines of light along every step, lamps up the hall's corners.
  frame(k, foot, TOP + 3.7, on, 0.36, 0.7);
  frame(k, ngon(11.4, 6, 0.5), TOP + 9.1, on, 0.4, 0.7);
  for (const q of ngon(11.0, 6, 0.5)) k.add(GLOW, bar([q.x, TOP + 4, q.z], [q.x, TOP + 8.8, q.z], 0.3), undefined, on);
  // The case of glass, the thing itself turning inside it.
  const ty = TOP + 9.1;
  k.add(GLASSF, cyl(6.3, 11.4, 6.3, 6), { y: ty });
  k.add(ICE, cyl(6.5, 5.2, 0.01, 6), { y: ty + 11.4 });
  k.add(SOLID, cyl(6.9, 0.7, 6.9, 6), { y: ty - 0.1 }, C.silver);
  k.add(SOLID, cyl(6.7, 0.5, 6.7, 6), { y: ty + 11.2 }, C.silver);
  const spin = tesseractOfLight(7.4, on, lit ? '#ffffff' : '#a9bccb');
  spin.name = 'spin';
  spin.position.set(0, ty + 5.9, 0);
  spin.rotation.set(0.62, 0, 0.5);
  const holder = new THREE.Group();
  holder.add(spin);
  root.add(holder);
  // Sockets on the lower step; between them the great spires, a pair of lesser ones beside each.
  seats(p).forEach((s, i) => socket(k, s.x, s.y, s.z, i < filled, s.scale));
  const tall = ([[17, 13.5, 15.5], [14, 18, 12.5]] as const)[variant % 2]!;
  const tips: [number, number, number][] = [];
  tall.forEach((hh, i) => {
    const a = (i * TAU) / 3 + TAU / 6, q = polar(a, 14.2), lean = 0.14;
    spire(k, 3.1, hh, { x: q.x, y: TOP + 3.4, z: q.z, yaw: a, pitch: lean }, on);
    tips.push([q.x + Math.sin(a) * Math.sin(lean) * hh, TOP + 3.4 + Math.cos(lean) * hh, q.z + Math.cos(a) * Math.sin(lean) * hh]);
    for (const side of [-1, 1]) { const b = a + side * 0.42, w = polar(b, 15.2); spire(k, 1.7, hh * 0.5, { x: w.x, y: TOP + 3.4, z: w.z, yaw: b, pitch: 0.34 }, on); }
    // Lesser spires on the hall's roof, round the case.
    const u = polar(a + TAU / 6, 9.0);
    spire(k, 1.6, 6.5 + (i % 2) * 2, { x: u.x, y: ty - 0.2, z: u.z, yaw: a, pitch: 0.2 }, on);
    const u2 = polar(a, 9.2);
    spire(k, 1.9, 8.5 - (i % 2) * 2, { x: u2.x, y: ty - 0.2, z: u2.z, yaw: a, pitch: 0.16 }, on);
  });
  // Arcs of light from the spires' tips to the case.
  for (const tip of tips) { const a = Math.atan2(tip[0], tip[2]); k.add(GLOW, tube([tip, [tip[0] * 0.72, tip[1] + 2.6, tip[2] * 0.72], [Math.sin(a) * 5.6, ty + 11.6, Math.cos(a) * 5.6]], 0.17, 4, { segs: 10 }), undefined, on); }
  // Two rings turn about the case; a stone of light floats over it.
  const rings = new Kit();
  rings.add(GLOW, new THREE.TorusGeometry(9.6, 0.2, 5, 44).rotateX(Math.PI / 2).rotateZ(0.42), undefined, on);
  rings.add(GLOW, new THREE.TorusGeometry(8.4, 0.16, 5, 40).rotateX(Math.PI / 2).rotateZ(-0.6).rotateY(1.3), undefined, lit ? C.light : C.dim);
  const rg = rings.build('rings');
  rg.position.set(0, ty + 6.4, 0);
  const cap = new Kit();
  cap.add(GLOW, new THREE.OctahedronGeometry(1.7, 0).scale(0.75, 1.5, 0.75), undefined, lit ? '#fff3b8' : '#b8c6d4');
  const cg = cap.build('cap');
  cg.position.set(0, ty + 20.4, 0);
  for (const g of [rg, cg]) { for (const c of g.children) c.userData['shadow'] = false; const h = new THREE.Group(); h.add(g); root.add(h); }
  portals(k, belts, foot, '#e2fff0');
  end(m, p.kind);
}

// ── Power Plant: the horns ──────────────────────────────────────────────────────────────────────

function powerPlant(root: THREE.Group, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): void {
  const k = new Kit(), seed = Math.floor(rng() * 1e6), sc = scout(p, belts), lit = filled > 0, gold = lit ? C.gold : C.goldDim;
  const board = [{ x: 24, z: 9.5 }, { x: 23, z: -5 }, { x: -22, z: -7 }, { x: 0, z: 26 }].find(q => sc.free(q.x, q.z, 8) && inHex(q, 5)) ?? { x: 24, z: 9.5 };
  sc.flats.push({ ...board, r: 7 });
  const land = ground(root, p, belts, sc, seed, { lights: [{ x: 0, z: 0, r: 30, color: '#ffe9a0', power: lit ? 0.42 : 0.1 }], shade: [{ x: 0, z: 0, r: 17 }], drift: 0.9 });
  for (const port of p.ports) if (port.role === 'belt') stud(k, port);
  for (const s of p.stubs) { channel(k, s, { into: 1.4 }); gate(k, s, 1.0); }
  const foot = ngon(17, 12, 0.5);
  k.add(ICE, prism(foot, 2.4, 0.4), { y: TOP - 0.3 });
  frame(k, foot, TOP + 2.2, gold, 0.36, 0.8);
  k.add(ICE, new THREE.LatheGeometry([[8.4, 0], [7.4, 2.0], [4.4, 3.2], [0.01, 3.2]].map(([x, y]) => new THREE.Vector2(x, y)), 12), { y: TOP + 2.1 });
  k.add(GLOW, new THREE.TorusGeometry(7.6, 0.28, 5, 32).rotateX(Math.PI / 2), { y: TOP + 4.2 }, gold);
  k.add(GLOW, new THREE.TorusGeometry(4.4, 0.22, 5, 24).rotateX(Math.PI / 2), { y: TOP + 5.4 }, gold);
  // Three horns curl up round the ball of lightning.
  const tall = variant % 2 ? 1.12 : 1, tips: [number, number, number][] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i * TAU) / 3 + TAU / 6, at = (r: number, y: number): [number, number, number] => [Math.sin(a) * r, TOP + y * tall, Math.cos(a) * r];
    k.add(ICE, horn([at(14.0, 1.6), at(16.0, 7.5), at(14.2, 13.5), at(9.6, 18.2), at(6.4, 19.6)], 3.0, 0.5));
    k.add(GLOW, horn([at(14.0, 1.6), at(16.0, 7.5), at(14.2, 13.5), at(9.6, 18.2), at(6.4, 19.6)], 0.5, 0.2, 4), undefined, gold);
    tips.push(at(6.4, 19.6));
    const q = polar(a + 0.36, 15.6);
    k.add(ICE, shard(1.5, 5.5), { x: q.x, y: TOP + 1.8, z: q.z, yaw: a, pitch: 0.4 });
  }
  const oy = TOP + 13.2 * tall;
  k.add(GLOW, new THREE.SphereGeometry(4.3, 20, 14), { y: oy }, lit ? '#ffe25e' : '#a9a078');
  k.add(GLOW, new THREE.SphereGeometry(2.4, 12, 8), { y: oy + 0.6, x: -0.5, z: 1.0 }, lit ? '#fff7c8' : '#bdb48a');
  // Lightning from the ball to the horns: two sets, shown in turn.
  for (const set of [0, 1]) {
    const arcs = new Kit();
    tips.forEach((tip, i) => {
      const from: [number, number, number] = [tip[0] * 0.5, oy + 2.6, tip[2] * 0.5], pts: [number, number, number][] = [from];
      for (let j = 1; j < 4; j++) { const t = j / 4, w = ((j + i + set) % 2 ? 1 : -1) * 0.9; pts.push([from[0] + (tip[0] - from[0]) * t + w * Math.cos(i * 2.1), from[1] + (tip[1] - from[1]) * t + w * 0.6, from[2] + (tip[2] - from[2]) * t - w * Math.sin(i * 2.1)]); }
      pts.push(tip);
      for (let j = 1; j < pts.length; j++) arcs.add(GLOW, bar(pts[j - 1]!, pts[j]!, 0.26), undefined, lit ? '#fff6b0' : '#8f8a6a');
    });
    const ag = arcs.build(set ? 'arcsB' : 'arcsA');
    for (const c of ag.children) c.userData['shadow'] = false;
    ag.visible = set === 0;
    root.add(ag);
  }
  seats(p).forEach((s, i) => socket(k, s.x, s.y, s.z, i < filled, s.scale));
  portals(k, belts, foot, '#fff3c4');
  sign(k, 'boltPlus', board.x, TOP, board.z, 9.5);
  const g = k.build(p.kind);
  noShadow(g);
  root.add(g);
  void land;
}

// ── Mines: the mother lode in its pit ───────────────────────────────────────────────────────────

function mine(root: THREE.Group, p: PieceInfo, rng: Rng, belts: readonly PieceBelt[]): void {
  const k = new Kit(), n = Number(p.kind.slice(-1)), seed = Math.floor(rng() * 1e6), c0 = p.hexCentres[0]!, sc = scout(p, belts);
  const trackD = (x: number, z: number): number => { let dd = Infinity; for (const t of p.tracks) for (let i = 1; i < t.points.length; i++) { const a = t.points[i - 1]!, b = t.points[i]!, l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2, u = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / l2)); dd = Math.min(dd, Math.hypot(x - a.x - (b.x - a.x) * u, z - a.z - (b.z - a.z) * u)); } return dd; };
  for (const s of p.mineSlots) sc.flats.push({ x: s.x, z: s.z, r: 10 });
  // Tracks lie flat too.
  for (const t of p.tracks) for (let i = 0; i < t.points.length; i += 3) sc.flats.push({ x: t.points[i]!.x, z: t.points[i]!.z, r: 3.4 });
  const lights: Light[] = [{ x: c0.x, z: c0.z, r: 19, color: C.ore, power: 0.62 }];
  for (const t of p.tracks) for (let i = 0; i < t.points.length - 1; i += t.points.length > 2 ? 4 : 1) { const a = t.points[i]!, b = t.points[Math.min(t.points.length - 1, i + (t.points.length > 2 ? 4 : 1))]!; for (const u of t.points.length > 2 ? [0.5] : [0.3, 0.75]) lights.push({ x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, r: 6.5, color: C.ore, power: 0.2 }); }
  const land = ground(root, p, belts, sc, seed, { lights, pit: { x: c0.x, z: c0.z, r: 15.2, depth: 2.3, steps: 4 }, drift: 0.9 });
  // The lode: as many great crystals as the mine's number, lesser ones round them, ore on the steps.
  const lode = new Kit();
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU + 0.6, d = n === 1 ? 0 : 3.2; lode.add(GEM, shard(3.3 - n * 0.25, 15.5 - i * 1.6), { x: c0.x + Math.cos(a) * d, y: 0.4, z: c0.z + Math.sin(a) * d, yaw: a, roll: n === 1 ? 0.08 : 0.2, pitch: 0.06 }); }
  for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU + 0.2, d = 4.6 + (i % 3) * 0.9; lode.add(GEM, shard(1.5 + (i % 2) * 0.5, 5 + (i % 3) * 2.2), { x: c0.x + Math.cos(a) * d, y: 0.5, z: c0.z + Math.sin(a) * d, yaw: a, roll: 0.45, pitch: (i % 2 ? 0.3 : -0.3) }); }
  for (let i = 0; i < 12; i++) { const a = rng() * TAU, rr = 8.5 + rng() * 5.4, x = c0.x + Math.cos(a) * rr, z = c0.z + Math.sin(a) * rr; lode.add(GEM, shard(0.8 + rng() * 0.5, 2.4 + rng() * 2), { x, y: land.height(x, z) - 0.2, z, yaw: a, roll: (rng() - 0.5) * 0.9, pitch: (rng() - 0.5) * 0.9 }); }
  const lg = lode.build('lode');
  for (const c of lg.children) c.userData['shadow'] = false;
  root.add(lg);
  // The pit's steps, drawn in light.
  for (let j = 0; j < 4; j++) { const rr = 15.2 * (1 - Math.max(0, j - 0.35) / 4); k.add(GLOW, new THREE.TorusGeometry(rr, j === 0 ? 0.3 : 0.16, 4, 48).rotateX(Math.PI / 2), { x: c0.x, y: (j === 0 ? TOP : land.height(c0.x + rr - 0.5, c0.z)) + 0.2, z: c0.z }, j === 0 ? '#e2ffe6' : '#a8e6b0'); }
  // Ore runs out to the exits in channels of light.
  for (const t of p.tracks) {
    const b = pathBelt(t.points, TOP), long = t.points.length > 2, step = long ? 2.4 : b.length;
    k.add(SOLID, sweepBelt(b, [[-3.3, -0.2], [-3.3, 0.42], [3.3, 0.42], [3.3, -0.2]], { step, caps: true }), undefined, C.navy);
    k.add(GLOW, sweepBelt(b, [[-0.9, 0.4], [-0.9, 0.62], [0.9, 0.62], [0.9, 0.4]], { step, caps: true }), undefined, '#b6f5a8');
    for (const s of [-1, 1]) k.add(GLOW, sweepBelt(b, [[s * 3.0 - 0.2, 0.4], [s * 3.0 - 0.2, 0.6], [s * 3.0 + 0.2, 0.6], [s * 3.0 + 0.2, 0.4]], { step, caps: true }), undefined, C.light);
    const lumps = Math.max(2, Math.round(b.length / 10));
    for (let i = 0; i < lumps; i++) { const f = b.at(((i + 0.3 + rng() * 0.4) / lumps) * (b.length - 9) + 1.5); k.add(GEM, shard(0.9 + rng() * 0.3, 2.6 + rng()), { x: f.x + (rng() - 0.5) * 1.2, y: TOP + 0.3, z: f.z + (rng() - 0.5) * 1.2, yaw: rng() * 3, roll: (rng() - 0.5) * 0.8 }); }
    const e = b.at(b.length - 4.0);
    k.add(DECAL, SIGNS.quad('chevron', 5.0), { x: e.x, y: TOP + 0.66, z: e.z, yaw: Math.atan2(-e.tz, e.tx) });
  }
  // The two places a worker can be sent to: discs of dark glass with what they give shining in them.
  for (const s of p.mineSlots) {
    k.add(SOLID, cyl(9.4, 0.7, 9.4, 24), { x: s.x, y: TOP - 0.1, z: s.z }, C.navy);
    k.add(GLOW, new THREE.RingGeometry(8.6, 9.2, 32).rotateX(-Math.PI / 2), { x: s.x, y: TOP + 0.64, z: s.z }, s.what === 'resource' ? '#c8f7cf' : '#bfe6ff');
    const what: Sign = s.what === 'resource' ? (`${s.material ?? 'ore'}Plus` as Sign) : (`sq${s.squares ?? 2}` as Sign);
    k.add(DECAL, SIGNS.quad(what, 12.6), { x: s.x, y: TOP + 0.66, z: s.z });
  }
  // Which mine it is: as many standing stones as its number, each with its band of light.
  const camp = [{ x: 30, z: -20 }, { x: 28, z: 19 }, { x: 54, z: -17 }, { x: 54, z: 18 }].filter(q => trackD(q.x, q.z) > 8);
  const at = camp[0] ?? { x: 30, z: -20 };
  for (let i = 0; i < n; i++) {
    const x = at.x + (i - (n - 1) / 2) * 5.4, z = at.z + (i % 2) * 1.6, hh = 12 + (i % 2) * 3;
    k.add(ICE, prism(ngon(2.3, 6), hh, 0.5), { x, y: TOP - 0.3, z, yaw: i });
    k.add(GLOW, cyl(2.42, 0.7, 2.42, 6), { x, y: TOP + hh * 0.72, z, yaw: i }, '#c8f7cf');
  }
  const other = camp[1];
  if (other) cluster(k, other.x, other.z, TOP, 3.0, rng, 4);
  for (let i = 0; i < 5; i++) { const q = { x: 6 + rng() * 56, z: (rng() - 0.5) * 50 }; if (inHex(q, 8, 34.42) && trackD(q.x, q.z) > 6.5 && sc.flats.every(s => Math.hypot(s.x - q.x, s.z - q.z) > s.r + 2)) k.add(ICE, shard(0.8 + rng() * 0.7, 2.6 + rng() * 3), { x: q.x, y: land.height(q.x, q.z) - 0.3, z: q.z, yaw: rng() * 3, roll: (rng() - 0.5) * 0.5 }); }
  const g = k.build(p.kind);
  noShadow(g);
  root.add(g);
}

// ── All of them ─────────────────────────────────────────────────────────────────────────────────

export function buildPiece(p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  const root = new THREE.Group();
  root.name = p.kind;
  switch (p.kind) {
    case 'blank': blank(root, p, variant, rng, belts); break;
    case 'plateFact': plateFactory(root, p, variant, rng, belts, filled); break;
    case 'sphereFact': sphereFactory(root, p, variant, rng, belts, filled); break;
    case 'tesseractFact': tesseractFactory(root, p, variant, rng, belts, filled); break;
    case 'powerPlant': powerPlant(root, p, variant, rng, belts, filled); break;
    default: mine(root, p, rng, belts);
  }
  return root;
}

/** A ribbon rises in a low arc where it crosses an input or output channel. */
export function liftOverChannels(p: PieceInfo, belt: PieceBelt, s: number): number {
  if (p.stubs.length === 0) return 0;
  const f = belt.at(s), d = stubDistance(p, f.x, f.z);
  return d > 10 ? 0 : 2.3 * (1 - Math.min(1, Math.max(0, (d - 4.2) / 5.8)) ** 2);
}
void BELT; void box; void disc;
