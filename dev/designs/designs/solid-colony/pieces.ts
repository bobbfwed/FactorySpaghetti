// Regolith Colony: the board pieces. A lunar base, built as real as a board piece allows: cratered
// regolith, white and foil-wrapped pressure hulls with regolith heaped against them, domes, solar
// wings, masts. Belts go THROUGH the buildings in tunnels: a hooded portal with a lit rim where each
// belt enters and leaves (lit in the belt's colour), and a ribbon of light in that colour laid over
// the roofs above the hidden belt, so its way can be followed.

import * as THREE from 'three';
import { Builder, beltCrossings, beltDistance, hexGround, sweepBelt, tunnelMaterial, type Crossing } from '../../lib/solid';
import { clamp, edgeFrame, edgeSymmetricNoise, fbm, makeRng, poissonPoints, portDistance, smoothstep } from '../../lib/noise';
import type { Material, P2, PieceBelt, PieceInfo, Seat } from '../../lib/types';
import { GREEN, Roofs, TAU, TOP, bar, boltShape, cutRect, keepClear, lay, lid, moved, ngon, outside, pathBelt, pathDistance, pipe, plusShape, recipeSymbols, rectShape, roofRibbon, stackedSquares, stubPath, symbolShape, walls } from '../_shared-C/kit';
import { C, SURFACE, TROUGH, facets, foil, lamp, paint, regolith, solar, stubMaterial } from './materials';

/** The roof of every building's ground floor: belts pass below it. */
export const ROOF = 12.4;
const WALL_TOP = 11.6;
/** The tunnel a belt gets: clear width, and height above the belt's underside. */
const TUNNEL = { width: 11.2, height: 8.4 };

/** No picture on a shape: the panel texture's corner is plain. */
function plain<T extends THREE.BufferGeometry>(g: T): T {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, 0, 0);
  return g;
}
/** Flat faces instead of smooth ones. */
function faceted(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const f = g.index ? g.toNonIndexed() : g;
  f.computeVertexNormals();
  return f;
}
/** Local +x along (dx, dz). */
const yawOf = (dx: number, dz: number): number => Math.atan2(-dz, dx);

// ── Ground ──────────────────────────────────────────────────────────────────────────────────────

interface Crater { readonly x: number; readonly z: number; readonly r: number; readonly turn: number }
interface GroundPlan {
  /** Height at a place and how light the ground is there (about 0.3 to 0.75). */
  readonly height: (x: number, z: number) => number;
  readonly geometry: THREE.BufferGeometry;
}

const LIGHT = new THREE.Color('#b4b3b0'), DARK = new THREE.Color('#76777c'), DUST = new THREE.Color('#9a958d');

/**
 * Cratered regolith. `flat`: paths the ground stays level under (belts, stubs, tracks). `keep`: where
 * craters may be. `heap`: extra height (regolith heaped against a building, a mine's rim). `shade`: a
 * change of lightness (spoil, scorched pads).
 */
function ground(p: PieceInfo, rng: () => number, o: {
  belts: readonly PieceBelt[]; flat?: readonly PieceBelt[]; keep?: (x: number, z: number, r: number) => boolean; craters?: number; big?: number;
  heap?: (x: number, z: number) => number; shade?: (x: number, z: number) => number; step?: number; roll?: number; hole?: (x: number, z: number) => number | null;
}): GroundPlan {
  const tone = edgeSymmetricNoise(p, { size: 22, seed: Math.floor(rng() * 1e6), octaves: 4 });
  const patch = edgeSymmetricNoise(p, { size: 7, seed: Math.floor(rng() * 1e6), octaves: 2, edgeSeed: 99 });
  const roll = fbm(26, Math.floor(rng() * 1e6), 3);
  const craters: Crater[] = [];
  const far = (x: number, z: number, r: number): boolean => edgeFrame(p, x, z).d > r * 1.7 + 3 && portDistance(p, x, z) > r + 7 && (o.keep?.(x, z, r) ?? true);
  if (o.big) {
    for (let i = 0; i < 40 && craters.length === 0; i++) { const x = (rng() - 0.5) * 22, z = (rng() - 0.5) * 22; if (far(x, z, o.big)) craters.push({ x, z, r: o.big, turn: rng() * TAU }); }
  }
  for (const q of poissonPoints(p, rng, 12, { margin: 8, max: o.craters ?? 4 })) {
    let r = 2.6 + rng() * rng() * 6.5;
    const turn = rng() * TAU;
    while (r > 2.2 && !(far(q.x, q.z, r) && craters.every(c => Math.hypot(c.x - q.x, c.z - q.z) > (c.r + r) * 1.25))) r -= 0.9;
    if (r > 2.2) craters.push({ x: q.x, z: q.z, r, turn });
  }
  // How far the ground may leave the level: 0 under belts and conveyors. Worked out on a 1 mm grid, once.
  const grid = new Map<number, number>();
  const node = (i: number, j: number): number => {
    const k = (i + 200) * 1000 + j + 200;
    let w = grid.get(k);
    if (w === undefined) {
      w = 1;
      if (o.belts.length) w = smoothstep(5.4, 10, beltDistance(o.belts, i, j));
      for (const f of o.flat ?? []) w = Math.min(w, smoothstep(5.4, 9, pathDistance(f, i, j, 2)));
      grid.set(k, w);
    }
    return w;
  };
  const level = (x: number, z: number): number => {
    if (!o.belts.length && !o.flat?.length) return 1;
    const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j;
    return (node(i, j) * (1 - u) + node(i + 1, j) * u) * (1 - v) + (node(i, j + 1) * (1 - u) + node(i + 1, j + 1) * u) * v;
  };
  const bowl = (c: Crater, x: number, z: number): { h: number; light: number } => {
    const t = Math.hypot(x - c.x, z - c.z) / c.r;
    if (t > 2.7) return { h: 0, light: 0 };
    const depth = Math.min(2.5, c.r * 0.3), rim = depth * (c.r > 10 ? 0.62 : 0.42) * Math.exp(-(((t - 1) / 0.28) ** 2));
    const a = Math.atan2(z - c.z, x - c.x) + c.turn, ray = Math.max(0, Math.sin(a * 5) * Math.sin(a * 3 + 1)) ** 2;
    return {
      h: (t < 1 ? -depth * (1 - t * t) : 0) + rim,
      light: (t < 0.95 ? -0.22 * (1 - t) - 0.06 : 0) + 0.2 * Math.exp(-(((t - 1.05) / 0.2) ** 2)) + (t > 1 ? 0.22 * ray * (1 - (t - 1) / 1.7) : 0),
    };
  };
  const heights = new Map<string, number>();
  const height = (x: number, z: number): number => {
    const key = `${x.toFixed(2)},${z.toFixed(2)}`, known = heights.get(key);
    if (known !== undefined) return known;
    const h = height0(x, z);
    heights.set(key, h);
    return h;
  };
  const height0 = (x: number, z: number): number => {
    const hole = o.hole?.(x, z);
    if (hole !== null && hole !== undefined) return hole;
    const w = level(x, z);
    let h = (roll(x, z) - 0.5) * (o.roll ?? 0.9);
    for (const c of craters) h += bowl(c, x, z).h;
    return TOP + (h + (o.heap?.(x, z) ?? 0)) * w;
  };
  const col = new THREE.Color();
  const geometry = hexGround(p, {
    height, step: o.step ?? 2.1, band: 6,
    color: (x, z, _y, slope) => {
      let v = 0.5 + (tone(x, z) - 0.5) * 0.9 + (patch(x, z) - 0.5) * 0.3;
      const fade = smoothstep(0, 5, edgeFrame(p, x, z).d);
      let extra = o.shade?.(x, z) ?? 0;
      for (const c of craters) extra += bowl(c, x, z).light;
      v += (extra - slope * 0.5) * fade;
      col.copy(DARK).lerp(LIGHT, clamp(v, -0.5, 1.4));
      return col.lerp(DUST, 0.25 * patch(z, x));
    },
  });
  // The height the piece really has there (hexGround holds the rim at 3).
  const real = (x: number, z: number): number => { const w = smoothstep(0, 6, edgeFrame(p, x, z).d); return w <= 0 ? TOP : TOP + (height(x, z) - TOP) * w; };
  return { height: real, geometry };
}

/** Stones lying about, clear of belts and connection points. */
function rocks(b: Builder, p: PieceInfo, rng: () => number, g: GroundPlan, belts: readonly PieceBelt[], n: number, ok: (x: number, z: number, r: number) => boolean = () => true, size = 1): void {
  const pts = poissonPoints(p, rng, 6, { margin: 5, max: n * 4, ok: (x, z) => portDistance(p, x, z) > 8 });
  let put = 0;
  for (const q of pts) {
    const r = (0.7 + rng() * rng() * 2.2) * size, turn = rng() * TAU, squash = 0.55 + rng() * 0.3, tone = rng();
    if (put >= n || beltDistance(belts, q.x, q.z) < 6.5 + r || !ok(q.x, q.z, r)) continue;
    put++;
    const s = new THREE.DodecahedronGeometry(r, 0);
    const a = s.getAttribute('position') as THREE.BufferAttribute, j = makeRng(Math.floor(tone * 1e6));
    for (let i = 0; i < a.count; i++) a.setXYZ(i, a.getX(i) * (0.8 + j() * 0.4), a.getY(i) * squash, a.getZ(i) * (0.8 + j() * 0.4));
    b.add(facets, faceted(s), { x: q.x, y: g.height(q.x, q.z) + r * squash * 0.45, z: q.z, yaw: turn }, new THREE.Color('#8f9094').lerp(new THREE.Color('#c4c3bf'), tone));
  }
}

