// Deep Reef: the loose parts. Belts are ribbon eels in the players' colours (the markings on their
// backs run the way the material goes; a chain of belts is one long eel, with a head where it ends
// loose and a tail where it begins loose); Control Modules are pearls; the worker is a helmet
// diver; the Teleporter a whirlpool.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Builder, canvasTexture, sweepBelt } from '../../lib/solid';
import { FACE_VIEWER, type Material, type Parts, type PieceBelt } from '../../lib/types';
import { TAU, byColor, lathe, lying, numberFace, signShape, tube } from '../_shared-E/kit';
import { R, blob, bob, grass, lamp, matt, spin, sway, valve, wet } from './life';

export const SPEED = 9;
const SEG = 13;
const BODY: readonly (readonly [number, number])[] = [[-3.8, 0], [-3.7, 0.9], [-3, 1.7], [-1.6, 2.25], [0, 2.4], [1.6, 2.25], [3, 1.7], [3.7, 0.9], [3.8, 0]];
const GIRTH = BODY.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - BODY[i]![0], q[1] - BODY[i]![1]), 0);

const mixHex = (a: string, b: string, t: number): string => {
  const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16), ch = (s: number): number => Math.round(((p >> s) & 255) + (((q >> s) & 255) - ((p >> s) & 255)) * t);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
};

const skins: THREE.CanvasTexture[] = [];
/** An eel's skin in a player's colour: a pale line down the back, dark chevrons pointing the way it swims, pale spots between. */
const skin = byColor(color => {
  const t = canvasTexture(256, 128, (g, w, h) => {
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    const edge = g.createLinearGradient(0, 0, 0, h), dark = mixHex(color, '#081420', 0.5);
    edge.addColorStop(0, dark); edge.addColorStop(0.16, color); edge.addColorStop(0.84, color); edge.addColorStop(1, dark);
    g.fillStyle = edge; g.fillRect(0, 0, w, h);
    g.fillStyle = mixHex(color, '#ffffff', 0.42); g.fillRect(0, h * 0.455, w, h * 0.09);
    for (const dx of [-w, 0, w]) {
      g.beginPath(); g.moveTo(dx + w * 0.12, h * 0.1); g.lineTo(dx + w * 0.44, h * 0.5); g.lineTo(dx + w * 0.12, h * 0.9);
      g.strokeStyle = mixHex(color, '#071019', 0.62); g.lineWidth = w * 0.085; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke();
      for (const y of [0.27, 0.73]) { g.beginPath(); g.arc(dx + w * 0.74, h * y, w * 0.045, 0, TAU); g.fillStyle = mixHex(color, '#ffffff', 0.6); g.fill(); }
    }
  }, { repeat: true });
  t.repeat.set(1 / SEG, 1 / GIRTH);
  skins.push(t);
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.38, metalness: 0, envMapIntensity: 0.5 });
});
const hide = byColor(color => new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0, envMapIntensity: 0.5 }));
const pearly = byColor(color => new THREE.MeshStandardMaterial({ color, roughness: 0.16, metalness: 0, envMapIntensity: 1.1, emissive: color, emissiveIntensity: 0.12 }));

export function runBelts(t: number): void { for (const s of skins) s.offset.x = -((t * SPEED) / SEG) % 1; }

