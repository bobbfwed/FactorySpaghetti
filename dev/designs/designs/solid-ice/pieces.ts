// Frost Moon: the board pieces. Buildings are cut from faceted ice under snow, with glass where
// their works should show: two slabs pressing a sheet of light (Plate Factory), an observatory dome
// over a floating pearl (Sphere Factory), a cathedral of spires round a turning tesseract in a
// glass lantern (Tesseract Factory), horns of ice holding a ball of lightning (Power Plant).
// Belts run through them in lit bores and trenches, inside tubes of glass.

import * as THREE from 'three';
import { portalFrame, sweepBelt, tunnelMaterial, type Crossing } from '../../lib/solid';
import type { P2, PieceBelt, PieceInfo, Seat, Stub } from '../../lib/types';
import { Kit, TAU, bar, cyl, pathBelt, prism, tube } from '../_shared-D/kit';
import {
  C, DECAL, FROST, GLASS, GLOW, SIGNS, SOLID, TOP, bored, channel, ground, iced, inHex, ngon, noShadow, portals, roofLines, scout, shard, sign, socket,
  spire, stubDistance, stud, trench, tubes, type IceOptions, type Land, type Light, type Scout, type Sign,
} from './world';

type Rng = () => number;
const M4 = THREE.Matrix4;
const mul = (...m: THREE.Matrix4[]): THREE.Matrix4 => m.reduce((a, b) => a.clone().multiply(b));
const move = (x: number, y: number, z: number): THREE.Matrix4 => new M4().makeTranslation(x, y, z);
const polar = (a: number, r: number): P2 => ({ x: Math.sin(a) * r, z: Math.cos(a) * r });

/** Glass with flat faces, for cases with corners. */
const GLASSF = GLASS.clone();
GLASSF.flatShading = true;
GLASSF.name = 'glass';

// ── Where the Control Modules stand (the same for every variant) ────────────────────────────────

const SLAB = { z: 2.6, l: 32, d: 21, h: 11.2 };
const seat = (x: number, y: number, z: number, scale = 0.86): Seat => ({ x, y, z, scale, faces: 'fixed' });
export function seats(p: PieceInfo): Seat[] {
  switch (p.kind) {
    case 'plateFact': return [-10.2, 0, 10.2].map(x => seat(x, TOP + SLAB.h + 0.7, SLAB.z - 0.2));
    case 'sphereFact': return [0, 1, 2].map((i) => { const q = polar((i * TAU) / 3, 15.6); return seat(q.x, TOP + 9 + 0.7, q.z); });
    case 'tesseractFact': return [0, 1, 2].map((i) => { const q = polar((i * TAU) / 3, 9.3); return seat(q.x, TOP + 10.4 + 0.7, q.z, 0.74); });
    default: return [0, 1, 2].map((i) => { const q = polar((i * TAU) / 3, 12.6); return seat(q.x, TOP + 2.4 + 0.7, q.z); });
  }
}

// ── Shared ──────────────────────────────────────────────────────────────────────────────────────

type Plan = ((k: Kit) => void)[];
/** The signs beside the inputs and the output, and the bolts it costs to run: placed before the snow is made, so it lies flat under them. */
function signs(p: PieceInfo, land: Scout): Plan {
  const size = 8.8, plan: Plan = [];
  const place = (cands: P2[], what: Sign, s = size): void => {
    const studs = (q: P2): boolean => p.ports.every(o => o.role !== 'belt' || Math.hypot(o.hole.x + o.nx * 1.2 - q.x, o.hole.z + o.nz * 1.2 - q.z) > s * 0.7 + 2.6);
    const ok = (q: P2, m: number): boolean => land.free(q.x, q.z, m) && inHex(q, 6) && studs(q);
    const at = cands.find(q => ok(q, s * 0.7 + 4.6)) ?? cands.find(q => ok(q, 3.5)) ?? cands[0]!;
    land.flats.push({ x: at.x, z: at.z, r: s * 0.8 });
    plan.push(k => sign(k, what, at.x, TOP, at.z, s));
  };
  const beside = (st: Stub): P2[] => {
    const out: P2[] = [];
    for (const d of [st.length - 10.5, st.length - 13, st.length - 7, st.length - 4]) for (const side of [-1, 1]) for (const off of [11.6, 13.2, 15]) out.push({ x: st.start.x + st.dir.x * d + st.dir.z * side * off, z: st.start.z + st.dir.z * d - st.dir.x * side * off });
    return out;
  };
  const inputs = p.stubs.filter(s => s.kind === 'input'), output = p.stubs.find(s => s.kind === 'output');
  const want: Sign[] = p.kind === 'powerPlant' ? [] : p.kind === 'plateFact' ? ['ore'] : p.kind === 'sphereFact' ? ['ore', 'plate'] : ['ore', 'plate', 'sphere'];
  inputs.forEach((st, i) => { if (want[i]) place(beside(st), want[i]!); });
  if (output && p.recipe) place(beside(output), p.recipe.product);
  if (p.power > 0) {
    const n = p.power, w = n * 6.0 + 2.4;
    const rows: P2[] = [{ x: -14, z: 21 }, { x: 14, z: 21 }, { x: 0, z: 23.5 }, { x: 14, z: -22 }, { x: -4, z: -24 }, { x: -22, z: -8 }, { x: 22, z: -8 }, { x: -15.5, z: 22 }];
    const clearOfStuds = (q: P2): boolean => p.ports.every(o => o.role !== 'belt' || [-w / 2, 0, w / 2].every(dx => Math.hypot(o.hole.x + o.nx * 1.2 - q.x - dx, o.hole.z + o.nz * 1.2 - q.z) > 6.4));
    const ok = (q: P2, m: number): boolean => land.free(q.x, q.z, m) && land.free(q.x - w / 2, q.z, m - 2) && land.free(q.x + w / 2, q.z, m - 2) && inHex({ x: Math.abs(q.x) + w / 2, z: q.z }, 3.5) && clearOfStuds(q);
    const at = rows.find(q => ok(q, 6.6)) ?? rows.find(q => ok(q, 4)) ?? rows[0]!;
    for (const dx of [-w / 4, w / 4]) land.flats.push({ x: at.x + dx, z: at.z, r: w / 4 + 2.4 });
    plan.push((k) => {
      // A bar of frosted ice with the bolts let into it.
      const bar8: P2[] = [{ x: -w / 2 + 1.4, z: -4.5 }, { x: w / 2 - 1.4, z: -4.5 }, { x: w / 2, z: -2.6 }, { x: w / 2, z: 2.6 }, { x: w / 2 - 1.4, z: 4.5 }, { x: -w / 2 + 1.4, z: 4.5 }, { x: -w / 2, z: 2.6 }, { x: -w / 2, z: -2.6 }];
      k.add(FROST, iced(prism(bar8, 0.9, 0.25), { cap: false, base: '#7f9bd0', top: '#b9cdee' }), { x: at.x, y: TOP - 0.1, z: at.z });
      k.add(SOLID, prism(bar8.map(q => ({ x: q.x * 0.93, z: q.z * 0.86 })), 0.1), { x: at.x, y: TOP + 0.78, z: at.z }, C.plaque);
      for (let i = 0; i < n; i++) k.add(DECAL, SIGNS.quad('bolt', 7.6), { x: at.x + (i - (n - 1) / 2) * 6.0, y: TOP + 0.9, z: at.z });
    });
  }
  return plan;
}

