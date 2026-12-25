// One-Eyed Tom's Landing: the board pieces. Every building is something Tom threw at the asteroid:
// a container (Plate Factory), a capsule (Sphere Factory), a rocket stood on its tail (Tesseract
// Factory), a satellite (Power Plant), and the drill ship that started each mine.

import * as THREE from 'three';
import { placed } from '../../lib/solid';
import { FACE_VIEWER, type P2, type PieceBelt, type PieceInfo, type Seat, type Stub } from '../../lib/types';
import { Kit, TAU, bar, box, cyl, disc, faceted, lathe, pathBelt, prism, stroke, tube, wobble } from '../_shared-D/kit';
import { sweepBelt } from '../../lib/solid';
import {
  C, CLOTH, DECAL, HOLE, INK, LAMP, PAINT, SIGNS, TOP, chute, clothProfile, conveyorFrame, craterInk, dock, drape, ground, hatch, inHex, prop, punched, raggedHoles, rock, roofMarks,
  scout, seatMatrix, seatOn, sign, smoke, stubDistance, type Bowl, type Land, type Scout, type Sign,
} from './world';

type Rng = () => number;
const M4 = THREE.Matrix4;
const mul = (...m: THREE.Matrix4[]): THREE.Matrix4 => m.reduce((a, b) => a.clone().multiply(b));
const move = (x: number, y: number, z: number): THREE.Matrix4 => new M4().makeTranslation(x, y, z);
const circle = (r: number, n = 16, cx = 0, cz = 0): P2[] => Array.from({ length: n }, (_, i) => ({ x: cx + Math.cos((i / n) * TAU) * r, z: cz + Math.sin((i / n) * TAU) * r }));

// ── Where the bodies stand (the same for every variant: the Control Module seats depend on it) ───

const PLATE = { m: placed({ x: 0, y: 2.0, z: 2.6, yaw: 0.04, pitch: 0.045, roll: -0.04 }), l: 32, h: 12, d: 21 };
const CAPSULE = { m: placed({ x: 0, y: 1.9, z: 0, yaw: 0.3, pitch: 0.06, roll: 0.05 }), r: 16.5 };
const ROCKET = { m: placed({ x: 0, y: 2.0, z: 0, yaw: 0.4, pitch: 0.03, roll: -0.03 }), r: 7.3, h: 21, shed: 16.3, shedH: 7.2, at: [-4.8, -3.6] as const, deck: { x: 6.6, y: 13.4, z: 5.4, r: 9.2 } };
/** The works round the rocket's foot: a shack of eight uneven sides. */
const SHED: P2[] = [17.4, 15.6, 17.0, 15.9, 17.6, 15.5, 16.8, 16.2].map((q, i) => ({ x: Math.sin((i / 8) * TAU + 0.2) * q, z: Math.cos((i / 8) * TAU + 0.2) * q }));
const inShed = (x: number, z: number, margin = 0): boolean => SHED.every((a, i) => { const b = SHED[(i + 1) % 8]!, l = Math.hypot(b.x - a.x, b.z - a.z); return ((b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x)) / l < -margin; });
const DESK = { m: placed({ x: 0, y: 11.2, z: 6.5, yaw: -0.04, roll: 0.03 }), l: 31, d: 10 };
const flank = (i: number): { x: number; y: number; z: number; axis: [number, number, number] } => {
  const a = (i * TAU) / 3, t = 0.55;
  return { x: Math.sin(a) * 10.0, y: 11.0, z: Math.cos(a) * 10.0, axis: [Math.sin(a) * Math.sin(t), Math.cos(t), Math.cos(a) * Math.sin(t)] };
};

export function seats(p: PieceInfo): Seat[] {
  switch (p.kind) {
    case 'plateFact': return [-10.3, 0, 10.3].map(x => seatOn(PLATE.m, x, PLATE.h + 0.7, 2.6, [0, 1, 0], 0.82));
    case 'sphereFact': return [0, 1, 2].map((i) => { const f = flank(i); return seatOn(CAPSULE.m, f.x, f.y, f.z, f.axis, 0.8); });
    case 'tesseractFact': return [0, 1, 2].map((i) => { const a = (i * TAU) / 3; const D = ROCKET.deck; return seatOn(ROCKET.m, D.x + Math.sin(a + 0.6) * 5.0, D.y + 1.3, D.z + Math.cos(a + 0.6) * 5.0, [0, 1, 0], 0.74); });
    default: return [-9.9, 0, 9.9].map(x => seatOn(DESK.m, x, 1.3, 0, [0, 1, 0], 0.8));
  }
}

// ── Small things ────────────────────────────────────────────────────────────────────────────────

