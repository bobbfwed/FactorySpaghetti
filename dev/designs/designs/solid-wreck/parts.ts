// One-Eyed Tom's Landing: the loose parts. Belts are sailcloth dragged over plank beds, Control
// Modules are fuel drums jammed into hatches, the workers are pioneers in fishbowl helmets.

import * as THREE from 'three';
import { canvasTexture, numeral, placed, sweepBelt } from '../../lib/solid';
import { makeRng } from '../../lib/noise';
import { FACE_VIEWER, type Material, type ModuleFace, type Parts, type PieceBelt, type Seat } from '../../lib/types';
import { Kit, TAU, bar, blend, box, cached, cyl, disc, faceted, lathe, pathBolt, pathMaterial, prism, tube, wobble } from '../_shared-D/kit';
import { BELT, C, CLOTH_PROFILE, DECAL, GRADIENT, INK, LAMP, PAINT, SIGNS, SPEED, TOP, conveyorFrame } from './world';
import { tesseractFrame } from './pieces';

const M4 = THREE.Matrix4;
const move = (x: number, y: number, z: number): THREE.Matrix4 => new M4().makeTranslation(x, y, z);

// ── Belts ───────────────────────────────────────────────────────────────────────────────────────

/** The cloth repeats every PERIOD mm: patches, stitches, and an arrow head that says which way it runs. */
const PERIOD = 13.2;
const weave = canvasTexture(256, 128, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(0,0,0,0.07)'; g.lineWidth = 1;
  for (let y = 6; y < h; y += 9) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  // Two patches sewn on, a seam across.
  g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(150, 14, 64, 48);
  g.fillStyle = 'rgba(255,255,255,0.0)';
  g.setLineDash([7, 5]); g.strokeStyle = 'rgba(20,10,30,0.62)'; g.lineWidth = 2.6;
  g.strokeRect(154, 18, 56, 40);
  g.beginPath(); g.moveTo(232, 4); g.lineTo(232, h - 4); g.stroke();
  g.setLineDash([]);
  // The arrow's dark edge, so it shows on light colours as well.
  g.strokeStyle = 'rgba(20,10,30,0.5)'; g.lineWidth = 30; g.lineJoin = 'miter';
  g.beginPath(); g.moveTo(40, 12); g.lineTo(100, h / 2); g.lineTo(40, h - 12); g.stroke();
}, { repeat: true });
const arrow = canvasTexture(256, 128, (g, w, h) => {
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#fff'; g.lineWidth = 19; g.lineJoin = 'miter';
  g.beginPath(); g.moveTo(40, 12); g.lineTo(100, h / 2); g.lineTo(40, h - 12); g.stroke();
}, { repeat: true });
for (const t of [weave, arrow]) t.repeat.set(1 / PERIOD, 1 / (BELT.width - 2));
const cloth = cached(color => new THREE.MeshToonMaterial({ color, map: weave, emissive: '#fff3d6', emissiveMap: arrow, emissiveIntensity: 0.62, gradientMap: GRADIENT }));
/** Move the cloth of every belt: called once a frame. */
export function runCloth(t: number): void { weave.offset.x = arrow.offset.x = -((t * SPEED) / PERIOD) % 1; }

