// Frost Moon: the loose parts. Belts are ribbons of light that goods float along, Control Modules
// are crystals that lock into a socket and send their colour down into the ice.

import * as THREE from 'three';
import { canvasTexture, numeral, sweepBelt } from '../../lib/solid';
import { makeRng } from '../../lib/noise';
import { FACE_VIEWER, type Material, type ModuleFace, type Parts, type PieceBelt, type Seat } from '../../lib/types';
import { Kit, TAU, bar, blend, cached, cyl, pathMaterial, prism, tube } from '../_shared-D/kit';
import { BELT, C, DECAL, GLASS, GLOW, ICE, SIGNS, SOLID, SPEED, TOP, ngon, noShadow, shard } from './world';
import { tesseractOfLight } from './pieces';

const M4 = THREE.Matrix4;
const move = (x: number, y: number, z: number): THREE.Matrix4 => new M4().makeTranslation(x, y, z);

// ── Belts: ribbons of light ─────────────────────────────────────────────────────────────────────

const PERIOD = 11;
/** Over the ribbon's own colour: two bright edges and arrow heads that run along it. */
const marks = canvasTexture(256, 128, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, 9); g.fillRect(0, h - 9, w, 9);
  g.strokeStyle = '#fff'; g.lineWidth = 17; g.lineJoin = 'miter';
  g.beginPath(); g.moveTo(70, 26); g.lineTo(128, h / 2); g.lineTo(70, h - 26); g.stroke();
}, { repeat: true });
marks.repeat.set(1 / PERIOD, 1 / (BELT.width - 1.2));
const bright = cached(color => new THREE.MeshBasicMaterial({ color: blend(color, '#ffffff', 0.72), map: marks, alphaTest: 0.5, toneMapped: false }));
export function runRibbons(t: number): void { marks.offset.x = -((t * SPEED) / PERIOD) % 1; }

function belt(b: PieceBelt): THREE.Object3D {
  const k = new Kit(), hw = BELT.width / 2 - 0.6;
  // Loose ends run out to a point; joined ones go on.
  const a = b.prev.joins === 'none' ? b.s0 + 5 : b.s0, e = b.next.joins === 'none' ? b.s1 - 5 : b.s1;
  k.add(GLOW, sweepBelt(b, [[-hw, 0.45], [-hw, 0.8], [hw, 0.8], [hw, 0.45]], { s0: a, s1: e, step: 2 }), undefined, blend(b.color, '#05070f', 0.45));
  k.add(GLOW, sweepBelt(b, [[-hw, 0.82], [hw, 0.82]], { s0: a, s1: e, step: 2, closed: false }), undefined, b.color);
  k.add(bright(b.color), sweepBelt(b, [[-hw, 0.9], [hw, 0.9]], { s0: a, s1: e, step: 2, closed: false }));
  for (const [end, s, dir] of [[b.prev, b.s0, 1], [b.next, b.s1, -1]] as const) {
    if (end.joins !== 'none') continue;
    const f = b.at(s + dir * 5), tipAt = b.at(s + dir * 0.6), nx = -f.tz, nz = f.tx;
    const tri = new THREE.BufferGeometry(), p0 = [f.x + nx * hw, f.y + 0.82, f.z + nz * hw], p1 = [f.x - nx * hw, f.y + 0.82, f.z - nz * hw], p2 = [tipAt.x, tipAt.y + 0.82, tipAt.z];
    tri.setAttribute('position', new THREE.Float32BufferAttribute(dir > 0 ? [...p0, ...p2, ...p1] : [...p0, ...p1, ...p2], 3));
    tri.computeVertexNormals();
    k.add(GLOW, tri, undefined, b.color);
    // The crystal it springs from.
    k.add(GLOW, new THREE.OctahedronGeometry(1.5, 0).scale(1, 1.2, 1), { x: tipAt.x, y: tipAt.y + 1.4, z: tipAt.z, yaw: 0.6 }, blend(b.color, '#ffffff', 0.75));
  }
  const g = k.build('ribbon');
  for (const c of g.children) c.userData['shadow'] = false;
  return g;
}

// ── Control Modules: crystals ───────────────────────────────────────────────────────────────────

const gem = cached(color => new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: 0.8, roughness: 0.16, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1, flatShading: true, envMapIntensity: 1.4 }));
const light = cached(color => new THREE.MeshBasicMaterial({ color, toneMapped: false }));

