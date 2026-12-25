// Rust Frontier: the board pieces. A low-poly canyon world: dusty ground, terraced red mesas,
// timber and riveted iron. Every building is a narrow works on stilts, its floor 9 mm above the
// ground, so belts run openly underneath; where a mesa is in a belt's way the belt cuts a canyon
// through it. A lantern in the belt's colour hangs where each belt goes under the floor and where it
// comes out, and a painted stripe on the floor joins the two.

import * as THREE from 'three';
import { Builder, beltCrossings, beltDistance, hexGround, sweepBelt, tunnelMaterial } from '../../lib/solid';
import { clamp, edgeSymmetricNoise, fbm, makeRng, poissonPoints, portDistance, smoothstep } from '../../lib/noise';
import type { Material, P2, PieceBelt, PieceInfo, Seat } from '../../lib/types';
import { GREEN, Roofs, TAU, TOP, bar, boltShape, keepClear, lay, ngon, outside, pathBelt, pathDistance, plusShape, recipeSymbols, rectShape, stackedSquares, stubPath, symbolShape, walls, lid } from '../_shared-C/kit';
import { C, SURFACE, TRAY, brass, flat, glow, stubMaterial } from './materials';

/** The floor of every works: its underside and its top. Belts pass below. */
const UNDER = 12, FLOOR = 13;
/** How wide a belt cuts through a mesa. */
const CUT = 11;

const col = (hex: string, t = 0): THREE.Color => { const c = new THREE.Color(hex); return t >= 0 ? c.lerp(new THREE.Color('#ffffff'), t) : c.lerp(new THREE.Color('#000000'), -t); };

// ── Ground, mesas, stones ───────────────────────────────────────────────────────────────────────

function ground(p: PieceInfo, rng: () => number, o: { step?: number; hole?: (x: number, z: number) => number | null; shade?: (x: number, z: number) => number; dig?: (x: number, z: number) => number } = {}): { geometry: THREE.BufferGeometry; height: (x: number, z: number) => number } {
  const tone = edgeSymmetricNoise(p, { size: 24, seed: Math.floor(rng() * 1e6), octaves: 3 });
  const patch = edgeSymmetricNoise(p, { size: 9, seed: Math.floor(rng() * 1e6), octaves: 2, edgeSeed: 311 });
  const roll = fbm(17, Math.floor(rng() * 1e6), 2);
  const height = (x: number, z: number): number => o.hole?.(x, z) ?? TOP + (roll(x, z) - 0.5) * 1 - (o.dig?.(x, z) ?? 0);
  const a = new THREE.Color(C.dustDark), m = new THREE.Color(C.dust), l = new THREE.Color(C.dustLight), s = new THREE.Color(C.sand), c = new THREE.Color();
  const geometry = hexGround(p, {
    height, step: o.step ?? 3.5, band: 7,
    color: (x, z) => {
      const v = clamp(0.5 + (tone(x, z) - 0.5) * 1.5 + (o.shade?.(x, z) ?? 0));
      if (v < 0.5) c.copy(a).lerp(m, v * 2); else c.copy(m).lerp(l, (v - 0.5) * 2);
      return c.lerp(s, clamp((patch(x, z) - 0.56) * 3.5));
    },
  });
  return { geometry, height };
}

/**
 * A terraced mesa: stacked plates of rock, each smaller, their walls banded. Its material lets
 * belts cut a canyon through it.
 */
function mesa(b: Builder, rock: THREE.Material, x: number, z: number, r0: number, tiers: number, seed: number, o: { squash?: number; turn?: number; rise?: number; belts?: readonly PieceBelt[] } = {}): void {
  const rng = makeRng(seed), n = 7 + Math.floor(rng() * 3), turn = o.turn ?? rng() * TAU, squash = o.squash ?? 0.7 + rng() * 0.3;
  // A belt that would leave only a sliver of the mesa on its near side: the mesa stops short of it instead.
  let r = r0;
  const d = o.belts?.length ? beltDistance(o.belts, x, z) : Infinity;
  if (r * squash * 0.85 - d - 6.2 < 3.2 && d < r * 1.25 + 6.2) r = (d - 6.6) / 1.2;
  if (r < 3) return;
  tiers = Math.max(1, Math.min(tiers, Math.round(r / 2.6)));
  const spoke = Array.from({ length: n }, (_, i) => ({ a: ((i + (rng() - 0.5) * 0.55) / n) * TAU, r: 0.8 + rng() * 0.4 }));
  const cs = Math.cos(turn), sn = Math.sin(turn);
  let y = TOP - 0.5, ox = 0, oz = 0;
  const wallTint = [C.rockDark, C.rock, C.rockMid, C.rock], lidTint = [C.rockLight, C.rockCap, C.rockLight, C.rockCap];
  for (let t = 0; t < tiers; t++) {
    const k = r * (1 - t * 0.27 - (t ? 0.04 : 0)), h = (o.rise ?? 2.2) * (t === 0 ? 1.15 : 0.85 + rng() * 0.3) + (t === 0 ? 0.5 : 0);
    const plan = spoke.map((q) => { const u = Math.cos(q.a) * q.r * k, v = Math.sin(q.a) * q.r * k * squash; return { x: x + ox + u * cs - v * sn, z: z + oz + u * sn + v * cs }; });
    b.add(rock, walls(plan, y, y + h, 1, 0.07), undefined, col(wallTint[t % 4]!, (rng() - 0.5) * 0.08));
    b.add(rock, lid(plan, y + h, 1, 0.93), undefined, col(lidTint[t % 4]!, (rng() - 0.5) * 0.06));
    y += h; ox += (rng() - 0.5) * k * 0.3; oz += (rng() - 0.5) * k * 0.3;
  }
}

function stones(b: Builder, p: PieceInfo, rng: () => number, n: number, ok: (x: number, z: number, r: number) => boolean, belts: readonly PieceBelt[]): void {
  let put = 0;
  for (const q of poissonPoints(p, rng, 7, { margin: 5, max: n * 5, ok: (x, z) => portDistance(p, x, z) > 8 })) {
    const r = 1.1 + rng() * rng() * 1.8, turn = rng() * TAU, tint = rng();
    if (put >= n || beltDistance(belts, q.x, q.z) < 6.6 + r || !ok(q.x, q.z, r)) continue;
    put++;
    b.add(flat, new THREE.DodecahedronGeometry(r, 0).scale(1, 0.6, 0.8), { x: q.x, y: TOP + r * 0.2, z: q.z, yaw: turn, roll: tint - 0.5 }, col(tint < 0.5 ? C.rock : C.rockMid, (tint - 0.5) * 0.2));
  }
}

// ── Trestles, conveyors, sockets ────────────────────────────────────────────────────────────────

/** One trestle bent under a conveyor at distance s: two posts and a sill. */
export function bent(b: Builder, path: PieceBelt, s: number, tint: string = C.timber): void {
  const f = path.at(s), yaw = Math.atan2(f.tx, f.tz), h = f.y - TOP + 1.55;
  for (const side of [-1, 1]) b.box(flat, 1, h, 1, { x: f.x - f.tz * side * 3.3, y: TOP - 0.05, z: f.z + f.tx * side * 3.3, yaw }, tint);
  if (h > 3) b.box(flat, 7.8, 0.5, 0.6, { x: f.x, y: TOP + h * 0.55, z: f.z, yaw }, C.timberDark);
}

/** The works' own conveyor along a path, on trestles; its arrow heads point along it. */
function conveyor(b: Builder, path: PieceBelt, phase: number, bents = true): void {
  b.add(stubMaterial, sweepBelt({ ...path, chainStart: 6 - phase } as PieceBelt, TRAY, { closed: false }));
  if (bents) for (let s = 1.6; s < path.s1 - 0.6; s += 7.2) bent(b, path, s);
}

