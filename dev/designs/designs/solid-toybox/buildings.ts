// Toy Box: the four buildings. Each is built the way a child would: a ground storey of loose blocks,
// a plank laid across, and the works on top. Where a belt runs, the blocks in its way are simply
// left out and an arch block stands over the belt at each side, so every belt has an open way
// through under the plank, whichever points it joins.

import * as THREE from 'three';
import { Builder, beltCrossings, canvasTexture, portalFrame, type Crossing } from '../../lib/solid';
import type { P2, PieceBelt, PieceInfo, Seat } from '../../lib/types';
import { C, M, TOP, ball, cone, drum, plank, playerPaint, rbox, rect, ring, roundPoly, sign, signMat, upright } from './kit';
import { circle, docks, felt, stitches, track } from './ground';

export const BELT = { width: 9, height: 1.8 };
/** Clear height under the plank, the plank's underside and its top. */
const ST = 10, DECK = TOP + ST, LID = 1.5, LIDTOP = DECK + LID;
/** How near a belt's centre line a ground block may stand. */
const CLEAR = BELT.width / 2 + 1.4;
export const CUBE = 9;
const HOLE = '#6b5646';

const WOODS: readonly string[] = [C.maple, C.beech, C.cherry, C.walnut];
const matOf = (c: string): THREE.Material => (WOODS.includes(c) ? M.wood : M.paint);

interface Kind {
  readonly hx: number; readonly hz: number; readonly nx: number; readonly nz: number;
  readonly palette: readonly string[]; readonly gate: string; readonly patch: string;
  /** Height of each seat above the plank. */
  readonly seatH: readonly [number, number, number]; readonly seatX: number; readonly seatZ: number;
}
const KINDS: Readonly<Record<string, Kind>> = {
  plateFact: { hx: 17.5, hz: 15, nx: 5, nz: 4, palette: [C.blush, C.blush, C.cream, C.rose, C.maple, C.blush], gate: C.rose, patch: C.blush, seatH: [1.2, 1.2, 1.2], seatX: 10.6, seatZ: 0 },
  sphereFact: { hx: 18.5, hz: 15, nx: 5, nz: 4, palette: [C.powder, C.powder, C.mist, C.cream, C.beech, C.powder], gate: '#8fb0c6', patch: C.powder, seatH: [3.4, 5.2, 3.4], seatX: 10.6, seatZ: 0 },
  tesseractFact: { hx: 19.5, hz: 16.5, nx: 5, nz: 4, palette: [C.lilac, C.mint, C.cream, C.lilac, C.blush, C.beech, C.mint], gate: '#a996c4', patch: C.lilac, seatH: [6.2, 9.4, 6.2], seatX: 11.4, seatZ: 0 },
  powerPlant: { hx: 18, hz: 15, nx: 5, nz: 4, palette: [C.butter, C.butter, C.coal, C.cream, C.butter, C.sun], gate: C.coal, patch: C.butter, seatH: [1.2, 1.2, 1.2], seatX: 10.6, seatZ: 2.2 },
};

export function seats(p: PieceInfo): Seat[] {
  const k = KINDS[p.kind]!;
  return [-1, 0, 1].map((i): Seat => ({ x: i * k.seatX, y: LIDTOP + k.seatH[i + 1]! + 0.05, z: k.seatZ, faces: 'fixed' }));
}

/** Points along everything that needs a way through at ground level, each with the room it needs: belts, and the track of inputs and outputs up to the wall. */
function lanes(p: PieceInfo, k: Kind, belts: readonly PieceBelt[]): Lane[] {
  const out: Lane[] = [];
  for (const b of belts) for (let s = b.s0; s <= b.s1; s += 1.2) { const f = b.at(s); out.push({ x: f.x, z: f.z, c: CLEAR }); }
  for (const s of p.stubs) for (let t = 0; t <= s.length + 4; t += 0.6) {
    const x = s.start.x + s.dir.x * t, z = s.start.z + s.dir.z * t;
    out.push({ x, z, c: 4.6 });
    if (Math.abs(x) < k.hx - 1.2 && Math.abs(z) < k.hz - 1.2) break;
  }
  return out;
}
interface Lane { readonly x: number; readonly z: number; readonly c: number }
const rectDist = (q: P2, cx: number, cz: number, hw: number, hd: number): number => Math.hypot(Math.max(Math.abs(q.x - cx) - hw, 0), Math.max(Math.abs(q.z - cz) - hd, 0));