/** An arch of light where a channel meets a building. */
function gate(k: Kit, s: Stub, at = 0): void {
  const c: Crossing = { s: 0, x: s.start.x + s.dir.x * (s.length + at), z: s.start.z + s.dir.z * (s.length + at), tx: s.dir.x, tz: s.dir.z, y: TOP, entering: true, side: 0 };
  k.add(GLOW, portalFrame(c, { width: 7.6, height: 4.6, bar: 0.6, depth: 1.0, round: true, foot: 0.3 }), undefined, s.kind === 'input' ? C.light : '#d9ffe0');
}

/** A line of light along the edges of a shape, at a height. */
function frame(k: Kit, poly: readonly P2[], y: number, color: string, w = 0.36, inset = 0, material: THREE.Material = GLOW): void {
  const c = { x: poly.reduce((s, q) => s + q.x, 0) / poly.length, z: poly.reduce((s, q) => s + q.z, 0) / poly.length };
  const at = (q: P2): [number, number, number] => { const d = Math.hypot(q.x - c.x, q.z - c.z) || 1; return [q.x - ((q.x - c.x) / d) * inset, y, q.z - ((q.z - c.z) / d) * inset]; };
  poly.forEach((q, i) => k.add(material, bar(at(q), at(poly[(i + 1) % poly.length]!), w), undefined, color));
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

/** A flat shape standing upright in the xy plane, `depth` thick about z = 0. */
function upright(pts: readonly (readonly [number, number])[], depth: number): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

/** A cube inside a cube, corner tied to corner, in light. */
export function tesseractOfLight(size: number, color: string, core: string): THREE.Group {
  const s = new Kit(), a = size / 2, b = size * 0.24, t = size * 0.065;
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
function cluster(k: Kit, x: number, z: number, y: number, size: number, rng: Rng, n = 4, o: IceOptions & { material?: THREE.Material } = {}): void {
  for (let i = 0; i < n; i++) {
    const a = rng() * TAU, d = i === 0 ? 0 : (0.5 + rng() * 0.6) * size, h = (i === 0 ? 1 : 0.4 + rng() * 0.45) * size * 2.3, r = (i === 0 ? 0.42 : 0.26 + rng() * 0.1) * size;
    spire(k, r, h, { x: x + Math.cos(a) * d, y: y - 0.3, z: z + Math.sin(a) * d, yaw: rng() * 3, roll: (rng() - 0.5) * (i === 0 ? 0.16 : 0.7), pitch: (rng() - 0.5) * (i === 0 ? 0.16 : 0.7) }, o);
  }
}
/** Snow blown up against something. */
function drift(k: Kit, land: Land, x: number, z: number, sx: number, sz: number, yaw = 0): void {
  if (!land.free(x, z, Math.max(sx, sz) + 3.4)) return;
  k.add(SOLID, new THREE.SphereGeometry(1, 10, 5, 0, TAU, 0, Math.PI / 2).scale(sx, Math.min(sx, sz) * 0.36, sz), { x, y: land.height(x, z) - 0.25, z, yaw }, '#c3cfe6');
}

interface Made { k: Kit; root: THREE.Group; land: Land; plan: Plan; lit: boolean; wall: ReturnType<typeof bored>; ice: IceOptions }
/** What every building begins with: signs planned, snow laid, studs and channels set. */
function begin(root: THREE.Group, p: PieceInfo, rng: Rng, belts: readonly PieceBelt[], filled: number, r: number, cz: number, into: number, light: string = '#bfe0ff'): Made {
  const k = new Kit(), seed = Math.floor(rng() * 1e6), sc = scout(p, belts), plan = signs(p, sc), lit = filled > 0;
  const lights: Light[] = [{ x: 0, z: cz, r: r + 7, color: light, power: lit ? 0.42 : 0.14 }];
  const land = ground(root, p, belts, sc, seed, { lights, drift: 0.9 });
  for (const port of p.ports) if (port.role === 'belt') stud(k, port);
  for (const s of p.stubs) { channel(k, s, { into }); gate(k, s, into - 0.4); }
  return { k, root, land, plan, lit, wall: bored(belts), ice: { lit } };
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
  const f = spot(11), g2 = spot(19), lights: Light[] = [], dark: { x: number; z: number; r: number }[] = [];
  const clear = (q: P2, r: number): boolean => sc.free(q.x, q.z, r + 4.6);
  // What lies under the snow here: a pool of light, a frozen pond, a rift.
  if (variant === 0) lights.push({ ...f, r: 11, color: C.vein, power: 0.5 });
  if (variant === 1) { sc.flats.push({ ...f, r: 8 }); dark.push({ ...f, r: 8.4 }); lights.push({ ...f, r: 6.5, color: '#bfeaff', power: 0.5 }); }
  if (variant === 4) { const a = rng() * TAU; for (let i = -3; i <= 3; i++) lights.push({ x: f.x * 0.4 + Math.cos(a) * i * 4.2 + Math.sin(i * 1.7) * 1.6, z: f.z * 0.4 + Math.sin(a) * i * 4.2 + Math.cos(i * 2.3) * 1.6, r: 3.8, color: '#d5fbff', power: 0.8 - Math.abs(i) * 0.1 }); }
  const land = ground(root, p, belts, sc, seed, { lights, dark });
  for (const port of p.ports) if (port.role === 'belt') stud(k, port);
  if (variant === 2 && clear(f, 5)) cluster(k, f.x, f.z, land.height(f.x, f.z), 3.8, rng, 5);
  if (variant === 3 && clear(f, 3.4)) {
    spire(k, 3.2, 13, { x: f.x, y: land.height(f.x, f.z) - 0.4, z: f.z, yaw: 0.4, roll: 0.07 }, { lit: true });
    spire(k, 1.6, 6, { x: f.x + 2.6, y: land.height(f.x, f.z) - 0.4, z: f.z + 1.2, yaw: 1, roll: -0.5 });
    k.add(GLOW, new THREE.OctahedronGeometry(1.0, 0).scale(0.7, 1.5, 0.7), { x: f.x + 0.4, y: TOP + 16.2, z: f.z }, C.light);
  }
  if (variant === 1 && clear(f, 4)) k.add(GLOW, new THREE.RingGeometry(7.5, 7.9, 28).rotateX(-Math.PI / 2), { x: f.x, y: TOP + 0.12, z: f.z }, '#7fa6d6');
  if (variant === 5) for (let i = 0; i < 3; i++) { const q = i === 0 ? g2 : { x: g2.x + (rng() - 0.5) * 14, z: g2.z + (rng() - 0.5) * 14 }; if (inHex(q, 9)) drift(k, land, q.x, q.z, 3.4 + rng() * 2, 2.6 + rng(), rng() * 3); }
  // Small crystals and drifts, wherever no belt runs.
  // One small crystal, where no belt runs: the snow stays calm.
  { const q = spot(24); if (clear(q, 2.4) && inHex(q, 10)) spire(k, 1.0 + rng() * 0.6, 3 + rng() * 2.4, { x: q.x, y: land.height(q.x, q.z) - 0.3, z: q.z, yaw: rng() * 3, roll: (rng() - 0.5) * 0.5 }); }
  const g = k.build('blank');
  noShadow(g);
  root.add(g);
}

// ── Plate Factory: two slabs and the sheet of light between them ────────────────────────────────

const oct = (l: number, d: number, c: number, z: number): P2[] => [[-l / 2 + c, -d / 2], [l / 2 - c, -d / 2], [l / 2, -d / 2 + c], [l / 2, d / 2 - c], [l / 2 - c, d / 2], [-l / 2 + c, d / 2], [-l / 2, d / 2 - c], [-l / 2, -d / 2 + c]].map(([x, zz]) => ({ x: x!, z: zz! + z }));
function plateFactory(root: THREE.Group, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): void {
  const m = begin(root, p, rng, belts, filled, 17, SLAB.z, 1.6), { k, lit, wall, land } = m, { l, d, h, z } = SLAB;
  const foot = oct(l, d, 3.2, z), on = lit ? '#dcffe4' : '#8fb2d6', edge = lit ? C.light : '#a6c0de';
  // The lower slab, the sheet of light it presses (the shape of a Plate, seen from above), the upper slab.
  k.add(wall.ice, iced(prism(foot, 4.6, 0.5), { ...m.ice, y0: 0, y1: h, seed: 2 }), { y: TOP - 0.3 });
  k.add(wall.glow, prism(oct(l - 0.9, d - 0.9, 3, z), 1.1), { y: TOP + 4.25 }, on);
  const upper = oct(l - 5.4, d - 5.0, 2.6, z);
  k.add(wall.ice, iced(prism(upper, 5.9, 0.6), { ...m.ice, y0: -5.3, y1: 5.9, seed: 5 }), { y: TOP + 5.3 });
  frame(k, upper, TOP + h - 0.05, edge, 0.4, 0.9);
  // Panes of light let into the long sides, cut on the slant like the Plate itself.
  for (const s of [-1, 1]) for (const x of [-9.5, 0, 9.5]) k.add(wall.glow, upright([[-2.6, 0], [1.4, 0], [2.6, 3.4], [-1.4, 3.4]], 0.3), mul(move(x * 0.86, TOP + 6.5, z + s * ((d - 5.0) / 2 + 0.05)), new M4().makeRotationY(s > 0 ? 0 : Math.PI)), on);
  seats(p).forEach((s, i) => socket(k, s.x, s.y, s.z, i < filled, s.scale));
  portals(k, belts, foot);
  tubes(k, belts, foot);
  roofLines(k, belts, upper, TOP + h + 0.06);

  // What makes this one different: crystals grown out of a corner, two pylons behind, one great crystal through the end.
  const v = variant % 3, back = z - d / 2;
  if (v === 0) { spire(k, 2.6, 11, { x: -l / 2 + 1.5, y: TOP + 2, z: back + 1.5, roll: 0.3, pitch: -0.28 }, { ...m.ice, material: wall.ice }); spire(k, 1.7, 7, { x: -l / 2 + 5, y: TOP + 4, z: back, roll: 0.1, pitch: -0.5 }, { ...m.ice, material: wall.ice }); }
  if (v === 1) for (const sx of [-1, 1]) {
    const x = sx * (l / 2 - 3.2), zz = back - 1.2;
    k.add(wall.ice, iced(prism(ngon(2.8, 6), 15.5, 0.4), { ...m.ice, y0: 0, y1: 22 }), { x, y: TOP - 0.3, z: zz });
    spire(k, 2.5, 6.5, { x, y: TOP + 15, z: zz }, { ...m.ice });
    k.add(GLOW, cyl(2.95, 0.6, 2.95, 6), { x, y: TOP + 11.5, z: zz }, edge);
  }
  if (v === 2) { spire(k, 4.2, 20, { x: l / 2 - 3, y: TOP - 0.5, z: back + 2.5, roll: -0.26, pitch: -0.1 }, { ...m.ice, material: wall.ice }); spire(k, 2.2, 9, { x: l / 2 - 8, y: TOP + 6, z: back + 1, roll: 0.2, pitch: -0.4 }, { ...m.ice }); spire(k, 1.8, 7, { x: l / 2 + 0.6, y: TOP - 0.3, z: back + 7, roll: -0.7 }, { ...m.ice, material: wall.ice }); }
  end(m, p.kind);
}

// ── Sphere Factory: the observatory ─────────────────────────────────────────────────────────────

function sphereFactory(root: THREE.Group, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): void {
  const m = begin(root, p, rng, belts, filled, 17.5, 0, 2.0), { k, lit, wall, land } = m, edge = lit ? C.light : '#a6c0de';
  const foot = ngon(16.6, 12, 0.5);
  k.add(wall.ice, iced(prism(foot, 5.4, 0.6), { ...m.ice, y0: 0, y1: 10, seed: 4 }), { y: TOP - 0.3 });
  k.add(wall.ice, iced(prism(ngon(13.6, 12, 0.5), 1.7, 0.3), { ...m.ice, y0: -5, y1: 5, seed: 7 }), { y: TOP + 5.0 });
  frame(k, foot, TOP + 5.0, edge, 0.34, 0.8);
  // Three buttresses carry the sockets.
  seats(p).forEach((s, i) => {
    k.add(wall.ice, iced(prism(ngon(5.3, 6, 0.5), 9.3, 0.5), { ...m.ice, y0: 0, y1: 11, seed: 9 + i }), { x: s.x, y: TOP - 0.3, z: s.z, yaw: (i * TAU) / 3 });
    socket(k, s.x, s.y, s.z, i < filled, s.scale);
  });
  // The dome: glass between ribs of silver, an eye of light at its crown; under it a floor of dark clear ice.
  const dy = TOP + 6.5, R = 12.3, sq = 0.84;
  k.add(wall.ice, iced(cyl(R - 0.5, 0.3, R - 0.5, 24), { cap: false, base: '#15214a', top: '#15214a' }), { y: dy - 0.05 });
  k.add(GLOW, new THREE.RingGeometry(5.6, 5.9, 24).rotateX(-Math.PI / 2), { y: dy + 0.3 }, lit ? '#9fd8c0' : '#5f7fa6');
  k.add(GLASS, new THREE.SphereGeometry(R - 0.1, 28, 12, 0, TAU, 0, Math.PI / 2).scale(1, sq, 1), { y: dy });
  k.add(SOLID, new THREE.TorusGeometry(R, 0.55, 6, 36).rotateX(Math.PI / 2), { y: dy + 0.1 }, C.silver);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.2, pts: [number, number, number][] = [];
    for (let j = 0; j <= 6; j++) { const t = (j / 6) * (Math.PI / 2 - 0.2); pts.push([Math.sin(a) * R * Math.cos(t), dy + R * sq * Math.sin(t), Math.cos(a) * R * Math.cos(t)]); }
    k.add(SOLID, tube(pts, 0.3, 4, { segs: 10 }), undefined, C.silver);
  }
  k.add(SOLID, new THREE.TorusGeometry(2.5, 0.45, 5, 16).rotateX(Math.PI / 2), { y: dy + R * sq - 0.25 }, C.silver);
  k.add(GLOW, new THREE.TorusGeometry(2.5, 0.2, 5, 16).rotateX(Math.PI / 2), { y: dy + R * sq + 0.2 }, edge);
  spire(k, 1.0, 4.4, { y: dy + R * sq - 0.2 }, { ...m.ice });
  // Under it the pearl on its stem, a ring turning round it.
  k.add(SOLID, new THREE.LatheGeometry([[3.4, 0], [1.2, 1.2], [0.9, 2.4], [1.8, 2.8]].map(([x, y]) => new THREE.Vector2(x, y)), 10), { y: dy }, C.steel);
  k.add(GLOW, new THREE.SphereGeometry(4.6, 22, 16), { y: dy + 6.6 }, lit ? '#c4f7cb' : '#93b4d8');
  k.add(GLOW, new THREE.SphereGeometry(2.5, 14, 10), { x: -0.9, y: dy + 7.8, z: 1.5 }, lit ? '#ffffff' : '#b4cbe6');
  const orbit = new Kit();
  orbit.add(GLOW, new THREE.TorusGeometry(6.8, 0.2, 5, 36), undefined, lit ? C.light : '#93a7ba');
  orbit.add(GLOW, new THREE.SphereGeometry(0.75, 8, 6), { x: 6.8 }, lit ? '#ffffff' : '#93a7ba');
  const og = orbit.build('orbit');
  og.position.set(0, dy + 6.6, 0);
  og.rotation.set(1.15, 0, 0.3);
  for (const c of og.children) c.userData['shadow'] = false;
  const turn = new THREE.Group();
  turn.name = 'turn';
  turn.add(og);
  root.add(turn);
  // What makes this one different: three spires; one tall needle; two hoops of an armillary over the dome.
  const v = variant % 3, at = (i: number): { a: number; q: P2 } => { const a = (i * TAU) / 3 + TAU / 6; return { a, q: polar(a, 16.0) }; };
  const heights = v === 0 ? [12.5, 9.5, 11] : v === 1 ? [22, 7, 7.5] : [7.5, 8.5, 7];
  heights.forEach((hh, i) => {
    const { a, q } = at(i);
    spire(k, hh > 15 ? 3.2 : 2.7, hh, { x: q.x, y: TOP + 3.2, z: q.z, yaw: a, pitch: hh > 15 ? 0.05 : 0.2 }, { ...m.ice, material: wall.ice });
  });
  if (v === 2) for (const yaw of [0.5, 0.5 + Math.PI / 2]) {
    k.add(SOLID, new THREE.TorusGeometry(14.6, 0.36, 5, 40, Math.PI), { y: dy - 0.6, yaw }, C.silver);
    k.add(GLOW, new THREE.TorusGeometry(14.6, 0.16, 4, 40, Math.PI).translate(0, 0.42, 0), { y: dy - 0.6, yaw }, edge);
  }
  portals(k, belts, foot);
  tubes(k, belts, foot);
  end(m, p.kind);
}

// ── Tesseract Factory: the cathedral ────────────────────────────────────────────────────────────

function tesseractFactory(root: THREE.Group, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): void {
  const m = begin(root, p, rng, belts, filled, 18, 0, 1.6, '#c9ffd9'), { k, lit, wall, land } = m, on = lit ? '#c6ffd0' : '#8fb2c8', edge = lit ? C.light : '#a6c0de';
  const foot = ngon(17, 12, 0.5), hall = ngon(12, 6, 0.5), v = variant % 2;
  // Three steps: the wide foot, the six-sided hall, the plinth of the lantern.
  k.add(wall.ice, iced(prism(foot, 4, 0.5), { ...m.ice, y0: 0, y1: 16, seed: 3 }), { y: TOP - 0.3 });
  k.add(wall.ice, iced(prism(hall, 10.7, 0.6), { ...m.ice, y0: 0, y1: 14, seed: 6 }), { y: TOP - 0.3 });
  k.add(FROST, iced(prism(ngon(8.2, 6, 0.5), 2.7, 0.4), { ...m.ice, y0: -6, y1: 3, seed: 8 }), { y: TOP + 10.2 });
  frame(k, foot, TOP + 3.7, on, 0.34, 0.7);
  frame(k, hall, TOP + 10.4, on, 0.4, 0.7);
  // Lancet windows in the hall's six walls; a buttress with its pinnacle at each of its corners.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU, r = 12 * Math.cos(Math.PI / 6) + 0.12;
    k.add(wall.glow, upright([[-1.3, 0], [1.3, 0], [1.3, 3.6], [0, 5.6], [-1.3, 3.6]], 0.3), mul(move(Math.cos(a) * r, TOP + 4.4, Math.sin(a) * r), new M4().makeRotationY(Math.PI / 2 - a)), on);
    const b = ((i + 0.5) / 6) * TAU, fly = mul(new M4().makeRotationY(-b));
    k.add(wall.ice, iced(upright([[11.6, 3.4], [16.9, 3.4], [16.9, 5.2], [12.8, 10.5], [11.6, 10.5]], 1.4), { ...m.ice, y0: 3, y1: 14, seed: 11 + i }), mul(move(0, TOP - 0.3, 0), fly));
    void fly;
  }
  // The lantern of glass, the thing itself turning inside it; a spire of ice for its roof.
  const ty = TOP + 12.7, th = 11.8;
  k.add(GLASSF, cyl(6.3, th, 6.3, 6), { y: ty });
  for (const q of ngon(6.4, 6, 0)) k.add(SOLID, cyl(0.34, th, 0.34, 4), { x: q.z, y: ty, z: q.x }, C.silver);
  k.add(SOLID, cyl(6.9, 0.7, 6.9, 6), { y: ty - 0.1 }, C.silver);
  k.add(SOLID, cyl(6.9, 0.7, 6.9, 6), { y: ty + th - 0.2 }, C.silver);
  k.add(GLOW, cyl(6.95, 0.25, 6.95, 6), { y: ty + th + 0.5 }, on);
  const apex = ty + th + (v ? 9 : 6.6);
  for (const q of ngon(6.5, 6, 0)) k.add(SOLID, bar([q.z, ty + th + 0.4, q.x], [0, apex, 0], 0.42), undefined, C.silver);
  spire(k, 1.5, 5, { y: apex - 2.2 }, { ...m.ice, lit: true });
  const spin = tesseractOfLight(7.6, on, lit ? '#ffffff' : '#b4c8d8');
  spin.name = 'spin';
  spin.position.set(0, ty + th / 2, 0);
  spin.rotation.set(0.62, 0, 0.5);
  const holder = new THREE.Group();
  holder.add(spin);
  root.add(holder);
  // A crown of slender spires on the hall's roof, round the lantern.
  const crown = v ? [9.5, 13.5, 11] : [13, 10, 11.5];
  for (let i = 0; i < 3; i++) { const q = polar((i * TAU) / 3 + TAU / 6, 9.6); spire(k, 1.7, crown[i]!, { x: q.x, y: TOP + 10.2, z: q.z, yaw: (i * TAU) / 3 + TAU / 6, pitch: 0.08 }, { ...m.ice }); }

  // Sockets on the lowest step; between them the great spires, a pair of lesser ones beside each.
  seats(p).forEach((s, i) => socket(k, s.x, s.y, s.z, i < filled, s.scale));
  const tall = v ? [24.5, 12.5, 15.5] : [18.5, 14.5, 16.5], tips: [number, number, number][] = [];
  tall.forEach((hh, i) => {
    const a = (i * TAU) / 3 + TAU / 6, q = polar(a, 14.4), lean = 0.13;
    spire(k, hh > 20 ? 4.0 : 3.2, hh, { x: q.x, y: TOP + 3.2, z: q.z, yaw: a, pitch: lean }, { ...m.ice, material: wall.ice });
    tips.push([q.x + Math.sin(a) * Math.sin(lean) * hh, TOP + 3.2 + Math.cos(lean) * hh, q.z + Math.cos(a) * Math.sin(lean) * hh]);
  });
  // Arcs of light from the great spires to the lantern's crown.
  for (const tip of tips) { const a = Math.atan2(tip[0], tip[2]), e: [number, number, number] = [Math.sin(a) * 6.4, ty + th + 0.4, Math.cos(a) * 6.4]; k.add(GLOW, tube([tip, [(tip[0] + e[0]) / 2, Math.max(tip[1], e[1]) + 2.4, (tip[2] + e[2]) / 2], e], 0.17, 4, { segs: 10 }), undefined, on); }
  // Two rings turn about the lantern; a stone of light floats over its spire.
  const rings = new Kit();
  rings.add(GLOW, new THREE.TorusGeometry(9.2, 0.2, 5, 44).rotateX(Math.PI / 2).rotateZ(0.42), undefined, on);
  rings.add(GLOW, new THREE.TorusGeometry(8.2, 0.16, 5, 40).rotateX(Math.PI / 2).rotateZ(-0.6).rotateY(1.3), undefined, edge);
  const rg = rings.build('rings');
  rg.position.set(0, ty + th / 2, 0);
  const cap = new Kit();
  cap.add(GLOW, new THREE.OctahedronGeometry(1.7, 0).scale(0.75, 1.5, 0.75), undefined, lit ? '#fff3b8' : '#b8c6d4');
  const cg = cap.build('cap');
  cg.position.set(0, ty + th + (v ? 9 : 6.6) + 3.6, 0);
  for (const g of [rg, cg]) { for (const c of g.children) c.userData['shadow'] = false; const h = new THREE.Group(); h.add(g); root.add(h); }
  portals(k, belts, foot, '#e2fff0');
  tubes(k, belts, foot);
  end(m, p.kind);
}

