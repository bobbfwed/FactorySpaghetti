// Toy Box: everything that is not a board piece. The belt is a toy conveyor of painted slats between
// two bare wooden rails; a Control Module is a number block; the worker a peg doll in a hard hat.

import * as THREE from 'three';
import { Builder, canvasTexture, sweepBelt } from '../../lib/solid';
import { FACE_VIEWER, type Material, type ModuleFace, type Parts, type PieceBelt, type Seat } from '../../lib/types';
import { C, GREEN, M, ball, drum, ghostMat, numeralMat, numeralQuad, plank, playerPaint, rbox, rect, ring, roundPoly, scaleUv, shade, sign, signMat, turned } from './kit';
import { BELT, CUBE, hypercube, turnCube } from './buildings';

export const SPEED = 11;
/** Millimetres of belt on one copy of the slat picture: four slats, the fourth a cream arrow head. */
const PERIOD = 12;

// ── The belt ────────────────────────────────────────────────────────────────────────────────────

const slatBump = canvasTexture(128, 64, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#000000'; g.lineWidth = 5; g.lineJoin = 'miter';
  for (let i = 0; i < 4; i++) vee(g, (i + 0.72) * (w / 4), w, h);
}, { repeat: true, data: true });
slatBump.repeat.set(1 / PERIOD, 1 / 6.6);
function vee(g: CanvasRenderingContext2D, x: number, w: number, h: number): void {
  const a = (w / PERIOD) * 1.7;
  for (const dx of [-w, 0, w]) { g.beginPath(); g.moveTo(x + dx - a, -2); g.lineTo(x + dx, h / 2); g.lineTo(x + dx - a, h + 2); g.stroke(); }
}
const slats = new Map<string, { mat: THREE.MeshStandardMaterial; map: THREE.CanvasTexture }>();
function slatMat(color: string): THREE.MeshStandardMaterial {
  let s = slats.get(color);
  if (!s) {
    const map = canvasTexture(192, 96, (g, w, h) => {
      g.fillStyle = color; g.fillRect(0, 0, w, h);
      // Every other slat a shade lighter, so the slats show from far away too.
      g.lineJoin = 'miter';
      g.strokeStyle = shade(color, 0.16); g.lineWidth = w / 8;
      for (const i of [0, 2]) vee(g, (i + 0.72 + 0.5) * (w / 4), w, h);
      g.strokeStyle = shade(color, -0.42); g.lineWidth = 5.5;
      for (let i = 0; i < 4; i++) vee(g, (i + 0.72) * (w / 4), w, h);
      g.strokeStyle = '#fff6df'; g.lineWidth = 15;
      vee(g, (3 + 0.72 + 0.5) * (w / 4), w, h);
    }, { repeat: true });
    map.repeat.set(1 / PERIOD, 1 / 6.6);
    const mat = new THREE.MeshStandardMaterial({ name: `slats-${color}`, map, bumpMap: slatBump, bumpScale: 1.2, roughness: 0.42 });
    slats.set(color, s = { mat, map });
  }
  return s.mat;
}
/** Run the slats: called once a frame. */
export function runBelts(t: number): void {
  const o = -((t * SPEED) / PERIOD) % 1;
  slatBump.offset.x = o;
  for (const s of slats.values()) s.map.offset.x = o;
}

const RAIL: readonly (readonly [number, number])[] = [[0, 0], [0, 1.45], [0.3, 1.8], [0.95, 1.8], [1.2, 1.5], [1.2, 0]];
const buffer = rbox(BELT.width + 0.6, 3.4, 2.2, 0.6);
const knob = ball(0.95, 10);