/** Where a belt may be joined: a trestle bent standing ready, its posts capped with brass. */
function socket(b: Builder, x: number, z: number, nx: number, nz: number, cap = true): void {
  const yaw = Math.atan2(nx, nz);
  for (const side of [-1, 1]) {
    const px = x - nx * 1.15 + nz * 3.3 * side, pz = z - nz * 1.15 - nx * 3.3 * side;
    b.box(flat, 1, 1.5, 1, { x: px, y: TOP - 0.05, z: pz, yaw }, C.timber);
    if (cap) b.box(brass, 1.16, 0.3, 1.16, { x: px, y: TOP + 1.45, z: pz, yaw });
  }
}

// ── Signs ───────────────────────────────────────────────────────────────────────────────────────

/** Where a meeple stands by a works, and where the signs lie. */
export const MEEPLE: P2 = { x: 0, z: 20.4 };
const SIGN = { inX: -27, inZ: -3.4, outX: 27.2, outZ: -1.8, boltZ: -11.9, plusX: 27, plusZ: -10.6 };
/** The plate of power bolts: its middle and width. */
const boltPlate = (n: number): { x: number; w: number } => { const w = n * 3.7 + 1.2; return { x: 32.6 - w / 2, w }; };

/** An enamel sign lying on the ground in an iron frame. Returns the height of its face. */
function plate(b: Builder, x: number, z: number, w: number, d: number, face: string = C.enamel): number {
  b.add(flat, lay(rectShape(w + 1.5, d + 1.5, 0.5), 0.6, 2), { x, y: TOP - 0.1, z }, C.iron);
  b.add(flat, lay(rectShape(w, d, 0.4), 0.2, 2), { x, y: TOP + 0.5, z }, face);
  return TOP + 0.72;
}
const symbol = (b: Builder, m: Material, x: number, y: number, z: number, size: number): Builder => b.add(glow, lay(symbolShape(m, size), 0.12), { x, y, z }, GREEN[m]);

/** The symbols of a works: what goes in (west), what comes out and the power it takes (east); a Power Plant's bolt and plus. */
function signs(b: Builder, p: PieceInfo): void {
  const ins = recipeSymbols(p), { inX: x, inZ: z } = SIGN;
  if (ins.length) {
    const y = plate(b, x, z, 10.8, ins.length === 3 ? 11.4 : 7.4);
    if (ins.length === 1) symbol(b, ins[0]!, x, y, z, 6.4);
    else if (ins.length === 2) { symbol(b, ins[0]!, x - 2.6, y, z, 4.9); symbol(b, ins[1]!, x + 2.7, y, z, 4.9); }
    else { symbol(b, ins[0]!, x, y, z - 2.8, 5.1); symbol(b, ins[1]!, x - 2.7, y, z + 2.7, 4.8); symbol(b, ins[2]!, x + 2.7, y, z + 2.7, 4.8); }
  }
  if (p.recipe) {
    const y = plate(b, SIGN.outX, SIGN.outZ, 8.4, 8.4);
    symbol(b, p.recipe.product, SIGN.outX, y, SIGN.outZ, p.recipe.product === 'tesseract' ? 7.4 : 6.4);
    // The power it takes: bolts on black iron.
    const bolts = boltPlate(p.power), yb = plate(b, bolts.x, SIGN.boltZ, bolts.w, 7.2, C.soot);
    for (let i = 0; i < p.power; i++) b.add(glow, lay(boltShape(6.4), 0.12), { x: bolts.x + (i - (p.power - 1) / 2) * 3.7, y: yb, z: SIGN.boltZ }, C.power);
  } else {
    const y = plate(b, SIGN.plusX, SIGN.plusZ, 11.2, 9, C.soot);
    b.add(glow, lay(boltShape(7.6), 0.12), { x: SIGN.plusX - 1.8, y, z: SIGN.plusZ }, C.power);
    b.add(glow, lay(plusShape(3.6, 1), 0.12), { x: SIGN.plusX + 2.9, y, z: SIGN.plusZ - 1.5 }, C.enamel);
  }
}

// ── Building blocks ─────────────────────────────────────────────────────────────────────────────

/** A ridged roof: w along x, d across, rising h to the ridge; it overhangs by `over`. */
function gable(w: number, d: number, h: number, over = 0.6): THREE.BufferGeometry {
  const x = w / 2 + over, z = d / 2 + over, y0 = -(h * over) / (d / 2), g = new THREE.BufferGeometry();
  const P = [[-x, y0, z], [x, y0, z], [x, h, 0], [-x, h, 0], [-x, y0, -z], [x, y0, -z]] as const;
  const tri = [[0, 1, 2], [0, 2, 3], [5, 4, 3], [5, 3, 2], [4, 0, 3], [1, 5, 2], [0, 4, 5], [0, 5, 1]];
  g.setAttribute('position', new THREE.Float32BufferAttribute(tri.flatMap(t => t.flatMap(i => [...P[i]!])), 3));
  g.computeVertexNormals();
  return g;
}

class Works {
  /** Where smoke rises once the works run: chimney tops. */
  readonly smoke: { x: number; y: number; z: number; r: number }[] = [];
  constructor(readonly b: Builder, readonly roofs: Roofs, readonly on: boolean, readonly variant = 0) {}
  box(w: number, h: number, d: number, x: number, z: number, y: number, tint: string | THREE.Color, yaw = 0): this {
    this.b.box(flat, w, h, d, { x, y, z, yaw }, tint);
    this.roofs.box(x, z, w / 2, d / 2, y + h, yaw);
    return this;
  }
  /** A shed: walls, a ridged roof along x, lit windows on both long sides. */
  shed(x: number, z: number, w: number, d: number, wall: number, rise: number, o: { y?: number; walls?: string; roof?: string; windows?: number; door?: boolean } = {}): this {
    const y = o.y ?? FLOOR;
    this.b.box(flat, w, wall, d, { x, y, z }, o.walls ?? C.cream);
    this.b.add(flat, gable(w, d, rise), { x, y: y + wall, z }, o.roof ?? C.roof);
    this.b.box(flat, w + 1.4, 0.5, 0.8, { x, y: y + wall + rise - 0.2, z }, C.iron);
    this.roofs.box(x, z, w / 2, d / 2, y + wall).gable(x, z, w / 2 + 0.6, d / 2 + 0.6, y + wall, y + wall + rise);
    const n = o.windows ?? Math.max(1, Math.floor(w / 4.6));
    for (const side of [-1, 1]) for (let i = 0; i < n; i++) {
      const wx = x + (i - (n - 1) / 2) * (w / n);
      this.b.box(this.on ? glow : flat, 1.9, Math.min(2.6, wall - 1.6), 0.3, { x: wx, y: y + 0.9, z: z + side * (d / 2 + 0.02) }, this.on ? ((i + (side > 0 ? 1 : 0)) % 3 === 0 ? C.fire : C.lit) : C.unlit);
      this.b.box(flat, 2.5, 0.35, 0.5, { x: wx, y: y + 0.6, z: z + side * (d / 2 + 0.05) }, C.timberDark);
    }
    return this;
  }
  /** A chimney: brick, a cream band, a sooty rim. */
  stack(x: number, z: number, y: number, h: number, r = 1.5, tint: string = C.brick): this {
    this.b.cylinder(flat, r, h, { x, y, z }, { top: r * 0.72, sides: 7, color: tint });
    this.b.cylinder(flat, r * 0.86, 0.9, { x, y: y + h * 0.62, z }, { top: r * 0.82, sides: 7, color: C.cream });
    this.b.cylinder(flat, r * 0.9, 0.7, { x, y: y + h - 0.2, z }, { top: r * 0.95, sides: 7, color: C.soot });
    this.roofs.cyl(x, z, r, y + h);
    this.smoke.push({ x, y: y + h + 0.6, z, r: r * 0.85 });
    return this;
  }
  /** A riveted tank: a drum lying along x or standing. */
  tank(x: number, z: number, y: number, r: number, l: number, standing = false, tint: string = C.rust): this {
    if (standing) {
      this.b.cylinder(flat, r, l, { x, y, z }, { sides: 9, color: tint });
      this.b.cylinder(flat, r * 1.04, 0.5, { x, y: y + l * 0.3, z }, { sides: 9, color: C.iron });
      this.b.cylinder(flat, r, 1, { x, y: y + l, z }, { top: r * 0.35, sides: 9, color: col(tint, -0.2).getStyle() });
      this.roofs.cyl(x, z, r, y + l + 1, r * 0.35, y + l);
    } else {
      this.b.add(flat, new THREE.CylinderGeometry(r, r, l, 9).rotateZ(Math.PI / 2), { x, y: y + r, z }, tint);
      for (const s of [-0.3, 0.3]) this.b.add(flat, new THREE.CylinderGeometry(r * 1.05, r * 1.05, 0.5, 9).rotateZ(Math.PI / 2), { x: x + s * l, y: y + r, z }, C.iron);
      this.roofs.barrel({ x: x - l / 2, z }, { x: x + l / 2, z }, r, y + r);
    }
    return this;
  }
}