// ── Conveyors, sockets, hoods ───────────────────────────────────────────────────────────────────

/** A fixed conveyor of the base along a path: light rails, white arrow heads that point along it. `phase`: where along it the first arrow head lies. */
function conveyor(b: Builder, path: PieceBelt, phase = 0): void {
  b.add(stubMaterial, sweepBelt({ ...path, chainStart: 6 - phase } as PieceBelt, TROUGH, { closed: false }));
}

const PAD = '#bfbdb8';
/** The two lit posts that stand at every place a belt can join, and the threshold between them. */
function socket(b: Builder, x: number, z: number, nx: number, nz: number, lit: string = C.cold): void {
  const yaw = Math.atan2(nx, nz);
  // A sill between them, hardly lighter than the ground.
  b.add(regolith, new THREE.BoxGeometry(9, 0.16, 1.5).translate(0, 0.08, 0), { x: x - nx * 0.75, y: TOP - 0.04, z: z - nz * 0.75, yaw }, PAD);
  for (const s of [-1, 1]) {
    const px = x - nx * 1.1 + nz * 5.6 * s, pz = z - nz * 1.1 - nx * 5.6 * s;
    b.box(paint, 0.8, 1.25, 1.1, { x: px, y: TOP, z: pz, yaw }, C.grey);
    b.box(lamp, 0.84, 0.3, 1.14, { x: px, y: TOP + 1.25, z: pz, yaw }, lit);
  }
}

/** The cross-section of a tunnel hood: an arch with a wall thickness, as a closed outline. */
function arch(w: number, h: number, t: number, r = 2.4): [number, number][] {
  const out: [number, number][] = [], W = w + t, H = h + t, R = r + t;
  out.push([-W, 0]);
  for (let i = 0; i <= 4; i++) { const a = Math.PI - (i / 4) * (Math.PI / 2); out.push([-W + R + R * Math.cos(a), H - R + R * Math.sin(a)]); }
  for (let i = 0; i <= 4; i++) { const a = Math.PI / 2 - (i / 4) * (Math.PI / 2); out.push([W - R + R * Math.cos(a), H - R + R * Math.sin(a)]); }
  out.push([W, 0], [w, 0]);
  for (let i = 0; i <= 4; i++) { const a = (i / 4) * (Math.PI / 2); out.push([w - r + r * Math.cos(a), h - r + r * Math.sin(a)]); }
  for (let i = 0; i <= 4; i++) { const a = Math.PI / 2 + (i / 4) * (Math.PI / 2); out.push([-w + r + r * Math.cos(a), h - r + r * Math.sin(a)]); }
  out.push([-w, 0]);
  return out;
}

/** A hood where a path goes through a wall at distance s: it stands `out` mm proud, its rim lit in `color`. */
function hood(b: Builder, path: PieceBelt, s: number, entering: boolean, color: string, o: { w?: number; h?: number; out?: number; into?: number; hull?: string } = {}): void {
  const w = o.w ?? TUNNEL.width / 2, h = o.h ?? TUNNEL.height, out = o.out ?? 2.2, dir = entering ? -1 : 1;
  const a = clamp(s + dir * out, path.s0, path.s1), inner = clamp(s - dir * (o.into ?? 2.6), path.s0, path.s1);
  b.add(paint, plain(sweepBelt(path, arch(w, h, 0.5), { s0: Math.min(a, inner), s1: Math.max(a, inner), caps: true, step: 1.2 })), undefined, o.hull ?? C.grey);
  const rim = clamp(a + dir * 0.12, path.s0 - 0.3, path.s1 + 0.3);
  b.add(lamp, sweepBelt(path, arch(w + 0.1, h + 0.1, 0.42), { s0: Math.min(a - dir * 0.5, rim), s1: Math.max(a - dir * 0.5, rim), caps: true, step: 2 }), undefined, color);
}

/** A tube all the way along a belt from where it goes into a hull to where it comes out, a rim lit in `color` at each mouth. */
function tube(b: Builder, belt: PieceBelt, s0: number, s1: number, color: string): void {
  const w = TUNNEL.width / 2, h = TUNNEL.height, a = clamp(s0 - 2.2, belt.s0, belt.s1), e = clamp(s1 + 2.2, belt.s0, belt.s1);
  b.add(paint, plain(sweepBelt(belt, arch(w, h, 0.5), { s0: a, s1: e, caps: true, step: 2.2 })), undefined, C.shell);
  b.add(lamp, sweepBelt(belt, arch(w + 0.1, h + 0.1, 0.42), { s0: a - 0.12, s1: a + 0.5, caps: true, step: 2 }), undefined, color);
  b.add(lamp, sweepBelt(belt, arch(w + 0.1, h + 0.1, 0.42), { s0: e - 0.5, s1: e + 0.12, caps: true, step: 2 }), undefined, color);
}

// ── Signs ───────────────────────────────────────────────────────────────────────────────────────

/** Where a meeple stands by a building, and where the signs lie. */
export const MEEPLE: P2 = { x: 0, z: 19.6 };
const SIGN = { inX: -27.3, inZ: -3.4, outX: 27.4, outZ: -1.8, boltZ: -11.9, plusX: 27.6, plusZ: -11.5 };
/** The board of power bolts: its middle and width. */
const boltBoard = (n: number): { x: number; w: number } => { const w = n * 3.7 + 1.4; return { x: 33 - w / 2, w }; };

/** A sign lying on the ground: a white board in a dark frame. Returns where its face is. */
function board(b: Builder, x: number, z: number, w: number, d: number, face: string = C.white): number {
  b.add(paint, plain(lay(rectShape(w + 1.1, d + 1.1, 1.3), 0.45)), { x, y: TOP - 0.05, z }, C.dark);
  b.add(paint, plain(lay(rectShape(w, d, 0.9), 0.3)), { x, y: TOP + 0.3, z }, face);
  return TOP + 0.6;
}
const symbol = (b: Builder, m: Material, x: number, y: number, z: number, size: number): Builder => b.add(lamp, lay(symbolShape(m, size), 0.14), { x, y, z }, GREEN[m]);

/** The symbols of a building: what goes in (west), what comes out and the power it takes (east); a Power Plant's bolt and plus. */
function signs(b: Builder, p: PieceInfo): void {
  const ins = recipeSymbols(p), { inX: x, inZ: z } = SIGN;
  if (ins.length) {
    const y = board(b, x, z, 11.4, ins.length === 3 ? 11.8 : 7.6);
    if (ins.length === 1) symbol(b, ins[0]!, x, y, z, 6.6);
    else if (ins.length === 2) { symbol(b, ins[0]!, x - 2.7, y, z, 5.1); symbol(b, ins[1]!, x + 2.8, y, z, 5.1); }
    else { symbol(b, ins[0]!, x, y, z - 2.9, 5.3); symbol(b, ins[1]!, x - 2.8, y, z + 2.8, 5); symbol(b, ins[2]!, x + 2.8, y, z + 2.8, 5); }
  }
  if (p.recipe) {
    const y = board(b, SIGN.outX, SIGN.outZ, 8.6, 8.6);
    symbol(b, p.recipe.product, SIGN.outX, y, SIGN.outZ, p.recipe.product === 'tesseract' ? 7.6 : 6.6);
    const bolts = boltBoard(p.power), yb = board(b, bolts.x, SIGN.boltZ, bolts.w, 7.4, C.sign);
    for (let i = 0; i < p.power; i++) b.add(lamp, lay(boltShape(6.4), 0.14), { x: bolts.x + (i - (p.power - 1) / 2) * 3.7, y: yb, z: SIGN.boltZ }, C.power);
  } else {
    // Twice, on both sides of the solar wing: whichever way the table is turned, the wing hides one at most.
    for (const at of [SIGN.plusZ, -SIGN.plusZ]) {
      const y = board(b, SIGN.plusX, at, 10.6, 9.4, C.sign);
      b.add(lamp, lay(boltShape(7.6), 0.14), { x: SIGN.plusX - 1.8, y, z: at }, C.power);
      b.add(lamp, lay(plusShape(3.4, 0.95), 0.14), { x: SIGN.plusX + 2.8, y, z: at - 1.5 }, C.light);
    }
  }
}

// ── Building blocks ─────────────────────────────────────────────────────────────────────────────

