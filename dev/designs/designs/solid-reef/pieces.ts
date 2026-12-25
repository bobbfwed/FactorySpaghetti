// Deep Reef: the board pieces. Each building is a creature or a thing of the sea floor itself: the
// Plate Factory one giant clam, the Sphere Factory a cluster of round corals and sponges, the
// Tesseract Factory a palace of coral on a star-shaped terrace, the Power Plant an organ of basalt
// columns with tall smokers. Belts (eels) swim through them in arched swim-throughs cut exactly
// where they pass; ribs of coral stand over every eel inside, a line of glowing polyps in the
// belt's colour shows the way on top. Control Modules are pearls in open half shells.

import * as THREE from 'three';
import { Builder, hexGround, portalFrame, tunnelMaterial } from '../../lib/solid';
import { fbm, smoothstep } from '../../lib/noise';
import type { P2, PieceBelt, PieceInfo, Seat } from '../../lib/types';
import { TAU, lathe, mapUv, tube } from '../_shared-E/kit';
import { COLUMNS, GROOVE, HOLE, LOBES, PLAQUE, ROCK, TOP, distToLine, grooves, rockOf, smallHoles, stubLine, topOf, type Top } from './ground';
import { CUP_FLOOR, R, blob, bob, branches, crown, cup, glowing, grass, lamp, matt, meshOf, rise, spin, starfish, sway, turret, valve, wet } from './life';

export const BELT = { width: 7.6, height: 2.4 } as const;
/** Height of a swim-through above a belt's underside. */
const TUNNEL = 7.4;
const GAP = BELT.width + 1.6;
const pol = (deg: number, r: number): P2 => ({ x: r * Math.cos((deg * Math.PI) / 180), z: r * Math.sin((deg * Math.PI) / 180) });

interface Kit {
  readonly p: PieceInfo; readonly b: Builder; readonly belts: readonly PieceBelt[]; readonly variant: number; readonly rng: () => number;
  readonly top: Top; readonly on: boolean; readonly movers: THREE.Object3D[];
  /** Height of the floor (sand, body, hole) at a place. */
  y(x: number, z: number): number;
  /** Distance to the nearest belt's middle line; `but`: not counting that belt. */
  far(x: number, z: number, but?: PieceBelt): number;
}

const SEATS: Record<string, readonly P2[]> = {
  plateFact: [{ x: -13.6, z: 4 }, { x: 0, z: 6.6 }, { x: 13.6, z: 4 }],
  sphereFact: [1, 2, 3].map(i => ({ x: LOBES[i]![0], z: LOBES[i]![1] })),
  tesseractFact: [pol(90, 12.6), pol(210, 12.6), pol(330, 12.6)],
  powerPlant: [0, 1, 2].map(i => ({ x: COLUMNS[i]![0], z: COLUMNS[i]![1] })),
};
const PERCH: Record<string, P2> = { plateFact: { x: 15, z: -6.4 }, sphereFact: { x: LOBES[7]![0], z: LOBES[7]![1] }, tesseractFact: pol(270, 16.4), powerPlant: { x: COLUMNS[4]![0], z: COLUMNS[4]![1] } };
const cupY = (p: PieceInfo, s: P2): number => TOP + rockOf(p)!(s.x, s.z) - 0.35;
/** Which way a seat's shell opens: to the front on the clam, outwards elsewhere. */
const cupTurn = (p: PieceInfo, s: P2): number => (p.kind === 'plateFact' ? 0 : Math.atan2(s.x, s.z));

export function seatsOf(p: PieceInfo): Seat[] {
  return (SEATS[p.kind] ?? []).map(s => ({ x: s.x, y: cupY(p, s) + CUP_FLOOR + 0.05, z: s.z, faces: 'fixed' as const }));
}
export function perchOf(p: PieceInfo): { x: number; y: number; z: number } | null {
  const q = PERCH[p.kind];
  return q ? { x: q.x, y: TOP + rockOf(p)!(q.x, q.z) + 0.3, z: q.z } : null;
}

const onSign = (p: PieceInfo, x: number, z: number, more = 1.2): boolean =>
  p.mineSlots.some(s => Math.hypot(s.x - x, s.z - z) < 10.4 + more) ||
  (p.stubs.length > 0 && ((Math.abs(x - PLAQUE.inputs.x) < 6 + more && Math.abs(z - PLAQUE.inputs.z) < 9.6 + more) || (Math.abs(x - PLAQUE.product.x) < 5.8 + more && Math.abs(z - PLAQUE.product.z) < 9.2 + more)));