function belt(b: PieceBelt): THREE.Object3D {
  const g = new Builder(), head = b.next.joins === 'none', tail = b.prev.joins === 'none';
  g.add(skin(b.color), sweepBelt(b, BODY, { closed: false, step: 1.2, s0: tail ? b.s0 + 7 : b.s0, s1: head ? b.s1 - 6.5 : b.s1 }));
  if (head) {
    const f = b.at(b.s1 - 6.5), yaw = Math.atan2(f.tx, f.tz), at = (dx: number, dy: number, dz: number): { x: number; y: number; z: number; yaw: number } => ({ x: f.x + f.tx * dz - f.tz * dx, y: f.y + dy, z: f.z + f.tz * dz + f.tx * dx, yaw });
    g.add(hide(b.color), new THREE.SphereGeometry(1, 16, 10), { ...at(0, 0.9, 1.6), scale: [4.5, 2.5, 5] });
    g.add(hide(b.color), new THREE.SphereGeometry(1, 12, 8), { ...at(0, 0.5, 4.4), scale: [3, 1.5, 2] });
    for (const s of [-1, 1]) {
      g.add(wet, new THREE.SphereGeometry(1.05, 10, 8), at(s * 2.5, 2.5, 2.6), R.white);
      g.add(matt, new THREE.SphereGeometry(0.58, 8, 6), at(s * 2.75, 2.85, 3.15), R.ink);
      g.add(hide(b.color), new THREE.ConeGeometry(0.4, 1.4, 5), { ...at(s * 1.2, 1.5, 5.4) });
    }
  }
  if (tail) {
    const f = b.at(b.s0 + 7), yaw = Math.atan2(-f.tx, -f.tz);
    // The body narrows and ends in a forked fin, wide at the back: a tail, not an arrow.
    g.add(hide(b.color), new THREE.CylinderGeometry(0.36, 1, 1, 12).rotateX(Math.PI / 2).translate(0, 0, 0.5), { x: f.x, y: f.y, z: f.z, yaw, scale: [3.8, 2.4, 4.4] });
    const fin = new THREE.Shape([[0, 0.4], [-3.1, -3.4], [0, -2.5], [3.1, -3.4]].map(([x, y]) => new THREE.Vector2(x, y)));
    g.add(hide(b.color), lying(fin, 0.5), { x: f.x - f.tx * 3.5, y: f.y + 0.35, z: f.z - f.tz * 3.5, yaw });
  }
  return g.build('eel');
}

const NUM = { fill: '#ffffff', stroke: '#0f1c26', strokeWidth: 0.085, font: '"Trebuchet MS", "Segoe UI", sans-serif', weight: 800 } as const;
const controlModule: NonNullable<Parts['controlModule']> = (m, seat) => {
  const g = new Builder();
  g.add(pearly(m.color), lathe([[2.4, 0], [4.7, 0.8], [5.9, 2.5], [6.1, 4.3], [5.5, 6], [4.4, 7.1], [0.01, 7.35]], 30));
  g.add(wet, new THREE.SphereGeometry(0.9, 8, 6), { x: -2.9, y: 6.4, z: -2.4, scale: [1, 0.5, 1] }, R.white);
  const out = g.build('pearl'), face = new THREE.Group();
  face.name = seat ? FACE_VIEWER : 'number';
  face.position.y = 7.42;
  face.add(numberFace(m.n, 9.2, NUM));
  out.add(face);
  return out;
};