/** The number: a disc of dark glass ringed in the owner's colour, the figure in white light. */
function badge(m: ModuleFace): THREE.Group {
  const k = new Kit(), g = new THREE.Group(), tilt = 0.95, at = new M4().makeTranslation(0, 0, 0).multiply(new M4().makeRotationX(tilt));
  k.add(light(m.color), cyl(5.1, 0.5, 5.1, 6).translate(0, -0.5, 0), at);
  k.add(GLOW, cyl(4.3, 0.3, 4.3, 6), at, '#0b1020');
  g.add(k.build('badge'));
  const n = numeral(m.n, 7.6, '#ffffff', { glow: true });
  n.applyMatrix4(at.clone().multiply(move(0, 0.36, 0)));
  g.add(n);
  for (const c of g.children) c.userData['shadow'] = false;
  return g;
}
function controlModule(m: ModuleFace, seat: Seat | null): THREE.Object3D {
  const k = new Kit(), root = new THREE.Group();
  // The crystal: a long six-sided point, with two lesser ones grown from its foot.
  k.add(gem(m.color), new THREE.LatheGeometry([[2.8, -1.4], [3.9, 1.6], [3.3, 7], [0.01, 12]].map(([x, y]) => new THREE.Vector2(x, y)), 6));
  k.add(gem(m.color), shard(1.3, 5.2), { x: 2.5, y: -0.4, z: 0.6, roll: -0.5 });
  k.add(gem(m.color), shard(1.1, 4.2), { x: -2.1, y: -0.4, z: -1.4, roll: 0.5, pitch: -0.3 });
  if (seat) {
    // Its light runs down into the ice under the socket.
    const r = makeRng(m.n * 7 + 3);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + r(), d = 3.5 + r() * 3.5, y = -3.4 - r() * 3.2;
      k.add(light(m.color), tube([[0, -1.2, 0], [Math.cos(a) * d * 0.45, y * 0.45, Math.sin(a) * d * 0.45], [Math.cos(a + 0.4) * d, y, Math.sin(a + 0.4) * d]], 0.24, 4, { segs: 6 }));
    }
    k.add(light(m.color), cyl(3.0, 0.5, 3.0, 6), { y: -1.6 });
  } else k.add(SOLID, cyl(4.2, 1.0, 4.6, 6), { y: -1.9 }, C.navy);
  const g = k.build('crystal');
  for (const c of g.children) c.userData['shadow'] = false;
  root.add(g);
  const top = badge(m);
  top.name = seat ? FACE_VIEWER : 'badge';
  top.position.y = 15.4;
  root.add(top);
  if (!seat) root.position.y = 2.1;
  const wrap = new THREE.Group();
  wrap.add(root);
  return wrap;
}

// ── The worker: an explorer in a parka ──────────────────────────────────────────────────────────

const cloth = cached(color => new THREE.MeshStandardMaterial({ color, roughness: 0.75 }));
function meeple(color: string): THREE.Object3D {
  const k = new Kit(), coat = cloth(color);
  for (const s of [-1, 1]) k.add(SOLID, new THREE.SphereGeometry(1, 8, 6).scale(1.5, 1.1, 2.2), { x: s * 1.7, y: 0.9, z: 0.5 }, C.navy);
  k.add(coat, new THREE.LatheGeometry([[3.9, 1.2], [4.3, 2.4], [3.6, 6.2], [2.6, 9.2], [2.2, 10.2]].map(([x, y]) => new THREE.Vector2(x, y)), 16));
  k.add(SOLID, new THREE.TorusGeometry(4.15, 0.75, 6, 18).rotateX(Math.PI / 2), { y: 1.7 }, C.frost);
  // Hood with a fur edge, a face in shadow, two eyes of light.
  k.add(coat, new THREE.SphereGeometry(3.4, 16, 12), { y: 11.6 });
  k.add(SOLID, new THREE.TorusGeometry(2.5, 0.75, 6, 16), { y: 11.5, z: 2.4, pitch: -0.12 }, C.frost);
  k.add(SOLID, new THREE.CircleGeometry(2.3, 14), { y: 11.5, z: 2.75, pitch: -0.12 }, '#101627');
  for (const s of [-1, 1]) k.add(GLOW, new THREE.SphereGeometry(0.45, 6, 5), { x: s * 0.85, y: 11.7, z: 2.95 }, '#c9f6ff');
  // Mittens, and a lantern held out.
  for (const s of [-1, 1]) {
    k.add(coat, bar([s * 2.9, 8.2, 0.4], [s * 4.6, 5.6 + (s > 0 ? 1.6 : 0), 1.4 + (s > 0 ? 1.4 : 0)], 1.7));
    k.add(SOLID, new THREE.SphereGeometry(1.1, 8, 6), { x: s * 4.8, y: 5.2 + (s > 0 ? 1.8 : 0), z: 1.6 + (s > 0 ? 1.5 : 0) }, C.frost);
  }
  k.add(SOLID, cyl(0.9, 0.4, 0.9, 6), { x: 4.9, y: 5.4, z: 3.3 }, C.navy);
  k.add(GLOW, cyl(0.8, 1.7, 0.8, 6), { x: 4.9, y: 3.7, z: 3.3 }, '#fff0b0');
  k.add(SOLID, cyl(0.95, 0.35, 0.95, 6), { x: 4.9, y: 3.4, z: 3.3 }, C.navy);
  return k.build('explorer');
}