/** Inputs and the output: a groove in the sand, and an arch of coral where it runs into the building. */
function stubs(k: Kit): void {
  for (const s of k.p.stubs) {
    const e = { x: s.start.x + s.dir.x * (s.length - 2.6), z: s.start.z + s.dir.z * (s.length - 2.6) }, yaw = Math.atan2(s.dir.x, s.dir.z);
    if (k.far(e.x, e.z) < BELT.width / 2 + 3) continue;
    k.b.add(matt, new THREE.TorusGeometry(4.5, 1.15, 6, 14, Math.PI), { x: e.x, y: TOP - 0.9, z: e.z, yaw }, s.kind === 'input' ? R.peach : R.rose);
    k.b.add(matt, new THREE.CircleGeometry(3.9, 12, 0, Math.PI), { x: e.x + s.dir.x * 0.5, y: TOP - 0.9, z: e.z + s.dir.z * 0.5, yaw: yaw + Math.PI }, '#16222c');
  }
}

const RIB: Record<string, readonly [string, string]> = { plateFact: [R.shell, R.lip], sphereFact: [R.peach, R.rose], tesseractFact: [R.pearl, '#8fded0'], powerPlant: ['#4a4854', '#35333d'] };
/** Over every swim-through: an arch of coral at each mouth, ribs over the eel inside, polyps in the belt's colour on top. */
function trails(k: Kit): void {
  const rock = k.top.rock;
  if (!rock) return;
  const dot = new THREE.SphereGeometry(0.62, 7, 5), [c0, c1] = RIB[k.p.kind]!;
  const arch = (belt: PieceBelt, s: number, mouth: boolean): boolean => {
    const f = belt.at(s), lat = GAP / 2 + (mouth ? 0.5 : 0.2);
    if (![-1, 1].every(side => k.far(f.x - f.tz * side * lat, f.z + f.tx * side * lat, belt) > BELT.width / 2 + 1.5)) return false;
    k.b.add(matt, portalFrame({ s, x: f.x, z: f.z, tx: f.tx, tz: f.tz, y: f.y, entering: true, side: 0 }, { width: GAP, height: TUNNEL, round: true, bar: mouth ? 1.5 : 1.15, depth: mouth ? 2.6 : 1.5, foot: 0.4 }), undefined, mouth ? c1 : c0);
    return true;
  };
  for (const belt of k.belts) {
    let was = false, last = -99;
    for (let s = 0; s <= belt.length; s += 1.3) {
      const f = belt.at(s), h = TOP + rock(f.x, f.z), inside = h > f.y + TUNNEL * 0.8;
      if (h > f.y + TUNNEL + 0.25 && Math.round(s / 1.3) % 2 === 0) k.b.add(lamp, dot, { x: f.x, y: h + 0.2, z: f.z }, belt.color);
      if (inside !== was && s > 0) { if (arch(belt, s, true)) last = s; } else if (inside && s - last > 5.6 && arch(belt, s, false)) last = s;
      was = inside;
    }
  }
}

/** An anemone: a stalk, a swaying crown, pearls in its mouth. */
function anemone(k: Kit, x: number, z: number, r: number, color: string, tip: string, pearls: number, ph: number, moving = true): void {
  const y = k.y(x, z) - 0.3, h = r * 0.55;
  k.b.add(matt, lathe([[r * 0.42, 0], [r * 0.36, h * 0.6], [r * 0.5, h]], 12), { x, y, z }, color);
  k.b.add(matt, new THREE.CircleGeometry(r * 0.5, 12).rotateX(-Math.PI / 2), { x, y: y + h - 0.05, z }, tip);
  const parts = crown(r, Math.round(8 + r * 0.9), color, tip, k.rng);
  if (moving) {
    const c = sway(meshOf(matt, parts.map(g => [g, null] as const)), k.on ? 1.1 + ph * 0.2 : 0, 0.09, ph, ph > 1.5 ? 'x' : 'z');
    c.position.set(x, y + h - 0.2, z);
    k.movers.push(c);
  } else for (const g of parts) k.b.add(matt, g, { x, y: y + h - 0.2, z });
  for (let i = 0; i < pearls; i++) { const a = (i / Math.max(1, pearls)) * TAU + ph; k.b.add(wet, new THREE.SphereGeometry(r * 0.2, 10, 8), { x: x + (pearls > 1 ? Math.cos(a) * r * 0.2 : 0), y: y + h + r * 0.14, z: z + (pearls > 1 ? Math.sin(a) * r * 0.2 : 0) }, R.pearl); }
}

