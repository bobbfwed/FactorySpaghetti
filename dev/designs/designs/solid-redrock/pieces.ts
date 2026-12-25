// Rust Frontier: the board pieces. A low-poly canyon world: dusty ground, terraced red mesas,
// timber and riveted iron. Every building is a narrow works on stilts, its floor 9 mm above the
// ground, so belts run openly underneath; where a mesa is in a belt's way the belt cuts a canyon
// through it. A lantern in the belt's colour hangs where each belt goes under the floor and where it
// comes out, and a painted stripe on the floor joins the two.

import * as THREE from 'three';
import { Builder, beltCrossings, beltDistance, hexGround, sweepBelt, tunnelMaterial } from '../../lib/solid';
import { clamp, edgeSymmetricNoise, fbm, makeRng, poissonPoints, portDistance } from '../../lib/noise';
import type { Material, P2, PieceBelt, PieceInfo, Seat } from '../../lib/types';
import { GREEN, Roofs, TAU, TOP, bar, boltShape, lay, ngon, pathBelt, pathDistance, plusShape, recipeSymbols, rectShape, stackedSquares, stubPath, symbolShape, walls, lid } from '../_shared-C/kit';
import { C, SURFACE, TRAY, brass, flat, glow, stubMaterial } from './materials';

/** The floor of every works: its underside and its top. Belts pass below. */
const UNDER = 12, FLOOR = 13;
/** The floor's ground plan: narrow from front to back, so little of a belt is hidden. */
const DECK = { x0: -16.6, x1: 16.6, z0: -13, z1: 8 };
/** The machine house stands on its back half, the Control Module sockets on its front half. */
const HOUSE_Z = -2.2, SOCKET_X = [-10.4, 0, 10.4] as const, SOCKET_Z = 3.3;

export const seats = (_p: PieceInfo): Seat[] => SOCKET_X.map(x => ({ x, y: FLOOR + 0.9, z: SOCKET_Z, faces: 'fixed' as const }));

const col = (hex: string, t = 0): THREE.Color => { const c = new THREE.Color(hex); return t >= 0 ? c.lerp(new THREE.Color('#ffffff'), t) : c.lerp(new THREE.Color('#000000'), -t); };

// ── Ground, mesas, stones ───────────────────────────────────────────────────────────────────────