// ── Teleporter: an arch of crystal with a skin of light ─────────────────────────────────────────

const ripple = canvasTexture(256, 256, (g, w) => {
  g.translate(w / 2, w / 2);
  const grad = g.createRadialGradient(0, 0, 4, 0, 0, w / 2);
  grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.5, '#bbbbbb'); grad.addColorStop(1, '#ffffff');
  g.fillStyle = grad; g.beginPath(); g.arc(0, 0, w / 2, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  for (let i = 1; i < 5; i++) { g.lineWidth = 5; g.beginPath(); g.arc(0, 0, i * 25, i, i + 4.4); g.stroke(); }
});
const skin = cached(color => new THREE.MeshBasicMaterial({ map: ripple, color: blend(color, '#ffffff', 0.4), side: THREE.DoubleSide, toneMapped: false }));
function teleporter(color: string): THREE.Object3D {
  const k = new Kit(), root = new THREE.Group(), y = 6.2, r = 4.9;
  // Seven crystals in a ring, the two at the foot standing in the snow.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + TAU / 18, cy = y + Math.cos(a) * r, cz = Math.sin(a) * r;
    k.add(gem(color), shard(1.25, 3.8).translate(0, -1.2, 0).rotateX(a), { x: 0, y: cy, z: cz });
  }
  for (const s of [-1, 1]) k.add(gem(color), new THREE.TorusGeometry(r, 0.62, 6, 18).rotateY(Math.PI / 2), { x: s * 1.5, y });
  for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; k.add(gem(color), bar([-1.5, y + Math.cos(a) * r, Math.sin(a) * r], [1.5, y + Math.cos(a) * r, Math.sin(a) * r], 0.9)); }
  for (const s of [-1, 1]) k.add(SOLID, new THREE.CylinderGeometry(1.6, 2.2, 1.6, 6).translate(0, 0.8, 0), { z: s * 4.4 }, C.navy);
  const g = k.build('arch');
  for (const c of g.children) c.userData['shadow'] = false;
  root.add(g);
  const film = new THREE.Mesh(new THREE.CircleGeometry(r - 0.4, 24).rotateY(Math.PI / 2), skin(color));
  film.name = 'film';
  film.position.y = y;
  film.userData['shadow'] = false;
  root.add(film);
  return root;
}

// ── Ore, Plate, Sphere, Tesseract ───────────────────────────────────────────────────────────────