/** A helmet diver in the player's colour. */
function meeple(color: string): THREE.Object3D {
  const g = new Builder();
  g.add(hide(color), lathe([[3.1, 1.2], [3.5, 3], [3.6, 6.4], [2.9, 8.6], [1.6, 9.3]], 16));
  for (const s of [-1, 1]) {
    g.add(matt, blob(1.9, 1.5, 2.5, 0, 1, 1), { x: s * 1.9, y: 0.35, z: 0.5 }, R.ink);
    g.add(hide(color), tube([{ x: s * 3.2, y: 7.6, z: 0 }, { x: s * 4.6, y: 5.6, z: 0.9 }, { x: s * 4.4, y: 3.6, z: 2 }], 0.95, { sides: 6 }));
    g.add(matt, new THREE.SphereGeometry(1.15, 8, 6), { x: s * 4.4, y: 3.3, z: 2.1 }, R.bone);
  }
  g.add(wet, new THREE.SphereGeometry(3.45, 20, 14), { y: 11.4 }, R.shell);
  g.add(matt, new THREE.TorusGeometry(2.7, 0.6, 6, 18).rotateX(Math.PI / 2), { y: 8.9 }, R.mauve);
  g.add(wet, new THREE.CircleGeometry(2.05, 18), { y: 11.5, z: 3.05 }, '#12303f');
  g.add(matt, new THREE.TorusGeometry(2.15, 0.36, 5, 18), { y: 11.5, z: 3 }, R.mauve);
  g.add(wet, new THREE.SphereGeometry(0.5, 6, 5), { x: -0.8, y: 12.2, z: 3.1 }, R.white);
  g.add(matt, new THREE.CylinderGeometry(1.3, 1.3, 5, 10), { y: 6.2, z: -3.3 }, R.bone);
  const out = g.build('diver'), bub = new Builder();
  for (let j = 0; j < 3; j++) bub.add(wet, new THREE.SphereGeometry(0.45 + j * 0.12, 6, 5), { x: Math.sin(j * 2.2) * 0.9, y: j * 2.4, z: Math.cos(j * 2) * 0.6 }, R.foam);
  const m = bob(bub.build().children[0]!, 1.6, 0.8, 0.3);
  m.position.set(2.4, 15.5, -1); (m.userData['move'] as { base: number }).base = 15.5;
  m.userData['shadow'] = false;
  out.add(m);
  return out;
}

/** A whirlpool in the player's colour, turning. */
const swirl = byColor(color => new THREE.MeshStandardMaterial({
  map: canvasTexture(128, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, h, 0, 0); gr.addColorStop(0, color); gr.addColorStop(1, mixHex(color, '#06121c', 0.6));
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = mixHex(color, '#ffffff', 0.7); g.lineWidth = w * 0.09; g.lineCap = 'round';
    for (let i = -2; i < 6; i++) { g.beginPath(); g.moveTo(i * w * 0.25, 0); g.lineTo(i * w * 0.25 + w * 0.5, h); g.stroke(); }
  }, { repeat: true }), roughness: 0.3, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.6,
}));
function teleporter(color: string, buffer: 'input' | 'output'): THREE.Object3D {
  const g = new Builder();
  g.add(matt, blob(4.4, 1.5, 3.4, 0.15, 4, 1), { y: 0.2 }, R.bone);
  const out = g.build('whirlpool'), funnel = new Builder();
  funnel.add(swirl(color), lathe([[0.7, 0], [1.2, 1.6], [2.3, 3.6], [3.9, 5.5], [5.3, 6.7], [5.6, 7.2]], 26));
  funnel.add(hide(color), new THREE.TorusGeometry(5.55, 0.62, 6, 28).rotateX(Math.PI / 2), { y: 7.25 });
  for (let i = 0; i < 5; i++) funnel.add(wet, new THREE.SphereGeometry(0.5 + (i % 2) * 0.2, 7, 5), { x: 5.7 * Math.cos(i * 1.31), y: 7.9 + (i % 3) * 0.3, z: 5.7 * Math.sin(i * 1.31) }, R.foam);
  const f = spin(funnel.build(), buffer === 'input' ? 2.2 : -2.2, 0.4), lean = new THREE.Group();
  // Tipped a little towards the building, which is along +x.
  lean.position.y = 1.1; lean.rotation.z = -0.3;
  lean.add(f);
  out.add(lean);
  return out;
}

