// Rust Frontier: the loose parts. Belts are trays of iron slats painted in the owner's colour, on
// timber trestles; a Control Module is a painted gear-box that drops onto the brass drive in a
// socket of the floor, its number on an enamel plate that turns to the viewer; the worker is a
// prospector; a Teleporter is the timbered mouth of a mine gallery.

import * as THREE from 'three';
import { Builder, numeral, sweepBelt } from '../../lib/solid';
import { FACE_VIEWER, type Material, type Parts, type PieceBelt } from '../../lib/types';
import { GREEN, TAU, TOP, bar, boltShape, dieFaces, lay, pips, rectShape, roundedPoly } from '../_shared-C/kit';
import { BELT, C, TRAY, beltMaterial, brass, flat, glow, playerPaint } from './materials';
import { bent, cage, socketHex } from './pieces';

const tint = (hex: string, t: number): THREE.Color => { const c = new THREE.Color(hex); return t >= 0 ? c.lerp(new THREE.Color('#ffffff'), t) : c.lerp(new THREE.Color('#000000'), -t); };

// ── Belt ────────────────────────────────────────────────────────────────────────────────────────

function belt(b: PieceBelt): THREE.Object3D {
  const g = new Builder();
  g.add(beltMaterial(b.color), sweepBelt(b, TRAY, { closed: false }));
  // A trestle bent every 6 mm of the chain; where the belt climbs over another they grow tall.
  for (let u = Math.ceil((b.chainStart - 3) / 6) * 6 + 3; u < b.chainStart + (b.s1 - b.s0); u += 6) {
    const s = b.s0 + u - b.chainStart;
    if (s > b.s0 + 1.6 && s < b.s1 - 1.6) bent(g, b, s);
  }
  for (const [end, s, dir] of [[b.prev, b.s0, 1], [b.next, b.s1, -1]] as const) {
    const loose = end.joins === 'none', at = s + dir * (loose ? 0.9 : 0.3), f = b.at(at), yaw = Math.atan2(f.tx, f.tz);
    if (!loose) {
      // Joined: an iron strap across, bolted with brass.
      g.box(flat, BELT.width + 0.5, 1.2, 0.6, { x: f.x, y: f.y + 1.4, z: f.z, yaw }, C.iron);
      for (const side of [-1, 1]) g.box(brass, 0.7, 0.5, 0.7, { x: f.x - f.tz * side * 4.3, y: f.y + 2.5, z: f.z + f.tx * side * 4.3, yaw });
      continue;
    }
    // Loose: a timber buffer, a cream board across it.
    for (const side of [-1, 1]) g.box(flat, 1.1, 4.6, 1.1, { x: f.x - f.tz * side * 3.9, y: TOP - 0.05, z: f.z + f.tx * side * 3.9, yaw }, C.timberDark);
    g.box(flat, BELT.width + 1.2, 1.7, 0.7, { x: f.x - f.tx * dir * 0.5, y: f.y + 2.5, z: f.z - f.tz * dir * 0.5, yaw }, C.cream);
    g.box(flat, 2.2, 1.74, 0.74, { x: f.x - f.tx * dir * 0.5, y: f.y + 2.5, z: f.z - f.tz * dir * 0.5, yaw }, C.roof);
  }
  return g.build('belt');
}

// ── Control Module ──────────────────────────────────────────────────────────────────────────────

