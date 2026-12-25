// Deep Reef: the board pieces. Buildings have grown on low outcrops of rock; belts (eels) swim
// through them in arched swim-throughs cut exactly where they pass, a line of glowing polyps in the
// belt's colour on the rock above shows the way, and a pair of sponges marks each mouth. Control
// Modules are pearls that settle into open clams on top.

import * as THREE from 'three';
import { Builder, hexGround, portalFrame, tunnelMaterial } from '../../lib/solid';
import { smoothstep } from '../../lib/noise';
import type { P2, PieceBelt, PieceInfo, Seat } from '../../lib/types';
import { TAU, lathe, lying, mapUv, resample, signShape, tube } from '../_shared-E/kit';
import { ROCK, TOP, rockOf, smallHoles, stubLine, topOf, type Top } from './ground';
import { CUP_FLOOR, R, blob, bob, branches, crown, cup, glowing, grass, lamp, matt, meshOf, rise, spin, starfish, sway, turret, valve, wet } from './life';

export const BELT = { width: 7.6, height: 2.4 } as const;
const TUNNEL = 8;
const pol = (deg: number, r: number): P2 => ({ x: r * Math.cos((deg * Math.PI) / 180), z: r * Math.sin((deg * Math.PI) / 180) });

interface Kit {
  readonly p: PieceInfo; readonly b: Builder; readonly belts: readonly PieceBelt[]; readonly variant: number; readonly rng: () => number;
  readonly top: Top; readonly on: boolean; readonly movers: THREE.Object3D[];
  /** Height of the floor (sand, rock, hole) at a place. */
  y(x: number, z: number): number;
  /** Distance to the nearest belt's middle line; `but`: not counting that belt. */
  far(x: number, z: number, but?: PieceBelt): number;
}

const SEATS: Record<string, readonly P2[]> = {
  plateFact: [{ x: -13.8, z: 5.2 }, { x: 0, z: 6.6 }, { x: 13.8, z: 5.2 }],
  sphereFact: [pol(90, 11.6), pol(210, 11.6), pol(330, 11.6)],
  tesseractFact: [pol(90, 12), pol(210, 12), pol(330, 12)],
  powerPlant: [pol(30, 12.4), pol(150, 12.4), pol(270, 12.4)],
};
const PERCH: Record<string, P2> = { plateFact: { x: 14.2, z: -5.4 }, sphereFact: pol(30, 14.2), tesseractFact: pol(270, 14.4), powerPlant: pol(90, 14) };
const cupY = (p: PieceInfo, s: P2): number => TOP + rockOf(p)!(s.x, s.z) - 0.35;
/** Which way a seat's shell opens: to the front on the clam press, outwards elsewhere. */
const cupTurn = (p: PieceInfo, s: P2): number => (p.kind === 'plateFact' ? 0 : Math.atan2(s.x, s.z));

export function seatsOf(p: PieceInfo): Seat[] {
  return (SEATS[p.kind] ?? []).map(s => ({ x: s.x, y: cupY(p, s) + CUP_FLOOR + 0.05, z: s.z, faces: 'fixed' as const }));
}
export function perchOf(p: PieceInfo): { x: number; y: number; z: number } | null {
  const q = PERCH[p.kind];
  return q ? { x: q.x, y: TOP + rockOf(p)!(q.x, q.z) + 0.3, z: q.z } : null;
}

/** A row of stones along both sides of a line. */
function pebbles(k: Kit, line: readonly P2[], every: number, from = 1.5, side = 4.7): void {
  let run = 0, next = from, i = 0;
  for (let j = 1; j < line.length; j++) {
    const a = line[j - 1]!, c = line[j]!, l = Math.hypot(c.x - a.x, c.z - a.z), tx = (c.x - a.x) / l, tz = (c.z - a.z) / l;
    while (next < run + l) {
      const t = (next - run) / l;
      for (const s of [-1, 1]) {
        const x = a.x + (c.x - a.x) * t - tz * s * (side + k.rng() * 0.5), z = a.z + (c.z - a.z) * t + tx * s * (side + k.rng() * 0.5), r = 0.75 + k.rng() * 0.55;
        if (k.top.rock && k.top.rock(x, z) > 1.2) continue;
        if (k.far(x, z) < BELT.width / 2 + r + 0.3) continue;
        k.b.add(matt, new THREE.IcosahedronGeometry(1, 0), { x, y: k.y(x, z) + r * 0.2, z, scale: [r, r * 0.62, r * 0.85], yaw: k.rng() * 6 }, (i++ % 3 ? R.bone : R.mauve));
      }
      next += every;
    }
    run += l;
  }
}