/** Adds shapes and remembers how high they reach. */
class Works {
  constructor(readonly b: Builder, readonly roofs: Roofs) {}
  box(w: number, h: number, d: number, x: number, z: number, y = ROOF, color: string = C.white, yaw = 0, m: THREE.Material = paint): this {
    this.b.box(m, w, h, d, { x, y, z, yaw }, m === paint || m === facets || m === lamp ? color : undefined);
    this.roofs.box(x, z, w / 2, d / 2, y + h, yaw);
    return this;
  }
  drum(r: number, h: number, x: number, z: number, y = ROOF, color: string = C.white, o: { top?: number; sides?: number; m?: THREE.Material } = {}): this {
    const m = o.m ?? paint;
    this.b.cylinder(m, r, h, { x, y, z }, { top: o.top ?? r, sides: o.sides ?? 20, ...(m === foil || m === solar ? {} : { color }) });
    this.roofs.cyl(x, z, r, y + h, o.top ?? r, y);
    return this;
  }
  /** Part of a ball: radius r, its middle `sunk` mm below y. */
  dome(r: number, sunk: number, x: number, z: number, y = ROOF, color: string = C.white, o: { m?: THREE.Material; w?: number; h?: number } = {}): this {
    const m = o.m ?? facets, cap = Math.acos(clamp(sunk / r, -1, 1));
    const g = new THREE.SphereGeometry(r, o.w ?? 14, o.h ?? 5, 0, TAU, 0, cap).translate(0, -sunk, 0);
    this.b.add(m, m === facets ? faceted(g) : g, { x, y, z }, m === foil ? undefined : color);
    this.roofs.ball(x, z, r, y - sunk);
    return this;
  }
  /** A lying hull from a to b with rounded ends, its axis `up` above y. */
  can(a: P2, c: P2, r: number, up: number, y = ROOF, color: string = C.white, m: THREE.Material = paint): this {
    const l = Math.hypot(c.x - a.x, c.z - a.z), at = { x: (a.x + c.x) / 2, y: y + up, z: (a.z + c.z) / 2, yaw: yawOf(c.x - a.x, c.z - a.z) };
    const tint = m === foil ? undefined : color;
    this.b.add(m, new THREE.CylinderGeometry(r, r, l, 16, 1, true).rotateZ(Math.PI / 2), at, tint);
    for (const s of [-1, 1]) this.b.add(m, new THREE.SphereGeometry(r, 16, 6, 0, TAU, 0, Math.PI / 2).scale(1, 0.55, 1).rotateZ(-s * Math.PI / 2).translate((s * l) / 2, 0, 0), at, tint);
    this.roofs.barrel(a, c, r, y + up);
    return this;
  }
}

/** A Control Module bay: a collar round a socket with its contacts, ringed with light; cold while it is empty. */
export function bay(b: Builder, x: number, y: number, z: number, taken: boolean): void {
  b.add(paint, plain(new THREE.CylinderGeometry(3.3, 3.75, 1.1, 24).translate(0, 0.55, 0)), { x, y, z }, C.shell);
  b.add(paint, plain(new THREE.CircleGeometry(2.75, 24).rotateX(-Math.PI / 2)), { x, y: y + 1.12, z }, C.steel);
  b.add(lamp, new THREE.RingGeometry(2.6, 2.95, 28).rotateX(-Math.PI / 2), { x, y: y + 1.13, z }, taken ? C.warm : C.cold);
  if (!taken) b.add(paint, plain(new THREE.CircleGeometry(1.5, 16).rotateX(-Math.PI / 2)), { x, y: y + 1.14, z }, C.dark);
}

/** A row of windows along the walls of a ground plan, left out where belts and stubs go through. */
function windows(b: Builder, plan: readonly P2[], y: number, clear: (x: number, z: number) => boolean, lit: boolean, gap = 4.4, size: readonly [number, number] = [2.7, 2.1]): void {
  for (let i = 0; i < plan.length; i++) {
    const a = plan[i]!, c = plan[(i + 1) % plan.length]!, l = Math.hypot(c.x - a.x, c.z - a.z), n = Math.floor((l - 1.2) / gap);
    if (n < 1) continue;
    const ux = (c.x - a.x) / l, uz = (c.z - a.z) / l;
    // Outwards: away from the plan's middle.
    const mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2, s = outside(plan, mx - uz, mz + ux) > 0 ? 1 : -1, nx = -uz * s, nz = ux * s;
    for (let k = 0; k < n; k++) {
      const t = l / 2 + (k - (n - 1) / 2) * gap, x = a.x + ux * t, z = a.z + uz * t;
      if (!clear(x, z)) continue;
      const on = lit ? (i * 7 + k * 3) % 5 !== 0 : (i * 5 + k * 3) % 4 === 0;
      b.box(on ? lamp : paint, size[0], size[1], 0.4, { x: x + nx * 0.05, y, z: z + nz * 0.05, yaw: Math.atan2(nx, nz) }, on ? ((i + k) % 4 === 0 ? C.light : C.warm) : C.glassOff);
    }
  }
}

/** A mast with a lamp on top. */
function mast(w: Works, x: number, z: number, h: number, y = ROOF, color: string = C.red): void {
  w.b.add(paint, plain(new THREE.CylinderGeometry(0.16, 0.28, h, 6).translate(0, h / 2, 0)), { x, y, z }, C.grey);
  w.b.add(lamp, new THREE.SphereGeometry(0.5, 8, 6), { x, y: y + h + 0.3, z }, color);
}

/** A dish on a short post, looking up and along `yaw`. */
function dish(w: Works, x: number, z: number, r: number, y = ROOF, yaw = 0): void {
  w.b.add(paint, plain(new THREE.CylinderGeometry(0.3, 0.4, 2, 6).translate(0, 1, 0)), { x, y, z }, C.grey);
  const g = new THREE.LatheGeometry([new THREE.Vector2(0.1, 0), new THREE.Vector2(r * 0.55, r * 0.1), new THREE.Vector2(r * 0.9, r * 0.32), new THREE.Vector2(r, r * 0.5)], 14);
  g.rotateX(0.75).rotateY(yaw).translate(0, 2.1, 0);
  w.b.add(dishMaterial, plain(g), { x, y, z }, C.white);
  w.b.add(paint, plain(bar([0, 2.1, 0], [Math.sin(yaw) * r * 0.75, 2.1 + r * 0.95, Math.cos(yaw) * r * 0.75], 0.22)), { x, y, z }, C.steel);
}
const dishMaterial = new THREE.MeshStandardMaterial({ name: 'dish', vertexColors: true, roughness: 0.5, side: THREE.DoubleSide });

/** A tilted solar panel on a post: w along its yaw, d across. */
function panel(w: Works, x: number, z: number, y: number, width: number, depth: number, yaw: number, tilt: number, post = true): void {
  const g = new THREE.BoxGeometry(width, 0.45, depth).rotateX(tilt).rotateY(yaw);
  w.b.add(solar, g, { x, y, z });
  if (post) w.b.add(paint, plain(new THREE.CylinderGeometry(0.3, 0.3, 1.6, 6).translate(0, -0.9, 0)), { x, y, z }, C.grey);
  w.roofs.box(x, z, width / 2, depth / 2, y + Math.abs(Math.sin(tilt)) * depth * 0.5 + 0.3, yaw);
}

/** The rotating nested cube of a Tesseract Factory: its own group, so it can turn. */
export const tessFrame = new THREE.MeshStandardMaterial({ name: 'tessFrame', color: '#134a1c', emissive: '#1b7a33', emissiveIntensity: 0.55, metalness: 0.35, roughness: 0.3 });
export const tessCore = new THREE.MeshStandardMaterial({ name: 'tessCore', color: GREEN.tesseract, emissive: '#2ecf5c', emissiveIntensity: 0.5, metalness: 0.2, roughness: 0.25 });
export function tesseract(size: number, t = 0.07, corner = true): THREE.Group {
  const g = new THREE.Group(), frame = new Builder(), core = new Builder(), h = size / 2, k = h * 0.5, w = size * t;
  const corners = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => [x, y, z] as const)));
  for (const a of corners) for (const c of corners) {
    const diff = (a[0] !== c[0] ? 1 : 0) + (a[1] !== c[1] ? 1 : 0) + (a[2] !== c[2] ? 1 : 0);
    if (diff !== 1 || a > c) continue;
    frame.add(tessFrame, bar([a[0] * h, a[1] * h, a[2] * h], [c[0] * h, c[1] * h, c[2] * h], w));
    core.add(tessCore, bar([a[0] * k, a[1] * k, a[2] * k], [c[0] * k, c[1] * k, c[2] * k], w * 0.8));
  }
  for (const a of corners) {
    frame.add(tessFrame, bar([a[0] * h, a[1] * h, a[2] * h], [a[0] * k, a[1] * k, a[2] * k], w * 0.55));
    frame.add(tessFrame, new THREE.BoxGeometry(w * 1.7, w * 1.7, w * 1.7), { x: a[0] * h, y: a[1] * h, z: a[2] * h });
  }
  core.add(tessCore, new THREE.BoxGeometry(k * 1.3, k * 1.3, k * 1.3));
  const made = frame.build('tesseract'), inner = core.build('spinIn');
  made.add(inner);
  // Standing on a corner, as the four-point star does.
  if (corner) made.rotation.set(Math.atan(Math.SQRT1_2), 0, Math.PI / 4);
  g.add(made);
  g.name = 'spin';
  return g;
}

