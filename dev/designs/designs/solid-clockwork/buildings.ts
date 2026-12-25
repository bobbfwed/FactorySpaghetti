// Clockwork: the board pieces. Every building is an open movement: a pierced brass frame on turned
// pillars, with its wheel work hanging under it and standing on it. Belts run underneath, between
// the pillars, which are set wherever the belts leave room; the dials (Control Modules) drop into
// the rings of the frame, and an empty ring is a hole you can see the belts through.

import * as THREE from 'three';
import { Builder, beltCrossings, beltDistance, tint, tunnelMaterial } from '../../lib/solid';
import type { P2, PieceBelt, PieceInfo, Seat, Stub } from '../../lib/types';
import { TAU, circle, flatTop, lathe, lying, mapUv, onGround, resample, sides, signShape, standing, sweepLine, tube } from '../_shared-E/kit';
import { topOf } from './ground';
import { E, M, ember, enamel, glass, lamp, meshPhase, metal, spin, swing, wheel, wood, type WheelOptions } from './mats';

export const TOP = 3;
/** Underside and top of the frames. */
const UNDER = 12.5;
export const DECK = 13.7;
/** Where the wheels under a frame hang. */
const WHEELS = 10.9;
export const BELT = { width: 8.6, height: 1.9 } as const;
/** The top of the links, above the belt's underside: where material rides. */
export const BED = 1.5;
/** A stub's bed above the tile. */
export const STUB = 1.1;

const pol = (deg: number, r: number): P2 => ({ x: r * Math.cos((deg * Math.PI) / 180), z: r * Math.sin((deg * Math.PI) / 180) });

interface Kit {
  readonly p: PieceInfo; readonly b: Builder; readonly belts: readonly PieceBelt[]; readonly variant: number; readonly rng: () => number;
  /** Metal and enamel that belts cut their way through. */
  readonly low: THREE.Material; readonly lowEnamel: THREE.Material;
  /** The works run: a Control Module is in. */
  readonly on: boolean;
  readonly movers: THREE.Object3D[];
}

// ── Small parts ─────────────────────────────────────────────────────────────────────────────────

const tinted = new Map<string, THREE.BufferGeometry>();
function wheelOf(teeth: number, r: number, thick: number, color: string, o: WheelOptions = {}): THREE.BufferGeometry {
  const key = `${teeth}|${r}|${thick}|${color}|${JSON.stringify(o)}`;
  let g = tinted.get(key);
  if (!g) tinted.set(key, g = tint(wheel(teeth, r, thick, o).clone(), color));
  return g;
}

/** A plate cut from a shape drawn in x and z, from y0 up. */
function plateOf(shape: THREE.Shape, y0: number, thick: number, bevel = 0.16): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(shape, { depth: thick - 2 * bevel, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, bevelOffset: -bevel, curveSegments: 16 }).rotateX(-Math.PI / 2).translate(0, y0 + bevel, 0);
}
const shapeOf = (pts: readonly P2[]): THREE.Shape => new THREE.Shape(pts.map(q => new THREE.Vector2(q.x, -q.z)));
const holeAt = (x: number, z: number, r: number): THREE.Path => { const h = new THREE.Path(); h.absarc(x, -z, r, 0, TAU, true); return h; };

/** A finger of plate from a to b, wa and wb wide, round at b. */
function finger(a: P2, b: P2, wa: number, wb: number): THREE.Shape {
  const l = Math.hypot(b.x - a.x, b.z - a.z), tx = (b.x - a.x) / l, tz = (b.z - a.z) / l, nx = -tz, nz = tx, pts: P2[] = [];
  pts.push({ x: a.x + (nx * wa) / 2, z: a.z + (nz * wa) / 2 });
  for (let i = 0; i <= 10; i++) { const t = Math.PI / 2 - (i / 10) * Math.PI; pts.push({ x: b.x + (nx * Math.sin(t) + tx * Math.cos(t)) * (wb / 2), z: b.z + (nz * Math.sin(t) + tz * Math.cos(t)) * (wb / 2) }); }
  pts.push({ x: a.x - (nx * wa) / 2, z: a.z - (nz * wa) / 2 });
  return shapeOf(pts);
}

function jewel(b: Builder, x: number, y: number, z: number, r = 0.95, color: string = E.garnet): void {
  b.cylinder(metal, r + 0.55, 0.35, { x, y, z }, { sides: 14, color: M.brassDeep });
  b.add(enamel, new THREE.SphereGeometry(r, 12, 6, 0, TAU, 0, Math.PI / 2), { x, y: y + 0.3, z, scale: [1, 0.75, 1] }, color);
}
function screw(b: Builder, x: number, y: number, z: number, turn: number, r = 0.85): void {
  b.cylinder(metal, r, 0.4, { x, y, z }, { sides: 12, color: M.blued });
  b.box(metal, r * 1.7, 0.12, 0.26, { x, y: y + 0.36, z, yaw: turn }, M.dark);
}
function pillar(b: Builder, m: THREE.Material, x: number, z: number, y1: number, y0 = TOP - 0.3): void {
  const h = y1 - y0;
  b.add(m, lathe([[1.75, 0], [1.75, 0.75], [1.05, 1.25], [0.82, h - 1.5], [1.45, h - 0.7], [1.45, h]], 10), { x, y: y0, z }, M.brassDeep);
}