/** Inputs and the output: a channel lined with stones, and an arch of coral where it runs into the rock. */
function stubs(k: Kit): void {
  for (const s of k.p.stubs) {
    const line = stubLine(k.p, s, -2.2);
    pebbles(k, line, 3.3);
    const e = { x: s.start.x + s.dir.x * (s.length - 2.6), z: s.start.z + s.dir.z * (s.length - 2.6) }, yaw = Math.atan2(s.dir.x, s.dir.z);
    if (k.far(e.x, e.z) < BELT.width / 2 + 3) continue;
    k.b.add(matt, new THREE.TorusGeometry(4.5, 1.15, 6, 14, Math.PI), { x: e.x, y: TOP - 0.2, z: e.z, yaw }, s.kind === 'input' ? R.peach : R.rose);
    for (let i = 0; i < 5; i++) { const a = 0.35 + (i / 4) * (Math.PI - 0.7); k.b.add(k.on ? lamp : wet, new THREE.SphereGeometry(0.5, 6, 5), { x: e.x + Math.cos(yaw) * Math.cos(a) * 4.5 - s.dir.x * 1.1, y: TOP - 0.2 + Math.sin(a) * 4.5, z: e.z - Math.sin(yaw) * Math.cos(a) * 4.5 - s.dir.z * 1.1 }, k.on ? R.glow : R.pearl); }
    k.b.add(matt, new THREE.CircleGeometry(3.9, 12, 0, Math.PI), { x: e.x + s.dir.x * 0.5, y: TOP, z: e.z + s.dir.z * 0.5, yaw: yaw + Math.PI }, '#1b1420');
  }
}

/** Over every swim-through: polyps in the belt's colour on the rock above it, and two sponges at each mouth. */
function trails(k: Kit): void {
  const rock = k.top.rock;
  if (!rock) return;
  const dot = new THREE.SphereGeometry(0.62, 7, 5), sponge = lathe([[1.25, 0], [1.45, 2.2], [1.15, 3.6], [0.75, 3.6], [0.7, 2.6]], 8);
  let mouths = 0;
  for (const belt of k.belts) {
    let was = false;
    for (let s = 0; s <= belt.length; s += 1.3) {
      const f = belt.at(s), h = TOP + rock(f.x, f.z), inside = h > f.y + TUNNEL * 0.8;
      if (h > f.y + TUNNEL + 0.25 && Math.round(s / 1.3) % 2 === 0) k.b.add(lamp, dot, { x: f.x, y: h + 0.2, z: f.z }, belt.color);
      if (inside !== was && s > 0) {
        // An arch of coral where the swim-through opens, a sponge beside it.
        const lat = BELT.width / 2 + 2.6, legs = [-1, 1].map(side => ({ x: f.x - f.tz * side * lat, z: f.z + f.tx * side * lat }));
        if (legs.every(q => k.far(q.x, q.z, belt) > BELT.width / 2 + 1.6)) {
          k.b.add(matt, portalFrame({ s, x: f.x, z: f.z, tx: f.tx, tz: f.tz, y: f.y, entering: inside, side: 0 }, { width: BELT.width + 2.6, height: TUNNEL, round: true, bar: 1.5, depth: 2.6, foot: 0.4 }), undefined, mouths++ % 2 ? R.rose : R.peach);
          const q = { x: legs[0]!.x - f.tz * -1.9 + f.tx * (inside ? -1.4 : 1.4), z: legs[0]!.z + f.tx * -1.9 + f.tz * (inside ? -1.4 : 1.4) };
          if (k.far(q.x, q.z) > BELT.width / 2 + 1.6) k.b.add(matt, sponge, { x: q.x, y: Math.min(TOP + rock(q.x, q.z), TOP + 3) - 0.4, z: q.z, pitch: (k.rng() - 0.5) * 0.3, roll: (k.rng() - 0.5) * 0.3 }, R.mauve);
        }
      }
      was = inside;
    }
  }
}

