// Toy Box: the three mines. The open pit is a bowl of nested wooden rings with a heap of Ore at the
// bottom; bare wooden track runs from its rim to every exit; a toy crane stands on the rim. The
// second hexagon carries the two meeple places as round wooden signs.

import * as THREE from 'three';
import { Builder } from '../../lib/solid';
import type { PieceInfo } from '../../lib/types';
import { C, GREEN, M, TOP, ball, cone, drum, rbox, sign, signMat, turned, upright } from './kit';
import { circle, docks, felt, stitches, track } from './ground';
import { oreSmall } from './parts';

const ringWall = (rout: number, rin: number, h: number): THREE.BufferGeometry =>
  turned([[rout, 0], [rout, h - 0.5], [rout - 0.5, h], [rin + 0.5, h], [rin, h - 0.5], [rin, 0]], 40);
const pennant = upright([[0, 0], [5.2, 1.5], [0, 3]], 0.34, 0.05);

const LOOK: Readonly<Record<string, { rings: readonly [string, string, string]; crane: string; cab: string; flags: number }>> = {
  'mine-1': { rings: [C.cherry, C.beech, C.maple], crane: C.butter, cab: C.cream, flags: 1 },
  'mine-2': { rings: [C.walnut, C.cherry, C.beech], crane: C.blush, cab: C.cream, flags: 2 },
  'mine-3': { rings: [C.rose, C.cream, C.beech], crane: C.powder, cab: C.cream, flags: 3 },
};

export const SLOT_Y = TOP + 0.75;