function seats(k: Kit, filled: number): void {
  SEATS[k.p.kind]!.forEach((s, i) => cup(k.b, s.x, cupY(k.p, s), s.z, cupTurn(k.p, s), i >= filled));
  // A flat stone for the worker to stand on.
  const q = perchOf(k.p)!;
  k.b.add(matt, blob(3.9, 1.1, 3.6, 0.12, 3, 1), { x: q.x, y: q.y - 1.05, z: q.z }, R.bone);
}

function plateFactory(k: Kit): void {
  // The giant clam itself: its lower valve is the whole building; the upper one gapes over its mantle and claps slowly.
  const { b } = k, hinge = { x: 0, z: -15.4 }, y = TOP + ROCK, second = k.variant % 2 === 1, speck = fbm(2.2, 12, 2);
  const mantle = blob(15.2, 2.1, 6.4, 0.1, 9, 3), pos = mantle.getAttribute('position') as THREE.BufferAttribute, col = new Float32Array(pos.count * 3);
  const m0 = new THREE.Color(second ? '#f3b9a2' : '#9fe3d6'), m1 = new THREE.Color(second ? '#9fe3d6' : '#c7a6dc'), m2 = new THREE.Color('#fbf3d6'), cc = new THREE.Color();
  for (let i = 0; i < pos.count; i++) { const v = speck(pos.getX(i), pos.getZ(i)), w = speck(pos.getX(i) * 3 + 40, pos.getZ(i) * 3); cc.copy(m0).lerp(m1, smoothstep(0.42, 0.6, v)); if (w > 0.62) cc.lerp(m2, 0.8); col.set([cc.r, cc.g, cc.b], i * 3); }
  mantle.setAttribute('color', new THREE.BufferAttribute(col, 3));
  b.add(matt, mantle, { x: 0, y: y - 0.2, z: -6 });
  const upper = sway(new THREE.Mesh(valve(20, 0.97, -4.6, second ? 15 : 12, second ? R.shellWarm : R.shell, second ? R.mauve : R.lip, 28, 8), wet), k.on ? 0.8 : 0, 0.12, 0.6, 'x');
  upper.position.set(hinge.x, y + 0.9, hinge.z);
  upper.rotation.x = -0.36; (upper.userData['move'] as { base: number }).base = -0.36;
  k.movers.push(upper);
  b.add(matt, blob(5.2, 2.6, 2.4, 0.15, 8, 1), { x: hinge.x, y: y - 0.6, z: hinge.z + 0.6 }, R.shellWarm);
}

function sphereFactory(k: Kit): void {
  // Round things: a dome of brain coral with a great anemone on it, three lower domes for the pearls, sponges like bubbles, each holding a pearl of its own.
  const { b } = k, second = k.variant % 2 === 1;
  anemone(k, LOBES[0]![0], LOBES[0]![1], 6.4, second ? R.mauve : R.rose, R.shell, 4, 0.2);
  for (const i of [4, 5, 6]) {
    const [x, z, r, h] = LOBES[i]!;
    if (k.top.rock!(x, z) < h - 1) continue;
    b.add(matt, new THREE.TorusGeometry(r * 0.42, r * 0.16, 6, 14).rotateX(Math.PI / 2), { x, y: TOP + h - 0.3, z }, R.bone);
    b.add(wet, new THREE.SphereGeometry(r * 0.38, 14, 10), { x, y: TOP + h + r * 0.2, z }, R.pearl);
  }
}

