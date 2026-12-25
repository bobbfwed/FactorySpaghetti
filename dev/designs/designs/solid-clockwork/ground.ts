// Clockwork: the top of every piece, painted once per kind and variant: figured walnut with brass
// inlay (belt sockets, rosettes on the corners that three pieces share, medallions), and the
// enamel plaques that carry the game's symbols. A second picture gives the brass its metal.

import * as THREE from 'three';
import { bolt, icon, paintField, plus, ramp, stackedSquares } from '../../lib/flat';
import { clamp, edgeSymmetricNoise, fbm, hashString, makeRng, seamless } from '../../lib/noise';
import type { Material, P2, PieceInfo } from '../../lib/types';
import { paintTop, TAU, type Ctx, type Painted } from '../_shared-E/kit';

const PX = 10;
type Ink = readonly [colour: string, data: string];
const data = (relief: number, rough: number, metal: number): string => `rgb(${relief},${Math.round(rough * 255)},${Math.round(metal * 255)})`;
const BRASS: Ink = ['#cfae66', data(138, 0.32, 1)];
const BRASS_DIM: Ink = ['#9c7f48', data(132, 0.45, 1)];
const CUT: Ink = ['#1c1109', data(96, 0.6, 0)];
const EBONY: Ink = ['#130d09', data(118, 0.5, 0)];
const CREAM: Ink = ['#e9dfc6', data(140, 0.42, 0)];
const LINE: Ink = ['#22301e', data(132, 0.4, 0)];
const GREEN: Record<Material, string> = { ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218' };
const walnut = ramp([[0, '#1c1009'], [0.4, '#2d1b10'], [0.72, '#3e2616'], [1, '#523420']]);

/** Where the plaques lie: the inputs on the left, the product (and what it costs) on the right. */
export const PLAQUE = { inputs: { x: -28.3, z: -4.8 }, product: { x: 28.2, z: -7.6 } } as const;

class Pen {
  constructor(readonly g: Ctx, readonly d: boolean) {}
  s(i: Ink): string { return i[this.d ? 1 : 0]; }
  fill(i: Ink): void { this.g.fillStyle = this.s(i); this.g.fill(); }
  stroke(i: Ink, w: number): void { this.g.strokeStyle = this.s(i); this.g.lineWidth = w; this.g.stroke(); }
  /** An inlaid brass line: a dark cut on both sides, bright metal in it. */
  inlay(w: number, i: Ink = BRASS): void { this.stroke(CUT, w + 0.5); this.stroke(i, w); }
  circle(x: number, z: number, r: number): void { this.g.beginPath(); this.g.arc(x, z, r, 0, TAU); }
  pill(x: number, z: number, w: number, h: number): void { this.g.beginPath(); this.g.roundRect(x - w / 2, z - h / 2, w, h, Math.min(w, h) / 2); }
}

function ground(pen: Pen, p: PieceInfo, seed: number): void {
  const g = pen.g;
  if (pen.d) { g.fillStyle = data(128, 0.58, 0); g.fillRect(-200, -200, 400, 400); return; }
  const tone = edgeSymmetricNoise(p, { size: 30, seed, edgeSeed: 911, octaves: 3, band: 12 });
  const figure = seamless(p, fbm(36, seed + 7, 3), fbm(36, 1777, 3), 12), fine = fbm(1.7, 5, 2), streak = fbm(9, 23, 2);
  g.fillStyle = '#2d1b10'; g.fillRect(-200, -200, 400, 400);
  paintField(g, p, (x, z) => {
    const rings = 0.5 + 0.5 * Math.sin(figure(x, z) * 74 + fine(x, z) * 2.4);
    return walnut(clamp(0.22 + 0.5 * tone(x, z) + 0.17 * (rings - 0.5) + 0.14 * (streak(x * 2.6, z * 0.7) - 0.5)));
  });
}

/** What every piece has along its edges: a ring on each corner, a stud on each edge's middle, a jewelled eye at each belt point. */
function rim(pen: Pen, p: PieceInfo): void {
  const g = pen.g;
  for (const c of p.outline) {
    pen.circle(c.x, c.z, 0.95); pen.fill(CUT); pen.circle(c.x, c.z, 0.7); pen.fill(BRASS_DIM);
  }
  for (const q of p.ports) {
    if (q.role !== 'belt') continue;
    // A line of brass from the edge (where the neighbour's meets it) to an eye where the belt's end sits.
    g.beginPath(); g.moveTo(q.x + q.nx, q.z + q.nz); g.lineTo(q.hole.x, q.hole.z); pen.inlay(0.4, BRASS_DIM);
    pen.circle(q.hole.x, q.hole.z, 2.05); pen.fill(CUT); pen.circle(q.hole.x, q.hole.z, 1.85); pen.fill(BRASS_DIM);
    pen.circle(q.hole.x, q.hole.z, 1.45); pen.fill(EBONY);
  }
}

function star(g: Ctx, x: number, z: number, points: number, r0: number, r1: number, turn = 0): void {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) { const a = turn + (i * Math.PI) / points, r = i % 2 ? r1 : r0; if (i) g.lineTo(x + r * Math.sin(a), z - r * Math.cos(a)); else g.moveTo(x + r * Math.sin(a), z - r * Math.cos(a)); }
  g.closePath();
}

