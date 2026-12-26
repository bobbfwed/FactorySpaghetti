// Frost Moon: the board pieces. Every building is faceted ice under snow with its own plan and its
// own light: a long slab pressing a sheet of lamp-light (Plate Factory), a three-cornered hall
// under a dome with a pearl in it (Sphere Factory), a stepped hall with buttresses and spires
// round a tall lantern in which the green heart turns (Tesseract Factory, the tallest piece), a
// round drum under horns that hold a ball of gold lightning (Power Plant).
//
// A belt goes into a building through an arch in its own colour, and its ribbon shines on through
// the ice: its path is let into the roofs as a strip of its colour with the same running arrows,
// from the arch where it goes in to the arch where it comes out, later belts over earlier ones.
// Nothing in a building's plan is lower than the goods that ride through it.
//
// A blank is flat snow and does not depend on its belts: what lies on it lies flat under them, and
// crystals stand only in the corners, where no belt can run. Signs lie in the same places on every
// piece of a kind; a sign a belt crosses is lifted over the belt, it never moves.

import * as THREE from 'three';
import { edgeFrame } from '../lib/noise';
import { within } from '../lib/solid';
import type { P2, PieceBelt, PieceInfo, PieceKind, Seat } from '../lib/types';
import { TAU, bar, pathBelt, prism, stroke, tube } from '../shared-frost/kit';
import {
  BELT, Bag, C, GROUND, LANE, TOP, band, block, channel, iced, meshOf, ngon, outside, pool, portals, ribbonV, rim, scout, shard, sign, snowOf, socket, spire,
  strip, stubDistance, stud, tinted, type Detail, type IceOptions, type Scout, type Sign,
} from './world';
import { PLATE, POWER, RAD, SLAB, SPHERE, TESS_FOOT, oct, polar, ways } from './plan';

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
const POWER_BOWL = ngon(5.2, 12, 0.5);
const HIGH = { sphereFact: 10, powerPlant: 10 };

const seat = (x: number, y: number, z: number, scale = 0.86): Seat => ({ x, y, z, scale, faces: 'fixed' });
export function seats(p: PieceInfo): Seat[] {
  switch (p.kind) {
    case 'plateFact': return [-10.2, 0, 10.2].map(x => seat(x, TOP + SLAB.h + SLAB.tier + 0.7, SLAB.z - 0.2));
    case 'sphereFact': return SPHERE_AT.map((a) => { const q = polar(a, 15.4); return seat(q.x, TOP + HIGH.sphereFact + 0.7, q.z); });
    case 'tesseractFact': return [0, 1, 2].map((i) => { const q = polar((i * TAU) / 3, 9.9); return seat(q.x, TOP + TESS.hall + 0.7, q.z, 0.72); });
    default: return [0, 1, 2].map((i) => { const q = polar((i * TAU) / 3, 9.6); return seat(q.x, TOP + HIGH.powerPlant + 0.7, q.z); });
  }
}

// ── A belt's path through the building, let into its roofs ──────────────────────────────────────

/** One level of a building's roofs: a plan and the height of its top. */
interface Tier { readonly poly: readonly P2[]; readonly top: number }
const roofAt = (tiers: readonly Tier[], x: number, z: number): number | null => { let h: number | null = null; for (const t of tiers) if ((h === null || t.top > h) && within(t.poly, { x, z })) h = t.top; return h; };
/**
 * The ribbon shining on through the ice: for every belt a strip of its colour, with the ribbons'
 * own running arrows, laid on whatever roof is over its path and stepping up and down with the
 * roofs. A later belt's strip lies over an earlier one's, as the belts themselves do. A few lanes
 * side by side, each ending along the wall it meets, so the strip follows walls it crosses on the
 * slant and the corners of roofs it only brushes.
 */