const glass = new THREE.MeshStandardMaterial({ color: '#1f7a3a', transparent: true, opacity: 0.38, roughness: 0.08, metalness: 0, depthWrite: false, side: THREE.DoubleSide });
/** What the sea makes of ore: a pale fan shell, a slab of green nacre, a dark pearl, and the cube of sea glass with a light in it. */
function material(m: Material): THREE.Object3D {
  const g = new Builder();
  if (m === 'ore') {
    g.add(wet, valve(12.4, 0.5, -1.7, 12, '#d6f7c9', R.ore, 12, 5), { y: 1.3, z: -6.4 });
    g.add(wet, valve(12.4, 0.5, 1.1, 12, '#bdeeae', '#79cf66', 12, 5), { y: 1.25, z: -6.4 });
    g.add(wet, blob(1.6, 1.1, 1.2, 0, 2, 1), { y: 0.9, z: -5.9 }, '#79cf66');
  } else if (m === 'plate') {
    g.add(wet, lying(signShape('plate', 15.5), 2.2, 0.45), {}, R.plate);
    g.add(wet, lying(signShape('plate', 10.5), 0.3), { y: 2.2 }, '#6cc763');
    g.add(wet, lying(signShape('plate', 5.5), 0.3), { y: 2.4 }, '#8fdc85');
  } else if (m === 'sphere') {
    g.add(wet, new THREE.SphereGeometry(3.9, 28, 18), { y: 4.3 }, R.sphere);
    g.add(wet, new THREE.SphereGeometry(0.85, 8, 6), { x: -1.5, y: 6.7, z: 1.6, scale: [1, 0.6, 1] }, '#bfe8c2');
    g.add(matt, lathe([[0.4, 0], [2.6, 0.3], [3.6, 1.5], [3.3, 1.6], [2.3, 0.8], [0.4, 0.6]], 16), {}, R.shell);
  } else {
    g.add(matt, lathe([[0.4, 0], [2.4, 0.3], [3.2, 1.2], [2.9, 1.3], [2, 0.7], [0.4, 0.5]], 14), {}, R.shell);
    const out = g.build(m), c = new Builder(), o = 3.2, i = 1.5, w = 0.6;
    c.box(lamp, i * 2, i * 2, i * 2, { y: -i }, '#c9ffd6');
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      if (sx > 0) c.box(wet, o * 2 + w, w, w, { y: sy * o - w / 2, z: sz * o }, R.tesseract);
      if (sy > 0) c.box(wet, w, o * 2 + w, w, { x: sx * o, y: -o - w / 2, z: sz * o }, R.tesseract);
      if (sz > 0) c.box(wet, w, w, o * 2 + w, { x: sx * o, y: sy * o - w / 2 }, R.tesseract);
      c.add(wet, tube([{ x: sx * i, y: sy * i, z: sz * i }, { x: sx * o, y: sy * o, z: sz * o }], 0.17, { sides: 4, segments: 1 }), undefined, '#e9fff0');
    }
    const cube = c.build();
    const pane = new THREE.Mesh(new THREE.BoxGeometry(o * 2, o * 2, o * 2), glass);
    pane.userData['shadow'] = false;
    cube.add(pane);
    const lean = new THREE.Group(), float = bob(new THREE.Group(), 1.4, 0.5, 0.2);
    lean.rotation.set(0.615, 0, Math.PI / 4);
    lean.add(spin(cube, 0.8, 0.3));
    float.position.y = 6.6; (float.userData['move'] as { base: number }).base = 6.6;
    float.add(lean);
    out.add(float);
    return out;
  }
  return g.build(m);
}

function scallopDisc(r: number, n: number, deep: number): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i <= n * 8; i++) { const a = (i / (n * 8)) * TAU, rr = r * (1 - deep * (1 - Math.abs(Math.cos((a * n) / 2)))); if (i) s.lineTo(rr * Math.cos(a), rr * Math.sin(a)); else s.moveTo(rr * Math.cos(a), rr * Math.sin(a)); }
  return s;
}
function powerToken(): THREE.Object3D {
  const g = new Builder();
  g.add(wet, lying(scallopDisc(11.2, 14, 0.09), 2.3, 0.4), {}, R.shellWarm);
  g.add(wet, new THREE.CircleGeometry(8.9, 36).rotateX(-Math.PI / 2), { y: 2.33 }, '#ffd21a');
  g.add(matt, lying(signShape('bolt', 13.4), 0.35), { y: 2.34 }, R.ink);
  return g.build('powerToken');
}