/** The middle of a blank: one quiet piece of engraving each. */
function medallion(pen: Pen, variant: number, rng: () => number): void {
  const g = pen.g, turn = rng() * TAU;
  switch (variant % 5) {
    case 0: // a compass rose
      pen.circle(0, 0, 11.5); pen.inlay(0.5);
      star(g, 0, 0, 8, 10.4, 3.1, turn); pen.fill(EBONY); pen.inlay(0.4);
      star(g, 0, 0, 4, 10.4, 2.2, turn); pen.inlay(0.3, BRASS_DIM);
      pen.circle(0, 0, 1.5); pen.fill(BRASS);
      break;
    case 1: // engine turning: a ring of circles
      for (let i = 0; i < 12; i++) { const a = turn + (i * TAU) / 12; pen.circle(5.4 * Math.cos(a), 5.4 * Math.sin(a), 5.4); pen.inlay(0.26, BRASS_DIM); }
      pen.circle(0, 0, 11.4); pen.inlay(0.5);
      break;
    case 2: // the well of a wheel
      pen.circle(0, 0, 12.2); pen.fill(EBONY); pen.inlay(0.6);
      for (let i = 0; i < 24; i++) { const a = (i * TAU) / 24; g.beginPath(); g.moveTo(10.2 * Math.cos(a), 10.2 * Math.sin(a)); g.lineTo(11.5 * Math.cos(a), 11.5 * Math.sin(a)); pen.stroke(BRASS_DIM, 0.3); }
      break;
    case 3: { // a hairspring
      g.beginPath();
      for (let i = 0; i <= 150; i++) { const a = turn + (i / 150) * TAU * 3.6, r = 1.6 + (i / 150) * 9.4; if (i) g.lineTo(r * Math.cos(a), r * Math.sin(a)); else g.moveTo(r * Math.cos(a), r * Math.sin(a)); }
      pen.inlay(0.38);
      pen.circle(0, 0, 1.7); pen.fill(BRASS);
      break;
    }
    default: // a small six-leaved flower
      for (let i = 0; i < 6; i++) { const a = turn + (i * TAU) / 6; pen.circle(3.4 * Math.cos(a), 3.4 * Math.sin(a), 3.4); pen.inlay(0.3); }
      pen.circle(0, 0, 6.8); pen.inlay(0.4, BRASS_DIM);
  }
}

function sign(pen: Pen, what: Material, x: number, z: number, size: number): void {
  if (pen.d) return;
  icon(pen.g, what, x, z, size, { fill: GREEN[what], stroke: LINE[0], width: 0.5 });
}

/** A cream plaque with a brass edge. */
function plaque(pen: Pen, x: number, z: number, w: number, h: number): void {
  pen.pill(x, z, w + 1.5, h + 1.5); pen.fill(CUT);
  pen.pill(x, z, w + 1, h + 1); pen.fill(BRASS);
  pen.pill(x, z, w, h); pen.fill(CREAM);
}