function inlay(bag: Bag, belts: readonly PieceBelt[], tiers: readonly Tier[], far: boolean): void {
  const lanes = far ? 2 : 3, half = 2.8;
  // Nothing of the building lies further out than this: places beyond it need no closer look.
  const reach2 = (Math.max(...tiers[0]!.poly.map(q => Math.hypot(q.x, q.z))) + 0.5) ** 2;
  const over = (x: number, z: number): number | null => (x * x + z * z > reach2 ? null : roofAt(tiers, x, z));
  for (const b of belts) {
    // The belt's line, walked once for all its lanes.
    const n = Math.max(1, Math.ceil((b.s1 - b.s0) / 0.8)), line = Array.from({ length: n + 1 }, (_, i) => b.at(b.s0 + ((b.s1 - b.s0) * i) / n));
    const pos: number[] = [], uv: number[] = [], lift = 0.1 + b.index * 0.07, u0 = b.chainStart - b.s0;
    const roof = (s: number, w: number): number | null => { const f = b.at(s); return over(f.x - f.tz * w, f.z + f.tx * w); };
    const P = (s: number, w: number, y: number): V3 => { const f = b.at(s); return [f.x - f.tz * w, y, f.z + f.tx * w]; };
    /** Where, near s, the roof under the line w mm beside the belt's middle changes from one height to the other. */
    const change = (s: number, w: number, before: number | null, after: number | null): number => {
      for (const reach of [3.6, 1.8, 0.9]) {
        let lo = Math.max(b.s0, s - reach), hi = Math.min(b.s1, s + reach);
        if (roof(lo, w) !== before || roof(hi, w) !== after) continue;
        for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; if (roof(m, w) === before) lo = m; else hi = m; }
        return (lo + hi) / 2;
      }
      return s;
    };
    for (let l = 0; l < lanes; l++) {
      const w0 = -half + (2 * half * l) / lanes, w1 = w0 + (2 * half) / lanes, wc = (w0 + w1) / 2, v0 = ribbonV(l / lanes), v1 = ribbonV((l + 1) / lanes);
      // The heights along the lane's middle, and where each gives way to the next (on the lane's left and right edge).
      const levels: (number | null)[] = [roof(b.s0, wc)], cuts: { a: number; b: number }[] = [{ a: b.s0, b: b.s0 }];
      let sp = b.s0, hp: number | null = levels[0] ?? null;
      for (let i = 1; i <= n; i++) {
        const s = b.s0 + ((b.s1 - b.s0) * i) / n, f = line[i]!, h = over(f.x - f.tz * wc, f.z + f.tx * wc);
        if (h !== hp) {
          let lo = sp, hi = s;
          for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (roof(m, wc) === hp) lo = m; else hi = m; }
          const sm = (lo + hi) / 2, last = cuts[cuts.length - 1]!;
          cuts.push({ a: Math.max(last.a, change(sm, w0, hp, h)), b: Math.max(last.b, change(sm, w1, hp, h)) });
          levels.push(h);
          hp = h;
        }
        sp = s;
      }
      cuts.push({ a: b.s1, b: b.s1 });
      levels.forEach((h, k) => {
        const from = cuts[k]!, to = cuts[k + 1]!;
        if (h !== null) {
          const steps = Math.max(1, Math.ceil(Math.max(to.a - from.a, to.b - from.b) / (far ? 5 : 2.2)));
          for (let i = 1; i <= steps; i++) {
            const a0 = from.a + ((to.a - from.a) * (i - 1)) / steps, a1 = from.a + ((to.a - from.a) * i) / steps, b0 = from.b + ((to.b - from.b) * (i - 1)) / steps, b1 = from.b + ((to.b - from.b) * i) / steps;
            if (a1 - a0 < 1e-4 && b1 - b0 < 1e-4) continue;
            pos.push(...P(a0, w0, h + lift), ...P(b0, w1, h + lift), ...P(b1, w1, h + lift), ...P(a0, w0, h + lift), ...P(b1, w1, h + lift), ...P(a1, w0, h + lift));
            uv.push(u0 + a0, v0, u0 + b0, v1, u0 + b1, v1, u0 + a0, v0, u0 + b1, v1, u0 + a1, v0);
          }
        }
        // The step to the next roof: up or down the wall between them, a hair in front of it, seen from either side.
        const next = levels[k + 1];
        if (h === null || next === null || next === undefined) return;
        const off = next > h ? -0.12 : 0.12, A = P(to.a + off, w0, h + lift), B = P(to.b + off, w1, h + lift), Cc = P(to.b + off, w1, next + lift), D = P(to.a + off, w0, next + lift);
        pos.push(...A, ...B, ...Cc, ...A, ...Cc, ...D, ...A, ...Cc, ...B, ...A, ...D, ...Cc);
        for (let q = 0; q < 2; q++) uv.push(u0 + to.a, v0, u0 + to.b, v1, u0 + to.b, v1, u0 + to.a, v0, u0 + to.b, v1, u0 + to.a, v0);
      });
    }
    if (pos.length === 0) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    bag.ribbon(tinted(g, b.color));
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
  const studs = p.ports.filter(o => o.role === 'belt').map(o => ({ x: o.hole.x + o.nx * 1.2, z: o.hole.z + o.nz * 1.2 }));
  const taken: { x: number; z: number; r: number }[] = p.meeple ? [{ x: p.meeple.x, z: p.meeple.z, r: 4.8 }] : [], out: SignAt[] = [];
  const room = (x: number, z: number): number => {
    let c = Math.min(edgeFrame(p, x, z).d - 1.0, stubDistance(p, x, z) - LANE - 0.2, outside(foot, { x, z }) - 0.5);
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
  const want: Sign[] = p.kind === 'powerPlant' ? [] : p.kind === 'plateFact' ? ['ore'] : p.kind === 'sphereFact' ? ['ore', 'plate'] : ['ore', 'plate', 'sphere'];
  p.stubs.filter(s => s.kind === 'input').forEach((st, i) => { if (want[i]) fit(want[i]!, SIGN_NEAR.input[Math.min(2, st.slot)]!, 6.5, here); });
  if (p.recipe && p.stubs.some(s => s.kind === 'output')) fit(p.recipe.product, SIGN_NEAR.output, 6.5, here);
  if (p.kind === 'powerPlant') fit('boltPlus', SIGN_NEAR.power, 7, here);
  if (p.power > 0) {
    const n = p.power, reach = (n * BOLT_STEP + 2.4) / 2 - 4.2;
    fit('bolt', SIGN_NEAR.power, 4.2, n === 1 ? here : Array.from({ length: n + 1 }, (_, i) => ({ x: (i / n - 0.5) * 2 * reach, z: 0 })), n);
  }
  signPlaces.set(p.kind, out);
  return out;
}
/** How far a sign is lifted where a belt runs under it. */
const SIGN_LIFT = 6.4;
function signs(bag: Bag, p: PieceInfo, land: Scout, foot: readonly P2[]): void {
  for (const s of signsOf(p, foot)) {
    // It keeps its place whatever is laid: a belt across it goes under it.
    const y = TOP + (s.discs.some(o => land.near(s.x + o.x, s.z + o.z) < s.r + 3.5) ? SIGN_LIFT : 0);
    if (s.bolts === undefined) { sign(bag, s.what, s.x, y, s.z, s.r / 0.74); continue; }
    // A bar of frosted ice with the bolts let into it.
    const n = s.bolts, w = n * BOLT_STEP + 2.4, d = s.r;
    const bar8: P2[] = [{ x: -w / 2 + 1.4, z: -d }, { x: w / 2 - 1.4, z: -d }, { x: w / 2, z: -d + 1.8 }, { x: w / 2, z: d - 1.8 }, { x: w / 2 - 1.4, z: d }, { x: -w / 2 + 1.4, z: d }, { x: -w / 2, z: d - 1.8 }, { x: -w / 2, z: -d + 1.8 }];
    bag.solid(prism(bar8, 0.9), { x: s.x, y: y - 0.1, z: s.z }, C.plaque, { rough: 0.3, glow: 0.12 });
    for (let i = 0; i < n; i++) bag.sign('bolt', 7.2 * (d / 4.2), { x: s.x + (i - (n - 1) / 2) * BOLT_STEP, y: y + 0.86, z: s.z });
  }
}