/** An anemone: a stalk, a swaying crown, pearls in its mouth. */
function anemone(k: Kit, x: number, z: number, r: number, color: string, tip: string, pearls: number, ph: number): void {
  const y = k.y(x, z) - 0.3, h = r * 0.55;
  k.b.add(matt, lathe([[r * 0.42, 0], [r * 0.36, h * 0.6], [r * 0.5, h]], 12), { x, y, z }, color);
  k.b.add(matt, new THREE.CircleGeometry(r * 0.5, 12).rotateX(-Math.PI / 2), { x, y: y + h - 0.05, z }, tip);
  const c = sway(meshOf(matt, crown(r, Math.round(8 + r * 0.9), color, tip, k.rng).map(g => [g, null] as const)), k.on ? 1.1 + ph * 0.2 : 0, 0.09, ph, ph > 1.5 ? 'x' : 'z');
  c.position.set(x, y + h - 0.2, z);
  k.movers.push(c);
  for (let i = 0; i < pearls; i++) { const a = (i / Math.max(1, pearls)) * TAU + ph; k.b.add(wet, new THREE.SphereGeometry(r * 0.2, 10, 8), { x: x + (pearls > 1 ? Math.cos(a) * r * 0.2 : 0), y: y + h + r * 0.14, z: z + (pearls > 1 ? Math.sin(a) * r * 0.2 : 0) }, R.pearl); }
}

function seats(k: Kit, filled: number): void {
  SEATS[k.p.kind]!.forEach((s, i) => cup(k.b, s.x, cupY(k.p, s), s.z, cupTurn(k.p, s), i >= filled));
  // A flat stone for the worker to stand on.
  const q = perchOf(k.p)!;
  k.b.add(matt, blob(3.9, 1.1, 3.6, 0.12, 3, 1), { x: q.x, y: q.y - 1.05, z: q.z }, R.bone);
}

function plateFactory(k: Kit): void {
  // The clam press: one great clam that claps slowly shut on what is fed to it.
  const hinge = { x: 0, z: -13 }, y = TOP + ROCK + 2.5, wide = k.variant % 2 === 1;
  const r = wide ? 13.4 : 12.6, spread = wide ? 1.3 : 1.14, flutes = wide ? 10 : 8, lip = wide ? R.mauve : R.lip;
  k.b.add(wet, valve(r, spread, 2.7, flutes, R.pearl, R.shellWarm), { x: hinge.x, y, z: hinge.z });
  k.b.add(matt, blob(r * 0.62, 1.5, r * 0.36, 0.1, 5, 1), { x: 0, y: y - 1.9, z: hinge.z + r * 0.55 }, R.rose);
  for (const [dz, turn] of [[0.45, 0.2], [0.62, -0.25]] as const) k.b.add(wet, lying(signShape('plate', 7.4), 0.5), { x: (turn * 9), y: y - 0.6 + dz, z: hinge.z + r * dz, yaw: turn }, R.pearl);
  const upper = sway(new THREE.Mesh(valve(r, spread, -3.3, flutes, R.shell, lip), wet), k.on ? 0.8 : 0, 0.2, 0.6, 'x');
  upper.position.set(hinge.x, y + 0.4, hinge.z);
  upper.rotation.x = -0.46; (upper.userData['move'] as { base: number }).base = -0.46;
  k.movers.push(upper);
  k.b.add(matt, blob(3.3, 2.1, 1.9, 0.15, 8, 1), { x: hinge.x, y: y - 0.9, z: hinge.z - 0.3 }, R.shellWarm);
  // A little life on the corners of the rock.
  anemone(k, -16.4, -3.6, 2.6, R.peach, R.shell, 0, 0.4);
  k.b.add(matt, starfish(2.8), { x: -18.6, y: k.y(-18.6, 3.5) - 0.1, z: 3.5, yaw: 0.5 }, R.peach);
}