/** A gear-box: six-sided, painted, banded with iron, its number on an enamel plate. Its foot is at the origin. */
function gearBox(n: number, color: string, turning: boolean): THREE.Object3D {
  const g = new Builder(), paint = playerPaint(color);
  g.cylinder(paint, 4.05, 4.4, { yaw: Math.PI / 6 }, { sides: 6, top: 3.8 });
  for (const y of [0, 3.7]) g.cylinder(flat, 4.25 - y * 0.06, 0.7, { y, yaw: Math.PI / 6 }, { sides: 6, color: C.iron });
  g.cylinder(flat, 2.6, 0.5, { y: 4.4, yaw: Math.PI / 6 }, { sides: 6, color: C.ironMid });
  for (let i = 0; i < 6; i++) g.add(brass, new THREE.SphereGeometry(0.42, 5, 4), { x: Math.cos((i / 6) * TAU) * 3.4, y: 4.45, z: Math.sin((i / 6) * TAU) * 3.4 });
  const out = g.build('gearbox');
  const face = new THREE.Group(), lean = new THREE.Group(), s = new Builder();
  face.name = turning ? FACE_VIEWER : 'number';
  face.position.y = 4.9;
  // Two brass stalks stand on the box; the plate leans back on them.
  const stalks = new Builder();
  for (const x of [-2.6, 2.6]) stalks.add(brass, bar([x, -0.4, -0.2], [x, 2.6, -1.4], 0.5));
  face.add(stalks.build('stalks'));
  lean.rotation.x = 0.8;
  lean.position.set(0, 3, 0.5);
  s.add(paint, lay(roundedPoly([[-4.9, 3.2], [-3.9, 4.2], [3.9, 4.2], [4.9, 3.2], [4.9, -3.2], [3.9, -4.2], [-3.9, -4.2], [-4.9, -3.2]], 0), 0.7, 2), { y: -0.7 });
  s.add(flat, lay(rectShape(8.4, 7, 0.6), 0.14, 2), {}, C.enamel);
  const plateFace = s.build('plate');
  const num = numeral(n, 7, '#2a1b15', { glow: true, weight: 800 });
  num.position.y = 0.2;
  num.userData['shadow'] = false;
  lean.add(num);
  lean.add(plateFace);
  face.add(lean);
  out.add(face);
  return out;
}

// ── Materials ───────────────────────────────────────────────────────────────────────────────────

const ball = new THREE.MeshStandardMaterial({ name: 'ball', color: GREEN.sphere, emissive: GREEN.sphere, emissiveIntensity: 0.14, flatShading: true, roughness: 0.4, metalness: 0.25 });

function material(m: Material): THREE.Object3D {
  const g = new Builder();
  if (m === 'ore') {
    // Raw ore: a three-sided lump of red rock, green crystals breaking out of it.
    g.add(flat, new THREE.CylinderGeometry(3.4, 6.6, 2.4, 3, 1).rotateY(Math.PI / 6).translate(0, 1.2, 0), {}, C.rock);
    const shard = (r: number, h: number, x: number, z: number, roll: number, pitch: number, c: string): Builder => g.add(flat, new THREE.ConeGeometry(r, h, 4).translate(0, h / 2, 0), { x, y: 1.4, z, roll, pitch }, c);
    shard(2.3, 5, 0.2, -0.4, 0.1, 0.1, GREEN.ore); shard(1.6, 3.8, -2.4, 1.6, 0.5, 0.2, '#a6e894'); shard(1.5, 3.4, 2.6, 1.4, -0.5, 0.25, '#84d470'); shard(1.2, 3, 0.4, -2.8, 0, -0.6, '#b4eea2');
  } else if (m === 'plate') {
    // A rolled plate, slanted as its symbol is, riveted at the corners.
    const cut: [number, number][] = [[-3.2, 4.3], [7.8, 4.3], [3.2, -4.3], [-7.8, -4.3]];
    g.add(flat, lay(roundedPoly(cut, 0.5), 1, 1), {}, tint(GREEN.plate, -0.28));
    g.add(flat, lay(roundedPoly(cut.map(([x, y]) => [x * 0.9, y * 0.86] as [number, number]), 0.4), 1.2, 1), { y: 1 }, GREEN.plate);
    for (const [x, y] of cut) g.add(brass, new THREE.SphereGeometry(0.5, 5, 4), { x: x * 0.72, y: 2.25, z: -y * 0.66 });
  } else if (m === 'sphere') {
    g.add(ball, new THREE.IcosahedronGeometry(4.2, 1), { y: 4.2 });
  } else {
    // The prize: a dark green stone turning in a brass cage.
    const t = cage(6.8);
    t.position.y = 4.6;
    const out = new THREE.Group();
    out.name = 'tesseract';
    out.add(t);
    return out;
  }
  return g.build(m);
}

// ── The rest ────────────────────────────────────────────────────────────────────────────────────