function belt(b: PieceBelt): THREE.Object3D {
  const k = new Kit(INK, 0.3);
  conveyorFrame(k, b);
  k.add(cloth(b.color), sweepBelt(b, CLOTH_PROFILE, { closed: false, step: 2.2 }), undefined, undefined, { ink: false });
  // Where it climbs over another belt or a chute: a trestle of poles and a plank under it.
  for (let s = b.s0 + 3; s < b.s1 - 2; s += 4.6) {
    const f = b.at(s);
    if (f.y < TOP + 0.5) continue;
    const yaw = Math.atan2(-f.tz, f.tx);
    for (const side of [-1, 1]) k.add(PAINT, box(0.9, f.y - TOP + 0.6, 0.9), { x: f.x - f.tz * side * 3.75, y: TOP - 0.3, z: f.z + f.tx * side * 3.75, yaw }, C.woodDark, { ink: 0.26 });
    k.add(PAINT, box(1.3, 0.55, BELT.width + 1.4), { x: f.x, y: f.y - 0.5, z: f.z, yaw }, C.wood, { ink: 0.26 });
  }
  // A loose end rolls over an old tyre; a joint to the next belt is lashed with rope.
  for (const [e, s, dir] of [[b.prev, b.s0, 1], [b.next, b.s1, -1]] as const) {
    const f = b.at(s + dir * 1.5), yaw = Math.atan2(-f.tz, f.tx);
    if (e.joins === 'none') {
      k.add(PAINT, cyl(1.9, BELT.width - 0.6, 1.9, 12).translate(0, -(BELT.width - 0.6) / 2, 0).rotateX(Math.PI / 2), { x: f.x, y: f.y + 1.35, z: f.z, yaw }, C.charcoal, { ink: 0.34 });
      for (const side of [-1, 1]) k.add(PAINT, cyl(1.0, 0.5, 1.0, 8).translate(0, -0.25, 0).rotateX(Math.PI / 2), { x: f.x - f.tz * side * (BELT.width / 2 - 0.2), y: f.y + 1.35, z: f.z + f.tx * side * (BELT.width / 2 - 0.2), yaw }, C.bone, { ink: false });
    } else if (e.joins === 'belt' && dir === 1) {
      const j = b.at(s + 0.3);
      for (const side of [-1, 1]) k.add(PAINT, box(0.9, 0.5, 1.5), { x: j.x - j.tz * side * (BELT.width / 2 - 0.65), y: j.y + BELT.height - 0.15, z: j.z + j.tx * side * (BELT.width / 2 - 0.65), yaw: Math.atan2(-j.tz, j.tx) }, C.rope, { ink: false });
    }
  }
  return k.build('belt');
}

// ── Control Modules: fuel drums ─────────────────────────────────────────────────────────────────

const shade = (c: string, t = 0.3): THREE.Color => blend(c, '#1a1020', t);

function drum(k: Kit, color: string): void {
  k.add(PAINT, cyl(5.2, 9.0, 5.2, 16).translate(0, -2.6, 0), undefined, color, { ink: 0.45 });
  for (const y of [0.3, 3.9]) k.add(PAINT, cyl(5.42, 0.9, 5.42, 16).translate(0, y, 0), undefined, shade(color), { ink: false });
  k.add(PAINT, cyl(5.5, 0.7, 5.5, 16).translate(0, 5.9, 0), undefined, shade(color, 0.42), { ink: 0.4 });
  k.add(PAINT, disc(4.7, 16).translate(0, 6.62, 0), undefined, C.ink, { ink: false });
}
/** The lid, levered open, with the number on it. */
function lid(m: ModuleFace): THREE.Group {
  const k = new Kit(INK, 0.4), g = new THREE.Group(), tilt = 0.86;
  const at = new M4().makeTranslation(0, 3.3, -1.5).multiply(new M4().makeRotationX(tilt));
  k.add(PAINT, cyl(5.5, 0.5, 5.5, 18).translate(0, -0.5, 0), at, m.color, { ink: 0.4 });
  k.add(PAINT, cyl(4.9, 0.3, 4.9, 18), at, C.cream, { ink: false });
  g.add(k.build('lid'));
  const n = numeral(m.n, 8.6, C.ink);
  n.applyMatrix4(at.clone().multiply(move(0, 0.36, 0)));
  n.userData['shadow'] = false;
  g.add(n);
  return g;
}
function controlModule(m: ModuleFace, seat: Seat | null): THREE.Object3D {
  const k = new Kit(INK, 0.45), root = new THREE.Group();
  drum(k, m.color);
  root.add(k.build('drum'));
  const top = lid(m);
  top.name = seat ? FACE_VIEWER : 'lid';
  top.position.y = 6.6;
  root.add(top);
  return root;
}

// ── The worker ──────────────────────────────────────────────────────────────────────────────────