function sphereFactory(k: Kit): void {
  // The pearl garden: anemones that roll a pearl in their mouths.
  const second = k.variant % 2 === 1;
  anemone(k, 0, 0, 7.2, second ? R.mauve : R.rose, R.shell, 4, 0.2);
  anemone(k, pol(150, 14.4).x, pol(150, 14.4).z, 4.8, second ? R.peach : R.mauve, R.foam, 1, 2.1);
  anemone(k, pol(270, 14.4).x, pol(270, 14.4).z, 5.2, R.peach, R.shell, 1, 0.9);
  for (const a of [60, 122, 182, 240, 300, 2]) { const q = pol(a, 17.3); k.b.add(wet, new THREE.SphereGeometry(1.05, 10, 8), { x: q.x, y: k.y(q.x, q.z) + 0.6, z: q.z }, R.pearl); k.b.add(matt, new THREE.TorusGeometry(1.2, 0.45, 5, 10).rotateX(Math.PI / 2), { x: q.x, y: k.y(q.x, q.z) + 0.1, z: q.z }, R.lip); }
}

function tesseractFactory(k: Kit): void {
  // The coral palace: tiers of table coral round a spire, towers of shell, branching corals with lit tips, and the tesseract turning over it all.
  const { b } = k, second = k.variant % 2 === 1, base = k.y(0, 0);
  const tiers: readonly (readonly [number, number])[] = second ? [[5.4, 1.2], [4.6, 4.2], [3.6, 7], [2.5, 9.6]] : [[5.2, 1.6], [4, 5.2], [2.8, 8.6]];
  b.add(matt, lathe([[2.1, 0], [1.5, 6], [1.0, 11.6], [0.01, 12.4]], 10), { y: base - 0.4 }, R.shellWarm);
  tiers.forEach(([r, y], i) => {
    const g = lathe([[0.8, 0], [r * 0.55, 0.5], [r, 1.15], [r * 1.02, 1.45], [r * 0.5, 1.25], [0.8, 1.3]], 22), pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let v = 0; v < pos.count; v++) { const a = Math.atan2(pos.getZ(v), pos.getX(v)), rr = Math.hypot(pos.getX(v), pos.getZ(v)), s = 1 + 0.07 * Math.cos(a * 7 + i) * (rr / r); pos.setXYZ(v, pos.getX(v) * s, pos.getY(v), pos.getZ(v) * s); }
    g.computeVertexNormals();
    b.add(matt, g, { y: base + y, yaw: i }, i % 2 ? R.rose : R.shell);
    for (let j = 0; j < 7; j++) { const a = (j / 7) * TAU + i; b.add(lamp, new THREE.SphereGeometry(0.5, 6, 5), { x: r * 0.96 * Math.cos(a), y: base + y + 1.55, z: r * 0.96 * Math.sin(a) }, k.on ? R.glow : R.glowDim); }
  });
  // Towers of shell on the first step, arches between them and the spire.
  const towers = second ? [30, 150, 268] : [30, 150];
  for (const a of towers) {
    const q = pol(a, 14.6), y = k.y(q.x, q.z) - 0.4, h = a === 30 ? 12.5 : 10.5;
    b.add(wet, turret(2.9, h, 6), { x: q.x, y, z: q.z }, a === 30 ? R.shellWarm : R.shell);
    b.add(lamp, new THREE.SphereGeometry(0.7, 8, 6), { x: q.x, y: y + h * 1.03 + 0.3, z: q.z }, k.on ? R.glow : R.glowDim);
    const m = pol(a, 8.6);
    b.add(matt, tube([{ x: q.x * 0.9, y: y + h * 0.5, z: q.z * 0.9 }, { x: m.x, y: base + 3.4, z: m.z }, { x: pol(a, 3.2).x, y: base + 1.4, z: pol(a, 3.2).z }], 0.55, { sides: 5, segments: 8 }), undefined, R.peach);
  }
  // Branching corals: each fork forks again.
  const bush = (a: number, r: number, h: number, color: string): void => {
    const q = pol(a, r), { geo, tips } = branches(h, 3, 0.62, k.rng, 0.085), y = k.y(q.x, q.z);
    for (const g of geo) b.add(matt, g, { x: q.x, y, z: q.z }, color);
    for (const t of tips) b.add(lamp, new THREE.SphereGeometry(0.46, 5, 4), { x: q.x + t.x, y: y + t.y, z: q.z + t.z }, k.on ? R.glow : R.glowDim);
  };
  if (!second) bush(266, 15.4, 9.5, R.rose);
  // Over it all one great coral, forking four times: its lit tips make a crown above the pearls.
  {
    const { geo, tips } = branches(second ? 21 : 19, 4, 0.74, k.rng, 0.062), y0 = base + (second ? 9.5 : 8.5);
    for (const g of geo) b.add(matt, g, { y: y0 }, second ? R.peach : R.rose);
    for (const t of tips) b.add(lamp, new THREE.SphereGeometry(0.55, 5, 4), { x: t.x, y: y0 + t.y, z: t.z }, k.on ? R.glow : R.glowDim);
  }
  bush(k.variant % 2 ? 88 : 92, 5.9, 6.2, R.peach); bush(208, 6.3, 5.6, R.mauve); bush(332, 6.1, 6.6, R.rose);
  // The tesseract: a cube of dark sea glass round a lit one, turning and rising a little.
  const core = new Builder(), o = 2.5, i = 1.2, w = 0.5;
  core.box(lamp, i * 2, i * 2, i * 2, { y: -i }, '#b6ffc8');
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    if (sx > 0) core.box(wet, o * 2 + w, w, w, { y: sy * o - w / 2, z: sz * o }, R.tesseract);
    if (sy > 0) core.box(wet, w, o * 2 + w, w, { x: sx * o, y: -o - w / 2, z: sz * o }, R.tesseract);
    if (sz > 0) core.box(wet, w, w, o * 2 + w, { x: sx * o, y: sy * o - w / 2 }, R.tesseract);
    core.add(wet, tube([{ x: sx * i, y: sy * i, z: sz * i }, { x: sx * o, y: sy * o, z: sz * o }], 0.16, { sides: 4, segments: 1 }), undefined, R.pearl);
  }
  const lean = new THREE.Group(), float = bob(new THREE.Group(), k.on ? 1.3 : 0, 0.7, 0.4);
  lean.rotation.set(0.615, 0, Math.PI / 4);
  lean.add(spin(core.build(), k.on ? 0.8 : 0, 0.5));
  float.position.y = base + (second ? 16.4 : 15.2); (float.userData['move'] as { base: number }).base = float.position.y;
  float.add(lean);
  k.movers.push(float);
}