/** Up to `n` pillars under a frame, on places where it is solid, as far from the belts and from each other as can be. */
function pillars(k: Kit, solid: (x: number, z: number) => boolean, n: number, radii?: readonly number[], y1 = UNDER + 0.2): P2[] {
  const free: P2[] = [];
  for (const r of radii ?? Array.from({ length: 22 }, (_, i) => 4 + i * 0.9)) for (let a = 0; a < 360; a += 6) { const q = pol(a, r); if (solid(q.x, q.z) && beltDistance(k.belts, q.x, q.z) > BELT.width / 2 + 2.4) free.push(q); }
  const out: P2[] = [];
  while (out.length < n && free.length > 0) {
    let best = free[0]!, score = -1;
    for (const q of free) { const s = out.length === 0 ? Math.hypot(q.x, q.z) : Math.min(...out.map(o => Math.hypot(o.x - q.x, o.z - q.z))); if (s > score) { score = s; best = q; } }
    if (out.length > 0 && score < 9) break;
    out.push(best);
  }
  for (const q of out) pillar(k.b, metal, q.x, q.z, y1);
  return out;
}

/** The ring a dial sits in. */
function seatRing(k: Kit, s: P2): void {
  k.b.add(metal, lathe([[5.45, 0], [5.45, 0.55], [6.05, 0.75], [6.75, 0.55], [6.95, 0]], 28), { x: s.x, y: DECK - 0.02, z: s.z }, M.brassDeep);
}

/** A fixed length of track, as the belts are: rails, a dark bed, brass arrows along the way material goes. */
function track(k: Kit, pts: readonly P2[], outward: boolean, o: { arrows?: number; from?: number } = {}): void {
  const line = onGround(pts, TOP - 0.02);
  for (const s of [-1, 1]) k.b.add(k.low, tint(sweepLine(line, s < 0 ? [[-4.3, 0], [-4.3, 1.75], [-3.5, 1.75], [-3.5, 0]] : [[3.5, 0], [3.5, 1.75], [4.3, 1.75], [4.3, 0]]), M.rail));
  k.b.add(k.lowEnamel, tint(sweepLine(line, [[-3.5, 0], [-3.5, STUB], [3.5, STUB], [3.5, 0]]), E.ebony));
  const len: number[] = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z));
  const total = len[len.length - 1]!, n = o.arrows ?? Math.max(1, Math.round((total - (o.from ?? 0)) / 6.5));
  const v = new THREE.Shape([[0, 1.5], [2.7, -0.7], [2.7, -1.9], [0, 0.3], [-2.7, -1.9], [-2.7, -0.7]].map(([x, y]) => new THREE.Vector2(x, y)));
  const arrow = lying(v, 0.28);
  for (let j = 0; j < n; j++) {
    const at = (o.from ?? 0) + ((j + 0.5) / n) * (total - (o.from ?? 0));
    let i = 1;
    while (i < pts.length - 1 && len[i]! < at) i++;
    const a = pts[i - 1]!, c = pts[i]!, t = (at - len[i - 1]!) / (len[i]! - len[i - 1]! || 1), dx = (c.x - a.x) * (outward ? 1 : -1), dz = (c.z - a.z) * (outward ? 1 : -1);
    k.b.add(k.low, arrow, { x: a.x + (c.x - a.x) * t, y: TOP + STUB, z: a.z + (c.z - a.z) * t, yaw: Math.atan2(-dx, -dz) }, M.brass);
  }
}

/** The line of a stub, from the tile's edge at its connection point to its inner end. */
function stubLine(p: PieceInfo, s: Stub, more = 0): P2[] {
  const q = p.ports.find(x => x.pos === s.pos)!, at = (d: number): P2 => ({ x: s.start.x + s.dir.x * d, z: s.start.z + s.dir.z * d });
  return resample([{ x: q.x, z: q.z }, { x: q.x - q.nx * 2.4, z: q.z - q.nz * 2.4 }, at(5), at(s.length + more)], 2.2);
}

/** Inputs and the output: a track each, and the little brass house it runs into. */
function stubs(k: Kit, reach = 0): void {
  for (const s of k.p.stubs) {
    const line = stubLine(k.p, s, reach);
    // Pointing out of the tile along the line is "against" for an input.
    track(k, [...line].reverse(), s.kind === 'output', { arrows: 2 });
    const e = line[line.length - 1]!, yaw = Math.atan2(-s.dir.x, -s.dir.z), h = 6.4;
    k.b.box(k.low, 9.4, h, 3.4, { x: e.x + s.dir.x * 1.2, y: TOP - 0.3, z: e.z + s.dir.z * 1.2, yaw }, M.bronze);
    k.b.box(k.lowEnamel, 7, h - 2.2, 0.5, { x: e.x - s.dir.x * 0.55, y: TOP + STUB, z: e.z - s.dir.z * 0.55, yaw }, '#0c0907');
    k.b.box(k.low, 10.2, 0.7, 4.2, { x: e.x + s.dir.x * 1.2, y: TOP - 0.3 + h, z: e.z + s.dir.z * 1.2, yaw }, M.brass);
  }
}

