// Regolith Colony: the board pieces. A lunar base: cratered regolith, white and foil-wrapped pressure
// hulls, domes, a field of solar panels. A door in a wall is an input or the output of that building, nothing else:
// belts that cross its piece run under the ground, from a slot at one edge to a slot at the other
// (lib/underground.ts).
//
// Everything is built twice as light as it looks: no shape has faces that cannot be seen, round
// things have as many sides as their size on the screen needs, and every piece exists in a `far`
// form with the same masses, colours, signs and lights for the zoomed-out board. Nothing here cuts
// a wall with a shader: a door is a dark face inside its hood.

import * as THREE from 'three';
import type { Place } from '../lib/solid';
import { SLOT, openSlots, slotCorners } from '../lib/underground';
import { clamp, edgeFrame, hashString, makeRng, smoothstep } from '../lib/noise';
import type { Detail, Material, P2, PieceBelt, PieceInfo, Port, Stub } from '../lib/types';
import { GREEN, TAU, TOP, boltShape, keepClear, lid, ngon, outside, pathBelt, pathDistance, plusShape, recipeSymbols, rectShape, reversed, stackedSquares, symbolShape, walls, type Clear } from '../shared-colony/kit';
import { beltRoom, groundOf, type Ground, type GroundSpec } from './ground';
import { BELT, C, FINISH, PANEL, SOLAR, SURFACE, ground as groundMaterial, type UV } from './materials';
import { DOME, FIELD, GATE, INVERTER, POWER_SIGN, groundPlan, insetOf, solarRuns, ways } from './plan';
import { Kit, box, cap, crossFace, cyl, disc, flat, ring, rod, stone, sweep, ties, trough } from './shapes';
import { BAYS, ROOF, VAULT } from './seats';

/** The roof of every building's ground floor. */
const WALL_TOP = 11.6;
/** A door: half its clear width, and its height above the way's underside. */
const DOOR = { w: 5.6, h: 8.4 };
const INSIDE = '#101216';

/** Local +x along (dx, dz). */
const yawOf = (dx: number, dz: number): number => Math.atan2(-dz, dx);
const quad = (w: number, d: number): THREE.BufferGeometry => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);

// ── Sockets, slots, hoods ─────────────────────────────────────────────────────────────────────

const SOCKET_FAR = '#4a4d55';
/**
 * Where a belt can be plugged in: a dark plate at the edge with two bright contacts. Dark on the pale
 * ground, the same on every piece, and wholly under a belt that lies there.
 */
function socket(k: Kit, x: number, z: number, nx: number, nz: number): void {
  const yaw = Math.atan2(nx, nz), at = (e: number, u: number, y: number): Place => ({ x: x - nx * e + nz * u, y: TOP + y, z: z - nz * e - nx * u, yaw });
  // Far: one patch in the tone the plate and its bright contacts have together, so that a board seen
  // whole is not a net of black dots, and nothing changes when the view comes nearer.
  if (k.far) { k.hull.add(quad(7.4, 4.5), SOCKET_FAR, at(2.9, 0, 0.08), FINISH.rock); return; }
  k.hull.add(box(7.8, 0.45, 4.8), C.black, at(3, 0, 0), FINISH.rock);
  for (const u of [-1.7, 1.7]) k.lamp.add(quad(1.5, 2.8), C.post, at(3, u, 0.5));
}

/** The slot a belt goes down into: a dark trench cut into the ground, with a low kerb at its sides and the ground's edge over its inner end. */
function slot(k: Kit, q: Port): void {
  const [a, b, c, d] = slotCorners(q) as [P2, P2, P2, P2], face = (p: P2, r: P2, color: string): void => { k.hull.face([[p.x, 0, p.z], [p.x, TOP, p.z], [r.x, TOP, r.z], [r.x, 0, r.z]], color, FINISH.rock); };
  // Its floor, its two sides and its end, all dark: the belt goes out of sight there.
  k.hull.face([[a.x, 0.01, a.z], [d.x, 0.01, d.z], [c.x, 0.01, c.z], [b.x, 0.01, b.z]], INSIDE, FINISH.rock);
  face(a, d, '#3a3c42'); face(c, b, '#3a3c42'); face(d, c, INSIDE);
  const yaw = Math.atan2(q.nx, q.nz), at = (e: number, u: number): Place => ({ x: q.x - q.nx * e + q.nz * u, y: TOP - 0.1, z: q.z - q.nz * e - q.nx * u, yaw });
  const long = SLOT.lip - SLOT.flat;
  for (const u of [-1, 1]) k.hull.add(box(0.7, 0.6, long), C.steel, at(SLOT.flat + long / 2, u * (SLOT.half + 0.25)));
  k.hull.add(box(SLOT.half * 2 + 1.2, 0.95, 1.3), C.steel, at(SLOT.lip + 0.45, 0));
}

/** The outline of a door or its hood across the belt, from the left foot over the top to the right foot. */
function arch(w: number, h: number, r: number, far: boolean): [number, number][] {
  if (far) return [[-w, 0], [-w, h], [w, h], [w, 0]];
  const k = r * (1 - Math.SQRT1_2);
  return [[-w, 0], [-w, h - r], [-w + k, h - k], [-w + r, h], [w - r, h], [w - k, h - k], [w, h - r], [w, 0]];
}

/** Is a point inside the mass of a building's ground floor? */
type Mass = (x: number, z: number, y: number) => boolean;
interface Hood { readonly from: number; readonly to: number; readonly door: number; readonly mouth: number; readonly deep: number }
interface HoodSize { w?: number; h?: number; shell?: string; roof?: number }

/** The stretch of a path its hood covers; null: it does not touch the building. */
function hoodAt(path: PieceBelt, at: number, entering: boolean, mass: Mass, o: HoodSize = {}): Hood | null {
  const W = (o.w ?? DOOR.w) + 0.55, H = (o.h ?? DOOR.h) + 0.55, dir = entering ? 1 : -1;
  const touch = (s: number, all: boolean): boolean => {
    const f = path.at(s);
    // Seven places across, so a corner of the wall between two of them does not stand in the door.
    let n = 0;
    for (let i = -3; i <= 3; i++) {
      const u = (W * i) / 3;
      const x = f.x - f.tz * u, z = f.z + f.tx * u;
      if (all) { if (mass(x, z, f.y + 0.6) && mass(x, z, o.roof ? Math.min(o.roof, f.y + H) : f.y + H)) n++; } else if (mass(x, z, f.y + 0.6)) return true;
    }
    return n === 7;
  };
  let first: number | null = null, last: number | null = null;
  for (let i = -20; i <= 40; i++) {
    const s = at + dir * i * 0.5;
    if (s < path.s0 || s > path.s1) continue;
    if (first === null && touch(s, false)) first = i;
    // No longer than 6 mm into the wall: along a corner it would grow to a shed on the roof.
    if (first !== null && (touch(s, true) || i >= first + 12)) { last = i; break; }
  }
  if (first === null) return null;
  const lo = path.s0 + 0.25, hi = path.s1 - 0.25;
  const door = clamp(at + dir * (first * 0.5 - 0.45), lo, hi), mouth = clamp(door - dir * 1.5, lo, hi), deep = clamp(at + dir * ((last ?? first + 6) * 0.5 + 0.6), lo, hi);
  return { from: Math.min(mouth, deep), to: Math.max(mouth, deep), door, mouth, deep };
}

/**
 * The hood where a path goes into a building (or comes out of it) near distance `at`: an arch that
 * stands proud of the wall, its rim lit in `rim`, a dark door inside it. It reaches from before the
 * place its first corner touches the building to where its last corner is inside, so it fits a wall
 * met at a slant and a dome alike (`roof`: under a flat roof, how high that is: a hood may rise over it).
 */