function powerPlant(k: Kit): void {
  // The vent: black chimneys that breathe light and bubbles, jellyfish drifting in the warmth.
  const { b } = k, top = k.y(0, 0), second = k.variant % 2 === 1;
  const chimneys: readonly (readonly [number, number, number, number])[] = second ? [[-1.8, -1.2, 3, 11], [3, 1.4, 2.2, 7.4], [0.2, 3.8, 1.8, 5], [-4.2, 2.4, 1.5, 3.6]] : [[-1.4, -1, 3.1, 10], [3.2, 1.4, 2.3, 6.6], [-1, 3.8, 1.8, 4.4]];
  chimneys.forEach(([x, z, r, h], i) => {
    const y = top - 1.4;
    b.add(matt, lathe([[r * 1.5, 0], [r * 1.15, h * 0.3], [r * 1.25, h * 0.55], [r * 0.95, h * 0.8], [r * 1.08, h], [r * 0.7, h], [r * 0.62, h * 0.7]], 9), { x, y, z, yaw: i * 1.7 }, R.basalt);
    b.add(lamp, new THREE.CircleGeometry(r * 0.72, 10).rotateX(-Math.PI / 2), { x, y: y + h - 0.35, z }, k.on ? R.vent : '#c98f2c');
    b.add(lamp, new THREE.TorusGeometry(r * 0.95, 0.3, 4, 12).rotateX(Math.PI / 2), { x, y: y + h + 0.02, z }, k.on ? R.ventHot : '#a4651c');
    // Bubbles.
    const bub = new Builder();
    for (let j = 0; j < 4; j++) bub.add(wet, new THREE.SphereGeometry(0.34 + (j % 3) * 0.14, 6, 5), { x: Math.sin(j * 2.4) * r * 0.5, y: j * 2.3, z: Math.cos(j * 1.7) * r * 0.5 }, R.foam);
    const m = rise(bub.build().children[0]!, k.on ? 0.3 + i * 0.05 : 0, 2.3, i * 0.37);
    m.position.set(x, y + h + 0.5, z); (m.userData['move'] as { base: number }).base = y + h + 0.5;
    m.userData['shadow'] = false;
    k.movers.push(m);
  });
  // Cracks of light down the cone.
  for (let i = 0; i < 7; i++) { const a = i * 0.9 + 0.3, pts = [3.2, 4.6, 6.2, 7.6].map((r, j) => { const q = { x: r * Math.cos(a + j * 0.09 * (i % 2 ? 1 : -1)), z: r * Math.sin(a + j * 0.09 * (i % 2 ? 1 : -1)) }; return { x: q.x, y: k.y(q.x, q.z) + 0.08, z: q.z }; }); b.add(lamp, tube(pts, 0.24, { sides: 4, segments: 6 }), undefined, k.on ? R.ventHot : '#9a5a1c'); }
  // Jellyfish.
  const jelly = (x: number, z: number, y: number, r: number, ph: number): void => {
    const g = new Builder();
    g.add(glowing, lathe([[r, 0], [r * 1.02, r * 0.3], [r * 0.8, r * 0.75], [r * 0.4, r * 1.02], [0.01, r * 1.1]], 14));
    g.add(glowing, lathe([[r * 0.98, 0.02], [r * 0.5, r * 0.3], [0.01, r * 0.35]], 14));
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g.add(glowing, tube([{ x: r * 0.6 * Math.cos(a), y: 0.1, z: r * 0.6 * Math.sin(a) }, { x: r * 0.7 * Math.cos(a + 0.3), y: -r * 0.9, z: r * 0.7 * Math.sin(a + 0.3) }, { x: r * 0.5 * Math.cos(a - 0.2), y: -r * 1.9, z: r * 0.5 * Math.sin(a - 0.2) }], 0.13, { sides: 4, segments: 5 })); }
    const m = bob(g.build().children[0]!, k.on ? 0.9 : 0, 1.3, ph);
    m.position.set(x, y, z); (m.userData['move'] as { base: number }).base = y;
    m.userData['shadow'] = false;
    k.movers.push(m);
  };
  jelly(-6.6, 3.6, top + 12.5, 3, 0.3);
  jelly(5.8, -4.8, top + 8.6, 2.3, 2.2);
  if (second) jelly(1.4, 6.8, top + 15, 1.8, 4.1);
}