function tesseractFactory(k: Kit): void {
  // The palace: steps up to a table of coral, the tesseract alight in a cage of coral ribs above it, a great branching coral on the cage,
  // towers of shell with bridges to the cage, lights hanging from the bridges.
  const { b } = k, second = k.variant % 2 === 1, base = k.y(0, 0), light = k.on ? R.glow : R.glowDim, deck = base + 3.9;
  const bead = (x: number, y: number, z: number, r = 0.5): void => { b.add(lamp, new THREE.SphereGeometry(r, 6, 5), { x, y, z }, light); };
  b.add(matt, lathe([[1.7, 0], [1.15, 1.6], [1.15, 3], [2.4, 3.6]], 10), { y: base - 0.2 }, R.shellWarm);
  const table = lathe([[0.8, 0], [2.6, 0.35], [4.5, 0.95], [4.6, 1.3], [2.4, 1.1], [0.8, 1.15]], 24), tp = table.getAttribute('position') as THREE.BufferAttribute;
  for (let v = 0; v < tp.count; v++) { const a = Math.atan2(tp.getZ(v), tp.getX(v)), s = 1 + 0.07 * Math.cos(a * 8) * (Math.hypot(tp.getX(v), tp.getZ(v)) / 4.6); tp.setXYZ(v, tp.getX(v) * s, tp.getY(v), tp.getZ(v) * s); }
  table.computeVertexNormals();
  b.add(matt, table, { y: deck - 1.2 }, R.rose);
  // The cage, and the tesseract in it.
  const heart = deck + 5.2, apex = deck + 12.6, ribs = second ? 6 : 4;
  for (let i = 0; i < ribs; i++) {
    const a = (i / ribs) * TAU + Math.PI / 4, c = Math.cos(a), s = Math.sin(a), at = (r: number, y: number): { x: number; y: number; z: number } => ({ x: r * c, y, z: r * s });
    b.add(matt, tube([at(4, deck), at(6.3, heart - 1.5), at(6.4, heart + 1.6), at(4.2, apex - 2.6), at(0.4, apex)], 0.5, { sides: 5, segments: 14 }), undefined, i % 2 ? R.peach : R.rose);
  }
  const core = new Builder(), o = 3.5, n = 1.9, w = 0.7;
  core.box(lamp, n * 2, n * 2, n * 2, { y: -n }, '#c2ffd0');
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    if (sx > 0) core.box(wet, o * 2 + w, w, w, { y: sy * o - w / 2, z: sz * o }, R.tesseract);
    if (sy > 0) core.box(wet, w, o * 2 + w, w, { x: sx * o, y: -o - w / 2, z: sz * o }, R.tesseract);
    if (sz > 0) core.box(wet, w, w, o * 2 + w, { x: sx * o, y: sy * o - w / 2 }, R.tesseract);
    core.add(wet, tube([{ x: sx * n, y: sy * n, z: sz * n }, { x: sx * o, y: sy * o, z: sz * o }], 0.18, { sides: 4, segments: 1 }), undefined, R.pearl);
  }
  const lean = new THREE.Group(), float = bob(new THREE.Group(), k.on ? 1.3 : 0, 0.45, 0.4);
  lean.rotation.set(0.615, 0, Math.PI / 4);
  lean.add(spin(core.build(), k.on ? 0.8 : 0, 0.5));
  float.position.y = heart; (float.userData['move'] as { base: number }).base = heart;
  float.add(lean);
  k.movers.push(float);
  // The great coral on top: each fork forks again.
  const bush = (x: number, y: number, z: number, h: number, levels: number, color: string, thick = 0.075): void => {
    const { geo, tips } = branches(h, levels, 0.66, k.rng, thick);
    for (const g of geo) b.add(matt, g, { x, y, z }, color);
    for (const t of tips) bead(x + t.x, y + t.y, z + t.z, 0.44);
  };
  bush(0, apex - 0.3, 0, second ? 9.5 : 10.5, 2, second ? R.peach : R.rose, 0.1);
  // Towers of shell, bridges from them to the cage, lights hanging from the bridges.
  const towers: readonly (readonly [number, number])[] = second ? [[180, 14], [0, 18]] : [[180, 18], [0, 14]];
  for (const [a, h] of towers) {
    const q = pol(a, 17), y = k.y(q.x, q.z) - 0.4, sx = Math.cos((a * Math.PI) / 180);
    if (k.top.rock!(q.x, q.z) < ROCK - 1) continue;
    b.add(wet, turret(2.9, h, 7), { x: q.x, y, z: q.z }, a === 180 ? R.shell : R.shellWarm);
    bead(q.x, y + h * 1.03 + 0.4, q.z, 0.7);
    const from = { x: q.x - sx * 1.2, y: y + h * 0.62, z: 0 }, to = { x: sx * 6.4, y: heart + 1.4, z: 0 }, mid = { x: (from.x + to.x) / 2, y: Math.max(from.y, to.y) + 3.6, z: 0 };
    b.add(matt, tube([from, mid, to], 0.5, { sides: 5, segments: 12 }), undefined, R.shellWarm);
    for (const t of [0.5]) { const x = (1 - t) * (1 - t) * from.x + 2 * t * (1 - t) * mid.x + t * t * to.x, yy = (1 - t) * (1 - t) * from.y + 2 * t * (1 - t) * mid.y + t * t * to.y - 0.3, drop = 2 + (t === 0.5 ? 1.2 : 0); b.box(matt, 0.14, drop, 0.14, { x, y: yy - drop, z: 0 }, R.bone); bead(x, yy - drop - 0.5, 0, 0.8); }
  }
}