function hood(k: Kit, path: PieceBelt, at: number, entering: boolean, rim: string, mass: Mass, o: HoodSize = {}): void {
  const w = o.w ?? DOOR.w, h = o.h ?? DOOR.h, W = w + 0.55, H = h + 0.55, dir = entering ? 1 : -1, span = hoodAt(path, at, entering, mass, o);
  if (!span) return;
  const { door, mouth, deep } = span;
  const outer = arch(W, H, 2.9, k.far), inner = arch(w, h, 2.4, k.far);
  sweep(k.hull, path, outer, Math.min(mouth, deep), Math.max(mouth, deep), o.shell ?? C.grey, { far: k.far });
  // The lit rim: the face of the hood round its mouth.
  const f = path.at(mouth), point = ([u, v]: readonly [number, number]): [number, number, number] => [f.x - f.tz * u, f.y + v, f.z + f.tx * u];
  for (let i = 1; i < outer.length; i++) {
    const q = [point(outer[i - 1]!), point(outer[i]!), point(inner[i]!), point(inner[i - 1]!)];
    k.lamp.face(entering ? [q[0]!, q[3]!, q[2]!, q[1]!] : q, rim);
  }
  if (k.far) crossFace(k.hull, path, inner, mouth + dir * 0.3, !entering, INSIDE);
  else {
    sweep(k.hull, path, [...inner].reverse(), Math.min(mouth, door), Math.max(mouth, door), INSIDE);
    crossFace(k.hull, path, inner, door, !entering, INSIDE);
    // Closed at its inner end: a belt that arches inside lifts its hood above the roof.
    crossFace(k.hull, path, outer, deep, entering, o.shell ?? C.grey);
  }
}

// ── Signs ───────────────────────────────────────────────────────────────────────────────────────

/** Where a meeple stands by a building, and where the signs lie. */
export const MEEPLE: P2 = { x: 0, z: 19.6 };
const SIGN = { inX: -27.3, inZ: -3.4, outX: 27.4, outZ: -1.8, boltZ: -11.9 };
/** On the Tesseract Factory they lie a little further from the ways, which spread there. */
const signsAt = (p: PieceInfo): typeof SIGN => (p.kind === 'tesseractFact' ? { ...SIGN, inZ: -5.6, outZ: -2.8, boltZ: -12.4 } : SIGN);
/** The board of power bolts: its middle and width. */
const boltBoard = (n: number): { x: number; w: number } => { const w = n * 3.7 + 1.4; return { x: 33 - w / 2, w }; };

/** A sign lying on the ground: a light board in a dark frame. Returns the height of its face. */
function board(k: Kit, x: number, z: number, w: number, d: number, face: string = C.white): number {
  k.hull.add(box(w + 1.1, 0.5, d + 1.1), C.dark, { x, y: TOP - 0.05, z });
  k.hull.add(flat(rectShape(w, d, 0.9), k.n(2, 1)), face, { x, y: TOP + 0.5, z });
  return TOP + 0.56;
}
const symbol = (k: Kit, m: Material, x: number, y: number, z: number, size: number): Kit => { k.lamp.add(flat(symbolShape(m, size), m === 'sphere' ? k.n(8, 5) : 2), GREEN[m], { x, y, z }); return k; };

/** The symbols of a factory: what goes in (west), what comes out and the power it takes (east). */
function signs(k: Kit, p: PieceInfo): void {
  const ins = recipeSymbols(p), at = signsAt(p), { inX: x, inZ: z } = at;
  if (ins.length) {
    const y = board(k, x, z, 11.4, ins.length === 3 ? 11.8 : 7.6);
    if (ins.length === 1) symbol(k, ins[0]!, x, y, z, 6.6);
    else if (ins.length === 2) { symbol(k, ins[0]!, x - 2.7, y, z, 5.1); symbol(k, ins[1]!, x + 2.8, y, z, 5.1); }
    else { symbol(k, ins[0]!, x, y, z - 2.9, 5.3); symbol(k, ins[1]!, x - 2.8, y, z + 2.8, 5); symbol(k, ins[2]!, x + 2.8, y, z + 2.8, 5); }
  }
  if (p.recipe) {
    const y = board(k, at.outX, at.outZ, 8.6, 8.6);
    symbol(k, p.recipe.product, at.outX, y, at.outZ, p.recipe.product === 'tesseract' ? 7.6 : 6.6);
    const bolts = boltBoard(p.power), yb = board(k, bolts.x, at.boltZ, bolts.w, 7.4, C.sign);
    for (let i = 0; i < p.power; i++) k.lamp.add(flat(boltShape(6.4)), C.power, { x: bolts.x + (i - (p.power - 1) / 2) * 3.7, y: yb, z: at.boltZ });
  }
}

// ── Building blocks ─────────────────────────────────────────────────────────────────────────────

interface Ctx {
  readonly k: Kit; readonly on: boolean; readonly variant: number;
  /**
   * Whose building it is, shown on the building itself: the band round its walls, dark while nobody
   * has claimed it, is in the owner's colour, with the finish that player's belts and Control Modules
   * have. `owner`: that colour, or null.
   */
  readonly band: string; readonly finish: UV; readonly owner: string | null;
  /** Clear of the building's own conveyors: a window may be there. */
  readonly free: (x: number, z: number) => boolean;
}

const grown = (plan: readonly P2[], f: number): P2[] => {
  const cx = plan.reduce((s, q) => s + q.x, 0) / plan.length, cz = plan.reduce((s, q) => s + q.z, 0) / plan.length;
  return plan.map(q => ({ x: cx + (q.x - cx) * f, z: cz + (q.z - cz) * f }));
};

/** A Control Module bay: a collar round a socket, ringed with light; cold while it is empty. */
export function bay(k: Kit, x: number, y: number, z: number, taken: boolean): void {
  const n = k.n(12, 8);
  k.hull.add(cyl(3.75, 1.1, n, { top: 3.1, caps: 'none' }), C.shell, { x, y, z });
  k.lamp.add(ring(2.2, 3.1, n), taken ? C.warm : C.cold, { x, y: y + 1.1, z });
  k.hull.add(disc(2.2, n), taken ? C.steel : C.dark, { x, y: y + 1.1, z });
}

/** A row of windows along the walls of a ground plan, left out where belts and conveyors go through. */
function windows(k: Kit, plan: readonly P2[], y: number, clear: (x: number, z: number) => boolean, lit: boolean, gap = 4.4, size: readonly [number, number] = [2.7, 2.1]): void {
  const pane = new THREE.PlaneGeometry(size[0], size[1]);
  for (let i = 0; i < plan.length; i++) {
    const a = plan[i]!, c = plan[(i + 1) % plan.length]!, l = Math.hypot(c.x - a.x, c.z - a.z), n = Math.floor((l - 1.2) / gap);
    if (n < 1) continue;
    const ux = (c.x - a.x) / l, uz = (c.z - a.z) / l;
    // Outwards: away from the plan's middle.
    const mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2, s = outside(plan, mx - uz, mz + ux) > 0 ? 1 : -1, nx = -uz * s, nz = ux * s;
    for (let j = 0; j < n; j++) {
      const t = l / 2 + (j - (n - 1) / 2) * gap, x = a.x + ux * t, z = a.z + uz * t;
      if (!clear(x, z)) continue;
      const on = lit ? (i * 7 + j * 3) % 5 !== 0 : (i * 5 + j * 3) % 4 === 0, at = { x: x + nx * 0.07, y: y + size[1] / 2, z: z + nz * 0.07, yaw: Math.atan2(nx, nz) };
      if (on) k.lamp.add(pane, (i + j) % 4 === 0 ? C.light : C.warm, at); else k.hull.add(pane, C.glassOff, at, FINISH.gloss);
    }
  }
}

/** A mast with a lamp on top. */
function mast(c: Ctx, x: number, z: number, h: number, y = ROOF, color: string = C.cold): void {
  c.k.hull.add(rod([0, 0, 0], [0, h, 0], 0.4), C.grey, { x, y, z });
  c.k.lamp.add(stone(0.55, false), color, { x, y: y + h + 0.3, z });
}

/** The turning nested cube of a Tesseract Factory, and the Tesseract itself: one mesh in its own group, so it can turn. */
export function tesseract(size: number, detail: Detail | undefined, corner = true): THREE.Group {
  const k = new Kit(detail), h = size / 2, q = h * 0.5, w = size * 0.085;
  const corners = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => [x, y, z] as const)));
  for (const a of corners) for (const c of corners) {
    const diff = (a[0] !== c[0] ? 1 : 0) + (a[1] !== c[1] ? 1 : 0) + (a[2] !== c[2] ? 1 : 0);
    if (diff !== 1 || a > c) continue;
    k.hull.add(rod([a[0] * h, a[1] * h, a[2] * h], [c[0] * h, c[1] * h, c[2] * h], w, !k.far, k.far), '#1d8a3a', null, FINISH.core, k.far);
  }
  if (!k.far) for (const a of corners) k.hull.add(rod([a[0] * h, a[1] * h, a[2] * h], [a[0] * q, a[1] * q, a[2] * q], w * 0.55), '#1d8a3a', null, FINISH.core);
  k.hull.add(new THREE.BoxGeometry(q * 2, q * 2, q * 2), '#43e374', null, FINISH.core);
  const made = k.build('tesseract'), g = new THREE.Group();
  // Standing on a corner, as the four-point star does.
  if (corner) made.rotation.set(Math.atan(Math.SQRT1_2), 0, Math.PI / 4);
  g.add(made);
  g.name = 'spin';
  return g;
}

