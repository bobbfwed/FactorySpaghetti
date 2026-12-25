// Deep Reef: the sea floor. One height field per piece (rippled sand that is flat at the rim and
// under belts, the rock a building has grown on, the blue hole of a mine) and one painted picture
// of it (sand, rock by its height, burrows at the belt points, channels, the flat stones that carry
// the game's symbols).

import * as THREE from 'three';
import { bolt, icon, paintField, plus, ramp, stackedSquares, type Rgb } from '../../lib/flat';
import { clamp, edgeFrame, edgeSymmetricNoise, fbm, hashString, lerp, makeRng, seamless, smoothstep, worley } from '../../lib/noise';
import type { Material, P2, PieceInfo, Stub } from '../../lib/types';
import { paintTop, resample, TAU, type Ctx, type Painted } from '../_shared-E/kit';

export const TOP = 3;
/** Height of the rock a building stands on, above the sand: belts tunnel through under it. */
export const ROCK = 9.8;
const PX = 9;
const GREEN: Record<Material, string> = { ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218' };
export const PLAQUE = { inputs: { x: -28.3, z: -4.8 }, product: { x: 28.2, z: -7.6 } } as const;

export type Field = (x: number, z: number) => number;

/** The line of a stub, from the tile's edge at its connection point to its inner end. */
export function stubLine(p: PieceInfo, s: Stub, more = 0): P2[] {
  const q = p.ports.find(x => x.pos === s.pos)!, at = (d: number): P2 => ({ x: s.start.x + s.dir.x * d, z: s.start.z + s.dir.z * d });
  return resample([{ x: q.x, z: q.z }, { x: q.x - q.nx * 2.4, z: q.z - q.nz * 2.4 }, at(5), at(s.length + more)], 2);
}
const distToLine = (pts: readonly P2[], x: number, z: number): number => {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!, ex = b.x - a.x, ez = b.z - a.z, t = clamp(((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1));
    d = Math.min(d, Math.hypot(a.x + ex * t - x, a.z + ez * t - z));
  }
  return d;
};

/** How high the rock of a building stands above the sand at a place, 0 off it. `tiers` are steps further up, as [radius, rise]. */
const SHAPE: Record<string, { rx: number; rz: number; cz: number; flat: number; tiers: readonly (readonly [number, number, number])[] }> = {
  plateFact: { rx: 22, rz: 15.5, cz: 0.5, flat: 0.8, tiers: [] },
  sphereFact: { rx: 21, rz: 21, cz: 0, flat: 0.84, tiers: [[4.6, 2.6, 2.4]] },
  tesseractFact: { rx: 21.4, rz: 21.4, cz: 0, flat: 0.84, tiers: [[5.2, 3.6, 2.6], [2.9, 2, 2.6]] },
  powerPlant: { rx: 20.6, rz: 20.6, cz: 0, flat: 0.82, tiers: [[6.4, 2, 6.5]] },
};
const rockFields = new Map<string, Field | null>();
/** How far out on its rock a place is: 0 in the middle, 1 at the foot of the cliff (the outline is not quite round). */
export function rockEdge(p: PieceInfo): Field | null {
  const s = SHAPE[p.kind];
  if (!s) return null;
  const wob = fbm(5, 31, 2), ph = s.rx * 0.37;
  return (x, z) => { const a = Math.atan2(z - s.cz, x); return Math.hypot(x / s.rx, (z - s.cz) / s.rz) / (0.985 + 0.045 * Math.sin(a * 5 + ph) + 0.05 * (wob(Math.cos(a) * 9, Math.sin(a) * 9) - 0.5)); };
}
export const rockFlat = (p: PieceInfo): number => SHAPE[p.kind]?.flat ?? 0.8;
export function rockOf(p: PieceInfo): Field | null {
  if (rockFields.has(p.kind)) return rockFields.get(p.kind)!;
  const s = SHAPE[p.kind], edge = rockEdge(p);
  let f: Field | null = null;
  if (s && edge) {
    const rough = fbm(4.5, 77, 3), lines = p.stubs.map(st => { const l = stubLine(p, st, 2.5); return l.slice(Math.max(0, l.length - 5)); });
    f = (x, z) => {
      const e = edge(x, z);
      if (e >= 1) return 0;
      let h = ROCK * smoothstep(1, s.flat, e) ** 0.8;
      const r = Math.hypot(x, z);
      for (const [r0, r1, rise] of s.tiers) h += rise * smoothstep(r0, r1, r);
      // A cove where each input and the output runs into the rock.
      for (const l of lines) h *= smoothstep(3.6, 5.6, distToLine(l, x, z));
      // Lumpy on the cliff, nearly level on top.
      return h * (1 + (rough(x, z) - 0.5) * (0.07 + 0.3 * smoothstep(s.flat - 0.12, s.flat + 0.04, e)));
    };
  }
  rockFields.set(p.kind, f);
  return f;
}

/** The blue hole of a mine: how far the floor drops. */
const HOLE = 13.2;
function holeOf(p: PieceInfo): Field | null {
  if (p.mineSlots.length === 0) return null;
  const c = p.hexCentres[0]!, n = Number(p.kind.slice(-1)), small = ([[18.5, -19.5], [26, 17]] as const).slice(0, n - 1);
  return (x, z) => {
    let d = 3.1 * smoothstep(HOLE, HOLE - 5.5, Math.hypot(x - c.x, z - c.z));
    for (const [sx, sz] of small) d = Math.max(d, 1.7 * smoothstep(4.6, 2.2, Math.hypot(x - sx, z - sz)));
    return d;
  };
}
export const smallHoles = (p: PieceInfo): readonly (readonly [number, number])[] => ([[18.5, -19.5], [26, 17]] as const).slice(0, Math.max(0, Number(p.kind.slice(-1)) - 1));

/** The sand's own gentle shape: dunes and ripples, the same along every edge. */
function sandOf(p: PieceInfo, seed: number): Field {
  const dunes = edgeSymmetricNoise(p, { size: 26, seed, edgeSeed: 515, octaves: 2, band: 10 });
  return (x, z) => (dunes(x, z) - 0.5) * 1.7;
}

export interface Top {
  readonly material: THREE.MeshStandardMaterial; readonly painted: Painted;
  /** Height of the floor without the belts' flattening: sand, rock, hole. */
  readonly sand: Field; readonly rock: Field | null; readonly hole: Field | null;
  /** 0 in the middle of the rock .. 1 at its foot. */
  readonly edge: Field | null;
}

const sandRamp = ramp([[0, '#9c8a66'], [0.35, '#b8a57c'], [0.7, '#cdbb92'], [1, '#ddceaa']]);
const ROCKS: Record<string, ReturnType<typeof ramp>> = {
  plateFact: ramp([[0, '#7a6549'], [0.5, '#a48a62'], [1, '#c8b086']]),
  sphereFact: ramp([[0, '#86606c'], [0.5, '#b2848e'], [1, '#d6aab0']]),
  tesseractFact: ramp([[0, '#7f8794'], [0.5, '#b4bac2'], [1, '#e6e6e2']]),
  powerPlant: ramp([[0, '#25232b'], [0.5, '#35323c'], [1, '#494550']]),
};
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const hex = (c: string): Rgb => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

function stone(g: Ctx, x: number, z: number, w: number, h: number, rng: () => number): void {
  // A flat pale stone with a soft shadow: the symbols lie on these.
  g.save(); g.translate(x, z); g.rotate((rng() - 0.5) * 0.12);
  g.beginPath(); g.ellipse(0.5, 0.7, w / 2 + 0.6, h / 2 + 0.6, 0, 0, TAU); g.fillStyle = 'rgba(70,55,40,0.32)'; g.fill();
  g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * 0.46);
  const gr = g.createLinearGradient(0, -h / 2, 0, h / 2); gr.addColorStop(0, '#f6f3ea'); gr.addColorStop(1, '#ddd8c9');
  g.fillStyle = gr; g.fill(); g.strokeStyle = '#a79f8d'; g.lineWidth = 0.35; g.stroke();
  g.restore();
}
const sign = (g: Ctx, what: Material, x: number, z: number, size: number): void => icon(g, what, x, z, size, { fill: GREEN[what], stroke: '#1f3520', width: 0.5 });