/** A tapered horn through points in space. */
function horn(pts: readonly V3[], r0: number, r1: number, far: boolean): THREE.BufferGeometry {
  const sides = far ? 4 : 6, n = far ? 4 : 9;
  const curve = new THREE.CatmullRomCurve3(pts.map(q => new THREE.Vector3(...q))), fr = curve.computeFrenetFrames(n, false), pos: number[] = [];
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
  return g;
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

interface Site { readonly root: THREE.Group; readonly bag: Bag; readonly p: PieceInfo; readonly belts: readonly PieceBelt[]; readonly foot: readonly P2[]; readonly far: boolean; readonly lit: boolean; readonly ice: IceOptions; /** The kind's light now. */ readonly on: string; /** A pale light for edges. */ readonly edge: string }
/** What every building begins with: snow, its pool of light, studs, channels up to the wall, an arch for every belt. `wall`: the height of its outer wall. */
function begin(p: PieceInfo, variant: number, belts: readonly PieceBelt[], filled: number, detail: Detail, foot: readonly P2[], wall: number, reach: number, cz = 0): Site {
  const root = new THREE.Group(), bag = new Bag(), far = detail === 'far', lit = filled > 0, t = TINT[p.kind as keyof typeof TINT];
  root.name = p.kind;
  root.add(meshOf(snowOf(p, variant), GROUND));
  pool(bag, 0, cz, reach + 8, t.on, lit ? 0.3 : 0.1, far);
  for (const port of p.ports) if (port.role === 'belt') stud(bag, port, far);
  ways(p).forEach((w, i) => { channel(bag, p.stubs[i]!.kind === 'input', w, foot, far); });
  portals(bag, belts, foot, far, TOP + wall - 0.75);
  return { root, bag, p, belts, foot, far, lit, ice: { lit, cap: t.roof }, on: lit ? t.on : t.off, edge: lit ? C.light : '#a6c0de' };
}
/** And ends with: the belts' paths over its roofs, its signs. */
function end(s: Site, tiers: readonly Tier[]): THREE.Group {
  inlay(s.bag, s.belts, tiers, s.far);
  signs(s.bag, s.p, scout(s.p, s.belts), s.foot);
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

function plateFactory(p: PieceInfo, variant: number, belts: readonly PieceBelt[], filled: number, detail: Detail): THREE.Group {
  const { l, d, h, z, tier } = SLAB, s = begin(p, variant, belts, filled, detail, PLATE, h, 17, z), { bag, far } = s;
  // One block; the sheet of light it presses shows as a band right round it; a smaller slab on top carries the sockets.
  bag.ice(iced(block(PLATE, h + 0.3, 0.7, 2), { ...s.ice, y0: 0, y1: h + 2 }), { y: TOP - 0.3 });
  band(bag, PLATE, TOP + 4.1, TOP + 5.5, s.on);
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
  return end(s, [{ poly: PLATE, top: TOP + h }, { poly: PLATE_TOP, top: TOP + h + tier }]);
}

// ── Sphere Factory: the observatory ─────────────────────────────────────────────────────────────

function sphereFactory(p: PieceInfo, variant: number, belts: readonly PieceBelt[], filled: number, detail: Detail): THREE.Group {
  const h = HIGH.sphereFact, s = begin(p, variant, belts, filled, detail, SPHERE, h, 19), { bag, far, lit } = s;
  bag.ice(iced(block(SPHERE, h + 0.3, 0.7, 4), { ...s.ice, y0: 0, y1: h + 2 }), { y: TOP - 0.3 });
  band(bag, SPHERE, TOP + 8.3, TOP + 9.1, s.on);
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
  return end(s, [{ poly: SPHERE, top: TOP + h }, { poly: SPHERE_TIER, top: dy }]);
}

// ── Tesseract Factory: the cathedral, the tallest piece on the board ────────────────────────────

function tesseractFactory(p: PieceInfo, variant: number, belts: readonly PieceBelt[], filled: number, detail: Detail): THREE.Group {
  const s = begin(p, variant, belts, filled, detail, TESS_FOOT, TESS.foot, 18), { bag, far, lit } = s, v = variant % 2;
  const y1 = TOP + TESS.foot, y2 = TOP + TESS.hall, y3 = TOP + TESS.plinth;
  // Three steps: the round foot, the six-sided hall with a tall window of green light in each wall, the lantern's plinth.
  bag.ice(iced(block(TESS_FOOT, TESS.foot + 0.3, 0.6, 3), { ...s.ice, y0: 0, y1: TESS.hall }), { y: TOP - 0.3 });
  rim(bag, TESS_FOOT, y1 + 0.05, s.on, 0.45, 0.9);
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
  return end(s, [{ poly: TESS_FOOT, top: y1 }, { poly: TESS_HALL, top: y2 }, { poly: TESS_PLINTH, top: y3 }]);
}

// ── Power Plant: the horns ──────────────────────────────────────────────────────────────────────

function powerPlant(p: PieceInfo, variant: number, belts: readonly PieceBelt[], filled: number, detail: Detail): THREE.Group {
  const h = HIGH.powerPlant, s = begin(p, variant, belts, filled, detail, POWER, h, 16), { bag, far, lit } = s, v = variant % 2, gold = s.on;
  bag.ice(iced(block(POWER, h + 0.3, 0.7, 1), { ...s.ice, y0: 0, y1: h + 2 }), { y: TOP - 0.3 });
  band(bag, POWER, TOP + 8.2, TOP + 9.2, gold);
  bag.ice(iced(block(POWER_BOWL, 2.0, 0.4, 3), { ...s.ice, y0: -8, y1: 2 }), { y: TOP + h });
  seats(p).forEach((q, i) => socket(bag, q.x, q.y, q.z, i < filled, q.scale));
  // Horns of ice round the ball of lightning: three that curl in over it; in the other kind taller, with a halo.
  const oy = TOP + h + (v ? 8.4 : 7.6), tips: V3[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i * TAU) / 3 + TAU / 6, at = (r: number, y: number): V3 => [Math.sin(a) * r, TOP + h + y, Math.cos(a) * r];
    const path = v ? [at(12.0, -0.4), at(13.6, 5.5), at(13.0, 11), at(10.4, 15.4), at(8.4, 17)] : [at(12.0, -0.4), at(13.8, 4.6), at(12.6, 9.4), at(8.8, 13), at(6.2, 14)];
    bag.ice(iced(horn(path, 2.7, 0.45, far), { ...s.ice, cap: false, top: lit ? '#fff0b0' : '#c9dcf4', seed: 2 + i, foot: 0.2 }));
    tips.push(path[4]!);
    bag.glow(new THREE.OctahedronGeometry(0.8, 0).scale(0.8, 1.5, 0.8), { x: path[4]![0], y: path[4]![1] + 0.6, z: path[4]![2] }, gold);
  }
  if (v) bag.glow(new THREE.TorusGeometry(7.4, 0.3, 4, far ? 12 : 28).rotateX(Math.PI / 2), { y: oy + 0.4 }, gold);
  bag.glow(new THREE.SphereGeometry(4.5, far ? 8 : 14, far ? 5 : 10), { y: oy }, lit ? '#ffe25e' : '#a59a66');
  if (!far) {
    bag.glow(new THREE.SphereGeometry(2.4, 10, 7), { y: oy + 0.7, x: -0.6, z: 1.1 }, lit ? '#fff7c8' : '#bcb288');
    // Lightning from the ball to the horns.
    tips.forEach((tip, i) => {
      const from: V3 = [tip[0] * 0.5, oy + 2.2, tip[2] * 0.5], pts: V3[] = [from];
      for (let j = 1; j < 3; j++) { const t = j / 3, w = ((j + i) % 2 ? 1 : -1) * 0.8; pts.push([from[0] + (tip[0] - from[0]) * t + w * Math.cos(i * 2.1), from[1] + (tip[1] - from[1]) * t + w * 0.6, from[2] + (tip[2] - from[2]) * t - w * Math.sin(i * 2.1)]); }
      pts.push(tip);
      for (let j = 1; j < pts.length; j++) bag.glow(bar(pts[j - 1]!, pts[j]!, 0.28), undefined, lit ? '#fff6b0' : '#8f8a6a');
    });
  }
  return end(s, [{ poly: POWER, top: TOP + h }, { poly: POWER_BOWL, top: TOP + h + 2 }]);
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

export function buildPiece(p: PieceInfo, variant: number, rng: Rng, belts: readonly PieceBelt[], filled: number, detail: Detail = 'near'): THREE.Object3D {
  switch (p.kind) {
    case 'blank': return blank(p, variant, rng, detail);
    case 'plateFact': return plateFactory(p, variant, belts, filled, detail);
    case 'sphereFact': return sphereFactory(p, variant, belts, filled, detail);
    case 'tesseractFact': return tesseractFactory(p, variant, belts, filled, detail);
    case 'powerPlant': return powerPlant(p, variant, belts, filled, detail);
    default: return mine(p, rng, detail);
  }
}

/** A ribbon rises in a low arc where it crosses an input or output. */
export function liftOverChannels(p: PieceInfo, belt: PieceBelt, s: number): number {
  if (p.stubs.length === 0) return 0;
  const f = belt.at(s), d = stubDistance(p, f.x, f.z);
  return d > 10 ? 0 : 2.4 * (1 - Math.min(1, Math.max(0, (d - 4.2) / 5.8)) ** 2);
}
void shard;