// ── Buildings ───────────────────────────────────────────────────────────────────────────────────
// Each kind has its own ground plan, height and places for its three Control Modules:
//   Plate Factory      a low vaulted rolling hall, the bays in a row on its ridge, a mill stand at one end;
//   Sphere Factory     one great dome straight from the ground, the bays as three turrets round its skirt;
//   Tesseract Factory  three stepped levels under a caged, turning nested cube, the bays at three heights;
//   Power Plant        a small dark drum under broad solar wings, the bays in a triangle round the mast.

const VAULT = 2.6, DOME = { r: 15.5, cy: TOP + 0.5 }, L2 = ROOF + 5.4, L3 = L2 + 6;
const ring = (n: number, r: number, start: number): P2[] => Array.from({ length: n }, (_, i) => ({ x: r * Math.cos(start + (i / n) * TAU), z: r * Math.sin(start + (i / n) * TAU) }));

/** The ground plan of each kind: where its walls stand and belts go in and out. */
export const groundPlan = (p: PieceInfo): P2[] => {
  switch (p.kind) {
    case 'plateFact': return moved(cutRect(14.5, 10.5, 3, 3), 0, 3.5);
    case 'sphereFact': return ngon(24, 15.45);
    case 'tesseractFact': return cutRect(19.5, 16.5, 6.5);
    default: return ngon(16, 11.8, { turn: Math.PI / 16 });
  }
};

/** Where the three Control Modules go, the first to be filled first: [x, z, height of the bay's rim]. */
const BAYS: Readonly<Record<string, readonly (readonly [number, number, number])[]>> = {
  plateFact: [[-9.8, 3.5, ROOF + VAULT + 1.1], [0, 3.5, ROOF + VAULT + 1.1], [9.8, 3.5, ROOF + VAULT + 1.1]],
  sphereFact: ring(3, 11.5, Math.PI / 2).map(q => [q.x, q.z, 15.6] as const),
  tesseractFact: [[-11.5, 10.5, ROOF + 1.1], [12, 9.8, ROOF + 3.9], [0, 5.2, L2 + 1.1]],
  powerPlant: ring(3, 6.6, Math.PI / 6).map(q => [q.x, q.z, ROOF + 1.1] as const),
};
export const seats = (p: PieceInfo): Seat[] => (BAYS[p.kind] ?? []).map(([x, z, y]) => ({ x, y, z, faces: 'fixed' as const }));

interface Ctx {
  readonly b: Builder; readonly w: Works; readonly roofs: Roofs; readonly belts: readonly PieceBelt[]; readonly on: boolean; readonly variant: number;
  /** Paint, foil and flat-faced paint that open where belts pass: for everything below the roof of the ground floor. */
  readonly wall: THREE.Material; readonly foilCut: THREE.Material; readonly facetCut: THREE.Material;
  /** Clear of belts and of the building's own conveyors: a window may be there. */
  readonly free: (x: number, z: number) => boolean;
}

const grown = (plan: readonly P2[], k: number): P2[] => {
  const cx = plan.reduce((s, q) => s + q.x, 0) / plan.length, cz = plan.reduce((s, q) => s + q.z, 0) / plan.length;
  return plan.map(q => ({ x: cx + (q.x - cx) * k, z: cz + (q.z - cz) * k }));
};

/** The ground floor on a plan: a pad, walls that open for belts, foil at the foot, a dark band of windows, a roof with a safety line. */
function shell(c: Ctx, plan: readonly P2[], o: { hull?: string; roof?: string; rim?: string } = {}): void {
  c.b.add(paint, plain(lid(plan, TOP + 0.06, 1, 1.07)), undefined, C.steel);
  c.b.add(c.wall, walls(plan, TOP - 0.5, WALL_TOP, 1 / 7.2), undefined, o.hull ?? C.white);
  c.b.add(c.wall, plain(walls(grown(plan, 1.006), TOP + 5.2, TOP + 8.1, 1)), undefined, C.dark);
  c.b.add(c.foilCut, walls(grown(plan, 1.012), TOP - 0.5, TOP + 2.2, 1 / 5));
  c.b.add(paint, lid(plan, ROOF, 1 / 8.5, 1.03), undefined, o.roof ?? C.roof);
  c.b.add(paint, plain(walls(grown(plan, 1.03), WALL_TOP, ROOF, 1)), undefined, o.rim ?? C.grey);
  c.b.add(paint, plain(walls(grown(plan, 1.036), WALL_TOP + 0.2, WALL_TOP + 0.62, 1)), undefined, C.safety);
  c.roofs.plan(plan, ROOF);
  windows(c.b, grown(plan, 1.012), TOP + 5.6, c.free, c.on);
}

/** An upper storey on a plan from y0 to y1: walls, a dark band with lit windows, a roof with its rim and safety line. */
function storey(c: Ctx, plan: readonly P2[], y0: number, y1: number, o: { hull?: string; roof?: string; gap?: number } = {}): void {
  c.b.add(paint, walls(plan, y0 - 0.3, y1 - 0.7, 1 / 6), undefined, o.hull ?? C.white);
  c.b.add(paint, plain(walls(grown(plan, 1.008), y0 + 1.5, y0 + 3.7, 1)), undefined, C.dark);
  c.b.add(paint, lid(plan, y1, 1 / 7, 1.04), undefined, o.roof ?? C.roof);
  c.b.add(paint, plain(walls(grown(plan, 1.04), y1 - 0.7, y1, 1)), undefined, C.grey);
  c.b.add(paint, plain(walls(grown(plan, 1.048), y1 - 0.55, y1 - 0.15, 1)), undefined, C.safety);
  c.roofs.plan(plan, y1);
  windows(c.b, grown(plan, 1.016), y0 + 1.75, () => true, c.on, o.gap ?? 3.4, [2.2, 1.7]);
}

/** Plate Factory: a rolling hall. Ore goes in at one end; at the other a mill stand rolls a bright strip of plate down to the conveyor. */
function plateHull(c: Ctx, plan: readonly P2[]): void {
  const zc = 3.5, x0 = -13.6, len = 27.2, flat = 3.7, eave = 8.7;
  shell(c, plan);
  // The vault: a low arch across the hall, flat along the ridge where the bays stand.
  const s = new THREE.Shape();
  s.moveTo(-eave, 0);
  for (let i = 1; i <= 6; i++) { const t = (i / 6) * (Math.PI / 2); s.lineTo(-flat - (eave - flat) * Math.cos(t), VAULT * Math.sin(t)); }
  for (let i = 0; i <= 6; i++) { const t = Math.PI / 2 - (i / 6) * (Math.PI / 2); s.lineTo(flat + (eave - flat) * Math.cos(t), VAULT * Math.sin(t)); }
  s.closePath();
  c.b.add(paint, plain(new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false }).rotateY(Math.PI / 2)), { x: x0, y: ROOF, z: zc }, C.white);
  const top = (x: number, z: number): number => {
    const d = Math.abs(z - zc);
    return x < x0 || x > x0 + len || d > eave ? -Infinity : ROOF + (d <= flat ? VAULT : VAULT * Math.sqrt(Math.max(0, 1 - ((d - flat) / (eave - flat)) ** 2)));
  };
  c.roofs.add(top);
  // Ribs over it, and a strip of light along each side of the ridge.
  const ribs = c.variant === 0 ? [-9, 0, 9] : [-11.2, -6.7, -2.2, 2.3, 6.8, 11.3];
  for (const x of ribs) {
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 16; i++) { const z = zc - eave + (i / 16) * eave * 2; pts.push([x, top(x, z) + 0.05, z]); }
    c.b.add(paint, plain(pipe(pts, c.variant === 0 ? 0.42 : 0.3, { sides: 5 })), undefined, c.variant === 0 ? C.grey : C.mid);
  }
  for (const side of [-1, 1]) c.b.box(c.on ? lamp : paint, len - 3, 0.22, 0.7, { x: 0, y: ROOF + VAULT - 0.05, z: zc + side * (flat + 0.25) }, c.on ? C.warm : C.glassOff);
  if (c.variant === 1) {
    c.w.dome(2.5, -0.4, -11.4, zc - 7.2, ROOF + 0.9, C.white, { m: foil, w: 12, h: 6 });
    mast(c.w, -12.6, zc + 7.6, 5);
  } else mast(c.w, -12.6, zc - 7.4, 5.5);

  // The mill stand over the output: two housings, two rolls, and the strip of plate that runs down to the conveyor.
  const mx = 11.9, mz = 11.4, yr = ROOF + 1.5;
  for (const side of [-1, 1]) {
    c.w.box(3.6, 6.4, 1.5, mx, mz + side * 3.7, yr - 0.6, C.steel);
    c.b.box(paint, 3.7, 0.9, 1.6, { x: mx, y: yr + 5.8, z: mz + side * 3.7 }, C.safety);
    c.b.box(paint, 3.72, 0.3, 1.62, { x: mx, y: yr + 5.1, z: mz + side * 3.7 }, C.white);
  }
  for (const [y, r, tint] of [[yr + 1.5, 1.35, C.mid], [yr + 4.2, 1.35, C.grey]] as const) c.b.add(paint, plain(new THREE.CylinderGeometry(r, r, 6, 14).rotateX(Math.PI / 2)), { x: mx, y, z: mz }, tint);
  const run: (readonly [number, number])[] = [[mx - 0.4, yr + 2.85], [14.6, yr + 2.6], [15.9, yr + 1.4], [16.9, TOP + 9.6], [17.6, TOP + 6], [18.6, TOP + SURFACE + 0.5], [20, TOP + SURFACE + 0.22]];
  const pos: number[] = [];
  for (let i = 1; i < run.length; i++) {
    const [ax, ay] = run[i - 1]!, [bx, by] = run[i]!, za = mz - (mz - 9.1) * ((i - 1) / (run.length - 1)), zb = mz - (mz - 9.1) * (i / (run.length - 1)), h = 2;
    pos.push(ax, ay, za - h, ax, ay, za + h, bx, by, zb + h, ax, ay, za - h, bx, by, zb + h, bx, by, zb - h);
  }
  const strip = new THREE.BufferGeometry();
  strip.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  strip.computeVertexNormals();
  c.b.add(lamp, strip, undefined, GREEN.plate);
  c.roofs.box(mx, mz, 1.8, 4.5, yr + 6.7);
}