function mineWorks(k: Kit): void {
  const { b, p } = k, c = p.hexCentres[0]!, n = Number(p.kind.slice(-1));
  // Rocks round the lip of the hole, corals on them.
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * TAU + k.rng() * 0.2, r = 14.6 + k.rng() * 1.2, x = c.x + r * Math.cos(a), z = c.z + r * Math.sin(a), s = 1.7 + k.rng() * 1.3;
    if (p.tracks.some(t => { const q = t.points[0]!; return Math.hypot(q.x - x, q.z - z) < 3.4; })) continue;
    b.add(matt, blob(s, s * 0.75, s * 0.9, 0.28, i, 1), { x, y: TOP - 0.2, z, yaw: a }, i % 4 === 0 ? R.mauve : i % 4 === 2 ? R.bone : R.rock);
  }
  // Ore: light green crystals in the walls and down in the blue.
  for (let i = 0; i < 16; i++) { const a = k.rng() * TAU, r = 3 + k.rng() * 8.5, x = c.x + r * Math.cos(a), z = c.z + r * Math.sin(a), s = 0.8 + k.rng() * 0.9; b.add(i % 3 ? wet : lamp, new THREE.OctahedronGeometry(s, 0), { x, y: k.y(x, z) + s * 0.4, z, yaw: k.rng() * 3, pitch: k.rng() }, i % 3 ? R.ore : '#c9f7b8'); }
  for (const [x, z] of smallHoles(p)) for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + x, s = 0.9 + k.rng() * 0.6; b.add(matt, blob(s, s * 0.7, s, 0.25, i + 20, 0), { x: x + 4.9 * Math.cos(a), y: TOP - 0.1, z: z + 4.9 * Math.sin(a) }, i % 2 ? R.bone : R.rock); }
  // The ways out: stones along each channel, and a nodule of ore or two on its way.
  for (const t of p.tracks) {
    const line = t.points.length > 2 ? resample(t.points, 2.6) : [...t.points];
    pebbles(k, line, 4.4, 3.4);
    const m = line[Math.floor(line.length / 2)]!, e = line[line.length - 1]!, q = t.points.length > 2 ? m : { x: (m.x + e.x) / 2 + 0.6, z: (m.z + e.z) / 2 - 0.5 };
    b.add(wet, new THREE.OctahedronGeometry(1.15, 0), { x: q.x, y: TOP + 0.75, z: q.z, yaw: q.x, pitch: 0.4 }, R.ore);
  }
  // Kelp at the far corners; more of it on the richer mines.
  const kelp = ([[58, -12], [57, 14], [22, 27]] as const).slice(0, n);
  kelp.forEach(([x, z], i) => {
    const g = sway(new THREE.Mesh(grass(7, 13 + i * 2, k.rng, R.kelpDark, R.kelp), matt), 0.9, 0.11, i * 1.3, i % 2 ? 'x' : 'z');
    g.position.set(x, TOP - 0.2, z);
    k.movers.push(g);
    b.add(matt, blob(2.2, 1.3, 2, 0.25, i + 9, 1), { x, y: TOP - 0.25, z }, R.rock);
  });
}