/** Give every face of a shape its own colour, from where its middle is. */
function tintBy(g0: THREE.BufferGeometry, f: (x: number, y: number, z: number) => THREE.ColorRepresentation): THREE.BufferGeometry {
  const g = g0.index ? g0.toNonIndexed() : g0, p = g.getAttribute('position'), a = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    c.set(f((p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3));
    for (let j = 0; j < 3; j++) a.set([c.r, c.g, c.b], (i + j) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** Parachute silk lying where it fell, striped, with its cords. */
function parachute(k: Kit, land: Land, x: number, z: number, r: number, yaw: number, to?: readonly [number, number, number]): void {
  const g = wobble(new THREE.SphereGeometry(r, 12, 5, 0, TAU, 0, Math.PI / 2), r * 0.09, 5).scale(1, 0.34, 0.78);
  k.add(PAINT, tintBy(g, (px, _y, pz) => (Math.floor(((Math.atan2(pz, px) + Math.PI) / TAU) * 8) % 2 ? C.cream : C.mustard)), { x, y: land.height(x, z) - 0.1, z, yaw }, undefined, { ink: 0.4 });
  if (to) for (const s of [-0.7, 0, 0.7]) {
    const ex = x + Math.cos(-yaw + s) * r * 0.9 * (to[0] > x ? 1 : -1), ez = z + Math.sin(-yaw + s) * r * 0.6;
    k.add(PAINT, tube([[ex, TOP + 0.4, ez], [(ex + to[0]) / 2, (TOP + to[1]) / 2 - 1.2, (ez + to[2]) / 2], to], 0.16, 4, { segs: 6 }), undefined, C.rope, { ink: false });
  }
}

function tyre(k: Kit, x: number, y: number, z: number, r: number, at: { yaw?: number; pitch?: number } = {}): void {
  const m = mul(placed({ x, y, z, yaw: at.yaw ?? 0, pitch: at.pitch ?? 0 }));
  k.add(PAINT, new THREE.TorusGeometry(r, r * 0.42, 6, 12).rotateX(Math.PI / 2), m, C.charcoal, { ink: 0.35 });
  k.add(PAINT, cyl(r * 0.6, r * 0.3, r * 0.6, 10).translate(0, -r * 0.15, 0), m, C.bone, { ink: false });
}

function crate(k: Kit, x: number, y: number, z: number, s: number, yaw: number, color: string = C.wood, tilt = 0): void {
  const m = placed({ x, y, z, yaw, roll: tilt });
  k.add(PAINT, box(s, s * 0.8, s), m, color, { ink: 0.38 });
  for (const e of [-1, 1]) k.add(PAINT, box(s + 0.3, 0.5, 0.8), mul(m, move(0, s * 0.8 - 0.25, e * (s / 2 - 0.4))), C.woodDark, { ink: false });
  k.add(PAINT, bar([-s / 2 + 0.3, 0.3, s / 2 + 0.06], [s / 2 - 0.3, s * 0.8 - 0.3, s / 2 + 0.06], 0.7, 0.2), m, C.woodDark, { ink: false });
}

function flag(k: Kit, x: number, y: number, z: number, h: number, n = 1, lean = 0.12): void {
  const tip: [number, number, number] = [x + h * lean, y + h, z];
  k.add(PAINT, bar([x, y - 0.5, z], tip, 0.6), undefined, C.woodDark, { ink: 0.3 });
  for (let i = 0; i < n; i++) {
    const t = 1 - (i * 3.6) / h - 0.04, bx = x + h * lean * t, by = y + h * t;
    k.add(PAINT, prism([{ x: 0, z: 0 }, { x: 5.6, z: 1.3 }, { x: 0, z: 2.9 }], 0.3), mul(move(bx + 0.2, by - 2.9, z - 0.15), new M4().makeRotationX(Math.PI / 2)), C.mustard, { ink: 0.3 });
  }
}

/** A pipe through points, with a flange at each end. */
function pipe(k: Kit, pts: readonly (readonly [number, number, number])[], r = 0.95, color: string = C.steel): void {
  k.add(PAINT, tube(pts, r, 7, { segs: Math.max(6, pts.length * 4) }), undefined, color, { ink: 0.34 });
}

/** A funnel that takes what a chute brings, at the chute's inner end. */
function hopper(k: Kit, s: Stub, lift = 0): [number, number, number] {
  const x = s.start.x + s.dir.x * (s.length - 1.6), z = s.start.z + s.dir.z * (s.length - 1.6), y = TOP + 3.0 + lift;
  k.add(PAINT, cyl(1.7, 3.4, 3.9, 10), { x, y, z }, C.mustard, { ink: 0.4 });
  k.add(PAINT, disc(3.3, 10), { x, y: y + 3.42, z }, C.ink, { ink: false });
  return [x, y + 1.4, z];
}

/** Where a thing can go: the first of the places that no belt and no chute runs over. */
function pick<T extends { x: number; z: number }>(land: Scout, places: readonly T[], margin = 7, r = 0): T | null {
  const q = places.find(c => land.free(c.x, c.z, margin) && inHex(c, 4)) ?? null;
  if (q && r > 0) land.flats.push({ x: q.x, z: q.z, r });
  return q;
}

/** The symbols beside the inputs and the output, and the bolts it costs to run. */
type Plan = ((k: Kit) => void)[];
function signs(p: PieceInfo, land: Scout): Plan {
  const size = 9.2, plan: Plan = [];
  const place = (cands: P2[], what: Sign, s = size, board: string | null = C.woodLight): void => {
    const ok = (q: P2, m: number): boolean => land.free(q.x, q.z, m) && inHex(q, 5.5);
    const at = cands.find(q => ok(q, s * 0.6 + 4.6)) ?? cands.find(q => ok(q, 3.5)) ?? cands[0]!;
    land.flats.push({ x: at.x, z: at.z, r: s * 0.75 });
    plan.push(k => sign(k, what, at.x, TOP, at.z, s, 0, board));
  };
  const beside = (st: Stub): P2[] => {
    const out: P2[] = [];
    for (const d of [st.length - 10.5, st.length - 13, st.length - 7]) for (const side of [-1, 1]) for (const off of [10.6, 12.4]) out.push({ x: st.start.x + st.dir.x * d + st.dir.z * side * off, z: st.start.z + st.dir.z * d - st.dir.x * side * off });
    return out;
  };
  const inputs = p.stubs.filter(s => s.kind === 'input'), output = p.stubs.find(s => s.kind === 'output');
  const want: Sign[] = p.kind === 'powerPlant' ? [] : p.kind === 'plateFact' ? ['ore'] : p.kind === 'sphereFact' ? ['ore', 'plate'] : ['ore', 'plate', 'sphere'];
  inputs.forEach((st, i) => { if (want[i]) place(beside(st), want[i]!); });
  if (output && p.recipe) place(beside(output), p.recipe.product);
  // Bolts: in a row on one plank, in front of the building or behind it.
  if (p.power > 0) {
    const n = p.power, w = n * 6.4 + 1.4;
    const rows: P2[] = [{ x: -15.5, z: 19 }, { x: 15.5, z: 19 }, { x: 14, z: -20 }, { x: -6, z: -22 }, { x: 0, z: 26 }, { x: -20, z: -8 }, { x: 20, z: -8 }];
    const ok = (q: P2, m: number): boolean => land.free(q.x, q.z, m) && land.free(q.x - w / 2, q.z, m - 2) && land.free(q.x + w / 2, q.z, m - 2) && inHex({ x: Math.abs(q.x) + w / 2, z: q.z }, 3.5);
    const at = rows.find(q => ok(q, 6.6)) ?? rows.find(q => ok(q, 4)) ?? rows[0]!;
    for (const dx of [-w / 4, w / 4]) land.flats.push({ x: at.x + dx, z: at.z, r: w / 4 + 2.2 });
    plan.push((k) => {
      k.box(PAINT, w, 0.5, 8.6, { x: at.x, y: TOP - 0.02, z: at.z }, C.charcoal, { ink: 0.32 });
      for (let i = 0; i < n; i++) k.add(DECAL, SIGNS.quad('bolt', 8.0), { x: at.x + (i - (n - 1) / 2) * 6.4, y: TOP + 0.55, z: at.z }, undefined, { ink: false });
    });
  }
  return plan;
}

/** A round window: lit once somebody runs the place. */
function porthole(k: Kit, m: THREE.Matrix4, r: number, lit: boolean, wall: THREE.Material = PAINT): void {
  k.add(wall, cyl(r + 0.7, 0.7, r + 0.7, 12), m, C.charcoal, { ink: false });
  k.add(lit ? LAMP : PAINT, disc(r, 12), mul(m, move(0, 0.74, 0)), lit ? C.lamp : C.night, { ink: false });
}

// ── Blank ───────────────────────────────────────────────────────────────────────────────────────

function blank(k: Kit, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[]): void {
  const seed = Math.floor(rng() * 1e6), bowls: Bowl[] = [];
  const spot = (rMax: number): P2 => { const a = rng() * TAU, r = Math.sqrt(rng()) * rMax; return { x: Math.cos(a) * r, z: Math.sin(a) * r }; };
  const big = variant === 1 ? { ...spot(8), r: 9.5 } : null;
  if (big) bowls.push({ ...big, depth: 1.1, rim: 0.9 });
  const lets = variant === 1 ? 1 : variant === 0 ? 3 : 2;
  for (let i = 0; i < lets; i++) { const q = spot(21), r = 2.6 + rng() * 2.6; if (!big || Math.hypot(q.x - big.x, q.z - big.z) > big.r + r + 3) bowls.push({ ...q, r, depth: 0.7, rim: 0.5 }); }
  const land = ground(k, p, scout(p, belts), seed, bowls);
  for (const b of bowls) if (b.r > 6 || land.free(b.x, b.z, b.r + 4.6)) craterInk(k, land, b, rng, { cracks: b.r > 6 ? 5 : 1 });
  for (const port of p.ports) if (port.role === 'belt') dock(k, port);
  const clear = (q: P2, r: number): boolean => land.free(q.x, q.z, r + 5) && bowls.every(b => Math.hypot(b.x - q.x, b.z - q.z) > b.r + r);
  // The find of this piece.
  const f = spot(13), yaw = rng() * TAU, y = TOP;
  if (variant === 0 && clear(f, 5)) {
    // The cross Tom was aiming at. He missed.
    k.add(DECAL, SIGNS.quad('cross', 10.5), { x: f.x, y: land.height(f.x, f.z) + 0.2, z: f.z, yaw }, undefined, { ink: false });
  } else if (variant === 2 && clear(f, 4)) {
    tyre(k, f.x, y + 1.0, f.z, 2.6, { yaw, pitch: 0.25 });
    k.box(PAINT, 9, 0.5, 1.8, { x: f.x + 4, y, z: f.z + 3.4, yaw: yaw + 0.5 }, C.wood, { ink: 0.3 });
    k.cyl(PAINT, 0.5, 0.5, { x: f.x - 3.5, y, z: f.z - 2.5 }, C.steel, { ink: 0.25, sides: 6 });
  } else if (variant === 3 && clear(f, 7)) {
    parachute(k, land, f.x, f.z, 6.4, yaw);
    rock(k, f.x + 5.2, y, f.z + 2.2, 1.3, 3); rock(k, f.x - 4.6, y, f.z - 3, 1.1, 8);
  } else if (variant === 4 && clear(f, 5)) {
    crate(k, f.x, y - 0.6, f.z, 6, yaw, C.wood, 0.2);
    for (let i = 0; i < 3; i++) k.cyl(PAINT, 0.9, 2.2, { x: f.x + 4.5 + i * 1.6, y: y + 0.9, z: f.z + 3 - i * 2.2, yaw: i, roll: Math.PI / 2 }, i === 1 ? C.mustard : C.steelLight, { ink: 0.3, sides: 8 });
  } else if (variant === 5 && clear(f, 3)) {
    flag(k, f.x, y, f.z, 11, 1);
    for (let i = 0; i < 4; i++) k.add(PAINT, disc(0.75, 8).scale(1, 1, 1.5), { x: f.x + 3 + i * 2.4, y: land.height(f.x + 3 + i * 2.4, f.z + 3) + 0.15, z: f.z + 3 + (i % 2) * 1.3, yaw: 0.4 }, C.scorch, { ink: false });
  }
  // Stones, wherever no belt runs.
  for (let i = 0; i < 2; i++) { const q = spot(27); if (clear(q, 1.6) && inHex(q, 9)) rock(k, q.x, land.height(q.x, q.z), q.z, 0.8 + rng() * 1.0, i + seed, i % 2 ? C.lilac : C.sandDark); }
}

// ── Plate Factory: the container ────────────────────────────────────────────────────────────────

function plateFactory(k: Kit, root: THREE.Group, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): void {
  const seed = Math.floor(rng() * 1e6), { m, l, h, d } = PLATE, lit = filled > 0;
  const bowl: Bowl = { x: 0, z: 2.6, r: 23.5, depth: 0.9, rim: 0.9 };
  const sc = scout(p, belts), plan = signs(p, sc), land = ground(k, p, sc, seed, [bowl]);
  craterInk(k, land, bowl, rng, { cracks: 3 });
  for (const port of p.ports) if (port.role === 'belt') dock(k, port);
  for (const s of p.stubs) chute(k, s, { into: 1.4 });
  const cut = punched(belts), wall = { inkMat: cut.ink, ink: 0.55 };
  const [body, trim] = ([[C.steel, C.charcoal], [C.rust, C.rustDark], [C.olive, '#565a44']] as const)[variant % 3]!;
  k.add(cut.wall, box(l, h, d), m, body, wall);
  // Corrugated sides, corner posts, a roof frame.
  for (const s of [-1, 1]) for (let i = 0; i < 10; i++) k.add(cut.wall, box(1.1, h - 1.8, 0.5), mul(m, move(-13.9 + i * 3.09, 0.9, s * (d / 2 + 0.2))), trim, { ink: false });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add(cut.wall, box(1.4, h, 1.4), mul(m, move(sx * (l / 2 - 0.3), 0, sz * (d / 2 - 0.3))), trim, wall);
  k.add(PAINT, box(l + 0.9, 1.0, d + 0.9), mul(m, move(0, h - 0.6, 0)), trim, { ink: 0.55 });
  k.add(PAINT, box(l - 1.2, 0.3, d - 1.2), mul(m, move(0, h + 0.3, 0)), body, { ink: false });
  // The doors at both ends: one takes the Ore in, one lets the Plates out.
  for (const s of p.stubs) {
    const sx = s.kind === 'input' ? -1 : 1, lz = s.start.z - 2.6;
    k.add(PAINT, box(0.5, 6.0, 7.8), mul(m, move(sx * (l / 2 + 0.1), 1.0, lz)), C.ink, { ink: false });
    k.add(PAINT, box(0.5, 5.2, 9.0), mul(m, move(sx * (l / 2 + 1.7), 6.0, lz), new M4().makeRotationZ(sx * 1.05)), C.mustard, { ink: 0.4 });
    for (const e of [-1, 1]) k.add(PAINT, box(0.6, 0.3, 1.0), mul(m, move(sx * (l / 2 + 1.7), 6.0, lz + e * 2.2), new M4().makeRotationZ(sx * 1.05), move(0, 5.2, 0)), C.coal, { ink: false });
  }
  // A stove pipe; smoke when somebody runs the place.
  const px = -12.6, pz = -7.2;
  k.add(PAINT, cyl(1.7, 5.0, 1.7, 10), mul(m, move(px, h, pz)), C.charcoal, { ink: 0.4 });
  k.add(PAINT, cyl(2.6, 1.2, 0.7, 10), mul(m, move(px, h + 5.3, pz)), C.charcoal, { ink: 0.4 });
  k.add(PAINT, cyl(2.1, 0.55, 2.1, 10), mul(m, move(px, h + 4.7, pz)), C.mustard, { ink: false });
  if (lit) { const q = new THREE.Vector3(px, h + 6.9, pz).applyMatrix4(m); root.add(smoke(q.x, q.y, q.z, 0.86)); }
  // A vent box with a window on the roof's back edge.
  k.add(PAINT, box(8, 2.4, 3.6), mul(m, move(6.5, h + 0.3, -7.6)), trim, { ink: 0.4 });
  k.add(lit ? LAMP : PAINT, box(6.4, 1.3, 0.2), mul(m, move(6.5, h + 0.85, -5.7)), lit ? C.lamp : C.night, { ink: false });
  seats(p).forEach((s, i) => hatch(k, seatMatrix(s as Required<Seat>), i >= filled));
  const foot = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => { const q = new THREE.Vector3(sx! * l / 2, 0, sz! * d / 2).applyMatrix4(m); return { x: q.x, z: q.z }; });
  raggedHoles(k, belts, foot, rng, { color: variant % 3 === 1 ? C.bone : C.steelLight });
  roofMarks(k, belts, foot, drape(m, (x, z) => (Math.abs(x) < l / 2 - 0.4 && Math.abs(z) < d / 2 - 0.4 ? h + 0.62 : null), TOP + h));
  // What makes this one different.
  if (variant % 3 === 1) {
    const q = pick(land, [{ x: 22, z: -13 }, { x: -22, z: -13 }, { x: 15, z: 23 }], 8);
    if (q) parachute(k, land, q.x, q.z, 5.6, 0.6, [Math.sign(q.x) * 15, 14, q.z < 0 ? -6.5 : 11.5]);
    for (const [x, y] of [[-6, 3.4], [5.5, 6.0]] as const) k.add(cut.wall, box(4.8, 3.8, 0.4), mul(m, move(x, y, d / 2 + 0.35)), C.bone, { ink: false });
  } else if (variant % 3 === 2) {
    const q = pick(land, [{ x: -22, z: -14 }, { x: 22, z: -14 }, { x: -19, z: 22 }], 7);
    if (q) { crate(k, q.x, TOP - 0.4, q.z, 5, 0.5, C.wood, 0.12); crate(k, q.x + 3.6, TOP - 0.2, q.z + 3.4, 3.6, 1.2, C.woodLight); }
  } else {
    const q = pick(land, [{ x: 22, z: -13 }, { x: -22, z: -13 }], 6.5);
    if (q) flag(k, q.x, TOP, q.z, 9, 1);
  }
  for (const sx of [-1, 1]) { const f: [number, number, number] = [sx * 9, TOP, -14.6]; if (land.free(f[0], f[2], 5.6)) prop(k, f, [sx * 9, TOP + 8, -8.2]); }
  for (const f of plan) f(k);
}

// ── Sphere Factory: the capsule ─────────────────────────────────────────────────────────────────

/** The capsule's flank: its radius at a height. */
const capR = (y: number): number => 16 - (y - 4.7) * 0.876;
function sphereFactory(k: Kit, root: THREE.Group, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): void {
  const seed = Math.floor(rng() * 1e6), { m, r } = CAPSULE, lit = filled > 0;
  const bowl: Bowl = { x: 0, z: 0, r: 21.5, depth: 1.0, rim: 1.0 };
  const sc = scout(p, belts), plan = signs(p, sc), land = ground(k, p, sc, seed, [bowl]);
  craterInk(k, land, bowl, rng, { cracks: 3 });
  for (const port of p.ports) if (port.role === 'belt') dock(k, port);
  for (const s of p.stubs) chute(k, s, { into: 2.4 });
  const cut = punched(belts), wall = { inkMat: cut.ink, ink: 0.55 };
  const band = ([C.mustard, C.rust, C.charcoal] as const)[variant % 3]!;
  // Heat shield, cone, docking ring.
  k.add(cut.wall, lathe([[0, 0.3], [9, 0.4], [14.6, 1.6], [r, 3.4], [r + 0.1, 4.8], [r - 0.6, 4.9]], 24), m, C.charcoal, wall);
  k.add(cut.wall, lathe([[r - 0.5, 4.7], [8.2, 13.6], [6.0, 14.9], [6.0, 16.2], [0, 16.2]], 24), m, C.cream, wall);
  k.add(cut.wall, lathe([[capR(7.0) + 0.06, 7.0], [capR(8.7) + 0.06, 8.7]], 24), m, band, { ink: false });
  if (variant % 3 === 2) k.add(cut.wall, lathe([[capR(5.2) + 0.06, 5.2], [capR(6.1) + 0.06, 6.1]], 24), m, band, { ink: false });
  k.add(PAINT, cyl(6.5, 1.0, 6.5, 16), mul(m, move(0, 15.8, 0)), C.charcoal, { ink: 0.45 });
  k.add(PAINT, cyl(4.6, 0.6, 4.6, 14), mul(m, move(0, 16.8, 0)), C.steel, { ink: false });
  k.add(PAINT, cyl(2.6, 1.0, 2.2, 10), mul(m, move(0, 17.3, 0)), C.mustard, { ink: 0.35 });
  // An aerial that did not survive the landing well.
  k.add(PAINT, tube([[2.6, 17.2, 2], [2.9, 20.6, 2.2], [4.4, 22.8, 2.6], [6.4, 22.4, 3.2]], 0.28, 5, { segs: 8 }), m, C.charcoal, { ink: 0.24 });
  k.add(PAINT, new THREE.SphereGeometry(0.8, 8, 6), mul(m, move(6.4, 22.4, 3.2)), C.mustard, { ink: 0.25 });
  // Windows between the docking ports.
  for (let i = 0; i < 3; i++) {
    const a = (i * TAU) / 3 + TAU / 6, y = 11.4, rr = capR(y) - 0.25;
    porthole(k, mul(m, move(Math.sin(a) * rr, y, Math.cos(a) * rr), new M4().makeRotationY(a), new M4().makeRotationX(0.85)), 2.2, lit);
  }
  // Docking ports on the flank: where the Control Modules go.
  seats(p).forEach((s, i) => {
    const sm = seatMatrix(s as Required<Seat>);
    k.add(PAINT, cyl(5.4, 3.6, 6.0, 14), mul(sm, move(0, -3.8, 0)), C.steel, { ink: 0.45 });
    hatch(k, sm, i >= filled);
  });
  const foot = circle(r - 0.1, 20);
  raggedHoles(k, belts, foot, rng, { color: C.bone, lean: 0.8 });
  roofMarks(k, belts, circle(r - 2.2, 20), drape(m, (x, z) => { const q = Math.hypot(x, z); return q > r - 0.8 ? null : q > 6.6 ? Math.min(13.6, 4.7 + (16 - q) / 0.876) + 0.1 : null; }, TOP + 9));
  // The mouths where the chutes go in and come out.
  for (const s of p.stubs) {
    const ex = s.start.x + s.dir.x * (s.length + 0.6), ez = s.start.z + s.dir.z * (s.length + 0.6), a = Math.atan2(-s.dir.x, -s.dir.z);
    k.add(PAINT, box(8.2, 1.0, 3.2), mul(move(ex, TOP + 6.0, ez), new M4().makeRotationY(a), new M4().makeRotationX(-0.75)), s.kind === 'input' ? C.steel : C.mustard, { ink: 0.4 });
    k.add(PAINT, box(8.0, 5.6, 0.5), mul(move(ex + s.dir.x * 1.5, TOP + 0.4, ez + s.dir.z * 1.5), new M4().makeRotationY(a), new M4().makeRotationX(0.72)), C.ink, { ink: false });
  }
  // A round tank beside it, when there is room: this is where the Spheres come from.
  const tank = pick(land, variant % 2 ? [{ x: 17, z: -19.5 }, { x: -4, z: -25.5 }, { x: 24, z: -8 }] : [{ x: -4, z: -25.5 }, { x: 17, z: -19.5 }, { x: 24, z: -8 }], 7);
  if (tank) {
    k.add(PAINT, new THREE.SphereGeometry(4.2, 14, 10), { x: tank.x, y: TOP + 5.0, z: tank.z }, C.bone, { ink: 0.45 });
    k.add(PAINT, new THREE.TorusGeometry(4.24, 0.36, 5, 16).rotateX(Math.PI / 2), { x: tank.x, y: TOP + 5.0, z: tank.z, roll: 0.3 }, band, { ink: false });
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.4; k.add(PAINT, bar([tank.x + Math.cos(a) * 4.2, TOP - 0.3, tank.z + Math.sin(a) * 4.2], [tank.x + Math.cos(a) * 2.2, TOP + 2.6, tank.z + Math.sin(a) * 2.2], 0.8), undefined, C.woodDark, { ink: 0.3 }); }
    const a = Math.atan2(tank.x, tank.z), f = new THREE.Vector3(Math.sin(a) * capR(11.5), 11.5, Math.cos(a) * capR(11.5)).applyMatrix4(m);
    pipe(k, [[tank.x, TOP + 9, tank.z], [tank.x * 0.86, TOP + 12.6, tank.z * 0.86], [f.x, f.y, f.z]], 0.8);
  }
  // The parachute, still tied on.
  const fall = pick(land, variant % 3 === 1 ? [{ x: 20, z: 20 }, { x: -22, z: -15 }] : [{ x: -22, z: -15 }, { x: 20, z: 20 }, { x: 24, z: -9 }], 8.5);
  if (fall && (!tank || Math.hypot(fall.x - tank.x, fall.z - tank.z) > 13)) { const top = new THREE.Vector3(0, 16.6, 0).applyMatrix4(m); parachute(k, land, fall.x, fall.z, 6.0, 0.8 + variant, [top.x, top.y, top.z]); }
  if (lit) { const q = new THREE.Vector3(-1.5, 18.4, -1.5).applyMatrix4(m); root.add(smoke(q.x, q.y, q.z, 0.62)); }
  for (const f of plan) f(k);
}

// ── Tesseract Factory: the rocket ───────────────────────────────────────────────────────────────

/** A cube inside a cube, corner tied to corner: the shape of what is made here. */
export function tesseractFrame(size: number, o: { ink?: number; glow?: boolean } = {}): THREE.Group {
  const s = new Kit(INK, o.ink ?? 0.24), a = size / 2, b = size * 0.24, t = size * 0.085;
  const corners = (h: number): [number, number, number][] => [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map((z): [number, number, number] => [x * h, y * h, z * h])));
  const A = corners(a), B = corners(b);
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
    const diff = [0, 1, 2].filter(q => A[i]![q] !== A[j]![q]).length;
    if (diff === 1) s.add(PAINT, bar(A[i]!, A[j]!, t), undefined, C.tesseract, { ink: o.ink ?? 0.24 });
  }
  for (let i = 0; i < 8; i++) s.add(PAINT, bar(A[i]!, B[i]!, t * 0.6), undefined, C.sphere, { ink: false });
  s.add(o.glow === false ? PAINT : LAMP, new THREE.BoxGeometry(b * 2, b * 2, b * 2), undefined, '#b9f59f', { ink: 0.2 });
  return s.build('tesseract');
}