/** Sphere Factory: one great dome. Belts go through it in tubes; the bays are three turrets round its skirt. */
function sphereHull(c: Ctx, plan: readonly P2[]): void {
  const { r, cy } = DOME, smooth = c.variant === 1;
  c.b.add(paint, plain(lid(plan, TOP + 0.06, 1, 1.08)), undefined, C.steel);
  const g = new THREE.SphereGeometry(r, smooth ? 32 : 20, smooth ? 12 : 8, 0, TAU, 0, Math.acos((TOP - 0.6 - cy) / r));
  if (smooth) c.b.add(c.wall, plain(g), { y: cy }, C.white);
  else {
    // Flat panes: most white, some a shade greyer, a band of dark glass with lit panes in it.
    const f = g.toNonIndexed(), a = f.getAttribute('position') as THREE.BufferAttribute, tints: number[] = [], lit: number[] = [], rng = makeRng(8), k = new THREE.Color();
    for (let i = 0; i < a.count; i += 3) {
      const lo = Math.min(a.getY(i), a.getY(i + 1), a.getY(i + 2)), hi = Math.max(a.getY(i), a.getY(i + 1), a.getY(i + 2)), band = lo > r * 0.77 && hi < r * 0.93, v = rng();
      k.set(band ? C.dark : v < 0.22 ? C.shell : v < 0.3 ? C.grey : C.white);
      for (let j = 0; j < 3; j++) tints.push(k.r, k.g, k.b);
      if (band && (c.on ? v < 0.8 : v < 0.25)) for (let j = 0; j < 3; j++) lit.push(a.getX(i + j) * 1.003, a.getY(i + j) * 1.003, a.getZ(i + j) * 1.003);
    }
    f.setAttribute('color', new THREE.Float32BufferAttribute(tints, 3));
    f.computeVertexNormals();
    c.b.add(c.facetCut, f, { y: cy });
    if (lit.length) { const l = new THREE.BufferGeometry(); l.setAttribute('position', new THREE.Float32BufferAttribute(lit, 3)); l.computeVertexNormals(); c.b.add(lamp, l, { y: cy }, C.warm); }
  }
  c.roofs.ball(0, 0, r, cy);
  // Foil round its foot, a safety line above it.
  c.b.add(c.foilCut, walls(ngon(24, r + 0.12), TOP - 0.5, TOP + 2.6, 1 / 5));
  c.b.add(c.wall, plain(walls(ngon(24, r + 0.03), TOP + 2.6, TOP + 3.15, 1)), undefined, C.safety);
  if (smooth) {
    // A band of glass, and a ring gantry on struts.
    c.b.add(c.on ? lamp : paint, plain(new THREE.CylinderGeometry(7.75, 9.6, 1.6, 32, 1, true)), { y: cy + 12.2 + 0.8 }, c.on ? C.warm : C.dark);
    c.b.add(paint, plain(new THREE.TorusGeometry(14.6, 0.45, 6, 40).rotateX(Math.PI / 2)), { y: 13.6 }, C.grey);
    for (let i = 0; i < 8; i++) { const t = (i / 8) * TAU + 0.4; c.b.add(paint, plain(bar([Math.cos(t) * 14.6, 13.6, Math.sin(t) * 14.6], [Math.cos(t) * 12.4, 12.4, Math.sin(t) * 12.4], 0.3)), undefined, C.grey); }
    c.roofs.add((x, z) => (Math.abs(Math.hypot(x, z) - 14.6) < 0.5 ? 14.1 : -Infinity));
  }
  // The cap, with its beacon.
  c.w.drum(2.8, 0.9, 0, 0, cy + r - 0.35, C.grey, { sides: 12 });
  c.b.add(c.on ? lamp : paint, plain(new THREE.CylinderGeometry(1.8, 1.8, 0.3, 12)), { y: cy + r + 0.65 }, c.on ? C.warm : C.dark);
  mast(c.w, 2, -1.2, 4.5, cy + r - 0.4);
  // A turret under each bay.
  for (const [x, z, y] of BAYS['sphereFact']!) {
    c.b.add(c.wall, plain(new THREE.CylinderGeometry(3.75, 4.1, y - 1.1 - 6, 20, 1, true).translate(0, (y - 1.1 + 6) / 2, 0)), { x, z }, C.shell);
    c.b.add(paint, plain(new THREE.CylinderGeometry(3.8, 3.8, 0.45, 20, 1, true)), { x, y: y - 1.6, z }, C.safety);
  }
}

