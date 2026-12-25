// Regolith Colony: the board pieces. A lunar base, built as real as a board piece allows: cratered
// regolith, white and foil-wrapped pressure hulls with regolith heaped against them, domes, solar
// wings, masts. Belts go THROUGH the buildings in tunnels: a hooded portal with a lit rim where each
// belt enters and leaves (lit in the belt's colour), and a ribbon of light in that colour laid over
// the roofs above the hidden belt, so its way can be followed.

import * as THREE from 'three';
import { Builder, beltCrossings, beltDistance, hexGround, sweepBelt, tunnelMaterial, type Crossing } from '../../lib/solid';
import { clamp, edgeFrame, edgeSymmetricNoise, fbm, makeRng, poissonPoints, portDistance, smoothstep } from '../../lib/noise';
import type { Material, P2, PieceBelt, PieceInfo, Seat } from '../../lib/types';
import { GREEN, Roofs, TAU, TOP, bar, boltShape, cutRect, lay, lid, ngon, outside, pathBelt, pathDistance, pipe, plusShape, recipeSymbols, rectShape, roofRibbon, stackedSquares, stubPath, symbolShape, walls } from '../_shared-C/kit';
import { C, SURFACE, TROUGH, facets, foil, lamp, paint, regolith, solar, stubMaterial } from './materials';

/** The roof of every building's ground floor: belts pass below it. */
export const ROOF = 12.4;
const WALL_TOP = 11.6;
/** The tunnel a belt gets: clear width, and height above the belt's underside. */
const TUNNEL = { width: 11.2, height: 8.4 };
/** Control Module bays on the roof. */
const BAY_X = [-10, 0, 10] as const, BAY_Z = 7.3;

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

export const groundPlan = (p: PieceInfo, variant: number): P2[] => {
  switch (p.kind) {
    case 'plateFact': return variant === 0 ? cutRect(17, 13.6, 6, 4) : cutRect(17, 13.6, 3.2);
    case 'sphereFact': return variant === 0 ? ngon(16, 16.6, { squash: 0.875, turn: Math.PI / 16 }) : cutRect(16.6, 14.5, 8.5, 5);
    case 'tesseractFact': return variant === 0 ? cutRect(18, 15, 5) : cutRect(18.4, 14.6, 2.2);
    default: return cutRect(15.6, 13.2, 4.2);
  }
};

