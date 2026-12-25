// Clockwork: the loose parts. Belts are enamelled link chains running between steel rails; Control
// Modules are little clock dials that drop into the rings of a movement; the worker is a wind-up
// automaton; the Teleporter a ring with a hairspring spinning in it; the material is verdigris.

import * as THREE from 'three';
import { Builder, canvasTexture, sweepBelt } from '../../lib/solid';
import { FACE_VIEWER, type Material, type Parts, type PieceBelt } from '../../lib/types';
import { TAU, byColor, lathe, lying, numberFace, signShape, standing, tube } from '../_shared-E/kit';
import { BED, BELT } from './buildings';
import { E, M, enamel, lamp, metal, spin, swing, wheel, wood } from './mats';

export const SPEED = 11;
const LINK = 5.2;
const ACROSS = 0.9 + 6.6 + 0.9;

/** One link, in greys (the enamel's colour comes from the material): a chevron of a joint, pointing the way it runs. */
const links = canvasTexture(128, 256, (g, w, h) => {
  const top0 = (0.9 / ACROSS) * h, top1 = h - top0;
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, '#c4c4c4'); grad.addColorStop(0.5, '#ffffff'); grad.addColorStop(1, '#ffffff');
  g.fillStyle = '#8d8d8d'; g.fillRect(0, 0, w, h);
  // The link's face slides with the joint, so the gradient follows the chevron.
  const depth = 0.36 * w, joint = 0.16 * w;
  for (let y = Math.floor(top0); y < top1; y++) {
    const k = 1 - Math.abs((y - h / 2) / ((top1 - top0) / 2)), shift = depth * k;
    g.save(); g.translate(shift, 0); g.fillStyle = grad; g.fillRect(-w, y, w * 3, 1.5);
    g.restore();
  }
  for (const dx of [-w, 0, w]) {
    g.beginPath(); g.moveTo(dx + joint, top0); g.lineTo(dx + joint + depth, h / 2); g.lineTo(dx + joint, top1);
    g.strokeStyle = '#141414'; g.lineWidth = w * 0.085; g.lineJoin = 'miter'; g.stroke();
    g.beginPath(); g.moveTo(dx + joint, 0); g.lineTo(dx + joint, top0); g.moveTo(dx + joint, top1); g.lineTo(dx + joint, h);
    g.strokeStyle = '#2a2a2a'; g.lineWidth = w * 0.07; g.stroke();
    // A rivet on each side of the link.
    for (const y of [top0 + (top1 - top0) * 0.13, top1 - (top1 - top0) * 0.13]) { g.beginPath(); g.arc(dx + joint + w * 0.5, y, w * 0.05, 0, TAU); g.fillStyle = '#5c5c5c'; g.fill(); }
  }
}, { repeat: true });
links.repeat.set(1 / LINK, 1 / ACROSS);

const chain = byColor(color => new THREE.MeshStandardMaterial({ color, map: links, bumpMap: links, bumpScale: 0.9, roughness: 0.42, metalness: 0, envMapIntensity: 0.35 }));
const glaze = byColor(color => new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0, envMapIntensity: 0.45 }));
const glow = byColor(color => new THREE.MeshBasicMaterial({ color, toneMapped: false }));

/** Move the links: the same for every belt. */
export function runBelts(t: number): void { links.offset.x = -((t * SPEED) / LINK) % 1; }

function belt(b: PieceBelt): THREE.Object3D {
  const g = new Builder();
  g.add(chain(b.color), sweepBelt(b, [[-3.3, 0.6], [-3.3, BED], [3.3, BED], [3.3, 0.6]], { closed: false, step: 1.3 }));
  for (const s of [-1, 1]) g.add(metal, sweepBelt(b, s < 0 ? [[-4.3, 0], [-4.3, BELT.height], [-3.3, BELT.height], [-3.3, 0]] : [[3.3, 0], [3.3, BELT.height], [4.3, BELT.height], [4.3, 0]], { caps: true, step: 1.3 }), undefined, M.rail);
  // A loose end is closed with a sprocket; a joined one runs on.
  for (const [e, s, out] of [[b.prev, b.s0 + 1.1, -1], [b.next, b.s1 - 1.1, 1]] as const) {
    if (e.joins !== 'none') continue;
    const f = b.at(s), yaw = Math.atan2(-f.tx, -f.tz);
    g.box(metal, 9.6, 2.5, 1.1, { x: f.x + f.tx * out * 0.9, y: f.y, z: f.z + f.tz * out * 0.9, yaw }, M.gun);
    g.add(metal, new THREE.CylinderGeometry(1.15, 1.15, 6.4, 10).rotateZ(Math.PI / 2), { x: f.x - f.tx * out * 0.3, y: f.y + 1.2, z: f.z - f.tz * out * 0.3, yaw }, M.brassDeep);
    for (const side of [-1, 1]) g.add(metal, wheel(9, 2.3, 0.7), { x: f.x - f.tz * side * 5.05 - f.tx * out * 0.3, y: f.y + 1.75, z: f.z + f.tx * side * 5.05 - f.tz * out * 0.3, roll: Math.PI / 2, yaw }, M.brass);
  }
  return g.build('belt');
}