function meeple(color: string): THREE.Object3D {
  const k = new Kit(INK, 0.42), lean = placed({ roll: -0.1 });
  for (const s of [-1, 1]) {
    k.add(PAINT, cyl(1.5, 3.2, 1.3, 8), { x: s * 1.9, y: 1.0, z: 0, roll: s * -0.12 }, color);
    k.add(PAINT, box(3.0, 1.5, 4.0), { x: s * 2.1, y: 0, z: 0.5 }, C.charcoal);
  }
  k.add(PAINT, new THREE.SphereGeometry(1, 14, 10).scale(4.3, 4.4, 3.6), lean.clone().multiply(move(0, 7.1, 0)), color);
  k.add(PAINT, cyl(4.35, 1.0, 4.35, 14).scale(1, 1, 0.84), lean.clone().multiply(move(0, 5.6, 0)), C.charcoal, { ink: false });
  k.add(PAINT, box(4.6, 5.2, 2.4), lean.clone().multiply(move(0, 5.6, -3.7)), C.bone);
  // One arm waves, the other steadies him.
  k.add(PAINT, bar([3.6, 8.6, 0], [6.6, 11.6, 0.6], 1.9), lean, color);
  k.add(PAINT, new THREE.SphereGeometry(1.35, 8, 6), lean.clone().multiply(move(6.9, 12.0, 0.6)), C.cream);
  k.add(PAINT, bar([-3.6, 8.2, 0], [-6.2, 5.6, 0.8], 1.9), lean, color);
  k.add(PAINT, new THREE.SphereGeometry(1.35, 8, 6), lean.clone().multiply(move(-6.5, 5.3, 0.8)), C.cream);
  // The fishbowl: a collar, the bowl, and the face behind the glass.
  k.add(PAINT, cyl(3.0, 1.1, 3.0, 12), lean.clone().multiply(move(0, 10.6, 0)), C.steel, { ink: 0.3 });
  const head = lean.clone().multiply(move(0, 14.4, 0));
  k.add(PAINT, new THREE.SphereGeometry(3.9, 16, 12), head, C.glass);
  k.add(PAINT, new THREE.SphereGeometry(1, 14, 10).scale(3.0, 2.5, 1.0), head.clone().multiply(move(0, -0.1, 3.15)), C.ink, { ink: false });
  for (const s of [-1, 1]) k.add(LAMP, new THREE.SphereGeometry(0.62, 8, 6), head.clone().multiply(move(s * 1.15, 0.2, 3.95)), '#ffffff', { ink: false });
  k.add(LAMP, new THREE.SphereGeometry(1, 8, 6).scale(1.1, 0.5, 0.4), head.clone().multiply(move(-1.6, 2.4, 2.3)).multiply(new M4().makeRotationZ(0.6)), '#ffffff', { ink: false });
  return k.build('pioneer');
}

// ── Teleporter: a hatch ring stood across the chute ─────────────────────────────────────────────

const swirlTex = canvasTexture(256, 256, (g, w) => {
  g.translate(w / 2, w / 2);
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, w / 2 - 2, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineCap = 'round';
  for (let arm = 0; arm < 3; arm++) {
    g.beginPath();
    for (let i = 0; i <= 60; i++) { const t = i / 60, a = arm * (TAU / 3) + t * 5.2, r = 6 + t * (w / 2 - 14); g.lineWidth = 5 + t * 15; if (i) g.lineTo(Math.cos(a) * r, Math.sin(a) * r); else g.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.stroke();
  }
  g.fillStyle = '#1b1024'; g.beginPath(); g.arc(0, 0, 13, 0, TAU); g.fill();
});
const swirl = cached(color => new THREE.MeshBasicMaterial({ map: swirlTex, color: blend(color, '#ffffff', 0.35), side: THREE.DoubleSide }));
function teleporter(color: string): THREE.Object3D {
  const k = new Kit(INK, 0.4), root = new THREE.Group(), y = 6.5, r = 5.0;
  k.add(PAINT, new THREE.TorusGeometry(r, 1.15, 8, 20).rotateY(Math.PI / 2).scale(2.5, 1, 1), { y }, color);
  for (const s of [-1, 1]) k.add(PAINT, new THREE.TorusGeometry(r + 0.75, 0.42, 5, 20).rotateY(Math.PI / 2), { x: s * 2.1, y }, C.cream, { ink: false });
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + 0.2; k.add(PAINT, cyl(0.5, 0.5, 0.5, 6).rotateZ(-Math.PI / 2), { x: 2.8, y: y + Math.sin(a) * r, z: Math.cos(a) * r }, C.cream, { ink: false }); }
  for (const s of [-1, 1]) {
    k.add(PAINT, box(3.2, 2.0, 2.2), { x: 0, y: 0, z: s * 5.3 }, C.charcoal, { ink: 0.35 });
    k.add(PAINT, bar([-4.4, 0, s * 5.0], [-0.6, y - 1.2, s * 4.7], 0.8), undefined, C.woodDark, { ink: 0.28 });
  }
  root.add(k.build('ring'));
  const disc0 = new THREE.Mesh(new THREE.CircleGeometry(r - 0.5, 24).rotateY(Math.PI / 2), swirl(color));
  disc0.name = 'swirl';
  disc0.position.y = y;
  disc0.userData['shadow'] = false;
  root.add(disc0);
  return root;
}