/** A ring with teeth, lying flat: the drive a Control Module sits on. */
function cog(r: number, teeth: number, hole: number): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < teeth * 4; i++) {
    const a = (i / (teeth * 4)) * TAU, k = i % 4 < 2 ? r : r * 0.8;
    if (i) s.lineTo(Math.cos(a) * k, Math.sin(a) * k); else s.moveTo(k, 0);
  }
  s.closePath();
  const h = new THREE.Path();
  h.absarc(0, 0, hole, 0, TAU, true);
  s.holes.push(h);
  return s;
}

/** A Control Module socket: a six-sided iron collar; empty, the brass drive shows in it. */
export function socketHex(b: Builder, x: number, y: number, z: number, taken: boolean): void {
  b.cylinder(flat, 4.5, 0.9, { x, y, z, yaw: Math.PI / 6 }, { sides: 6, top: 4.2, color: C.iron });
  b.cylinder(flat, 3.5, 0.1, { x, y: y + 0.86, z, yaw: Math.PI / 6 }, { sides: 6, color: C.soot });
  if (taken) return;
  b.add(brass, lay(cog(2.9, 8, 1.1), 0.3, 6), { x, y: y + 0.96, z });
  b.cylinder(flat, 0.8, 0.5, { x, y: y + 0.96, z }, { sides: 6, color: C.ironMid });
}

const smokeMaterial = new THREE.MeshStandardMaterial({ name: 'smoke', color: C.smoke, flatShading: true, roughness: 1 });
const puff = new THREE.IcosahedronGeometry(1, 0);
function addExtras(root: THREE.Object3D, x: Extras): void {
  x.smoke.forEach((s, k) => {
    const g = new THREE.Group();
    g.name = 'smoke';
    g.position.set(s.x, s.y, s.z);
    g.scale.setScalar(s.r);
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(puff, smokeMaterial);
      m.name = `puff${i}${k}`;
      m.userData['shadow'] = false;
      const t = i / 3;
      m.position.set(t * 1.1, t * 3.7, t * 0.4);
      m.scale.setScalar(0.4 + t * 0.6);
      g.add(m);
    }
    root.add(g);
  });
  if (x.spin) root.add(x.spin);
  if (x.mill) root.add(x.mill);
}

/** The cage a Tesseract hangs in: brass bars round a dark green stone that turns. */
export const gem = new THREE.MeshStandardMaterial({ name: 'gem', color: GREEN.tesseract, emissive: '#1f9a48', emissiveIntensity: 0.45, flatShading: true, roughness: 0.25, metalness: 0.3 });
export function cage(size: number): THREE.Group {
  const g = new THREE.Group(), frame = new Builder(), h = size / 2, t = size * 0.085;
  const corners = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => [x, y, z] as const)));
  for (const a of corners) for (const c of corners) {
    const diff = (a[0] !== c[0] ? 1 : 0) + (a[1] !== c[1] ? 1 : 0) + (a[2] !== c[2] ? 1 : 0);
    if (diff === 1 && a < c) frame.add(brass, bar([a[0] * h, a[1] * h, a[2] * h], [c[0] * h, c[1] * h, c[2] * h], t));
  }
  for (const a of corners) {
    frame.add(brass, new THREE.BoxGeometry(t * 1.9, t * 1.9, t * 1.9), { x: a[0] * h, y: a[1] * h, z: a[2] * h });
    frame.add(brass, bar([a[0] * h, a[1] * h, a[2] * h], [a[0] * h * 0.52, a[1] * h * 0.52, a[2] * h * 0.52], t * 0.5));
  }
  const made = frame.build('cage');
  const stone = new THREE.Mesh(new THREE.BoxGeometry(size * 0.56, size * 0.56, size * 0.56), gem);
  stone.name = 'spinIn';
  made.add(stone);
  g.add(made);
  g.name = 'spin';
  return g;
}

// ── The four works ──────────────────────────────────────────────────────────────────────────────
// Each kind has its own floor, height and places for its three Control Modules:
//   Plate Factory      a small floor with one great iron press and its flywheel, the sockets in an L;
//   Sphere Factory     a huge riveted ball of a boiler that the floor wraps round, the sockets round it;
//                      (no chimney: it shows that it runs by the fire in its door)
//   Tesseract Factory  the largest floor: a hall, a tower on it, a head frame with the caged stone on top,
//                      two chimneys, a water tank and its bridge; the sockets at three heights;
//   Power Plant        a long narrow floor with its sockets in a row, and at its end a mast with a very large wind wheel.

const rect = (x0: number, x1: number, z0: number, z1: number): P2[] => [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }];
const ringOf = (r: number, degrees: readonly number[]): P2[] => degrees.map(d => ({ x: r * Math.cos((d * Math.PI) / 180), z: r * Math.sin((d * Math.PI) / 180) }));
const BALL = { r: 8.6, y: FLOOR + 5.2 }, HALL = FLOOR + 6.5;

/** The floor of each kind, seen from above. */
const DECKS: Readonly<Record<string, P2[]>> = {
  plateFact: rect(-11.5, 11.5, -10, 8),
  sphereFact: ngon(8, 17, { turn: Math.PI / 8 }),
  tesseractFact: rect(-18.5, 18.5, -14, 9.5),
  powerPlant: rect(-15.5, 19.8, -6, 7),
};
/** Where the three Control Modules go, the first to be filled first: [x, z, height of the socket's rim]. */
const BAYS: Readonly<Record<string, readonly (readonly [number, number, number])[]>> = {
  plateFact: [[-5.2, 3.6, FLOOR + 0.9], [5.6, 3.6, FLOOR + 0.9], [-5.6, -5.4, FLOOR + 3.5]],
  sphereFact: ringOf(11.4, [90, 190, 320]).map(q => [q.x, q.z, FLOOR + 0.9] as const),
  tesseractFact: [[-11.5, 4, FLOOR + 0.9], [11.5, 4.2, FLOOR + 4.1], [-11.5, -8.2, HALL + 0.9]],
  powerPlant: [[-10.4, 0.5, FLOOR + 0.9], [0, 0.5, FLOOR + 0.9], [10.4, 0.5, FLOOR + 0.9]],
};
export const seats = (p: PieceInfo): Seat[] => (BAYS[p.kind] ?? []).map(([x, z, y]) => ({ x, y, z, faces: 'fixed' as const }));