function tesseractFactory(k: Kit, root: THREE.Group, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): void {
  const seed = Math.floor(rng() * 1e6), { m, r, h, shedH, at, deck: D } = ROCKET, lit = filled > 0;
  const bowl: Bowl = { x: 0, z: 0, r: 21.5, depth: 1.0, rim: 1.1 };
  const sc = scout(p, belts), plan = signs(p, sc), land = ground(k, p, sc, seed, [bowl]);
  craterInk(k, land, bowl, rng, { cracks: 3 });
  for (const port of p.ports) if (port.role === 'belt') dock(k, port);
  for (const s of p.stubs) chute(k, s, { into: 1.8 });
  const cut = punched(belts), wall = { inkMat: cut.ink, ink: 0.55 };
  const [band, fin] = ([[C.mustard, C.rust], [C.charcoal, C.mustard]] as const)[variant % 2]!;
  const w3 = (mm: THREE.Matrix4, x: number, y: number, z: number): [number, number, number] => { const q = new THREE.Vector3(x, y, z).applyMatrix4(mm); return [q.x, q.y, q.z]; };
  // The works built round the rocket's foot: a shack of whatever plates were to hand, a plank roof.
  const panels = [C.rust, C.steel, C.bone, C.rustDark, C.steelLight, C.olive];
  k.add(cut.wall, tintBy(prism(SHED, shedH), (x, _y, z) => panels[(Math.floor(((Math.atan2(x, z) - 0.2 + TAU) / TAU) * 16 + 0.5 + variant) * 5) % 6]!), m, undefined, wall);
  k.add(PAINT, prism(SHED.map(q => ({ x: q.x * 1.045, z: q.z * 1.045 })), 0.9), mul(m, move(0, shedH - 0.1, 0)), C.woodLight, { ink: 0.5 });
  for (const z of [-12, -8, -4, 0, 4, 8, 12]) { let w = 0; while (w < 17 && inShed(w + 0.5, z, 0.2)) w += 0.5; let v = 0; while (v < 17 && inShed(-v - 0.5, z, 0.2)) v += 0.5; k.add(PAINT, box(w + v, 0.1, 0.3), mul(m, move((w - v) / 2, shedH + 0.76, z)), C.woodDark, { ink: false }); }
  // Doors for the chutes.
  for (const s of p.stubs) {
    const ex = s.start.x + s.dir.x * (s.length + 0.2), ez = s.start.z + s.dir.z * (s.length + 0.2), a = Math.atan2(-s.dir.x, -s.dir.z);
    k.add(PAINT, box(8.2, 6.2, 0.5), mul(move(ex + s.dir.x * 1.2, TOP + 0.2, ez + s.dir.z * 1.2), new M4().makeRotationY(a)), C.ink, { ink: false });
    k.add(PAINT, box(9.0, 0.9, 3.0), mul(move(ex, TOP + 6.5, ez), new M4().makeRotationY(a), new M4().makeRotationX(-0.5)), s.kind === 'input' ? C.steel : C.mustard, { ink: 0.4 });
  }
  // The rocket itself, standing in the shack and leaning: hull, nose, paint, two rows of windows.
  const hm = mul(m, move(at[0], 0, at[1]), new M4().makeRotationZ(0.07), new M4().makeRotationX(-0.05));
  k.add(cut.wall, cyl(r, h, r, 18), hm, C.cream, wall);
  k.add(PAINT, lathe([[r, h - 0.05], [r * 0.9, h + 3.0], [r * 0.64, h + 6.4], [r * 0.3, h + 9.4]], 18), hm, fin, { ink: 0.55 });
  k.add(PAINT, lathe([[r * 0.31, h + 9.3], [r * 0.12, h + 11.2], [0.01, h + 12.2]], 18), hm, C.charcoal, { ink: 0.5 });
  k.add(PAINT, cyl(r + 0.14, 1.0, r + 0.14, 18), mul(hm, move(0, h - 0.6, 0)), C.charcoal, { ink: false });
  k.add(PAINT, cyl(r + 0.12, 1.8, r + 0.12, 18), mul(hm, move(0, 12.8, 0)), band, { ink: false });
  k.add(PAINT, cyl(r + 0.12, 0.6, r + 0.12, 18), mul(hm, move(0, 15.2, 0)), band, { ink: false });
  for (const a of [0.3, 1.6, 2.9, 4.4, 5.5]) porthole(k, mul(hm, new M4().makeRotationY(a), move(0, 10.2, r - 0.25), new M4().makeRotationX(Math.PI / 2)), 1.45, lit);
  for (const a of [0.9, 2.3, 3.7, 5.0]) porthole(k, mul(hm, new M4().makeRotationY(a), move(0, 18.0, r - 0.25), new M4().makeRotationX(Math.PI / 2)), 1.1, lit);
  // Fins on the roof, boosters strapped to the hull on the side away from the deck.
  for (let f = 0; f < 3; f++) {
    const g = prism([{ x: 0, z: 0 }, { x: 6.2, z: 0 }, { x: 6.2, z: -2.0 }, { x: 2.2, z: -6.2 }, { x: 0, z: -7.0 }], 1.0).rotateX(-Math.PI / 2).translate(r - 0.5, shedH + 0.7, 0.5);
    k.add(PAINT, g, mul(hm, new M4().makeRotationY((f * TAU) / 3 + 2.6)), fin, { ink: 0.45 });
  }
  for (const a of [-1.9, -2.9]) {
    const bm = mul(hm, new M4().makeRotationY(a), move(0, shedH + 0.7, r + 2.2));
    k.add(PAINT, cyl(2.3, 7.2, 2.3, 10), bm, C.steelLight, { ink: 0.42 });
    k.add(PAINT, cyl(2.3, 2.8, 0.3, 10), mul(bm, move(0, 7.2, 0)), band, { ink: 0.42 });
    for (const y of [1.6, 5.2]) k.add(PAINT, cyl(2.42, 0.6, 2.42, 10), mul(bm, move(0, y, 0)), C.charcoal, { ink: false });
    k.add(PAINT, box(1.4, 0.7, 2.6), mul(bm, move(0, 3.4, -1.9)), C.rustDark, { ink: false });
  }
  // Lashings: rope round the hull, guy ropes down to the corners of the roof.
  for (const y of [8.7, 19.6]) k.add(PAINT, new THREE.TorusGeometry(r + 0.2, 0.3, 5, 22).rotateX(Math.PI / 2), mul(hm, move(0, y, 0)), C.rope, { ink: false });
  const ropeTop = (a: number): [number, number, number] => w3(hm, Math.sin(a) * (r + 0.2), 19.6, Math.cos(a) * (r + 0.2));
  [1, 5].forEach((i) => { const q = SHED[i]!, a = Math.atan2(q.x - at[0], q.z - at[1]), e = w3(m, q.x * 0.97, shedH + 0.8, q.z * 0.97); k.add(PAINT, bar(ropeTop(a), e, 0.36), undefined, C.rope, { ink: false }); });
  // Machinery on the roof: a tank with its pipe into the hull, a pair of cog wheels, a stove pipe.
  const tk = mul(m, move(-12.2, shedH + 0.7, 6.4));
  k.add(PAINT, cyl(2.7, 3.0, 2.7, 12), tk, C.rust, { ink: 0.42 });
  k.add(PAINT, new THREE.SphereGeometry(2.7, 12, 6, 0, TAU, 0, Math.PI / 2).scale(1, 0.55, 1), mul(tk, move(0, 3.0, 0)), C.rust, { ink: 0.42 });
  pipe(k, [w3(tk, 0, 4.2, 0), w3(tk, 1.6, 6.6, -1.4), w3(hm, Math.sin(-1.0) * r, 11.4, Math.cos(-1.0) * r)], 0.6);
  const cog = (x: number, y: number, z: number, rr: number, yaw: number, color: string): void => {
    const cm = mul(m, move(x, y, z), new M4().makeRotationY(yaw), new M4().makeRotationX(Math.PI / 2));
    k.add(PAINT, cyl(rr, 0.9, rr, 10), cm, color, { ink: 0.36 });
    for (let i = 0; i < 8; i++) k.add(PAINT, box(0.9, 0.9, 0.9), mul(cm, new M4().makeRotationY((i / 8) * TAU), move(rr + 0.2, 0, 0)), color, { ink: false });
    k.add(PAINT, cyl(0.7, 1.5, 0.7, 6), mul(cm, move(0, -0.3, 0)), C.coal, { ink: false });
  };
  void cog;
  k.add(PAINT, cyl(1.1, 5.4, 1.1, 8), mul(m, move(12.4, shedH + 0.7, -6.2)), C.charcoal, { ink: 0.36 });
  k.add(PAINT, cyl(1.7, 0.9, 0.5, 8), mul(m, move(12.4, shedH + 6.3, -6.2)), C.charcoal, { ink: 0.36 });
  if (lit) { const q = w3(m, 12.4, shedH + 7.8, -6.2); root.add(smoke(q[0], q[1], q[2], 0.6)); }
  // The deck beside the hull, on poles: planks, a rope rail, three hatches.
  const deck = mul(m, move(D.x, D.y, D.z)), dr = D.r;
  k.add(PAINT, cyl(dr, 1.0, dr, 18), deck, C.wood, { ink: 0.5 });
  for (const z of [-6, -3, 0, 3, 6]) { const w = Math.sqrt(dr * dr - z * z) * 2 - 0.4; k.add(PAINT, box(w, 0.1, 0.28), mul(deck, move(0, 0.96, z)), C.woodDark, { ink: false }); }
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.5, x = D.x + Math.sin(a) * (dr - 1.4), z = D.z + Math.cos(a) * (dr - 1.4); if (Math.hypot(x - at[0], z - at[1]) > r + 1 && inShed(x, z, 0.8)) k.add(PAINT, bar(w3(m, x + Math.sin(a) * 1.2, shedH + 0.7, z + Math.cos(a) * 1.2), w3(m, x, D.y + 0.1, z), 0.8), undefined, C.woodDark, { ink: 0.3 }); }
  const rail: [number, number, number][] = [];
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; rail.push([D.x + Math.sin(a) * (dr - 0.5), D.y + 2.9 + (i % 2) * 0.35, D.z + Math.cos(a) * (dr - 0.5)]); if (i % 2 === 0) k.add(PAINT, cyl(0.34, 2.2, 0.34, 5), mul(m, move(D.x + Math.sin(a) * (dr - 0.5), D.y + 0.9, D.z + Math.cos(a) * (dr - 0.5))), C.woodDark, { ink: 0.2 }); }
  k.add(PAINT, tube(rail, 0.2, 4, { closed: true, segs: 36 }), m, C.rope, { ink: false });
  seats(p).forEach((s, i) => hatch(k, seatMatrix(s as Required<Seat>), i >= filled));
  const foot = SHED.map((q) => { const w = new THREE.Vector3(q.x, 0, q.z).applyMatrix4(m); return { x: w.x, z: w.z }; });
  raggedHoles(k, belts, foot, rng, { color: C.bone });
  roofMarks(k, belts, foot, drape(m, (x, z) => (inShed(x, z, 0.5) && Math.hypot(x - at[0], z - at[1]) > r + 1.1 ? shedH + 0.9 : null), TOP + shedH));
  // A crane on the deck holds up the thing itself, out over the edge.
  const ca = Math.atan2(D.x - at[0], D.z - at[1]), cf = w3(m, D.x + Math.sin(ca) * (dr - 1.6), D.y + 1, D.z + Math.cos(ca) * (dr - 1.6)), tip = w3(m, D.x + Math.sin(ca) * (dr + 7.2), D.y + 7.4, D.z + Math.cos(ca) * (dr + 7.2));
  const mid: [number, number, number] = [(cf[0] + tip[0]) / 2, tip[1] + 1.6, (cf[2] + tip[2]) / 2];
  k.add(PAINT, bar(cf, tip, 0.95), undefined, C.woodDark, { ink: 0.32 });
  k.add(PAINT, bar([cf[0], cf[1] + 0.2, cf[2]], mid, 0.5), undefined, C.woodDark, { ink: 0.2 });
  k.add(PAINT, bar(mid, tip, 0.5), undefined, C.woodDark, { ink: 0.2 });
  k.add(PAINT, bar(tip, [tip[0], tip[1] - 2.6, tip[2]], 0.22), undefined, C.rope, { ink: false });
  const spin = tesseractFrame(5.8);
  spin.name = 'spin';
  spin.position.set(tip[0], tip[1] - 6.5, tip[2]);
  spin.rotation.set(0.62, 0, 0.5);
  const hang = new THREE.Group();
  hang.add(spin);
  root.add(hang);
  // An aerial on the nose with Tom's pennant; a string of bulbs from it to the crane, lit once the place is run.
  const top = w3(hm, 0, h + 16.2, 0);
  k.add(PAINT, bar(w3(hm, 0, h + 12, 0), top, 0.42), undefined, C.charcoal, { ink: 0.22 });
  k.add(PAINT, prism([{ x: 0, z: 0 }, { x: 4.6, z: 1.1 }, { x: 0, z: 2.4 }], 0.3).rotateX(Math.PI / 2), move(top[0] + 0.3, top[1], top[2] + 0.15), C.mustard, { ink: 0.28 });
  for (let i = 1; i < 8; i++) { const t = i / 8, sag = Math.sin(Math.PI * t) * 2.6; k.add(lit ? LAMP : PAINT, new THREE.SphereGeometry(0.66, 6, 5), { x: top[0] + (tip[0] - top[0]) * t, y: top[1] - 2.4 + (tip[1] - top[1] + 2.4) * t - sag - 0.5, z: top[2] + (tip[2] - top[2]) * t }, lit ? (i % 2 ? C.lamp : '#fff6d0') : C.lampOff, { ink: false }); }
  k.add(PAINT, tube([[top[0], top[1] - 2.4, top[2]], [(top[0] + tip[0]) / 2, (top[1] - 2.4 + tip[1]) / 2 - 2.6, (top[2] + tip[2]) / 2], tip], 0.13, 3, { segs: 8 }), undefined, C.coal, { ink: false });
  // A dish high on the hull, a ladder from the roof to the deck, one from the ground where no belt is in the way.
  const da = ca + Math.PI - 0.7, dm = mul(hm, move(Math.sin(da) * (r + 2.4), 16.4, Math.cos(da) * (r + 2.4)), new M4().makeRotationY(da), new M4().makeRotationX(1.0));
  k.add(PAINT, bar(w3(hm, Math.sin(da) * (r - 0.2), 14.6, Math.cos(da) * (r - 0.2)), w3(hm, Math.sin(da) * (r + 2.2), 16.4, Math.cos(da) * (r + 2.2)), 0.5), undefined, C.charcoal, { ink: 0.2 });
  k.add(PAINT, lathe([[0, 0], [1.6, 0.25], [3.3, 1.25], [3.45, 1.25], [1.6, 0.0], [0, -0.3]], 12), dm, C.steelLight, { ink: 0.3 });
  k.add(PAINT, cyl(0.2, 2.2, 0.2, 4), dm, C.charcoal, { ink: false });
  k.add(PAINT, new THREE.SphereGeometry(0.5, 6, 5), mul(dm, move(0, 2.3, 0)), C.mustard, { ink: 0.2 });
  const ladder = (a: readonly [number, number, number], b: readonly [number, number, number], rungs: number): void => {
    const sx = -(b[2] - a[2]), sz = b[0] - a[0], sl = Math.hypot(sx, sz) || 1, ox = (sx / sl) * 1.1, oz = (sz / sl) * 1.1;
    for (const s of [-1, 1]) k.add(PAINT, bar([a[0] + ox * s, a[1], a[2] + oz * s], [b[0] + ox * s, b[1], b[2] + oz * s], 0.42), undefined, C.wood, { ink: 0.22 });
    for (let i = 1; i < rungs; i++) { const t = i / rungs, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, z = a[2] + (b[2] - a[2]) * t; k.add(PAINT, bar([x - ox, y, z - oz], [x + ox, y, z + oz], 0.34), undefined, C.wood, { ink: false }); }
  };
  const la = ca + 1.9;
  ladder(w3(m, D.x + Math.sin(la) * (dr + 2.6), shedH + 0.8, D.z + Math.cos(la) * (dr + 2.6)), w3(m, D.x + Math.sin(la) * (dr - 0.3), D.y + 0.4, D.z + Math.cos(la) * (dr - 0.3)), 5);
  // Crates of spares where there is room.
  const spare = pick(land, [{ x: 25, z: -10 }, { x: -6, z: -27 }, { x: 14, z: 25 }], 6.5);
  if (spare) { crate(k, spare.x, TOP - 0.3, spare.z, 4.4, 0.3); crate(k, spare.x + 0.6, TOP + 3.2, spare.z - 0.3, 3.2, 0.9, C.woodLight); }
  for (const f of plan) f(k);
}