// ── Ore, Plate, Sphere, Tesseract ───────────────────────────────────────────────────────────────

function material(m: Material): THREE.Object3D {
  const k = new Kit(INK, 0.4), root = new THREE.Group();
  if (m === 'ore') {
    // A three-cornered lump of green rock, crystals standing out of it.
    const tri = [0, 1, 2].flatMap((i) => { const a = -Math.PI / 2 + (i * TAU) / 3; return [-0.24, 0.24].map(o => ({ x: Math.cos(a + o) * 7.4, z: Math.sin(a + o) * 7.4 + 1.2 })); });
    k.add(PAINT, wobble(prism(tri, 3.4, 0.7), 0.3, 3), undefined, C.ore);
    for (const [x, z, s, i] of [[0, -1.6, 1.9, 1], [-2.6, 2.6, 1.5, 2], [2.4, 2.8, 1.6, 3]] as const) k.add(PAINT, faceted(wobble(new THREE.OctahedronGeometry(s, 0), 0.25, i)), { x, y: 3.5, z, yaw: i }, '#c4f5b4', { ink: 0.3 });
  } else if (m === 'plate') {
    // A beaten sheet, pushed out of square, riveted at the corners.
    const pts = [{ x: -4.2, z: -4.3 }, { x: 7.6, z: -4.3 }, { x: 4.2, z: 4.3 }, { x: -7.6, z: 4.3 }];
    k.add(PAINT, prism(pts, 2.3, 0.45), undefined, C.plate);
    for (const q of pts) k.add(PAINT, cyl(0.62, 0.5, 0.62, 6), { x: q.x * 0.76, y: 2.2, z: q.z * 0.7 }, C.sphere, { ink: false });
    k.add(PAINT, box(8.2, 0.12, 0.34), { y: 2.3, yaw: 0.38 }, '#3c8f38', { ink: false });
  } else if (m === 'sphere') {
    k.add(PAINT, new THREE.SphereGeometry(4.9, 18, 14), { y: 4.9 }, C.sphere);
    k.add(PAINT, new THREE.TorusGeometry(4.94, 0.3, 5, 20).rotateX(Math.PI / 2), { y: 4.9, roll: 0.35 }, '#184f1c', { ink: false });
    k.add(LAMP, new THREE.SphereGeometry(1, 8, 6).scale(1.5, 0.75, 0.5), new M4().makeTranslation(-1.7, 8.2, 2.6).multiply(new M4().makeRotationZ(0.5)).multiply(new M4().makeRotationX(-0.6)), '#8fdc8f', { ink: false });
  } else {
    // The thing itself hangs in the air and turns.
    k.add(PAINT, disc(3.4, 12), { y: 0.05 }, C.tesseract, { ink: false });
    const t = tesseractFrame(7.4, { ink: 0.3 });
    t.name = 'turn';
    t.position.y = 6.2;
    t.rotation.set(0.62, 0, 0.5);
    root.add(t);
  }
  root.add(k.build(m));
  return root;
}

// ── Power Token, starting player, tray, dice, card ──────────────────────────────────────────────