// ── Buildings ───────────────────────────────────────────────────────────────────────────────────
// Each kind has its own ground plan, height and places for its three Control Modules, the same in
// every variant (variants differ in small things only). The bays of a kind stand at one height, well
// apart, and nothing near them is tall enough to stand between a number and a viewer who looks down
// at 45 degrees from any side:
//   Plate Factory      a low vaulted rolling hall, the bays in a row on its ridge, a mill stand at one end;
//   Sphere Factory     one great dome straight from the ground, the bays as three turrets round its skirt;
//   Tesseract Factory  three stepped levels under a caged, turning nested cube, the bays on three foil drums along its front;
//   Power Plant        no building: a field of low solar panels in rows, with a small inverter house where
//                      the way in ends and the bays on three low pods among the panels.
// Whose a building is shows on the building: the dark band round its walls (and round the dome, the
// tower, the pods) takes the owner's colour, and so do the frames of the solar panels.

const L2 = ROOF + 5.4, L3 = L2 + 6;

/** The ground floor on a plan: a pad, walls, foil at the foot, a dark band of windows, a roof with a trim line. */
function shell(c: Ctx, plan: readonly P2[], o: { hull?: string; roof?: string; rim?: string } = {}): void {
  const { k } = c;
  k.hull.add(lid(plan, TOP + 0.06, 1, 1.07), C.steel, null, FINISH.rock);
  k.hull.add(walls(plan, TOP, WALL_TOP), o.hull ?? C.white);
  k.hull.add(walls(grown(plan, 1.006), TOP + 5.2, TOP + 8.1), c.band, null, c.finish);
  k.hull.add(walls(grown(plan, 1.012), TOP, TOP + 2.2), C.foil, null, FINISH.foil);
  k.hull.add(lid(plan, ROOF, 1, 1.03), o.roof ?? C.roof);
  k.hull.add(walls(grown(plan, 1.03), WALL_TOP, ROOF), o.rim ?? C.grey);
  k.hull.add(walls(grown(plan, 1.036), WALL_TOP + 0.2, WALL_TOP + 0.62), C.trim);
  windows(k, grown(plan, 1.012), TOP + 5.6, c.free, c.on);
}

/** An upper storey on a plan from y0 to y1: walls, a dark band with lit windows, a roof with its rim and trim line. */
function storey(c: Ctx, plan: readonly P2[], y0: number, y1: number, o: { hull?: string; roof?: string; gap?: number } = {}): void {
  const { k } = c;
  k.hull.add(walls(plan, y0, y1 - 0.7), o.hull ?? C.white);
  k.hull.add(walls(grown(plan, 1.008), y0 + 1.5, y0 + 3.7), c.band, null, c.finish);
  k.hull.add(lid(plan, y1, 1, 1.04), o.roof ?? C.roof);
  k.hull.add(walls(grown(plan, 1.04), y1 - 0.7, y1), C.grey);
  if (!k.far) k.hull.add(walls(grown(plan, 1.048), y1 - 0.55, y1 - 0.15), C.trim);
  windows(k, grown(plan, 1.016), y0 + 1.75, () => true, c.on, o.gap ?? 3.4, [2.2, 1.7]);
}

/** The cross-section of the rolling hall's roof: a low arch, flat along the ridge where the bays stand. */
function vault(eave: number, level: number, rise: number, steps: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-eave, 0);
  for (let i = 1; i <= steps; i++) { const t = (i / steps) * (Math.PI / 2); s.lineTo(-level - (eave - level) * Math.cos(t), rise * Math.sin(t)); }
  for (let i = 0; i <= steps; i++) { const t = Math.PI / 2 - (i / steps) * (Math.PI / 2); s.lineTo(level + (eave - level) * Math.cos(t), rise * Math.sin(t)); }
  s.closePath();
  return s;
}

/** Plate Factory: a rolling hall. Ore goes in at one end; at the other a mill stand rolls a pale strip of plate down to the conveyor. */
function plateHull(c: Ctx, plan: readonly P2[]): void {
  const { k } = c, zc = 3.5, x0 = -13.6, len = 27.2, level = 3.7, eave = 8.7, steps = k.n(4, 2);
  shell(c, plan);
  k.hull.add(new THREE.ExtrudeGeometry(vault(eave, level, VAULT, steps), { depth: len, bevelEnabled: false }).rotateY(Math.PI / 2), C.white, { x: x0, y: ROOF, z: zc });
  // Ribs over it (three, or four thinner ones), and a strip of light along each side of the ridge.
  const ribs = c.variant === 0 ? [-9, 0, 9] : [-11.2, -4.9, 4.9, 11.2], thick = c.variant === 0 ? 0.9 : 0.6;
  for (const x of ribs) k.hull.add(new THREE.ExtrudeGeometry(vault(eave + 0.3, level, VAULT + 0.3, steps), { depth: thick, bevelEnabled: false }).rotateY(Math.PI / 2), c.variant === 0 ? C.grey : C.mid, { x: x - thick / 2, y: ROOF, z: zc });
  for (const side of [-1, 1]) {
    const at = { x: 0, y: ROOF + VAULT + 0.05, z: zc + side * (level + 0.1) };
    if (c.on) k.lamp.add(quad(len - 3, 0.7), C.warm, at); else k.hull.add(quad(len - 3, 0.7), C.glassOff, at, FINISH.gloss);
  }
  if (c.variant === 1) {
    k.hull.add(cap(2.5, k.n(10, 6), k.n(4, 2)), C.foil, { x: -11.4, y: ROOF + 0.5, z: zc - 7.2 }, FINISH.foil);
    mast(c, -12.6, zc + 7.6, 5);
  } else mast(c, -12.6, zc - 7.4, 5.5);

  // The mill stand over the output: two housings, two rolls, and the strip of plate that runs down to the conveyor.
  const mx = 11.9, mz = 11.4, yr = ROOF + 1.5;
  for (const side of [-1, 1]) {
    k.hull.add(box(3.6, 6.4, 1.5), C.steel, { x: mx, y: yr - 0.6, z: mz + side * 3.7 }, k.far ? FINISH.paint : PANEL);
    k.hull.add(box(3.7, 0.9, 1.6), C.trim, { x: mx, y: yr + 5.8, z: mz + side * 3.7 });
  }
  for (const [y, tint] of [[yr + 1.5, C.mid], [yr + 4.2, C.grey]] as const) k.hull.add(cyl(1.35, 6, k.n(8, 6), { caps: 'none' }).translate(0, -3, 0).rotateX(Math.PI / 2), tint, { x: mx, y, z: mz });
  // The strip: polished steel, almost white. (Not the green of Plate: a green band beside a conveyor reads as the green player's belt.)
  const run: (readonly [number, number])[] = [[mx - 0.4, yr + 2.85], [14.6, yr + 2.6], [15.9, yr + 1.4], [16.9, TOP + 9.6], [17.6, TOP + 6], [18.4, TOP + SURFACE + 0.9]];
  for (let i = 1; i < run.length; i++) {
    const [ax, ay] = run[i - 1]!, [bx, by] = run[i]!, za = mz - (mz - 9.1) * ((i - 1) / (run.length - 1)), zb = mz - (mz - 9.1) * (i / (run.length - 1)), w = 1.7;
    k.hull.face([[ax, ay, za - w], [ax, ay, za + w], [bx, by, zb + w], [bx, by, zb - w]], '#eef1f4', FINISH.gloss);
  }
}