function paint(g: Ctx, p: PieceInfo, variant: number, seed: number, t: Omit<Top, 'material' | 'painted'>): void {
  const rng = makeRng(seed + 3);
  const tone = edgeSymmetricNoise(p, { size: 34, seed, edgeSeed: 616, octaves: 3, band: 12 });
  const ripple = seamless(p, fbm(11, seed + 11, 2), fbm(11, 1313, 2), 12), grain = fbm(1.3, 9, 2), crust = worley(5.5, 41), patch = fbm(11, 58, 3);
  const c = p.hexCentres[0]!, stubLines = p.stubs.map(s => stubLine(p, s, 2.5)), tracks = p.tracks.map(tr => (tr.points.length > 2 ? resample(tr.points, 2.5) : tr.points));
  const pink = hex('#dba0aa'), ochre = hex('#c9a45c'), pale = hex('#e4dccb'), wet = hex('#8a7654'), deep = hex('#0a2b52'), aqua = hex('#58c7d6'), rockRamp = ROCKS[p.kind] ?? ROCKS['plateFact']!, flat = rockFlat(p);
  g.fillStyle = '#b8a57c'; g.fillRect(-200, -200, 400, 400);
  paintField(g, p, (x, z) => {
    const r = 0.5 + 0.5 * Math.sin(ripple(x, z) * 44);
    let col = sandRamp(clamp(0.16 + 0.6 * tone(x, z) + 0.17 * (r - 0.5) + 0.14 * (grain(x, z) - 0.5)));
    // Channels of wetter sand: the inputs, the output, the ways out of a mine.
    let ch = 1e9;
    for (const l of stubLines) ch = Math.min(ch, distToLine(l, x, z));
    for (const l of tracks) ch = Math.min(ch, distToLine(l, x, z));
    if (ch < 5.4) col = mixRgb(col, wet, 0.8 * smoothstep(5.4, 3.4, ch));
    const h = t.rock ? t.rock(x, z) : 0;
    if (h > 0.05) {
      const cell = crust(x, z), k = patch(x, z), on = smoothstep(flat + 0.03, flat - 0.07, t.edge!(x, z)), power = p.kind === 'powerPlant';
      // The cliff shows its beds; the top carries crusts of pink, ochre and pale, in cells.
      const bed = 0.5 + 0.5 * Math.sin(h * 2.3 + k * 5);
      let rock = rockRamp(clamp(lerp(0.12 + 0.5 * bed + 0.2 * (k - 0.5), 0.3 + 0.45 * k + 0.25 * cell.id, on)));
      if (!power && on > 0.5) { const tintA = p.kind === 'plateFact' ? ochre : p.kind === 'sphereFact' ? pink : hex('#bfe6e0'); if (cell.id > 0.68) rock = mixRgb(rock, tintA, 0.55); else if (cell.id > 0.4 && cell.id < 0.52) rock = mixRgb(rock, pale, 0.55); }
      rock = mixRgb(rock, power ? [255, 150, 40] : [86, 70, 72], (power ? 0.55 : 0.22 * on) * smoothstep(0.07, 0.01, cell.f2 - cell.f1));
      col = mixRgb(col, rock, smoothstep(0.05, 1.4, h));
    }
    const d = t.hole ? t.hole(x, z) : 0;
    if (d > 0.01) col = mixRgb(mixRgb(col, aqua, smoothstep(0, 0.9, d)), deep, smoothstep(0.5, 2.9, d));
    return col;
  }, 6);

  // Shell grit, away from the edges.
  for (let i = 0; i < 150; i++) {
    const x = (rng() * 2 - 1) * 70, z = (rng() * 2 - 1) * 40, s = 0.18 + rng() * 0.3;
    if (edgeFrame(p, x, z).d < 4.5 || (t.rock && t.rock(x, z) > 0.1) || (t.hole && t.hole(x, z) > 0.05)) continue;
    g.beginPath(); g.ellipse(x, z, s, s * 0.6, rng() * 3, 0, TAU); g.fillStyle = ['#ffffff', '#8c7a63', '#f0b9a4', '#ffffff'][i % 4]!; g.globalAlpha = 0.75; g.fill(); g.globalAlpha = 1;
  }
  // A burrow at each belt point: this is where an eel can come up.
  for (const q of p.ports) {
    if (q.role !== 'belt') continue;
    const gr = g.createRadialGradient(q.hole.x, q.hole.z, 0.2, q.hole.x, q.hole.z, 3.2);
    gr.addColorStop(0, 'rgba(84,66,48,0.8)'); gr.addColorStop(0.32, 'rgba(120,98,70,0.6)'); gr.addColorStop(0.52, 'rgba(240,230,204,0.75)'); gr.addColorStop(1, 'rgba(240,230,204,0)');
    g.beginPath(); g.arc(q.hole.x, q.hole.z, 3.2, 0, TAU); g.fillStyle = gr; g.fill();
  }
  // Arrows of little shells along the channels.
  const arrows = (line: readonly P2[], outward: boolean, every: number, from: number): void => {
    let run = 0, next = from;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!, l = Math.hypot(b.x - a.x, b.z - a.z);
      while (next < run + l) {
        const k = (next - run) / l, x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k, s = outward ? 1 : -1, tx = ((b.x - a.x) / l) * s, tz = ((b.z - a.z) / l) * s;
        for (const j of [-2, -1, 0, 1, 2]) {
          const px = x - tx * Math.abs(j) * 0.95 - tz * j * 1.05, pz = z - tz * Math.abs(j) * 0.95 + tx * j * 1.05;
          g.beginPath(); g.ellipse(px, pz, 0.7, 0.5, Math.atan2(tz, tx), 0, TAU); g.fillStyle = '#fffaf0'; g.fill(); g.strokeStyle = 'rgba(70,52,36,0.8)'; g.lineWidth = 0.18; g.stroke();
        }
        next += every;
      }
      run += l;
    }
  };
  p.stubs.forEach((s, i) => arrows(stubLines[i]!, s.kind === 'input', 6.2, s.kind === 'input' ? 3.2 : 4.2));
  // (Stub lines run from the edge inwards: an input's material goes the way the line does.)
  tracks.forEach(l => arrows(l, true, 7, 3.5));

  if (p.mineSlots.length > 0) {
    // A lip of pale rock round the hole, ore glinting on its walls.
    for (let i = 0; i < 46; i++) { const a = rng() * TAU, r = 4 + rng() * 8.4, s = 0.5 + rng() * 0.7; g.beginPath(); g.moveTo(c.x + r * Math.cos(a), c.z + r * Math.sin(a) - s); g.lineTo(c.x + r * Math.cos(a) + s * 0.9, c.z + r * Math.sin(a) + s * 0.6); g.lineTo(c.x + r * Math.cos(a) - s * 0.9, c.z + r * Math.sin(a) + s * 0.6); g.closePath(); g.fillStyle = i % 3 ? '#92DF7E' : '#c9f7b8'; g.globalAlpha = 0.9; g.fill(); g.globalAlpha = 1; }
    for (const s of p.mineSlots) {
      stone(g, s.x, s.z, 19.6, 19.6, rng);
      if (s.what === 'resource') icon(g, s.material!, s.x, s.z + (s.material === 'ore' ? 0.8 : 0), 13.6, { fill: GREEN[s.material!], stroke: '#1f3520', width: 0.55 });
      else stackedSquares(g, s.x, s.z, s.squares!, 12.4, { fill: '#1b8fd0', stroke: '#ffffff', width: 0.45 });
      plus(g, s.x, s.z + (s.what === 'resource' && s.material === 'ore' ? 1.6 : 0), 6.2, '#14202a', 1.3);
    }
    return;
  }
  if (p.kind === 'blank') {
    // A few flat things in the sand; the rest of a blank's life stands on it.
    if (variant % 5 === 2) { g.beginPath(); g.arc(-6, 5, 3.4, 0, TAU); g.fillStyle = '#f3eee2'; g.fill(); g.strokeStyle = '#b9b09c'; g.lineWidth = 0.3; g.stroke(); for (let i = 0; i < 5; i++) { const a = (i * TAU) / 5 - 1.57; g.beginPath(); g.ellipse(-6 + 1.5 * Math.cos(a), 5 + 1.5 * Math.sin(a), 1.05, 0.4, a, 0, TAU); g.fillStyle = '#c9c0ac'; g.fill(); } }
    return;
  }
  const ins = p.recipe ? p.recipe.inputs[0]! : [], n = ins.length;
  if (n > 0) {
    const size = n === 1 ? 8.6 : n === 2 ? 7.2 : 7, gap = n === 2 ? 7.4 : 4.6;
    stone(g, PLAQUE.inputs.x, PLAQUE.inputs.z, size + 2.6, size + gap * (n - 1) + 2.6, rng);
    [...ins].reverse().forEach((m, i) => sign(g, m, PLAQUE.inputs.x, PLAQUE.inputs.z + (i - (n - 1) / 2) * gap, size));
  }
  const { x, z } = PLAQUE.product;
  stone(g, x, z, 11.2, 17, rng);
  if (p.recipe) {
    sign(g, p.recipe.product, x, z + 3.4, 8.8);
    for (let i = 0; i < p.power; i++) bolt(g, x + (i - (p.power - 1) / 2) * 3.1, z - 4.6, 5.4, { fill: '#ffcf14', stroke: '#3a2a08', width: 0.38 });
  } else { bolt(g, x - 0.6, z + 1.6, 11.5, { fill: '#ffcf14', stroke: '#3a2a08', width: 0.5 }); plus(g, x + 2.4, z - 5, 4.2, '#14202a', 1.1); }
}

const made = new Map<string, Top>();
export function topOf(p: PieceInfo, variant: number): Top {
  const key = `${p.kind}|${variant}`;
  let t = made.get(key);
  if (t) return t;
  const seed = hashString(`reef-${key}`) % 100000, fields = { sand: sandOf(p, seed), rock: rockOf(p), hole: holeOf(p), edge: rockEdge(p) };
  const painted = paintTop(p, PX, g => paint(g, p, variant, seed, fields));
  made.set(key, t = { ...fields, painted, material: new THREE.MeshStandardMaterial({ name: 'floor', map: painted.color, roughness: 0.92, metalness: 0 }) });
  return t;
}