const archOver = (c: Crossing, wide = 1.8): THREE.BufferGeometry =>
  portalFrame(c, { width: BELT.width + wide, height: DECK - 0.35 - c.y, bar: 1.7, depth: 3.2, round: true, foot: c.y - TOP + 0.3 });
const windowGeo = ((): THREE.BufferGeometry => {
  const s = new THREE.Shape();
  s.moveTo(-1.5, 0); s.lineTo(-1.5, 2.3); s.absarc(0, 2.3, 1.5, Math.PI, 0, true); s.lineTo(1.5, 0); s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelEnabled: false, curveSegments: 5 }).translate(0, 0, -0.25);
})();
const WINDOW = '#8c7d70';

/**
 * The ground storey: rows of loose blocks, those in the way of a belt left out; arches over the
 * belts; pegs where the plank would hang free. The front row is as deep as the track of the first
 * input and the output, so that only the blocks they run into are missing.
 */
function storey(b: Builder, p: PieceInfo, k: Kind, belts: readonly PieceBelt[], rng: () => number, lit: boolean, round: boolean, cutCorners: boolean): void {
  const way = lanes(p, k, belts), cw = (2 * k.hx) / k.nx, r = (4.4 + k.hz) / (k.nz - 1);
  const zs = [...Array.from({ length: k.nz - 1 }, (_, i) => -k.hz + r * i), 4.4, k.hz];
  const gone: boolean[] = [];
  for (let iz = 0; iz < k.nz; iz++) for (let ix = 0; ix < k.nx; ix++) {
    const cd = zs[iz + 1]! - zs[iz]!, cx = -k.hx + cw * (ix + 0.5), cz = (zs[iz]! + zs[iz + 1]!) / 2;
    const color = k.palette[Math.floor(rng() * k.palette.length)]!, second = k.palette[Math.floor(rng() * k.palette.length)]!, yaw = (rng() - 0.5) * 0.1, form = rng(), win = rng();
    const blocked = way.some(q => rectDist(q, cx, cz, cw / 2 - 0.3, cd / 2 - 0.3) < q.c);
    gone.push(blocked);
    if (blocked) continue;
    const y = TOP - 0.3, h = ST + 0.45, corner = cutCorners && (ix === 0 || ix === k.nx - 1) && (iz === 0 || iz === k.nz - 1);
    if (corner) { b.add(M.wood, drum(2.7, h, 0.6, 16), { x: cx - Math.sign(cx) * 1.3, y, z: cz - Math.sign(cz) * (cd / 2 - 3) }, C.beech); continue; }
    const drummed = round && form < 0.4;
    if (drummed) b.add(matOf(color), drum(Math.min(cw, cd) / 2 - 0.3, h, 0.7, 20), { x: cx, y, z: cz }, color);
    else if (form < 0.34) {
      b.add(matOf(color), rbox(cw - 0.5, h * 0.5, cd - 0.5, 0.75), { x: cx, y, z: cz, yaw }, color);
      b.add(matOf(second), rbox(cw - 0.9, h * 0.5, cd - 0.9, 0.75), { x: cx, y: y + h * 0.5, z: cz, yaw: -yaw * 1.5 }, second);
    } else b.add(matOf(color), rbox(cw - 0.5, h, cd - 0.5, 0.8), { x: cx, y, z: cz, yaw }, color);
    // A window on an outside face.
    const out: [number, number][] = [];
    if (ix === 0) out.push([-1, 0]); if (ix === k.nx - 1) out.push([1, 0]); if (iz === 0) out.push([0, -1]); if (iz === k.nz - 1) out.push([0, 1]);
    if (out.length && win < 0.8 && !drummed) {
      const [ox, oz] = out[Math.floor(win * 7) % out.length]!;
      const at = { x: cx + ox * (cw / 2 - 0.2), y: TOP + 3.4, z: cz + oz * (cd / 2 - 0.2), yaw: ox ? Math.PI / 2 : 0 };
      if (lit) b.add(M.glow, windowGeo, at); else b.add(M.paint, windowGeo, at, WINDOW);
    }
  }
  // Pegs under the plank where the blocks are missing all round a point.
  for (let iz = 0; iz <= k.nz; iz++) for (let ix = 0; ix <= k.nx; ix++) {
    const near = [[ix - 1, iz - 1], [ix, iz - 1], [ix - 1, iz], [ix, iz]].filter(([i, j]) => i! >= 0 && i! < k.nx && j! >= 0 && j! < k.nz);
    if (!near.every(([i, j]) => gone[j! * k.nx + i!])) continue;
    const x = Math.max(-k.hx + 1.6, Math.min(k.hx - 1.6, -k.hx + cw * ix)), z = Math.max(-k.hz + 1.6, Math.min(k.hz - 1.6, zs[iz]!));
    if (way.every(q => Math.hypot(q.x - x, q.z - z) > q.c + 1.1)) b.add(M.wood, drum(1.15, ST + 0.4, 0.3, 10), { x, y: TOP - 0.3, z }, C.beech);
  }
  // Arch blocks: where each belt goes in and comes out, painted in the belt's colour so that its way
  // in and its way out can be matched across the building; and one where each input and the output meets the wall.
  const foot: P2[] = [{ x: -k.hx, z: -k.hz }, { x: k.hx, z: -k.hz }, { x: k.hx, z: k.hz }, { x: -k.hx, z: k.hz }];
  for (const belt of belts) for (const c of beltCrossings(foot, belt)) b.add(playerPaint(belt.color), archOver(c));
  for (const s of p.stubs) {
    for (let t = 0; t <= s.length + 7; t += 0.2) {
      const x = s.start.x + s.dir.x * t, z = s.start.z + s.dir.z * t;
      if (Math.abs(x) > k.hx || Math.abs(z) > k.hz) continue;
      b.add(M.paint, archOver({ s: 0, x: x - s.dir.x * 0.6, z: z - s.dir.z * 0.6, tx: s.dir.x, tz: s.dir.z, y: TOP, entering: true, side: 0 }, 1.2), undefined, k.gate);
      track(b, [{ x: s.start.x - s.dir.x * 2.17, z: s.start.z - s.dir.z * 2.17 }, { x: x + s.dir.x * 2.2, z: z + s.dir.z * 2.2 }], { reverse: s.kind === 'output', first: s.kind === 'output' ? 5.2 : 4.2, last: 5 });
      break;
    }
  }
}