const jewel = (color: string, glow: number, rough = 0.18): THREE.MeshPhysicalMaterial => new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: rough, clearcoat: 1, clearcoatRoughness: 0.08, flatShading: true, envMapIntensity: 1.5 });
const ORE = jewel(C.ore, 0.42), PLATE = jewel(C.plate, 0.34, 0.12), SPHERE = new THREE.MeshPhysicalMaterial({ color: C.sphere, emissive: C.sphere, emissiveIntensity: 0.45, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.8 });
const CAGE = new THREE.MeshPhysicalMaterial({ color: '#2f9a48', roughness: 0.03, transmission: 1, thickness: 1.2, ior: 1.35, attenuationColor: C.tesseract, attenuationDistance: 5, envMapIntensity: 2 });
const DARK = new THREE.MeshStandardMaterial({ color: C.tesseract, emissive: C.tesseract, emissiveIntensity: 0.7, roughness: 0.25, metalness: 0.3 });
function material(m: Material): THREE.Object3D {
  const k = new Kit(), root = new THREE.Group();
  if (m === 'ore') {
    // Three crystals grown together: a triangle from above.
    for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + (i * TAU) / 3; k.add(ORE, shard(3.2, 6.4 + (i === 0 ? 1.6 : 0)), { x: Math.cos(a) * 3.6, y: -0.2, z: Math.sin(a) * 3.6 + 0.9, yaw: a, roll: 0.0, pitch: 0 }); }
    k.add(ORE, prism([0, 1, 2].map((i) => { const a = -Math.PI / 2 + (i * TAU) / 3; return { x: Math.cos(a) * 7.2, z: Math.sin(a) * 7.2 + 0.9 }; }), 1.6, 0.4));
  } else if (m === 'plate') {
    // A pane cut out of square.
    k.add(PLATE, prism([{ x: -4.2, z: -4.4 }, { x: 7.8, z: -4.4 }, { x: 4.2, z: 4.4 }, { x: -7.8, z: 4.4 }], 2.4, 0.7));
    k.add(GLOW, prism([{ x: -2.6, z: -2.4 }, { x: 4.6, z: -2.4 }, { x: 2.6, z: 2.4 }, { x: -4.6, z: 2.4 }], 0.2), { y: 2.42 }, '#8fe08a');
  } else if (m === 'sphere') {
    k.add(SPHERE, new THREE.SphereGeometry(4.9, 28, 18), { y: 5.4 });
    k.add(GLOW, new THREE.TorusGeometry(6.2, 0.18, 5, 36).rotateX(Math.PI / 2), { y: 5.4, roll: 0.3, pitch: 0.2 }, '#7fdc86');
  } else {
    // The prize: a cube of dark green glass, a cube of light inside it, turning in the air.
    const t = new Kit(), a = 3.6;
    t.add(CAGE, new THREE.BoxGeometry(a * 2, a * 2, a * 2));
    const corners: [number, number, number][] = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map((z): [number, number, number] => [x * a, y * a, z * a])));
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if ([0, 1, 2].filter(q => corners[i]![q] !== corners[j]![q]).length === 1) t.add(DARK, bar(corners[i]!, corners[j]!, 0.62));
    for (const c of corners) t.add(DARK, bar(c, [c[0] * 0.36, c[1] * 0.36, c[2] * 0.36], 0.3));
    t.add(GLOW, new THREE.BoxGeometry(a * 0.92, a * 0.92, a * 0.92), undefined, '#d9ffcf');
    for (const c of corners) t.add(GLOW, new THREE.OctahedronGeometry(0.5, 0), { x: c[0], y: c[1], z: c[2] }, '#8fe89a');
    const g = t.build('turn');
    g.position.y = 6.6;
    g.rotation.set(0.62, 0, 0.5);
    root.add(g);
    k.add(GLOW, new THREE.RingGeometry(2.6, 3.2, 6).rotateX(-Math.PI / 2), { y: 0.1 }, '#3f9d4e');
  }
  const g = k.build(m);
  root.add(g);
  root.traverse((o) => { o.userData['shadow'] = false; });
  return root;
}

// ── Power Token, starting player, tray, dice, card ──────────────────────────────────────────────

function powerToken(): THREE.Object3D {
  const k = new Kit();
  k.add(SOLID, cyl(11, 2.0, 10.4, 6), undefined, C.navy);
  k.add(GLOW, new THREE.RingGeometry(8.7, 9.5, 6).rotateX(-Math.PI / 2), { y: 2.04, yaw: Math.PI / 6 }, C.gold);
  k.add(DECAL, SIGNS.quad('bolt', 12.5), { y: 2.06 });
  return k.build('token');
}

const TRAY = new THREE.MeshPhysicalMaterial({ color: '#cfe2f3', roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.3, flatShading: true, envMapIntensity: 1.2 });
function startingPlayer(): THREE.Object3D {
  // First light: a tall needle of ice with a star turning over it.
  const k = new Kit(), root = new THREE.Group();
  k.add(SOLID, cyl(12, 2.4, 13.5, 6), undefined, C.navy);
  k.add(GLOW, new THREE.RingGeometry(10.2, 11.2, 6).rotateX(-Math.PI / 2), { y: 2.44, yaw: Math.PI / 6 }, C.gold);
  k.add(TRAY, new THREE.LatheGeometry([[6.2, 2.2], [7.0, 6], [4.6, 22], [0.01, 31]].map(([x, y]) => new THREE.Vector2(x, y)), 6));
  for (let i = 0; i < 3; i++) { const a = (i * TAU) / 3 + 0.5; k.add(TRAY, shard(2.6, 13), { x: Math.cos(a) * 7.6, y: 2, z: Math.sin(a) * 7.6, yaw: -a }); }
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + TAU / 12; k.add(GLOW, bar([Math.cos(a) * 6.6, 6, Math.sin(a) * 6.6], [Math.cos(a) * 4.4, 22, Math.sin(a) * 4.4], 0.34), undefined, '#ffe9a0'); k.add(GLOW, bar([Math.cos(a) * 4.4, 22, Math.sin(a) * 4.4], [0, 31.2, 0], 0.3), undefined, '#ffe9a0'); }
  const g = k.build('needle');
  noShadow(g);
  root.add(g);
  const star = new THREE.Shape();
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, r = i % 2 ? 1.5 : 5.2; if (i) star.lineTo(Math.cos(a) * r, Math.sin(a) * r); else star.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const s = new THREE.Mesh(new THREE.ExtrudeGeometry(star, { depth: 1.0, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.4, bevelSegments: 1 }).translate(0, 0, -0.5), new THREE.MeshBasicMaterial({ color: '#ffe680', toneMapped: false }));
  s.name = 'star';
  s.position.y = 36.5;
  s.userData['shadow'] = false;
  root.add(s);
  return root;
}