/** The floor: planks with their seams, a fascia round the edge. `hole`: a round opening of that radius in its middle. */
function floor(b: Builder, deck: readonly P2[], hole = 0): void {
  if (hole > 0) {
    const s = new THREE.Shape(deck.map(q => new THREE.Vector2(q.x, -q.z))), h = new THREE.Path();
    h.absarc(0, 0, hole, 0, TAU, true);
    s.holes.push(h);
    b.add(flat, new THREE.ShapeGeometry(s, 10).rotateX(-Math.PI / 2).translate(0, FLOOR, 0), undefined, C.plank);
    b.add(flat, new THREE.CylinderGeometry(hole, hole, FLOOR - UNDER + 0.4, 20, 1, true).translate(0, (FLOOR + UNDER - 0.4) / 2, 0), undefined, C.iron);
  } else b.add(flat, lid(deck, FLOOR), undefined, C.plank);
  b.add(flat, walls(deck, UNDER, FLOOR), undefined, C.timberDark);
  b.add(flat, walls(deck.map(q => ({ x: q.x * 0.985, z: q.z * 0.985 })), UNDER - 1, UNDER + 0.05), undefined, C.iron);
  // Seams between the planks, every 4 mm.
  const x0 = Math.min(...deck.map(q => q.x)), x1 = Math.max(...deck.map(q => q.x));
  for (let x = x0 + 4.1; x < x1 - 0.5; x += 4.1) {
    let lo = Infinity, hi = -Infinity;
    deck.forEach((a, i) => {
      const c = deck[(i + 1) % deck.length]!;
      if ((a.x - x) * (c.x - x) > 0 || a.x === c.x) return;
      const z = a.z + ((x - a.x) / (c.x - a.x)) * (c.z - a.z);
      lo = Math.min(lo, z); hi = Math.max(hi, z);
    });
    if (hi - lo < 1) continue;
    const cut = Math.abs(x) < hole ? Math.sqrt(hole * hole - x * x) : 0;
    for (const [a, c] of cut ? [[lo, -cut], [cut, hi]] as const : [[lo, hi]] as const) b.box(flat, 0.24, 0.05, c - a - 0.3, { x, y: FLOOR, z: (a + c) / 2 }, C.timber);
  }
}

/** The stilts: stout posts along the edge of the floor where no belt and no conveyor is in the way, braced where nothing passes between two of them. */
function stilts(b: Builder, deck: readonly P2[], belts: readonly PieceBelt[], paths: readonly PieceBelt[], iron: boolean): void {
  const free = (x: number, z: number, by = 5.8): boolean => beltDistance(belts, x, z) > by && paths.every(q => pathDistance(q, x, z, 1.5) > by);
  const post = iron ? C.iron : C.timber, dark = iron ? C.ironMid : C.timberDark, t = iron ? 1.3 : 1.6;
  const mx = deck.reduce((s, q) => s + q.x, 0) / deck.length, mz = deck.reduce((s, q) => s + q.z, 0) / deck.length;
  deck.forEach((a, i) => {
    const c = deck[(i + 1) % deck.length]!, len = Math.hypot(c.x - a.x, c.z - a.z), n = Math.max(1, Math.round(len / 11.5)), yaw = Math.atan2(-(c.z - a.z), c.x - a.x);
    const at = (k: number): P2 => { const x = a.x + (c.x - a.x) * k, z = a.z + (c.z - a.z) * k, d = Math.hypot(mx - x, mz - z); return { x: x + (mx - x) / d, z: z + (mz - z) / d }; };
    const row: number[] = [];
    for (let k = 0; k < n; k++) {
      // Shift a post along the edge until it stands clear.
      const s = [0, 1.6, -1.6, 3.2, -3.2, 4.6, -4.6].map(d => (k + 0.5) / n + d / len).find(q => q > 0.07 && q < 0.93 && free(at(q).x, at(q).z) && row.every(r => Math.abs(r - q) * len > 3));
      if (s === undefined) continue;
      row.push(s);
      const q = at(s);
      b.box(flat, t, UNDER - TOP + 0.5, t, { x: q.x, y: TOP - 0.3, z: q.z, yaw }, post);
      b.box(flat, 3, 0.9, 3, { x: q.x, y: TOP - 0.2, z: q.z, yaw }, iron ? C.ironMid : C.rockDark);
    }
    row.sort((p, q) => p - q);
    for (let k = 1; k < row.length; k++) {
      const p0 = at(row[k - 1]!), p1 = at(row[k]!);
      let clear = Math.hypot(p1.x - p0.x, p1.z - p0.z) < 14;
      for (let u = 0; u <= 1 && clear; u += 0.1) clear = free(p0.x + (p1.x - p0.x) * u, p0.z + (p1.z - p0.z) * u, 5);
      if (!clear) continue;
      b.add(flat, bar([p0.x, TOP + 0.6, p0.z], [p1.x, UNDER - 1, p1.z], 0.7), undefined, dark);
      b.add(flat, bar([p1.x, TOP + 0.6, p1.z], [p0.x, UNDER - 1, p0.z], 0.7), undefined, dark);
    }
  });
}

/** A hopper at the inner end of a conveyor, and the lift that joins it to a bin on the edge of the floor above. `input`: material goes up. */
function feed(b: Builder, low: THREE.Material, deck: readonly P2[], at: P2, input: boolean): void {
  b.add(low, new THREE.CylinderGeometry(3.4, 1.9, 3.4, 4, 1).rotateY(Math.PI / 4), { x: at.x, y: TOP + (input ? 2.1 : 4.6), z: at.z }, input ? C.iron : C.rust);
  b.add(low, new THREE.CylinderGeometry(3.6, 3.6, 0.6, 4, 1).rotateY(Math.PI / 4), { x: at.x, y: TOP + (input ? 4 : 6.5), z: at.z }, C.ironMid);
  if (!input) for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) b.add(low, bar([at.x + sx * 2.3, TOP - 0.2, at.z + sz * 2.3], [at.x + sx * 2.3, TOP + 6.2, at.z + sz * 2.3], 0.6), undefined, C.iron);
  // Towards the middle of the floor, as far as its edge.
  const d = Math.hypot(at.x, at.z + 2), ux = -at.x / d, uz = -(at.z + 2) / d, yaw = Math.atan2(-uz, ux);
  let k = 0;
  while (k < 30 && outside(deck, at.x + ux * k, at.z + uz * k) > 1.2) k += 0.2;
  const to = { x: at.x + ux * k, z: at.z + uz * k };
  const a: [number, number, number] = [at.x, TOP + (input ? 3.4 : 6.6), at.z], c: [number, number, number] = [to.x, FLOOR + 2.8, to.z];
  b.add(flat, bar(a, c, 2.5), undefined, C.rust);
  b.box(flat, 4.6, 3.4, 3.4, { x: to.x + ux * 1.3, y: FLOOR, z: to.z + uz * 1.3, yaw }, input ? C.rust : C.ironMid);
  b.box(flat, 5, 0.5, 3.8, { x: to.x + ux * 1.3, y: FLOOR + 3.4, z: to.z + uz * 1.3, yaw }, C.iron);
}

interface Extras { readonly smoke: Works['smoke']; readonly spin?: THREE.Object3D; readonly mill?: THREE.Object3D }