export function mine(p: PieceInfo, rng: () => number): THREE.Object3D {
  const b = new Builder(), root = new THREE.Group(), look = LOOK[p.kind]!, c0 = p.hexCentres[0]!, c1 = p.hexCentres[1]!;
  felt(b, p, 500 + look.flags * 31, { step: 3.8, patches: [{ x: c0.x, z: c0.z, r: 23, color: '#bfa98a', strength: 0.5 }, ...p.mineSlots.map(s => ({ x: s.x, z: s.z, r: 12, color: s.what === 'resource' ? C.mint : C.powder, strength: 0.3 }))] });
  docks(b, p);

  // The pit: three rings stepping down to a dark floor.
  const y = TOP - 0.2;
  b.add(M.wood, ringWall(15, 12.2, 5.6), { x: c0.x, y, z: c0.z }, look.rings[0]);
  b.add(M.wood, ringWall(12.4, 9.4, 3.7), { x: c0.x, y, z: c0.z }, look.rings[1]);
  b.add(M.wood, ringWall(9.6, 6.6, 1.9), { x: c0.x, y, z: c0.z }, look.rings[2]);
  b.add(M.paint, drum(6.8, 0.5, 0.1, 32), { x: c0.x, y, z: c0.z }, C.walnut);
  // A heap of Ore at the bottom and a few pieces on the steps.
  for (let i = 0; i < 9; i++) {
    const a = rng() * 6.283, r = i < 5 ? rng() * 3.4 : 7.6 + (i % 2) * 3, s = 0.36 + rng() * 0.12;
    b.add(M.green, oreSmall, { x: c0.x + Math.cos(a) * r, y: i < 5 ? TOP + 0.3 + (i % 3) * 1.1 : r > 9 ? TOP + 3.5 : TOP + 1.7, z: c0.z + Math.sin(a) * r, yaw: rng() * 6.3, pitch: i < 5 ? (rng() - 0.5) * 0.9 : 0, scale: s }, GREEN.ore);
  }

  // Track from the rim to every exit, a dark mouth in the rim where each begins, Ore on its way out.
  p.tracks.forEach((t, i) => {
    track(b, t.points, { first: 4.4, every: 6.2, last: 4 });
    const a = t.points[0]!, n = t.points[1]!, yaw = Math.atan2(n.x - a.x, n.z - a.z), d = Math.hypot(a.x - c0.x, a.z - c0.z);
    b.add(M.paint, rbox(6.2, 3.6, 1.2, 0.5, 1), { x: c0.x + ((a.x - c0.x) / d) * 14.7, y: TOP - 0.1, z: c0.z + ((a.z - c0.z) / d) * 14.7, yaw }, C.coal);
    if (i % 3 === 1) { const q = t.points[Math.min(t.points.length - 1, 1)]!, f = t.points.length > 2 ? 1 : 0.42; b.add(M.green, oreSmall, { x: a.x + (q.x - a.x) * f, y: TOP + 0.5, z: a.z + (q.z - a.z) * f, yaw: yaw + 0.4, scale: 0.42 }, GREEN.ore); }
  });

  // The two places for a meeple: round wooden signs sewn onto the mat.
  for (const s of p.mineSlots) {
    b.add(M.wood, drum(9.6, 0.8, 0.3, 36), { x: s.x, y: TOP - 0.1, z: s.z }, C.maple);
    b.add(signMat, sign(s.what === 'resource' ? `slot-${s.material}` : `slot-${s.squares}`, 18.4, 18.4), { x: s.x, y: TOP + 0.73, z: s.z });
    stitches(b, circle(s.x, s.z, 11.4, 36), { color: C.threadDark });
  }

  // The crane on the rim, towards the second hexagon: its hook swings over the pit.
  const kx = c0.x + 13.6, ky = TOP + 5.3;
  b.add(M.paint, rbox(6.6, 4.4, 6.6, 0.8), { x: kx, y: ky, z: 0, yaw: 0.2 }, look.crane);
  b.add(M.paint, rbox(3, 2.4, 0.5, 0.2), { x: kx - 0.6, y: ky + 1.1, z: 3.25, yaw: 0.2 }, C.coal);
  b.add(M.wood, drum(1.25, 11.6, 0.3, 12), { x: kx, y: ky + 4.3, z: 0 }, C.beech);
  b.add(M.paint, rbox(17, 2.0, 2.3, 0.5), { x: kx - 5.4, y: ky + 15.2, z: 0 }, C.sun);
  b.add(M.paint, rbox(3.2, 3.2, 3.2, 0.6), { x: kx + 3, y: ky + 14.4, z: 0 }, C.coal);
  // As many pennants as the mine's number.
  b.add(M.wood, drum(0.42, 3.4 + look.flags * 3.3, 0.1, 8), { x: kx, y: ky + 17, z: 0 }, C.walnut);
  for (let i = 0; i < look.flags; i++) b.add(M.paint, pennant, { x: kx + 0.4, y: ky + 17.9 + i * 3.3, z: 0, yaw: 0.35 }, C.sun);
  const hook = new Builder();
  hook.add(M.paint, drum(0.26, 8.5, 0.05, 6), { y: -8.5 }, C.cream).add(M.paint, ball(0.9, 10), { y: -9.8 }, C.coal).add(M.green, oreSmall, { y: -11.9, scale: 0.44, yaw: 0.5 }, GREEN.ore);
  const swing = hook.build('swing');
  swing.position.set(kx - 11.4, ky + 15.4, 0);
  root.add(swing);

  // Mines 2 and 3 have room on the second hexagon: a toy truck and two trees.
  if (p.tracks.length <= 10) {
    const tx = c1.x - 6, tz = 21, cab = look.crane, yaw = -0.35;
    const put = (g: THREE.BufferGeometry, m: THREE.Material, dx: number, dy: number, dz: number, color: string, extra = 0): void => { b.add(m, g, new THREE.Matrix4().makeRotationY(yaw).setPosition(tx, TOP, tz).multiply(new THREE.Matrix4().makeRotationZ(extra).setPosition(dx, dy, dz)), color); };
    put(rbox(11, 1.5, 5, 0.4, 1), M.wood, 0, 1.3, 0, C.cherry);
    put(rbox(3.4, 3.8, 4.8, 0.7), M.paint, 3.6, 2.6, 0, cab);
    put(rbox(6.4, 2.9, 4.8, 0.5), M.paint, -2, 2.9, 0, C.cream, 0.16);
    for (const sx of [-3.4, 3.4]) for (const sz of [-1, 1]) put(drum(1.5, 1.1, 0.3, 14).clone().rotateX(Math.PI / 2).translate(0, 0, sz > 0 ? 0 : 1.1), M.wood, sx, 1.5, sz * 2.6 - (sz > 0 ? 0 : 0), C.walnut);
    put(oreSmall.clone().scale(0.36, 0.36, 0.36), M.green, -2.2, 5.4, 0.3, GREEN.ore, 0.16);
    for (const [dx, dz, s] of [[2, -23, 1], [9.5, -19, 0.8]] as const) {
      b.add(M.wood, drum(0.75, 3.2, 0.2, 10), { x: c1.x + dx, y: TOP - 0.2, z: dz }, C.walnut);
      b.add(M.paint, cone(3.1 * s, 7.4 * s, 16), { x: c1.x + dx, y: TOP + 2.2, z: dz }, look.flags === 2 ? C.sage : C.mint);
    }
  }
  root.add(b.build(p.kind));
  root.name = p.kind;
  return root;
}

export function animateMine(root: THREE.Object3D, t: number): void {
  for (const o of root.children) if (o.name === 'swing') { o.rotation.z = Math.sin(t * 1.3) * 0.16; o.rotation.x = Math.sin(t * 0.9 + 1) * 0.08; }
}