function building(pen: Pen, p: PieceInfo): void {
  const g = pen.g;
  // What lies under the works: rings, and for each kind its own figure.
  if (p.kind === 'plateFact') {
    pen.pill(0, 2.5, 49, 19.5); pen.inlay(0.45);
    pen.circle(0, -9.5, 15.6); pen.inlay(0.3, BRASS_DIM);
  } else if (p.kind === 'powerPlant') {
    for (let i = 0; i < 36; i++) { const a = (i * TAU) / 36, r1 = i % 3 === 0 ? 22.5 : 20; g.beginPath(); g.moveTo(15 * Math.cos(a), 15 * Math.sin(a)); g.lineTo(r1 * Math.cos(a), r1 * Math.sin(a)); pen.stroke(i % 3 === 0 ? BRASS : BRASS_DIM, i % 3 === 0 ? 0.45 : 0.28); }
    pen.circle(0, 0, 14.6); pen.inlay(0.5);
  } else {
    pen.circle(0, 0, 21.6); pen.inlay(0.5);
    pen.circle(0, 0, 20.3); pen.inlay(0.25, BRASS_DIM);
    if (p.kind === 'tesseractFact') {
      // A tesseract's shadow: two squares turned against each other, corner joined to corner.
      for (const [r, a0] of [[20.3, 0], [20.3, Math.PI / 4], [11, 0], [11, Math.PI / 4]] as const) { star(g, 0, 0, 2, r, r, a0); pen.inlay(0.3, r > 12 ? BRASS : BRASS_DIM); }
      for (let i = 0; i < 8; i++) { const a = (i * TAU) / 8; g.beginPath(); g.moveTo(11 * Math.sin(a), -11 * Math.cos(a)); g.lineTo(20.3 * Math.sin(a), -20.3 * Math.cos(a)); pen.stroke(BRASS_DIM, 0.28); }
    }
  }
  // The plaques.
  const ins = p.recipe ? p.recipe.inputs[0]! : [], n = ins.length;
  if (n > 0) {
    const size = n === 1 ? 8.6 : n === 2 ? 7.2 : 7, gap = n === 2 ? 7.4 : 4.6, len = size + gap * (n - 1) + 1.8;
    plaque(pen, PLAQUE.inputs.x, PLAQUE.inputs.z, size + 1.8, len);
    // The least valuable in front, as on the printed piece.
    [...ins].reverse().forEach((m, i) => sign(pen, m, PLAQUE.inputs.x, PLAQUE.inputs.z + (i - (n - 1) / 2) * gap, size));
  }
  // What it costs to run, or that it makes power: yellow bolts on black enamel, large enough to count from afar.
  const dark = (x: number, z: number, w: number, h: number, from: number, to: number): void => {
    g.save(); pen.pill(x, z, w, h); g.clip();
    g.beginPath(); g.rect(x - w, z + from, w * 2, to - from); pen.fill(EBONY);
    g.beginPath(); g.moveTo(x - w, z + to); g.lineTo(x + w, z + to); pen.stroke(BRASS, 0.45);
    g.restore();
  };
  if (p.recipe) {
    const k = p.power, { x, z } = PLAQUE.product, size = k === 3 ? 6 : 7, step = k === 3 ? 3.3 : 4.1;
    plaque(pen, x, z, 10.6, 17.6);
    dark(x, z, 10.6, 17.6, -9, -0.9);
    sign(pen, p.recipe.product, x, z + 3.9, 8.6);
    if (!pen.d) for (let i = 0; i < k; i++) bolt(g, x + (i - (k - 1) / 2) * step, z - 4.7, size, { fill: '#ffcc00', stroke: '#ffb400', width: 0.2 });
  } else if (p.kind === 'powerPlant') {
    const { x, z } = PLAQUE.product;
    plaque(pen, x, z, 10.6, 17.6);
    dark(x, z, 10.6, 17.6, -9, 9);
    if (!pen.d) { bolt(g, x - 0.5, z + 1.8, 13, { fill: '#ffcc00', stroke: '#ffb400', width: 0.25 }); plus(g, x + 2.6, z - 5.4, 4.4, '#f1e8d2', 1.2); }
  }
}

function mine(pen: Pen, p: PieceInfo): void {
  const g = pen.g, c = p.hexCentres[0]!;
  pen.circle(c.x, c.z, 17.4); pen.inlay(0.5);
  for (const s of p.mineSlots) {
    pen.circle(s.x, s.z, 10.6); pen.fill(CUT); pen.circle(s.x, s.z, 10.3); pen.fill(BRASS); pen.circle(s.x, s.z, 9.5); pen.fill(CREAM);
    if (pen.d) continue;
    if (s.what === 'resource') icon(g, s.material!, s.x, s.z + (s.material === 'ore' ? 0.8 : 0), 14, { fill: GREEN[s.material!], stroke: LINE[0], width: 0.55 });
    else stackedSquares(g, s.x, s.z, s.squares!, 12.6, { fill: '#1b8fd0', stroke: '#f1e8d2', width: 0.45 });
    plus(g, s.x, s.z + (s.what === 'resource' && s.material === 'ore' ? 1.6 : 0), 6.4, '#16110c', 1.35);
  }
  // A line of brass from slot to slot, and a hairspring's worth of engraving round the second hex.
  const a: P2 = p.mineSlots[0]!, b: P2 = p.mineSlots[1]!;
  g.beginPath(); g.moveTo(a.x + 10.6, a.z); g.lineTo(b.x - 10.6, b.z); pen.inlay(0.45);
  const n = Number(p.kind.slice(-1));
  for (let i = 0; i < n; i++) { const x = (a.x + b.x) / 2 + (i - (n - 1) / 2) * 3.4; pen.circle(x, a.z, 1.25); pen.fill(CUT); pen.circle(x, a.z, 0.95); pen.fill(BRASS); }
}

const made = new Map<string, { material: THREE.MeshStandardMaterial; painted: Painted }>();
/** The painted top of a kind and variant, and the material that shows it. */
export function topOf(p: PieceInfo, variant: number): { material: THREE.MeshStandardMaterial; painted: Painted } {
  const key = `${p.kind}|${variant}`;
  let m = made.get(key);
  if (m) return m;
  const seed = hashString(`clock-${key}`) % 100000;
  const painted = paintTop(p, PX, (g, d) => {
    const pen = new Pen(g, d), rng = makeRng(seed);
    ground(pen, p, seed);
    rim(pen, p);
    if (p.kind === 'blank') medallion(pen, variant, rng);
    else if (p.mineSlots.length > 0) mine(pen, p);
    else building(pen, p);
  }, true);
  const material = new THREE.MeshStandardMaterial({ name: 'top', map: painted.color, roughnessMap: painted.data, metalnessMap: painted.data, bumpMap: painted.data, bumpScale: 0.6, roughness: 1, metalness: 1, envMapIntensity: 0.75 });
  made.set(key, m = { material, painted });
  return m;
}
