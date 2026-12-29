// Frost Moon: the board pieces. Every building is faceted ice under snow with its own plan and its
// own light: a long slab pressing a sheet of lamp-light (Plate Factory), a three-cornered hall
// under a dome with a pearl in it (Sphere Factory), a stepped hall with buttresses and spires
// round a tall lantern in which the green heart turns (Tesseract Factory, the tallest piece), a
// field of panels of dark glass with lines of gold light, and no building (Power Plant). Whose a
// building is shows on it: the band of light round its walls and a line of light along the edge
// of its roof are the owner's.
//
// An arch in a wall is an input or the output of that building, nothing else: belts that cross its
// piece run under the snow, from a slot at one edge to a slot at the other (lib/underground.ts).
//
// A blank is flat snow and does not depend on its belts: what lies on it lies flat under them, and
// crystals stand only in the corners, where no belt can run. Signs lie in the same places on every
// piece of a kind and belts run under them.

import * as THREE from 'three';
import { edgeFrame } from '../lib/noise';
import { openSlots, outsideSlot } from '../lib/underground';
import type { P2, PieceBelt, PieceInfo, PieceKind, Seat } from '../lib/types';
import { TAU, bar, pathBelt, prism, stroke, tube } from '../shared-frost/kit';
import {
  BELT, Bag, C, GROUND, LANE, TOP, band, block, doorway, iced, meshOf, ngon, outside, pool, rim, sign, slot, snowOf, socket, spire,
  strip, stubDistance, stud, type Detail, type IceOptions, type Sign,
} from './world';
import { FIELD, INVERTER, PLATE, PODS, POWER, POWER_SIGN, RAD, SLAB, SPHERE, TESS_FOOT, oct, polar, solarRuns, ways } from './plan';