export const seats = (_p: PieceInfo): Seat[] => BAY_X.map(x => ({ x, y: ROOF + 1.1, z: BAY_Z, faces: 'fixed' as const }));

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
    const depth = Math.min(2.3, c.r * 0.26), rim = depth * 0.4 * Math.exp(-(((t - 1) / 0.28) ** 2));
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
function rocks(b: Builder, p: PieceInfo, rng: () => number, g: GroundPlan, belts: readonly PieceBelt[], n: number, ok: (x: number, z: number) => boolean = () => true, size = 1): void {
  const pts = poissonPoints(p, rng, 6, { margin: 5, max: n * 3, ok: (x, z) => portDistance(p, x, z) > 8 && ok(x, z) });
  let put = 0;
  for (const q of pts) {
    const r = (0.7 + rng() * rng() * 2.2) * size, turn = rng() * TAU, squash = 0.55 + rng() * 0.3, tone = rng();
    if (put >= n || beltDistance(belts, q.x, q.z) < 6.5 + r) continue;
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
function hood(b: Builder, path: PieceBelt, s: number, entering: boolean, color: string, o: { w?: number; h?: number; out?: number; hull?: string } = {}): void {
  const w = o.w ?? TUNNEL.width / 2, h = o.h ?? TUNNEL.height, out = o.out ?? 2.2, dir = entering ? -1 : 1;
  const a = clamp(s + dir * out, path.s0, path.s1), inner = clamp(s - dir * 2.6, path.s0, path.s1);
  b.add(paint, plain(sweepBelt(path, arch(w, h, 0.5), { s0: Math.min(a, inner), s1: Math.max(a, inner), caps: true, step: 1.2 })), undefined, o.hull ?? C.grey);
  const rim = clamp(a + dir * 0.12, path.s0 - 0.3, path.s1 + 0.3);
  b.add(lamp, sweepBelt(path, arch(w + 0.1, h + 0.1, 0.42), { s0: Math.min(a - dir * 0.5, rim), s1: Math.max(a - dir * 0.5, rim), caps: true, step: 2 }), undefined, color);
}

// ── Signs ───────────────────────────────────────────────────────────────────────────────────────

/** A sign lying on the ground: a white board in a dark frame. Returns where its face is. */
function board(b: Builder, x: number, z: number, w: number, d: number, y = TOP): number {
  b.add(paint, plain(lay(rectShape(w + 1.1, d + 1.1, 1.3), 0.45)), { x, y: y - 0.05, z }, C.dark);
  b.add(paint, plain(lay(rectShape(w, d, 0.9), 0.3)), { x, y: y + 0.3, z }, C.white);
  return y + 0.6;
}
const symbol = (b: Builder, m: Material, x: number, y: number, z: number, size: number): Builder => b.add(lamp, lay(symbolShape(m, size), 0.14), { x, y, z }, GREEN[m]);

/** The symbols of a factory: what goes in (west), what comes out (east). */
function recipeSigns(b: Builder, p: PieceInfo): void {
  const ins = recipeSymbols(p);
  if (ins.length) {
    const y = board(b, -27.3, -3.4, 11.4, ins.length === 3 ? 11.8 : 7.6);
    if (ins.length === 1) symbol(b, ins[0]!, -27.3, y, -3.4, 6.6);
    else if (ins.length === 2) { symbol(b, ins[0]!, -30, y, -3.4, 5.1); symbol(b, ins[1]!, -24.5, y, -3.4, 5.1); }
    else { symbol(b, ins[0]!, -27.3, y, -6.3, 5.3); symbol(b, ins[1]!, -30.1, y, -0.6, 5); symbol(b, ins[2]!, -24.5, y, -0.6, 5); }
  }
  if (p.recipe) {
    const y = board(b, 27.4, -3, 8.6, 8.6);
    symbol(b, p.recipe.product, 27.4, y, -3, p.recipe.product === 'tesseract' ? 7.6 : 6.6);
  }
}

/** The power a factory takes: bolts on a dark strip of the roof. */
function powerSign(b: Builder, n: number, x: number, z: number, size: number): void {
  const pitch = size * 0.88, d = pitch * n + 1.2;
  b.add(paint, plain(lay(rectShape(size * 0.78 + 1.1, d, 0.8), 0.3)), { x, y: ROOF, z }, C.sign);
  for (let i = 0; i < n; i++) b.add(lamp, lay(boltShape(size), 0.14), { x, y: ROOF + 0.3, z: z + (i - (n - 1) / 2) * pitch }, C.power);
}

// ── Buildings ───────────────────────────────────────────────────────────────────────────────────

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
      const on = lit && (i * 7 + k * 3) % 5 !== 0;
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

function building(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  const b = new Builder(), plan = groundPlan(p, variant), power = p.kind === 'powerPlant', on = filled > 0;
  const stubs = p.stubs.map(s => ({ stub: s, path: stubPath(s, 4) }));
  // Where each stub meets the wall.
  const meet = stubs.map(({ path }) => { let s = 0; while (s < path.s1 && outside(plan, path.at(s).x, path.at(s).z) > 0) s += 0.2; return s; });

  // Regolith heaped against the walls, parted for belts, stubs and the signs.
  const heapNoise = fbm(9, Math.floor(rng() * 1e6), 3), sides = fbm(30, Math.floor(rng() * 1e6), 2);
  const gp = ground(p, rng, {
    belts, flat: stubs.map(s => s.path), craters: 3, roll: 0.5,
    keep: (x, z, r) => outside(plan, x, z) > r * 1.6 + 9 && Math.hypot(x + 27, z + 3) > r + 9 && Math.hypot(x - 27, z + 3) > r + 8,
    heap: (x, z) => {
      const d = outside(plan, x, z);
      if (d > 10) return 0;
      const sign = Math.min(Math.hypot((x + 27.3) / 1.25, z + 3.4), Math.hypot(x - 27.4, z + 3));
      return (2.2 + 5 * smoothstep(0.3, 0.7, sides(x, z))) * smoothstep(9.5, 0.5, d) ** 1.3 * (0.75 + heapNoise(x, z) * 0.5) * smoothstep(6.5, 10.5, sign);
    },
    shade: (x, z) => -0.1 * smoothstep(9, 1, outside(plan, x, z)),
  });
  b.add(regolith, gp.geometry);
  rocks(b, p, rng, gp, belts, 5, (x, z) => outside(plan, x, z) > 7 && stubs.every(s => pathDistance(s.path, x, z, 2) > 7) && Math.abs(z + 3.4) + Math.max(0, Math.abs(x) - 22) * 9 > 9.5);

  // A foundation pad, a little wider than the hull.
  b.add(paint, plain(lid(plan, TOP + 0.06, 1, 1.07)), undefined, power ? C.dark : C.steel);
  // The hull's ground floor: its walls open where belts pass; the roof stays whole.
  const hull = power ? '#737b86' : C.white;
  const wallMaterial = tunnelMaterial(paint, belts, { width: TUNNEL.width, height: TUNNEL.height, inside: '#101216' });
  b.add(wallMaterial, walls(plan, TOP - 0.5, WALL_TOP, 1 / 7.2), undefined, hull);
  // A band of foil along the foot of the wall.
  b.add(tunnelMaterial(foil, belts, { width: TUNNEL.width, height: TUNNEL.height, inside: '#101216' }), walls(plan.map(q => ({ x: q.x * 1.012, z: q.z * 1.012 })), TOP - 0.5, TOP + 2.1, 1 / 5));
  b.add(paint, lid(plan, ROOF, 1 / 8.5, 1.03), undefined, power ? C.steel : C.roof);
  b.add(paint, plain(walls(plan.map(q => ({ x: q.x * 1.03, z: q.z * 1.03 })), WALL_TOP, ROOF, 1)), undefined, power ? C.dark : C.grey);
  const roofs = new Roofs(TOP).plan(plan, ROOF), w = new Works(b, roofs);

  const clearOfBelts = (x: number, z: number, by = 7.6): boolean => beltDistance(belts, x, z) > by;

  // Inputs and the output: the base's own conveyor from the edge into a hooded door.
  stubs.forEach(({ stub, path }, i) => {
    const input = stub.kind === 'input', len = meet[i]! + 1.5;
    const run = pathBelt(input ? [path.at(0), path.at(len)] : [path.at(len), path.at(0)]);
    conveyor(b, run, input ? 1.2 : len - 1.2);
    hood(b, run, input ? meet[i]! : len - meet[i]!, input, C.light, { w: 5.3, h: 6.4, out: 2, ...(power ? { hull: C.mid } : {}) });
    const port = p.ports.find(q => q.pos === stub.pos)!;
    socket(b, port.x, port.z, port.nx, port.nz, C.light);
  });
  for (const q of p.ports) if (q.role === 'belt') socket(b, q.x, q.z, q.nx, q.nz);

  windows(b, plan, TOP + 6.9, (x, z) => clearOfBelts(x, z) && stubs.every(s => pathDistance(s.path, x, z, 1) > 7), on);

  // The Control Module bays.
  BAY_X.forEach((x, i) => {
    bay(b, x, ROOF, BAY_Z, i < filled);
    roofs.cyl(x, BAY_Z, 3.75, ROOF + 1.1);
  });

  if (p.kind === 'plateFact') plateWorks(w, variant, on);
  else if (p.kind === 'sphereFact') sphereWorks(w, variant, on);
  else if (p.kind === 'tesseractFact') tesseractWorks(w, variant, on);
  else powerWorks(w, variant, on);

  // Belts: a hood where each goes in and comes out, a ribbon of its colour over the roofs between.
  for (const belt of belts) {
    const x: Crossing[] = beltCrossings(plan, belt).sort((a, c) => a.s - c.s);
    for (const c of x) hood(b, belt, c.s, c.entering, belt.color, power ? { hull: C.mid } : {});
    for (let i = 0; i + 1 < x.length; i++) {
      if (!x[i]!.entering || x[i + 1]!.entering) continue;
      b.add(lamp, roofRibbon(belt, x[i]!.s - 0.25, x[i + 1]!.s + 0.25, (px, pz) => Math.max(roofs.y(px, pz), TOP + TUNNEL.height + 0.8), { half: 0.8 }), undefined, belt.color);
    }
  }

  if (p.recipe) recipeSigns(b, p);
  else {
    // A Power Plant makes power: the bolt and its plus.
    const y = board(b, 27.2, -1.5, 11.6, 9.4);
    b.add(paint, plain(lay(rectShape(11, 8.8, 0.8), 0.1)), { x: 27.2, y, z: -1.5 }, C.sign);
    b.add(lamp, lay(boltShape(7.6), 0.14), { x: 25.4, y: y + 0.1, z: -1.5 }, C.power);
    b.add(lamp, lay(plusShape(3.4, 0.95), 0.14), { x: 30, y: y + 0.1, z: -3 }, C.light);
  }

  const out = b.build(p.kind);
  if (p.kind === 'tesseractFact') {
    const t = tesseract(5.6);
    t.position.set(variant === 0 ? 4 : 8, ROOF + 14.6, variant === 0 ? -5.6 : -6);
    out.add(t);
  }
  return out;
}

/** Plate Factory: one press hall, flat and plain. */
function plateWorks(w: Works, variant: number, on: boolean): void {
  powerSign(w.b, 1, -11.6, -6.6, 6.4);
  if (variant === 0) {
    w.box(19, 2.5, 6.6, 3.4, -7, ROOF, C.white);
    for (const z of [-8.6, -5.4]) w.b.box(on ? lamp : paint, 15.5, 0.25, 1.3, { x: 3.4, y: ROOF + 2.5, z }, on ? C.warm : C.glassOff);
    w.drum(1.5, 3.6, 14.4, -7, ROOF, C.grey, { top: 1.1, sides: 10 });
    w.b.cylinder(paint, 1.3, 0.3, { x: 14.4, y: ROOF + 3.6, z: -7 }, { sides: 10, color: C.dark });
  } else {
    for (const z of [-9.4, -4.2]) w.can({ x: -4.5, z }, { x: 11.5, z }, 2.3, 0.4, ROOF, C.white);
    w.box(3, 1.2, 9.4, 3.5, -6.8, ROOF, C.grey);
    w.drum(1.4, 3.2, 14.2, -6.8, ROOF, C.grey, { top: 1, sides: 10 });
    if (on) for (const z of [-9.4, -4.2]) w.b.box(lamp, 6, 0.2, 0.9, { x: -0.6, y: ROOF + 2.62, z }, C.warm);
  }
}

/** Sphere Factory: domes. */
function sphereWorks(w: Works, variant: number, on: boolean): void {
  powerSign(w.b, 2, -10.9, -4.6, 5);
  const pane = on ? C.warm : C.glassOff;
  if (variant === 0) {
    const x = 3.6, z = -5;
    w.drum(9.3, 1.1, x, z, ROOF, C.grey, { sides: 16 });
    w.dome(9, 1.6, x, z, ROOF + 1.1, C.white, { w: 16, h: 6 });
    // A lit band of panes round the dome's foot, and its cap.
    w.b.add(on ? lamp : paint, plain(new THREE.CylinderGeometry(8.86, 9.02, 1, 16, 1, true).translate(0, 0.5, 0)), { x, y: ROOF + 1.2, z }, pane);
    w.b.cylinder(paint, 1.7, 0.6, { x, y: ROOF + 8.4, z }, { sides: 10, color: C.grey });
    w.dome(2.3, -0.6, 14.4, 0.4, ROOF + 0.3, C.white, { m: foil, w: 12, h: 6 });
    w.dome(2.3, -0.6, -6.4, -10.6, ROOF + 0.3, C.white, { m: foil, w: 12, h: 6 });
    mast(w, -6.4, -2.4, 6.5);
  } else {
    w.drum(7.7, 1, 0.4, -5.6, ROOF, C.grey, { sides: 14 });
    w.dome(7.3, 1.2, 0.4, -5.6, ROOF + 1, C.white);
    w.drum(5.2, 1, 11.6, -3.4, ROOF, C.grey, { sides: 12 });
    w.dome(4.8, 0.6, 11.6, -3.4, ROOF + 1, C.white, { w: 12, h: 4 });
    for (const [x, z, r] of [[0.4, -5.6, 7.32], [11.6, -3.4, 4.82]] as const) w.b.add(on ? lamp : paint, plain(new THREE.CylinderGeometry(r, r + 0.1, 0.8, 14, 1, true).translate(0, 0.4, 0)), { x, y: ROOF + 1, z }, pane);
    w.dome(2.1, -0.5, -5.2, -11.6, ROOF + 0.3, C.white, { m: foil, w: 12, h: 6 });
    mast(w, 15.2, -9.6, 5.5);
  }
}

/** Tesseract Factory: a stacked tower under a turning nested cube, turrets, pipes, radiators, a dish. */
function tesseractWorks(w: Works, variant: number, on: boolean): void {
  powerSign(w.b, 3, -13.2, -5.6, 4.4);
  const pane = on ? C.warm : C.glassOff, tx = variant === 0 ? 4 : 8, tz = variant === 0 ? -5.6 : -6;
  // The tower: three tiers, a lit band on each, and four prongs that hold the cube.
  w.drum(7.6, 5, tx, tz, ROOF, C.white, { sides: 8, top: 6.8 });
  w.drum(8.1, 0.4, tx, tz, ROOF + 5, C.grey, { sides: 8 });
  w.drum(4.9, 3.6, tx, tz, ROOF + 5.4, C.shell, { sides: 8, top: 4.3 });
  w.drum(3.3, 1.5, tx, tz, ROOF + 9, C.grey, { sides: 8 });
  w.b.add(on ? lamp : paint, plain(new THREE.CylinderGeometry(7.35, 7.5, 1.1, 8, 1, true).translate(0, 0.55, 0)), { x: tx, y: ROOF + 2.6, z: tz }, pane);
  w.b.add(on ? lamp : paint, plain(new THREE.CylinderGeometry(4.75, 4.85, 0.8, 8, 1, true).translate(0, 0.4, 0)), { x: tx, y: ROOF + 6.8, z: tz }, pane);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
    w.b.add(paint, plain(bar([tx + c * 3, ROOF + 10.3, tz + s * 3], [tx + c * 4.6, ROOF + 13.4, tz + s * 4.6], 0.5)), undefined, C.grey);
    w.b.add(paint, plain(bar([tx + c * 4.6, ROOF + 13.4, tz + s * 4.6], [tx + c * 3.9, ROOF + 16, tz + s * 3.9], 0.4)), undefined, C.grey);
    w.b.add(lamp, new THREE.SphereGeometry(0.42, 8, 6), { x: tx + c * 3.9, y: ROOF + 16.2, z: tz + s * 3.9 }, on ? C.light : C.mid);
  }
  w.b.add(lamp, new THREE.CylinderGeometry(1.5, 2.2, 0.5, 8).translate(0, 0.25, 0), { x: tx, y: ROOF + 10.5, z: tz }, on ? '#7dffa6' : '#1d5a30');
  if (variant === 0) {
    // Turrets wrapped in foil, piped to the tower.
    for (const [x, z, h] of [[14.2, -10.4, 5.2], [-5, -11.6, 6.4], [-6.2, -1.4, 4]] as const) {
      w.drum(2.5, h, x, z, ROOF, C.white, { m: foil, sides: 12 });
      w.dome(2.5, 0, x, z, ROOF + h, C.white, { m: paint, w: 12, h: 4 });
      w.b.add(paint, plain(pipe([[x, ROOF + h - 1.2, z], [x + (tx - x) * 0.35, ROOF + h + 1.6, z + (tz - z) * 0.35], [x + (tx - x) * 0.72, ROOF + 7.4, z + (tz - z) * 0.72], [tx + (x - tx) * 0.12, ROOF + 7, tz + (z - tz) * 0.12]], 0.5)), undefined, C.grey);
    }
    // Radiators.
    for (let i = 0; i < 6; i++) w.box(0.35, 3.4, 4.6, 11.4 + i * 1.05, -3.2, ROOF, C.white);
    w.box(7, 0.5, 5, 14, -3.2, ROOF, C.steel);
    dish(w, -6.2, -1.4, 2.5, ROOF + 4.9, -2.2);
    mast(w, 16.6, -6.4, 7.5);
  } else {
    // A second, lower drum under a dome, piped twice to the tower; radiators fanned out to the west.
    w.drum(4.8, 3.6, -4.4, -7.4, ROOF, C.white, { sides: 12 });
    w.dome(4.5, 0.8, -4.4, -7.4, ROOF + 3.6, C.white);
    w.b.add(on ? lamp : paint, plain(new THREE.CylinderGeometry(4.82, 4.82, 0.8, 12, 1, true).translate(0, 0.4, 0)), { x: -4.4, y: ROOF + 1.8, z: -7.4 }, pane);
    for (const dz of [-2, 2]) w.b.add(foil, pipe([[-4.4, ROOF + 2.6, -7.4 + dz], [0, ROOF + 6.4, -7 + dz * 1.4], [4, ROOF + 7.4, -6 + dz], [tx - 2, ROOF + 7, tz + dz * 0.5]], 0.6));
    for (let i = 0; i < 5; i++) w.box(4.4, 3.2, 0.35, 14.4, -11.6 + i * 1.1, ROOF, C.white);
    w.box(5, 0.5, 5.6, 14.4, -9.4, ROOF, C.steel);
    w.drum(2.2, 4.6, 15.2, -1.6, ROOF, C.white, { m: foil, sides: 12 });
    w.dome(2.2, 0, 15.2, -1.6, ROOF + 4.6, C.white, { m: paint, w: 12, h: 4 });
    dish(w, -8.4, -1.2, 2.4, ROOF, 2.4);
    mast(w, -0.6, -12.6, 8);
  }
}

/** Power Plant: solar wings and a store of charge; nothing is made here. */
function powerWorks(w: Works, variant: number, on: boolean): void {
  const glow = on ? C.power : '#6d6426';
  if (variant === 0) {
    // Six panels in two rows on the roof, as on the printed piece, and two wings over the north wall.
    for (let r = 0; r < 2; r++) for (let i = 0; i < 3; i++) panel(w, -3.2 + i * 7.3, -9.8 + r * 5.6, ROOF + 2.2, 6.6, 4.6, 0, 0.5);
    for (const s of [-1, 1]) {
      w.b.add(paint, plain(bar([s * 8.5, ROOF + 0.4, -12.4], [s * 9.5, ROOF + 2.4, -17.4], 0.5)), undefined, C.grey);
      panel(w, s * 9.5, -18, ROOF + 2.8, 11, 6.4, 0, -0.42, false);
    }
    // The store: three cells, a lit ring on each.
    for (let i = 0; i < 3; i++) {
      w.drum(1.7, 3.4, -12.2, -10 + i * 3.9, ROOF, C.white, { sides: 12 });
      w.b.add(lamp, plain(new THREE.CylinderGeometry(1.74, 1.74, 0.5, 12, 1, true)), { x: -12.2, y: ROOF + 2.4, z: -10 + i * 3.9 }, glow);
    }
  } else {
    // A reactor under a ring of radiator fins, a single large wing, two cells.
    w.drum(4.6, 4.4, 6, -6.6, ROOF, C.white, { sides: 14, top: 4 });
    w.drum(2.2, 2.6, 6, -6.6, ROOF + 4.4, C.grey, { sides: 12 });
    w.b.add(lamp, plain(new THREE.CylinderGeometry(4.5, 4.62, 0.6, 14, 1, true)), { x: 6, y: ROOF + 2.2, z: -6.6 }, glow);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      w.b.box(paint, 4.6, 0.25, 1.5, { x: 6 + Math.cos(a) * 6, y: ROOF + 6.4, z: -6.6 - Math.sin(a) * 6, yaw: a, roll: -0.16 }, C.white);
    }
    w.roofs.cyl(6, -6.6, 8.4, ROOF + 7);
    w.b.add(paint, plain(bar([-7.5, ROOF + 0.4, -12.2], [-8.5, ROOF + 2.6, -17.2], 0.5)), undefined, C.grey);
    panel(w, -8.5, -17.6, ROOF + 3, 12.5, 7, 0, -0.42, false);
    for (let i = 0; i < 2; i++) {
      w.drum(1.8, 3.4, -11.8, -8.6 + i * 4.4, ROOF, C.white, { sides: 12 });
      w.b.add(lamp, plain(new THREE.CylinderGeometry(1.84, 1.84, 0.5, 12, 1, true)), { x: -11.8, y: ROOF + 2.4, z: -8.6 + i * 4.4 }, glow);
    }
    panel(w, -3.4, -5.4, ROOF + 2, 6, 4.4, 0, 0.5);
  }
}