/** Sphere Factory: one great dome. Belts go into it through short tubes; the bays are three turrets round its skirt. */
function sphereHull(c: Ctx, plan: readonly P2[]): void {
  const { k } = c, { r, cy } = DOME, sides = k.n(24, 14);
  k.hull.add(lid(plan, TOP + 0.06, 1, 1.08), C.steel, null, FINISH.rock);
  k.hull.add(cap(r, sides, k.n(8, 5), Math.acos((TOP - cy) / r)), C.white, { y: cy });
  // Foil round its foot, a trim line above it, a band of glass high up.
  k.hull.add(walls(ngon(sides, r + 0.12), TOP, TOP + 2.6), C.foil, null, FINISH.foil);
  k.hull.add(walls(ngon(sides, r + 0.05), TOP + 2.6, TOP + 3.15), C.trim);
  if (c.owner) {
    // Claimed: the band is the owner's, broader, and the light shows through a row of windows in it.
    const y0 = cy + 10.9, y1 = cy + 13.85, r0 = 11.05, r1 = 7.8, slant = Math.hypot(r0 - r1, y1 - y0), out = 0.07, panes = k.n(12, 8);
    k.hull.add(cyl(r0, y1 - y0, sides, { top: r1, caps: 'none' }), c.band, { y: y0 }, c.finish);
    for (let i = 0; i < panes; i++) {
      const a = ((i + 0.5) / panes) * TAU, cs = Math.cos(a), sn = Math.sin(a), half = k.far ? 1.5 : 1.15;
      const at = (t: number, u: number): [number, number, number] => { const r = r0 + (r1 - r0) * t + (out * (y1 - y0)) / slant; return [cs * r - sn * u, y0 + (y1 - y0) * t + (out * (r0 - r1)) / slant, sn * r + cs * u]; };
      const pane = [at(0.24, half), at(0.24, -half), at(0.76, -half * 0.8), at(0.76, half * 0.8)];
      if (c.on && i % 5 !== 2) k.lamp.face(pane, i % 4 === 0 ? C.light : C.warm); else k.hull.face(pane, C.glassOff, FINISH.gloss);
    }
  } else {
    const band = cyl(9.62, 1.7, sides, { top: 7.8, caps: 'none' });
    if (c.on) k.lamp.add(band, C.warm, { y: cy + 12.15 }); else k.hull.add(band, C.dark, { y: cy + 12.15 }, FINISH.gloss);
  }
  // The cap, with its beacon.
  k.hull.add(cyl(c.variant === 1 ? 2.8 : 3.6, 0.9, k.n(12, 8)), C.grey, { y: cy + r - 0.35 });
  const beacon = disc(c.variant === 1 ? 1.8 : 2.4, k.n(12, 8));
  if (c.on) k.lamp.add(beacon, C.warm, { y: cy + r + 0.58 }); else k.hull.add(beacon, C.dark, { y: cy + r + 0.58 });
  mast(c, 2, -1.2, 4.5, cy + r - 0.4);
  if (c.variant === 1) {
    // A ring gantry on struts.
    k.hull.add(new THREE.TorusGeometry(14.6, 0.45, 4, k.n(20, 12)).rotateX(Math.PI / 2), C.grey, { y: 13.6 });
    if (!k.far) for (let i = 0; i < 6; i++) { const t = (i / 6) * TAU + 0.4; k.hull.add(rod([Math.cos(t) * 14.6, 13.6, Math.sin(t) * 14.6], [Math.cos(t) * 12.4, 12.4, Math.sin(t) * 12.4], 0.36), C.grey); }
  }
  // A turret under each bay.
  for (const [x, z, y] of BAYS['sphereFact']!) {
    k.hull.add(cyl(4.1, y - 1.1 - 6, k.n(12, 8), { top: 3.75, caps: 'none' }), C.shell, { x, y: 6, z });
    k.hull.add(cyl(3.82, 0.45, k.n(12, 8), { caps: 'none' }), C.trim, { x, y: y - 1.85, z });
  }
}

/** Tesseract Factory: three stepped levels, a foil tank and a tower beside the top one, and the caged cube turning above it all. */
function tesseractHull(c: Ctx, plan: readonly P2[], detail: Detail | undefined): THREE.Object3D {
  const { k } = c, f = c.variant === 1 ? -1 : 1, cz2 = -2.5, cz3 = -4.7;
  shell(c, plan);
  storey(c, ngon(8, 12.5, { z: cz2, turn: Math.PI / 8 }), ROOF, L2, { hull: C.shell });
  storey(c, c.variant === 0 ? ngon(k.n(12, 8), 6.2, { z: cz3, turn: Math.PI / 12 }) : ngon(8, 6.4, { z: cz3, turn: Math.PI / 8 }), L2, L3, { gap: 3 });
  // The crown: a collar, four prongs with a hoop, and the cube turning inside them.
  k.hull.add(cyl(4.4, 1.5, k.n(12, 8), { top: 3.7 }), C.grey, { y: L3, z: cz3 });
  k.lamp.add(disc(3, k.n(12, 8)), c.on ? '#7dffa6' : '#1d5a30', { y: L3 + 1.53, z: cz3 });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, cs = Math.cos(a), sn = Math.sin(a);
    // Short prongs: nothing of the crown but the cube itself stands higher than a number.
    const pts: [number, number, number][] = [[cs * 4, L3 + 0.8, cz3 + sn * 4], [cs * 6.6, L3 + 3.2, cz3 + sn * 6.6], [cs * 6.9, L3 + 5.8, cz3 + sn * 6.9]];
    for (let j = 1; j < pts.length; j++) k.hull.add(rod(pts[j - 1]!, pts[j]!, 0.8), C.white);
    k.lamp.add(stone(0.6, false), c.on ? C.light : C.mid, { x: cs * 6.9, y: L3 + 6.2, z: cz3 + sn * 6.9 });
  }
  k.hull.add(new THREE.TorusGeometry(6.8, 0.3, 4, k.n(16, 8)).rotateX(Math.PI / 2), C.grey, { y: L3 + 4.4, z: cz3 });
  const spin = tesseract(6.2, detail);
  spin.position.set(0, L3 + 7.1, cz3);

  // A foil tank on one side, a tower on the other, each bridged to the top level.
  const tx = -11.6 * f, sx = 11.4 * f, sz = -9.2, round = k.n(12, 8);
  k.hull.add(cyl(4, 6.4, round, { caps: 'none' }), C.foil, { x: tx, y: ROOF, z: sz }, FINISH.foil);
  k.hull.add(cap(4, round, k.n(4, 2)), C.white, { x: tx, y: ROOF + 6.4, z: sz });
  k.hull.add(cyl(4.06, 0.5, round, { caps: 'none' }), C.trim, { x: tx, y: ROOF + 4.4, z: sz });
  k.hull.add(box(7, 8.6, 7.6), C.white, { x: sx, y: ROOF, z: sz }, k.far ? FINISH.paint : PANEL);
  k.hull.add(box(7.1, 1.9, 7.7), c.band, { x: sx, y: ROOF + 4.6, z: sz }, c.finish);
  for (const dz of [-2, 0, 2]) for (const side of [-1, 1]) {
    const at = { x: sx + side * 3.58, y: ROOF + 5.55, z: sz + dz, yaw: (side * Math.PI) / 2 }, pane = new THREE.PlaneGeometry(1.2, 1.2);
    if (c.on) k.lamp.add(pane, C.warm, at); else k.hull.add(pane, C.glassOff, at, FINISH.gloss);
  }
  k.hull.add(box(7.6, 0.5, 8.2), C.grey, { x: sx, y: ROOF + 8.6, z: sz });
  mast(c, sx + 2 * f, sz - 2.4, 9, ROOF + 9.1);
  // A dish on the tower, looking up and away.
  k.hull.add(rod([0, 0, 0], [0, 2, 0], 0.6), C.grey, { x: sx - f, y: ROOF + 9.1, z: sz + 1 });
  k.hull.add(cyl(0.5, 1.3, k.n(10, 6), { top: 2.7, caps: 'top' }).rotateX(0.75).rotateY(f > 0 ? 2.2 : -2.2), C.white, { x: sx - f, y: ROOF + 11, z: sz + 1 });
  for (const [x, y] of [[tx, ROOF + 7.6], [sx, ROOF + 7.4]] as const) k.hull.add(rod([x - Math.sign(x) * 3, y, sz + 1.2], [Math.sign(x) * 4.6, y, cz3 - 2.6], 1.5, true), C.shell);
  // Two fat foil mains from the tank into the second level.
  if (!k.far) for (const dz of [-1.3, 1.3]) {
    const pts: [number, number, number][] = [[tx + 2 * f, ROOF + 2.4, sz + 3 + dz], [tx + 3 * f, ROOF + 7.6, sz + 5.5 + dz], [-7 * f, L2 + 2.4, cz2 - 1 + dz], [-5 * f, L2 + 0.4, cz3 + dz * 0.6]];
    for (let j = 1; j < pts.length; j++) k.hull.add(rod(pts[j - 1]!, pts[j]!, 1.3), C.foil, null, FINISH.foil);
  }
  // Radiators on the second level, to both sides.
  for (const side of [-1, 1]) {
    if (k.far) k.hull.add(box(3.4, 3.2, 4.6), C.white, { x: side * 9.9, y: L2, z: cz2 + 0.4 });
    else for (let i = 0; i < 4; i++) k.hull.add(box(0.4, 3.2, 4.6), C.white, { x: side * (8.1 + i * 1.2), y: L2, z: cz2 + 0.4 });
    k.hull.add(box(5.2, 0.45, 5.2), C.steel, { x: side * 9.9, y: L2, z: cz2 + 0.4 });
  }
  // Each bay stands on a foil drum of its own, the three in a row along the front.
  for (const [bx, bz, by] of BAYS['tesseractFact']!) {
    k.hull.add(cyl(4.4, by - 1.1 - ROOF, round), C.foil, { x: bx, y: ROOF, z: bz }, FINISH.foil);
    k.hull.add(cyl(4.46, 0.45, round, { caps: 'none' }), C.trim, { x: bx, y: by - 1.75, z: bz });
  }
  return spin;
}