/** A wheel hung under a frame at (x, z), turning; its arbor reaches up to the frame. */
function hung(k: Kit, x: number, z: number, teeth: number, r: number, w: number, phase: number, o: WheelOptions & { color?: string; y?: number; arbor?: number } = {}): THREE.Group {
  const g = new Builder(), y = o.y ?? WHEELS;
  g.add(metal, wheelOf(teeth, r, 0.9, o.color ?? M.brass, { spokes: o.spokes ?? 5, ...(o.escape ? { escape: true } : {}), ...(o.rim ? { rim: o.rim } : {}) }));
  g.cylinder(metal, Math.max(1, r * 0.2), 1.5, { y: -0.3 }, { sides: 12, color: M.steel });
  g.cylinder(metal, 0.5, (o.arbor ?? UNDER) - y, {}, { sides: 8, color: M.steel });
  const m = spin(g.build(), k.on ? w : 0, phase);
  m.position.set(x, y, z);
  k.movers.push(m);
  return m;
}

// ── The buildings ───────────────────────────────────────────────────────────────────────────────

const SEATS: Record<string, readonly P2[]> = {
  plateFact: [{ x: -14.6, z: 2.5 }, { x: 0, z: 2.5 }, { x: 14.6, z: 2.5 }],
  sphereFact: [pol(270, 11.4), pol(30, 11.4), pol(150, 11.4)],
  tesseractFact: [pol(90, 12.2), pol(210, 12.2), pol(330, 12.2)],
  powerPlant: [pol(0, 19), pol(120, 19), pol(240, 19)],
};
/** Where the worker stands: a brass step on the frame. */
const PERCH: Record<string, P2> = { plateFact: { x: 0, z: 14.4 }, sphereFact: pol(90, 17.8), tesseractFact: pol(30, 18.2), powerPlant: pol(300, 19.6) };

export function seatsOf(p: PieceInfo): Seat[] {
  return (SEATS[p.kind] ?? []).map(s => ({ x: s.x, y: DECK + 0.12, z: s.z, faces: 'fixed' as const }));
}
export const perchOf = (p: PieceInfo): { x: number; y: number; z: number } | null => { const q = PERCH[p.kind]; return q ? { x: q.x, y: DECK + 0.78, z: q.z } : null; };

/** A three-leaved outline: radius a + b cos 3(angle - lobe). */
function trefoil(a: number, b: number, lobe: number): P2[] {
  return Array.from({ length: 84 }, (_, i) => { const t = (i / 84) * 360; return pol(t, a + b * Math.cos((3 * (t - lobe) * Math.PI) / 180)); });
}
const inTrefoil = (a: number, b: number, lobe: number, x: number, z: number, margin: number): boolean =>
  Math.hypot(x, z) < a + b * Math.cos(3 * (Math.atan2(z, x) - (lobe * Math.PI) / 180)) - margin;

function perch(k: Kit, from: P2): void {
  const q = PERCH[k.p.kind]!;
  k.b.add(metal, plateOf(finger(from, q, 4.2, 9), DECK - 0.14, 0.9), undefined, M.brassDeep);
  k.b.add(metal, lathe([[3.3, 0], [3.3, 0.25], [3.9, 0.25], [3.9, 0]], 20), { x: q.x, y: DECK + 0.74, z: q.z }, M.brass);
}

function plateFactory(k: Kit): void {
  const { b } = k, seats = SEATS['plateFact']!;
  // The bar: one bridge with three rings.
  const bar = new THREE.Shape();
  bar.absarc(-14.6, -2.5, 7.9, Math.PI / 2, (Math.PI * 3) / 2, false); bar.absarc(14.6, -2.5, 7.9, -Math.PI / 2, Math.PI / 2, false); bar.closePath();
  for (const s of seats) bar.holes.push(holeAt(s.x, s.z, 5.4));
  b.add(metal, plateOf(bar, UNDER, DECK - UNDER), undefined, M.brass);
  for (const s of seats) seatRing(k, s);
  // The great wheel under its cock, and the pinion it drives.
  const W = { x: 0, z: -9.6 }, side = k.variant % 2 ? -1 : 1, w = 0.42;
  hung(k, W.x, W.z, 36, 13, w, 0.07, k.variant % 2 ? { spokes: 8, arbor: DECK, color: M.rose, rim: 2.4 } : { spokes: 6, arbor: DECK });
  if (k.variant % 2) for (const x of [-21.4, 21.4]) jewel(b, x, DECK, 2.5, 0.8); else for (const x of [-21.4, 21.4]) screw(b, x, DECK, 2.5, x);
  b.add(metal, plateOf(finger({ x: 0, z: -4 }, W, 6.4, 5), DECK - 0.1, 1), undefined, M.brassDeep);
  jewel(b, W.x, DECK + 0.9, W.z, 1.15);
  screw(b, -1.7, DECK + 0.9, -4.6, 0.6, 0.7); screw(b, 1.7, DECK + 0.9, -4.6, 2, 0.7);
  const P = { x: side * 13.7, z: -18.95 };
  if (beltDistance(k.belts, P.x, P.z) > 7.2) {
    hung(k, P.x, P.z, 10, 3.61, (-w * 36) / 10, meshPhase(W.x, W.z, 36, 0.07, P.x, P.z, 10), { spokes: 0, color: M.steel, arbor: WHEELS + 3.4 });
    pillar(b, metal, P.x, P.z, WHEELS);
    jewel(b, P.x, WHEELS + 3.3, P.z, 0.8);
  }
  perch(k, { x: 0, z: 9 });
  pillars(k, (x, z) => Math.abs(z - 2.5) < 6.3 && Math.abs(x) < 21 && seats.every(s => Math.hypot(s.x - x, s.z - z) > 8.4), 4);
  stubs(k);
}