// ── Power Plant: the horns ──────────────────────────────────────────────────────────────────────

function powerPlant(root: THREE.Group, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): void {
  const k = new Kit(), seed = Math.floor(rng() * 1e6), sc = scout(p, belts), lit = filled > 0, gold = lit ? C.gold : C.goldDim, wall = bored(belts), ice: IceOptions = { lit };
  const board = [{ x: 24, z: 9.5 }, { x: 23, z: -5 }, { x: -22, z: -7 }, { x: 0, z: 26 }].find(q => sc.free(q.x, q.z, 8) && inHex(q, 6)) ?? { x: 24, z: 9.5 };
  sc.flats.push({ ...board, r: 7 });
  const land = ground(root, p, belts, sc, seed, { lights: [{ x: 0, z: 0, r: 25, color: '#ffe08a', power: lit ? 0.5 : 0.14 }], drift: 0.9 });
  for (const port of p.ports) if (port.role === 'belt') stud(k, port);
  for (const s of p.stubs) { channel(k, s, { into: 1.4 }); gate(k, s, 1.0); }
  const foot = ngon(17, 12, 0.5), v = variant % 2;
  k.add(wall.ice, iced(prism(foot, 2.4, 0.4), { ...ice, y0: 0, y1: 8 }), { y: TOP - 0.3 });
  frame(k, foot, TOP + 2.2, gold, 0.36, 0.8);
  k.add(wall.ice, iced(new THREE.LatheGeometry([[8.4, 0], [7.4, 2.0], [4.4, 3.2], [0.01, 3.2]].map(([x, y]) => new THREE.Vector2(x, y)), 12), { ...ice, y0: -3, y1: 5 }), { y: TOP + 2.1 });
  k.add(GLOW, new THREE.TorusGeometry(7.6, 0.28, 5, 32).rotateX(Math.PI / 2), { y: TOP + 4.2 }, gold);
  k.add(GLOW, new THREE.TorusGeometry(4.4, 0.22, 5, 24).rotateX(Math.PI / 2), { y: TOP + 5.5 }, gold);
  // Horns of ice round the ball of lightning: three that curl in over it, or a tall crown of six with a halo.
  const tips: [number, number, number][] = [], oy = TOP + (v ? 14.5 : 13.2), tipC = lit ? '#fff0b0' : '#c9dcf4';
  const n = v ? 6 : 3;
  for (let i = 0; i < n; i++) {
    const a = (i * TAU) / n + TAU / 6, at = (r: number, y: number): [number, number, number] => [Math.sin(a) * r, TOP + y, Math.cos(a) * r];
    const big = !v || i % 2 === 0;
    const path = v ? (big ? [at(13.6, 1.6), at(14.8, 8), at(13.4, 15), at(10.6, 21), at(9.4, 24)] : [at(13.6, 1.6), at(14.6, 5), at(13.6, 9), at(12, 12), at(11.4, 13.4)]) : [at(14.0, 1.6), at(16.0, 7.5), at(14.2, 13.5), at(9.6, 18.2), at(6.4, 19.6)];
    k.add(wall.ice, iced(horn(path, big ? 3.0 : 1.9, 0.45), { ...ice, cap: false, top: tipC, seed: 2 + i }));
    if (big) { tips.push(path[4]!); k.add(GLOW, new THREE.OctahedronGeometry(0.8, 0).scale(0.8, 1.5, 0.8), { x: path[4]![0], y: path[4]![1] + 0.6, z: path[4]![2] }, gold); }
  }
  if (v) k.add(GLOW, new THREE.TorusGeometry(8.4, 0.3, 5, 40).rotateX(Math.PI / 2), { y: oy + 0.4 }, gold);
  k.add(GLOW, new THREE.SphereGeometry(4.3, 20, 14), { y: oy }, lit ? '#ffe25e' : '#a39a6c');
  k.add(GLOW, new THREE.SphereGeometry(2.4, 12, 8), { y: oy + 0.6, x: -0.5, z: 1.0 }, lit ? '#fff7c8' : '#b9b086');
  // Lightning from the ball to the horns: two sets, shown in turn.
  for (const set of [0, 1]) {
    const arcs = new Kit();
    tips.forEach((tip, i) => {
      const from: [number, number, number] = [tip[0] * 0.42, oy + 2.4, tip[2] * 0.42], pts: [number, number, number][] = [from];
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
  tubes(k, belts, foot);
  sign(k, 'boltPlus', board.x, TOP, board.z, 9.5);
  const g = k.build(p.kind);
  noShadow(g);
  root.add(g);
}

// ── Mines: the lode in its pit ──────────────────────────────────────────────────────────────────

function mine(root: THREE.Group, p: PieceInfo, rng: Rng, belts: readonly PieceBelt[]): void {
  const k = new Kit(), n = Number(p.kind.slice(-1)), seed = Math.floor(rng() * 1e6), c0 = p.hexCentres[0]!, sc = scout(p, belts);
  const trackD = (x: number, z: number): number => { let dd = Infinity; for (const t of p.tracks) for (let i = 1; i < t.points.length; i++) { const a = t.points[i - 1]!, b = t.points[i]!, l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2, u = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / l2)); dd = Math.min(dd, Math.hypot(x - a.x - (b.x - a.x) * u, z - a.z - (b.z - a.z) * u)); } return dd; };
  for (const s of p.mineSlots) sc.flats.push({ x: s.x, z: s.z, r: 10 });
  for (const t of p.tracks) for (let i = 0; i < t.points.length; i += 3) sc.flats.push({ x: t.points[i]!.x, z: t.points[i]!.z, r: 4.4 });
  const green: IceOptions = { base: C.oreBase, top: C.oreTop, cap: false };
  const land = ground(root, p, belts, sc, seed, { lights: [{ x: c0.x, z: c0.z, r: 15, color: '#6fcf80', power: 0.4 }], pit: { x: c0.x, z: c0.z, r: 15.2, depth: 2.4, steps: 4 }, pitColor: '#1f3f45', drift: 0.9 });
  // The tracks, as paths: the pit's rim is cut where they leave it.
  const paths = p.tracks.map(t => pathBelt(t.points, TOP));
  const rim = tunnelMaterial(FROST, paths, { width: 7.6, openTop: true, inside: '#9fd4b0' });
  rim.name = 'ice';
  k.add(rim, iced(new THREE.LatheGeometry([[14.9, -0.3], [15.5, 1.7], [17.0, 1.9], [18.4, -0.3]].map(([x, y]) => new THREE.Vector2(x, y)), 30), { y0: -1, y1: 3, seed: 4 }), { x: c0.x, y: TOP, z: c0.z });
  // The lode: as many great crystals as the mine's number, lesser ones round them, ore on the steps.
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU + 0.6, d = n === 1 ? 0 : 3.2; spire(k, 3.4 - n * 0.25, 16 - i * 1.8, { x: c0.x + Math.cos(a) * d, y: 0.4, z: c0.z + Math.sin(a) * d, yaw: a, roll: n === 1 ? 0.08 : 0.2, pitch: 0.06 }, green); }
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.2, d = 4.8 + (i % 3) * 0.9; spire(k, 1.5 + (i % 2) * 0.5, 5 + (i % 3) * 2.2, { x: c0.x + Math.cos(a) * d, y: 0.5, z: c0.z + Math.sin(a) * d, yaw: a, roll: 0.45, pitch: (i % 2 ? 0.3 : -0.3) }, green); }
  for (let i = 0; i < 4; i++) { const a = rng() * TAU, rr = 8.5 + rng() * 5.2, x = c0.x + Math.cos(a) * rr, z = c0.z + Math.sin(a) * rr; spire(k, 0.8 + rng() * 0.5, 2.4 + rng() * 2, { x, y: land.height(x, z) - 0.2, z, yaw: a, roll: (rng() - 0.5) * 0.9, pitch: (rng() - 0.5) * 0.9 }, green); }
  // The pit's steps, in thin lines of light.
  for (let j = 1; j < 4; j++) { const rr = 15.2 * (1 - Math.max(0, j - 0.35) / 4); k.add(GLOW, new THREE.TorusGeometry(rr, 0.13, 4, 48).rotateX(Math.PI / 2), { x: c0.x, y: land.height(c0.x + rr - 0.5, c0.z) + 0.2, z: c0.z }, '#5fae78'); }
  // Ore goes out to the exits along trenches, their walls faintly lit.
  paths.forEach((b, ti) => {
    const long = p.tracks[ti]!.points.length > 2;
    trench(k, b, { step: long ? 2.4 : b.length, wall: '#7fc494' });
    const lumps = Math.max(1, Math.round(b.length / 16));
    for (let i = 0; i < lumps; i++) { const f = b.at(((i + 0.3 + rng() * 0.4) / lumps) * (b.length - 9) + 1.5); spire(k, 0.9 + rng() * 0.3, 2.4 + rng(), { x: f.x + (rng() - 0.5) * 1.6, y: TOP - 0.1, z: f.z + (rng() - 0.5) * 1.6, yaw: rng() * 3, roll: (rng() - 0.5) * 0.9 }, green); }
    const e = b.at(b.length - 4.0);
    k.add(DECAL, SIGNS.quad('chevronGreen', 5.0), { x: e.x, y: TOP + 0.12, z: e.z, yaw: Math.atan2(-e.tz, e.tx) });
  });
  // The two places a worker can be sent to: round tablets of frosted ice with what they give let into them in light.
  for (const s of p.mineSlots) {
    k.add(FROST, iced(cyl(9.6, 0.9, 9.2, 24), { cap: false, base: '#7f9bd0', top: '#b9cdee' }), { x: s.x, y: TOP - 0.1, z: s.z });
    k.add(SOLID, cyl(8.7, 0.1, 8.7, 24), { x: s.x, y: TOP + 0.78, z: s.z }, C.plaque);
    k.add(GLOW, new THREE.RingGeometry(8.5, 8.95, 32).rotateX(-Math.PI / 2), { x: s.x, y: TOP + 0.9, z: s.z }, s.what === 'resource' ? '#c8f7cf' : '#bfe6ff');
    const what: Sign = s.what === 'resource' ? (`${s.material ?? 'ore'}Plus` as Sign) : (`sq${s.squares ?? 2}` as Sign);
    k.add(DECAL, SIGNS.quad(what, 12.4), { x: s.x, y: TOP + 0.92, z: s.z });
  }
  // Which mine it is: as many standing stones as its number, each with its band of light.
  const camp = [{ x: 30, z: -20 }, { x: 28, z: 19 }, { x: 54, z: -17 }, { x: 54, z: 18 }].filter(q => trackD(q.x, q.z) > 8.5);
  const at = camp[0] ?? { x: 30, z: -20 };
  for (let i = 0; i < n; i++) {
    const x = at.x + (i - (n - 1) / 2) * 5.6, z = at.z + (i % 2) * 1.6, hh = 11 + (i % 2) * 3;
    k.add(FROST, iced(prism(ngon(2.4, 6), hh, 0.4), { y0: 0, y1: 18 }), { x, y: TOP - 0.3, z, yaw: i });
    spire(k, 2.1, 4.6, { x, y: TOP + hh - 0.6, z, yaw: i });
    k.add(GLOW, cyl(2.52, 0.6, 2.52, 6), { x, y: TOP + hh * 0.7, z, yaw: i }, '#c8f7cf');
  }
  const other = camp[1];
  if (other) cluster(k, other.x, other.z, TOP, 3.0, rng, 4);
  for (let i = 0; i < 2; i++) { const q = { x: 6 + rng() * 56, z: (rng() - 0.5) * 50 }; if (inHex(q, 8, 34.42) && trackD(q.x, q.z) > 7.5 && sc.flats.every(s => Math.hypot(s.x - q.x, s.z - q.z) > s.r + 2)) { if (i % 2) spire(k, 0.8 + rng() * 0.7, 2.6 + rng() * 3, { x: q.x, y: land.height(q.x, q.z) - 0.3, z: q.z, yaw: rng() * 3, roll: (rng() - 0.5) * 0.5 }); else drift(k, land, q.x, q.z, 3 + rng() * 1.5, 2.2 + rng(), rng() * 3); } }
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
  return d > 10 ? 0 : 2.4 * (1 - Math.min(1, Math.max(0, (d - 4.2) / 5.8)) ** 2);
}
void sweepBelt; void shard;