function works(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  const b = new Builder(), on = filled > 0, deck = DECKS[p.kind]!, bays = BAYS[p.kind]!;
  // Conveyors of the works, and where each ends.
  // (An input's conveyor stops at its hopper; the output's starts under its tipple.)
  const stubs = p.stubs.map((s) => { const cut = s.kind === 'input' ? 6.3 : 3.4; return { stub: s, path: stubPath(s, -cut), hop: { x: s.start.x + s.dir.x * (s.length - 3.9), z: s.start.z + s.dir.z * (s.length - 3.9) } }; });
  const paths = stubs.map(s => s.path);
  // What stones and buttes keep off: signs, conveyors and hoppers, belt points, where things stand, the works itself.
  const clear = keepClear(p, MEEPLE).plan(deck), ins = recipeSymbols(p).length;
  for (const s of stubs) clear.disc(s.hop.x, s.hop.z, 4.6);
  if (ins) clear.rect(SIGN.inX, SIGN.inZ, 6.2, ins === 3 ? 6.5 : 4.5);
  if (p.recipe) clear.rect(SIGN.outX, SIGN.outZ, 5, 5).rect(boltPlate(p.power).x, SIGN.boltZ, boltPlate(p.power).w / 2 + 0.8, 4.5);
  else clear.rect(SIGN.plusX, SIGN.plusZ, 6.4, 5.3);

  b.add(flat, ground(p, rng).geometry);
  const canyon = tunnelMaterial(flat, belts, { openTop: true, width: CUT, inside: C.canyon });
  const low = tunnelMaterial(flat, belts, { width: CUT - 0.8, height: 8.6, inside: C.soot });
  // One butte where the works leave room, a stone or two.
  const spots: (readonly [number, number, number])[] = [[13, -23, 4.4], [-5, -26, 4.4], [13, 23.5, 4.2], [-13, 23.5, 4.2], [24, 14.5, 3.6], [-23, -13.5, 3.6]];
  const order = [0, 1, 2, 3, 4, 5].map(i => (i + Math.floor(rng() * 6)) % 6);
  const spot = order.map(i => spots[i]!).find(([x, z, r]) => clear.free(x, z, r * 1.25 + 1.5));
  if (spot) mesa(b, canyon, spot[0], spot[1], spot[2], 3, 100 + variant * 7 + Math.round(spot[0]), { rise: 1.9, belts });
  stones(b, p, rng, 2, (x, z, r) => clear.free(x, z, r + 2), belts);

  // The floor on its stilts.
  floor(b, deck, p.kind === 'sphereFact' ? 7.5 : 0);
  stilts(b, deck, belts, paths, p.kind === 'tesseractFact' || p.kind === 'powerPlant');
  const roofs = new Roofs(TOP).plan(deck, FLOOR), w = new Works(b, roofs, on, variant);
  bays.forEach(([x, z, y], i) => {
    // A socket above the floor stands on an iron drum of its own.
    if (y > FLOOR + 1 && y < HALL) {
      b.cylinder(flat, 4.9, y - 0.9 - FLOOR, { x, y: FLOOR, z, yaw: Math.PI / 6 }, { sides: 6, top: 4.7, color: C.ironMid });
      b.cylinder(flat, 5.05, 0.5, { x, y: FLOOR, z, yaw: Math.PI / 6 }, { sides: 6, color: C.iron });
    }
    socketHex(b, x, y - 0.9, z, i < filled);
    roofs.cyl(x, z, 4.9, y);
  });

  const extras: { spin?: THREE.Object3D; mill?: THREE.Object3D } = {};
  if (p.kind === 'plateFact') extras.mill = plateWorks(w);
  else if (p.kind === 'sphereFact') sphereWorks(w);
  else if (p.kind === 'tesseractFact') extras.spin = tesseractWorks(w);
  else extras.mill = powerWorks(w);

  // Conveyors in and out, each with a hopper and a lift up to a bin on the floor.
  stubs.forEach(({ stub, path, hop }) => {
    const input = stub.kind === 'input', len = path.s1;
    const run = pathBelt(input ? [path.at(0), path.at(len)] : [path.at(len), path.at(0)]);
    conveyor(b, run, input ? 1.4 : len - 1.4);
    const port = p.ports.find(q => q.pos === stub.pos)!;
    socket(b, port.x, port.z, port.nx, port.nz, false);
    feed(b, low, deck, hop, input);
  });
  for (const q of p.ports) if (q.role === 'belt') socket(b, q.x, q.z, q.nx, q.nz);

  // Belts under the floor: a lantern where each goes in and comes out, a painted stripe between on the open floor.
  for (const belt of belts) {
    const x = beltCrossings(deck, belt).sort((a, c) => a.s - c.s);
    for (const c of x) {
      const out = c.entering ? -1 : 1, lx = c.x + c.tx * out * 1.9, lz = c.z + c.tz * out * 1.9;
      b.add(flat, bar([c.x - c.tx * out * 0.6, FLOOR + 0.2, c.z - c.tz * out * 0.6], [lx, FLOOR + 0.2, lz], 0.45), undefined, C.iron);
      b.add(flat, bar([lx, FLOOR + 0.2, lz], [lx, FLOOR - 1, lz], 0.3), undefined, C.iron);
      b.add(glow, new THREE.CylinderGeometry(1.4, 1, 2.4, 6).translate(0, -1.2, 0), { x: lx, y: FLOOR - 1.2, z: lz }, belt.color);
      b.add(flat, new THREE.ConeGeometry(1.7, 0.8, 6), { x: lx, y: FLOOR - 0.85, z: lz }, C.iron);
    }
    for (let i = 0; i + 1 < x.length; i++) {
      if (!x[i]!.entering || x[i + 1]!.entering) continue;
      const pos: number[] = [];
      for (let s = x[i]!.s + 0.2; s < x[i + 1]!.s - 0.2; s += 0.8) {
        const f = belt.at(s), g2 = belt.at(Math.min(x[i + 1]!.s - 0.2, s + 0.8));
        if (roofs.y(f.x, f.z) > FLOOR + 0.01 || roofs.y(g2.x, g2.z) > FLOOR + 0.01) continue;
        const y = FLOOR + 0.08, h = 1.2;
        const q = [[f.x + f.tz * h, f.z - f.tx * h], [f.x - f.tz * h, f.z + f.tx * h], [g2.x - g2.tz * h, g2.z + g2.tx * h], [g2.x + g2.tz * h, g2.z - g2.tx * h]] as const;
        for (const k of [0, 1, 2, 0, 2, 3]) pos.push(q[k]![0], y, q[k]![1]);
      }
      if (pos.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); b.add(glow, g, undefined, belt.color); }
    }
  }

  signs(b, p);
  const out = b.build(p.kind);
  addExtras(out, { smoke: on ? w.smoke : [], ...extras });
  return out;
}

/** A wheel that turns (named 'mill'), set upright at a place and turned by `yaw` about the upright axis; `still`: what stands with it and does not turn. */
function turning(build: (m: Builder) => void, x: number, y: number, z: number, yaw: number, still?: (m: Builder) => void): THREE.Object3D {
  const outer = new THREE.Group(), m = new Builder();
  build(m);
  const wheel = new THREE.Group();
  wheel.name = 'mill';
  wheel.add(m.build('wheel'));
  outer.add(wheel);
  if (still) { const s = new Builder(); still(s); outer.add(s.build('frame')); }
  outer.position.set(x, y, z);
  outer.rotation.y = yaw;
  return outer;
}