/** Sun and planets hung under a three-leaved frame, their cocks on top. Returns the sun. */
function train(k: Kit, sunTeeth: number, planetTeeth: number, module: number, valleys: readonly number[], w: number, planet: string = M.rose): THREE.Group {
  const rs = (sunTeeth * module) / 2, rp = (planetTeeth * module) / 2, d = rs + rp;
  const sun = hung(k, 0, 0, sunTeeth, rs, w, 0.1, { spokes: 4, color: M.bronze });
  for (const a of valleys) {
    const q = pol(a, d);
    hung(k, q.x, q.z, planetTeeth, rp, (-w * sunTeeth) / planetTeeth, meshPhase(0, 0, sunTeeth, 0.1, q.x, q.z, planetTeeth), { spokes: k.variant % 2 ? 3 : 5, arbor: DECK, color: planet });
    k.b.add(metal, plateOf(finger(pol(a, 4.4), pol(a, d + 0.4), 4.4, 3.6), DECK - 0.1, 0.9), undefined, M.brassDeep);
    jewel(k.b, q.x, DECK + 0.8, q.z);
    const s = pol(a, 6.4); screw(k.b, s.x, DECK + 0.8, s.z, a);
  }
  return sun;
}

function sphereFactory(k: Kit): void {
  const { b } = k, seats = SEATS['sphereFact']!, A = 13.7, B = 5.6;
  const f = shapeOf(trefoil(A, B, 270));
  for (const s of seats) f.holes.push(holeAt(s.x, s.z, 5.4));
  f.holes.push(holeAt(0, 0, 3.7));
  b.add(metal, plateOf(f, UNDER, DECK - UNDER), undefined, M.brass);
  for (const s of seats) seatRing(k, s);
  const second = k.variant % 2 === 1, sun = train(k, 24, 18, 7 / 12, [90, 210, 330], 0.5, second ? M.steel : M.rose);
  perch(k, pol(90, 12));
  // The governor in its glass: two balls flung out as it turns.
  const g = new Builder(), top = DECK - WHEELS + 7.2;
  g.cylinder(metal, 0.42, top, { y: 0.5 }, { sides: 8, color: M.steel });
  g.cylinder(metal, 1.1, 0.7, { y: top - 0.2 }, { sides: 10, color: M.brass });
  g.cylinder(metal, 1.3, 0.6, { y: DECK - WHEELS + 1.6 }, { sides: 10, color: M.brass });
  for (let i = 0, n = second ? 3 : 2; i < n; i++) {
    const a = (i * TAU) / n, cx = Math.cos(a), cz = Math.sin(a);
    g.add(metal, tube([{ x: 0, y: top, z: 0 }, { x: cx * 1.6, y: top - 1.3, z: cz * 1.6 }, { x: cx * 2.7, y: top - 3.4, z: cz * 2.7 }], 0.24, { sides: 5 }), undefined, M.steel);
    g.add(metal, tube([{ x: cx * 2.7, y: top - 3.4, z: cz * 2.7 }, { x: cx * 1.2, y: DECK - WHEELS + 2, z: cz * 1.2 }], 0.2, { sides: 5 }), undefined, M.steel);
    g.add(metal, new THREE.SphereGeometry(second ? 1.1 : 1.25, 14, 10), { x: cx * 2.7, y: top - 3.4, z: cz * 2.7 }, second ? M.rose : M.brass);
  }
  sun.add(...g.build().children);
  b.add(metal, lathe([[3.7, 0], [3.7, 0.7], [4.5, 0.7], [4.9, 0.35], [4.9, 0]], 28), { y: DECK - 0.02 }, M.brassDeep);
  if (second) {
    // A cage instead of the glass.
    for (let i = 0; i < 4; i++) { const a = (i * TAU) / 4 + 0.5; b.cylinder(metal, 0.3, 8, { x: 4.3 * Math.cos(a), y: DECK + 0.5, z: 4.3 * Math.sin(a) }, { sides: 6, color: M.brass }); }
    b.add(metal, new THREE.TorusGeometry(4.3, 0.38, 6, 28).rotateX(Math.PI / 2), { y: DECK + 8.5 }, M.brass);
  } else {
    const dome = new THREE.Mesh(lathe([[4.25, 0], [4.25, 4.2], [4.0, 5.6], [3.2, 6.9], [1.9, 7.7], [0.01, 8]], 24).translate(0, DECK + 0.6, 0), glass);
    dome.userData['shadow'] = false;
    k.movers.push(dome);
    b.add(metal, new THREE.SphereGeometry(0.55, 8, 6), { y: DECK + 8.7 }, M.brass);
  }
  pillars(k, (x, z) => inTrefoil(A, B, 270, x, z, 1.7) && Math.hypot(x, z) > 15.6, 3);
  stubs(k);
}