function belt(b: PieceBelt): THREE.Object3D {
  const g = new Builder(), w = BELT.width / 2;
  g.add(slatMat(b.color), sweepBelt(b, [[-w + 1.1, 1.5], [w - 1.1, 1.5]], { closed: false }));
  for (const s of [-1, 1]) {
    const prof = s < 0 ? RAIL.map(([x, y]) => [-w + x, y] as const) : RAIL.map(([x, y]) => [w - x, y] as const).reverse();
    g.add(M.wood, scaleUv(sweepBelt(b, prof, { caps: true }), 1 / 30, 1 / 5), undefined, C.beech);
  }
  // A loose end gets a buffer stop in the owner's colour.
  for (const [e, s, dir] of [[b.prev, b.s0 + 1.3, -1], [b.next, b.s1 - 1.3, 1]] as const) {
    if (e.joins !== 'none') continue;
    const f = b.at(s), yaw = Math.atan2(f.tx, f.tz);
    g.add(playerPaint(b.color), buffer, { x: f.x, y: f.y - 0.1, z: f.z, yaw });
    for (const k of [-1, 1]) g.add(M.wood, knob, { x: f.x - f.tz * 2.4 * k + f.tx * 1.2 * dir, y: f.y + 1.1, z: f.z + f.tx * 2.4 * k + f.tz * 1.2 * dir }, C.maple);
  }
  // Short piers under a belt that climbs over another.
  for (let s = b.s0 + 2; s < b.s1 - 1; s += 6.5) { const f = b.at(s); if (f.y > 3.5) g.add(M.wood, rbox(BELT.width - 1.4, f.y - 3 + 0.4, 1.6, 0.3, 1), { x: f.x, y: 2.9, z: f.z, yaw: Math.atan2(f.tx, f.tz) }, C.maple); }
  return g.build('belt');
}

// ── Control Modules: number blocks ──────────────────────────────────────────────────────────────

const cubeGeo = rbox(CUBE, CUBE, CUBE, 1.1, 3);
function numerals(n: number, top: boolean): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 4; k++) out.push(numeralQuad(n, 7.4).rotateX(Math.PI / 2).translate(0, CUBE / 2 + 0.25, CUBE / 2 + 0.03).rotateY((k * Math.PI) / 2));
  if (top) out.push(numeralQuad(n, 7.8).translate(0, CUBE + 0.03, 0));
  return out;
}
function controlModule(m: ModuleFace, seat: Seat | null): THREE.Object3D {
  const g = new THREE.Group(), b = new Builder();
  b.add(playerPaint(m.color), cubeGeo);
  for (const q of numerals(m.n, !seat)) b.add(numeralMat, q);
  g.add(b.build('block'));
  if (seat) {
    // On a building the top numeral keeps turning to the viewer.
    const face = new THREE.Group();
    face.name = FACE_VIEWER;
    face.position.y = CUBE + 0.03;
    face.add(new THREE.Mesh(numeralQuad(m.n, 7.8), numeralMat));
    g.add(face);
  }
  return g;
}

// ── The four materials ──────────────────────────────────────────────────────────────────────────

export const oreGeo = plank(roundPoly([[0, -7], [6.6, 4.4], [-6.6, 4.4]], 1.7), 4.6, 0.7);
/** The same shape with few triangles, for Ore lying about on the mines. */
export const oreSmall = new THREE.ExtrudeGeometry(roundPoly([[0, -7], [6.6, 4.4], [-6.6, 4.4]], 1.7), { depth: 3.8, bevelEnabled: true, bevelSize: 0.4, bevelThickness: 0.4, bevelSegments: 1, curveSegments: 3 }).rotateX(-Math.PI / 2).translate(0, 0.4, 0);
const plateGeo = plank(rect(7.3, 4.4, 1.3, 2.3), 2.9, 0.6);
function material(m: Material): THREE.Object3D {
  if (m === 'tesseract') {
    const g = new THREE.Group(), cube = hypercube(8.2, 1.4, '#16501f');
    cube.position.y = 7.5;
    cube.userData = { speed: 0.9 };
    g.add(cube);
    return g;
  }
  const b = new Builder();
  if (m === 'ore') b.add(M.green, oreGeo, {}, GREEN.ore);
  else if (m === 'plate') b.add(M.green, plateGeo, {}, GREEN.plate);
  else b.add(M.green, ball(5, 24), {}, GREEN.sphere).add(M.green, ring(4.72, 0.5, 24), { y: 4.5 }, '#2f8a37');
  return b.build(m);
}

// ── Meeple: a peg doll in a hard hat ────────────────────────────────────────────────────────────