const DIAL = { fill: '#fff5dc', stroke: '#24160a', strokeWidth: 0.075, ticks: 36, scale: 0.92 } as const;
const controlModule: NonNullable<Parts['controlModule']> = (m, seat) => {
  const g = new Builder();
  g.add(glaze(m.color), lathe([[5.3, 0], [6.2, 0.3], [6.2, 2.3], [5.7, 2.78], [0.01, 2.78]], 32));
  g.add(metal, lathe([[6.42, 0], [6.42, 0.62], [6.2, 0.7]], 32), {}, M.brass);
  g.add(metal, new THREE.TorusGeometry(5.95, 0.4, 6, 32).rotateX(Math.PI / 2), { y: 2.72 }, M.brass);
  const out = g.build('dial'), face = new THREE.Group();
  face.name = seat ? FACE_VIEWER : 'number';
  face.position.y = 2.84;
  face.add(numberFace(m.n, 11.2, DIAL));
  out.add(face);
  return out;
};

/** A wind-up worker: an enamelled bell of a body, a brass head, and the key turning in its back. */
function meeple(color: string): THREE.Object3D {
  const g = new Builder();
  g.add(glaze(color), lathe([[4.2, 0], [4.3, 0.5], [3.7, 3.2], [2.5, 6.6], [2.25, 7.8], [3.05, 9.3], [2.9, 10.6], [1.3, 11.6], [0.01, 11.7]], 22));
  g.add(metal, lathe([[4.55, 0], [4.55, 0.55], [4.3, 0.7]], 22), {}, M.brass);
  g.add(metal, new THREE.TorusGeometry(2.42, 0.34, 6, 20).rotateX(Math.PI / 2), { y: 7.5 }, M.brass);
  g.add(metal, new THREE.SphereGeometry(2.5, 18, 12), { y: 13.6 }, M.brass);
  g.add(metal, lathe([[2.9, 0], [2.9, 0.3], [1.9, 0.4], [1.75, 2.5], [0.01, 2.6]], 16), { y: 15.3 }, M.gun);
  for (const s of [-1, 1]) {
    g.add(metal, tube([{ x: s * 2.9, y: 9.9, z: 0 }, { x: s * 4.2, y: 8, z: 0.8 }, { x: s * 4.1, y: 5.6, z: 1.8 }], 0.55, { sides: 6 }), undefined, M.brass);
    g.add(metal, new THREE.SphereGeometry(0.85, 8, 6), { x: s * 4.1, y: 5.4, z: 1.9 }, M.steel);
    g.add(enamel, new THREE.SphereGeometry(0.42, 8, 6), { x: s * 0.95, y: 14, z: 2.25 }, E.ebony);
  }
  const out = g.build('automaton'), key = new Builder();
  key.cylinder(metal, 0.4, 4.4, {}, { sides: 6, color: M.steel });
  for (const s of [-1, 1]) key.add(metal, new THREE.TorusGeometry(1.5, 0.42, 6, 14), { x: s * 1.75, y: 5.4, scale: [1, 1.15, 1] }, M.brass);
  // The key stands out of the back and up past the shoulder, so it shows from the front.
  const tip = new THREE.Group();
  tip.position.set(0, 9.2, -2.2); tip.rotation.x = -0.75;
  tip.add(spin(key.build(), 2.2, 0.5));
  out.add(tip);
  return out;
}