function tesseractFactory(k: Kit): void {
  const { b } = k, seats = SEATS['tesseractFact']!, A = 14.3, B = 5.7;
  const f = shapeOf(trefoil(A, B, 90));
  for (const s of seats) f.holes.push(holeAt(s.x, s.z, 5.4));
  // Pierced, as the best work is: an eye beside each ring.
  for (const a of [90, 210, 330]) for (const s of [-34, 34]) { const q = pol(a + s, 13.2); f.holes.push(holeAt(q.x, q.z, 1.25)); }
  b.add(metal, plateOf(f, UNDER, DECK - UNDER), undefined, M.brass);
  for (const s of seats) seatRing(k, s);
  const second = k.variant % 2 === 1;
  train(k, 22, 18, 7 / 12, [30, 150, 270], 0.46, second ? M.steel : M.rose);
  perch(k, pol(30, 12));
  // The great ring the frame rides in, turning slowly round the whole work.
  const great = spin(new THREE.Mesh(wheelOf(64, 20.3, 1, second ? M.brassDeep : M.bronze, { bore: 18.7 }), metal), k.on ? 0.1 : 0, 0);
  great.position.y = UNDER - 1.05;
  k.movers.push(great);
  // A balance beating on the second cock.
  const bal = new Builder(), q = pol(second ? 270 : 150, 15.2);
  bal.add(metal, new THREE.TorusGeometry(3.1, 0.42, 6, 28).rotateX(Math.PI / 2), { y: 0.5 }, M.brass);
  bal.box(metal, 6.2, 0.34, 0.6, { y: 0.33 }, M.brass);
  bal.cylinder(metal, 0.7, 1, {}, { sides: 8, color: M.steel });
  for (const a of [0.6, 2.2, 3.7, 5.3]) bal.cylinder(metal, 0.36, 0.7, { x: 3.1 * Math.cos(a), y: 0.2, z: 3.1 * Math.sin(a) }, { sides: 6, color: M.steel });
  const balance = swing(bal.build(), k.on ? 5.2 : 0, 1.9, 0.4);
  balance.position.set(q.x, DECK + 1.1, q.z);
  k.movers.push(balance);
  b.add(metal, tube(Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * TAU * 3, r = 0.5 + (i / 40) * 1.9; return { x: q.x + r * Math.cos(a), y: DECK + 1.05, z: q.z + r * Math.sin(a) }; }), 0.11, { sides: 4, segments: 60 }), undefined, M.blued);
  // An upright wheel on the third.
  const u = pol(second ? 150 : 270, 15.6), up = new THREE.Group(), uw = new Builder();
  uw.add(metal, wheelOf(16, 4, 0.8, M.rose, { spokes: 4 }), { y: -0.4 });
  uw.cylinder(metal, 0.45, 3.2, { y: -1.6 }, { sides: 6, color: M.steel });
  up.position.set(u.x, DECK + 5.7, u.z); up.rotation.x = Math.PI / 2; up.rotation.order = 'YXZ'; up.rotation.y = second ? Math.PI / 3 : 0;
  up.add(spin(uw.build(), k.on ? 1.3 : 0, 0.2));
  k.movers.push(up);
  for (const s of [-1.5, 1.5]) { const dx = second ? Math.sin(Math.PI / 3) : 0, dz = second ? Math.cos(Math.PI / 3) : 1; b.cylinder(metal, 0.5, 5.6, { x: u.x + dx * s, y: DECK + 0.6, z: u.z + dz * s }, { sides: 6, color: M.brassDeep }); }

  // The column: a cone of wheels, then the arms of the orrery, then the sphere of rings.
  const colTop = 21.4, yc = colTop + 8.4;
  b.add(metal, lathe([[3.4, 0], [3.4, 0.6], [2.1, 1.1], [1.5, 1.6], [1.25, colTop - DECK - 1], [1.9, colTop - DECK - 0.4], [1.9, colTop - DECK]], 16), { y: DECK }, M.brass);
  const stack = new Builder();
  stack.add(metal, wheelOf(20, 4.8, 0.9, M.brass, { spokes: 4 }), { y: 0 });
  stack.add(metal, wheelOf(16, 3.7, 0.9, M.rose, { spokes: 4 }), { y: 1.4 });
  stack.add(metal, wheelOf(12, 2.7, 0.9, M.steel, {}), { y: 2.8 });
  const st = spin(stack.build(), k.on ? -0.7 : 0, 0.3);
  st.position.y = DECK + 1.2;
  k.movers.push(st);
  const arm = (r: number, drop: number, ball: number, color: string, enamelled: boolean, y: number, w: number, ph: number): void => {
    const a = new Builder();
    a.add(metal, new THREE.TorusGeometry(1.75, 0.3, 5, 16).rotateX(Math.PI / 2), {}, M.steel);
    a.add(metal, tube([{ x: 1.5, y: 0, z: 0 }, { x: r, y: 0, z: 0 }, { x: r, y: drop, z: 0 }], 0.24, { sides: 5, segments: 10 }), undefined, M.steel);
    a.add(metal, tube([{ x: -1.5, y: 0, z: 0 }, { x: -r * 0.55, y: 0, z: 0 }], 0.24, { sides: 5, segments: 2 }), undefined, M.steel);
    a.add(enamelled ? enamel : metal, new THREE.SphereGeometry(ball, 14, 10), { x: r, y: drop, z: 0 }, color);
    a.add(metal, new THREE.SphereGeometry(ball * 0.55, 10, 8), { x: -r * 0.55, y: 0, z: 0 }, M.brass);
    const m = spin(a.build(), k.on ? w : 0, ph);
    m.position.y = y;
    k.movers.push(m);
  };
  arm(11.8, 2.2, 1.5, M.brass, false, colTop - 2.2, 0.5, 0.4);
  arm(9, 3, 1.2, E.garnet, true, colTop - 1.5, -0.33, 2.6);
  arm(6.6, 3.8, 0.95, M.steel, false, colTop - 0.8, 0.9, 4.4);
  // The yoke, the hoop over it, and the rings turning one within the other.
  const hoop: { x: number; y: number; z: number }[] = [{ x: 0, y: colTop, z: 0 }];
  for (let i = 0; i <= 36; i++) { const a = -Math.PI / 2 + 0.28 + (i / 36) * (TAU - 0.56); hoop.push({ x: 8.5 * Math.cos(a), y: yc + 8.5 * Math.sin(a), z: 0 }); }
  hoop.push({ x: 0, y: colTop, z: 0 });
  b.add(metal, tube(hoop, 0.42, { sides: 6, segments: 72 }), undefined, M.brass);
  const ring = (r: number, color: string): THREE.Mesh => new THREE.Mesh(tint(new THREE.TorusGeometry(r, 0.42, 6, 44), color), metal);
  // The outer ring turns about the line through the hoop's two sides.
  const tip = new THREE.Group();
  tip.position.y = yc; tip.rotation.z = Math.PI / 2;
  const a1 = spin(new THREE.Group(), k.on ? 0.55 : 0, 0.9);
  a1.add(ring(7.6, second ? M.rose : M.brassDeep));
  const tilt2 = new THREE.Group(); tilt2.rotation.z = Math.PI / 2;
  const a2 = spin(new THREE.Group(), k.on ? -0.8 : 0, 1.1);
  a2.add(ring(6.5, M.steel));
  const tilt3 = new THREE.Group(); tilt3.rotation.z = Math.PI / 2;
  const a3 = spin(new THREE.Group(), k.on ? 1.1 : 0, 0.7);
  a3.add(ring(5.4, second ? M.brass : M.rose));
  // The tesseract itself: a cube in a cube, its corners joined, its heart alight.
  const core = new Builder(), o = 2.7, i = 1.35, w = 0.42;
  core.box(ember, i * 2, i * 2, i * 2, { y: -i });
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    core.add(metal, tube([{ x: sx * i, y: sy * i, z: sz * i }, { x: sx * o, y: sy * o, z: sz * o }], 0.17, { sides: 4, segments: 1 }), undefined, M.brass);
    if (sx > 0) core.box(enamel, o * 2 + w, w, w, { x: 0, y: sy * o - w / 2, z: sz * o }, E.tesseract);
    if (sy > 0) core.box(enamel, w, o * 2 + w, w, { x: sx * o, y: -o - w / 2, z: sz * o }, E.tesseract);
    if (sz > 0) core.box(enamel, w, w, o * 2 + w, { x: sx * o, y: sy * o - w / 2, z: 0 }, E.tesseract);
  }
  const tess = spin(core.build(), k.on ? 0.9 : 0, 0.6);
  const lean = new THREE.Group(); lean.rotation.set(0.62, 0, 0.5); lean.add(tess);
  a3.add(lean); tilt3.add(a3); a2.add(tilt3); tilt2.add(a2); a1.add(tilt2); tip.add(a1);
  k.movers.push(tip);
  // A star on top: the sign of what is made here.
  b.add(metal, standing(signShape('tesseract', 5), 0.6), { y: yc + 11 }, M.brass);
  b.add(metal, standing(signShape('tesseract', 5), 0.6), { y: yc + 11, yaw: Math.PI / 2 }, M.brass);
  pillars(k, (x, z) => inTrefoil(A, B, 90, x, z, 1.7) && Math.hypot(x, z) > 16.6, 3);
  stubs(k);
}