const dollBody = turned([[0, 0], [3.7, 0], [4.25, 0.5], [4.25, 1.3], [3.1, 7.8], [2.5, 9.4], [0, 9.4]], 24);
/** A helmet that leaves the wooden face free: the top third of a ball round the head. */
const hat = new THREE.SphereGeometry(3.95, 20, 6, 0, Math.PI * 2, 0, 1.2);
function meeple(color: string): THREE.Object3D {
  const b = new Builder(), paint = playerPaint(color);
  b.add(paint, dollBody);
  b.add(M.wood, ball(3.6, 20), { y: 8.5 }, C.maple);
  b.add(paint, hat, { y: 12.1 }).add(paint, ball(0.8, 10), { y: 15.6 });
  for (const s of [-1, 1]) b.add(M.paint, ball(0.5, 8), { x: s * 1.35, y: 11.0, z: 3.2 }, C.ink);
  return b.build('meeple');
}

// ── Teleporter: three arches, one inside the other, and a spinning disc ─────────────────────────

function archGeo(W: number, H: number, bar: number, d: number): THREE.BufferGeometry {
  const s = new THREE.Shape(), w = W - bar;
  s.moveTo(-W, 0); s.lineTo(-W, H - W); s.absarc(0, H - W, W, Math.PI, 0, true); s.lineTo(W, 0); s.lineTo(w, 0); s.lineTo(w, H - W); s.absarc(0, H - W, w, 0, Math.PI, false); s.lineTo(-w, 0); s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: d - 0.5, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 1, curveSegments: 10 }).translate(0, 0, -d / 2 + 0.25).rotateY(Math.PI / 2);
}
const arches = [archGeo(5.0, 9.4, 1.35, 2.5), archGeo(4.25, 8.2, 1.3, 2.5), archGeo(3.55, 7.0, 1.3, 2.5)];
function teleporter(color: string): THREE.Object3D {
  const g = new THREE.Group(), b = new Builder(), paint = playerPaint(color);
  b.add(paint, arches[0]!, { x: -2.6 }).add(M.paint, arches[1]!, { x: -0.1 }, C.cream).add(paint, arches[2]!, { x: 2.4 });
  b.add(paint, rbox(8, 0.7, 10.4, 0.3, 1), { x: -0.1, y: -0.1 });
  g.add(b.build('teleporter'));
  const swirl = new THREE.Mesh(sign('swirl', 6.6, 6.6).rotateX(Math.PI / 2).rotateY(Math.PI / 2), signMat);
  swirl.name = 'swirl';
  swirl.position.set(-2.2, 4.6, 0);
  g.add(swirl);
  return g;
}

// ── Small things ────────────────────────────────────────────────────────────────────────────────

function powerToken(): THREE.Object3D {
  const b = new Builder();
  b.add(M.paint, drum(11, 2.4, 0.7, 36), {}, C.sun).add(M.paint, ring(9.2, 0.5, 36), { y: 1.75 }, C.butter);
  b.add(signMat, sign('token', 13.5, 13.5), { y: 2.43 });
  return b.build('powerToken');
}

/** The starting player's piece: a spinning top that never falls over. */
function startingPlayer(): THREE.Object3D {
  const root = new THREE.Group(), turn = new THREE.Group(), lean = new THREE.Group(), spin = new THREE.Group(), b = new Builder();
  const part = (pts: readonly (readonly [number, number])[], c: string, wood = false): void => { b.add(wood ? M.wood : M.paint, turned(pts, 32), {}, c); };
  part([[0, 0], [0.9, 1.3], [4.2, 6.2]], C.walnut, true);
  part([[4.2, 6.2], [11.6, 12.6], [12.9, 14.6]], C.blush);
  part([[12.9, 14.6], [13.4, 16], [13.2, 17.6]], C.cream);
  part([[13.2, 17.6], [12.2, 19.4], [8.4, 21.2]], C.powder);
  part([[8.4, 21.2], [3.2, 22.6], [1.9, 24]], C.butter);
  part([[1.9, 24], [1.7, 30.5], [2.9, 31.6], [3.1, 33.2], [2.2, 34.4], [0, 34.8]], C.beech, true);
  spin.add(b.build('top'));
  spin.name = 'whirl'; lean.rotation.z = 0.15; lean.add(spin); turn.add(lean); root.add(turn); root.name = 'startingPlayer';
  return root;
}