function blankLife(k: Kit): void {
  const { b, variant } = k, clear = (x: number, z: number, r: number): boolean => k.far(x, z) > r + BELT.width / 2 + 0.8;
  const at = (x: number, z: number): number => k.y(x, z);
  switch (variant % 5) {
    case 0:
      if (clear(4, -3, 4.6)) b.add(matt, starfish(4.4), { x: 4, y: at(4, -3) - 0.15, z: -3, yaw: 0.4 }, R.peach);
      if (clear(-9, 8, 2)) b.add(wet, turret(1.5, 4.6, 5), { x: -9, y: at(-9, 8) + 1.2, z: 8, pitch: 1.45, yaw: 0.8 }, R.shellWarm);
      break;
    case 1:
      if (clear(-3, 2, 5.5)) {
        b.add(matt, blob(5, 3.2, 4.2, 0.3, 2, 2), { x: -3, y: TOP - 0.3, z: 2 }, R.rock);
        const g = sway(new THREE.Mesh(grass(9, 9.5, k.rng, R.kelpDark, R.kelp), matt), 1, 0.12, 0.5);
        g.position.set(-1.6, TOP + 1.6, 1.4); k.movers.push(g);
        for (const [x, z] of [[-6.4, 3.8], [-4.6, -1.2]] as const) b.add(matt, new THREE.IcosahedronGeometry(0.95, 1), { x, y: TOP + 2.1, z, scale: [1, 0.7, 1] }, R.plum);
      }
      break;
    case 2:
      if (clear(7, -6, 3.4)) { b.add(wet, valve(3.6, 1.2, 0.9, 7, R.pearl, R.shellWarm, 10, 4), { x: 7, y: at(7, -6) + 0.9, z: -8 }); b.add(wet, valve(3.6, 1.2, -1.1, 7, R.shell, R.lip, 10, 4), { x: 7, y: at(7, -6) + 1, z: -8, pitch: -0.75 }); }
      break;
    case 3:
      if (clear(2, 3, 5.4)) {
        const g = blob(5, 3.4, 4.6, 0.07, 6, 2), pos = g.getAttribute('position') as THREE.BufferAttribute;
        // The furrows of a brain coral.
        for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), f = 1 + 0.045 * Math.sin(x * 2.3 + Math.sin(z * 1.7) * 2.2) * (y > 0.3 ? 1 : 0); pos.setXYZ(i, x * f, y * f, z * f); }
        g.computeVertexNormals();
        b.add(matt, g, { x: 2, y: TOP - 0.4, z: 3 }, R.mauve);
      }
      for (const [x, z, h] of [[-9, -6, 4.4], [-7.2, -4.6, 3.2], [-10.2, -4, 2.4]] as const) if (clear(x, z, 1.3)) b.add(matt, lathe([[0.95, 0], [1.2, h * 0.7], [1, h], [0.62, h], [0.55, h * 0.6]], 8), { x, y: at(x, z) - 0.3, z }, R.peach);
      break;
    default:
      for (const [x, z, n, ph] of [[-6, -4, 8, 0.2], [8, 6, 6, 1.7]] as const) if (clear(x, z, 3)) { const g = sway(new THREE.Mesh(grass(n, 8.5, k.rng, R.kelpDark, R.kelp), matt), 1.05, 0.12, ph, ph > 1 ? 'x' : 'z'); g.position.set(x, at(x, z) - 0.2, z); k.movers.push(g); }
  }
}