function powerPlant(k: Kit, low: THREE.Material): void {
  // An organ of basalt columns; tall thin smokers on the middle one breathe light and bubbles, jellyfish drift in the warmth.
  const { b } = k, second = k.variant % 2 === 1, shades = ['#302e38', '#3b3944', '#28262f', '#34323c'];
  COLUMNS.forEach((c, i) => {
    const [x, z, r, h, turn] = c;
    b.add(low, new THREE.CylinderGeometry(r * 0.985, r * 1.02, h + 0.8, 6).translate(0, (h + 0.8) / 2, 0), { x, y: TOP - 0.8, z, yaw: Math.PI / 6 - turn }, shades[i % 4]!);
    if (i > 2 && i !== 4) b.add(lamp, new THREE.TorusGeometry(r * 0.7, 0.2, 4, 6).rotateX(Math.PI / 2), { x, y: TOP + h + 0.03, z, yaw: Math.PI / 6 - turn + Math.PI / 6 }, k.on ? R.ventHot : '#a4651c');
  });
  const top = TOP + COLUMNS[3]![3];
  const chimneys: readonly (readonly [number, number, number, number])[] = second ? [[-1.4, -1.2, 2.3, 19], [2.6, 0.6, 1.7, 13.5], [-0.2, 2.9, 1.5, 9.5], [-3.3, 1.6, 1.2, 6]] : [[-1, -1, 2.4, 17.5], [2.6, 1, 1.8, 12], [-1.6, 2.7, 1.4, 7.5]];
  chimneys.forEach(([x, z, r, h], i) => {
    const y = top - 0.3;
    b.add(matt, lathe([[r * 1.45, 0], [r * 1.1, h * 0.22], [r * 1.18, h * 0.5], [r * 0.9, h * 0.78], [r * 1.05, h], [r * 0.66, h], [r * 0.6, h * 0.7]], 9), { x, y, z, yaw: i * 1.7 }, R.basalt);
    b.add(lamp, new THREE.CircleGeometry(r * 0.7, 10).rotateX(-Math.PI / 2), { x, y: y + h - 0.35, z }, k.on ? R.vent : '#c98f2c');
    b.add(lamp, new THREE.TorusGeometry(r * 0.92, 0.3, 4, 12).rotateX(Math.PI / 2), { x, y: y + h + 0.02, z }, k.on ? R.ventHot : '#a4651c');
    for (const t of [0.3, 0.55]) b.add(lamp, new THREE.TorusGeometry(r * (1.16 - t * 0.2), 0.14, 4, 10).rotateX(Math.PI / 2), { x, y: y + h * t, z }, k.on ? R.ventHot : '#8a5218');
    const bub = new Builder();
    for (let j = 0; j < 4; j++) bub.add(wet, new THREE.SphereGeometry(0.34 + (j % 3) * 0.14, 6, 5), { x: Math.sin(j * 2.4) * r * 0.5, y: j * 2.3, z: Math.cos(j * 1.7) * r * 0.5 }, R.foam);
    const m = rise(bub.build().children[0]!, k.on ? 0.3 + i * 0.05 : 0, 2.3, i * 0.37);
    m.position.set(x, y + h + 0.5, z); (m.userData['move'] as { base: number }).base = y + h + 0.5;
    m.userData['shadow'] = false;
    k.movers.push(m);
  });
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
  jelly(-7, 3.2, top + 12, 2.5, 0.3);
  jelly(6.2, -4.4, top + 8, 2, 2.2);
  if (second) jelly(2, 7, top + 15.5, 1.6, 4.1);
}