function powerPlant(k: Kit): void {
  const { b } = k, seats = SEATS['powerPlant']!, R = 12.6;
  // The collar that carries the three rings, and the barrel turning in it.
  const collar = new THREE.Shape();
  collar.absarc(0, 0, R + 3.4, 0, TAU, false);
  collar.holes.push(holeAt(0, 0, R + 1));
  b.add(metal, plateOf(collar, UNDER, DECK - UNDER), undefined, M.brass);
  for (const s of seats) {
    const a = Math.atan2(s.z, s.x), ear = new THREE.Shape();
    ear.absarc(s.x, -s.z, 7.5, 0, TAU, false);
    ear.holes.push(holeAt(s.x, s.z, 5.4));
    b.add(metal, plateOf(ear, UNDER + 0.02, DECK - UNDER), undefined, M.brass);
    seatRing(k, s);
    const q = { x: Math.cos(a) * (R + 1.7), z: Math.sin(a) * (R + 1.7) }; screw(b, q.x - Math.sin(a) * 3, DECK, q.z + Math.cos(a) * 3, a); screw(b, q.x + Math.sin(a) * 3, DECK, q.z - Math.cos(a) * 3, a + 1);
  }
  const w = 0.16, drum = new Builder(), y0 = WHEELS - 1.2;
  drum.add(metal, lathe([[0.6, 0.5], [R - 1.1, 0.5], [R - 1.1, 5.1], [R, 5.1], [R, 0], [0.6, 0]], 40), {}, M.brassDeep);
  drum.add(metal, wheelOf(54, R + 0.35, 1.1, M.brass, { bore: R - 0.4 }), { y: 0.2 });
  // The mainspring: what there is of power in this world, and it glows.
  const coil: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i <= 150; i++) { const a = (i / 150) * TAU * 4.6, r = 2 + (i / 150) * (R - 3.6); coil.push({ x: r * Math.cos(a), y: 0.7, z: r * Math.sin(a) }); }
  drum.add(ember, sweepLine(coil, [[-0.3, 0], [-0.3, 3.7], [0.3, 3.7], [0.3, 0]], { caps: true }));
  const barrel = spin(drum.build(), k.on ? w : 0, 0);
  barrel.position.y = y0;
  k.movers.push(barrel);
  // The key that winds it, on a ratchet wheel.
  const key = new Builder();
  key.add(metal, wheelOf(14, 3.3, 0.8, M.steel, { escape: true }), { y: 4.6 });
  key.cylinder(metal, 0.95, 12.6, { y: 0.6 }, { sides: 10, color: M.steel });
  key.cylinder(metal, 1.6, 1, { y: 5.3 }, { sides: 12, color: M.brass });
  if (k.variant % 2) {
    // A crank instead of a key.
    key.add(metal, new THREE.CylinderGeometry(0.75, 0.75, 11, 10).rotateZ(Math.PI / 2), { y: 13.6 }, M.brass);
    for (const s of [-1, 1]) key.add(metal, new THREE.SphereGeometry(1.7, 12, 10), { x: s * 5.5, y: 13.6 }, M.rose);
    key.add(metal, new THREE.SphereGeometry(1.4, 12, 10), { y: 13.6 }, M.brass);
  } else {
    for (const s of [-1, 1]) key.add(metal, new THREE.TorusGeometry(2.5, 0.72, 8, 22), { x: s * 3.05, y: 15.2, scale: [1, 1.25, 0.8] }, M.brass);
    key.box(metal, 3.2, 1.5, 1.2, { y: 13.2 }, M.brass);
  }
  const kk = spin(key.build(), k.on ? -0.5 : 0, 0.6);
  kk.position.y = y0;
  k.movers.push(kk);
  // A click on the ratchet, and a pinion that takes the power off the barrel.
  const P = pol(60, R + 0.35 + 2.33);
  if (beltDistance(k.belts, P.x, P.z) > 6.6) {
    const pin = hung(k, P.x, P.z, 10, 2.33, (-w * 54) / 10, meshPhase(0, 0, 54, 0, P.x, P.z, 10), { spokes: 0, color: M.steel, y: y0 + 0.2, arbor: DECK + 2.2 });
    pin.add(new THREE.Mesh(wheelOf(16, 3.7, 0.7, M.rose, { spokes: 4 }).clone().translate(0, DECK + 1.2 - (y0 + 0.2), 0), metal));
    pillar(b, metal, P.x, P.z, y0 + 0.2);
  }
  perch(k, pol(300, R + 2));
  // The barrel hides the belts under it: a light in each belt's colour where it goes in and where it comes out.
  const rim = Array.from({ length: 36 }, (_, i) => pol(i * 10, R + 3.4));
  for (const belt of k.belts) for (const c of beltCrossings(rim, belt)) {
    const d = Math.hypot(c.x, c.z), x = (c.x / d) * (R + 2.2), z = (c.z / d) * (R + 2.2);
    if (seats.some(q => Math.hypot(q.x - x, q.z - z) < 7.6)) continue;
    b.cylinder(metal, 1.5, 0.4, { x, y: DECK, z }, { sides: 14, color: M.brassDeep });
    b.add(lamp, new THREE.SphereGeometry(1.05, 12, 6, 0, TAU, 0, Math.PI / 2), { x, y: DECK + 0.3, z, scale: [1, 0.8, 1] }, belt.color);
  }
  pillars(k, () => true, 5, [R + 2.15]);
  stubs(k, -1.5);
}