/** Tesseract Factory: three stepped levels, a tank and a tower bridged to the top one, pipes, radiators, masts, and the caged cube turning above it all. */
function tesseractHull(c: Ctx, plan: readonly P2[]): THREE.Object3D {
  const f = c.variant === 1 ? -1 : 1, cz2 = -2.5, cz3 = -4.7, pane = c.on ? C.warm : C.glassOff;
  shell(c, plan);
  storey(c, ngon(8, 12.5, { z: cz2, turn: Math.PI / 8 }), ROOF, L2, { hull: C.shell });
  storey(c, c.variant === 0 ? ngon(12, 6.2, { z: cz3, turn: Math.PI / 12 }) : ngon(8, 6.4, { z: cz3, turn: Math.PI / 8 }), L2, L3, { gap: 3 });
  // The crown: a collar, four prongs with a hoop, and the cube turning inside them.
  c.w.drum(4.4, 1.5, 0, cz3, L3, C.grey, { sides: 12, top: 3.7 });
  c.b.add(lamp, new THREE.CylinderGeometry(2.6, 3.1, 0.5, 12).translate(0, 0.25, 0), { y: L3 + 1.5, z: cz3 }, c.on ? '#7dffa6' : '#1d5a30');
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, cs = Math.cos(a), sn = Math.sin(a);
    const pts: [number, number, number][] = [[cs * 4, L3 + 0.8, cz3 + sn * 4], [cs * 6.8, L3 + 4.2, cz3 + sn * 6.8], [cs * 7.2, L3 + 8.4, cz3 + sn * 7.2], [cs * 5.9, L3 + 12.6, cz3 + sn * 5.9]];
    c.b.add(paint, plain(pipe(pts, 0.42, { sides: 5 })), undefined, C.white);
    c.b.add(lamp, new THREE.SphereGeometry(0.55, 8, 6), { x: cs * 5.9, y: L3 + 13, z: cz3 + sn * 5.9 }, c.on ? C.light : C.mid);
    c.b.add(paint, plain(new THREE.CylinderGeometry(0.55, 0.55, 1.2, 6)), { x: cs * 7.1, y: L3 + 6.6, z: cz3 + sn * 7.1 }, C.safety);
  }
  c.b.add(paint, plain(new THREE.TorusGeometry(7.1, 0.3, 5, 36).rotateX(Math.PI / 2)), { y: L3 + 6.6, z: cz3 }, C.grey);
  const spin = tesseract(7.4, 0.08);
  spin.position.set(0, L3 + 8.4, cz3);
  c.roofs.cyl(0, cz3, 4.4, L3 + 2);

  // A foil tank on one side, a tower on the other, each bridged to the top level.
  const tx = -12.6 * f, sx = 12.4 * f, sz = -10;
  c.w.drum(4, 6.4, tx, sz, ROOF, C.white, { m: foil, sides: 14 });
  c.w.dome(4, 0, tx, sz, ROOF + 6.4, C.white, { m: paint, w: 14, h: 5 });
  c.b.add(paint, plain(new THREE.CylinderGeometry(4.06, 4.06, 0.5, 14, 1, true)), { x: tx, y: ROOF + 4.6, z: sz }, C.safety);
  c.w.box(7, 8.6, 7.6, sx, sz, ROOF, C.white);
  c.b.box(paint, 7.1, 1.9, 7.7, { x: sx, y: ROOF + 4.6, z: sz }, C.dark);
  for (const dz of [-2, 0, 2]) c.b.box(c.on ? lamp : paint, 7.16, 1.2, 1.2, { x: sx, y: ROOF + 4.95, z: sz + dz }, pane);
  c.b.box(paint, 7.6, 0.5, 8.2, { x: sx, y: ROOF + 8.6, z: sz }, C.grey);
  mast(c.w, sx + 2 * f, sz - 2.4, 9, ROOF + 9.1);
  dish(c.w, sx - 1 * f, sz + 1, 2.7, ROOF + 9.1, f > 0 ? 2.2 : -2.2);
  for (const [x, y] of [[tx, ROOF + 7.6], [sx, ROOF + 7.4]] as const) {
    const to: [number, number, number] = [Math.sign(x) * 4.6, y, cz3 - 2.6], from: [number, number, number] = [x - Math.sign(x) * 3, y, sz + 1.2];
    c.b.add(paint, plain(bar(from, to, 1.5)), undefined, C.shell);
    c.b.add(paint, plain(bar([from[0], y + 1.1, from[2] - 0.7], [to[0], y + 1.1, to[2] - 0.7], 0.22)), undefined, C.safety);
    c.b.add(paint, plain(bar([from[0], y + 1.1, from[2] + 0.7], [to[0], y + 1.1, to[2] + 0.7], 0.22)), undefined, C.safety);
  }
  // Pipes: two fat foil mains from the tank into the second level, a pair of thin ones over its roof to the tower.
  for (const dz of [-1.3, 1.3]) c.b.add(foil, pipe([[tx + 2 * f, ROOF + 2.4, sz + 3 + dz], [tx + 3 * f, ROOF + 7.8, sz + 5.5 + dz], [-7 * f, L2 + 2.6, cz2 - 1 + dz], [-5 * f, L2 + 3, cz3 + dz * 0.6]], 0.75));
  for (const dz of [0, 1.2]) c.b.add(paint, plain(pipe([[sx - 2 * f, ROOF + 6, sz + 3.8], [9.6 * f, L2 + 1.6, cz2 + 3 + dz], [7 * f, L2 + 1.2, cz2 + 6 + dz], [2.5 * f, L2 + 1.2, cz2 + 8.5]], 0.36)), undefined, C.grey);
  // Radiators on the second level, to both sides.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) c.w.box(0.34, 3.2, 4.6, side * (8 + i * 0.95), cz2 + 0.4, L2, C.white);
    c.w.box(5.2, 0.45, 5.2, side * 9.9, cz2 + 0.4, L2, C.steel);
  }
  // The second bay stands on a foil drum of its own.
  const [bx, bz, by] = BAYS['tesseractFact']![1]!;
  c.w.drum(4.4, by - 1.1 - ROOF, bx, bz, ROOF, C.white, { m: foil, sides: 14 });
  c.b.add(paint, plain(new THREE.CylinderGeometry(4.46, 4.46, 0.45, 14, 1, true)), { x: bx, y: by - 1.5, z: bz }, C.safety);
  // Small things on the first level: a stack of cells, a lamp post.
  for (let i = 0; i < 3; i++) c.w.drum(1.3, 2.6, -15.4 + i * 0.2, -1 + i * 3, ROOF, C.white, { sides: 10 });
  mast(c.w, 15.6, 1.4, 5, ROOF, C.light);
  return spin;
}

/** Power Plant: a small dark drum under broad solar wings on a mast. Nothing is made here. */
function powerHull(c: Ctx, plan: readonly P2[]): void {
  const glow = c.on ? C.power : '#6d6426', y = ROOF + 7.6;
  shell(c, plan, { hull: '#6b737e', roof: C.steel, rim: C.dark });
  c.b.add(lamp, new THREE.RingGeometry(10.6, 11.15, 32).rotateX(-Math.PI / 2), { y: ROOF + 0.04 }, glow);
  // The mast, a boom through its head, a wing on each end, braced from below.
  c.w.drum(1.7, y - ROOF + 0.4, 0, 0, ROOF, C.grey, { sides: 10, top: 1.1 });
  c.b.add(lamp, plain(new THREE.CylinderGeometry(1.5, 1.6, 0.6, 10, 1, true)), { y: ROOF + 3 }, glow);
  const wing = (x: number, z: number, yaw: number): void => {
    const ux = Math.cos(yaw), uz = -Math.sin(yaw);
    for (const k of [-3.9, 3.9]) panel(c.w, x + ux * k, z + uz * k, y + 0.5, 7.5, 10.4, yaw, 0.28, false);
    c.b.add(paint, plain(bar([0, y, 0], [x + ux * 7.6, y, z + uz * 7.6], 0.7)), undefined, C.grey);
    c.b.add(paint, plain(bar([ux * 1.2, ROOF + 3.6, uz * 1.2], [x - ux * 2, y - 0.2, z - uz * 2], 0.34)), undefined, C.grey);
    c.b.add(lamp, new THREE.SphereGeometry(0.45, 8, 6), { x: x + ux * 8, y: y + 0.6, z: z + uz * 8 }, C.red);
  };
  wing(19.4, 0, 0); wing(-19.4, 0, Math.PI);
  if (c.variant === 1) {
    // A third wing, and radiator fins round the mast.
    wing(0, -19.4, Math.PI / 2);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; c.b.box(paint, 2.6, 2.8, 0.22, { x: Math.cos(a) * 2.6, y: ROOF + 4.2, z: -Math.sin(a) * 2.6, yaw: a }, C.white); }
  }
  // Cells between the bays, a lit ring on each.
  for (const q of ring(3, 7.9, Math.PI / 2)) {
    c.w.drum(1.5, 2.6, q.x, q.z, ROOF, C.white, { sides: 10 });
    c.b.add(lamp, plain(new THREE.CylinderGeometry(1.54, 1.54, 0.45, 10, 1, true)), { x: q.x, y: ROOF + 1.8, z: q.z }, glow);
  }
}