/** Plate Factory: one great iron press, and the flywheel that drives it. */
function plateWorks(w: Works): THREE.Object3D {
  const F = FLOOR, px = 5.2, pz = -5.2, alt = w.variant === 1;
  // The press: two uprights, a crosshead, a brass ram over the bed, a plate under it.
  for (const x of [px - 4.6, px + 4.6]) w.box(2.8, 8, 4.4, x, pz, F, C.iron);
  w.box(13.2, 3.2, 5.2, px, pz, F + 8, alt ? C.cream : C.roof);
  w.b.box(flat, 13.4, 0.6, 5.4, { x: px, y: F + 8, z: pz }, C.iron);
  if (alt) w.box(8, 1.4, 5.2, px, pz, F + 11.2, C.creamDark);
  w.b.cylinder(brass, 1.7, 3.8, { x: px, y: F + 4.3, z: pz }, { sides: 8 });
  w.box(6.2, 1.2, 4, px, pz, F + 3.1, C.iron);
  w.box(7.2, 1.7, 4.8, px, pz, F, C.rust);
  w.b.box(flat, 5.6, 0.5, 3.4, { x: px, y: F + 1.7, z: pz }, GREEN.plate);
  // A boiler stack in the back corner: it smokes when the press runs.
  w.stack(-10, -8.6, F, 8.6, 1.3);
  // The flywheel on its bearing, off the end of the floor; a shaft to the press.
  const hx = 15.2, hy = F + 5.6, hz = pz - 1.6;
  for (const dz of [-3, 3]) w.b.add(flat, bar([11.2, F - 0.6, pz + dz], [hx - 0.6, hy, hz - 0.8], 0.9), undefined, C.iron);
  w.b.add(brass, bar([px + 6, hy, pz], [hx, hy, hz - 0.6], 1.1, 6));
  return turning((m) => {
    m.add(flat, new THREE.TorusGeometry(6.4, 1.1, 6, 20), undefined, C.iron);
    for (let i = 0; i < (alt ? 4 : 6); i++) { const a = (i / (alt ? 4 : 6)) * TAU; m.add(flat, bar([0, 0, 0], [Math.cos(a) * 6.2, Math.sin(a) * 6.2, 0], alt ? 1.2 : 0.8), undefined, C.ironMid); }
    m.add(brass, new THREE.CylinderGeometry(1.4, 1.4, 2, 8).rotateX(Math.PI / 2));
  }, hx, hy, hz, 0.55);
}

/** Sphere Factory: a great riveted ball of a boiler; the floor is a ring round it. */
function sphereWorks(w: Works): void {
  const { r, y } = BALL, alt = w.variant === 1;
  w.b.add(flat, new THREE.IcosahedronGeometry(r, 2), { y }, C.rust);
  w.roofs.ball(0, 0, r, y);
  // Brass round it: a belt, or three hoops from top to bottom.
  if (alt) for (let i = 0; i < 3; i++) w.b.add(brass, new THREE.TorusGeometry(r * 1.01, 0.4, 4, 28).rotateY((i / 3) * Math.PI), { y });
  else w.b.add(brass, new THREE.CylinderGeometry(r * 1.012, r * 1.012, 1.5, 20, 1, true), { y });
  // The fire door.
  const dz = Math.sqrt(r * r - 2.2 * 2.2);
  w.b.add(flat, new THREE.CylinderGeometry(2.6, 2.6, 0.5, 8).rotateX(Math.PI / 2), { y: y - 2.2, z: dz - 0.1 }, C.iron);
  w.b.add(w.on ? glow : flat, new THREE.CylinderGeometry(1.9, 1.9, 0.3, 8).rotateX(Math.PI / 2), { y: y - 2.2, z: dz + 0.22 }, w.on ? C.fire : C.unlit);
  // What holds it: four iron arms from the floor.
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i / 4) * TAU; w.b.add(flat, bar([Math.cos(a) * 8.8, FLOOR, Math.sin(a) * 8.8], [Math.cos(a) * 7, y - 2, Math.sin(a) * 7], 1.2), undefined, C.iron); }
  // A low brass cap on top (nothing tall here: a Control Module's number may stand behind it).
  w.b.cylinder(flat, alt ? 2.2 : 2.8, 0.8, { y: y + r - 0.4 }, { sides: 8, color: C.iron });
  w.b.cylinder(brass, alt ? 1.5 : 2, 1, { y: y + r + 0.4 }, { sides: 8, top: alt ? 0.9 : 1.3 });
}

/** Tesseract Factory: a hall, a tower on it, a head frame with the caged stone, two chimneys, a water tank and its bridge. */
function tesseractWorks(w: Works): THREE.Object3D {
  const F = FLOOR, alt = w.variant === 1, hx = -5, hz = -8.25, lit = w.on ? glow : flat;
  // The hall: a brick-red foot, cream walls, a row of windows, an iron cornice round its flat roof.
  w.box(25, 6.5, 10.5, hx, hz, F, C.cream);
  w.b.box(flat, 25.3, 1.1, 10.8, { x: hx, y: F, z: hz }, C.brick);
  w.b.box(flat, 25.8, 0.8, 11.3, { x: hx, y: HALL - 0.4, z: hz }, C.iron);
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) w.b.box(lit, 2.4, 3, 0.3, { x: hx - 10 + i * 4, y: F + 1.8, z: hz + side * 5.27 }, w.on ? (i % 3 === 0 ? C.fire : C.lit) : C.unlit);
  // The tower on its roof, and the head frame over that.
  const tx = -0.5, tz = -8.6, top = HALL + 8.4;
  w.shed(tx, tz, 12, 8.5, 6, 2.4, { y: HALL, roof: alt ? C.roofLight : C.roof, walls: alt ? C.creamDark : C.cream, windows: 3 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) w.b.add(flat, bar([tx + sx * 5.2, top - 3, tz + sz * 3], [tx + sx * 4.4, top + 9.8, tz + sz * 1.3], 0.9), undefined, C.iron);
  for (const sx of [-1, 1]) w.b.add(flat, bar([tx + sx * 4.4, top + 9.8, tz - 1.3], [tx + sx * 4.4, top + 9.8, tz + 1.3], 0.9), undefined, C.iron);
  for (const sz of [-1.3, 1.3]) w.b.add(flat, bar([tx - 4.8, top + 9.8, tz + sz], [tx + 4.8, top + 9.8, tz + sz], 0.9), undefined, C.iron);
  w.roofs.box(tx, tz, 5.4, 3.2, top + 10.3);
  const spin = cage(8.2);
  spin.position.set(tx, top + 5, tz);
  // Two fat chimneys on the east of the floor.
  w.stack(10.6, -11, F, 15, 2.4);
  w.stack(15.8, -11.6, F, alt ? 12.5 : 10.5, 1.8, C.rust);
  // The water tank on its legs, and a bridge from it to the tower.
  const kx = 14, kz = -4.2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) w.b.add(flat, bar([kx + sx * 2.9, F, kz + sz * 2.9], [kx + sx * 2.5, F + 3.4, kz + sz * 2.5], 0.8), undefined, C.iron);
  w.tank(kx, kz, F + 3.2, 3.8, 6, true, alt ? C.rust : C.creamDark);
  w.b.add(flat, bar([kx - 3.4, F + 8.4, kz - 0.6], [tx + 6, HALL + 2.2, tz + 1.5], 1.7), undefined, C.plank);
  return spin;
}