function ground(p: PieceInfo, rng: () => number, o: { step?: number; hole?: (x: number, z: number) => number | null; shade?: (x: number, z: number) => number } = {}): { geometry: THREE.BufferGeometry; height: (x: number, z: number) => number } {
  const tone = edgeSymmetricNoise(p, { size: 24, seed: Math.floor(rng() * 1e6), octaves: 3 });
  const patch = edgeSymmetricNoise(p, { size: 9, seed: Math.floor(rng() * 1e6), octaves: 2, edgeSeed: 311 });
  const roll = fbm(17, Math.floor(rng() * 1e6), 2);
  const height = (x: number, z: number): number => o.hole?.(x, z) ?? TOP + (roll(x, z) - 0.5) * 1.3;
  const a = new THREE.Color(C.dustDark), m = new THREE.Color(C.dust), l = new THREE.Color(C.dustLight), s = new THREE.Color(C.sand), c = new THREE.Color();
  const geometry = hexGround(p, {
    height, step: o.step ?? 3.5, band: 7,
    color: (x, z) => {
      const v = clamp(0.5 + (tone(x, z) - 0.5) * 2.2 + (o.shade?.(x, z) ?? 0));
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

function stones(b: Builder, p: PieceInfo, rng: () => number, n: number, ok: (x: number, z: number) => boolean, belts: readonly PieceBelt[]): void {
  let put = 0;
  for (const q of poissonPoints(p, rng, 7, { margin: 5, max: n * 3, ok: (x, z) => portDistance(p, x, z) > 8 && ok(x, z) })) {
    const r = 0.8 + rng() * rng() * 2, turn = rng() * TAU, tint = rng();
    if (put >= n || beltDistance(belts, q.x, q.z) < 6.6 + r) continue;
    put++;
    b.add(flat, new THREE.DodecahedronGeometry(r, 0).scale(1, 0.6, 0.8), { x: q.x, y: TOP + r * 0.2, z: q.z, yaw: turn, roll: tint - 0.5 }, col(tint < 0.5 ? C.rock : C.rockMid, (tint - 0.5) * 0.2));
  }
}

// ── Trestles, conveyors, sockets ────────────────────────────────────────────────────────────────

/** One trestle bent under a conveyor at distance s: two posts and a sill. */
export function bent(b: Builder, path: PieceBelt, s: number, tint: string = C.timber): void {
  const f = path.at(s), yaw = Math.atan2(f.tx, f.tz), h = f.y - TOP + 1.55;
  for (const side of [-1, 1]) b.box(flat, 0.95, h, 0.95, { x: f.x - f.tz * side * 4.05, y: TOP - 0.05, z: f.z + f.tx * side * 4.05, yaw }, tint);
  b.box(flat, 9.9, 0.55, 1.15, { x: f.x, y: TOP - 0.05, z: f.z, yaw }, C.timberDark);
  if (h > 3) b.box(flat, 9.3, 0.5, 0.6, { x: f.x, y: TOP + h * 0.55, z: f.z, yaw }, C.timberDark);
}

/** The works' own conveyor along a path, on trestles; its arrow heads point along it. */
function conveyor(b: Builder, path: PieceBelt, phase: number, bents = true): void {
  b.add(stubMaterial, sweepBelt({ ...path, chainStart: 6 - phase } as PieceBelt, TRAY, { closed: false }));
  if (bents) for (let s = 1.2; s < path.s1 - 0.6; s += 5.4) bent(b, path, s);
}

/** Where a belt may be joined: a trestle bent standing ready, its posts capped with brass. */
function socket(b: Builder, x: number, z: number, nx: number, nz: number, cap = true): void {
  const yaw = Math.atan2(nx, nz);
  for (const side of [-1, 1]) {
    const px = x - nx * 1.15 + nz * 4.05 * side, pz = z - nz * 1.15 - nx * 4.05 * side;
    b.box(flat, 1, 1.5, 1, { x: px, y: TOP - 0.05, z: pz, yaw }, C.timber);
    b.box(flat, 1.7, 0.4, 1.7, { x: px, y: TOP - 0.05, z: pz, yaw }, C.timberDark);
    if (cap) b.box(brass, 1.16, 0.3, 1.16, { x: px, y: TOP + 1.45, z: pz, yaw });
  }
}

// ── Signs ───────────────────────────────────────────────────────────────────────────────────────

/** An enamel sign lying on the ground in an iron frame with four rivets. Returns the height of its face. */
function plate(b: Builder, x: number, z: number, w: number, d: number, face: string = C.enamel): number {
  b.add(flat, lay(rectShape(w + 1.5, d + 1.5, 0.5), 0.6, 2), { x, y: TOP - 0.1, z }, C.iron);
  b.add(flat, lay(rectShape(w, d, 0.4), 0.2, 2), { x, y: TOP + 0.5, z }, face);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(brass, new THREE.CylinderGeometry(0.34, 0.34, 0.2, 6), { x: x + sx * (w / 2 + 0.34), y: TOP + 0.6, z: z + sz * (d / 2 + 0.34) });
  return TOP + 0.72;
}
const symbol = (b: Builder, m: Material, x: number, y: number, z: number, size: number): Builder => b.add(glow, lay(symbolShape(m, size), 0.12), { x, y, z }, GREEN[m]);

function signs(b: Builder, p: PieceInfo): void {
  const ins = recipeSymbols(p);
  if (ins.length) {
    const y = plate(b, -27, -3.4, 10.8, ins.length === 3 ? 11.4 : 7.4);
    if (ins.length === 1) symbol(b, ins[0]!, -27, y, -3.4, 6.4);
    else if (ins.length === 2) { symbol(b, ins[0]!, -29.6, y, -3.4, 4.9); symbol(b, ins[1]!, -24.3, y, -3.4, 4.9); }
    else { symbol(b, ins[0]!, -27, y, -6.2, 5.1); symbol(b, ins[1]!, -29.7, y, -0.7, 4.8); symbol(b, ins[2]!, -24.3, y, -0.7, 4.8); }
  }
  if (p.recipe) {
    const y = plate(b, 27.2, -2.6, 8.4, 8.4);
    symbol(b, p.recipe.product, 27.2, y, -2.6, p.recipe.product === 'tesseract' ? 7.4 : 6.4);
  }
  // The power it takes: bolts on black iron.
  if (p.power) {
    const w = p.power * 3.5 + 1.2, bx = 32.2 - w / 2, y = plate(b, bx, -12.2, w, 5.8, C.soot);
    for (let i = 0; i < p.power; i++) b.add(glow, lay(boltShape(5.2), 0.12), { x: bx + (i - (p.power - 1) / 2) * 3.5, y, z: -12.2 }, C.power);
  }
}

// ── Works on stilts ─────────────────────────────────────────────────────────────────────────────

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
  constructor(readonly b: Builder, readonly roofs: Roofs, readonly on: boolean) {}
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

/** The stilts: posts where no belt and no conveyor is in the way, braced where nothing passes between two of them. */
function stilts(b: Builder, belts: readonly PieceBelt[], paths: readonly PieceBelt[], iron: boolean): void {
  const free = (x: number, z: number, by = 6.4): boolean => beltDistance(belts, x, z) > by && paths.every(q => pathDistance(q, x, z, 1.5) > by);
  const post = iron ? C.iron : C.timber, t = iron ? 1 : 1.3;
  for (const z of [DECK.z0 + 0.9, DECK.z1 - 0.9]) {
    const row: number[] = [];
    for (const x0 of [-15.4, -5.2, 5.2, 15.4]) {
      // Shift a post along the beam until it stands clear.
      const x = [0, 1.6, -1.6, 3.2, -3.2, 4.6, -4.6].map(d => x0 + d).find(q => Math.abs(q) < 16 && free(q, z) && row.every(r => Math.abs(r - q) > 3));
      if (x === undefined) continue;
      row.push(x);
      b.box(flat, t, UNDER - TOP + 0.5, t, { x, y: TOP - 0.3, z }, post);
      b.box(flat, 2.6, 0.9, 2.6, { x, y: TOP - 0.2, z }, iron ? C.ironMid : C.rockDark);
      b.box(flat, 2.2, 0.5, 1.6, { x, y: UNDER - 1.4, z }, iron ? C.ironMid : C.timberDark);
    }
    row.sort((a, c) => a - c);
    for (let i = 1; i < row.length; i++) {
      const a = row[i - 1]!, c = row[i]!;
      let clear = c - a < 13;
      for (let x = a; x <= c && clear; x += 1) clear = free(x, z, 5.4);
      if (!clear) continue;
      b.add(flat, bar([a, TOP + 0.6, z], [c, UNDER - 1, z], 0.5), undefined, iron ? C.ironMid : C.timberDark);
      b.add(flat, bar([c, TOP + 0.6, z], [a, UNDER - 1, z], 0.5), undefined, iron ? C.ironMid : C.timberDark);
    }
  }
}

/** A hopper at the inner end of a conveyor, and the lift that joins it to the works above. `up`: material goes up (an input). */
function feed(b: Builder, low: THREE.Material, at: P2, to: P2, input: boolean): void {
  b.add(low, new THREE.CylinderGeometry(3.5, 1.9, 3.4, 4, 1).rotateY(Math.PI / 4), { x: at.x, y: TOP + (input ? 2.1 : 4.6), z: at.z }, input ? C.iron : C.rust);
  b.add(low, new THREE.CylinderGeometry(3.7, 3.7, 0.6, 4, 1).rotateY(Math.PI / 4), { x: at.x, y: TOP + (input ? 4 : 6.5), z: at.z }, C.ironMid);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) b.add(low, bar([at.x + sx * 2.3, TOP - 0.2, at.z + sz * 2.3], [at.x + sx * 2.3, TOP + (input ? 3.6 : 6.2), at.z + sz * 2.3], 0.55), undefined, C.iron);
  const a: [number, number, number] = [at.x, TOP + (input ? 3.4 : 6.6), at.z], c: [number, number, number] = [to.x, FLOOR + 3.4, to.z];
  b.add(flat, bar(a, c, 2), undefined, C.rust);
  for (const k of [0.25, 0.6, 0.92]) b.add(flat, bar([a[0] + (c[0] - a[0]) * (k - 0.03), a[1] + (c[1] - a[1]) * (k - 0.03), a[2] + (c[2] - a[2]) * (k - 0.03)], [a[0] + (c[0] - a[0]) * (k + 0.03), a[1] + (c[1] - a[1]) * (k + 0.03), a[2] + (c[2] - a[2]) * (k + 0.03)], 2.4), undefined, C.iron);
}

interface Extras { readonly smoke: Works['smoke']; readonly spin?: THREE.Object3D; readonly mill?: THREE.Object3D }

function works(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  const b = new Builder(), on = filled > 0, flip = variant === 1 ? -1 : 1;
  const gp = ground(p, rng);
  b.add(flat, gp.geometry);
  // Conveyors of the works, and where each ends.
  // (An input's conveyor stops at its hopper; the output's starts under its tipple.)
  const stubs = p.stubs.map((s) => { const cut = s.kind === 'input' ? 6.3 : 3.4; return { stub: s, path: stubPath(s, -cut), hop: { x: s.start.x + s.dir.x * (s.length - 3.9), z: s.start.z + s.dir.z * (s.length - 3.9) } }; });
  const paths = stubs.map(s => s.path);
  const canyon = tunnelMaterial(flat, belts, { openTop: true, width: 12.4, inside: C.canyon });
  const low = tunnelMaterial(flat, belts, { width: 11.6, height: 8.6, inside: C.soot });

  // A butte or two, where the works leave room.
  const spots: (readonly [number, number, number])[] = [[14, -20.5, 4.6], [-4, -25.5, 4.6], [12, 22, 4.4], [-12, 22, 4.4], [22, -14, 4]];
  let buttes = 0;
  for (const i of [0, 1, 2, 3, 4].sort(() => rng() - 0.5)) {
    const [x, z, r] = spots[i]!;
    if (buttes >= 2 || paths.some(q => pathDistance(q, x, z, 2) < r + 6.5)) continue;
    mesa(b, canyon, x, z, r, 2 + (buttes === 0 ? 1 : 0), 100 + i * 7 + variant, { rise: 1.9, belts });
    buttes++;
  }
  stones(b, p, rng, 5, (x, z) => (Math.abs(x) > 19 || z > 7 || z < -13) && paths.every(q => pathDistance(q, x, z, 2) > 7) && Math.abs(z + 5) + Math.max(0, Math.abs(x) - 21) * 9 > 12, belts);

  // The floor on its stilts: planks on two girders.
  for (let i = 0; i < 8; i++) b.box(flat, 4.1, FLOOR - UNDER, DECK.z1 - DECK.z0, { x: DECK.x0 + 2.075 + i * 4.15, y: UNDER, z: (DECK.z0 + DECK.z1) / 2 }, i % 2 ? C.plank : C.timberLight);
  for (const z of [DECK.z0 + 0.9, DECK.z1 - 0.9]) b.box(flat, DECK.x1 - DECK.x0 + 0.6, 1.1, 1.3, { x: 0, y: UNDER - 1, z }, p.kind === 'plateFact' ? C.timberDark : C.iron);
  stilts(b, belts, paths, p.kind === 'tesseractFact' || p.kind === 'powerPlant');
  const roofs = new Roofs(TOP).box(0, (DECK.z0 + DECK.z1) / 2, (DECK.x1 - DECK.x0) / 2, (DECK.z1 - DECK.z0) / 2, FLOOR), w = new Works(b, roofs, on);
  SOCKET_X.forEach((x, i) => { socketHex(b, x, FLOOR, SOCKET_Z, i < filled); roofs.cyl(x, SOCKET_Z, 4.5, FLOOR + 0.9); });
  // A rail along the front, between posts (low: it must not hide the sockets).
  for (const x of [-16.2, -5.2, 5.2, 16.2]) b.box(flat, 0.5, 1.6, 0.5, { x, y: FLOOR, z: DECK.z1 - 0.3 }, C.iron);

  const extras: { spin?: THREE.Object3D; mill?: THREE.Object3D } = {};
  if (p.kind === 'plateFact') plateWorks(w, flip);
  else if (p.kind === 'sphereFact') sphereWorks(w, flip);
  else if (p.kind === 'tesseractFact') extras.spin = tesseractWorks(w, flip);
  else extras.mill = powerWorks(w, flip);

  // Conveyors in and out, each with a hopper and a lift up to the house.
  stubs.forEach(({ stub, path, hop }) => {
    const input = stub.kind === 'input', len = path.s1;
    const run = pathBelt(input ? [path.at(0), path.at(len)] : [path.at(len), path.at(0)]);
    conveyor(b, run, input ? 1.4 : len - 1.4);
    const port = p.ports.find(q => q.pos === stub.pos)!;
    socket(b, port.x, port.z, port.nx, port.nz, false);
    // Up to the house: past the end of the floor, or straight up its back wall.
    const side = Math.sign(hop.x) || 1, back = hop.z < DECK.z0;
    const to = back ? { x: clamp(hop.x, -14, 14), z: DECK.z0 + 0.4 } : { x: side * 17.9, z: HOUSE_Z - 2 };
    feed(b, low, hop, to, input);
    if (!back) b.box(flat, 3.4, 2, 2, { x: side * 16.4, y: FLOOR + 2.4, z: HOUSE_Z - 2 }, C.rust);
  });
  for (const q of p.ports) if (q.role === 'belt') socket(b, q.x, q.z, q.nx, q.nz);

  // Belts under the floor: a lantern where each goes in and comes out, a painted stripe between on the open floor.
  const deck: P2[] = [{ x: DECK.x0, z: DECK.z0 }, { x: DECK.x1, z: DECK.z0 }, { x: DECK.x1, z: DECK.z1 }, { x: DECK.x0, z: DECK.z1 }];
  for (const belt of belts) {
    const x = beltCrossings(deck, belt).sort((a, c) => a.s - c.s);
    for (const c of x) {
      const out = c.entering ? -1 : 1, lx = c.x + c.tx * out * 1.9, lz = c.z + c.tz * out * 1.9;
      b.add(flat, bar([c.x - c.tx * out * 0.6, FLOOR + 0.2, c.z - c.tz * out * 0.6], [lx, FLOOR + 0.2, lz], 0.45), undefined, C.iron);
      b.add(flat, bar([lx, FLOOR + 0.2, lz], [lx, FLOOR - 1, lz], 0.3), undefined, C.iron);
      b.add(glow, new THREE.CylinderGeometry(1.25, 0.9, 2.2, 6).translate(0, -1.1, 0), { x: lx, y: FLOOR - 1.2, z: lz }, belt.color);
      b.add(flat, new THREE.ConeGeometry(1.5, 0.7, 6), { x: lx, y: FLOOR - 0.9, z: lz }, C.iron);
      b.add(flat, new THREE.CylinderGeometry(0.5, 0.5, 0.3, 6), { x: lx, y: FLOOR - 3.5, z: lz }, C.iron);
    }
    for (let i = 0; i + 1 < x.length; i++) {
      if (!x[i]!.entering || x[i + 1]!.entering) continue;
      const pos: number[] = [];
      for (let s = x[i]!.s + 0.2; s < x[i + 1]!.s - 0.2; s += 0.8) {
        const f = belt.at(s), g2 = belt.at(Math.min(x[i + 1]!.s - 0.2, s + 0.8));
        if (roofs.y(f.x, f.z) > FLOOR + 0.01 || roofs.y(g2.x, g2.z) > FLOOR + 0.01) continue;
        const y = FLOOR + 0.06, h = 1.05;
        const q = [[f.x + f.tz * h, f.z - f.tx * h], [f.x - f.tz * h, f.z + f.tx * h], [g2.x - g2.tz * h, g2.z + g2.tx * h], [g2.x + g2.tz * h, g2.z - g2.tx * h]] as const;
        for (const k of [0, 1, 2, 0, 2, 3]) pos.push(q[k]![0], y, q[k]![1]);
      }
      if (pos.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); b.add(glow, g, undefined, belt.color); }
    }
  }

  if (p.recipe) signs(b, p);
  else {
    // A Power Plant makes power: the bolt and its plus, on black iron.
    const y = plate(b, 27, -1.6, 11.2, 9, C.soot);
    b.add(glow, lay(boltShape(7.4), 0.12), { x: 25.2, y, z: -1.6 }, C.power);
    b.add(glow, lay(plusShape(3.4, 0.95), 0.12), { x: 29.8, y, z: -3.1 }, C.enamel);
  }

  const out = b.build(p.kind);
  addExtras(out, { smoke: on ? w.smoke : [], ...extras });
  return out;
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

/** Plate Factory: one shed and one chimney. */
function plateWorks(w: Works, flip: number): void {
  const z = (DECK.z0 + HOUSE_Z) / 2, d = HOUSE_Z - DECK.z0 - 0.6;
  w.shed(-3.2 * flip, z, 24, d, 5, 3.2, { roof: flip > 0 ? C.roof : C.roofLight });
  w.stack(12.6 * flip, z, FLOOR, 13, 2.3);
  // The press shows at the gable end: a heavy beam and two rams.
  w.box(1.2, 4.4, d - 1.6, -15.7 * flip, z, FLOOR, C.iron);
  for (const s of [-1, 1]) w.b.cylinder(brass, 0.7, 3.6, { x: -15.7 * flip, y: FLOOR + 4.4, z: z + s * 2.4 }, { sides: 6 });
}

/** Sphere Factory: a shed, a great riveted ball of a boiler, two chimneys, a crane. */
function sphereWorks(w: Works, flip: number): void {
  const z = (DECK.z0 + HOUSE_Z) / 2, d = HOUSE_Z - DECK.z0 - 0.6;
  w.shed(-7.6 * flip, z, 16, d, 4.6, 2.8, { roof: flip > 0 ? C.roofLight : C.roof });
  // The ball: an iron shell with a brass belt, in a cradle.
  const bx = 8.8 * flip, r = 5.7;
  const bz = z - 0.9;
  w.box(9, 1.2, 7, bx, bz, FLOOR, C.iron);
  w.b.add(flat, new THREE.IcosahedronGeometry(r, 1), { x: bx, y: FLOOR + 0.6 + r, z: bz }, C.rust);
  w.b.add(brass, new THREE.CylinderGeometry(r * 1.01, r * 1.01, 0.9, 12, 1, true), { x: bx, y: FLOOR + 0.6 + r, z: bz });
  w.b.cylinder(flat, 1.4, 1, { x: bx, y: FLOOR + 0.4 + r * 2, z: bz }, { sides: 6, color: C.iron });
  w.b.add(w.on ? glow : flat, new THREE.CylinderGeometry(1.4, 1.4, 0.3, 8).rotateX(Math.PI / 2), { x: bx, y: FLOOR + 0.6 + r, z: bz + r * 0.955 }, w.on ? C.fire : C.unlit);
  w.roofs.ball(bx, bz, r, FLOOR + 0.6 + r);
  w.stack(-12.8 * flip, z - 1.2, FLOOR + 4, 10.5, 1.9);
  w.stack(-3.4 * flip, z + 1, FLOOR + 5, 7, 1.5);
  // A crane over the front.
  const cx = 15.2 * flip;
  w.b.add(flat, bar([cx, FLOOR, z + 2.6], [cx, FLOOR + 9, z + 2.6], 0.8), undefined, C.iron);
  w.b.add(flat, bar([cx, FLOOR + 8.6, z + 2.2], [cx - 2.4 * flip, FLOOR + 9.6, z + 9.5], 0.6), undefined, C.iron);
  w.b.add(flat, bar([cx, FLOOR + 5, z + 2.6], [cx - 1.6 * flip, FLOOR + 9.3, z + 6.6], 0.35), undefined, C.ironMid);
  w.b.add(flat, bar([cx - 2.4 * flip, FLOOR + 9.5, z + 9.3], [cx - 2.4 * flip, FLOOR + 6, z + 9.3], 0.18), undefined, C.soot);
  w.b.add(brass, new THREE.TorusGeometry(0.6, 0.2, 4, 8, Math.PI * 1.4), { x: cx - 2.4 * flip, y: FLOOR + 5.6, z: z + 9.3 });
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

/** Tesseract Factory: two storeys, three chimneys, tanks, a gantry, and the caged stone on top. */
function tesseractWorks(w: Works, flip: number): THREE.Object3D {
  const z = (DECK.z0 + HOUSE_Z) / 2, d = HOUSE_Z - DECK.z0 - 0.6;
  w.shed(0, z, 31, d, 4.6, 1.8, { roof: C.roofDark, windows: 7 });
  // The upper storey, set back, and the head frame that holds the cage.
  const ux = 3 * flip;
  w.shed(ux, z - 0.3, 13, d - 2.4, 4, 2.4, { y: FLOOR + 5.4, roof: C.roof, windows: 3 });
  const top = FLOOR + 11.8;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) w.b.add(flat, bar([ux + sx * 4.4, top - 2.4, z + sz * 1.6], [ux + sx * 3.5, top + 7.4, z + sz * 0.6], 0.5), undefined, C.iron);
  for (const sx of [-1, 1]) w.b.add(flat, bar([ux + sx * 3.5, top + 7.4, z - 0.6], [ux + sx * 3.5, top + 7.4, z + 0.6], 0.5), undefined, C.iron);
  w.b.add(flat, bar([ux - 3.9, top + 7.4, z], [ux + 3.9, top + 7.4, z], 0.6), undefined, C.iron);
  for (const sx of [-1, 1]) w.b.add(flat, bar([ux + sx * 4.2, top + 0.4, z + 1.2], [ux - sx * 3.7, top + 5.6, z + 0.8], 0.28), undefined, C.ironMid);
  w.roofs.box(ux, z, 4.4, 2, top + 7.7);
  const spin = cage(5.8);
  spin.position.set(ux, top + 3.7, z);
  // Three chimneys of different heights.
  w.stack(-13 * flip, z - 1.6, FLOOR + 4.8, 11.5, 1.9);
  w.stack(-8.6 * flip, z + 1.6, FLOOR + 5.2, 7.6, 1.5);
  w.stack(13.6 * flip, z - 1, FLOOR + 4.8, 9.2, 1.7, C.rust);
  // A tank on the roof, piped to the upper storey; a gantry out over the front with a hook.
  w.tank(-5.4 * flip, z - 2.6, FLOOR + 5.6, 1.9, 4.6);
  w.b.add(brass, bar([-3 * flip, FLOOR + 7.6, z - 2.6], [ux - 6.4 * flip, FLOOR + 7.6, z - 2.6], 0.6, 6));
  w.tank(10.6 * flip, z + 1.8, FLOOR + 5.4, 1.8, 3.8, true, C.creamDark);
  const gx = 14.6 * flip;
  w.b.add(flat, bar([gx, FLOOR + 5.2, z + 2.4], [gx, FLOOR + 5.2, DECK.z1 + 1.2], 0.7), undefined, C.iron);
  w.b.add(flat, bar([gx, FLOOR, DECK.z1 - 0.4], [gx, FLOOR + 5.2, DECK.z1 - 0.4], 0.6), undefined, C.iron);
  w.b.add(flat, bar([gx, FLOOR + 5, DECK.z1 + 0.8], [gx, FLOOR + 2.4, DECK.z1 + 0.8], 0.18), undefined, C.soot);
  w.b.add(brass, new THREE.TorusGeometry(0.55, 0.18, 4, 8, Math.PI * 1.4), { x: gx, y: FLOOR + 2, z: DECK.z1 + 0.8 });
  // A ladder up the front of the upper storey.
  for (const s of [-0.7, 0.7]) w.b.add(flat, bar([ux + (5.4 + s) * flip, FLOOR + 5.2, z + d / 2 - 0.6], [ux + (5.4 + s) * flip, FLOOR + 9.6, z + d / 2 - 1.5], 0.25), undefined, C.timberDark);
  for (let i = 0; i < 5; i++) w.b.add(flat, bar([ux + 4.7 * flip, FLOOR + 5.6 + i * 0.85, z + d / 2 - 0.7 - i * 0.18], [ux + 6.1 * flip, FLOOR + 5.6 + i * 0.85, z + d / 2 - 0.7 - i * 0.18], 0.22), undefined, C.timberDark);
  return spin;
}

/** Power Plant: a wind wheel that turns (or a great flywheel and a spark tower); nothing is made here. */
function powerWorks(w: Works, flip: number): THREE.Object3D {
  const z = (DECK.z0 + HOUSE_Z) / 2, d = HOUSE_Z - DECK.z0 - 0.6;
  const lit = w.on ? C.power : '#6d6426';
  w.shed(-8.5 * flip, z, 13.5, d, 4.2, 2.4, { roof: C.creamDark, walls: C.rust, windows: 2 });
  // Insulators on the ridge: what leaves here is power.
  for (const dx of [-4, 0, 4]) {
    w.b.cylinder(flat, 0.35, 2, { x: -8.5 * flip + dx, y: FLOOR + 6.5, z }, { sides: 5, color: C.iron });
    w.b.add(glow, new THREE.OctahedronGeometry(0.9), { x: -8.5 * flip + dx, y: FLOOR + 9.2, z }, lit);
  }
  const mill = new THREE.Group(), m = new Builder(), hub = { x: 7.4 * flip, y: FLOOR + 12.2, z: z + 1.4 };
  if (flip > 0) {
    // A lattice tower and a wheel of twelve blades, facing the front.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      w.b.add(flat, bar([hub.x + sx * 3.4, FLOOR, z + sz * 2.4], [hub.x + sx * 0.7, hub.y - 0.6, z + sz * 0.6], 0.5), undefined, C.iron);
      w.b.add(flat, bar([hub.x + sx * 2.5, FLOOR + 3.4, z + sz * 1.8], [hub.x - sz * 2.5, FLOOR + 3.4, z + sx * 1.8], 0.3), undefined, C.ironMid);
      w.b.add(flat, bar([hub.x + sx * 1.6, FLOOR + 7.2, z + sz * 1.15], [hub.x - sz * 1.6, FLOOR + 7.2, z + sx * 1.15], 0.3), undefined, C.ironMid);
    }
    w.b.box(flat, 1.6, 1.4, 3.6, { x: hub.x, y: hub.y - 0.7, z: z + 0.4 }, C.iron);
    // The tail.
    w.b.add(flat, bar([hub.x, hub.y, z - 1], [hub.x, hub.y + 0.4, z - 5.4], 0.3), undefined, C.iron);
    w.b.add(flat, new THREE.BoxGeometry(0.25, 3, 3.2), { x: hub.x, y: hub.y + 0.6, z: z - 6.4 }, C.roof);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      m.add(flat, new THREE.BoxGeometry(1.9, 5.2, 0.2).rotateY(0.45).translate(0, 4.9, 0).rotateZ(a), undefined, i % 2 ? C.cream : C.enamel);
    }
    m.add(flat, new THREE.TorusGeometry(7.3, 0.2, 4, 24), undefined, C.iron);
    m.add(flat, new THREE.TorusGeometry(2.5, 0.2, 4, 16), undefined, C.iron);
    m.add(brass, new THREE.CylinderGeometry(0.8, 0.8, 1, 8).rotateX(Math.PI / 2));
    w.roofs.box(hub.x, z, 3.6, 2.6, FLOOR + 8);
  } else {
    // A steam dynamo: a spoked flywheel turning beside a boiler, and a spark tower with a brass ball.
    hub.y = FLOOR + 5.2; hub.z = z + 0.6;
    w.tank(11.5 * flip, z - 0.6, FLOOR, 2.4, 6.5);
    w.box(2, 4.4, 2.6, hub.x - 2.2 * flip, hub.z - 0.2, FLOOR, C.iron);
    m.add(flat, new THREE.TorusGeometry(4.3, 0.6, 5, 16), undefined, C.iron);
    for (let i = 0; i < 6; i++) m.add(flat, bar([0, 0, 0], [Math.cos((i / 6) * TAU) * 4.2, Math.sin((i / 6) * TAU) * 4.2, 0], 0.4), undefined, C.ironMid);
    m.add(brass, new THREE.CylinderGeometry(1, 1, 1.4, 8).rotateX(Math.PI / 2));
    const tx = 14.2 * flip;
    w.b.cylinder(flat, 1.1, 9.6, { x: tx, y: FLOOR, z: z + 2 }, { top: 0.4, sides: 6, color: C.iron });
    for (const y of [3, 5.4, 7.6]) w.b.cylinder(flat, 1.5 - y * 0.09, 0.4, { x: tx, y: FLOOR + y, z: z + 2 }, { sides: 8, color: C.creamDark });
    w.b.add(brass, new THREE.IcosahedronGeometry(1.5, 1), { x: tx, y: FLOOR + 10.8, z: z + 2 });
    w.b.add(glow, new THREE.OctahedronGeometry(0.7), { x: tx, y: FLOOR + 13, z: z + 2 }, lit);
    w.roofs.box(hub.x, hub.z, 4.6, 1, FLOOR + 9.6);
  }
  const wheel = m.build('wheel');
  mill.add(wheel);
  mill.name = 'mill';
  mill.position.set(hub.x, hub.y, hub.z + (flip > 0 ? 2.5 : 1.6));
  return mill;
}

// ── Blank ───────────────────────────────────────────────────────────────────────────────────────

function blank(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[]): THREE.Object3D {
  const b = new Builder(), gp = ground(p, rng);
  b.add(flat, gp.geometry);
  const canyon = tunnelMaterial(flat, belts, { openTop: true, width: 12.4, inside: C.canyon });
  const rocks: (readonly [number, number, number])[] = [];
  const put = (x: number, z: number, r: number, tiers: number, seed: number, o: Parameters<typeof mesa>[7] = {}): void => { mesa(b, canyon, x, z, r, tiers, seed, { ...o, belts }); rocks.push([x, z, r]); };
  if (variant === 1) put(-2, 1.5, 17, 3, 11, { squash: 0.8, rise: 2.6 });
  else if (variant === 2) { put(-11, -7, 10, 3, 23); put(11, 10, 8.4, 2, 29); put(-6, 15, 4.4, 2, 31); }
  else if (variant === 3) { put(5, -9, 12, 2, 37, { squash: 0.6, turn: 0.5, rise: 2.6 }); put(-10, 12, 7, 3, 41); }
  else if (variant === 4) { put(8, 3, 10.5, 4, 53, { rise: 2.6 }); put(-13, 4, 4.6, 2, 59); }
  stones(b, p, rng, variant === 0 ? 9 : 5, (x, z) => rocks.every(([rx, rz, r]) => Math.hypot(x - rx, z - rz) > r + 1.5), belts);
  if (variant === 0 && beltDistance(belts, -6, 4) > 12) {
    // A claim stake and a bleached sign nobody reads any more.
    b.add(flat, bar([-6, TOP - 0.2, 4], [-5.6, TOP + 6, 4], 0.7), undefined, C.timberDark);
    b.box(flat, 5.4, 2.6, 0.5, { x: -5.6, y: TOP + 3.6, z: 4.3, yaw: 0.25 }, C.creamDark);
    b.box(flat, 0.4, 1.6, 0.4, { x: -9.8, y: TOP - 0.2, z: 7.4 }, C.timber);
    b.box(flat, 0.4, 1.6, 0.4, { x: -1.6, y: TOP - 0.2, z: 8.6 }, C.timber);
  }
  if (variant === 4 && beltDistance(belts, -13, -12) > 10) {
    // A dead tree.
    b.add(flat, bar([-13, TOP - 0.2, -12], [-12.4, TOP + 5, -12.4], 0.8), undefined, C.timberDark);
    b.add(flat, bar([-12.5, TOP + 3.4, -12.3], [-9.6, TOP + 6.4, -11], 0.45), undefined, C.timberDark);
    b.add(flat, bar([-12.5, TOP + 4.4, -12.4], [-14.6, TOP + 7.4, -13.6], 0.4), undefined, C.timberDark);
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
    for (let s = 3.4 + oreRng() * 3; s < t.path.length - 5; s += 6 + oreRng() * 5) {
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
  const canyon = tunnelMaterial(flat, belts, { openTop: true, width: 12.4, inside: C.canyon });
  for (let i = 0; i < n; i++) {
    const x = yard.x + 6 + (i - (n - 1) / 2) * 7, z = yard.z - 20.5 + Math.abs(i - (n - 1) / 2) * 1.4;
    if (beltDistance(belts, x, z) < 8) continue;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(flat, bar([x + sx * 2.5, TOP - 0.2, z + sz * 2.5], [x + sx * 0.5, TOP + 10, z + sz * 0.5], 0.5), undefined, C.timber);
    for (const y of [3.2, 6.4]) { const k = 2.5 - (y / 10.2) * 2; for (const sx of [-1, 1]) { b.add(flat, bar([x + sx * k, TOP + y, z - k], [x + sx * k, TOP + y, z + k], 0.3), undefined, C.timberDark); b.add(flat, bar([x - k, TOP + y, z + sx * k], [x + k, TOP + y, z + sx * k], 0.3), undefined, C.timberDark); } }
    b.box(flat, 1.8, 0.6, 1.8, { x, y: TOP + 10, z }, C.iron);
    b.add(brass, new THREE.OctahedronGeometry(0.7), { x, y: TOP + 11.4, z });
  }
  mesa(b, canyon, yard.x + 23, yard.z - 11.5, 4.2, 2, 300 + n, { rise: 1.8, belts });
  stones(b, p, rng, 6, (x, z) => Math.hypot(x - pit.x, z - pit.z) > 21 && p.mineSlots.every(s => Math.hypot(x - s.x, z - s.z) > 13) && tracks.every(t => pathDistance(t.path, x, z, 2) > 7) && Math.hypot(x - yard.x - 6, z - yard.z + 20.5) > 12 && Math.hypot(x - yard.x - 23, z - yard.z + 11.5) > 7, belts);
  return b.build(p.kind);
}

export function buildPiece(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  if (p.kind === 'blank') return blank(p, variant, rng, belts);
  if (p.mineSlots.length > 0) return mine(p, rng, belts);
  return works(p, variant, rng, belts, filled);
}