const cell = (n: number): { x: number; z: number } => ({ x: ((n - 1) % 3 - 1) * 25, z: (Math.floor((n - 1) / 3) - 2.5) * 22.4 });
function moduleTray(color: string, inTray: readonly number[]): THREE.Object3D {
  const k = new Kit(), root = new THREE.Group(), w = 80, d = 140;
  // A slab of ice with eighteen sockets; its near edge wears the owner's colour.
  k.add(TRAY, prism([{ x: -w / 2 + 5, z: -d / 2 }, { x: w / 2 - 5, z: -d / 2 }, { x: w / 2, z: -d / 2 + 5 }, { x: w / 2, z: d / 2 - 5 }, { x: w / 2 - 5, z: d / 2 }, { x: -w / 2 + 5, z: d / 2 }, { x: -w / 2, z: d / 2 - 5 }, { x: -w / 2, z: -d / 2 + 5 }], 5.5, 1));
  k.add(light(color), new THREE.BoxGeometry(w - 16, 1.2, 1.2), { y: 5.2, z: d / 2 - 3.2 });
  for (let n = 1; n <= 18; n++) {
    const c = cell(n), full = inTray.includes(n);
    k.add(SOLID, cyl(5.4, 0.5, 5.4, 6), { x: c.x, y: 5.2, z: c.z }, full ? C.navyLight : '#0c1222');
    k.add(GLOW, new THREE.RingGeometry(5.5, 6.2, 6).rotateX(-Math.PI / 2), { x: c.x, y: 5.56, z: c.z, yaw: Math.PI / 6 }, full ? C.light : '#6f87a6');
  }
  const g = k.build('tray');
  root.add(g);
  for (const n of inTray) { const m = controlModule({ n, color, owner: 'blue' }, null), c = cell(n); m.position.set(c.x, 5.3, c.z); root.add(m); }
  return root;
}

const DIE = new THREE.MeshPhysicalMaterial({ color: '#dcecfa', roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.15, envMapIntensity: 1.4 });
function die(value: number): THREE.Object3D {
  const k = new Kit(), s = 16, h = s / 2;
  k.add(DIE, prism([{ x: -h, z: -h }, { x: h, z: -h }, { x: h, z: h }, { x: -h, z: h }], s, 1.6));
  const rest = [1, 2, 3, 4, 5, 6].filter(v => v !== value && v !== 7 - value), l = rest[0]!, r = rest.find(v => v !== l && v !== 7 - l)!;
  const faces: [number, THREE.Matrix4][] = [
    [value, move(0, s + 0.05, 0)], [7 - value, new M4().makeRotationX(Math.PI).setPosition(0, -0.05, 0)],
    [l, new M4().makeRotationZ(-Math.PI / 2).setPosition(h + 0.05, h, 0)], [7 - l, new M4().makeRotationZ(Math.PI / 2).setPosition(-h - 0.05, h, 0)],
    [r, new M4().makeRotationX(Math.PI / 2).setPosition(0, h, h + 0.05)], [7 - r, new M4().makeRotationX(-Math.PI / 2).setPosition(0, h, -h - 0.05)],
  ];
  const spots: Record<number, [number, number][]> = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
  for (const [v, m] of faces) for (const [x, z] of spots[v]!) k.add(SOLID, new THREE.CircleGeometry(v === 1 ? 2.4 : 1.7, 6).rotateX(-Math.PI / 2), m.clone().multiply(move(x * 4.0, 0, z * 4.0)), C.navy);
  return k.build('die');
}