const shaft = new THREE.MeshBasicMaterial({ color: '#7fefff', transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
function mineWorks(k: Kit): void {
  const { b, p } = k, c = p.hexCentres[0]!, n = Number(p.kind.slice(-1));
  // Light comes up out of the hole: a ring low on its wall, a faint column above it.
  b.add(lamp, new THREE.TorusGeometry(HOLE - 2.6, 0.32, 5, 44).rotateX(Math.PI / 2), { x: c.x, y: TOP - 0.9, z: c.z }, '#9af6ff');
  b.add(lamp, new THREE.TorusGeometry(HOLE - 6.4, 0.22, 5, 36).rotateX(Math.PI / 2), { x: c.x, y: TOP - 2.3, z: c.z }, '#4fc4ee');
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(HOLE - 1.6, HOLE - 4.2, 15, 32, 1, true).translate(c.x, TOP + 5, c.z), shaft);
  beam.userData['shadow'] = false;
  k.movers.push(beam);
  // Ore: light green crystals standing out of the walls and up from the deep.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + k.rng() * 0.3, r = i % 2 ? 9.2 + k.rng() * 2.6 : 2 + k.rng() * 5.5, x = c.x + r * Math.cos(a), z = c.z + r * Math.sin(a), s = (i % 2 ? 1.5 : 2.1) + k.rng() * 1.1;
    b.add(i % 4 === 0 ? lamp : wet, new THREE.OctahedronGeometry(1, 0), { x, y: k.y(x, z) + s * 0.7, z, yaw: k.rng() * 3, pitch: (k.rng() - 0.5) * 0.7, scale: [s * 0.62, s * 1.25, s * 0.62] }, i % 4 === 0 ? '#d2ffc4' : R.ore);
  }
  const ways = grooves(p);
  // Kelp, more of it on the richer mines: only where it stands in front of no sign from any side.
  const spots = ([[38, 32], [41, -32]] as const).slice(0, n - 1);
  spots.forEach(([x, z], i) => {
    if (p.mineSlots.some(s => Math.hypot(s.x - x, s.z - z) < 24) || ways.some(w => distToLine(w.line, x, z) < 6.5)) return;
    const g = sway(new THREE.Mesh(grass(7, 8 + i, k.rng, R.kelpDark, R.kelp), matt), 0.9, 0.11, i * 1.3, i % 2 ? 'x' : 'z');
    g.position.set(x, TOP - 0.2, z);
    k.movers.push(g);
    b.add(matt, blob(2.2, 1.3, 2, 0.25, i + 9, 1), { x, y: TOP - 0.25, z }, R.rock);
  });
}

function blankLife(k: Kit): void {
  // One small thing on each kind of blank, and only where no belt lies.
  const { b, variant } = k, clear = (x: number, z: number, r: number): boolean => k.far(x, z) > r + BELT.width / 2 + 0.8;
  const at = (x: number, z: number): number => k.y(x, z);
  switch (variant % 5) {
    case 0: // a starfish
      if (clear(3, -2, 4.6)) b.add(matt, starfish(4.4), { x: 3, y: at(3, -2) - 0.15, z: -2, yaw: 0.4 }, '#f39a8c');
      break;
    case 1: // a rock with weed
      if (clear(-3, 2, 5)) {
        b.add(matt, blob(4.6, 2.8, 3.9, 0.3, 2, 2), { x: -3, y: TOP - 0.3, z: 2 }, '#8fa0a6');
        const g = sway(new THREE.Mesh(grass(7, 8, k.rng, R.kelpDark, R.kelp), matt), 1, 0.12, 0.5);
        g.position.set(-2, TOP + 1.5, 1.6); k.movers.push(g);
      }
      break;
    case 2: // an open clam with its pearl
      if (clear(6, -5, 4.6)) { b.add(wet, valve(4.8, 1.2, 1.1, 8, R.pearl, R.lip, 12, 4), { x: 6, y: at(6, -5) + 1.1, z: -7.6 }); b.add(wet, valve(4.8, 1.2, -1.4, 8, R.shell, R.lip, 12, 4), { x: 6, y: at(6, -5) + 1.3, z: -7.6, pitch: -0.8 }); b.add(wet, new THREE.SphereGeometry(1.2, 10, 8), { x: 6, y: at(6, -5) + 1.1, z: -4.6 }, R.pearl); }
      break;
    case 3: // a brain coral
      if (clear(2, 3, 5)) {
        const g = blob(4.8, 3.3, 4.3, 0.07, 6, 2), pos = g.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), f = 1 + 0.05 * Math.sin(x * 2.3 + Math.sin(z * 1.7) * 2.2) * (y > 0.3 ? 1 : 0); pos.setXYZ(i, x * f, y * f, z * f); }
        g.computeVertexNormals();
        b.add(matt, g, { x: 2, y: TOP - 0.4, z: 3 }, '#e59ab8');
      }
      break;
    default: // a tuft of sea grass
      if (clear(-5, -3, 3)) { const g = sway(new THREE.Mesh(grass(8, 8.5, k.rng, R.kelpDark, R.kelp), matt), 1.05, 0.12, 0.2); g.position.set(-5, at(-5, -3) - 0.2, -3); k.movers.push(g); }
  }
}