/** A prospector: a poncho in the player's colour, a wide hat, a pick over the shoulder. */
function meeple(color: string): THREE.Object3D {
  const g = new Builder(), paint = playerPaint(color);
  for (const s of [-1, 1]) {
    g.box(flat, 1.9, 1.1, 3, { x: s * 1.4, z: 0.3 }, C.soot);
    g.box(flat, 1.7, 3.4, 1.9, { x: s * 1.4, y: 1 }, C.timberDark);
  }
  g.cylinder(paint, 3.9, 5.2, { y: 3.6 }, { top: 1.7, sides: 7 });
  g.add(flat, new THREE.IcosahedronGeometry(1.9, 0), { y: 10 }, '#e2b78e');
  g.cylinder(flat, 3.7, 0.45, { y: 10.9 }, { sides: 9, color: C.timberDark });
  g.cylinder(flat, 1.9, 1.7, { y: 11.3 }, { top: 1.5, sides: 9, color: C.timberDark });
  g.cylinder(paint, 1.98, 0.5, { y: 11.3 }, { sides: 9 });
  // The pick, and a bedroll on the back.
  g.add(flat, bar([2.6, 3.2, 1.2], [3.4, 12.4, -1.6], 0.5), {}, C.timberLight);
  g.add(flat, bar([1.2, 12.2, -1.4], [5.6, 12, -1.9], 0.7), {}, C.iron);
  g.add(flat, new THREE.CylinderGeometry(1.1, 1.1, 4.6, 6).rotateZ(Math.PI / 2), { y: 6.6, z: -2.6 }, C.cream);
  return g.build('prospector');
}

/** The timbered mouth of a gallery, painted in the player's colour; it opens towards the building (+x). */
function teleporter(color: string): THREE.Object3D {
  const g = new Builder(), paint = playerPaint(color);
  // Plank walls that lean in, a ridged roof of the same paint, timber at the corners.
  for (const s of [-1, 1]) {
    g.box(paint, 5.8, 6.2, 0.9, { x: -0.4, z: s * 5.2 });
    g.box(flat, 0.5, 6.3, 1.2, { x: -3.4, z: s * 5.25 }, C.timberDark);
  }
  g.box(paint, 0.9, 6.2, 10.6, { x: -3.2 });
  const roof = new THREE.BufferGeometry(), R: [number, number, number][] = [[-4, 6, -6.2], [3.4, 6, -6.2], [3.4, 8.9, 0], [-4, 8.9, 0], [-4, 6, 6.2], [3.4, 6, 6.2]];
  roof.setAttribute('position', new THREE.Float32BufferAttribute([[0, 3, 2], [0, 2, 1], [4, 5, 2], [4, 2, 3], [0, 4, 3], [1, 2, 5], [0, 1, 5], [0, 5, 4]].flatMap(t => t.flatMap(i => R[i]!)), 3));
  roof.computeVertexNormals();
  g.add(paint, roof);
  g.box(flat, 8, 0.5, 0.9, { x: -0.3, y: 8.75 }, C.iron);
  // The timber frame of the mouth, and the glow inside it.
  for (const s of [-1, 1]) g.box(flat, 1.2, 6.6, 1.2, { x: 2.7, z: s * 5.3 }, C.timberLight);
  g.box(flat, 1.3, 1.2, 12.2, { x: 2.7, y: 5.6 }, C.timberLight);
  g.add(glow, new THREE.PlaneGeometry(9.4, 5.7).rotateY(Math.PI / 2), { x: 2, y: 2.85 }, tint(color, 0.62));
  for (const r of [2.5, 1.4]) g.add(glow, new THREE.RingGeometry(r - 0.42, r, 4).rotateZ(Math.PI / 4).rotateY(Math.PI / 2), { x: 2.1 + (3 - r) * 0.02, y: 2.9 }, '#ffffff');
  g.add(glow, new THREE.OctahedronGeometry(0.8), { x: 2.9, y: 7.5 }, C.lit);
  return g.build('teleporter');
}

function cogShape(r: number, teeth: number): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < teeth * 4; i++) { const a = (i / (teeth * 4)) * TAU, k = i % 4 < 2 ? r : r * 0.88; if (i) s.lineTo(Math.cos(a) * k, Math.sin(a) * k); else s.moveTo(k, 0); }
  s.closePath();
  return s;
}

function powerToken(): THREE.Object3D {
  const g = new Builder();
  g.add(brass, lay(cogShape(11, 14), 2, 1));
  g.cylinder(flat, 8.6, 0.4, { y: 2 }, { sides: 14, color: C.soot });
  g.add(glow, lay(boltShape(13.5), 0.2), { y: 2.4 }, C.power);
  return g.build('powerToken');
}