/** A seahorse on its rock: whoever it stands before swims first. */
function startingPlayer(): THREE.Object3D {
  const g = new Builder(), body = R.peach;
  g.add(matt, blob(12.5, 4.6, 11, 0.22, 12, 2), { y: 0.6 }, R.rock);
  g.add(matt, blob(4.4, 2.8, 4, 0.2, 5, 1), { x: -8, y: 2, z: 4 }, R.mauve);
  const curl: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i <= 26; i++) { const a = 1.083 + (i / 26) * 5.2, r = 1.3 + (i / 26) * 4.3; curl.push({ x: 1.2 + r * Math.cos(a), y: 10.2 + r * Math.sin(a), z: 0 }); }
  g.add(matt, tube(curl.reverse(), 2.3, { sides: 8, segments: 44, taper: 0.28 }), undefined, body);
  g.add(matt, tube([{ x: 5.9, y: 10.6, z: 0 }, { x: 6.9, y: 15, z: 0 }, { x: 5.2, y: 21, z: 0 }, { x: 2.2, y: 26.5, z: 0 }, { x: 1.6, y: 31, z: 0 }], 2.6, { sides: 9, segments: 18 }), undefined, body);
  g.add(matt, new THREE.SphereGeometry(1, 16, 12), { x: 5.9, y: 19.2, z: 0, scale: [3.6, 5.4, 3.1] }, R.shellWarm);
  g.add(matt, new THREE.SphereGeometry(1, 16, 12), { x: 2.6, y: 33.4, z: 0, scale: [3.6, 3.3, 2.9] }, body);
  g.add(matt, new THREE.CylinderGeometry(0.85, 1.35, 7.2, 8).rotateZ(Math.PI / 2 + 0.38), { x: 7.6, y: 31.6, z: 0 }, body);
  g.add(matt, new THREE.TorusGeometry(1, 0.42, 5, 10).rotateY(Math.PI / 2), { x: 10.9, y: 30.3, z: 0, roll: 0.38 }, R.shellWarm);
  for (const s of [-1, 1]) { g.add(wet, new THREE.SphereGeometry(0.95, 10, 8), { x: 3.9, y: 34.2, z: s * 2.5 }, R.white); g.add(matt, new THREE.SphereGeometry(0.5, 8, 6), { x: 4.25, y: 34.3, z: s * 3.15 }, R.ink); }
  for (let i = 0; i < 5; i++) g.add(matt, new THREE.ConeGeometry(0.55, 2.6 - Math.abs(i - 2) * 0.5, 5), { x: 0.4 + i * 1.05, y: 36.6 + (2 - Math.abs(i - 2)) * 0.5, z: 0, roll: 0.5 - i * 0.25 }, R.rose);
  for (let i = 0; i < 6; i++) g.add(matt, new THREE.ConeGeometry(0.5, 1.5, 4), { x: 0.3 - i * 0.1 + (i > 3 ? (i - 3) * 1.3 : 0), y: 29 - i * 3.4, z: 0, roll: 1.2 }, R.rose);
  const fin = new THREE.Shape(); fin.moveTo(0, -3.4); fin.quadraticCurveTo(-5.6, -2.4, -4.4, 1.6); fin.quadraticCurveTo(-2.2, 3.6, 0, 3.4); fin.closePath();
  g.add(matt, new THREE.ExtrudeGeometry(fin, { depth: 0.35, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -0.17), { x: 1.5, y: 21.5, z: 0 }, R.rose);
  const out = g.build('seahorse'), weed = sway(new THREE.Mesh(grass(8, 13, () => 0.5 + 0.5 * Math.sin(weedSeed++ * 12.9898), R.kelpDark, R.kelp), matt), 1, 0.12, 0.4);
  weed.position.set(-8, 4, -3);
  out.add(weed);
  return out;
}
let weedSeed = 1;