function mineWorks(k: Kit): void {
  const { b, p } = k, c = p.hexCentres[0]!, n = Number(p.kind.slice(-1));
  // The pit: brass steps down to the ore.
  const steps: [number, number][] = [[16.3, TOP - 0.3], [16.3, 5.2], [15.6, 5.8], [14.9, 5.8], [14.9, TOP], [13.2, TOP], [13.2, 2.35], [11.3, 2.35], [11.3, 1.7], [9.3, 1.7], [9.3, 1.05], [7.2, 1.05], [7.2, 0.45], [0.01, 0.45]];
  const pit = lathe(steps, 48), col = pit.getAttribute('position') as THREE.BufferAttribute, cs = new Float32Array(col.count * 3), ca = new THREE.Color(M.brass), cb = new THREE.Color(M.bronze), cd = new THREE.Color('#2a2118');
  for (let i = 0; i < col.count; i++) { const y = col.getY(i), r = Math.hypot(col.getX(i), col.getZ(i)), t = r < 7.3 && y < 0.5 ? cd : y < TOP - 0.05 ? cb.clone().lerp(ca, Math.max(0, (y - 0.4) / 2.6) * 0.6) : ca; cs.set([t.r, t.g, t.b], i * 3); }
  pit.setAttribute('color', new THREE.BufferAttribute(cs, 3));
  b.add(metal, pit, { x: c.x, z: c.z });
  for (let i = 0; i < 24; i++) { const a = k.rng() * TAU, r = Math.sqrt(k.rng()) * 5.4, s = 1.1 + k.rng() * 1.5; b.add(enamel, new THREE.TetrahedronGeometry(s), { x: c.x + r * Math.cos(a), y: 0.5 + s * 0.42 + (5.4 - r) * 0.22, z: c.z + r * Math.sin(a), yaw: k.rng() * 6, pitch: k.rng() * 6 }, i % 5 === 0 ? '#c4f5b4' : E.ore); }
  // Its wheels: one, two or three, one above the other: that is how the mines are told apart.
  let w = 0.3, y = 6.9;
  ([[12, 11.8], [10, 8.2], [8, 4.9]] as const).slice(0, n).forEach(([teeth, r], i) => {
    const g = new Builder();
    g.add(metal, wheelOf(teeth * 2, r, 0.9, i === 1 ? M.rose : M.brass, { escape: true, spokes: i === 2 ? 3 : 4, rim: 1.3 }));
    g.cylinder(metal, 1.5 - i * 0.25, 2.2, { y: -0.6 }, { sides: 10, color: M.steel });
    const m = spin(g.build(), w, i * 0.7);
    m.position.set(c.x, y, c.z);
    k.movers.push(m);
    w *= -1.7; y += 2;
  });
  b.cylinder(metal, 0.8, y - 0.5, { x: c.x, y: 0.4, z: c.z }, { sides: 10, color: M.steel });
  jewel(b, c.x, y - 0.2, c.z, 1.2, n === 3 ? E.garnet : n === 2 ? E.cream : E.garnet);
  // The ways out: a track to each exit.
  for (const t of p.tracks) {
    const pts = t.points.length > 2 ? resample(t.points, 2.4) : [...t.points], a = pts[0]!, d = Math.hypot(a.x - c.x, a.z - c.z);
    // Start just under the pit's rim.
    const first = { x: c.x + ((a.x - c.x) * 16) / d, z: c.z + ((a.z - c.z) * 16) / d };
    track(k, [first, ...pts.slice(1)], true, t.points.length > 2 ? {} : { arrows: 2 });
  }
  for (const s of p.mineSlots) b.add(metal, lathe([[10.1, 0], [10.1, 0.5], [10.7, 0.5], [11, 0]], 40), { x: s.x, y: TOP - 0.02, z: s.z }, M.brass);
}