/** The water tower of the first camp: whoever holds it starts. */
function startingPlayer(): THREE.Object3D {
  const g = new Builder();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4, c = Math.cos(a), s = Math.sin(a), n = (i + 1) % 4, a2 = (n / 4) * TAU + Math.PI / 4, c2 = Math.cos(a2), s2 = Math.sin(a2);
    g.add(flat, bar([c * 14, 0, s * 14], [c * 8.4, 23, s * 8.4], 1.5), {}, C.timber);
    g.add(flat, bar([c * 12.4, 6.5, s * 12.4], [c2 * 12.4, 6.5, s2 * 12.4], 0.8), {}, C.timberDark);
    g.add(flat, bar([c * 10.2, 15.5, s * 10.2], [c2 * 10.2, 15.5, s2 * 10.2], 0.8), {}, C.timberDark);
    g.add(flat, bar([c * 12.4, 6.5, s * 12.4], [c2 * 10.2, 15.5, s2 * 10.2], 0.6), {}, C.timberDark);
  }
  g.cylinder(flat, 10.6, 1, { y: 22.5 }, { sides: 10, color: C.timberDark });
  g.cylinder(flat, 9.6, 10, { y: 23.5 }, { sides: 10, top: 9, color: C.plank });
  for (const y of [25, 28.5, 32]) g.cylinder(flat, 9.75 - (y - 23.5) * 0.06, 0.6, { y }, { sides: 10, color: C.iron });
  g.cylinder(flat, 10.6, 6, { y: 33.5 }, { sides: 10, top: 0.4, color: C.roof });
  g.add(brass, new THREE.OctahedronGeometry(1.3), { y: 40.2 });
  g.add(flat, bar([8.6, 25, 0], [15, 21, 0], 1), {}, C.iron);
  g.add(flat, bar([15, 21, 0], [15, 17.5, 0], 1), {}, C.iron);
  return g.build('waterTower');
}