/** A ring in the player's colour, tipped towards the building, a glowing hairspring winding into its dark: what goes in comes out elsewhere. */
function teleporter(color: string, buffer: 'input' | 'output'): THREE.Object3D {
  const g = new Builder(), yc = 5.2, lean = 1.0;
  g.add(metal, lathe([[3.6, 0], [3.6, 0.5], [2.2, 1], [1.3, 2.6], [1.7, 3.3]], 14), { x: -0.6 }, M.brass);
  const out = g.build('teleporter'), ring = new Builder();
  ring.add(glaze(color), new THREE.TorusGeometry(4.25, 1.05, 10, 32).rotateX(Math.PI / 2));
  ring.add(metal, wheel(24, 5.5, 0.7, { bore: 4.6 }), { y: -0.75 }, M.brass);
  ring.add(enamel, new THREE.CircleGeometry(3.5, 28).rotateX(-Math.PI / 2), { y: 0.1 }, '#0b0a10');
  ring.add(metal, new THREE.CircleGeometry(4.4, 28).rotateX(Math.PI / 2), { y: -0.4 }, M.brassDeep);
  const face = ring.build(), coil: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i <= 70; i++) { const a = (i / 70) * TAU * 2.6, r = 0.4 + (i / 70) * 2.9; coil.push({ x: r * Math.cos(a), y: 0.32, z: r * Math.sin(a) }); }
  const sp = new THREE.Mesh(tube(coil, 0.27, { sides: 4, segments: 90 }), glow(color));
  sp.userData['shadow'] = false;
  face.add(spin(sp, buffer === 'input' ? 2.4 : -2.4, 0.3));
  // Tipped about z: its face looks up and along +x, to the building.
  face.position.set(-0.3, yc, 0); face.rotation.z = -lean;
  out.add(face);
  return out;
}

/** Verdigris: the greener, the more it is worth. */
function material(m: Material): THREE.Object3D {
  const g = new Builder();
  if (m === 'ore') {
    // A raw lump: a three-sided shard with two smaller ones leaning on it.
    const shard = (r: number, h: number): THREE.BufferGeometry => new THREE.CylinderGeometry(r * 0.34, r, h, 3, 1).translate(0, h / 2, 0);
    g.add(enamel, shard(6.4, 4.6), { yaw: Math.PI }, E.ore);
    g.add(enamel, shard(3.2, 3), { x: 3.4, z: 2.3, yaw: 0.5, roll: 0.25 }, '#7fcf6c');
    g.add(enamel, shard(2.6, 2.4), { x: -3.6, z: 1.9, yaw: 2.2, roll: -0.3 }, '#b3eca2');
    g.add(metal, new THREE.TetrahedronGeometry(1), { x: 0.4, y: 4.3, z: -0.4 }, M.rose);
  } else if (m === 'plate') {
    g.add(enamel, lying(signShape('plate', 15.5), 2.3, 0.35), {}, E.plate);
    for (const [x, z] of [[-5.6, 3.6], [1.9, 3.6], [-1.9, -3.6], [5.6, -3.6]] as const) g.add(metal, new THREE.SphereGeometry(0.75, 8, 5, 0, TAU, 0, Math.PI / 2), { x, y: 2.25, z }, M.brass);
    g.add(enamel, lying(signShape('plate', 8.5), 0.3), { y: 2.3 }, '#5cba54');
  } else if (m === 'sphere') {
    g.add(enamel, new THREE.SphereGeometry(3.85, 28, 18), { y: 4 }, E.sphere);
    g.add(metal, new THREE.TorusGeometry(4.9, 0.42, 6, 36).rotateX(Math.PI / 2), { y: 4, roll: 0.32, pitch: 0.12 }, M.brass);
    g.add(metal, lathe([[2.2, 0], [2.2, 0.35], [1.2, 0.7]], 14), {}, M.brass);
  } else {
    // The prize: a cube within a cube, turning above its foot, the inner one alight.
    g.add(metal, lathe([[3.3, 0], [3.3, 0.4], [1.6, 0.9], [0.01, 0.9]], 16), {}, M.brass);
    const out = g.build(m), c = new Builder(), o = 3.3, i = 1.8, bar = 0.8;
    c.box(enamel, i * 2, i * 2, i * 2, { y: -i }, E.tesseract);
    c.box(lamp, i * 2 + 0.06, 0.34, i * 2 + 0.06, { y: -0.17 }, '#7dffa0');
    c.box(lamp, 0.34, i * 2 + 0.06, i * 2 + 0.06, { y: -i - 0.03 }, '#7dffa0');
    c.box(lamp, i * 2 + 0.06, i * 2 + 0.06, 0.34, { y: -i - 0.03 }, '#7dffa0');
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      c.add(metal, tube([{ x: sx * i, y: sy * i, z: sz * i }, { x: sx * o, y: sy * o, z: sz * o }], 0.26, { sides: 4, segments: 1 }), undefined, M.brass);
      if (sx > 0) c.box(enamel, o * 2 + bar, bar, bar, { y: sy * o - bar / 2, z: sz * o }, '#17521f');
      if (sy > 0) c.box(enamel, bar, o * 2 + bar, bar, { x: sx * o, y: -o - bar / 2, z: sz * o }, '#17521f');
      if (sz > 0) c.box(enamel, bar, bar, o * 2 + bar, { x: sx * o, y: sy * o - bar / 2 }, '#17521f');
      c.add(metal, new THREE.SphereGeometry(0.75, 6, 5), { x: sx * o, y: sy * o, z: sz * o }, M.brass);
    }
    const lean = new THREE.Group();
    lean.position.y = 6.2; lean.rotation.set(0.615, 0, Math.PI / 4);
    lean.add(spin(c.build(), 0.9, 0.4));
    out.add(lean);
    return out;
  }
  return g.build(m);
}