/** The loose wheel work that lies on some blanks, where no belt is in its way. */
function blankWorks(k: Kit): void {
  const { b, variant } = k, clear = (x: number, z: number, r: number): boolean => beltDistance(k.belts, x, z) > r + BELT.width / 2 + 0.8;
  if (variant % 5 === 2 && clear(0, 0, 10)) {
    const a = { x: -3.4, z: 0.6 }, c = { x: 5.25, z: -1.9 }, w = 0.5;
    const one = (q: P2, teeth: number, r: number, speed: number, ph: number, color: string): void => {
      const m = spin(new THREE.Mesh(wheelOf(teeth, r, 0.7, color, { spokes: 4 }), metal), speed, ph);
      m.position.set(q.x, TOP + 0.25, q.z); k.movers.push(m);
      b.cylinder(metal, 0.9, 1.2, { x: q.x, y: TOP, z: q.z }, { sides: 10, color: M.steel });
    };
    one(a, 20, 6, w, 0, M.brass);
    one(c, 10, 3, -w * 2, meshPhase(a.x, a.z, 20, 0, c.x, c.z, 10), M.rose);
  }
  if (variant % 5 === 4 && clear(0, 0, 7)) { jewel(b, 0, TOP, 0, 1.5); for (let i = 0; i < 3; i++) { const q = pol(i * 120 + 30, 9.4); if (clear(q.x, q.z, 1)) screw(b, q.x, TOP, q.z, i); } }
  if (variant % 5 === 0 && clear(0, 0, 2)) jewel(b, 0, TOP, 0, 1.2);
  if (variant % 5 === 3) for (const q of [pol(40, 13.5), pol(220, 13.5)]) if (clear(q.x, q.z, 1)) screw(b, q.x, TOP, q.z, q.x);
}

export function buildPiece(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  const { material, painted } = topOf(p, variant), b = new Builder(), mine = p.mineSlots.length > 0;
  const k: Kit = { p, b, belts, variant, rng, low: tunnelMaterial(metal, belts, { width: BELT.width + 0.5, height: 7.6, inside: '#241a10' }), lowEnamel: tunnelMaterial(enamel, belts, { width: BELT.width + 0.5, height: 7.6, inside: '#0c0907' }), on: filled > 0, movers: [] };
  b.add(material, mapUv(flatTop(p, TOP, mine ? [circle(p.hexCentres[0]!.x, p.hexCentres[0]!.z, 14.9, 48)] : []), painted));
  b.add(wood, sides(p, 0, TOP), undefined, E.walnutDark);
  if (p.kind === 'plateFact') plateFactory(k);
  else if (p.kind === 'sphereFact') sphereFactory(k);
  else if (p.kind === 'tesseractFact') tesseractFactory(k);
  else if (p.kind === 'powerPlant') powerPlant(k);
  else if (mine) mineWorks(k);
  else blankWorks(k);
  const root = b.build(p.kind);
  for (const m of k.movers) root.add(m);
  return root;
}