// ── Power Plant: the satellite ──────────────────────────────────────────────────────────────────

/** The bolt as a solid shape, standing, `size` mm tall, centred. */
function boltShape(size: number, depth: number): THREE.BufferGeometry {
  const kx = size / 14.8, s = new THREE.Shape();
  ([[13.6, 4.6], [7.6, 13], [11.2, 13], [9.6, 19.4], [16.2, 10.4], [12.5, 10.4], [14.4, 4.6]] as const).forEach(([a, b], i) => { const x = (a - 10.6) * kx, y = -(b - 12) * kx; if (i) s.lineTo(x, y); else s.moveTo(x, y); });
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

function powerPlant(k: Kit, root: THREE.Group, p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): void {
  const seed = Math.floor(rng() * 1e6), { m, l, d } = DESK;
  const sat = placed({ x: 0.5, y: 2.2, z: -9.5, yaw: 0.3 + variant * 0.22, roll: 0.2, pitch: -0.1 });
  const bowl: Bowl = { x: 0.5, z: -9.5, r: 14, depth: 0.9, rim: 0.9 };
  const sc = scout(p, belts), board = pick(sc, [{ x: 22, z: 9.5 }, { x: 21, z: -3 }, { x: -20, z: -6 }, { x: 0, z: 24 }], 8, 7) ?? { x: 22, z: 9.5 };
  const land = ground(k, p, sc, seed, [bowl]);
  craterInk(k, land, bowl, rng, { cracks: 3 });
  for (const port of p.ports) if (port.role === 'belt') dock(k, port);
  for (const s of p.stubs) chute(k, s);
  const cut = punched(belts), wall = { inkMat: cut.ink, ink: 0.5 };
  // The satellite: a box wrapped in foil, a dish, two wings of solar cells.
  k.add(cut.wall, wobble(box(11.5, 9.5, 10), 0.4, 4), sat, C.mustard, wall);
  k.add(PAINT, box(12.2, 0.9, 10.7), mul(sat, move(0, 9.1, 0)), C.charcoal, { ink: 0.4 });
  for (const z of [-1, 1]) k.add(cut.wall, box(7, 4.6, 0.4), mul(sat, move(0, 2.6, z * 5.2)), C.bone, { ink: false });
  const dm = mul(sat, move(1.5, 10.2, -0.5), new M4().makeRotationZ(-0.5), new M4().makeRotationX(-0.35));
  k.add(PAINT, cyl(0.5, 1.6, 0.5, 6), mul(sat, move(1.2, 9.8, -0.4)), C.charcoal, { ink: 0.22 });
  k.add(PAINT, lathe([[0, 0.9], [2.4, 1.25], [4.8, 2.7], [5.0, 2.7], [2.4, 0.95], [0, 0.55]], 14), dm, C.cream, { ink: 0.34 });
  k.add(PAINT, cyl(0.2, 3.0, 0.2, 4), mul(dm, move(0, 0.9, 0)), C.charcoal, { ink: false });
  k.add(PAINT, new THREE.SphereGeometry(0.55, 6, 5), mul(dm, move(0, 4.0, 0)), C.rust, { ink: 0.2 });
  const panel = (at: THREE.Matrix4, torn: boolean): void => {
    k.add(PAINT, box(9.4, 0.5, 8.6), at, C.night, { ink: 0.42 });
    for (const x of [-2.35, 0, 2.35]) k.add(PAINT, box(0.26, 0.08, 8.2), mul(at, move(x, 0.5, 0)), C.nightLight, { ink: false });
    for (const z of [-1.4, 1.4]) k.add(PAINT, box(9.2, 0.08, 0.26), mul(at, move(0, 0.5, z)), C.nightLight, { ink: false });
    for (const z of [-4.3, 4.3]) k.add(PAINT, box(9.8, 0.7, 0.5), mul(at, move(0, -0.05, z)), C.bone, { ink: false });
    if (torn) k.add(PAINT, box(3.6, 0.14, 3.2), mul(at, move(1.4, 0.5, -1.0), new M4().makeRotationY(0.3)), C.cream, { ink: 0.18 });
  };
  for (const s of [-1, 1]) {
    const root0 = mul(sat, move(s * 5.75, 7.6, 0), new M4().makeRotationZ(s * (s > 0 ? 0.14 : 0.22)));
    k.add(PAINT, bar([0, 0, 0], [s * 3.2, 0, 0], 0.7), root0, C.charcoal, { ink: 0.3 });
    const p1 = mul(root0, move(s * 7.9, -0.25, 0));
    panel(p1, s < 0 && variant % 2 === 0);
    const p2 = mul(p1, move(s * 4.7, 0.25, 0), new M4().makeRotationZ(s * (s > 0 ? -0.5 : 0.75)), move(s * 5.0, -0.25, 0));
    panel(p2, s > 0 && variant % 2 === 1);
    const tipv = new THREE.Vector3(s * 2.5, 0, 0).applyMatrix4(p1);
    if (land.free(tipv.x, tipv.z, 5.6) && inHex({ x: tipv.x, z: tipv.z }, 5)) prop(k, [tipv.x + s * 1.5, TOP, tipv.z + 2.5], [tipv.x, tipv.y - 0.2, tipv.z], 0.8);
  }
  raggedHoles(k, belts, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => { const q = new THREE.Vector3(sx! * 5.75, 0, sz! * 5).applyMatrix4(sat); return { x: q.x, z: q.z }; }), rng, { color: C.cream, height: 8 });
  // The switch desk: planks on poles, three sockets, a bulb for each.
  for (let i = 0; i < 4; i++) k.add(PAINT, box(l - (i % 2) * 1.2, 0.9, d / 4 - 0.25), mul(m, move((i % 2) * 0.5, 0, -d / 2 + (i + 0.5) * (d / 4))), i % 2 ? C.wood : C.woodLight, { ink: 0.38 });
  const legs: P2[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const cand = [0, 3.2, 6.4, -1.6].map(dx => ({ x: sx * (l / 2 - 1.4 - dx), z: 6.5 + sz * (d / 2 - 1.2) }));
    const q = cand.find(c => land.near(c.x, c.z) > 5.6);
    if (q) { legs.push(q); k.add(PAINT, bar([q.x + sx * 1.2, TOP - 0.4, q.z + sz * 0.9], [q.x, 11.3, q.z], 1.0), undefined, C.woodDark, { ink: 0.34 }); }
  }
  seats(p).forEach((s, i) => {
    const sm = seatMatrix(s as Required<Seat>);
    hatch(k, sm, i >= filled);
    const on = i < filled, b = new THREE.Vector3(s.x - 0.2, 12.2, 12.4);
    k.add(PAINT, cyl(0.75, 0.9, 0.6, 6), { x: b.x, y: b.y + 0.5, z: b.z }, C.charcoal, { ink: 0.2 });
    k.add(on ? LAMP : PAINT, new THREE.SphereGeometry(1.25, 8, 6), { x: b.x, y: b.y + 2.3, z: b.z }, on ? C.lamp : C.lampOff, { ink: 0.26 });
  });
  // A cable from the satellite to the desk.
  const from = new THREE.Vector3(0, 3.5, 5.2).applyMatrix4(sat);
  k.add(PAINT, tube([[from.x, from.y, from.z], [from.x * 0.6, 6.5, 0.4], [1.5, 9.0, 1.4], [2.5, 11.3, 2.2]], 0.42, 5, { segs: 12 }), undefined, C.coal, { ink: 0.2 });
  // The bolt on its pole turns to whoever looks at it.
  const pole = new THREE.Vector3(l / 2 - 0.4, 1, -d / 2 + 1.2).applyMatrix4(m);
  k.add(PAINT, cyl(0.45, 4.2, 0.45, 6), { x: pole.x, y: pole.y, z: pole.z }, C.charcoal, { ink: 0.25 });
  const emblem = new Kit(INK, 0.34);
  emblem.add(PAINT, boltShape(8.4, 0.9), { x: -0.6, y: 4.6 }, C.bolt);
  emblem.add(PAINT, box(3.0, 0.8, 0.8), { x: 3.2, y: 6.6 }, C.ink, { ink: false }).add(PAINT, box(0.8, 3.0, 0.8), { x: 3.2, y: 5.5 }, C.ink, { ink: false });
  const e = emblem.build(FACE_VIEWER);
  e.position.set(pole.x, pole.y + 3.6, pole.z);
  for (const c of e.children) c.userData['shadow'] = false;
  root.add(e);
  // What goes into the stove under the desk is burnt for more power.
  for (const s of p.stubs) {
    const ex = s.start.x + s.dir.x * (s.length + 1.2), ez = s.start.z + s.dir.z * (s.length + 1.2);
    k.add(PAINT, box(5.2, 5.4, 6.4), { x: ex + 1.4, y: TOP - 0.3, z: ez }, C.charcoal, { ink: 0.42 });
    k.add(filled > 0 ? LAMP : PAINT, box(0.2, 2.4, 3.6), { x: ex - 1.3, y: TOP + 1.9, z: ez }, filled > 0 ? '#ffb347' : C.coal, { ink: false });
    k.add(PAINT, cyl(0.9, 2.6, 0.9, 8), { x: ex + 2.4, y: TOP + 5.1, z: ez - 1.4 }, C.charcoal, { ink: 0.3 });
  }
  sign(k, 'boltPlus', board.x, TOP, board.z, 9.5, 0, C.charcoal);
  if (filled > 0) { const q = new THREE.Vector3(-3, 9, 2).applyMatrix4(sat); root.add(smoke(q.x, q.y, q.z, 0.5)); }
}