/** Power Plant: a long narrow floor, and at its end a mast with a very large wind wheel; a dynamo at its foot. Nothing is made here. */
function powerWorks(w: Works): THREE.Object3D {
  const F = FLOOR, mx = 17.4, mz = 0.5, hub = F + 19.8, alt = w.variant === 1, lit = w.on ? C.power : '#6d6426', n = alt ? 8 : 12;
  // The mast: four-sided, tapering, banded with iron.
  w.b.cylinder(flat, 2.1, hub - F - 0.6, { x: mx, y: F, z: mz, yaw: Math.PI / 4 }, { sides: 4, top: 0.9, color: C.timber });
  for (const k of [0.02, 0.36, 0.7]) w.b.cylinder(flat, 2.25 - k * 1.25, 0.7, { x: mx, y: F + k * (hub - F), z: mz, yaw: Math.PI / 4 }, { sides: 4, color: C.iron });
  w.roofs.cyl(mx, mz, 2.2, hub);
  // The dynamo at its foot, and what leaves here: power.
  w.b.cylinder(flat, 2, 3.2, { x: mx - 0.4, y: F, z: mz - 4.4 }, { sides: 8, color: C.rust });
  w.b.cylinder(brass, 2.1, 0.7, { x: mx - 0.4, y: F + 1.2, z: mz - 4.4 }, { sides: 8 });
  w.b.add(glow, new THREE.OctahedronGeometry(1.1), { x: mx - 0.4, y: F + 4.5, z: mz - 4.4 }, lit);
  return turning((m) => {
    for (let i = 0; i < n; i++) m.add(flat, new THREE.BoxGeometry(alt ? 3.3 : 2.3, 5.8, 0.26).rotateY(0.45).translate(0, 5.3, 0).rotateZ((i / n) * TAU), undefined, i % 2 ? C.cream : alt ? C.roofLight : C.enamel);
    m.add(flat, new THREE.TorusGeometry(8.2, 0.3, 4, 28), undefined, C.iron);
    m.add(flat, new THREE.TorusGeometry(2.7, 0.3, 4, 16), undefined, C.iron);
    m.add(brass, new THREE.CylinderGeometry(1.1, 1.1, 1.5, 8).rotateX(Math.PI / 2));
  }, mx, hub, mz + 1.6, 0.14, (s) => {
    // What does not turn: the head on top of the mast, the tail and its vane.
    s.add(flat, new THREE.BoxGeometry(2.2, 2, 4.4).translate(0, -0.2, -1.8), undefined, C.iron);
    s.add(flat, bar([0, 0, -3], [0, 0.6, -9.5], 0.5), undefined, C.iron);
    s.add(flat, new THREE.BoxGeometry(0.3, 4.6, 5).translate(0, 0.9, -11.2), undefined, alt ? C.cream : C.roof);
  });
}

// ── Blank ───────────────────────────────────────────────────────────────────────────────────────

/** Open ground, five kinds: bare with a claim post; one wide mesa; three buttes; a rock arch; a dry river bed. */
function blank(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[]): THREE.Object3D {
  const b = new Builder(), clear = keepClear(p);
  const bed = variant === 4 ? pathBelt(new THREE.CatmullRomCurve3([[-21, -10], [-9, -1], [3, -4], [12, 6], [19, 13]].map(([x, z]) => new THREE.Vector3(x!, 0, z!))).getPoints(40).map(v => ({ x: v.x, z: v.z }))) : null;
  const gp = ground(p, rng, bed ? {
    step: 2.3,
    dig: (x, z) => 1.1 * smoothstep(5.4, 1.8, pathDistance(bed, x, z, 1.5)),
    shade: (x, z) => { const d = pathDistance(bed, x, z, 1.5); return d < 3 ? 0.5 : -0.32 * smoothstep(7, 3.6, d); },
  } : {});
  b.add(flat, gp.geometry);
  const canyon = tunnelMaterial(flat, belts, { openTop: true, width: CUT, inside: C.canyon });
  const rocks: (readonly [number, number, number])[] = [];
  const put = (x: number, z: number, r: number, tiers: number, seed: number, o: Parameters<typeof mesa>[7] = {}): void => { mesa(b, canyon, x, z, r, tiers, seed, { ...o, belts }); rocks.push([x, z, r]); };
  if (variant === 1) put(-2, 1.5, 17, 3, 11, { squash: 0.8, rise: 2.6 });
  else if (variant === 2) { put(-11, -7, 9.4, 3, 23); put(11, 10, 8, 2, 29); put(-6, 15, 4.4, 2, 31); }
  else if (variant === 3) {
    // A rock arch: two pillars and a slab across. A belt goes under it, or through a pillar.
    const through = tunnelMaterial(flat, belts, { width: CUT - 0.6, height: 6.6, inside: C.canyon });
    mesa(b, through, -7.4, -1.5, 4, 1, 37, { rise: 6.4, squash: 0.9 });
    mesa(b, through, 9.6, -0.5, 3.7, 1, 41, { rise: 6.2, squash: 0.9 });
    const s = new THREE.Shape([[-11.6, 7.4], [-10, 10.6], [-3, 12.2], [4.5, 12.4], [11.6, 10.8], [13.4, 7.6], [9, 8.6], [4, 9.7], [-2, 9.7], [-7, 8.6]].map(([x, y]) => new THREE.Vector2(x!, y!)));
    b.add(flat, new THREE.ExtrudeGeometry(s, { depth: 6, bevelEnabled: false }).translate(0, 0, -4), undefined, C.rockMid);
    b.add(flat, new THREE.BoxGeometry(14, 0.5, 5.4).translate(1, 12.4, -1), undefined, C.rockCap);
    rocks.push([1, -1, 13]);
  } else if (variant === 4) put(11, -13, 5.6, 2, 53);
  stones(b, p, rng, [3, 1, 1, 1, 3][variant] ?? 2, (x, z, r) => clear.free(x, z, r + 2) && rocks.every(([rx, rz, rr]) => Math.hypot(x - rx, z - rz) > rr + 2) && (!bed || pathDistance(bed, x, z, 2) < 2.4 || pathDistance(bed, x, z, 2) > 8), belts);
  if (variant === 0 && beltDistance(belts, -6, 4) > 12) {
    // A claim post and its board.
    b.add(flat, bar([-6, TOP - 0.2, 4], [-5.6, TOP + 6, 4], 0.9), undefined, C.timberDark);
    b.box(flat, 6, 3, 0.6, { x: -5.6, y: TOP + 3.4, z: 4.4, yaw: 0.25 }, C.creamDark);
  }
  for (const q of p.ports) if (q.role === 'belt') socket(b, q.x, q.z, q.nx, q.nz);
  return b.build('blank');
}

// ── Mines ───────────────────────────────────────────────────────────────────────────────────────

/** The open pit from the side: [radius, height], from outside its rim down to the floor. */
const PIT: readonly (readonly [number, number])[] = [[18.8, 3.02], [16.8, 4.5], [15.3, 4.5], [14.6, 3.0], [12.2, 3.0], [11.6, 1.95], [9.2, 1.95], [8.6, 1.05], [6, 1.05], [5.4, 0.3], [0, 0.3]];