/**
 * Power Plant: a solar field, and no building. Rows of low panels fill the piece, all leaning the same
 * way; where a belt runs under the piece its panels are left out, so the belt's path shows on the ground
 * from slot to slot. Among the rows stand only what the game needs: the small inverter house the way in
 * ends in, three pods for the Control Modules, the sign (the bolt and the plus) lying in the east.
 * Whose it is shows on the frames of all the panels, and on the bands of the inverter and the pods.
 */
function powerField(c: Ctx, p: PieceInfo, plan: readonly P2[], belts: readonly PieceBelt[]): void {
  const { k } = c, glow = c.on ? C.power : '#6d6426', { x: ix, z: iz } = INVERTER;
  // The inverter: a lamp in the colour of power on its roof, lit when the plant runs.
  shell(c, plan);
  k.lamp.add(ring(2.3, 3.1, k.n(12, 8)), glow, { x: ix, y: ROOF + 0.05, z: iz });
  if (c.variant === 1) k.hull.add(cap(1.9, k.n(10, 6), k.n(4, 2)), C.foil, { x: ix, y: ROOF + 0.2, z: iz }, FINISH.foil);
  else mast(c, ix, iz, 3, ROOF, glow);

  // The rows: each a low wedge in the frame's colour, a panel of cells let into its face for every unit.
  const { depth, foot, rise } = FIELD, frame = c.owner ?? C.shell, y0 = TOP + foot, y1 = y0 + rise, low = TOP - 0.2;
  const slope = Math.hypot(depth, rise), up = (0.05 * depth) / slope, out = (0.05 * rise) / slope;
  for (const r of solarRuns(p, belts, MEEPLE)) {
    const { x0, x1 } = r, zf = r.z + depth / 2, zb = r.z - depth / 2;
    k.hull.face([[x0, y0, zf], [x1, y0, zf], [x1, y1, zb], [x0, y1, zb]], frame, c.finish);
    k.hull.face([[x1, low, zb], [x0, low, zb], [x0, y1, zb], [x1, y1, zb]], frame, c.finish);
    k.hull.face([[x0, low, zf], [x1, low, zf], [x1, y0, zf], [x0, y0, zf]], frame, c.finish);
    k.hull.face([[x0, low, zb], [x0, low, zf], [x0, y0, zf], [x0, y1, zb]], frame, c.finish);
    k.hull.face([[x1, low, zf], [x1, low, zb], [x1, y1, zb], [x1, y0, zf]], frame, c.finish);
    for (const q of r.cells) {
      // The frame shows round every panel: at its long edges, and between it and the next.
      const a = q.x0 + (q.u0 === 0 ? 0.4 : 0.25), b = q.x1 - (q.u1 === 1 ? 0.4 : 0.25), at = (x: number, t: number): [number, number, number] => [x, y0 + rise * t + up, zf - depth * t + out];
      const u0 = SOLAR[0] + (SOLAR[2] - SOLAR[0]) * q.u0, u1 = SOLAR[0] + (SOLAR[2] - SOLAR[0]) * q.u1;
      k.hull.face([at(a, 0.13), at(b, 0.13), at(b, 0.87), at(a, 0.87)], C.cells, undefined, [[u0, SOLAR[1]], [u1, SOLAR[1]], [u1, SOLAR[3]], [u0, SOLAR[3]]]);
    }
  }

  // A pod for each Control Module: low, with its band.
  for (const [x, z, y] of BAYS['powerPlant']!) {
    const n = k.n(12, 8);
    k.hull.add(cyl(4.2, y - 0.8 - TOP, n, { top: 3.75, caps: 'none' }), C.shell, { x, y: TOP - 0.3, z });
    k.hull.add(cyl(4.14, 1.6, n, { top: 3.99, caps: 'none' }), c.band, { x, y: TOP + 1.3, z }, c.finish);
  }

  // The sign: on the ground, where nothing can ever stand on it.
  const yb = board(k, POWER_SIGN.x, POWER_SIGN.z, POWER_SIGN.hx * 2, POWER_SIGN.hz * 2, C.sign);
  k.lamp.add(flat(boltShape(8.6)), C.power, { x: POWER_SIGN.x - 0.4, y: yb, z: POWER_SIGN.z + 1 });
  k.lamp.add(flat(plusShape(3.4, 1)), C.light, { x: POWER_SIGN.x + 2.4, y: yb, z: POWER_SIGN.z - 3.1 });
}

/** Stones in the places no belt can ever reach (so they need not know the belts), each clear of what `ok` guards. Kept per kind and variant. */
const scattered = new Map<string, readonly { x: number; z: number; r: number; turn: number; squash: number; tone: number }[]>();
function stones(k: Kit, p: PieceInfo, variant: number, g: Ground, n: number, ok: (x: number, z: number, r: number) => boolean, size = 1): void {
  const key = `${p.kind}|${variant}`;
  let list = scattered.get(key);
  if (!list) {
    const rng = makeRng(hashString(`stones ${key}`)), room = beltRoom(p), made: { x: number; z: number; r: number; turn: number; squash: number; tone: number }[] = [];
    const hx = Math.max(...p.outline.map(q => q.x)), hz = Math.max(...p.outline.map(q => q.z));
    for (let i = 0; i < 700 && made.length < n; i++) {
      const x = (rng() * 2 - 1) * hx, z = (rng() * 2 - 1) * hz, r = (0.9 + rng() * rng() * 1.8) * size, turn = rng() * TAU, squash = 0.55 + rng() * 0.3, tone = rng();
      if (edgeFrame(p, x, z).d < 4.6 + r * 0.5 || room(x, z) < 4.9 + r || made.some(s => Math.hypot(s.x - x, s.z - z) < s.r + r + 1.2) || !ok(x, z, r) || g.craters.some(c => Math.hypot(c.x - x, c.z - z) < c.r * 1.3 + r)) continue;
      made.push({ x, z, r, turn, squash, tone });
    }
    scattered.set(key, list = made);
  }
  let shown = 0;
  for (const s of list) {
    if (k.far && (s.r < 1.9 || shown++ >= 4)) continue;
    k.hull.add(stone(s.r, !k.far).scale(1, s.squash, 1), new THREE.Color('#8f9094').lerp(new THREE.Color('#c4c3bf'), s.tone), { x: s.x, y: g.height(s.x, s.z) + s.r * s.squash * 0.45, z: s.z, yaw: s.turn }, FINISH.rock, true);
  }
}

/** The ways in and out of a building: the conveyor's path as the material goes (`run`), where it meets the wall (`at`), and what is counted as its start for the arrow heads: the edge, as a belt's are from edge to edge. */
interface Doorway { readonly stub: Stub; readonly path: PieceBelt; readonly run: PieceBelt; readonly input: boolean; readonly at: number; readonly start: number }
function doorways(p: PieceInfo): readonly Doorway[] {
  const wide = groundPlan(p), lanes = ways(p);
  return p.stubs.map((stub, i) => {
    const path = lanes[i]!, input = stub.kind === 'input', len = path.s1;
    let meet = 0;
    while (meet < len && outside(wide, path.at(meet).x, path.at(meet).z) > 0) meet += 0.2;
    return { stub, path, run: input ? path : reversed(path), input, at: input ? meet : len - meet, start: input ? 0 : -len };
  });
}
const DOORWAY = { w: 4.8, h: 6.4 };
/** The bulk of a building, for its doors. */
function massOf(p: PieceInfo): Mass {
  const wide = groundPlan(p);
  return p.kind === 'sphereFact' ? (x, z, y): boolean => x * x + z * z + (y - DOME.cy) ** 2 < DOME.r * DOME.r : (x, z, y): boolean => y < ROOF && outside(wide, x, z) < 0;
}
const roofOf = (p: PieceInfo): { roof?: number } => (p.kind === 'sphereFact' ? {} : { roof: ROOF - 0.2 });