/** A timber tray of eighteen sockets, three by six, 1 to 18 from the far left. */
function moduleTray(color: string, inTray: readonly number[]): THREE.Object3D {
  const g = new Builder(), out = new THREE.Group();
  g.box(flat, 81, 4, 142, {}, C.timberDark);
  for (let i = 0; i < 9; i++) g.box(flat, 8.4, 1, 138, { x: -34.4 + i * 8.6, y: 4 }, i % 2 ? C.plank : C.timberLight);
  for (const s of [-1, 1]) { g.box(playerPaint(color), 81.6, 2.4, 2, { y: 4, z: s * 70.2 }); g.box(playerPaint(color), 2, 2.4, 142.4, { x: s * 39.8, y: 4 }); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.box(brass, 3.4, 2.6, 3.4, { x: sx * 39.2, y: 4, z: sz * 69.6 });
  for (let n = 1; n <= 18; n++) {
    const x = ((n - 1) % 3 - 1) * 24.5, z = (Math.floor((n - 1) / 3) - 2.5) * 22.4, has = inTray.includes(n);
    socketHex(g, x, 5, z, has);
    if (has) { const c = gearBox(n, color, false); c.position.set(x, 5.9, z); out.add(c); }
  }
  out.add(g.build('tray'));
  return out;
}

/** A die of bleached wood with burnt pips. */
function die(value: number): THREE.Object3D {
  const g = new Builder(), h = 8;
  g.box(flat, 16, 16, 16, {}, C.enamel);
  for (const f of dieFaces(value)) {
    for (const [u, v] of pips(f.value)) {
      const at = new THREE.Vector3(u * 8.6, h + 0.03, v * 8.6).applyQuaternion(f.q);
      g.add(flat, new THREE.CircleGeometry(1.75, 6).rotateX(-Math.PI / 2).applyQuaternion(f.q).translate(at.x, at.y + h, at.z), undefined, f.value === 1 ? C.roof : C.soot);
    }
    // An iron band along each edge of the top and bottom.
  }
  for (const y of [0, 15]) for (const [w, d, x, z] of [[16.3, 1, 0, 7.7], [16.3, 1, 0, -7.7], [1, 16.3, 7.7, 0], [1, 16.3, -7.7, 0]] as const) g.box(flat, w, 1, d, { x, y, z }, C.timberLight);
  return g.build('die');
}

/** The back of a Leverage card: a lever and its weight before the mesas at sunset. */
function cardBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  const u = w / 630;
  const sky = g.createLinearGradient(0, 0, 0, h * 0.7);
  sky.addColorStop(0, '#7a3a4a'); sky.addColorStop(0.5, '#d9774f'); sky.addColorStop(1, '#f6c98a');
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  // The sun, in bands.
  g.fillStyle = '#fde9b8'; g.beginPath(); g.arc(w / 2, h * 0.5, 150 * u, 0, 7); g.fill();
  g.fillStyle = '#eda265';
  for (let i = 0; i < 5; i++) g.fillRect(w / 2 - 160 * u, h * 0.5 + (30 + i * 26) * u, 320 * u, (5 + i * 2.2) * u);
  // Mesas, three layers deep.
  const layer = (base: number, color: string, pts: readonly (readonly [number, number])[]): void => {
    g.fillStyle = color; g.beginPath(); g.moveTo(0, h);
    for (const [x, y] of pts) g.lineTo(x * w, base + y * u);
    g.lineTo(w, h); g.fill();
  };
  layer(h * 0.66, '#b5573d', [[0, 0], [0.08, 0], [0.1, -70], [0.3, -70], [0.32, -20], [0.5, -20], [0.52, 10], [0.7, 10], [0.72, -90], [0.9, -90], [0.92, -30], [1, -30]]);
  layer(h * 0.75, '#8b3d2e', [[0, -20], [0.2, -20], [0.22, 20], [0.4, 20], [0.42, -40], [0.6, -40], [0.63, 30], [0.85, 30], [0.87, -10], [1, -10]]);
  layer(h * 0.86, '#4f2320', [[0, 0], [0.3, 0], [0.33, 30], [0.66, 30], [0.7, -10], [1, -10]]);
  // The lever: a beam on a fulcrum, a small weight lifting a great one.
  g.save(); g.translate(w / 2, h * 0.36); g.scale(1.25, 1.25);
  g.fillStyle = '#3b302d';
  g.beginPath(); g.moveTo(-9 * u, 0); g.lineTo(9 * u, 0); g.lineTo(46 * u, 104 * u); g.lineTo(-46 * u, 104 * u); g.fill();
  g.rotate(-0.24);
  g.fillStyle = '#3b302d'; g.fillRect(-200 * u, -10 * u, 400 * u, 20 * u);
  g.fillStyle = '#c99a3c'; g.beginPath(); g.arc(0, 0, 14 * u, 0, 7); g.fill();
  for (const x of [-180, -120, -60, 60, 120, 180]) { g.beginPath(); g.arc(x * u, 0, 4.5 * u, 0, 7); g.fill(); }
  g.fillStyle = '#92DF7E'; g.beginPath(); g.moveTo(-190 * u, -12 * u); g.lineTo(-166 * u, -54 * u); g.lineTo(-142 * u, -12 * u); g.fill();
  g.fillStyle = '#114218'; g.strokeStyle = '#f4ead0'; g.lineWidth = 5 * u;
  const s = 46 * u, k = 12 * u;
  g.translate(160 * u, -64 * u);
  g.beginPath(); g.moveTo(0, -s); g.lineTo(k, -k); g.lineTo(s, 0); g.lineTo(k, k); g.lineTo(0, s); g.lineTo(-k, k); g.lineTo(-s, 0); g.lineTo(-k, -k); g.closePath(); g.fill(); g.stroke();
  g.restore();
  // A riveted frame.
  g.strokeStyle = '#3b302d'; g.lineWidth = 30 * u; g.strokeRect(15 * u, 15 * u, w - 30 * u, h - 30 * u);
  g.strokeStyle = '#c99a3c'; g.lineWidth = 3 * u; g.strokeRect(34 * u, 34 * u, w - 68 * u, h - 68 * u);
  g.fillStyle = '#c99a3c';
  for (let x = 40; x < 600; x += 50) for (const y of [15 * u, h - 15 * u]) { g.beginPath(); g.arc(x * u, y, 5 * u, 0, 7); g.fill(); }
  for (let y = 40; y < 850; y += 50) for (const x of [15 * u, w - 15 * u]) { g.beginPath(); g.arc(x, y * u, 5 * u, 0, 7); g.fill(); }
}

export const parts: Parts = {
  belt,
  controlModule: (m, seat) => gearBox(m.n, m.color, seat !== null),
  meeple, teleporter: color => teleporter(color), material, powerToken, startingPlayer, moduleTray, die, cardBack,
};