/** A square socket for a number block: a low rim and a dark floor. */
function socket(b: Builder, x: number, y: number, z: number, rim: string, o: { round?: boolean } = {}): void {
  const s = CUBE + 0.5;
  if (o.round) b.add(M.paint, roundRim, { x, y: y - 0.25, z }, rim);
  else for (const [dx, dz, w, d] of [[0, -s / 2 - 0.45, s + 1.8, 0.9], [0, s / 2 + 0.45, s + 1.8, 0.9], [-s / 2 - 0.45, 0, 0.9, s], [s / 2 + 0.45, 0, 0.9, s]] as const) b.add(M.paint, new THREE.BoxGeometry(w, 1.3, d).translate(0, 0.65, 0), { x: x + dx, y: y - 0.05, z: z + dz }, rim);
  b.add(M.paint, floorGeo, { x, y: y - 0.1, z }, HOLE);
}
const roundRim = new THREE.TorusGeometry(6.15, 0.62, 6, 24).rotateX(Math.PI / 2).translate(0, 0.62, 0);
const floorGeo = new THREE.BoxGeometry(CUBE + 0.5, 0.2, CUBE + 0.5).translate(0, 0.1, 0);

/** The recipe on a cream plaque, lying on the plank at the front and (mirrored) at the back. */
function recipes(b: Builder, name: string, w: number, zAt: number, shift = 0): void {
  for (const s of [1, -1]) {
    b.add(M.paint, rbox(w + 0.9, 0.6, 8.0, 0.3, 1), { x: -shift * s, y: LIDTOP - 0.08, z: zAt * s }, C.cream);
    b.add(signMat, sign(name, w, 7.2, s < 0), { x: -shift * s, y: LIDTOP + 0.55, z: zAt * s });
  }
}