/**
 * The base's own conveyor on an input or output: a belt but for its colour, from the tile's edge into
 * the hooded door. With a Teleporter on it, it begins (or ends) in the portal.
 */
export function way(p: PieceInfo, stub: Stub, teleporter: boolean, detail?: Detail): THREE.Object3D {
  const k = new Kit(detail), { run, input, at, start, path } = doorways(p).find(d => d.stub === stub)!, len = path.s1;
  const h = hoodAt(run, at, input, massOf(p), { ...DOORWAY, ...roofOf(p) }), edge = teleporter ? insetOf(p) + GATE.portal - 0.4 : 0;
  const from = input ? edge : h ? h.to - 2.2 : at, to = input ? (h ? h.from + 2.2 : at) : len - edge;
  trough(k.belt, run, C.conveyor, k.far, { s0: from, s1: to, start });
  if (!k.far) ties(k.belt, run, input ? edge : h?.to ?? at, input ? h?.from ?? at : len - edge, start);
  return k.build('way');
}

function building(p: PieceInfo, variant: number, belts: readonly PieceBelt[], filled: number, detail: Detail | undefined, owner: string | null): THREE.Object3D {
  const k = new Kit(detail), plan = groundPlan(p, k.far), wide = groundPlan(p), power = p.kind === 'powerPlant', dome = p.kind === 'sphereFact', on = filled > 0;
  const lanes = ways(p);

  // What stones and craters keep off: signs, conveyors, belt points, where things stand.
  const clear: Clear = keepClear(p, MEEPLE, lanes), at = signsAt(p), ins = recipeSymbols(p).length;
  if (ins) clear.rect(at.inX, at.inZ, 6.4, ins === 3 ? 6.6 : 4.5);
  if (p.recipe) clear.rect(at.outX, at.outZ, 5, 5).rect(boltBoard(p.power).x, at.boltZ, boltBoard(p.power).w / 2 + 0.7, 4.4);
  if (power) clear.rect(POWER_SIGN.x, POWER_SIGN.z, POWER_SIGN.hx + 0.7, POWER_SIGN.hz + 0.7);
  const open = openSlots(p, belts), room = beltRoom(p);
  const gp = groundOf(p, variant, k.far, (): GroundSpec => ({
    // No craters under a solar field: its panels stand on level ground.
    seed: hashString(`ground ${p.kind} ${variant}`), craters: power ? 0 : 4, slots: open,
    // No crater where the path of a belt under the ground may be drawn.
    keep: (x, z, r) => outside(wide, x, z) > r * 1.75 + 5 && clear.free(x, z, r * 1.75 + 1.5) && room(x, z) > r * 1.3 + 4.6,
    shade: (x, z) => -0.1 * smoothstep(9, 1, outside(wide, x, z)),
    bare: (x, z) => outside(wide, x, z) < -3,
  }), open.map(q => q.pos).join());
  // (And no stones among the panels.)
  if (!power) stones(k, p, variant, gp, 3, (x, z, r) => outside(wide, x, z) > 5 + r && clear.free(x, z, r + 2.5));

  // On the inverter of a Power Plant, whose way in comes straight to the middle of one wall: no windows in that wall.
  const free = power ? (x: number): boolean => x > INVERTER.x - INVERTER.hx + 1 : (x: number, z: number): boolean => lanes.every(w => pathDistance(w, x, z, 1) > 7.4);
  const c: Ctx = { k, on, variant, free, owner, band: owner ?? C.dark, finish: owner ? FINISH.player : FINISH.paint };
  let spin: THREE.Object3D | null = null;
  if (p.kind === 'plateFact') plateHull(c, plan);
  else if (dome) sphereHull(c, plan);
  else if (p.kind === 'tesseractFact') spin = tesseractHull(c, plan, detail);
  else powerField(c, p, plan, belts);

  // Inputs and the output: a hooded door for each. The conveyor through it is a thing of its own (`way`).
  const cover = { ...DOORWAY, ...roofOf(p), shell: dome ? C.shell : C.grey }, mass = massOf(p);
  for (const d of doorways(p)) hood(k, d.run, d.at, d.input, C.light, mass, cover);
  for (const q of p.ports) if (q.role === 'belt') { if (open.includes(q)) slot(k, q); else socket(k, q.x, q.z, q.nx, q.nz); }

  // The Control Module bays.
  (BAYS[p.kind] ?? []).forEach(([x, z, y], i) => { bay(k, x, y - 1.1, z, i < filled); });

  signs(k, p);
  const out = k.build(p.kind, gp.mesh);
  if (spin) out.add(spin);
  return out;
}

// ── Blank ───────────────────────────────────────────────────────────────────────────────────────

/** A small rover, heading along +x. */
function rover(k: Kit, x: number, y: number, z: number, yaw: number): void {
  const at = (g: THREE.BufferGeometry, lx: number, ly: number, lz: number): THREE.BufferGeometry => g.translate(lx, ly, lz).rotateY(yaw).translate(x, y, z);
  if (k.far) {
    // Far: its body down to the ground, the foil box, the panel.
    k.hull.add(at(box(5.6, 2.5, 3.6), 0, 0.05, 0), C.white);
    k.hull.add(at(box(2, 1.1, 2.2), 1.2, 2.55, 0), C.foil, null, FINISH.foil);
    k.hull.add(at(quad(2.6, 2.9), -1.3, 2.6, 0), C.cells, null, SOLAR);
    return;
  }
  k.hull.add(at(box(5.4, 1.3, 3, true), 0, 1.25, 0), C.white);
  k.hull.add(at(box(2, 1.1, 2.2), 1.2, 2.55, 0), C.foil, null, FINISH.foil);
  k.hull.add(at(box(2.6, 0.2, 2.9), -1.3, 2.6, 0), C.cells, null, SOLAR);
  if (k.far) return;
  for (const lx of [-2, 0, 2]) for (const lz of [-1.9, 1.9]) k.hull.add(at(cyl(0.9, 0.8, 8, { caps: 'both' }).translate(0, -0.4, 0).rotateX(Math.PI / 2), lx, 0.9, lz), C.dark);
  k.hull.add(at(rod([0, 0, 0], [0, 2.8, 0], 0.3), 2, 3.6, 0.8), C.grey);
  k.hull.add(at(box(0.9, 0.7, 1.5), 2.1, 6.25, 0.8), C.white);
  k.lamp.add(at(stone(0.34, false), 2.6, 6.6, 0.8), C.cold);
}

/** A rille: the middle line of a winding furrow across the piece, clear of its edges. */
const RILLE: readonly P2[] = new THREE.CatmullRomCurve3([[-21, -9], [-12, -2], [-3, -6], [6, 2], [14, 0], [21, 7]].map(([x, z]) => new THREE.Vector3(x!, 0, z!))).getPoints(26).map(v => ({ x: v.x, z: v.z }));
/** Points beside the rille's middle line at these distances, for every `step`th of its points. */
const beside = (offsets: readonly number[], step: number): P2[] => RILLE.flatMap((q, i) => {
  if (i % step) return [];
  const n = RILLE[Math.min(RILLE.length - 1, i + 1)]!, b = RILLE[Math.max(0, i - 1)]!, l = Math.hypot(n.x - b.x, n.z - b.z) || 1, tx = (n.x - b.x) / l, tz = (n.z - b.z) / l;
  return offsets.map(u => ({ x: q.x - tz * u + (i % 2) * 0.05, z: q.z + tx * u }));
});
/** The rover's way: from one side of the piece to the place it stands, between two belt points, where no belt can run. */
const TRAIL: readonly P2[] = new THREE.CatmullRomCurve3([[-20, 12], [-11, 3], [-1, 6], [9, -1], [18, -1.5], [27.5, 0]].map(([x, z]) => new THREE.Vector3(x!, 0, z!))).getPoints(24).map(v => ({ x: v.x, z: v.z }));

const blanks = new Map<string, readonly THREE.Mesh[]>();
/**
 * Open ground, five kinds: small craters; one great crater; a field of boulders; a rover and its
 * trail; a rille. A blank never looks at its belts (so every blank of a kind is the same thing, made
 * once): craters only go down and a belt bridges them, and what stands up (boulders, the rover)
 * stands between two belt points of one edge, where no belt can ever run.
 */