function building(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  const b = new Builder(), plan = groundPlan(p), power = p.kind === 'powerPlant', dome = p.kind === 'sphereFact', on = filled > 0;
  const stubs = p.stubs.map(s => ({ stub: s, path: stubPath(s, 9) }));
  // Where each stub meets the wall.
  const meet = stubs.map(({ path }) => { let s = 0; while (s < path.s1 && outside(plan, path.at(s).x, path.at(s).z) > 0) s += 0.2; return s; });

  // What stones, craters and heaps keep off: signs, conveyors, belt points, where things stand.
  const clear = keepClear(p, MEEPLE), ins = recipeSymbols(p).length;
  if (ins) clear.rect(SIGN.inX, SIGN.inZ, 6.4, ins === 3 ? 6.6 : 4.5);
  if (p.recipe) clear.rect(SIGN.outX, SIGN.outZ, 5, 5).rect(boltBoard(p.power).x, SIGN.boltZ, boltBoard(p.power).w / 2 + 0.7, 4.4);
  else clear.rect(SIGN.plusX, SIGN.plusZ, 6, 5.4).rect(SIGN.plusX, -SIGN.plusZ, 6, 5.4);

  // Regolith heaped against the walls, parted for belts, stubs and the signs.
  const heapNoise = fbm(9, Math.floor(rng() * 1e6), 3), sides = fbm(30, Math.floor(rng() * 1e6), 2);
  const gp = ground(p, rng, {
    belts, flat: stubs.map(s => s.path), craters: 4, roll: 0.5,
    keep: (x, z, r) => outside(plan, x, z) > r * 1.6 + 8 && clear.free(x, z, r * 1.7 + 1.5),
    heap: (x, z) => {
      const d = outside(plan, x, z);
      if (d > 10 || dome) return 0;
      return (2.2 + 5 * smoothstep(0.3, 0.7, sides(x, z))) * smoothstep(9.5, 0.5, d) ** 1.3 * (0.75 + heapNoise(x, z) * 0.5) * smoothstep(1, 5.5, clear.d(x, z));
    },
    shade: (x, z) => -0.1 * smoothstep(9, 1, outside(plan, x, z)),
  });
  b.add(regolith, gp.geometry);
  rocks(b, p, rng, gp, belts, 2, (x, z, r) => outside(plan, x, z) > 6 + r && clear.free(x, z, r + 2.5));

  const cut = { width: TUNNEL.width, height: TUNNEL.height, inside: '#101216' };
  const roofs = new Roofs(TOP);
  const c: Ctx = {
    b, roofs, w: new Works(b, roofs), belts, on, variant,
    wall: tunnelMaterial(paint, belts, cut), foilCut: tunnelMaterial(foil, belts, cut), facetCut: tunnelMaterial(facets, belts, cut),
    free: (x, z) => beltDistance(belts, x, z) > 7.6 && stubs.every(s => pathDistance(s.path, x, z, 1) > 7),
  };
  let spin: THREE.Object3D | null = null;
  if (p.kind === 'plateFact') plateHull(c, plan);
  else if (dome) sphereHull(c, plan);
  else if (p.kind === 'tesseractFact') spin = tesseractHull(c, plan);
  else powerHull(c, plan);

  // Inputs and the output: the base's own conveyor from the edge into a hooded door.
  stubs.forEach(({ stub, path }, i) => {
    const input = stub.kind === 'input', len = meet[i]! + (dome ? 3.4 : 1.5);
    const run = pathBelt(input ? [path.at(0), path.at(len)] : [path.at(len), path.at(0)]);
    conveyor(b, run, input ? 1.2 : len - 1.2);
    hood(b, run, input ? meet[i]! : len - meet[i]!, input, C.light, { w: 5.3, h: 6.4, out: 2, ...(dome ? { into: 3.4 } : {}), ...(power ? { hull: C.mid } : {}) });
    const port = p.ports.find(q => q.pos === stub.pos)!;
    socket(b, port.x, port.z, port.nx, port.nz, C.light);
  });
  for (const q of p.ports) if (q.role === 'belt') socket(b, q.x, q.z, q.nx, q.nz);

  // The Control Module bays.
  (BAYS[p.kind] ?? []).forEach(([x, z, y], i) => {
    bay(b, x, y - 1.1, z, i < filled);
    roofs.cyl(x, z, 3.75, y);
  });

  // Belts: a hood where each goes in and comes out (through the dome: a tube all the way), a ribbon of its colour over the roofs between.
  for (const belt of belts) {
    const x: Crossing[] = beltCrossings(plan, belt).sort((a, k) => a.s - k.s);
    if (!dome) for (const k of x) hood(b, belt, k.s, k.entering, belt.color, power ? { hull: C.mid } : {});
    for (let i = 0; i + 1 < x.length; i++) {
      if (!x[i]!.entering || x[i + 1]!.entering) continue;
      if (dome) tube(b, belt, x[i]!.s, x[i + 1]!.s, belt.color);
      b.add(lamp, roofRibbon(belt, x[i]!.s - 0.25, x[i + 1]!.s + 0.25, (px, pz) => Math.max(roofs.y(px, pz), TOP + TUNNEL.height + 0.62), { half: 0.8 }), undefined, belt.color);
    }
  }

  signs(b, p);
  const out = b.build(p.kind);
  if (spin) out.add(spin);
  return out;
}

// ── Blank ───────────────────────────────────────────────────────────────────────────────────────

/** A small rover, heading along +x. */
function rover(b: Builder, x: number, y: number, z: number, yaw: number): void {
  const at = (g: THREE.BufferGeometry, lx: number, ly: number, lz: number): THREE.BufferGeometry => g.translate(lx, ly, lz).rotateY(yaw).translate(x, y, z);
  b.add(paint, plain(at(new THREE.BoxGeometry(5.4, 1.3, 3), 0, 1.9, 0)), undefined, C.white);
  b.add(foil, at(new THREE.BoxGeometry(2, 1.1, 2.2), 1.2, 3.1, 0));
  b.add(solar, at(new THREE.BoxGeometry(2.6, 0.2, 2.9), -1.3, 2.7, 0));
  for (const lx of [-2, 0, 2]) for (const lz of [-1.9, 1.9]) b.add(paint, plain(at(new THREE.CylinderGeometry(0.9, 0.9, 0.8, 10).rotateX(Math.PI / 2), lx, 0.9, lz)), undefined, C.dark);
  b.add(paint, plain(at(new THREE.CylinderGeometry(0.16, 0.16, 2.8, 5), 2, 5, 0.8)), undefined, C.grey);
  b.add(paint, plain(at(new THREE.BoxGeometry(0.9, 0.7, 1.5), 2.1, 6.6, 0.8)), undefined, C.white);
  b.add(lamp, at(new THREE.SphereGeometry(0.32, 6, 5), 2.6, 6.6, 0.8), undefined, C.cold);
}

/** Open ground, five kinds: small craters; one great crater; a field of boulders; a rover and its trail; a ridge. */
function blank(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[]): THREE.Object3D {
  const b = new Builder(), clear = keepClear(p);
  const trail = variant === 3 ? pathBelt(new THREE.CatmullRomCurve3([[-22, 10], [-12, 1], [-2, 5], [8, -3], [15, -10]].map(([x, z]) => new THREE.Vector3(x!, 0, z!))).getPoints(48).map(v => ({ x: v.x, z: v.z }))) : null;
  const gp = ground(p, rng, {
    belts, craters: [4, 2, 2, 3, 3][variant] ?? 3, roll: variant === 4 ? 1.5 : 0.9, step: 1.9,
    ...(variant === 1 ? { big: 14 } : {}),
    keep: (x: number, z: number, r: number) => !trail || pathDistance(trail, x, z, 2) > r * 1.6 + 3,
    ...(variant === 4 ? { heap: (x: number, z: number) => 2.6 * Math.exp(-(((x * 0.5 + z * 0.87) / 5.2) ** 2)) * smoothstep(26, 12, Math.abs(x * 0.87 - z * 0.5)) } : {}),
  });
  b.add(regolith, gp.geometry);
  rocks(b, p, rng, gp, belts, [2, 2, 8, 1, 3][variant] ?? 2, (x, z, r) => clear.free(x, z, r + 2) && (!trail || pathDistance(trail, x, z, 2) > r + 3.2), variant === 2 ? 1.7 : 1);
  if (trail) {
    // Two wheel tracks pressed into the dust, and the rover that made them at their end.
    const pos: number[] = [], tint: number[] = [], k = new THREE.Color();
    for (let s = 1.5; s < trail.s1 - 4; s += 0.9) {
      const f = trail.at(s), g = trail.at(s + 0.62);
      if (beltDistance(belts, f.x, f.z) < 6) continue;
      k.set(Math.round(s / 0.9) % 2 ? '#6c6d73' : '#7c7d82');
      for (const side of [-1.9, 1.9]) {
        const q = [[f, side - 0.5], [f, side + 0.5], [g, side + 0.5], [g, side - 0.5]].map(([e, o]) => { const fr = e as typeof f, off = o as number, px = fr.x - fr.tz * off, pz = fr.z + fr.tx * off; return [px, gp.height(px, pz) + 0.07, pz] as const; });
        for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...q[i]!); tint.push(k.r, k.g, k.b); }
      }
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
      g.computeVertexNormals();
      b.add(regolith, g);
    }
    for (let s = trail.s1; s > 8; s -= 3) {
      const f = trail.at(s);
      if (beltDistance(belts, f.x, f.z) < 9.5) continue;
      rover(b, f.x, gp.height(f.x, f.z), f.z, yawOf(f.tx, f.tz));
      break;
    }
  }
  for (const q of p.ports) if (q.role === 'belt') socket(b, q.x, q.z, q.nx, q.nz);
  return b.build('blank');
}

// ── Mines ───────────────────────────────────────────────────────────────────────────────────────

const PIT = 14.6;
/** The open pit from the side: [radius, height], from the crest of its rim down to the floor. */
const BENCHES: readonly (readonly [number, number])[] = [[18.6, 3.02], [16.6, 3.95], [15.2, 4.1], [14.4, 3.0], [11.9, 2.86], [11.3, 2.0], [8.9, 1.86], [8.3, 1.1], [5.9, 0.98], [5.3, 0.32], [0, 0.26]];