/** A slab of sandstone with eighteen tide pools; the owner's colour runs along it as two bands of sea glass. */
const trayPlace = (n: number): { x: number; z: number } => ({ x: (((n - 1) % 3) - 1) * 23, z: (Math.floor((n - 1) / 3) - 2.5) * 21.6 });
function moduleTray(color: string, inTray: readonly number[]): THREE.Object3D {
  const g = new Builder(), W = 78, L = 140, top = new THREE.Shape(), pts = 64;
  // A soft, slightly uneven outline.
  for (let i = 0; i < pts; i++) {
    const a = (i / pts) * TAU, c = Math.cos(a), s = Math.sin(a), k = 1 / Math.pow(Math.pow(Math.abs(c), 5) + Math.pow(Math.abs(s), 5), 0.2), wob = 1 + 0.012 * Math.sin(a * 7) + 0.008 * Math.sin(a * 13 + 1);
    if (i) top.lineTo((W / 2) * c * k * wob, (L / 2) * s * k * wob); else top.moveTo((W / 2) * c * k * wob, (L / 2) * s * k * wob);
  }
  for (let n = 1; n <= 18; n++) { const q = trayPlace(n), h = new THREE.Path(); h.absarc(q.x, -q.z, 7.4, 0, TAU, true); top.holes.push(h); }
  g.add(matt, new THREE.ExtrudeGeometry(top, { depth: 3.4, bevelEnabled: true, bevelSize: 0.8, bevelThickness: 0.8, bevelSegments: 2, bevelOffset: -0.8, curveSegments: 14 }).rotateX(-Math.PI / 2).translate(0, 2.2, 0), {}, '#e2d5b2');
  g.box(matt, W - 5, 2.1, L - 5, {}, '#c9b98f');
  g.add(wet, new THREE.PlaneGeometry(W - 8, L - 8).rotateX(-Math.PI / 2), { y: 2.15 }, '#1f5d6b');
  for (let n = 1; n <= 18; n++) { const q = trayPlace(n); g.add(wet, lathe([[8.3, 0], [8.1, 0.35], [7.5, 0.35], [7.4, 0]], 24), { x: q.x, y: 6.35, z: q.z }, R.shell); }
  for (const s of [-1, 1]) g.box(pearly(color), 2, 0.5, L - 26, { x: s * (W / 2 - 3.4), y: 6.3 });
  for (const [x, z, t] of [[-30, -62, 0.4], [29, 61, 2.2], [31, -60, 1.2]] as const) g.add(wet, valve(4.2, 1.15, -1.2, 7, R.shell, R.lip, 10, 4), { x, y: 6.9, z, yaw: t });
  const out = g.build('tray');
  for (const n of inTray) { const q = trayPlace(n), d = controlModule({ n, color, owner: 'blue' }, null); d.position.set(q.x, 2.2, q.z); out.add(d); }
  return out;
}

const PIPS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};
/** A cube of deep blue sea glass, its pips pearls. */
function die(value: number): THREE.Object3D {
  const g = new Builder(), S = 16, h = S / 2;
  g.add(wet, new RoundedBoxGeometry(S, S, S, 3, 2.4), { y: h }, '#1c3f66');
  const rest = [1, 2, 3, 4, 5, 6].filter(v => v !== value && v !== 7 - value), l = rest[0]!, r = rest.find(v => v !== l && v !== 7 - l)!;
  const faces: readonly (readonly [number, THREE.Euler])[] = [
    [value, new THREE.Euler(0, 0, 0)], [7 - value, new THREE.Euler(Math.PI, 0, 0)], [l, new THREE.Euler(0, 0, -Math.PI / 2)], [7 - l, new THREE.Euler(0, 0, Math.PI / 2)], [r, new THREE.Euler(Math.PI / 2, 0, 0)], [7 - r, new THREE.Euler(-Math.PI / 2, 0, 0)],
  ];
  const pip = new THREE.SphereGeometry(1.5, 12, 6, 0, TAU, 0, Math.PI / 2).scale(1, 0.6, 1);
  for (const [v, e] of faces) {
    const m = new THREE.Matrix4().makeTranslation(0, h, 0).multiply(new THREE.Matrix4().makeRotationFromEuler(e));
    for (const [x, z] of PIPS[v]!) g.add(wet, pip.clone().translate(x * 3.5, h - 0.05, z * 3.5), m, R.pearl);
  }
  return g.build('die');
}