function blank(p: PieceInfo, variant: number, detail: Detail | undefined): THREE.Object3D {
  const far = detail === 'far', key = `${variant}|${far}`;
  const rille = variant === 4 ? pathBelt(RILLE) : null, trail = variant === 3 ? pathBelt(TRAIL) : null;
  const gp = groundOf(p, variant, far, (): GroundSpec => ({
    seed: hashString(`ground blank ${variant}`), craters: [4, 2, 3, 2, 2][variant] ?? 3,
    ...(variant === 1 ? { big: 14 } : {}),
    keep: (x: number, z: number, r: number): boolean => (!trail || pathDistance(trail, x, z, 2) > r * 1.8 + 3) && (!rille || pathDistance(rille, x, z, 2) > r * 1.8 + 5),
    ...(rille ? {
      dig: (x: number, z: number): number => -0.9 * smoothstep(3.1, 0.9, pathDistance(rille, x, z, 0.7)),
      shade: (x: number, z: number): number => { const d = pathDistance(rille, x, z, 0.7); return -0.13 * smoothstep(2.6, 0.6, d) + 0.08 * smoothstep(1.6, 0, Math.abs(d - 3.6)); },
      points: beside([0, -1.7, 1.7, -3.5, 3.5], 1), farPoints: beside([0, -3.6, 3.6], 5),
    } : {}),
  }));
  let made = blanks.get(key);
  if (!made) {
    const k = new Kit(detail), clear = keepClear(p), own = k;
    stones(k, p, variant, gp, [2, 2, 14, 1, 3][variant] ?? 2, (x, z, r) => clear.free(x, z, r + 1) && (!trail || pathDistance(trail, x, z, 2) > r + 3.4) && (!rille || pathDistance(rille, x, z, 2) > r + 3.6), variant === 2 ? 1.45 : 1);
    if (trail) {
      // Two wheel tracks pressed into the dust, and the rover that made them at their end.
      const marks = far ? 5 : 22;
      for (const side of [-1.9, 1.9]) for (let i = 0; i < marks; i++) {
        const s0 = 1 + ((trail.s1 - 6) * i) / marks, s1 = 1 + ((trail.s1 - 6) * (i + 1)) / marks, f = trail.at(s0), g = trail.at(s1);
        const q = ([e, o]: readonly [typeof f, number]): [number, number, number] => [e.x - e.tz * o, TOP + 0.07, e.z + e.tx * o];
        own.hull.face([q([f, side - 0.5]), q([f, side + 0.5]), q([g, side + 0.5]), q([g, side - 0.5])], '#6f7076', FINISH.rock);
      }
      const end = trail.at(trail.s1 - 2);
      rover(k, end.x, TOP, end.z, yawOf(end.tx, end.tz));
    }
    for (const q of p.ports) if (q.role === 'belt') socket(k, q.x, q.z, q.nx, q.nz);
    blanks.set(key, made = k.build('').children.slice() as THREE.Mesh[]);
  }
  // The same triangles for every blank of this kind: only the objects are new.
  const out = new THREE.Group();
  out.name = 'blank';
  out.add(gp.mesh);
  for (const m of made) { const copy = new THREE.Mesh(m.geometry, m.material); copy.name = m.name; out.add(copy); }
  return out;
}

// ── Mines ───────────────────────────────────────────────────────────────────────────────────────

/** The open pit from the side: [radius, height], from the ground round it over the crest of its rim down to the floor. */
const BENCHES: readonly (readonly [number, number])[] = [[19.7, 3.01], [18.6, 3.04], [16.6, 3.95], [15.2, 4.1], [14.4, 3.0], [11.9, 2.86], [11.3, 2.0], [8.9, 1.86], [8.3, 1.1], [5.9, 0.98], [5.3, 0.32], [0, 0.26]];
const BENCHES_FAR: readonly (readonly [number, number])[] = [[19.7, 3.01], [16.6, 3.95], [15.2, 4.1], [14.4, 3.0], [11.3, 2.0], [8.3, 1.1], [5.3, 0.32], [0, 0.26]];
const DARK = new THREE.Color('#76777c'), LIGHT = new THREE.Color('#b4b3b0');

const pits = new Map<string, THREE.BufferGeometry>();
/** The pit: benches cut down into the rock, veins of ore in their faces. Regolith, with its own colours. */
function pit(n: number, x0: number, far: boolean): THREE.BufferGeometry {
  const key = `${n}|${far}`, known = pits.get(key);
  if (known) return known;
  const profile = far ? BENCHES_FAR : BENCHES;
  const lathe = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), far ? 14 : 28);
  const lp = lathe.getAttribute('position') as THREE.BufferAttribute, luv = lathe.getAttribute('uv') as THREE.BufferAttribute, colors: number[] = [];
  const veins = makeRng(31 + n), spots = Array.from({ length: 9 }, () => ({ a: veins() * TAU, r: 3 + veins() * 9, w: 1.5 + veins() * 2.2 }));
  const c = new THREE.Color(), ore = new THREE.Color(GREEN.ore);
  for (let i = 0; i < lp.count; i++) {
    const x = lp.getX(i), y = lp.getY(i), z = lp.getZ(i), r = Math.hypot(x, z);
    luv.setXY(i, x + x0, z);
    const face = BENCHES.some(([br, by], j) => j > 3 && j % 2 === 0 && Math.abs(br - r) < 0.2 && Math.abs(by - y) < 0.1);
    // Lighter benches, dark faces, darker the deeper it goes; ore shows green in the rock.
    c.copy(DARK).lerp(LIGHT, r > 14.4 ? 0.75 : face ? -0.9 : 0.75 - 0.9 * smoothstep(14, 3, r));
    const vein = spots.reduce((s, q) => Math.max(s, 1 - Math.hypot(x - Math.cos(q.a) * q.r, z - Math.sin(q.a) * q.r) / q.w), 0);
    if (r < 14.3) c.lerp(ore, clamp(vein * 1.6) * (face ? 0.95 : 0.6) * smoothstep(14.4, 10, r));
    colors.push(c.r, c.g, c.b);
  }
  lathe.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  lathe.computeVertexNormals();
  lathe.translate(x0, 0, 0);
  pits.set(key, lathe);
  return lathe;
}