/** The back of a Leverage card: the same either way up. The aurora over a horizon of ice, and again below it. */
function cardBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  const r = makeRng(77);
  g.fillStyle = '#e9f1f8'; g.fillRect(0, 0, w, h);
  g.save(); g.beginPath(); g.roundRect(30, 30, w - 60, h - 60, 30); g.clip();
  const half = (): void => {
    const sky = g.createLinearGradient(0, 30, 0, h / 2);
    sky.addColorStop(0, '#070b1c'); sky.addColorStop(0.55, '#14204a'); sky.addColorStop(1, '#2a2f6a');
    g.fillStyle = sky; g.fillRect(0, 0, w, h / 2);
    for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,255,255,${0.35 + r() * 0.6})`; g.beginPath(); g.arc(r() * w, 30 + r() * h * 0.36, 0.7 + r() * 1.7, 0, TAU); g.fill(); }
    // Curtains of light.
    g.globalCompositeOperation = 'lighter';
    for (const [x0, col, amp] of [[90, '80,255,170', 70], [250, '70,230,255', 100], [400, '190,110,255', 80], [520, '90,255,190', 60]] as const) {
      for (let i = 0; i < 46; i++) {
        const x = x0 + (i - 23) * 5 + Math.sin(i * 0.5) * 18, top = 70 + Math.sin(i * 0.33 + x0) * 36, len = amp * 2.4 + Math.sin(i * 0.8) * 40;
        const gr = g.createLinearGradient(0, top, 0, top + len);
        gr.addColorStop(0, `rgba(${col},0)`); gr.addColorStop(0.3, `rgba(${col},0.22)`); gr.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gr; g.fillRect(x, top, 7, len);
      }
    }
    g.globalCompositeOperation = 'source-over';
    // The horizon: spires of ice, pale against the sky.
    g.fillStyle = '#9fc4e6';
    g.beginPath(); g.moveTo(0, h / 2);
    let x = 0;
    while (x < w) { const sw = 22 + r() * 46, sh = 30 + r() * r() * 150; g.lineTo(x, h / 2 - 12); g.lineTo(x + sw * 0.45, h / 2 - sh); g.lineTo(x + sw, h / 2 - 12); x += sw; }
    g.lineTo(w, h / 2); g.closePath(); g.fill();
    g.fillStyle = '#dcefff';
    g.beginPath(); g.moveTo(0, h / 2); x = -10;
    while (x < w) { const sw = 30 + r() * 60, sh = 16 + r() * 60; g.lineTo(x, h / 2 - 4); g.lineTo(x + sw * 0.55, h / 2 - sh); g.lineTo(x + sw, h / 2 - 4); x += sw; }
    g.lineTo(w, h / 2); g.closePath(); g.fill();
  };
  half();
  g.translate(w, h); g.rotate(Math.PI); half();
  g.restore();
  // The middle: a six-sided crystal with the star of the Tesseract in it.
  g.save(); g.translate(w / 2, h / 2);
  const hex = (rad: number): void => { g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + TAU / 12; if (i) g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); else g.moveTo(Math.cos(a) * rad, Math.sin(a) * rad); } g.closePath(); };
  hex(104); g.fillStyle = '#0c1430'; g.fill(); g.strokeStyle = '#e9f6ff'; g.lineWidth = 8; g.stroke();
  hex(84); g.strokeStyle = '#7fe3d0'; g.lineWidth = 3; g.stroke();
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + TAU / 12; g.strokeStyle = 'rgba(160,220,255,0.5)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * 84, Math.sin(a) * 84); g.stroke(); }
  g.fillStyle = '#f4fbff'; g.fill(pathMaterial('tesseract', 104));
  g.fillStyle = '#7fe3d0'; g.fill(pathMaterial('tesseract', 46));
  g.restore();
  g.strokeStyle = '#0c1430'; g.lineWidth = 6; g.beginPath(); g.roundRect(30, 30, w - 60, h - 60, 30); g.stroke();
  for (const q of [0, 1]) {
    g.save(); g.translate(w / 2, h / 2); g.rotate(q * Math.PI); g.translate(0, h / 2 - 78);
    g.fillStyle = '#e9f6ff'; g.font = '700 30px "Segoe UI", Roboto, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('L E V E R A G E', 0, 0);
    g.restore();
  }
}

export const parts: Parts = { belt, controlModule, meeple, teleporter, material, powerToken, startingPlayer, moduleTray, die, cardBack };
void GLASS; void TOP; void ngon;