const flag = upright([[0, 0], [4.4, 1.3], [0, 2.6]], 0.3, 0.05);
const cage = ((): THREE.BufferGeometry[] => {
  const o = CUBE / 2 + 1.1, h = CUBE + 1.7, t = 1.15, out: THREE.BufferGeometry[] = [];
  for (const [x, z] of [[-o, -o], [o, -o], [o, o], [-o, o]] as const) out.push(new THREE.BoxGeometry(t, h, t).translate(x, h / 2, z));
  for (const s of [-1, 1]) { out.push(new THREE.BoxGeometry(2 * o + t, t, t).translate(0, h - t / 2, s * o)); out.push(new THREE.BoxGeometry(t, t, 2 * o + t).translate(s * o, h - t / 2, 0)); }
  return out;
})();

/** A cube within a cube: twelve rods, eight struts and a bright core. Spins by itself (named 'spin'). */
export function hypercube(size: number, rod: number, frameColor: string): THREE.Group {
  const b = new Builder(), o = size / 2, i = size * 0.31, g = new THREE.Group();
  const bar = (ax: THREE.Vector3, bx: THREE.Vector3, t: number, m: THREE.Material, c: string): void => {
    const d = bx.clone().sub(ax), l = d.length(), geo = new THREE.BoxGeometry(t, l + t * 0.6, t);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    b.add(m, geo, new THREE.Matrix4().compose(ax.clone().add(bx).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)), c);
  };
  const corner = (r: number, n: number): THREE.Vector3 => new THREE.Vector3(n & 1 ? r : -r, n & 2 ? r : -r, n & 4 ? r : -r);
  for (let n = 0; n < 8; n++) {
    for (const bit of [1, 2, 4]) if (!(n & bit)) bar(corner(o, n), corner(o, n | bit), rod, M.green, frameColor);
    bar(corner(o, n), corner(i, n), rod * 0.55, M.green, frameColor);
  }
  const inner = b.build('hypercube');
  // It stands on one corner. The core turns the other way inside it, in a soft light of its own.
  inner.rotation.set(-0.6155, 0, Math.PI / 4);
  const core = new THREE.Mesh(new THREE.BoxGeometry(i * 2, i * 2, i * 2), M.core);
  core.name = 'core';
  inner.add(core);
  const halo = new THREE.Sprite(haloMat);
  halo.scale.setScalar(size * 2.1);
  halo.userData = { shadow: false };
  g.add(inner, halo);
  g.name = 'spin';
  return g;
}
const haloMat = new THREE.SpriteMaterial({
  map: canvasTexture(64, 64, (c, w) => {
    const r = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    r.addColorStop(0, 'rgba(190,255,190,0.85)'); r.addColorStop(0.3, 'rgba(120,240,130,0.32)'); r.addColorStop(1, 'rgba(90,230,110,0)');
    c.fillStyle = r; c.fillRect(0, 0, w, w);
  }),
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8,
});
/** Turn a cube within a cube: the frame one way, the core the other. */
export function turnCube(g: THREE.Object3D, t: number, speed: number): void {
  g.rotation.y = 3.35 + t * speed;
  const core = g.children[0]?.children[1];
  if (core) core.rotation.set(t * speed * 1.7, t * speed * 2.3, 0);
}