/** The back of a Leverage card: scales of the sea in blue, a shell's spiral in the middle. */
function cardBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0f4c66'); bg.addColorStop(1, '#062538');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  const r = w / 9;
  for (let row = Math.ceil(h / (r * 0.5)) + 1; row >= -1; row--) for (let col = -1; col <= 10; col++) {
    const x = col * r + (row % 2 ? r / 2 : 0), y = row * r * 0.5;
    g.beginPath(); g.arc(x, y, r / 2, 0, Math.PI); g.fillStyle = row % 2 ? '#0c4159' : '#0e4963'; g.fill();
    for (const k of [1, 0.72, 0.44]) { g.beginPath(); g.arc(x, y, (r / 2) * k, 0, Math.PI); g.strokeStyle = `rgba(150,225,235,${0.22 + (1 - k) * 0.3})`; g.lineWidth = w * 0.004; g.stroke(); }
  }
  const pearl = (a: number): string => `rgba(238,246,240,${a})`;
  g.beginPath(); g.roundRect(w * 0.05, w * 0.05, w * 0.9, h - w * 0.1, w * 0.05); g.strokeStyle = pearl(0.95); g.lineWidth = w * 0.012; g.stroke();
  g.beginPath(); g.roundRect(w * 0.072, w * 0.072, w * 0.856, h - w * 0.144, w * 0.035); g.strokeStyle = pearl(0.6); g.lineWidth = w * 0.004; g.stroke();
  g.beginPath(); g.arc(w / 2, h / 2, w * 0.25, 0, TAU); g.fillStyle = '#072c40'; g.fill(); g.strokeStyle = pearl(0.95); g.lineWidth = w * 0.012; g.stroke();
  // A nautilus: the spiral and its chambers.
  g.save(); g.translate(w / 2 + w * 0.02, h / 2 + w * 0.015);
  const at = (t: number): [number, number] => { const a = t * TAU * 2.25, rr = w * 0.012 * Math.exp(0.19 * a); return [rr * Math.cos(a), rr * Math.sin(a)]; };
  g.beginPath(); for (let i = 0; i <= 200; i++) { const [x, y] = at(i / 200); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
  g.strokeStyle = pearl(1); g.lineWidth = w * 0.012; g.lineCap = 'round'; g.stroke();
  for (let i = 0; i < 12; i++) { const [x0, y0] = at(0.5 + (i / 12) * 0.5), [x1, y1] = at(Math.max(0.02, (i / 12) * 0.5 + 0.06)); g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + y0 * 0.12, (y0 + y1) / 2 - x0 * 0.12, x1, y1); g.strokeStyle = pearl(0.7); g.lineWidth = w * 0.005; g.stroke(); }
  g.restore();
  for (const [x, y, s] of [[0.2, 0.16, 1], [0.8, 0.84, 1], [0.78, 0.2, 0.6], [0.22, 0.8, 0.6], [0.3, 0.26, 0.4], [0.7, 0.74, 0.4]] as const) { g.beginPath(); g.arc(w * x, h * y, w * 0.026 * s, 0, TAU); g.strokeStyle = pearl(0.85); g.lineWidth = w * 0.006; g.stroke(); g.beginPath(); g.arc(w * x - w * 0.008 * s, h * y - w * 0.008 * s, w * 0.006 * s, 0, TAU); g.fillStyle = pearl(0.9); g.fill(); }
}

export const parts: Parts = { belt, controlModule, meeple, teleporter, material, powerToken, startingPlayer, moduleTray, die, cardBack };