type Rng = () => number;
type V3 = readonly [number, number, number];
/** Flat faces through corners in space, each given as A, B, C, D: wound to face `facing` (a direction, or 'up'). */
function faces(quads: readonly (readonly [V3, V3, V3, V3])[], facing: V3 | 'up'): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const [A, B, Cc, D] of quads) {
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const ok = facing === 'up' ? ny > 0 : nx * facing[0] + ny * facing[1] + nz * facing[2] > 0;
    pos.push(...(ok ? [...A, ...B, ...Cc, ...A, ...Cc, ...D] : [...A, ...Cc, ...B, ...A, ...D, ...Cc]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// ── Each kind's own light ───────────────────────────────────────────────────────────────────────

interface Tint { /** Its light when somebody runs it, and when nobody does; the snow on its roofs. Pale on purpose: never a player's colour. */ readonly on: string; readonly off: string; readonly roof: string }
const TINT = {
  plateFact: { on: '#ffdc9a', off: '#b3a48c', roof: '#f7e4c0' },      // lamp-light
  sphereFact: { on: '#fbf3ff', off: '#b3aec8', roof: '#f3eef8' },     // pearl
  tesseractFact: { on: '#8dffab', off: '#7fb49c', roof: '#cdf3da' },  // the green heart
  powerPlant: { on: C.gold, off: '#a59a66', roof: '#f7e7a2' },        // gold
} as const satisfies Record<string, Tint>;

// ── Plans, heights and where the Control Modules stand (the same for every variant) ─────────────

const PLATE_TOP = oct(SLAB.l - 5.4, SLAB.d - 5.0, 2.6, SLAB.z);
/** Three corners cut short: front left, front right, back. */
const SPHERE_AT = [300, 60, 180].map(d => d * RAD);
const SPHERE_TIER = ngon(13.2, 16);
/** The Tesseract Factory's three steps (heights of their roofs above the snow) and its lantern. */
const TESS = { foot: 7.5, hall: 15, plinth: 16.4, lantern: 12 };
const TESS_HALL = ngon(13.4, 6, 0.5), TESS_PLINTH = ngon(7.4, 6, 0);
const HIGH = { sphereFact: 10 };

const seat = (x: number, y: number, z: number, scale = 0.86): Seat => ({ x, y, z, scale, faces: 'fixed' });
export function seats(p: PieceInfo): Seat[] {
  switch (p.kind) {
    case 'plateFact': return [-10.2, 0, 10.2].map(x => seat(x, TOP + SLAB.h + SLAB.tier + 0.7, SLAB.z - 0.2));
    case 'sphereFact': return SPHERE_AT.map((a) => { const q = polar(a, 15.4); return seat(q.x, TOP + HIGH.sphereFact + 0.7, q.z); });
    case 'tesseractFact': return [0, 1, 2].map((i) => { const q = polar((i * TAU) / 3, 9.9); return seat(q.x, TOP + TESS.hall + 0.7, q.z, 0.72); });
    default: return PODS.at.map(q => seat(q.x, TOP + PODS.h + 0.5, q.z));
  }
}

// ── Signs: the same places on every piece of a kind ─────────────────────────────────────────────

/** Roughly where: beside the input from the left, the one from the back left, the one from the front left; beside the output; the power in front on the right, where the building never hides it. */
const SIGN_NEAR = { input: [{ x: -26, z: -3.5 }, { x: -13, z: -27 }, { x: -13, z: 27 }], output: { x: 26, z: -3.5 }, power: { x: 14.5, z: 21.5 } } as const;
interface SignAt { readonly what: Sign; readonly x: number; readonly z: number; /** Its half width: a tablet's radius, or half the height of the bar of bolts. */ readonly r: number; /** Bolts in a row on one bar. */ readonly bolts?: number | undefined; readonly discs: readonly P2[] }
const signPlaces = new Map<PieceKind, readonly SignAt[]>();
const BOLT_STEP = 5.4;
/** Worked out once for a kind, from what never changes on it: the tile's edge, its channels and studs, the building, the worker's place. */
function signsOf(p: PieceInfo, foot: readonly P2[]): readonly SignAt[] {
  const hit = signPlaces.get(p.kind);
  if (hit) return hit;
  const slots = p.ports.filter(o => o.role === 'belt'), studs = slots.map(o => ({ x: o.hole.x + o.nx * 1.2, z: o.hole.z + o.nz * 1.2 }));
  const taken: { x: number; z: number; r: number }[] = p.meeple ? [{ x: p.meeple.x, z: p.meeple.z, r: 4.8 }] : [], out: SignAt[] = [];
  // The Power Plant's sign has its place in the yard of the solar field, which the rows keep clear.
  if (p.kind === 'powerPlant') { signPlaces.set(p.kind, [{ what: 'boltPlus', x: POWER_SIGN.x, z: POWER_SIGN.z, r: 6.6, discs: [{ x: 0, z: 0 }] }]); return signPlaces.get(p.kind)!; }
  const room = (x: number, z: number): number => {
    let c = Math.min(edgeFrame(p, x, z).d - 1.0, stubDistance(p, x, z) - LANE - 0.2, outside(foot, { x, z }) - 0.5);
    for (const q of slots) c = Math.min(c, outsideSlot(q, x, z) - 1.6);
    for (const o of studs) c = Math.min(c, Math.hypot(o.x - x, o.z - z) - 2.7);
    for (const t of taken) c = Math.min(c, Math.hypot(t.x - x, t.z - z) - t.r - 0.5);
    return c;
  };
  /** The place within 5 mm of `near` with the most room, as large as there is room for up to `want`. */
  const fit = (what: Sign, near: P2, want: number, discs: readonly P2[], bolts?: number): void => {
    let best = { x: near.x, z: near.z, r: -Infinity }, score = -Infinity;
    for (let dx = -5; dx <= 5; dx += 0.5) for (let dz = -5; dz <= 5; dz += 0.5) {
      const d = Math.hypot(dx, dz);
      if (d > 5) continue;
      let r = Infinity;
      for (const o of discs) r = Math.min(r, room(near.x + dx + o.x, near.z + dz + o.z));
      const sc = Math.min(r, want) - 0.06 * d;
      if (sc > score) { score = sc; best = { x: near.x + dx, z: near.z + dz, r }; }
    }
    const r = Math.max(want * 0.55, Math.min(want, best.r));
    for (const o of discs) taken.push({ x: best.x + o.x, z: best.z + o.z, r });
    out.push({ what, x: best.x, z: best.z, r, bolts, discs });
  };
  const here = [{ x: 0, z: 0 }];
  const want: Sign[] = p.kind === 'plateFact' ? ['ore'] : p.kind === 'sphereFact' ? ['ore', 'plate'] : ['ore', 'plate', 'sphere'];
  p.stubs.filter(s => s.kind === 'input').forEach((st, i) => { if (want[i]) fit(want[i]!, SIGN_NEAR.input[Math.min(2, st.slot)]!, 6.5, here); });
  if (p.recipe && p.stubs.some(s => s.kind === 'output')) fit(p.recipe.product, SIGN_NEAR.output, 6.5, here);
  if (p.power > 0) {
    const n = p.power, reach = (n * BOLT_STEP + 2.4) / 2 - 4.2;
    fit('bolt', SIGN_NEAR.power, 4.2, n === 1 ? here : Array.from({ length: n + 1 }, (_, i) => ({ x: (i / n - 0.5) * 2 * reach, z: 0 })), n);
  }
  signPlaces.set(p.kind, out);
  return out;
}
/** They lie on the snow: the belts run under it. */
function signs(bag: Bag, p: PieceInfo, foot: readonly P2[]): void {
  const y = TOP;
  for (const s of signsOf(p, foot)) {
    if (s.bolts === undefined) { sign(bag, s.what, s.x, y, s.z, s.r / 0.74); continue; }
    // A bar of frosted ice with the bolts let into it.
    const n = s.bolts, w = n * BOLT_STEP + 2.4, d = s.r;
    const bar8: P2[] = [{ x: -w / 2 + 1.4, z: -d }, { x: w / 2 - 1.4, z: -d }, { x: w / 2, z: -d + 1.8 }, { x: w / 2, z: d - 1.8 }, { x: w / 2 - 1.4, z: d }, { x: -w / 2 + 1.4, z: d }, { x: -w / 2, z: d - 1.8 }, { x: -w / 2, z: -d + 1.8 }];
    bag.solid(prism(bar8, 0.9), { x: s.x, y: y - 0.1, z: s.z }, C.plaque, { rough: 0.3, glow: 0.12 });
    for (let i = 0; i < n; i++) bag.sign('bolt', 7.2 * (d / 4.2), { x: s.x + (i - (n - 1) / 2) * BOLT_STEP, y: y + 0.86, z: s.z });
  }
}

/** A cube inside a cube, corner tied to corner, in light. */
function tesseractOfLight(size: number, color: string, core: string, far: boolean): THREE.Group {
  const s = new Bag(), a = size / 2, b = size * 0.27, t = size * 0.085;
  const corners = (h: number): V3[] => [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map((z): V3 => [x * h, y * h, z * h])));
  const A = corners(a), B = corners(b);
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if ([0, 1, 2].filter(q => A[i]![q] !== A[j]![q]).length === 1) s.glow(bar(A[i]!, A[j]!, t), undefined, color);
  if (!far) for (let i = 0; i < 8; i++) s.glow(bar(A[i]!, B[i]!, t * 0.55), undefined, color);
  s.glow(new THREE.BoxGeometry(b * 2, b * 2, b * 2), undefined, core);
  return s.build('tesseract');
}

/** The shine of a shell of glass or of a glow in the air: `low` at height y0, `high` at y1. */
function shell(g0: THREE.BufferGeometry, color: string, y0: number, y1: number, low: number, high: number): THREE.BufferGeometry {
  const g = g0.index ? g0.toNonIndexed() : g0, p = g.getAttribute('position'), a = new Float32Array(p.count * 3), c = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) { const f = low + (high - low) * ((p.getY(i) - y0) / (y1 - y0)) ** 2; a.set([c.r * f, c.g * f, c.b * f], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

interface Site { readonly root: THREE.Group; readonly bag: Bag; readonly p: PieceInfo; readonly foot: readonly P2[]; readonly far: boolean; readonly lit: boolean; readonly ice: IceOptions; /** The kind's light now. */ readonly on: string; /** A pale light for edges. */ readonly edge: string; /** The colour of the player who has claimed it, or null. */ readonly owner: string | null }
/** What every building begins with: snow, its pool of light, studs or, where a belt goes down, slots, channels up to the wall. */
function begin(p: PieceInfo, variant: number, belts: readonly PieceBelt[], filled: number, detail: Detail, foot: readonly P2[], reach: number, cz: number, owner: string | null): Site {
  const root = new THREE.Group(), bag = new Bag(), far = detail === 'far', lit = filled > 0, t = TINT[p.kind as keyof typeof TINT];
  root.name = p.kind;
  const open = openSlots(p, belts);
  root.add(meshOf(snowOf(p, variant, open), GROUND));
  pool(bag, 0, cz, reach + 8, t.on, lit ? 0.3 : 0.1, far);
  for (const port of p.ports) if (port.role === 'belt') { if (open.includes(port)) slot(bag, port); else stud(bag, port, far); }
  ways(p).forEach((w, i) => { doorway(bag, p.stubs[i]!.kind === 'input', w, foot, far); });
  return { root, bag, p, foot, far, lit, ice: { lit, cap: t.roof }, on: lit ? t.on : t.off, edge: lit ? C.light : '#a6c0de', owner };
}
/**
 * The band of light round a building's walls. While nobody has claimed the building it is narrow and
 * of the kind's own light (`kind`: from which height to which; null: this kind has none); once claimed
 * it is broad and of the owner's colour (`claimed`), plain as that player's belts are.
 */
function wallBand(s: Site, foot: readonly P2[], kind: readonly [number, number] | null, claimed: readonly [number, number]): void {
  if (s.owner) band(s.bag, foot, claimed[0], claimed[1], s.owner);
  else if (kind) band(s.bag, foot, kind[0], kind[1], s.on);
}
/** And a line of the owner's light on a claimed building's roof, along its edge: on the snow every player's colour shows, from every side. */
function roofLine(s: Site, roof: readonly P2[], y: number, inset = 1.3): void {
  if (s.owner) rim(s.bag, roof, y, s.owner, 1.3, inset);
}
/** And ends with its signs. */
function end(s: Site): THREE.Group {
  signs(s.bag, s.p, s.foot);
  return s.bag.build('', s.root);
}

// ── Blank ───────────────────────────────────────────────────────────────────────────────────────

/** A place 3.4 mm in from corner k of the hexagon: the middle of any belt that can be laid stays 9 mm away from it (measured over all pairs of points), so what stands within 2.5 mm of it is never in a belt's way. */
const cornerSpot = (k: number, inward = 3.4): P2 => { const a = (Math.PI / 3) * k - Math.PI / 6, r = 39.75 - inward; return { x: Math.cos(a) * r, z: Math.sin(a) * r }; };
function cornerCrystals(bag: Bag, k: number, rng: Rng, far: boolean, big = 1): void {
  const q = cornerSpot(k);
  spire(bag, 1.4 * big, (5.2 + rng() * 1.8) * big, { x: q.x, y: TOP - 0.2, z: q.z, yaw: rng() * 3, roll: (rng() - 0.5) * 0.2 }, { far, lit: big > 1 });
  for (let i = 0; i < 2; i++) { const a = rng() * TAU; spire(bag, 0.85, 2.6 + rng() * 1.6, { x: q.x + Math.cos(a) * 1.2, y: TOP - 0.2, z: q.z + Math.sin(a) * 1.2, yaw: rng() * 3, roll: (rng() - 0.5) * 0.8, pitch: (rng() - 0.5) * 0.8 }, { far }); }
}
const blanks = new Map<string, [THREE.Material, THREE.BufferGeometry][]>();
function blank(p: PieceInfo, variant: number, rng: Rng, detail: Detail): THREE.Group {
  const key = `${variant}|${detail}`;
  let made = blanks.get(key);
  if (!made) {
    const bag = new Bag(), far = detail === 'far';
    const spot = (rMax: number): P2 => { const a = rng() * TAU, r = Math.sqrt(rng()) * rMax; return { x: Math.cos(a) * r, z: Math.sin(a) * r }; };
    const f = spot(11), k0 = Math.floor(rng() * 6);
    for (const port of p.ports) if (port.role === 'belt') stud(bag, port, far);
    switch (variant % 6) {
      case 0: // light under the snow
        pool(bag, f.x, f.z, 11, '#9fd8ff', 0.15, far);
        break;
      case 1: // a frozen pond of dark clear ice
        bag.solid(new THREE.CircleGeometry(8, far ? 12 : 24).rotateX(-Math.PI / 2), { x: f.x, y: TOP + 0.03, z: f.z }, '#3b4a80', { glow: 0.12, rough: 0 });
        bag.glow(new THREE.RingGeometry(7.6, 8.0, far ? 12 : 28).rotateX(-Math.PI / 2), { x: f.x, y: TOP + 0.05, z: f.z }, '#7fa6d6');
        pool(bag, f.x, f.z, 6, '#bfeaff', 0.14, far);
        break;
      case 2: // crystals in two corners
        cornerCrystals(bag, k0, rng, far); cornerCrystals(bag, (k0 + 2 + Math.floor(rng() * 3)) % 6, rng, far);
        break;
      case 3: { // one great crystal with a stone of light over it
        cornerCrystals(bag, k0, rng, far, 1.45);
        const q = cornerSpot(k0);
        bag.glow(new THREE.OctahedronGeometry(0.8, 0).scale(0.7, 1.5, 0.7), { x: q.x, y: TOP + 12.6, z: q.z }, C.light);
        break;
      }
      case 4: { // a rift: a crack of light
        const a = rng() * TAU, pts: P2[] = [];
        for (let i = -3; i <= 3; i++) pts.push({ x: f.x * 0.4 + Math.cos(a) * i * 4.2 + Math.sin(i * 1.7) * 1.6, z: f.z * 0.4 + Math.sin(a) * i * 4.2 + Math.cos(i * 2.3) * 1.6 });
        bag.glow(stroke(pts, t => 0.2 + 0.9 * Math.sin(t * Math.PI), TOP + 0.05), undefined, '#d5fbff');
        pool(bag, pts[3]!.x, pts[3]!.z, 11, '#bff6ff', 0.14, far);
        break;
      }
      default: // drifts of pale snow, a crystal in a corner
        for (let i = 0; i < 3; i++) { const q = spot(17); pool(bag, q.x, q.z, 5 + rng() * 3, '#dfe8ff', 0.07, far); }
        cornerCrystals(bag, k0, rng, far);
    }
    made = bag.geometries();
    blanks.set(key, made);
  }
  const root = new THREE.Group();
  root.name = p.kind;
  root.add(meshOf(snowOf(p, variant), GROUND));
  for (const [m, g] of made) root.add(meshOf(g, m));
  return root;
}

// ── Plate Factory: a slab pressing a sheet of lamp-light ────────────────────────────────────────

function plateFactory(p: PieceInfo, variant: number, belts: readonly PieceBelt[], filled: number, detail: Detail, owner: string | null): THREE.Group {
  const { l, d, h, z, tier } = SLAB, s = begin(p, variant, belts, filled, detail, PLATE, 17, z, owner), { bag, far } = s;
  // One block; the sheet of light it presses shows as a band right round it; a smaller slab on top carries the sockets.
  bag.ice(iced(block(PLATE, h + 0.3, 0.7, 2), { ...s.ice, y0: 0, y1: h + 2 }), { y: TOP - 0.3 });
  wallBand(s, PLATE, [TOP + 4.1, TOP + 5.5], [TOP + 3.5, TOP + 6]);
  roofLine(s, PLATE, TOP + h + 0.06);
  bag.ice(iced(block(PLATE_TOP, tier, 0.4, 5), { ...s.ice, y0: -8, y1: tier }), { y: TOP + h });
  rim(bag, PLATE_TOP, TOP + h + tier + 0.05, s.on, 0.5, 0.9);
  // Panes of light let into the long sides, cut on the slant like the Plate itself.
  const panes: [V3, V3, V3, V3][] = [];
  for (const sg of [-1, 1]) for (const x of [-9.5, 0, 9.5]) {
    const zz = z + sg * (d / 2 + 0.07), y0 = TOP + 6.2, y1 = TOP + 8.7, at = (dx: number, y: number): V3 => [x * 0.86 + sg * dx, y, zz];
    panes.push([at(-2.6, y0), at(1.4, y0), at(2.6, y1), at(-1.4, y1)]);
  }
  bag.glow(faces(panes.filter(q => q[0][2] > z), [0, 0, 1]), undefined, s.on);
  bag.glow(faces(panes.filter(q => q[0][2] < z), [0, 0, -1]), undefined, s.on);
  seats(p).forEach((q, i) => socket(bag, q.x, q.y, q.z, i < filled, q.scale));

  // What makes this one different: crystals grown out of a back corner, two pylons, one great crystal.
  const v = variant % 3, back = z - d / 2, y = TOP + h - 0.3;
  if (v === 0) { spire(bag, 2.2, 7.5, { x: -l / 2 + 4, y, z: back + 3.2, roll: 0.26, pitch: -0.2 }, { ...s.ice, far }); spire(bag, 1.5, 4.8, { x: -l / 2 + 7.6, y, z: back + 2.4, roll: -0.2, pitch: -0.3 }, { ...s.ice, far }); }
  if (v === 1) for (const sx of [-1, 1]) {
    const x = sx * (l / 2 - 4.2), zz = back + 2.6;
    bag.ice(iced(prism(ngon(2.0, 6), 4.6), { ...s.ice, y0: -4, y1: 6 }), { x, y, z: zz });
    spire(bag, 1.8, 4.4, { x, y: y + 4.4, z: zz }, { ...s.ice, far });
    bag.glow(new THREE.CylinderGeometry(2.1, 2.1, 0.6, 6, 1, true).translate(0, 0.3, 0), { x, y: y + 2.6, z: zz }, s.on);
  }
  if (v === 2) { spire(bag, 3.0, 11.5, { x: l / 2 - 4.6, y, z: back + 3.4, roll: -0.2, pitch: -0.1 }, { ...s.ice, far }); spire(bag, 1.6, 5, { x: l / 2 - 8.6, y, z: back + 2.4, roll: 0.2, pitch: -0.3 }, { ...s.ice, far }); }
  return end(s);
}

// ── Sphere Factory: the observatory ─────────────────────────────────────────────────────────────

function sphereFactory(p: PieceInfo, variant: number, belts: readonly PieceBelt[], filled: number, detail: Detail, owner: string | null): THREE.Group {
  const h = HIGH.sphereFact, s = begin(p, variant, belts, filled, detail, SPHERE, 19, 0, owner), { bag, far, lit } = s;
  bag.ice(iced(block(SPHERE, h + 0.3, 0.7, 4), { ...s.ice, y0: 0, y1: h + 2 }), { y: TOP - 0.3 });
  wallBand(s, SPHERE, [TOP + 8.3, TOP + 9.1], [TOP + 6.7, TOP + 9.2]);
  roofLine(s, SPHERE, TOP + h + 0.06);
  bag.ice(iced(block(SPHERE_TIER, 1.6, 0.4, 7), { ...s.ice, y0: -8, y1: 1.6 }), { y: TOP + h });
  seats(p).forEach((q, i) => socket(bag, q.x, q.y, q.z, i < filled, q.scale));
  // The dome: a shell of glass over a floor of dark clear ice, ribs of silver, the pearl on its stem, a ring about it.
  const dy = TOP + h + 1.6, R = 11.4, sq = 0.84, pearl = dy + 6;
  bag.solid(new THREE.CircleGeometry(R - 0.3, far ? 12 : 20).rotateX(-Math.PI / 2), { y: dy + 0.04 }, '#15214a', { rough: 0 });
  bag.halo(shell(new THREE.SphereGeometry(R, far ? 12 : 20, far ? 4 : 7, 0, TAU, 0, Math.PI / 2).scale(1, sq, 1), '#a9cdff', R * sq, 0, 0.1, 0.42).translate(0, dy, 0));
  bag.glow(new THREE.SphereGeometry(4.7, far ? 8 : 14, far ? 5 : 10), { y: pearl }, s.on);
  bag.glow(new THREE.TorusGeometry(6.7, 0.24, 4, far ? 12 : 28).rotateX(1.15).rotateZ(0.3), { y: pearl }, lit ? C.light : '#93a7ba');
  spire(bag, 0.95, 3.8, { y: dy + R * sq - 0.3 }, { ...s.ice, far });
  if (!far) {
    bag.solid(new THREE.TorusGeometry(R, 0.5, 4, 20).rotateX(Math.PI / 2), { y: dy + 0.1 }, C.silver);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.26, pts: [number, number, number][] = [];
      for (let j = 0; j <= 4; j++) { const t = (j / 4) * (Math.PI / 2 - 0.2); pts.push([Math.sin(a) * R * Math.cos(t), dy + R * sq * Math.sin(t), Math.cos(a) * R * Math.cos(t)]); }
      bag.solid(tube(pts, 0.3, 3, { segs: 6 }), undefined, C.silver);
    }
    bag.solid(new THREE.LatheGeometry([[3.2, 0], [1.2, 1.1], [0.9, 2.0]].map(([x, y]) => new THREE.Vector2(x, y)), 8), { y: dy }, C.steel);
    bag.glow(new THREE.SphereGeometry(2.3, 10, 8), { x: -1.0, y: pearl + 1.3, z: 1.6 }, lit ? '#ffffff' : '#c6c2dc');
  }
  // What makes this one different: small crystals on the roof's three long sides; one needle; two hoops over the dome.
  const v = variant % 3, y = TOP + h - 0.3, mid = (i: number): P2 => polar((i * TAU) / 3, 14.3);
  const heights = v === 0 ? [5.6, 4.2, 5] : v === 1 ? [3.6, 3.4, 10.5] : [3.4, 4, 3.6];
  heights.forEach((hh, i) => { const q = mid(i); spire(bag, hh > 8 ? 1.5 : 1.15, hh, { x: q.x, y, z: q.z, yaw: i }, { ...s.ice, far }); });
  if (v === 2) for (const yaw of [0.5, 0.5 + Math.PI / 2]) bag.solid(new THREE.TorusGeometry(R + 1.4, 0.34, 4, far ? 8 : 20, Math.PI), { y: dy - 0.4, yaw }, C.silver);
  return end(s);
}

// ── Tesseract Factory: the cathedral, the tallest piece on the board ────────────────────────────

function tesseractFactory(p: PieceInfo, variant: number, belts: readonly PieceBelt[], filled: number, detail: Detail, owner: string | null): THREE.Group {
  const s = begin(p, variant, belts, filled, detail, TESS_FOOT, 18, 0, owner), { bag, far, lit } = s, v = variant % 2;
  const y1 = TOP + TESS.foot, y2 = TOP + TESS.hall, y3 = TOP + TESS.plinth;
  // Three steps: the round foot, the six-sided hall with a tall window of green light in each wall, the lantern's plinth.
  bag.ice(iced(block(TESS_FOOT, TESS.foot + 0.3, 0.6, 3), { ...s.ice, y0: 0, y1: TESS.hall }), { y: TOP - 0.3 });
  if (!s.owner) rim(bag, TESS_FOOT, y1 + 0.05, s.on, 0.45, 0.9);
  wallBand(s, TESS_FOOT, null, [TOP + 4.5, TOP + 6.8]);
  roofLine(s, TESS_FOOT, y1 + 0.06, 1);
  bag.ice(iced(block(TESS_HALL, TESS.hall - TESS.foot, 0.6, 6), { ...s.ice, y0: -TESS.foot, y1: TESS.hall - TESS.foot, foot: 0.18 }), { y: y1 });
  rim(bag, TESS_HALL, y2 + 0.05, s.on, 0.45, 0.9);
  bag.ice(iced(block(TESS_PLINTH, TESS.plinth - TESS.hall, 0.3, 8), { ...s.ice, y0: -10, y1: 1.4 }), { y: y2 });
  const lancets: [V3, V3, V3, V3][] = [];
  TESS_HALL.forEach((a, i) => {
    const b = TESS_HALL[(i + 1) % 6]!, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, l = Math.hypot(b.x - a.x, b.z - a.z), dx = (b.x - a.x) / l, dz = (b.z - a.z) / l, m = Math.hypot(mx, mz), ox = (mx / m) * 0.08, oz = (mz / m) * 0.08;
    const at = (u: number, y: number): V3 => [mx + dx * u + ox, y1 + y, mz + dz * u + oz];
    lancets.push([at(-1.7, 1.3), at(1.7, 1.3), at(1.7, 4.6), at(-1.7, 4.6)], [at(-1.7, 4.6), at(1.7, 4.6), at(0, 6.5), at(0, 6.5)]);
    // A buttress at each corner of the hall, from the foot's roof up to the eaves.
    const fin = new THREE.ExtrudeGeometry(new THREE.Shape([[12.9, 0], [16.3, 0], [16.3, 1.8], [13.8, TESS.hall - TESS.foot - 0.5], [12.9, TESS.hall - TESS.foot - 0.5]].map(([r, y]) => new THREE.Vector2(r, y))), { depth: 1.7, bevelEnabled: false }).translate(0, 0, -0.85);
    bag.ice(iced(fin, { ...s.ice, y0: -TESS.foot, y1: TESS.hall - TESS.foot, foot: 0.18, seed: 11 + i }), { y: y1 - 0.05, yaw: -Math.atan2(a.z, a.x) });
  });
  for (let i = 0; i < 6; i++) { const a = TESS_HALL[i]!, b = TESS_HALL[(i + 1) % 6]!, q = lancets.slice(i * 2, i * 2 + 2); bag.glow(faces(q, [(a.x + b.x) / 2, 0, (a.z + b.z) / 2]), undefined, s.on); }
  // The lantern of glass, tall, with the thing itself turning large inside it: the first thing seen on the board.
  const th = TESS.lantern, roof = v ? 7.6 : 6.6, six = Math.PI / 6;
  bag.solid(new THREE.CircleGeometry(6.2, 6).rotateX(-Math.PI / 2), { y: y3 + 0.04 }, '#122a2c', { rough: 0 });
  bag.halo(shell(new THREE.CylinderGeometry(6.2, 6.2, th, 6, 1, true).translate(0, th / 2, 0), '#b4e8d2', 0, th, 0.13, 0.13).applyMatrix4(new THREE.Matrix4().makeRotationY(six)).translate(0, y3, 0));
  bag.halo(shell(new THREE.SphereGeometry(8.6, far ? 8 : 14, far ? 5 : 8), s.on, -8.6, 8.6, lit ? 0.09 : 0.04, lit ? 0.09 : 0.04).translate(0, y3 + th / 2, 0));
  bag.solid(new THREE.CylinderGeometry(6.9, 6.9, 0.8, 6).translate(0, 0.4, 0), { y: y3 + th - 0.1, yaw: six }, C.silver);
  bag.glow(new THREE.CylinderGeometry(7.0, 7.0, 0.3, 6, 1, true).translate(0, 0.15, 0), { y: y3 + th + 0.15, yaw: six }, s.on);
  bag.ice(iced(new THREE.CylinderGeometry(0.5, 6.7, roof, 6).translate(0, roof / 2, 0), { ...s.ice, y0: -2, y1: roof, cap: false, foot: 0.2 }), { y: y3 + th + 0.7, yaw: six });
  bag.glow(new THREE.OctahedronGeometry(1.3, 0).scale(0.75, 1.5, 0.75), { y: y3 + th + roof + 2.2 }, lit ? '#fff3b8' : '#b8c6d4');
  if (!far) for (const q of ngon(6.25, 6, 0)) bag.solid(new THREE.CylinderGeometry(0.36, 0.36, th, 4).translate(0, th / 2, 0), { x: q.x, y: y3, z: q.z }, C.silver);
  const spin = new THREE.Group(), heart = tesseractOfLight(7.8, lit ? '#3df07e' : '#5fae86', lit ? '#f4fff6' : '#c2d6cc', far);
  spin.name = 'spin';
  heart.rotation.set(0.62, 0, 0.5);
  spin.position.set(0, y3 + th / 2 + 0.2, 0);
  spin.add(heart);
  s.root.add(spin);
  seats(p).forEach((q, i) => socket(bag, q.x, q.y, q.z, i < filled, q.scale));
  // Spires at several heights: three great ones and three lesser on the foot between the buttresses, three small ones on the hall's free corners.
  const great = v ? [21, 15, 17.5] : [18.5, 16, 14.5], lesser = v ? [8, 10, 9] : [9.5, 8, 10.5];
  for (let i = 0; i < 6; i++) {
    const a = TESS_HALL[i]!, b = TESS_HALL[(i + 1) % 6]!, m = Math.hypot(a.x + b.x, a.z + b.z), x = ((a.x + b.x) / m) * 14.2, z = ((a.z + b.z) / m) * 14.2, tall = i % 2 === 0;
    spire(bag, tall ? 2.3 : 1.7, tall ? great[i / 2]! : lesser[(i - 1) / 2]!, { x, y: y1 - 0.3, z, yaw: i }, { ...s.ice, far, lit: tall || lit });
  }
  [7.5, 6, 8].forEach((hh, i) => { const q = polar((i * TAU) / 3 + TAU / 6, 10.6); spire(bag, 1.5, hh, { x: q.x, y: y2 - 0.3, z: q.z, yaw: i }, { ...s.ice, far }); });
  return end(s);
}

// ── Power Plant: a field of panels ──────────────────────────────────────────────────────────────

/**
 * No building: rows of low panels of dark glass, lines of gold light in them, all leaning the same way
 * (plan.ts). Where a belt runs under the piece its panels are left out, so its path shows on the snow
 * from slot to slot. In the yard stand a small block of ice the way in ends in, a ball of gold light on
 * it; three low plinths for the Control Modules; the sign. Whose it is shows in the frames of all the
 * panels, which are of the owner's light, and in the bands of the block and the plinths.
 */
function powerPlant(p: PieceInfo, variant: number, belts: readonly PieceBelt[], filled: number, detail: Detail, owner: string | null): THREE.Group {
  const s = begin(p, variant, belts, filled, detail, POWER, 16, -8, owner), { bag, far, lit } = s, v = variant % 2, gold = s.on, { x: ix, z: iz, h } = INVERTER;
  // The block: gold snow on its roof, and what is left of the lightning: a small ball of it, low enough to hide nothing.
  bag.ice(iced(block(POWER, h + 0.3, 0.6, 1), { ...s.ice, y0: 0, y1: h + 3 }), { y: TOP - 0.3 });
  wallBand(s, POWER, [TOP + 3.3, TOP + 4.3], [TOP + 2.7, TOP + 4.7]);
  const oy = TOP + h + 2;
  bag.glow(new THREE.SphereGeometry(2.1, far ? 8 : 12, far ? 5 : 8), { x: ix, y: oy, z: iz }, lit ? '#ffe25e' : '#a59a66');
  if (!far) bag.glow(new THREE.SphereGeometry(1.1, 8, 6), { x: ix - 0.3, y: oy + 0.4, z: iz + 0.6 }, lit ? '#fff7c8' : '#bcb288');
  if (v) bag.glow(new THREE.TorusGeometry(3.3, 0.22, 4, far ? 10 : 20).rotateX(Math.PI / 2), { x: ix, y: oy - 0.9, z: iz }, gold);
  else for (const sz of [-1, 1]) spire(bag, 0.8, 2.6, { x: ix + 0.4, y: TOP + h - 0.3, z: iz + sz * 3.6, roll: sz * 0.3 }, { ...s.ice, far });

  // The rows: each a low wedge of frosted ice, a pane of dark glass let into its face for every panel, gold lines in the glass; round a claimed row a frame of the owner's light.
  const { depth, unit, foot, rise } = FIELD, y0 = TOP + foot, y1 = y0 + rise, low = TOP - 0.2, slope = Math.hypot(depth, rise), up = depth / slope, out = rise / slope;
  const body: [V3, V3, V3, V3][][] = [[], [], [], [], []], glass: [V3, V3, V3, V3][] = [], lines: [V3, V3, V3, V3][] = [], frame: [V3, V3, V3, V3][] = [];
  for (const r of solarRuns(p, belts)) {
    const { x0, x1 } = r, zf = r.z + depth / 2, zb = r.z - depth / 2;
    /** A place on the face: x, and how far up it from the front edge (0 to 1), `lift` over it. */
    const at = (x: number, t: number, lift: number): V3 => [x, y0 + rise * t + lift * up, zf - depth * t + lift * out];
    body[0]!.push([[x0, y0, zf], [x1, y0, zf], [x1, y1, zb], [x0, y1, zb]]);
    body[1]!.push([[x1, low, zb], [x0, low, zb], [x0, y1, zb], [x1, y1, zb]]);
    body[2]!.push([[x0, low, zf], [x1, low, zf], [x1, y0, zf], [x0, y0, zf]]);
    body[3]!.push([[x0, low, zb], [x0, low, zf], [x0, y0, zf], [x0, y1, zb]]);
    body[4]!.push([[x1, low, zf], [x1, low, zb], [x1, y1, zb], [x1, y0, zf]]);
    for (const q of r.cells) {
      const a = q.x0 + (q.u0 === 0 ? 0.5 : 0.25), b = q.x1 - (q.u1 === 1 ? 0.5 : 0.25);
      glass.push([at(a, 0.17, 0.05), at(b, 0.17, 0.05), at(b, 0.83, 0.05), at(a, 0.83, 0.05)]);
      if (far) continue;
      // Two lines down every whole panel, at the same places of a half one.
      for (const part of [1 / 3, 2 / 3]) { const x = q.x0 - q.u0 * unit + part * unit; if (x > a + 0.5 && x < b - 0.5) lines.push([at(x - 0.14, 0.17, 0.09), at(x + 0.14, 0.17, 0.09), at(x + 0.14, 0.83, 0.09), at(x - 0.14, 0.83, 0.09)]); }
    }
    // One line along the row, through all its panels.
    lines.push([at(x0 + 0.5, 0.46, 0.09), at(x1 - 0.5, 0.46, 0.09), at(x1 - 0.5, 0.54, 0.09), at(x0 + 0.5, 0.54, 0.09)]);
    // The frame: along both long edges and across both ends.
    const w = 0.8, t = w / slope;
    if (owner) frame.push([at(x0, 0, 0.04), at(x1, 0, 0.04), at(x1, t, 0.04), at(x0, t, 0.04)], [at(x0, 1 - t, 0.04), at(x1, 1 - t, 0.04), at(x1, 1, 0.04), at(x0, 1, 0.04)], [at(x0, t, 0.04), at(x0 + w, t, 0.04), at(x0 + w, 1 - t, 0.04), at(x0, 1 - t, 0.04)], [at(x1 - w, t, 0.04), at(x1, t, 0.04), at(x1, 1 - t, 0.04), at(x1 - w, 1 - t, 0.04)]);
  }
  const facing: (V3 | 'up')[] = ['up', [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]];
  // (And its back, which is what shows of a row from behind, is of the owner's light as well.)
  body.forEach((quads, i) => {
    if (!quads.length) return;
    if (owner && i === 1) bag.glow(faces(quads, facing[i]!), undefined, owner); else bag.solid(faces(quads, facing[i]!), undefined, C.plaque, { rough: 0.3, glow: 0.12 });
  });
  // The glass: deep blue with a little light of its own, and not a mirror: it looks the same from every side.
  if (glass.length) bag.solid(faces(glass, 'up'), undefined, '#1c2c6c', { rough: 0.3, glow: 0.3 });
  if (frame.length && owner) bag.glow(faces(frame, 'up'), undefined, owner);
  if (lines.length) bag.glow(faces(lines, 'up'), undefined, gold);

  // A plinth for each Control Module, with its band.
  seats(p).forEach((q, i) => {
    bag.ice(iced(prism(ngon(PODS.r, 6), PODS.h), { ...s.ice, y0: -3, y1: PODS.h + 2 }), { x: q.x, y: TOP - 0.2, z: q.z });
    if (owner) band(bag, ngon(PODS.r, 6, 0, q.x, q.z), TOP + 0.7, TOP + 1.9, owner);
    socket(bag, q.x, q.y, q.z, i < filled, q.scale);
  });
  return end(s);
}

// ── Mines: the lode in its ring ─────────────────────────────────────────────────────────────────

function mine(p: PieceInfo, rng: Rng, detail: Detail): THREE.Group {
  const root = new THREE.Group(), bag = new Bag(), far = detail === 'far', n = Number(p.kind.slice(-1)), c0 = p.hexCentres[0]!;
  root.name = p.kind;
  root.add(meshOf(snowOf(p, 0), GROUND));
  const trackD = (x: number, z: number): number => { let dd = Infinity; for (const t of p.tracks) for (let i = 1; i < t.points.length; i++) { const a = t.points[i - 1]!, b = t.points[i]!, l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2, u = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / l2)); dd = Math.min(dd, Math.hypot(x - a.x - (b.x - a.x) * u, z - a.z - (b.z - a.z) * u)); } return dd; };
  const green: IceOptions & { far: boolean } = { base: C.oreBase, top: C.oreTop, cap: false, far, glow: 0.3 };
  // The lode stands on a lens of dark green ice inside a ring of frost; the ring is open where the tracks leave it.
  pool(bag, c0.x, c0.z, 22, '#6fcf80', 0.3, far);
  bag.solid(new THREE.CircleGeometry(15.3, far ? 14 : 28).rotateX(-Math.PI / 2), { x: c0.x, y: TOP + 0.02, z: c0.z }, '#1b3f44', { glow: 0.3, rough: 0 });
  if (!far) for (const rr of [11.2, 7.2]) bag.glow(new THREE.RingGeometry(rr - 0.14, rr + 0.14, 36).rotateX(-Math.PI / 2), { x: c0.x, y: TOP + 0.07, z: c0.z }, '#5fae78');
  const N = far ? 24 : 40, prof: [number, number][] = [[14.9, -0.1], [15.5, 1.7], [17.0, 1.9], [18.4, -0.1]], ring: [V3, V3, V3, V3][] = [];
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * TAU, a1 = ((i + 1) / N) * TAU, am = (a0 + a1) / 2;
    if (trackD(c0.x + Math.cos(am) * 16.6, c0.z + Math.sin(am) * 16.6) < 4.5) continue;
    const P = (k: number, a: number): V3 => [c0.x + Math.cos(a) * prof[k]![0], TOP + prof[k]![1], c0.z + Math.sin(a) * prof[k]![0]];
    for (let k = 1; k < prof.length; k++) ring.push([P(k - 1, a0), P(k - 1, a1), P(k, a1), P(k, a0)]);
  }
  bag.ice(iced(faces(ring, 'up'), { y0: TOP - 1, y1: TOP + 3, seed: 4, cap: false, foot: 0.2 }));
  // The lode: as many great crystals as the mine's number, lesser ones round them.
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU + 0.6, d = n === 1 ? 0 : 3.2; spire(bag, 3.4 - n * 0.25, 15 - i * 1.8, { x: c0.x + Math.cos(a) * d, y: TOP - 0.2, z: c0.z + Math.sin(a) * d, yaw: a, roll: n === 1 ? 0.08 : 0.2, pitch: 0.06 }, { ...green, far: false }); }
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.2, d = 4.8 + (i % 3) * 0.9; spire(bag, 1.5 + (i % 2) * 0.5, 4.6 + (i % 3) * 2.0, { x: c0.x + Math.cos(a) * d, y: TOP - 0.1, z: c0.z + Math.sin(a) * d, yaw: a, roll: 0.45, pitch: (i % 2 ? 0.3 : -0.3) }, green); }
  if (!far) for (let i = 0; i < 4; i++) { const a = rng() * TAU, rr = 8.5 + rng() * 5.2; spire(bag, 0.8 + rng() * 0.5, 2.2 + rng() * 1.8, { x: c0.x + Math.cos(a) * rr, y: TOP - 0.1, z: c0.z + Math.sin(a) * rr, yaw: a, roll: (rng() - 0.5) * 0.9, pitch: (rng() - 0.5) * 0.9 }, green); }
  // Ore goes out to the exits along ribbons of green glass, begun under the ring of frost. The way to exit 15 of Mine 1 is that to 17 as far as the fork.
  const lanes = p.tracks.map((t) => {
    const a = t.points[0]!, d = Math.hypot(a.x - c0.x, a.z - c0.z), k = 13.5 / d;
    return { pos: t.pos, path: pathBelt([{ x: c0.x + (a.x - c0.x) * k, z: c0.z + (a.z - c0.z) * k }, ...t.points], TOP) };
  });
  const main = lanes.find(t => t.pos === 17), branch = lanes.find(t => t.pos === 15), near = (w: PieceBelt, x: number, z: number): number => { let d2 = Infinity; for (let s = 0; s <= w.length; s += 0.5) { const f = w.at(s); d2 = Math.min(d2, (f.x - x) ** 2 + (f.z - z) ** 2); } return Math.sqrt(d2); };
  let fork = 0;
  if (main && branch) while (fork < branch.path.length && Math.hypot(branch.path.at(fork).x - main.path.at(fork).x, branch.path.at(fork).z - main.path.at(fork).z) < 0.05) fork += 0.25;
  const inside = (w: PieceBelt, s: number, side: -1 | 1, other: PieceBelt): boolean => { const f = w.at(s), h = (side * BELT.width) / 2 - side * 0.6; return near(other, f.x - f.tz * h, f.z + f.tx * h) < BELT.width / 2 - 0.7; };
  for (const t of lanes) {
    const b = t.path, L = b.length, spill = (s: number): number => Math.min(1, Math.max(0, (s - 7) / 5));
    if (t === branch) strip(bag, b, C.track, { far, s0: fork, start: -L, up: -0.02, open: (s, side) => side < 0 && inside(b, s, side, main!.path), spill: s => Math.min(1, Math.max(0, (s - fork - 7) / 5)) });
    else strip(bag, b, C.track, { far, start: -L, spill, ...(t === main ? { open: (s: number, side: -1 | 1): boolean => side > 0 && s > fork && inside(b, s, side, branch!.path) } : {}) });
    // A dark joint where the other way begins: its arrow heads come out from under that, not out of nothing.
    if (t === main && branch) {
      const h = BELT.width / 2 - 0.6, joint = (s: number, u: number): V3 => { const f = b.at(s); return [f.x - f.tz * u, TOP + 0.93, f.z + f.tx * u]; }, quads: [V3, V3, V3, V3][] = [];
      for (let s = fork; s < L; s += 1) if (inside(b, s + 0.5, 1, branch.path)) quads.push([joint(s, h - 0.75), joint(s, h + 0.05), joint(s + 1, h + 0.05), joint(s + 1, h - 0.75)]);
      bag.glow(faces(quads, 'up'), undefined, '#1c3834');
    }
    if (!far) {
      const lumps = Math.max(1, Math.round(L / 18));
      for (let i = 0; i < lumps; i++) { const f = b.at(((i + 0.3 + rng() * 0.4) / lumps) * (L - 9) + 1.5); spire(bag, 0.9 + rng() * 0.3, 2.2 + rng(), { x: f.x + (rng() - 0.5) * 1.6, y: TOP + 0.8, z: f.z + (rng() - 0.5) * 1.6, yaw: rng() * 3, roll: (rng() - 0.5) * 0.9 }, { ...green, far: true }); }
    }
  }
  // The two places a worker can be sent to: round tablets of frosted ice with what they give let into them in light.
  for (const sl of p.mineSlots) {
    bag.solid(new THREE.CylinderGeometry(9.2, 9.6, 0.9, far ? 12 : 24).translate(0, 0.45, 0), { x: sl.x, y: TOP - 0.1, z: sl.z }, C.plaque, { rough: 0.3, glow: 0.12 });
    bag.glow(new THREE.RingGeometry(8.4, 8.95, far ? 12 : 32).rotateX(-Math.PI / 2), { x: sl.x, y: TOP + 0.84, z: sl.z }, sl.what === 'resource' ? '#7fdc92' : '#7fc4f0');
    const what: Sign = sl.what === 'resource' ? (`${sl.material ?? 'ore'}Plus` as Sign) : (`sq${sl.squares ?? 2}` as Sign);
    bag.sign(what, 12.4, { x: sl.x, y: TOP + 0.87, z: sl.z });
  }
  // Which mine it is: as many standing stones as its number, each with its band of light.
  const camp = [{ x: 30, z: -20 }, { x: 28, z: 19 }, { x: 54, z: -17 }, { x: 54, z: 18 }].filter(q => trackD(q.x, q.z) > 8.5);
  const at = camp[0] ?? { x: 30, z: -20 };
  for (let i = 0; i < n; i++) {
    const x = at.x + (i - (n - 1) / 2) * 5.6, z = at.z + (i % 2) * 1.6, hh = 10 + (i % 2) * 3;
    bag.ice(iced(prism(ngon(2.4, 6), hh), { y0: 0, y1: 18 }), { x, y: TOP - 0.3, z, yaw: i });
    spire(bag, 2.1, 4.4, { x, y: TOP + hh - 0.6, z, yaw: i }, { far });
    bag.glow(new THREE.CylinderGeometry(2.52, 2.52, 0.7, 6, 1, true).translate(0, 0.35, 0), { x, y: TOP + hh * 0.7, z, yaw: i }, '#c8f7cf');
  }
  const other = camp[1];
  if (other && !far) for (let i = 0; i < 3; i++) { const a = rng() * TAU, d = i === 0 ? 0 : 2 + rng() * 1.6; spire(bag, i === 0 ? 1.4 : 0.9, i === 0 ? 6.5 : 3 + rng() * 1.5, { x: other.x + Math.cos(a) * d, y: TOP - 0.3, z: other.z + Math.sin(a) * d, yaw: rng() * 3, roll: (rng() - 0.5) * (i === 0 ? 0.16 : 0.7) }); }
  return bag.build('', root);
}

// ── All of them ─────────────────────────────────────────────────────────────────────────────────

export function buildPiece(p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number, detail: Detail = 'near', owner: string | null = null): THREE.Object3D {
  switch (p.kind) {
    case 'blank': return blank(p, variant, rng, detail);
    case 'plateFact': return plateFactory(p, variant, belts, filled, detail, owner);
    case 'sphereFact': return sphereFactory(p, variant, belts, filled, detail, owner);
    case 'tesseractFact': return tesseractFactory(p, variant, belts, filled, detail, owner);
    case 'powerPlant': return powerPlant(p, variant, belts, filled, detail, owner);
    default: return mine(p, rng, detail);
  }
}