export function building(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  const k = KINDS[p.kind]!, b = new Builder(), on = filled > 0, v = variant % 2;
  const root = new THREE.Group();
  // The mat, tinted round the building, with a sewn ring that stops short of the track.
  felt(b, p, 300 + variant * 13 + p.kind.length, { patches: [{ x: 0, z: 0, r: 25, color: k.patch, strength: 0.34 }], step: 3.8 });
  docks(b, p);
  const clearOfTrack = (x: number, z: number): boolean => p.stubs.every(s => { const t = (x - s.start.x) * s.dir.x + (z - s.start.z) * s.dir.z; return Math.hypot(x - s.start.x - s.dir.x * t, z - s.start.z - s.dir.z * t) > 5.6; });
  stitches(b, circle(0, 0, 27.6, 72, 26.6), { ok: clearOfTrack });
  storey(b, p, k, belts, rng, on, p.kind === 'sphereFact', p.kind === 'sphereFact' || p.kind === 'powerPlant');
  const [sx0, sx1, sx2] = seats(p);

  if (p.kind === 'plateFact') {
    // A plank cut askew like a Plate, a slab with three sockets, one chimney.
    b.add(M.paint, plank(rect(19, 16, 2.2, 1.5), LID), { y: DECK }, v ? '#f1cbc1' : C.blush);
    b.add(M.wood, plank(rect(17.4, 6.5, 1.6, 0.8), 1.25), { y: LIDTOP - 0.05 }, v ? C.beech : C.maple);
    for (const s of [sx0!, sx1!, sx2!]) socket(b, s.x, s.y, s.z, C.cream);
    recipes(b, 'plateFact', 27, 11.6, 1.1);
    const cx = v ? 15.4 : -15.2, cz = v ? 12.4 : -12.4;
    b.add(M.paint, drum(1.9, 6.2, 0.4, 16), { x: cx, y: LIDTOP - 0.1, z: cz }, C.cream);
    if (on) b.add(M.glow, ring(1.75, 0.55, 14), { x: cx, y: LIDTOP + 4.6, z: cz }); else b.add(M.paint, ring(1.75, 0.55, 14), { x: cx, y: LIDTOP + 4.6, z: cz }, C.rose);
    if (on) root.add(puffs(cx, LIDTOP + 6.4, cz));
  } else if (p.kind === 'sphereFact') {
    // A rounded plank, three drums for the sockets, wooden balls at both ends.
    b.add(M.paint, plank(rect(20, 16, 9), LID), { y: DECK }, v ? '#c6dae6' : C.powder);
    [sx0!, sx1!, sx2!].forEach((s, i) => {
      const c = i === 1 ? C.maple : C.cream;
      b.add(matOf(c), drum(6.9, k.seatH[i]! + 0.05, 0.7, 24), { x: s.x, y: LIDTOP - 0.05, z: s.z }, c);
      socket(b, s.x, s.y, s.z, '#8fb0c6', { round: true });
    });
    recipes(b, 'sphereFact', 26.4, 11.8);
    const balls = new Builder();
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const c = (sx * sz > 0) === (v === 0) ? C.cherry : C.maple;
      (on && sz > 0 ? balls : b).add(M.wood, ball(2.25, 18), { x: sx * 17.7, y: LIDTOP - 0.1, z: sz * 3.9 }, c);
    }
    if (on) { const g = balls.build('hop'); root.add(g); }
    // Three balls on a peg, largest at the bottom: what it makes, seen from far away.
    const px = v ? 16.2 : -16.2, pz = -11.6;
    b.add(M.wood, drum(0.55, 12.2, 0.2, 8), { x: px, y: LIDTOP - 0.1, z: pz }, C.walnut);
    [[2.5, v ? C.mist : C.powder], [2.05, C.cream]].forEach(([r, c], i) => b.add(M.paint, ball(r as number, 14), { x: px, y: LIDTOP + [0.2, 4.9][i]!, z: pz }, c as string));
    // The top one is a lamp: it shines once a Control Module is in.
    if (on) b.add(M.glow, ball(1.7, 14), { x: px, y: LIDTOP + 8.7, z: pz }); else b.add(M.wood, ball(1.7, 14), { x: px, y: LIDTOP + 8.7, z: pz }, C.cherry);
  } else if (p.kind === 'tesseractFact') {
    // The castle: a wide plank with battlements, a hall with lit arcades, three towers with a cage
    // each (a number block in a cage is a cube within a cube), corner turrets with flags, stairs,
    // and a cube within a cube turning over the output.
    b.add(M.wood, plank(rect(20.5, 17.5, 1.4), LID), { y: DECK }, v ? C.cherry : C.walnut);
    const tc = v ? [C.blush, C.cream, C.lilac] : [C.mint, C.cream, C.blush], hall = 3.7;
    b.add(M.paint, rbox(36.4, hall + 0.05, 13.6, 0.7), { y: LIDTOP - 0.05 }, v ? C.mint : C.lilac);
    for (const sz of [-1, 1]) for (let i = -3; i <= 3; i++) {
      const g = windowGeo, at = { x: i * 4.9, y: LIDTOP + 0.3, z: sz * 6.75, scale: 0.78 };
      if (on) b.add(M.glow, g, at); else b.add(M.paint, g, at, WINDOW);
    }
    b.add(M.paint, rbox(37.2, 0.8, 14.4, 0.3, 1), { y: LIDTOP + hall - 0.5 }, C.cream);
    [sx0!, sx1!, sx2!].forEach((s, i) => {
      const h = k.seatH[i]! - hall, w = i === 1 ? 12.8 : 11.4;
      b.add(M.paint, rbox(w, h + 0.05, w, 0.8), { x: s.x, y: LIDTOP + hall - 0.05, z: s.z, yaw: (i - 1) * 0.04 }, tc[i]!);
      if (i === 1) for (const [ox, oz] of [[0, 1], [0, -1]] as const) {
        const g = windowGeo, at = { x: s.x + ox * (w / 2 - 0.15), y: LIDTOP + hall + 1, z: s.z + oz * (w / 2 - 0.1) };
        if (on) b.add(M.glow, g, at); else b.add(M.paint, g, at, WINDOW);
      }
      for (const g of cage) b.add(M.wood, g, { x: s.x, y: s.y - 0.05, z: s.z }, C.walnut);
      b.add(M.paint, floorGeo, { x: s.x, y: s.y - 0.1, z: s.z }, HOLE);
    });
    recipes(b, 'tesseractFact', 32.5, 12.7);
    // Battlements along both ends.
    for (const sx of [-1, 1]) for (let i = -2; i <= 2; i++) b.add(M.paint, rbox(2.2, 2.4, 2.6, 0.4, 1), { x: sx * 19.3, y: LIDTOP - 0.05, z: i * 4.7 }, i % 2 ? C.cream : v ? C.mint : C.lilac);
    // Corner turrets hang off the plank's corners; the one over the output carries the cube.
    const roofs = v ? [C.mint, C.blush, C.butter, C.blush] : [C.blush, C.mint, C.butter, C.blush];
    ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).forEach(([sx, sz], i) => {
      const x = sx * 19.8, z = sz * 16.8, show = sx > 0 && sz > 0, h = show ? 6.4 : sz < 0 ? 11.5 : 8.4;
      b.add(M.paint, drum(3.1, h, 0.5, 18), { x, y: DECK - 1.2, z }, C.cream);
      b.add(M.paint, ring(3.0, 0.55, 18), { x, y: DECK + h - 2.3, z }, v ? C.mint : C.lilac);
      if (show) return;
      b.add(M.paint, cone(3.8, 6.4, 18), { x, y: DECK + h - 1.3, z }, roofs[i]!);
      b.add(M.wood, drum(0.38, 5.2, 0.1, 8), { x, y: DECK + h + 4.6, z }, C.walnut);
      b.add(M.paint, flag, { x: x + 0.3, y: DECK + h + 7, z, yaw: [0.5, -0.4, 0.2][i]! }, [C.butter, C.blush, C.powder][i]!);
    });
    // Stairs from the plank up to the hall, front and back.
    for (let i = 0; i < 3; i++) for (const sz of [-1, 1]) b.add(M.wood, rbox(4.2, 1.2 * (i + 1), 1.2, 0.25, 1), { x: 0, y: LIDTOP - 0.05, z: sz * (9.9 - i * 1.15) }, C.beech);
    const cube = hypercube(6.6, 0.95, '#145a22');
    cube.position.set(19.8, DECK + 11.6, 16.8);
    cube.userData = { speed: on ? 1.1 : 0.35 };
    root.add(cube);
    b.add(M.wood, drum(0.45, 2.8, 0.1, 8), { x: 19.8, y: DECK + 5, z: 16.8 }, C.walnut);
  } else {
    // The Power Plant: a yellow lid, dark end bands, and a wind-up key (or two batteries) that says what it is for.
    b.add(M.paint, plank(roundPoly([[-13, -16], [13, -16], [19, -10], [19, 10], [13, 16], [-13, 16], [-19, 10], [-19, -10]], 1.6), LID), { y: DECK }, C.butter);
    b.add(M.paint, plank(rect(17.4, 6.5, 1.6), 1.25), { y: LIDTOP - 0.05, z: k.seatZ }, C.coal);
    for (const s of [sx0!, sx1!, sx2!]) socket(b, s.x, s.y, s.z, C.butter);
    // Signs: one at the front, two beside the key at the back.
    b.add(M.paint, rbox(12.9, 0.6, 8.0, 0.3, 1), { x: 0, y: LIDTOP - 0.08, z: 12.4 }, C.cream).add(signMat, sign('powerPlant', 12, 7.2), { x: 0, y: LIDTOP + 0.55, z: 12.4 });
    for (const sx of [-1, 1]) b.add(M.paint, rbox(9.3, 0.6, 5.8, 0.3, 1), { x: sx * 12.2, y: LIDTOP - 0.08, z: -9.6, yaw: sx * 0.75 }, C.cream).add(signMat, sign('powerPlant', 8.6, 5.2, true), { x: sx * 12.2, y: LIDTOP + 0.55, z: -9.6, yaw: sx * 0.75 });
    if (v === 0) {
      const key = new Builder();
      key.add(M.paint, drum(1.0, 7.6, 0.3, 12), {}, C.coal);
      for (const s of [-1, 1]) key.add(M.paint, new THREE.TorusGeometry(2.7, 0.85, 8, 20), { x: s * 3.1, y: 9.4 }, C.sun);
      key.add(M.paint, rbox(2.6, 1.6, 1.7, 0.4, 1), { y: 8.6 }, C.sun);
      const g = key.build('spin');
      g.position.set(0, LIDTOP + 0.6, -9.2);
      g.userData = { speed: on ? 1.6 : 0 };
      g.rotation.y = 0.5;
      root.add(g);
      b.add(M.paint, drum(3.3, 1.5, 0.4, 20), { x: 0, y: LIDTOP - 0.1, z: -9.2 }, C.coal);
    } else {
      const lie = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.clone().rotateZ(Math.PI / 2);
      b.add(M.paint, lie(drum(3.3, 11.5, 0.6, 20)), { x: 6.2, y: LIDTOP + 3.2, z: -10.6 }, C.coal);
      b.add(M.paint, lie(drum(3.35, 3.2, 0.5, 20)), { x: 6.8, y: LIDTOP + 3.2, z: -10.6 }, C.sun);
      b.add(M.paint, lie(drum(1.2, 1.4, 0.3, 12)), { x: -5.4, y: LIDTOP + 3.2, z: -10.6 }, C.cream);
      for (const sx of [-1, 1]) b.add(M.wood, rbox(1.6, 1.6, 7.2, 0.3, 1), { x: sx * 3.6 + 0.4, y: LIDTOP - 0.1, z: -10.6 }, C.beech);
      if (on) b.add(M.glow, ball(1.3, 12), { x: -14.5, y: LIDTOP + 2.2, z: -10.6 }); else b.add(M.paint, ball(1.3, 12), { x: -14.5, y: LIDTOP + 2.2, z: -10.6 }, C.cream);
      b.add(M.paint, drum(0.8, 2.6, 0.2, 10), { x: -14.5, y: LIDTOP - 0.1, z: -10.6 }, C.coal);
    }
  }
  root.add(b.build(p.kind));
  root.name = p.kind;
  return root;
}