function mine(p: PieceInfo, rng: () => number, belts: readonly PieceBelt[]): THREE.Object3D {
  const b = new Builder(), n = Number(p.kind.slice(-1)), [pit, yard] = p.hexCentres as [P2, P2];
  const tracks = p.tracks.map((t) => {
    const first = t.points[0]!, d = Math.hypot(first.x - pit.x, first.z - pit.z);
    return { pos: t.pos, path: pathBelt([{ x: pit.x + ((first.x - pit.x) * 13.4) / d, z: pit.z + ((first.z - pit.z) * 13.4) / d }, ...t.points]) };
  });
  const gp = ground(p, rng, {
    hole: (x, z) => { const d = Math.hypot(x - pit.x, z - pit.z); return d < 14 ? 0.1 : d < 19.6 ? TOP - 0.06 : null; },
    shade: (x, z) => -0.35 * clamp((30 - Math.hypot(x - pit.x, z - pit.z)) / 12),
  });
  b.add(flat, gp.geometry);

  // The pit: nine-sided terraces cut down through the red rock, ore in the floor.
  const sides = 9, wall = [C.rockMid, C.rock, C.rockDark, C.canyon], step = [C.rockCap, C.rockLight, C.rockMid, C.rock];
  for (let i = 0; i + 1 < PIT.length; i++) {
    const [r0, y0] = PIT[i]!, [r1, y1] = PIT[i + 1]!, tier = Math.max(0, Math.floor((i - 2) / 2)), riser = Math.abs(y1 - y0) > 0.4;
    const pos: number[] = [];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * TAU + 0.2, c = ((k + 1) / sides) * TAU + 0.2;
      const P = (r: number, y: number, t: number): [number, number, number] => [pit.x + Math.cos(t) * r, y, pit.z + Math.sin(t) * r];
      const q = [P(r0, y0, a), P(r0, y0, c), P(r1, y1, c), P(r1, y1, a)];
      for (const j of [0, 2, 1, 0, 3, 2]) pos.push(...q[j]!);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    b.add(flat, g, undefined, i < 2 ? (i === 0 ? C.dustDark : C.rockLight) : riser ? wall[Math.min(3, tier)]! : step[Math.min(3, tier)]!);
  }
  const cr = makeRng(700 + n);
  for (let i = 0; i < 10; i++) {
    const a = cr() * TAU, d = 0.6 + cr() * 4, h = 1.2 + cr() * 2;
    b.add(flat, new THREE.ConeGeometry(0.6 + cr() * 0.5, h, 4).rotateZ((cr() - 0.5) * 0.8).rotateY(cr() * 3), { x: pit.x + Math.cos(a) * d, y: 0.3 + h / 2, z: pit.z + Math.sin(a) * d }, i % 3 === 0 ? '#bdf2ad' : GREEN.ore);
  }
  // The head frame: a timber A-frame with its winding wheel.
  for (const s of [-1, 1]) {
    b.add(flat, bar([pit.x + s * 7.6, 2.2, pit.z + 3.4], [pit.x + s * 1.3, 15.4, pit.z], 1.3), undefined, C.timber);
    b.add(flat, bar([pit.x + s * 7.6, 2.2, pit.z - 3.4], [pit.x + s * 1.3, 15.4, pit.z], 1.3), undefined, C.timber);
    b.add(flat, bar([pit.x + s * 5, 7.6, pit.z + 2.2], [pit.x + s * 5, 7.6, pit.z - 2.2], 0.5), undefined, C.timberDark);
  }
  b.add(flat, bar([pit.x - 4.9, 7.6, pit.z], [pit.x + 4.9, 7.6, pit.z], 0.5), undefined, C.timberDark);
  b.box(flat, 4.4, 0.9, 2.2, { x: pit.x, y: 15, z: pit.z }, C.timberDark);
  b.add(flat, new THREE.TorusGeometry(2.8, 0.5, 4, 12).rotateY(Math.PI / 2), { x: pit.x, y: 17.8, z: pit.z }, C.iron);
  for (let i = 0; i < 3; i++) b.add(flat, bar([pit.x, 17.8 + Math.cos((i / 3) * Math.PI) * 2.5, pit.z + Math.sin((i / 3) * Math.PI) * 2.5], [pit.x, 17.8 - Math.cos((i / 3) * Math.PI) * 2.5, pit.z - Math.sin((i / 3) * Math.PI) * 2.5], 0.22), undefined, C.ironMid);
  b.add(flat, bar([pit.x, 15.3, pit.z], [pit.x, 1, pit.z], 0.16), undefined, C.soot);
  b.box(flat, 2, 1.6, 2, { x: pit.x, y: 1, z: pit.z }, C.rust);

  // Conveyors out of the pit on their trestles, ore riding on them.
  const oreRng = makeRng(60 + n);
  for (const t of tracks) {
    conveyor(b, t.path, 9);
    for (let s = 7 + oreRng() * 4; s < t.path.length - 5; s += 14 + oreRng() * 6) {
      const f = t.path.at(s);
      b.add(flat, new THREE.TetrahedronGeometry(1.3, 0), { x: f.x + (oreRng() - 0.5) * 2, y: TOP + SURFACE + 0.5, z: f.z + (oreRng() - 0.5) * 2, yaw: oreRng() * 6, pitch: oreRng() * 6 }, GREEN.ore);
    }
    const port = p.ports.find(q => q.pos === t.pos)!;
    socket(b, port.x, port.z, port.nx, port.nz, false);
  }

  // Two plank platforms: where a worker is set down for material, or for an upgrade.
  for (const s of p.mineSlots) {
    const hex = ngon(8, 11, { x: s.x, z: s.z, turn: Math.PI / 8 });
    b.add(flat, walls(hex, TOP - 0.3, TOP + 0.9), undefined, C.timberDark);
    b.add(flat, lid(hex, TOP + 0.9), undefined, C.plank);
    for (let i = -2; i <= 2; i++) b.box(flat, 0.3, 0.06, 18 - Math.abs(i) * 2.6, { x: s.x + i * 3.6 + 1.8, y: TOP + 0.9, z: s.z }, C.timberDark);
    b.add(flat, lay(rectShape(15, 15, 7.4), 0.14, 10), { x: s.x, y: TOP + 0.92, z: s.z }, C.enamel);
    const y = TOP + 1.08;
    if (s.what === 'resource') b.add(glow, lay(symbolShape(s.material!, 12.2), 0.12), { x: s.x, y, z: s.z + (s.material === 'ore' ? 0.8 : 0) }, GREEN[s.material!]);
    else for (const q of stackedSquares(s.squares!, 11.2)) b.add(glow, lay(q.shape, 0.08, 3), { x: s.x + q.x, y: y + q.x * 0.004 + 0.05, z: s.z + q.z }, new THREE.Color(C.upgrade).multiplyScalar(0.72 + 0.28 * ((q.x + 5.6) / 11.2)).getStyle());
    b.add(flat, lay(plusShape(5, 1.2), 0.1, 2), { x: s.x + (s.what === 'upgrade' ? 1 : 0), y: y + 0.18, z: s.z + (s.what === 'upgrade' ? 1 : s.material === 'ore' ? 1.6 : 0) }, C.soot);
  }

  // What tells the three mines apart at a glance: one, two or three derricks at the far end of the yard.
  const canyon = tunnelMaterial(flat, belts, { openTop: true, width: CUT, inside: C.canyon });
  const clear = keepClear(p, null).disc(pit.x, pit.z, 21).disc(yard.x + 6, yard.z - 20.5, 12);
  for (let i = 0; i < n; i++) {
    const x = yard.x + 6 + (i - (n - 1) / 2) * 7, z = yard.z - 20.5 + Math.abs(i - (n - 1) / 2) * 1.4;
    if (beltDistance(belts, x, z) < 8) continue;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(flat, bar([x + sx * 2.5, TOP - 0.2, z + sz * 2.5], [x + sx * 0.5, TOP + 10, z + sz * 0.5], 0.5), undefined, C.timber);
    for (const y of [3.2, 6.4]) { const k = 2.5 - (y / 10.2) * 2; for (const sx of [-1, 1]) { b.add(flat, bar([x + sx * k, TOP + y, z - k], [x + sx * k, TOP + y, z + k], 0.3), undefined, C.timberDark); b.add(flat, bar([x - k, TOP + y, z + sx * k], [x + k, TOP + y, z + sx * k], 0.3), undefined, C.timberDark); } }
    b.box(flat, 1.8, 0.6, 1.8, { x, y: TOP + 10, z }, C.iron);
    b.add(brass, new THREE.OctahedronGeometry(0.7), { x, y: TOP + 11.4, z });
  }
  const butte = ([[yard.x + 23, yard.z - 11.5], [yard.x + 20, yard.z + 17], [yard.x - 4, yard.z + 22]] as const).find(([x, z]) => clear.free(x, z, 6.5));
  if (butte) { mesa(b, canyon, butte[0], butte[1], 4.2, 2, 300 + n, { rise: 1.8, belts }); clear.disc(butte[0], butte[1], 6); }
  stones(b, p, rng, 2, (x, z, r) => clear.free(x, z, r + 2), belts);
  return b.build(p.kind);
}

export function buildPiece(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  if (p.kind === 'blank') return blank(p, variant, rng, belts);
  if (p.mineSlots.length > 0) return mine(p, rng, belts);
  return works(p, variant, rng, belts, filled);
}