/** The tray: a pull-along wagon in the player's colour with a place for each of the 18 number blocks. */
function moduleTray(color: string, inTray: readonly number[]): THREE.Object3D {
  const b = new Builder(), paint = playerPaint(color), deck = 10;
  b.add(paint, rbox(58, 6, 118, 1.6, 2), { y: deck - 6 });
  b.add(M.wood, plank(rect(26.5, 56.5, 2), 0.7, 0.2), { y: deck - 0.1 }, C.maple);
  for (let n = 1; n <= 18; n++) {
    const x = ((n - 1) % 3 - 1) * 17, z = (Math.floor((n - 1) / 3) - 2.5) * 18.4;
    b.add(M.paint, rbox(CUBE + 1.6, 0.3, CUBE + 1.6, 0.1, 1), { x, y: deck + 0.42, z }, C.coal);
    if (inTray.includes(n)) {
      b.add(paint, cubeGeo, { x, y: deck + 0.6, z });
      for (const q of numerals(n, true)) b.add(numeralMat, q, { x, y: deck + 0.6, z });
    } else b.add(ghostMat, numeralQuad(n, 7.6), { x, y: deck + 0.76, z });
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.add(M.wood, drum(6, 3.2, 0.9, 24).clone().rotateZ(Math.PI / 2), { x: sx * 30.6 + 1.6, y: 6, z: sz * 38 }, C.beech);
    b.add(M.paint, drum(1.5, 0.7, 0.3, 12).clone().rotateZ(Math.PI / 2), { x: sx * 32.3 + (sx > 0 ? 0 : 0.7), y: 6, z: sz * 38 }, C.coal);
  }
  // The cord and its bead.
  b.add(M.paint, rbox(0.8, 0.8, 9, 0.3, 1), { y: 5.4, z: -62.5, pitch: -0.45 }, C.cream).add(M.wood, ball(2.6, 16), { y: 0, z: -68 }, C.cherry);
  return b.build('tray');
}

const pip = new THREE.CylinderGeometry(1.45, 1.45, 0.08, 14);
const PIPS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};
function die(value: number): THREE.Object3D {
  const b = new Builder(), h = 8;
  b.add(M.wood, rbox(16, 16, 16, 2.6, 3).clone().translate(0, -8, 0), {}, C.maple);
  // 1 up, 6 down, 2 front, 5 back, 3 right, 4 left; then the wanted face is turned up.
  const faces: [number, THREE.Euler][] = [[1, new THREE.Euler(0, 0, 0)], [6, new THREE.Euler(Math.PI, 0, 0)], [2, new THREE.Euler(Math.PI / 2, 0, 0)], [5, new THREE.Euler(-Math.PI / 2, 0, 0)], [3, new THREE.Euler(0, 0, -Math.PI / 2)], [4, new THREE.Euler(0, 0, Math.PI / 2)]];
  for (const [n, e] of faces) for (const [i, j] of PIPS[n]!) b.add(M.paint, pip.clone().translate(i * 3.9, h + 0.03, j * 3.9).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(e)), {}, n === 1 ? '#c8553f' : C.ink);
  const up: Record<number, THREE.Euler> = { 1: new THREE.Euler(), 6: new THREE.Euler(Math.PI, 0, 0), 2: new THREE.Euler(-Math.PI / 2, 0, 0), 5: new THREE.Euler(Math.PI / 2, 0, 0), 3: new THREE.Euler(0, 0, Math.PI / 2), 4: new THREE.Euler(0, 0, -Math.PI / 2) };
  const g = b.build('die');
  g.rotation.copy(up[value] ?? up[1]!);
  const root = new THREE.Group();
  g.position.y = 8;
  root.add(g);
  return root;
}