// ── Mines: the drill ship in its pit ────────────────────────────────────────────────────────────

function mine(k: Kit, root: THREE.Group, p: PieceInfo, rng: Rng, belts: readonly PieceBelt[]): void {
  const n = Number(p.kind.slice(-1)), seed = Math.floor(rng() * 1e6), c0 = p.hexCentres[0]!;
  const pit: Bowl = { x: c0.x, z: c0.z, r: 15.2, depth: 2.3, rim: 0.7, steps: 4, floor: C.pit };
  const bowls: Bowl[] = [pit, { x: 56, z: 17, r: 3.4, depth: 0.7, rim: 0.5 }, { x: 22, z: -24 + n * 3, r: 2.6, depth: 0.6, rim: 0.4 }];
  const trackD = (x: number, z: number): number => { let dd = Infinity; for (const t of p.tracks) for (let i = 1; i < t.points.length; i++) { const a = t.points[i - 1]!, b = t.points[i]!, l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2, u = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / l2)); dd = Math.min(dd, Math.hypot(x - a.x - (b.x - a.x) * u, z - a.z - (b.z - a.z) * u)); } return dd; };
  const slotsFlat = p.mineSlots.map(s => ({ x: s.x, z: s.z, r: 10 }));
  const usable = bowls.filter((b, i) => i === 0 || (trackD(b.x, b.z) > b.r + 6 && slotsFlat.every(s => Math.hypot(s.x - b.x, s.z - b.z) > s.r + b.r + 2)));
  const sc = scout(p, belts);
  sc.flats.push(...slotsFlat);
  const land = ground(k, p, sc, seed, usable);
  const y = (q: P2): number => land.height(q.x, q.z) + 0.16;
  // The pit: its rim and three terraces in pen, ore lying about.
  for (let j = 0; j < 4; j++) {
    const rr = pit.r * (1 - Math.max(0, j - 0.35) / 4) * (j === 0 ? 1.02 : 1), ph = j * 1.7;
    k.add(PAINT, stroke(circle(1, 44).map((q, i) => { const w = 1 + 0.035 * Math.sin(i * 0.9 + ph); return { x: c0.x + q.x * rr * w, z: c0.z + q.z * rr * w }; }), j === 0 ? 0.7 : 0.45, y, true), undefined, C.ink, { ink: false });
  }
  for (let i = 0; i < 12; i++) {
    const a = rng() * TAU, rr = 7.4 + rng() * 6.4, x = c0.x + Math.cos(a) * rr, z = c0.z + Math.sin(a) * rr, s = 1.3 + rng() * 1.1;
    k.add(PAINT, faceted(wobble(new THREE.OctahedronGeometry(s, 0), s * 0.2, i)), { x, y: land.height(x, z) + s * 0.45, z, yaw: a, roll: 0.4 }, i % 3 ? C.ore : '#b6f0a4', { ink: 0.26 });
  }
  // The drill ship, nose down in the middle, still running.
  const dm = placed({ x: c0.x + 0.6, y: 0.5, z: c0.z - 0.4, yaw: 0.5 + n, roll: 0.2, pitch: 0.12 });
  k.add(PAINT, cyl(4.2, 2.6, 6.0, 16), dm, C.charcoal, { ink: 0.5 });
  k.add(PAINT, cyl(6.0, 12, 6.0, 16), mul(dm, move(0, 2.6, 0)), C.cream, { ink: 0.55 });
  for (let i = 0; i < n; i++) k.add(PAINT, cyl(6.14, 1.5, 6.14, 16), mul(dm, move(0, 11.6 - i * 2.7, 0)), C.mustard, { ink: false });
  k.add(PAINT, cyl(4.4, 2.8, 5.8, 16), mul(dm, move(0, 14.6, 0)), C.charcoal, { ink: 0.5 });
  k.add(PAINT, disc(3.8, 14), mul(dm, move(0, 17.42, 0)), C.ink, { ink: false });
  for (let f = 0; f < 3; f++) k.add(PAINT, prism([{ x: 0, z: 0 }, { x: 5.6, z: 0 }, { x: 5.6, z: -2.6 }, { x: 0, z: -7.6 }], 0.9).rotateX(-Math.PI / 2).translate(5.8, 7.4, 0.45), mul(dm, new M4().makeRotationY((f * TAU) / 3)), C.rust, { ink: 0.45 });
  const st = new THREE.Vector3(0, 18.6, 0).applyMatrix4(dm);
  root.add(smoke(st.x, st.y, st.z, 0.85));
  // Ore runs out to the exits on plank chutes.
  for (const t of p.tracks) {
    const b = pathBelt(t.points, TOP), long = t.points.length > 2;
    conveyorFrame(k, b, { step: long ? 2.4 : b.length, rail: C.wood, hw: 3.7 });
    k.add(PAINT, sweepBelt(b, clothProfile(3.7), { closed: false, step: long ? 2.4 : b.length }), undefined, C.bone, { ink: false });
    const lumps = Math.max(2, Math.round(b.length / 9));
    for (let i = 0; i < lumps; i++) {
      const f = b.at(((i + 0.3 + rng() * 0.4) / lumps) * (b.length - 9) + 1.5), s = 1.25 + rng() * 0.6;
      k.add(PAINT, faceted(wobble(new THREE.OctahedronGeometry(s, 0), s * 0.2, i + 3)), { x: f.x + (rng() - 0.5) * 1.6, y: TOP + CLOTH + s * 0.5, z: f.z + (rng() - 0.5) * 1.6, yaw: rng() * 3 }, C.ore, { ink: 0.3 });
    }
    const e = b.at(b.length - 4.2);
    k.add(DECAL, SIGNS.quad('chevron', 5.6), { x: e.x, y: TOP + CLOTH + 0.06, z: e.z, yaw: Math.atan2(-e.tz, e.tx) }, undefined, { ink: false });
  }
  // The two places a worker can be sent to: round plank floors with what they give painted on.
  p.mineSlots.forEach((s) => {
    k.add(PAINT, cyl(9.3, 0.85, 9.3, 20), { x: s.x, y: TOP - 0.05, z: s.z }, s.what === 'resource' ? C.woodLight : C.wood, { ink: 0.45 });
    for (const z of [-6, -3, 0, 3, 6]) k.add(PAINT, box(Math.sqrt(9.3 * 9.3 - z * z) * 2 - 0.5, 0.08, 0.26), { x: s.x, y: TOP + 0.8, z: s.z + z }, C.woodDark, { ink: false });
    const what: Sign = s.what === 'resource' ? (`${s.material ?? 'ore'}Plus` as Sign) : (`sq${s.squares ?? 2}` as Sign);
    k.add(DECAL, SIGNS.quad(what, 13.5), { x: s.x, y: TOP + 0.92, z: s.z }, undefined, { ink: false });
  });
  // Which mine it is: as many pennants as its number, and its own camp.
  const camp = [{ x: 30, z: -19 }, { x: 28, z: 17 }, { x: 52, z: -17 }].filter(q => trackD(q.x, q.z) > 8);
  const fl = camp[0] ?? { x: 30, z: -19 };
  flag(k, fl.x, TOP, fl.z, 9 + n * 3.4, n, 0.1);
  const cr = camp[1];
  if (cr) { crate(k, cr.x, TOP - 0.3, cr.z, 5, 0.4); if (n > 1) crate(k, cr.x + 5.4, TOP - 0.3, cr.z + 1, 4, 1.0, C.woodLight); if (n > 2) crate(k, cr.x + 1.5, TOP + 3.6, cr.z + 0.3, 3.6, 0.8, C.woodLight); }
  for (const b of usable.slice(1)) craterInk(k, land, b, rng, { cracks: 1, skipNear: (x, z) => trackD(x, z) < 6 });
  for (let i = 0; i < 6; i++) { const q = { x: 6 + rng() * 56, z: (rng() - 0.5) * 50 }; if (inHex(q, 8, 34.42) && trackD(q.x, q.z) > 6.5 && slotsFlat.every(s => Math.hypot(s.x - q.x, s.z - q.z) > 12)) rock(k, q.x, land.height(q.x, q.z), q.z, 0.9 + rng(), i, i % 2 ? C.lilac : C.sandDark); }
}

// ── All of them ─────────────────────────────────────────────────────────────────────────────────

export function buildPiece(p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  const k = new Kit(INK, 0.5), root = new THREE.Group();
  switch (p.kind) {
    case 'blank': blank(k, p, variant, rng, belts); break;
    case 'plateFact': plateFactory(k, root, p, variant, rng, belts, filled); break;
    case 'sphereFact': sphereFactory(k, root, p, variant, rng, belts, filled); break;
    case 'tesseractFact': tesseractFactory(k, root, p, variant, rng, belts, filled); break;
    case 'powerPlant': powerPlant(k, root, p, variant, rng, belts, filled); break;
    default: mine(k, root, p, rng, belts);
  }
  root.add(k.build(p.kind));
  root.name = p.kind;
  return root;
}

/** How much a belt is raised where it crosses an input or output chute: a bridge of planks. */
export function liftOverChutes(p: PieceInfo, belt: PieceBelt, s: number): number {
  if (p.stubs.length === 0) return 0;
  const f = belt.at(s), d = stubDistance(p, f.x, f.z);
  return d > 11 ? 0 : 2.9 * (1 - Math.min(1, Math.max(0, (d - 4.6) / 6.4)) ** 2);
}
export { HOLE };