function mine(p: PieceInfo, detail: Detail | undefined): THREE.Object3D {
  const k = new Kit(detail), n = Number(p.kind.slice(-1)), [hole, yard] = p.hexCentres as [P2, P2];
  // The pit's conveyors: one to every exit.
  const tracks = p.tracks.map(t => {
    const first = t.points[0]!, d = Math.hypot(first.x - hole.x, first.z - hole.z);
    return { pos: t.pos, path: pathBelt([{ x: hole.x + ((first.x - hole.x) * 14) / d, z: hole.z + ((first.z - hole.z) * 14) / d }, ...t.points]) };
  });
  // Mine 1: the way to exit 15 is that to 17 as far as the fork.
  const main = tracks.find(t => t.pos === 17), branch = tracks.find(t => t.pos === 15);
  let fork = 0;
  if (main && branch) while (fork < branch.path.length && Math.hypot(branch.path.at(fork).x - main.path.at(fork).x, branch.path.at(fork).z - main.path.at(fork).z) < 0.05) fork += 0.25;
  /** Is the lip of a way on one side within the band of another? */
  const insideOf = (way: PieceBelt, s: number, side: -1 | 1, other: PieceBelt): boolean => { const f = way.at(s), w = side * BELT.width / 2; return pathDistance(other, f.x - f.tz * w, f.z + f.tx * w, 0.5) < BELT.width / 2 - 0.1; };
  const pads = p.mineSlots, base = { x: yard.x + 6, z: yard.z - 21 };
  const clear = keepClear(p, null).disc(hole.x, hole.z, 21).disc(base.x, base.z, 11.5);
  const gp = groundOf(p, 0, k.far, (): GroundSpec => ({
    seed: hashString(`ground ${p.kind}`), craters: 5,
    keep: (x, z, r) => clear.free(x, z, r * 1.75 + 1.5),
    holes: [{ x: hole.x, z: hole.z, r: 19 }],
    shade: (x: number, z: number): number => {
      const d = Math.hypot(x - hole.x, z - hole.z);
      // Spoil thrown out round the pit, darker; a scorched ring round each pad.
      return -0.16 * smoothstep(30, 17, d) + pads.reduce((s, q) => s + 0.1 * smoothstep(15, 10, Math.hypot(x - q.x, z - q.z)), 0);
    },
  }));
  const rock = new THREE.Mesh(pit(n, hole.x, k.far), groundMaterial);
  rock.name = 'pit';
  k.lamp.add(disc(3.4, k.n(14, 8)), '#5fae58', { x: hole.x, y: 0.3, z: hole.z });
  k.lamp.add(disc(2, k.n(14, 8)), GREEN.ore, { x: hole.x, y: 0.33, z: hole.z });
  // Ore in the floor: crystals.
  const cr = makeRng(900 + n);
  for (let i = 0; i < 9; i++) {
    const a = cr() * TAU, d = 1.2 + cr() * 3.6, h = 1 + cr() * 1.6, r = 0.55 + cr() * 0.4, lean = (cr() - 0.5) * 0.7, turn = cr() * 3;
    if (k.far && i % 3) continue;
    k.hull.add(new THREE.ConeGeometry(r * k.n(1, 1.5), h, 4, 1, true).rotateZ(lean).rotateY(turn), i % 3 === 0 ? '#c4f5b4' : GREEN.ore, { x: hole.x + Math.cos(a) * d, y: 0.3 + h / 2, z: hole.z + Math.sin(a) * d }, FINISH.core, true);
  }
  // The rig over it: four legs, a deck, a drill, a lamp.
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    k.hull.add(rod([hole.x + sx * 6.6, 1.9, hole.z + sz * 6.6], [hole.x + sx * 1.9, 13, hole.z + sz * 1.9], 0.6), C.white);
    if (k.far) continue;
    k.hull.add(rod([hole.x + sx * 4.7, 6.3, hole.z + sz * 4.7], [hole.x - sz * 4.7, 6.3, hole.z + sx * 4.7], 0.34), C.grey);
    k.hull.add(rod([hole.x + sx * 3.1, 10, hole.z + sz * 3.1], [hole.x - sz * 3.1, 10, hole.z + sx * 3.1], 0.34), C.grey);
    k.lamp.add(stone(0.42, false), C.warm, { x: hole.x + sx * 2.3, y: 12.7, z: hole.z + sz * 2.3 });
  }
  k.hull.add(box(5, 0.6, 5, true), C.shell, { x: hole.x, y: 13, z: hole.z });
  k.hull.add(box(2.6, 1.8, 2.6), C.foil, { x: hole.x, y: 13.6, z: hole.z }, FINISH.foil);
  k.hull.add(rod([0, 0.3, 0], [0, 13, 0], 0.5), C.steel, { x: hole.x, z: hole.z });
  k.lamp.add(stone(0.65, false), C.cold, { x: hole.x, y: 16, z: hole.z });

  // A ring deck round the pit: the conveyors come out from under it, side by side.
  const sides = k.n(28, 14);
  k.hull.add(ring(13.9, 20.3, sides), C.grey, { x: hole.x, y: TOP + 2.5, z: hole.z });
  k.hull.add(cyl(20.3, 2.5, sides, { caps: 'none' }), C.mid, { x: hole.x, y: TOP, z: hole.z });
  k.hull.add(cyl(13.9, 2.5, sides, { caps: 'none' }).scale(-1, 1, 1), C.steel, { x: hole.x, y: TOP, z: hole.z }, FINISH.paint, true);
  k.hull.add(ring(19.5, 20.3, sides), C.trim, { x: hole.x, y: TOP + 2.53, z: hole.z });
  // Conveyors out of the pit, ore on them.
  const oreRng = makeRng(40 + n);
  for (const t of tracks) {
    const L = t.path.length;
    if (t === branch) {
      // It leaves the other way at the side: from there on, a hair lower, so that the other's band lies over it; its lip begins where it is clear of that.
      trough(k.belt, t.path, C.conveyor, k.far, { s0: fork, start: -L, drop: 0.05, open: (s, side) => side < 0 && insideOf(t.path, s, side, main!.path) });
      if (!k.far) ties(k.belt, t.path, L - 10, L, -L);
      continue;
    }
    // Beside the way that leaves it, no lip.
    trough(k.belt, t.path, C.conveyor, k.far, { start: -L, ...(t === main ? { open: (s: number, side: -1 | 1): boolean => side > 0 && s > fork && insideOf(t.path, s, side, branch!.path) } : {}) });
    // A dark joint where the other way begins: its arrow heads come out from under that, not out of nothing.
    if (t === main && branch) {
      const joint = (s: number, u: number): [number, number, number] => { const f = t.path.at(s); return [f.x - f.tz * u, TOP + SURFACE + 0.04, f.z + f.tx * u]; }, w = BELT.width / 2;
      for (let s = fork; s < L; s += 1) if (insideOf(t.path, s + 0.5, 1, branch.path)) k.hull.face([joint(s, w - 0.9), joint(s, w + 0.1), joint(s + 1, w + 0.1), joint(s + 1, w - 0.9)], C.dark, FINISH.rock);
    }
    // From under the deck to the exit.
    if (!k.far) ties(k.belt, t.path, 7.5, L, -L);
    for (let s = 7 + oreRng() * 4; s < t.path.length - 6; s += 14 + oreRng() * 6) {
      const f = t.path.at(s), dx = (oreRng() - 0.5) * 2, dz = (oreRng() - 0.5) * 2, yaw = oreRng() * 6, pitch = oreRng() * 6;
      if (!k.far) k.hull.add(new THREE.TetrahedronGeometry(1.25, 0), GREEN.ore, { x: f.x + dx, y: TOP + SURFACE + 0.5, z: f.z + dz, yaw, pitch }, FINISH.core, true);
    }
  }

  // The two landing pads: where a worker is set down for material, or for an upgrade.
  for (const s of pads) {
    const round = k.n(24, 12), y = TOP + 0.6;
    k.hull.add(cyl(10.1, 0.7, round, { top: 9.9 }), C.steel, { x: s.x, y: TOP - 0.1, z: s.z });
    k.hull.add(disc(9.25, round), C.shell, { x: s.x, y: y + 0.02, z: s.z });
    k.lamp.add(ring(9.25, 9.8, round), s.what === 'resource' ? '#b9f7a8' : '#9fd4ff', { x: s.x, y: y + 0.03, z: s.z });
    if (s.what === 'resource') k.lamp.add(flat(symbolShape(s.material!, 12.6), s.material === 'sphere' ? k.n(10, 6) : 2), GREEN[s.material!], { x: s.x, y: y + 0.06, z: s.z + (s.material === 'ore' ? 0.8 : 0) });
    else stackedSquares(s.squares!, 11.6).forEach((q, i) => {
      // Each square with a dark edge, so the stack reads as squares and not as one patch.
      k.lamp.add(flat(q.shape, 2).scale(1.09, 1, 1.09), '#1b5f96', { x: s.x + q.x, y: y + 0.05 + i * 0.04, z: s.z + q.z });
      k.lamp.add(flat(q.shape, 2), new THREE.Color(C.upgrade).multiplyScalar(0.8 + 0.2 * ((q.x + 5.8) / 11.6)), { x: s.x + q.x, y: y + 0.07 + i * 0.04, z: s.z + q.z });
    });
    k.lamp.add(flat(plusShape(5.2, 1.25)), C.black, { x: s.x + (s.what === 'upgrade' ? 1 : 0), y: y + 0.2, z: s.z + (s.what === 'upgrade' ? 1 : s.material === 'ore' ? 1.6 : 0) });
  }

  // What tells the three mines apart at a glance: one, two or three silos at the yard's far end.
  for (let i = 0; i < n; i++) {
    const x = base.x + (i - (n - 1) / 2) * 6.4, z = base.z + Math.abs(i - (n - 1) / 2) * 1.2, round = k.n(10, 6);
    k.hull.add(cyl(2.6, 6.4, round, { caps: 'none' }), C.white, { x, y: TOP, z });
    k.hull.add(cap(2.6, round, k.n(3, 2)), C.shell, { x, y: TOP + 6.4, z });
    k.hull.add(cyl(2.68, 1.6, round, { caps: 'none' }), C.foil, { x, y: TOP + 0.4, z }, FINISH.foil);
    k.lamp.add(stone(0.5, false), C.cold, { x, y: TOP + 9.2, z });
  }
  stones(k, p, 0, gp, 4, (x, z, r) => clear.free(x, z, r + 2.5));
  const out = k.build(p.kind, gp.mesh);
  out.add(rock);
  return out;
}

export function buildPiece(p: PieceInfo, variant: number, _rng: () => number, belts: readonly PieceBelt[], filled: number, detail?: Detail, owner: string | null = null): THREE.Object3D {
  // A blank must not look at its belts: the table then shares one blank among all of its kind.
  if (p.kind === 'blank') return blank(p, variant, detail);
  if (p.mineSlots.length > 0) return mine(p, detail);
  return building(p, variant, belts, filled, detail, owner);
}