// ── Blank ───────────────────────────────────────────────────────────────────────────────────────

function blank(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[]): THREE.Object3D {
  const b = new Builder();
  const gp = ground(p, rng, {
    belts, craters: [5, 3, 2, 3, 4][variant] ?? 4, roll: variant === 4 ? 1.5 : 0.9,
    ...(variant === 1 ? { big: 12.5 } : {}), ...(variant === 3 ? { keep: (x: number, z: number, r: number) => Math.hypot(x - 2, z + 1) > r + 9 } : {}),
    ...(variant === 4 ? { heap: (x: number, z: number) => 2.4 * Math.exp(-(((x * 0.5 + z * 0.87) / 5.2) ** 2)) * smoothstep(26, 12, Math.abs(x * 0.87 - z * 0.5)) } : {}),
  });
  b.add(regolith, gp.geometry);
  rocks(b, p, rng, gp, belts, [3, 4, 12, 4, 7][variant] ?? 4, undefined, variant === 2 ? 1.5 : 1);
  if (variant === 3 && beltDistance(belts, 2, -1) > 11) {
    // A survey station the first crew left: a foil box on legs, a solar panel, a mast.
    const y = gp.height(2, -1), w = new Works(b, new Roofs());
    for (const [x, z] of [[-1.6, -1.4], [1.6, -1.4], [-1.6, 1.4], [1.6, 1.4]] as const) b.add(paint, plain(bar([2 + x * 0.7, y + 1.4, -1 + z * 0.7], [2 + x * 1.4, y - 0.2, -1 + z * 1.4], 0.3)), undefined, C.grey);
    b.box(foil, 3.4, 2, 3, { x: 2, y: y + 1.2, z: -1 });
    panel(w, 2, -4.6, y + 3, 5.4, 3, 0, -0.5, false);
    b.add(paint, plain(bar([2, y + 3, -2.4], [2, y + 3, -4.4], 0.3)), undefined, C.grey);
    mast(w, 3, -0.4, 4.6, y + 3.1, C.light);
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
  const pads = p.mineSlots;
  const gp = ground(p, rng, {
    belts, flat: tracks.map(t => t.path), craters: 5, step: 2.3, roll: 0.6,
    keep: (x, z, r) => Math.hypot(x - pit.x, z - pit.z) > 22 + r && pads.every(s => Math.hypot(x - s.x, z - s.z) > 12 + r),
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
    for (let s = 3.2 + oreRng() * 3; s < t.path.length - 6; s += 5.5 + oreRng() * 5) {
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
  const base = { x: yard.x + 6, z: yard.z - 21 }, w = new Works(b, new Roofs());
  for (let i = 0; i < n; i++) {
    const x = base.x + (i - (n - 1) / 2) * 6.4, z = base.z + Math.abs(i - (n - 1) / 2) * 1.2;
    if (beltDistance(belts, x, z) < 7.5) continue;
    w.drum(2.6, 6.4, x, z, TOP - 0.3, C.white, { sides: 14 });
    w.dome(2.6, 0, x, z, TOP + 6.1, C.shell, { m: paint, w: 14, h: 4 });
    b.add(foil, new THREE.CylinderGeometry(2.66, 2.66, 1.6, 14, 1, true), { x, y: TOP + 0.9, z });
    b.add(lamp, new THREE.SphereGeometry(0.45, 8, 6), { x, y: TOP + 8.9, z }, C.red);
  }
  rocks(b, p, rng, gp, belts, 7, (x, z) => Math.hypot(x - pit.x, z - pit.z) > 20 && pads.every(s => Math.hypot(x - s.x, z - s.z) > 12.5) && tracks.every(t => pathDistance(t.path, x, z, 2) > 7) && Math.hypot(x - base.x, z - base.z) > 12);
  return b.build(p.kind);
}

export function buildPiece(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  if (p.kind === 'blank') return blank(p, variant, rng, belts);
  if (p.mineSlots.length > 0) return mine(p, rng, belts);
  return building(p, variant, rng, belts, filled);
}