/** The rock of a building as its own skin over the sand: belts cut their swim-throughs in it. */
function mound(p: PieceInfo, top: Top): THREE.BufferGeometry {
  const rock = top.rock!, shape = { plateFact: [22, 15.5, 0.5], sphereFact: [21, 21, 0], tesseractFact: [21.4, 21.4, 0], powerPlant: [20.6, 20.6, 0] }[p.kind as 'plateFact']!;
  const ts = [...Array.from({ length: 12 }, (_, i) => i / 14), 0.82, 0.86, 0.9, 0.94, 0.98, 1.02, 1.07], n = 52, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  ts.forEach(t => { for (let j = 0; j < n; j++) { const a = (j / n) * TAU, x = shape[0]! * t * Math.cos(a), z = shape[2]! + shape[1]! * t * Math.sin(a), h = rock(x, z); pos.push(x, h > 0.02 ? TOP + h : TOP - 0.5, z); uv.push(x, z); } });
  for (let i = 0; i < ts.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, c = i * n + ((j + 1) % n), d = a + n, e = c + n; if (i === 0) idx.push(a, e, d); else idx.push(a, c, d, c, e, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

export function buildPiece(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  const top = topOf(p, variant), b = new Builder(), building = top.rock !== null, mine = p.mineSlots.length > 0;
  const lines = [...p.stubs.map(s => stubLine(p, s, 2)), ...p.tracks.map(t => (t.points.length > 2 ? resample(t.points, 3) : [...t.points]))];
  const samples = belts.map(bl => { const pts: P2[] = []; for (let q = bl.s0; q <= bl.s1; q += 1.4) { const f = bl.at(q); pts.push({ x: f.x, z: f.z }); } return { belt: bl, pts }; });
  const far = (x: number, z: number, but?: PieceBelt): number => { let d = Infinity; for (const sm of samples) if (sm.belt !== but) for (const q of sm.pts) d = Math.min(d, Math.hypot(q.x - x, q.z - z)); return d; };
  const near = (x: number, z: number): number => { let d = far(x, z); for (const l of lines) for (const q of l) d = Math.min(d, Math.hypot(q.x - x, q.z - z) + 0.6); for (const s of p.mineSlots) d = Math.min(d, Math.hypot(s.x - x, s.z - z) - 5); return d; };
  const sand = (x: number, z: number): number => {
    const rock = top.rock ? top.rock(x, z) : 0, hole = top.hole ? top.hole(x, z) : 0;
    return TOP + top.sand(x, z) * smoothstep(4.6, 9.5, near(x, z)) * (1 - smoothstep(0, 1, rock)) * (hole > 0.01 ? 0 : 1) - hole;
  };
  const y = (x: number, z: number): number => Math.max(sand(x, z), TOP + (top.rock ? top.rock(x, z) : 0));
  const k: Kit = { p, b, belts, variant, rng, top, on: filled > 0, movers: [], y, far };
  b.add(top.material, mapUv(hexGround(p, { height: sand, rim: TOP, band: 5, step: mine ? 2.3 : 3 }), top.painted));
  if (building) {
    b.add(tunnelMaterial(top.material, belts, { round: true, width: BELT.width + 2.6, height: TUNNEL, inside: '#1d1622' }), mapUv(mound(p, top), top.painted));
    stubs(k); trails(k); seats(k, filled);
  }
  if (p.kind === 'plateFact') plateFactory(k);
  else if (p.kind === 'sphereFact') sphereFactory(k);
  else if (p.kind === 'tesseractFact') tesseractFactory(k);
  else if (p.kind === 'powerPlant') powerPlant(k);
  else if (mine) mineWorks(k);
  else blankLife(k);
  const root = b.build(p.kind);
  for (const m of k.movers) root.add(m);
  return root;
}