/** The body of a building as a skin over the sand: belts cut their swim-throughs in it. */
function skin(p: PieceInfo, top: Top): THREE.BufferGeometry {
  const rock = top.rock!, cz = p.kind === 'plateFact' ? 0.5 : 0, rings = 28, n = 76, step = 0.88, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= rings; i++) for (let j = 0; j < n; j++) { const a = (j / n) * TAU, x = i * step * Math.cos(a), z = cz + i * step * Math.sin(a), h = rock(x, z); pos.push(x, h > 0.03 ? TOP + h : TOP - 1.4, z); uv.push(x, z); }
  for (let i = 0; i < rings; i++) for (let j = 0; j < n; j++) { const a = i * n + j, c = i * n + ((j + 1) % n), d = a + n, e = c + n; if (i === 0) idx.push(a, e, d); else idx.push(a, c, d, c, e, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

export function buildPiece(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[], filled: number): THREE.Object3D {
  const top = topOf(p, variant), b = new Builder(), building = top.rock !== null, mine = p.mineSlots.length > 0, ways = grooves(p).map(w => w.line);
  const samples = belts.map(bl => { const pts: P2[] = []; for (let q = bl.s0; q <= bl.s1; q += 1.4) { const f = bl.at(q); pts.push({ x: f.x, z: f.z }); } return { belt: bl, pts }; });
  const far = (x: number, z: number, but?: PieceBelt): number => { let d = Infinity; for (const sm of samples) if (sm.belt !== but) for (const q of sm.pts) d = Math.min(d, Math.hypot(q.x - x, q.z - z)); return d; };
  const way = (x: number, z: number): number => { let d = Infinity; for (const l of ways) d = Math.min(d, distToLine(l, x, z)); return d; };
  const sand = (x: number, z: number): number => {
    const rock = top.rock ? top.rock(x, z) : 0, hole = top.hole ? top.hole(x, z) : 0, w = way(x, z);
    let near = Math.min(far(x, z), w + 1);
    for (const s of p.mineSlots) near = Math.min(near, Math.hypot(s.x - x, s.z - z) - 5);
    return TOP + top.sand(x, z) * smoothstep(4.6, 9.5, near) * (1 - smoothstep(0, 1, rock)) * (hole !== 0 ? 0 : 1) - hole - GROOVE * smoothstep(4.3, 2.9, w) * smoothstep(1, 0.2, rock) * (hole > 0.01 ? 0 : 1) * smoothstep(BELT.width / 2 + 0.5, BELT.width / 2 + 2, far(x, z));
  };
  const y = (x: number, z: number): number => Math.max(sand(x, z), TOP + (top.rock ? top.rock(x, z) : 0));
  const k: Kit = { p, b, belts, variant, rng, top, on: filled > 0, movers: [], y, far };
  b.add(top.material, mapUv(hexGround(p, { height: sand, rim: TOP, band: 5, step: building ? 2 : mine ? 2.2 : 3 }), top.painted));
  if (building) {
    const cut = { round: true, width: GAP, height: TUNNEL, inside: '#182028' } as const;
    if (p.kind === 'powerPlant') powerPlant(k, tunnelMaterial(matt, belts, cut));
    else b.add(tunnelMaterial(top.material, belts, cut), mapUv(skin(p, top), top.painted));
    stubs(k); trails(k); seats(k, filled);
  }
  if (p.kind === 'plateFact') plateFactory(k);
  else if (p.kind === 'sphereFact') sphereFactory(k);
  else if (p.kind === 'tesseractFact') tesseractFactory(k);
  else if (mine) mineWorks(k);
  else if (!building) blankLife(k);
  const root = b.build(p.kind);
  for (const m of k.movers) root.add(m);
  return root;
}