function powerToken(): THREE.Object3D {
  const g = new Builder();
  g.add(metal, lathe([[11, 0], [11, 2.4], [9.6, 2.4], [9.4, 2], [0.01, 2]], 48), {}, M.brass);
  for (let i = 0; i < 48; i++) g.box(metal, 0.5, 2.2, 0.5, { x: 11 * Math.cos((i / 48) * TAU), y: 0.1, z: 11 * Math.sin((i / 48) * TAU), yaw: -(i / 48) * TAU }, M.brassDeep);
  g.add(enamel, new THREE.CircleGeometry(9.4, 40).rotateX(-Math.PI / 2), { y: 2.04 }, E.yellow);
  g.add(enamel, lying(signShape('bolt', 14), 0.35), { y: 2.05 }, '#2a1b06');
  return g.build('powerToken');
}

/** A metronome: whoever it stands before sets the pace. */
function startingPlayer(): THREE.Object3D {
  const g = new Builder();
  g.add(wood, new THREE.CylinderGeometry(5.4, 15.5, 28, 4, 1).rotateY(Math.PI / 4).translate(0, 17, 0), {}, E.walnut);
  g.box(wood, 27, 3, 27, {}, E.walnutDark);
  g.box(metal, 28, 0.6, 28, { y: 3 }, M.brass);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(metal, new THREE.SphereGeometry(2, 10, 8), { x: sx * 11.5, y: 0.6, z: sz * 11.5 }, M.brass);
  g.add(metal, lathe([[4.6, 0], [4.6, 0.9], [2, 1.9], [1.2, 3.2], [2, 4.4], [0.01, 5.6]], 16), { y: 31 }, M.brass);
  g.add(metal, standing(signShape('tesseract', 6), 0.8), { y: 38.6 }, M.brass);
  g.box(enamel, 6.4, 19, 0.3, { y: 8, z: 10.96 - 5 * 0.255 + 0.1, pitch: -0.2497 }, E.cream);
  for (let i = 0; i < 8; i++) g.box(enamel, i % 2 ? 2.2 : 3.6, 0.35, 0.2, { y: 10 + i * 2.1, z: 10.96 - (7 + i * 2.1) * 0.255 + 0.3, pitch: -0.2497 }, E.ebony);
  const out = g.build('metronome'), rod = new Builder();
  rod.box(metal, 0.7, 24, 0.5, { y: 0 }, M.steel);
  rod.add(metal, lathe([[2.6, 0], [3, 0.8], [3, 3], [2.6, 3.8], [0.01, 3.8]], 6), { y: 14, z: 0.2 }, M.brass);
  const arm = swing(rod.build(), 3.1, 0.42, 0, 'z'), tip = new THREE.Group();
  tip.position.set(0, 6.4, 10.96 - 3.4 * 0.255 + 0.9); tip.rotation.x = -0.2497;
  tip.add(arm);
  out.add(tip);
  return out;
}