function mine(p: PieceInfo, rng: () => number, belts: readonly PieceBelt[]): THREE.Object3D {
  const b = new Builder(), n = Number(p.kind.slice(-1)), [pit, yard] = p.hexCentres as [P2, P2];
  // The pit's conveyors: one to every exit.
  const tracks = p.tracks.map(t => {
    const first = t.points[0]!, d = Math.hypot(first.x - pit.x, first.z - pit.z);
    return { pos: t.pos, path: pathBelt([{ x: pit.x + ((first.x - pit.x) * 14) / d, z: pit.z + ((first.z - pit.z) * 14) / d }, ...t.points]) };
  });
  const pads = p.mineSlots, base = { x: yard.x + 6, z: yard.z - 21 };
  const clear = keepClear(p, null).disc(pit.x, pit.z, 21).disc(base.x, base.z, 11.5);
  const gp = ground(p, rng, {
    belts, flat: tracks.map(t => t.path), craters: 6, step: 2.3, roll: 0.6,
    keep: (x, z, r) => clear.free(x, z, r * 1.7 + 1.5),
    hole: (x, z) => { const d = Math.hypot(x - pit.x, z - pit.z); return d < PIT - 0.4 ? 0.12 : d < 19.4 ? TOP - 0.06 : null; },
    shade: (x, z) => {
      const d = Math.hypot(x - pit.x, z - pit.z);
      // Spoil thrown out round the pit, darker; a scorched ring round each pad.
      return -0.16 * smoothstep(30, 17, d) + pads.reduce((s, q) => s + 0.1 * smoothstep(15, 10, Math.hypot(x - q.x, z - q.z)), 0);
    },
  });
  b.add(regolith, gp.geometry);

  // The pit: benches cut down into the rock, veins of ore in their faces.
  const lathe = new THREE.LatheGeometry(BENCHES.map(([r, y]) => new THREE.Vector2(r, y)), 44);
  const lp = lathe.getAttribute('position') as THREE.BufferAttribute, luv = lathe.getAttribute('uv') as THREE.BufferAttribute, colors: number[] = [];
  const vein = fbm(5, 31 + n, 3), c = new THREE.Color(), ore = new THREE.Color(GREEN.ore);
  for (let i = 0; i < lp.count; i++) {
    const x = lp.getX(i), y = lp.getY(i), z = lp.getZ(i), r = Math.hypot(x, z);
    luv.setXY(i, x + pit.x, z);
    const face = BENCHES.some(([br, by], k) => k > 2 && k % 2 === 1 && Math.abs(br - r) < 0.2 && Math.abs(by - y) < 0.1);
    // Lighter benches, dark faces, darker the deeper it goes; ore shows green in the rock.
    c.copy(DARK).lerp(LIGHT, r > 14.4 ? 0.75 : face ? -0.9 : 0.75 - 0.9 * smoothstep(14, 3, r) + 0.2 * vein(x, z));
    if (r < 14.3) c.lerp(ore, clamp((vein(x * 1.7 + 40, z * 1.7) - 0.4) * 3.4) * (face ? 0.95 : 0.6) * smoothstep(14.4, 10, r));
    colors.push(c.r, c.g, c.b);
  }
  lathe.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  lathe.computeVertexNormals();
  b.add(regolith, lathe, { x: pit.x, z: pit.z });
  b.add(lamp, new THREE.CircleGeometry(3.4, 20).rotateX(-Math.PI / 2), { x: pit.x, y: 0.3, z: pit.z }, '#5fae58');
  b.add(lamp, new THREE.CircleGeometry(2, 20).rotateX(-Math.PI / 2), { x: pit.x, y: 0.31, z: pit.z }, GREEN.ore);
  // Ore in the floor: crystals that glow.
  const cr = makeRng(900 + n);
  for (let i = 0; i < 9; i++) {
    const a = cr() * TAU, d = 1.2 + cr() * 3.6, h = 1 + cr() * 1.6;
    b.add(facets, new THREE.ConeGeometry(0.55 + cr() * 0.4, h, 4).rotateZ((cr() - 0.5) * 0.7).rotateY(cr() * 3), { x: pit.x + Math.cos(a) * d, y: 0.3 + h / 2, z: pit.z + Math.sin(a) * d }, i % 3 === 0 ? '#c4f5b4' : GREEN.ore);
  }
  // The rig over it: four legs, a deck, a drill, a lamp.
  const legs: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [sx, sz] of legs) {
    b.add(paint, plain(bar([pit.x + sx * 6.6, 1.9, pit.z + sz * 6.6], [pit.x + sx * 1.9, 13, pit.z + sz * 1.9], 0.55)), undefined, C.white);
    b.add(paint, plain(bar([pit.x + sx * 4.7, 6.3, pit.z + sz * 4.7], [pit.x - sz * 4.7, 6.3, pit.z + sx * 4.7], 0.3)), undefined, C.grey);
    b.add(paint, plain(bar([pit.x + sx * 3.1, 10, pit.z + sz * 3.1], [pit.x - sz * 3.1, 10, pit.z + sx * 3.1], 0.3)), undefined, C.grey);
    b.add(paint, plain(bar([pit.x + sx * 4.7, 6.3, pit.z + sz * 4.7], [pit.x - sz * 3.1, 10, pit.z + sx * 3.1], 0.22)), undefined, C.grey);
  }
  b.box(paint, 5, 0.6, 5, { x: pit.x, y: 13, z: pit.z }, C.shell);
  b.box(foil, 2.6, 1.8, 2.6, { x: pit.x, y: 13.6, z: pit.z });
  b.add(paint, plain(new THREE.CylinderGeometry(0.32, 0.32, 13, 6).translate(0, 6.8, 0)), { x: pit.x, z: pit.z }, C.steel);
  b.add(lamp, new THREE.SphereGeometry(0.6, 8, 6), { x: pit.x, y: 16, z: pit.z }, C.red);
  for (const [sx, sz] of legs) b.add(lamp, new THREE.SphereGeometry(0.4, 6, 5), { x: pit.x + sx * 2.3, y: 12.7, z: pit.z + sz * 2.3 }, C.warm);

  // Conveyors out of the pit, ore on them, the lit posts at each exit.
  const lump = new THREE.TetrahedronGeometry(1.25, 0), oreRng = makeRng(40 + n);
  for (const t of tracks) {
    conveyor(b, t.path, 9.5);
    b.box(paint, 9.6, 2.3, 1.1, { x: t.path.at(0.3).x, y: TOP, z: t.path.at(0.3).z, yaw: yawOf(-t.path.at(0.3).tz, t.path.at(0.3).tx) }, C.grey);
    for (let s = 7 + oreRng() * 4; s < t.path.length - 6; s += 14 + oreRng() * 6) {
      const f = t.path.at(s);
      b.add(facets, lump, { x: f.x + (oreRng() - 0.5) * 2, y: TOP + SURFACE + 0.5, z: f.z + (oreRng() - 0.5) * 2, yaw: oreRng() * 6, pitch: oreRng() * 6 }, GREEN.ore);
    }
    const port = p.ports.find(q => q.pos === t.pos)!;
    socket(b, port.x, port.z, port.nx, port.nz, '#b9f7a8');
  }

  // The two landing pads: where a worker is set down for material, or for an upgrade.
  for (const s of pads) {
    b.add(paint, plain(new THREE.CylinderGeometry(10.4, 10.9, 0.7, 36).translate(0, 0.35, 0)), { x: s.x, y: TOP - 0.1, z: s.z }, C.steel);
    b.add(paint, plain(new THREE.CircleGeometry(9.6, 36).rotateX(-Math.PI / 2)), { x: s.x, y: TOP + 0.62, z: s.z }, C.shell);
    b.add(lamp, new THREE.RingGeometry(9.7, 10.15, 40).rotateX(-Math.PI / 2), { x: s.x, y: TOP + 0.63, z: s.z }, s.what === 'resource' ? '#b9f7a8' : '#9fd4ff');
    const y = TOP + 0.66;
    if (s.what === 'resource') b.add(lamp, lay(symbolShape(s.material!, 12.6), 0.14), { x: s.x, y, z: s.z + (s.material === 'ore' ? 0.8 : 0) }, GREEN[s.material!]);
    else for (const q of stackedSquares(s.squares!, 11.6)) b.add(lamp, lay(q.shape, 0.1), { x: s.x + q.x, y: y + q.x * 0.004 + 0.06, z: s.z + q.z }, new THREE.Color(C.upgrade).multiplyScalar(0.72 + 0.28 * ((q.x + 5.8) / 11.6)).getStyle());
    b.add(paint, plain(lay(plusShape(5.2, 1.25), 0.1)), { x: s.x + (s.what === 'upgrade' ? 1 : 0), y: y + 0.2, z: s.z + (s.what === 'upgrade' ? 1 : s.material === 'ore' ? 1.6 : 0) }, C.black);
  }

  // What tells the three mines apart at a glance: one, two or three silos at the yard's far end.
  const w = new Works(b, new Roofs());
  for (let i = 0; i < n; i++) {
    const x = base.x + (i - (n - 1) / 2) * 6.4, z = base.z + Math.abs(i - (n - 1) / 2) * 1.2;
    if (beltDistance(belts, x, z) < 7.5) continue;
    w.drum(2.6, 6.4, x, z, TOP - 0.3, C.white, { sides: 14 });
    w.dome(2.6, 0, x, z, TOP + 6.1, C.shell, { m: paint, w: 14, h: 4 });
    b.add(foil, new THREE.CylinderGeometry(2.66, 2.66, 1.6, 14, 1, true), { x, y: TOP + 0.9, z });
    b.add(lamp, new THREE.SphereGeometry(0.45, 8, 6), { x, y: TOP + 8.9, z }, C.red);
  }
  rocks(b, p, rng, gp, belts, 3, (x, z, r) => clear.free(x, z, r + 2.5));
  return b.build(p.kind);
}

export function buildPiece(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  if (p.kind === 'blank') return blank(p, variant, rng, belts);
  if (p.mineSlots.length > 0) return mine(p, rng, belts);
  return building(p, variant, rng, belts, filled);
}