function powerToken(): THREE.Object3D {
  const k = new Kit(INK, 0.4);
  // A bottle top with the bolt painted on.
  const crown = new THREE.Shape();
  for (let i = 0; i < 44; i++) { const a = (i / 44) * TAU, r = i % 2 ? 11 : 10.2; if (i) crown.lineTo(Math.cos(a) * r, Math.sin(a) * r); else crown.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  k.add(PAINT, new THREE.ExtrudeGeometry(crown, { depth: 1.8, bevelEnabled: false }).rotateX(-Math.PI / 2), undefined, C.steelLight);
  k.add(PAINT, cyl(9.4, 0.5, 9.0, 22), { y: 1.8 }, C.charcoal, { ink: false });
  k.add(DECAL, SIGNS.quad('bolt', 14.5), { y: 2.36 }, undefined, { ink: false });
  return k.build('token');
}

function startingPlayer(): THREE.Object3D {
  // One-Eyed Tom's own rocket.
  const k = new Kit(INK, 0.55);
  k.add(PAINT, cyl(5.4, 3.6, 3.2, 14), { y: 2.6 }, C.charcoal);
  k.add(PAINT, lathe([[0, 6], [4.6, 6], [7.6, 10.5], [8.6, 17.5], [8.1, 24], [6.6, 28.5]], 18), undefined, C.cream);
  k.add(PAINT, lathe([[6.65, 28.4], [4.6, 32.6], [2.2, 36], [0, 37.4]], 18), undefined, C.mustard);
  k.add(PAINT, cyl(8.3, 1.3, 8.6, 18), { y: 12.6 }, C.rust, { ink: false });
  for (let f = 0; f < 3; f++) k.add(PAINT, prism([{ x: 0, z: 0 }, { x: 9.2, z: 8.6 }, { x: 9.2, z: 5.4 }, { x: 5.2, z: -2 }, { x: 0, z: -9 }], 1.6, 0.3).rotateX(-Math.PI / 2).translate(5.6, 9, 0.8), new M4().makeRotationY((f * TAU) / 3 + Math.PI / 6), C.rust);
  // His one eye, and the patch over where the other was.
  const eye = new M4().makeTranslation(0, 20.5, 8.25).multiply(new M4().makeRotationX(Math.PI / 2 - 0.1));
  k.add(PAINT, cyl(4.3, 1.2, 4.3, 16), eye, C.charcoal, { ink: 0.4 });
  k.add(LAMP, disc(3.4, 16), eye.clone().multiply(move(0, 1.25, 0)), '#fffdf2', { ink: false });
  k.add(PAINT, disc(1.7, 12), eye.clone().multiply(move(0.5, 1.3, 0.4)), C.ink, { ink: false });
  k.add(LAMP, disc(0.55, 8), eye.clone().multiply(move(1.1, 1.36, -0.2)), '#ffffff', { ink: false });
  k.add(PAINT, new THREE.TorusGeometry(8.5, 0.45, 5, 28).rotateX(Math.PI / 2), { y: 24.2, roll: 0.3 }, C.coal, { ink: false });
  k.add(PAINT, new THREE.SphereGeometry(1, 10, 8).scale(2.6, 2.2, 0.9), { x: -5.6, y: 22.9, z: 6.2, yaw: -0.75 }, C.coal, { ink: 0.3 });
  return k.build('tom');
}

/** Where number n (1-18) stands in the tray. */
const cell = (n: number): { x: number; z: number } => ({ x: ((n - 1) % 3 - 1) * 25, z: (Math.floor((n - 1) / 3) - 2.5) * 22.4 });
function moduleTray(color: string, inTray: readonly number[]): THREE.Object3D {
  const k = new Kit(INK, 0.5), root = new THREE.Group(), w = 80, d = 140;
  // A pallet with a rail round it; a round bed for each drum.
  for (let i = 0; i < 6; i++) k.add(PAINT, box(w, 2, d / 6 - 0.6), { z: (i - 2.5) * (d / 6) }, i % 2 ? C.wood : C.woodLight, { ink: 0.4 });
  for (const s of [-1, 1]) {
    k.add(PAINT, box(1.8, 5.5, d), { x: s * (w / 2 - 0.9), y: 2 }, C.woodDark);
    k.add(PAINT, box(w - 3.6, 5.5, 1.8), { z: s * (d / 2 - 0.9), y: 2 }, s > 0 ? color : C.woodDark);
    k.add(PAINT, tube([[s * (w / 2), 5, -14], [s * (w / 2 + 5), 4, -8], [s * (w / 2 + 5.5), 4, 8], [s * (w / 2), 5, 14]], 0.9, 6, { segs: 12 }), undefined, C.rope, { ink: 0.3 });
  }
  for (let n = 1; n <= 18; n++) {
    const c = cell(n), full = inTray.includes(n);
    k.add(PAINT, cyl(6.9, 0.7, 6.9, 18), { x: c.x, y: 2, z: c.z }, full ? C.woodDark : C.charcoal, { ink: false });
    k.add(PAINT, disc(5.6, 18), { x: c.x, y: 2.74, z: c.z }, full ? C.coal : C.ink, { ink: false });
    if (!full) k.add(PAINT, new THREE.RingGeometry(6.0, 6.9, 18).rotateX(-Math.PI / 2), { x: c.x, y: 2.76, z: c.z }, C.mustard, { ink: false });
  }
  root.add(k.build('tray'));
  for (const n of inTray) { const m = controlModule({ n, color, owner: 'blue' }, null), c = cell(n); m.position.set(c.x, 5.2, c.z); root.add(m); }
  return root;
}

function die(value: number): THREE.Object3D {
  const k = new Kit(INK, 0.5), s = 16, h = s / 2;
  k.add(PAINT, prism([{ x: -h, z: -h }, { x: h, z: -h }, { x: h, z: h }, { x: -h, z: h }], s, 1.3), undefined, C.cream);
  const rest = [1, 2, 3, 4, 5, 6].filter(v => v !== value && v !== 7 - value), l = rest[0]!, r = rest.find(v => v !== l && v !== 7 - l)!;
  const faces: [number, THREE.Matrix4][] = [
    [value, move(0, s + 0.05, 0)], [7 - value, new M4().makeRotationX(Math.PI).setPosition(0, -0.05, 0)],
    [l, new M4().makeRotationZ(-Math.PI / 2).setPosition(h + 0.05, h, 0)], [7 - l, new M4().makeRotationZ(Math.PI / 2).setPosition(-h - 0.05, h, 0)],
    [r, new M4().makeRotationX(Math.PI / 2).setPosition(0, h, h + 0.05)], [7 - r, new M4().makeRotationX(-Math.PI / 2).setPosition(0, h, -h - 0.05)],
  ];
  const spots: Record<number, [number, number][]> = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
  for (const [v, m] of faces) for (const [x, z] of spots[v]!) k.add(PAINT, disc(v === 1 ? 2.5 : 1.75, 12), m.clone().multiply(move(x * 4.0, 0, z * 4.0)), v === 1 ? C.rust : C.ink, { ink: false });
  return k.build('die');
}

/** The back of a Leverage card: the same either way up. Two of Tom's rockets chase each other round a crowbar. */
function cardBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  const r = makeRng(31), ink = C.ink;
  g.fillStyle = C.cream; g.fillRect(0, 0, w, h);
  g.fillStyle = '#574a6b'; g.beginPath(); g.roundRect(34, 34, w - 68, h - 68, 30); g.fill();
  g.save(); g.beginPath(); g.roundRect(34, 34, w - 68, h - 68, 30); g.clip();
  // Rays from the middle, then stars.
  g.translate(w / 2, h / 2);
  for (let i = 0; i < 24; i++) { g.fillStyle = i % 2 ? '#62547a' : '#4d4160'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 700, (i / 24) * TAU, ((i + 1) / 24) * TAU); g.fill(); }
  for (let i = 0; i < 46; i++) {
    const x = (r() - 0.5) * w, y = (r() - 0.5) * h * 0.5 - h * 0.02, s = 5 + r() * 12;
    for (const q of [1, -1]) { g.save(); g.translate(x * q, (y - 150) * q); g.fillStyle = i % 3 ? C.cream : C.mustard; g.fill(pathMaterial('tesseract', s)); g.restore(); }
  }
  const rocket = (): void => {
    g.save();
    g.translate(118, -205); g.rotate(2.25);
    g.lineJoin = 'round'; g.lineWidth = 9; g.strokeStyle = ink;
    // The smoke it trails.
    g.setLineDash([26, 22]); g.strokeStyle = C.cream; g.lineWidth = 11; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-70, 0); g.bezierCurveTo(-190, 30, -250, -70, -330, -40); g.stroke(); g.setLineDash([]);
    g.strokeStyle = ink; g.lineWidth = 9;
    const fin = new Path2D('M-52 -30 L-96 -66 L-104 -22 L-70 -12 Z M-52 30 L-96 66 L-104 22 L-70 12 Z');
    g.fillStyle = C.rust; g.stroke(fin); g.fill(fin);
    const body = new Path2D('M-70 -34 C-20 -52 50 -46 70 -22 L70 22 C50 46 -20 52 -70 34 Z');
    g.fillStyle = C.cream; g.stroke(body); g.fill(body);
    const nose = new Path2D('M70 -22 C104 -16 122 -6 132 0 C122 6 104 16 70 22 Z');
    g.fillStyle = C.mustard; g.stroke(nose); g.fill(nose);
    g.fillStyle = C.charcoal; g.fillRect(-84, -26, 16, 52); g.strokeRect(-84, -26, 16, 52);
    g.fillStyle = '#fffdf2'; g.beginPath(); g.arc(22, 0, 21, 0, TAU); g.fill(); g.stroke();
    g.fillStyle = ink; g.beginPath(); g.arc(28, 3, 10, 0, TAU); g.fill();
    g.restore();
  };
  rocket(); g.rotate(Math.PI); rocket(); g.rotate(Math.PI);
  // The middle: a bolt on a sun, a ring of rivets.
  g.fillStyle = C.mustard; g.strokeStyle = ink; g.lineWidth = 9;
  g.beginPath(); g.arc(0, 0, 86, 0, TAU); g.fill(); g.stroke();
  g.fillStyle = C.cream; g.beginPath(); g.arc(0, 0, 64, 0, TAU); g.fill(); g.lineWidth = 6; g.stroke();
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; g.fillStyle = ink; g.beginPath(); g.arc(Math.cos(a) * 75, Math.sin(a) * 75, 4.2, 0, TAU); g.fill(); }
  g.lineWidth = 7; g.fillStyle = C.rust;
  // A crowbar, the same from both ends: leverage.
  g.save(); g.rotate(-0.78);
  const barPath = new Path2D('M-58 -7 L58 -7 L58 7 L-58 7 Z');
  g.stroke(barPath); g.fill(barPath);
  for (const q of [1, -1]) { g.save(); g.scale(q, q); const hook = new Path2D('M52 -7 C70 -9 80 -22 76 -36 L64 -32 C66 -24 62 -19 52 -18 Z'); g.stroke(hook); g.fill(hook); g.restore(); }
  g.restore();
  g.restore();
  // The frame, and a word in each short side.
  g.strokeStyle = ink; g.lineWidth = 8; g.beginPath(); g.roundRect(34, 34, w - 68, h - 68, 30); g.stroke();
  g.strokeStyle = C.mustard; g.lineWidth = 5; g.beginPath(); g.roundRect(50, 50, w - 100, h - 100, 20); g.stroke();
  for (const q of [0, 1]) {
    g.save(); g.translate(w / 2, h / 2); g.rotate(q * Math.PI); g.translate(0, h / 2 - 112);
    g.fillStyle = C.cream; g.strokeStyle = ink; g.lineWidth = 7; g.beginPath(); g.roundRect(-170, -32, 340, 64, 12); g.fill(); g.stroke();
    g.fillStyle = ink; g.font = '800 40px "Segoe UI", Roboto, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('L E V E R A G E', 0, 3);
    g.restore();
  }
  void pathBolt;
}

export const parts: Parts = { belt, controlModule, meeple, teleporter, material, powerToken, startingPlayer, moduleTray, die, cardBack };