/** A watchmaker's tray of walnut: eighteen brass-ringed wells on dark felt, the owner's colour along its sides. */
const trayPlace = (n: number): { x: number; z: number } => ({ x: (((n - 1) % 3) - 1) * 23, z: (Math.floor((n - 1) / 3) - 2.5) * 21.6 });
function moduleTray(color: string, inTray: readonly number[]): THREE.Object3D {
  const g = new Builder(), W = 78, L = 140, top = new THREE.Shape();
  top.moveTo(-W / 2 + 5, -L / 2); top.lineTo(W / 2 - 5, -L / 2); top.quadraticCurveTo(W / 2, -L / 2, W / 2, -L / 2 + 5); top.lineTo(W / 2, L / 2 - 5); top.quadraticCurveTo(W / 2, L / 2, W / 2 - 5, L / 2);
  top.lineTo(-W / 2 + 5, L / 2); top.quadraticCurveTo(-W / 2, L / 2, -W / 2, L / 2 - 5); top.lineTo(-W / 2, -L / 2 + 5); top.quadraticCurveTo(-W / 2, -L / 2, -W / 2 + 5, -L / 2);
  for (let n = 1; n <= 18; n++) { const q = trayPlace(n), h = new THREE.Path(); h.absarc(q.x, -q.z, 7.3, 0, TAU, true); top.holes.push(h); }
  g.add(wood, new THREE.ExtrudeGeometry(top, { depth: 3.6, bevelEnabled: true, bevelSize: 0.5, bevelThickness: 0.5, bevelSegments: 1, bevelOffset: -0.5, curveSegments: 14 }).rotateX(-Math.PI / 2).translate(0, 1.7, 0), {}, E.walnut);
  g.box(wood, W - 1, 1.6, L - 1, {}, E.walnutDark);
  g.add(enamel, new THREE.PlaneGeometry(W - 6, L - 6).rotateX(-Math.PI / 2), { y: 1.75 }, E.felt);
  for (let n = 1; n <= 18; n++) { const q = trayPlace(n); g.add(metal, lathe([[8.2, 0], [8.1, 0.3], [7.4, 0.3], [7.3, 0]], 28), { x: q.x, y: 5.3, z: q.z }, M.brass); }
  for (const s of [-1, 1]) g.box(glaze(color), 1.9, 0.5, L - 16, { x: s * (W / 2 - 2.6), y: 5.35 });
  for (const s of [-1, 1]) { g.box(metal, 0.45, 0.3, L - 16, { x: s * (W / 2 - 4.6), y: 5.3 }, M.brass); g.box(metal, W - 9.2, 0.3, 0.45, { y: 5.3, z: s * (L / 2 - 8) }, M.brass); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.cylinder(metal, 1.5, 0.5, { x: sx * (W / 2 - 2.6), y: 5.4, z: sz * (L / 2 - 3.6) }, { sides: 12, color: M.brass });
  const out = g.build('tray');
  for (const n of inTray) { const q = trayPlace(n), d = controlModule({ n, color, owner: 'blue' }, null); d.position.set(q.x, 1.8, q.z); out.add(d); }
  return out;
}

const PIPS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};
/** A brass cube with enamel faces, its pips garnets. */
function die(value: number): THREE.Object3D {
  const g = new Builder(), S = 16, h = S / 2;
  g.add(metal, new THREE.BoxGeometry(S - 0.3, S - 0.3, S - 0.3), { y: h }, M.brass);
  const rest = [1, 2, 3, 4, 5, 6].filter(v => v !== value && v !== 7 - value), l = rest[0]!, r = rest.find(v => v !== l && v !== 7 - l)!;
  // Faces as [value, turn that brings +y to the face's normal].
  const faces: readonly (readonly [number, THREE.Euler])[] = [
    [value, new THREE.Euler(0, 0, 0)], [7 - value, new THREE.Euler(Math.PI, 0, 0)], [l, new THREE.Euler(0, 0, -Math.PI / 2)], [7 - l, new THREE.Euler(0, 0, Math.PI / 2)], [r, new THREE.Euler(Math.PI / 2, 0, 0)], [7 - r, new THREE.Euler(-Math.PI / 2, 0, 0)],
  ];
  const plate = new THREE.BoxGeometry(S - 2.6, 0.4, S - 2.6).translate(0, h - 0.1, 0), pip = new THREE.SphereGeometry(1.45, 12, 6, 0, TAU, 0, Math.PI / 2).scale(1, 0.55, 1);
  for (const [v, e] of faces) {
    const m = new THREE.Matrix4().makeTranslation(0, h, 0).multiply(new THREE.Matrix4().makeRotationFromEuler(e));
    g.add(enamel, plate, m, E.cream);
    for (const [x, z] of PIPS[v]!) g.add(enamel, pip.clone().translate(x * 3.5, h + 0.1, z * 3.5), m, E.garnet);
  }
  return g.build('die');
}