/** Cotton-wool smoke: three balls that rise and swell (named 'puff'). */
function puffs(x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'puffs';
  g.position.set(x, y, z);
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(puffGeo, M.paint);
    m.name = 'puff'; m.userData = { phase: i / 3, shadow: false };
    g.add(m);
  }
  return g;
}
const puffGeo = ((): THREE.BufferGeometry => {
  const g = new THREE.SphereGeometry(1.5, 12, 8), n = g.getAttribute('position').count, c = new THREE.Color(C.cream), a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
})();

/** What moves on a building. */
export function animate(root: THREE.Object3D, t: number): void {
  for (const o of root.children) {
    if (o.name === 'spin' && o.children[1] && (o.children[1] as THREE.Sprite).isSprite) turnCube(o, t, (o.userData['speed'] as number | undefined) ?? 1);
    else if (o.name === 'spin') o.rotation.y = 0.5 + t * ((o.userData['speed'] as number | undefined) ?? 1);
    else if (o.name === 'hop') o.position.y = Math.abs(Math.sin(t * 2.4)) * 2.2;
    else if (o.name === 'puffs') for (const c of o.children) { const f = (t * 0.32 + (c.userData['phase'] as number)) % 1; c.position.set(Math.sin(f * 5) * 0.8, f * 6.5, f * 1.2); c.scale.setScalar(0.45 + f * 0.9 - Math.max(0, f - 0.8) * 5.5); }
  }
}