/** The back of a Leverage card: the four shapes as a quiet pattern, a wind-up key in the middle. */
function cardBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  const u = w / 63;
  g.fillStyle = '#f6eedc'; g.fillRect(0, 0, w, h);
  g.save();
  g.beginPath(); g.roundRect(3.2 * u, 3.2 * u, w - 6.4 * u, h - 6.4 * u, 3.2 * u); g.clip();
  g.fillStyle = '#e9c9bd'; g.fillRect(0, 0, w, h);
  // Rows of blocks in soft colours.
  const tones = ['#f6eedc', '#f3d98c', '#c3d6e2', '#d4c8e4', '#cbe0d2'];
  let k = 0;
  for (let j = -1; j < 14; j++) for (let i = -1; i < 9; i++) {
    const x = (i + (j % 2 ? 0.5 : 0)) * 8.2 * u, y = j * 7.1 * u, s = 5.2 * u, kind = (i + j * 3 + 12) % 4;
    g.fillStyle = tones[(k++ * 7 + j) % tones.length]!;
    g.beginPath();
    if (kind === 0) { g.moveTo(x, y - s * 0.55); g.lineTo(x + s * 0.6, y + s * 0.45); g.lineTo(x - s * 0.6, y + s * 0.45); }
    else if (kind === 1) { g.moveTo(x - s * 0.35, y - s * 0.4); g.lineTo(x + s * 0.7, y - s * 0.4); g.lineTo(x + s * 0.35, y + s * 0.4); g.lineTo(x - s * 0.7, y + s * 0.4); }
    else if (kind === 2) g.arc(x, y, s * 0.5, 0, Math.PI * 2);
    else g.rect(x - s * 0.45, y - s * 0.45, s * 0.9, s * 0.9);
    g.closePath(); g.fill();
  }
  g.restore();
  g.strokeStyle = '#4d4640'; g.lineWidth = 0.7 * u;
  g.beginPath(); g.roundRect(3.2 * u, 3.2 * u, w - 6.4 * u, h - 6.4 * u, 3.2 * u); g.stroke();
  // The medallion.
  const cx = w / 2, cy = h / 2;
  g.fillStyle = '#f6eedc'; g.beginPath(); g.ellipse(cx, cy, 23 * u, 23 * u, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#4d4640'; g.lineWidth = 0.9 * u; g.stroke();
  g.beginPath(); g.ellipse(cx, cy, 20.6 * u, 20.6 * u, 0, 0, Math.PI * 2); g.lineWidth = 0.35 * u; g.stroke();
  // A wind-up key: the lever that sets things going.
  g.save(); g.translate(cx, cy - 3.5 * u); g.rotate(-0.5);
  g.strokeStyle = '#4d4640'; g.fillStyle = '#f3bf2f'; g.lineWidth = 0.8 * u; g.lineJoin = 'round';
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 5.2 * u, -4 * u, 4.6 * u, 5.4 * u, s * 0.35, 0, Math.PI * 2); g.fill(); g.stroke(); g.fillStyle = '#f6eedc'; g.beginPath(); g.ellipse(s * 5.4 * u, -4.2 * u, 2 * u, 2.8 * u, s * 0.35, 0, Math.PI * 2); g.fill(); g.stroke(); g.fillStyle = '#f3bf2f'; }
  g.beginPath(); g.roundRect(-2 * u, -1.5 * u, 4 * u, 13 * u, 1.2 * u); g.fill(); g.stroke();
  g.fillStyle = '#4d4640'; g.fillRect(-2.9 * u, 9.5 * u, 5.8 * u, 2.2 * u);
  g.restore();
  g.fillStyle = '#4d4640'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `800 ${5.4 * u}px "Trebuchet MS", "Segoe UI", sans-serif`;
  g.fillText('LEVERAGE', cx, cy + 13.6 * u);
}

export const parts: Parts = { belt, controlModule, material, meeple, teleporter, powerToken, startingPlayer, moduleTray, die, cardBack };

/** What moves on a part. */
export function animatePart(root: THREE.Object3D, t: number, what: string): void {
  if (what === 'material') { const c = root.children[0]; if (c && c.name === 'spin') { turnCube(c, t, 0.9); c.position.y = 7.5 + Math.sin(t * 1.7) * 0.45; } }
  else if (what === 'startingPlayer') { const turn = root.children[0], w = turn?.children[0]?.children[0]; if (turn) turn.rotation.y = t * 0.7; if (w) w.rotation.y = t * 6; }
  else if (what === 'teleporter') { const s = root.children[1]; if (s) s.rotation.x = t * 2.2; }
}