/** The back of a Leverage card: engine turning in gold on deep green, a lever on its fulcrum in the middle. */
function cardBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  const bg = g.createRadialGradient(w / 2, h / 2, w * 0.1, w / 2, h / 2, h * 0.62);
  bg.addColorStop(0, '#14382f'); bg.addColorStop(1, '#081a17');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  const gold = (a: number): string => `rgba(226,186,104,${a})`;
  g.lineJoin = 'round';
  // Rosettes: a pen on a wheel rolling in a wheel.
  const rosette = (cx: number, cy: number, R: number, p: number, q: number, d: number, alpha: number, lw: number): void => {
    g.beginPath();
    for (let i = 0; i <= 3000; i++) {
      const t = (i / 3000) * TAU * q, r = (R * q) / p, x = cx + (R - r) * Math.cos(t) + d * r * Math.cos(((R - r) / r) * t), y = cy + (R - r) * Math.sin(t) - d * r * Math.sin(((R - r) / r) * t);
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.strokeStyle = gold(alpha); g.lineWidth = lw; g.stroke();
  };
  rosette(w / 2, h / 2, w * 0.36, 17, 3, 1.7, 0.5, 1.1);
  rosette(w / 2, h / 2, w * 0.3, 13, 5, 0.9, 0.8, 1.2);
  for (const [x, y] of [[0.19, 0.14], [0.81, 0.14], [0.19, 0.86], [0.81, 0.86]] as const) rosette(w * x, h * y, w * 0.085, 7, 2, 0.9, 0.75, 1);
  // The frame.
  const frame = (m: number, lw: number, a: number): void => { g.beginPath(); g.roundRect(m, m, w - 2 * m, h - 2 * m, m * 0.9); g.strokeStyle = gold(a); g.lineWidth = lw; g.stroke(); };
  frame(w * 0.045, w * 0.012, 1); frame(w * 0.066, w * 0.004, 0.8);
  for (let i = 0; i < 40; i++) { const t = i / 40, y = h * 0.09 + t * h * 0.82; for (const x of [w * 0.056, w * 0.944]) { g.beginPath(); g.arc(x, y, w * 0.0035, 0, TAU); g.fillStyle = gold(0.9); g.fill(); } }
  // The emblem.
  g.beginPath(); g.arc(w / 2, h / 2, w * 0.2, 0, TAU); g.fillStyle = '#0a211d'; g.fill(); g.strokeStyle = gold(1); g.lineWidth = w * 0.012; g.stroke();
  g.beginPath(); g.arc(w / 2, h / 2, w * 0.178, 0, TAU); g.strokeStyle = gold(0.7); g.lineWidth = w * 0.004; g.stroke();
  g.save(); g.translate(w / 2, h / 2 + w * 0.02);
  g.beginPath(); g.moveTo(-w * 0.05, w * 0.1); g.lineTo(0, w * 0.015); g.lineTo(w * 0.05, w * 0.1); g.closePath(); g.fillStyle = gold(1); g.fill();
  g.rotate(-0.3);
  g.beginPath(); g.roundRect(-w * 0.15, -w * 0.012, w * 0.3, w * 0.024, w * 0.012); g.fill();
  g.beginPath(); g.arc(w * 0.118, -w * 0.045, w * 0.034, 0, TAU); g.fill();
  g.beginPath(); g.arc(-w * 0.135, -w * 0.028, w * 0.017, 0, TAU); g.fill();
  g.restore();
}

export const parts: Parts = { belt, controlModule, meeple, teleporter, material, powerToken, startingPlayer, moduleTray, die, cardBack };
