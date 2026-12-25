// Deep Reef: the sea floor. One height field per piece (rippled sand that is flat at the rim and
// under belts, grooves for inputs, outputs and a mine's ways out, the body of whatever a building
// is, the blue hole of a mine) and one painted picture of it (pale sand, the body's own colours,
// burrows at the belt points, the current in the grooves, the flat stones that carry the symbols).

import * as THREE from 'three';
import { bolt, icon, paintField, plus, ramp, stackedSquares, type Rgb } from '../../lib/flat';
import { clamp, edgeFrame, edgeSymmetricNoise, fbm, hashString, lerp, makeRng, seamless, smoothstep, worley } from '../../lib/noise';
import type { Material, P2, PieceInfo, Stub } from '../../lib/types';
import { paintTop, resample, TAU, type Ctx, type Painted } from '../_shared-E/kit';

export const TOP = 3;
/** Height of a building's body above the sand where Control Modules sit: belts swim through under it. */
export const ROCK = 9.8;
/** How deep the grooves of inputs, outputs and mine tracks are cut into the sand. */
export const GROOVE = 0.9;
const PX = 9;
const GREEN: Record<Material, string> = { ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218' };
export const PLAQUE = { inputs: { x: -28.3, z: -4.8 }, product: { x: 28.2, z: -7.6 } } as const;

export type Field = (x: number, z: number) => number;
const pol = (deg: number, r: number): P2 => ({ x: r * Math.cos((deg * Math.PI) / 180), z: r * Math.sin((deg * Math.PI) / 180) });
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const hex = (c: string): Rgb => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

/** The line of a stub, from the tile's edge at its connection point to its inner end. */
export function stubLine(p: PieceInfo, s: Stub, more = 0): P2[] {
  const q = p.ports.find(x => x.pos === s.pos)!, at = (d: number): P2 => ({ x: s.start.x + s.dir.x * d, z: s.start.z + s.dir.z * d });
  return resample([{ x: q.x, z: q.z }, { x: q.x - q.nx * 2.4, z: q.z - q.nz * 2.4 }, at(5), at(s.length + more)], 2);
}
export const distToLine = (pts: readonly P2[], x: number, z: number): number => {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!, ex = b.x - a.x, ez = b.z - a.z, t = clamp(((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1));
    d = Math.min(d, Math.hypot(a.x + ex * t - x, a.z + ez * t - z));
  }
  return d;
};
/** Every groove of a piece: the inputs and the output from the edge inwards, a mine's tracks from the hole outwards. `along`: material goes the way the line runs. */
export function grooves(p: PieceInfo): { line: P2[]; along: boolean }[] {
  return [...p.stubs.map(s => ({ line: stubLine(p, s, -0.5), along: s.kind === 'input' })), ...p.tracks.map(t => ({ line: t.points.length > 2 ? resample(t.points, 2.5) : [...t.points], along: true }))];
}

// ── The bodies of the buildings ─────────────────────────────────────────────────────────────────

/** A round form: [x, z, radius, height, radius of its level top]. */
type Lobe = readonly [number, number, number, number, number];
const S = (d: number, r: number): P2 => pol(d, r);
/** The Sphere Factory: one great dome, three lower ones that carry the pearls, small round sponges between, a knoll for the worker. */
export const LOBES: readonly Lobe[] = [
  [0, -0.5, 10.6, 13.4, 3.4],
  [S(90, 12.8).x, S(90, 12.8).z, 8.9, ROCK + 0.5, 5.4], [S(210, 12.8).x, S(210, 12.8).z, 8.9, ROCK + 0.5, 5.4], [S(330, 12.8).x, S(330, 12.8).z, 8.9, ROCK + 0.5, 5.4],
  [S(270, 16.6).x, S(270, 16.6).z, 5, 7.4, 0], [S(2, 17.4).x, S(2, 17.4).z, 4.6, 6.6, 0], [S(180, 17.2).x, S(180, 17.2).z, 4.7, 6.9, 0],
  [S(58, 16.4).x, S(58, 16.4).z, 4.9, 8.4, 3],
];
/** The Power Plant: columns of basalt, as [x, z, radius, height, turn]. The first three carry the pearls, the fourth the chimneys, the fifth the worker. */
export const COLUMNS: readonly (readonly [number, number, number, number, number])[] = [
  [S(30, 12.4).x, S(30, 12.4).z, 7.4, 10.2, 0.2], [S(150, 12.4).x, S(150, 12.4).z, 7.4, 10.2, 0.75], [S(270, 12.4).x, S(270, 12.4).z, 7.4, 10.2, 0.4],
  [0, 0, 6.3, 12.2, 0.52],
  [S(90, 14.2).x, S(90, 14.2).z, 4.3, 8.2, 0.1],
  [S(90, 7.9).x, S(90, 7.9).z, 3.3, 14.6, 0.5], [S(210, 8.2).x, S(210, 8.2).z, 3.5, 16.4, 0.3], [S(330, 8).x, S(330, 8).z, 3.2, 13.4, 0.9],
  [S(205, 16.6).x, S(205, 16.6).z, 3.4, 6.8, 0.6], [S(335, 16.8).x, S(335, 16.8).z, 3.6, 7.8, 0.2], [S(238, 18.4).x, S(238, 18.4).z, 2.6, 4.6, 0], [S(302, 18.6).x, S(302, 18.6).z, 2.7, 5.4, 0.7],
  [S(125, 16.4).x, S(125, 16.4).z, 3.1, 6.2, 0.4], [S(58, 17).x, S(58, 17).z, 3, 5.6, 0.9],
];
/** Distance from the middle of a six-sided column, as a share of its radius to the corners (1 on its faces' corners). */
export const inColumn = (c: readonly [number, number, number, number, number], x: number, z: number): boolean => {
  const dx = x - c[0], dz = z - c[1], a = Math.atan2(dz, dx) - c[4], r = Math.hypot(dx, dz), k = Math.PI / 3, f = ((a % k) + k) % k - k / 2;
  return r * Math.cos(f) < c[2] * Math.cos(k / 2);
};

interface Body { readonly h: Field; readonly tint: (x: number, z: number, h: number) => Rgb }

function bodyOf(p: PieceInfo, variant: number): Body | null {
  if (p.stubs.length === 0) return null;
  const coves = p.stubs.map(st => { const l = stubLine(p, st, -1); return l.slice(Math.max(0, l.length - 5)); });
  const cove = (x: number, z: number): number => { let k = 1; for (const l of coves) k *= smoothstep(3, 4.6, distToLine(l, x, z)); return k; };
  const lab = fbm(4.4, 91, 2), spots = worley(2.6, 17), soft = fbm(9, 33, 2), second = variant % 2 === 1;
  switch (p.kind) {
    case 'plateFact': {
      // The lower valve of a giant clam: a wide fluted shell, its ribs running out from the hinge at the back.
      const hz = -16, edge: Field = (x, z) => { const a = Math.atan2(z - 0.5, x); return Math.hypot(x / 23, (z - 0.5) / 16.6) / (1 + 0.04 * Math.cos(a * 9) * smoothstep(-0.3, 0.5, Math.sin(a))); };
      const rib: Field = (x, z) => Math.cos(Math.atan2(x, z - hz) * 12);
      return {
        h: (x, z) => { const e = edge(x, z); return e >= 1 ? 0 : (ROCK * smoothstep(1, 0.84, e) ** 0.7 + 0.5 * rib(x, z) * smoothstep(0.25, 0.8, e)) * cove(x, z); },
        tint: (x, z) => {
          const e = edge(x, z), r = rib(x, z), rho = Math.hypot(x, z - hz), band = 0.5 + 0.5 * Math.sin(rho * 1.1 + soft(x, z) * 5);
          let c = mixRgb(hex('#f6eedd'), hex(second ? '#d9c3d6' : '#f0c4b6'), 0.55 * band * band);
          c = mixRgb(c, hex('#c9ac93'), 0.4 * smoothstep(0.2, -0.9, r));
          return mixRgb(c, hex(second ? '#b889b8' : '#e08f9b'), 0.6 * smoothstep(0.78, 0.97, e));
        },
      };
    }
    case 'sphereFact': {
      const cap = (l: Lobe, x: number, z: number): number => { const d = Math.hypot(x - l[0], z - l[1]); return d >= l[2] ? 0 : l[3] * Math.sqrt(1 - (Math.max(0, d - l[4]) / (l[2] - l[4])) ** 2) ** 0.8; };
      const which = (x: number, z: number): { i: number; h: number } => { let i = 0, h = 0; LOBES.forEach((l, j) => { const v = cap(l, x, z); if (v > h) { h = v; i = j; } }); return { i, h }; };
      const cols = (second ? ['#e9a3c2', '#f4bd98', '#c9b0e2', '#f2a7a4', '#9fe2d4', '#f3dc9c', '#9fe2d4', '#e8dfcf'] : ['#f29ba3', '#cdb1e4', '#f6c09a', '#e9a6c6', '#9fe2d4', '#f3dc9c', '#9fe2d4', '#e8dfcf']).map(hex);
      return {
        h: (x, z) => which(x, z).h * cove(x, z),
        tint: (x, z) => {
          const { i } = which(x, z), c = cols[i]!;
          // Brain coral on the domes, pores on the sponges.
          if (i < 4) return shade(c, 0.76 + 0.24 * smoothstep(-0.25, 0.25, Math.sin(lab(x, z) * 34 + i)));
          if (i < 7) { const s = spots(x, z); return shade(c, 0.62 + 0.38 * smoothstep(0.18, 0.4, s.f1)); }
          return shade(c, 0.9 + 0.1 * soft(x * 3, z * 3));
        },
      };
    }
    case 'tesseractFact': {
      // A terrace in the shape of two squares turned against each other, and three steps up in its middle.
      const A = 14.7, star: Field = (x, z) => Math.min(Math.max(Math.abs(x), Math.abs(z)), Math.max(Math.abs(x + z), Math.abs(x - z)) * Math.SQRT1_2);
      return {
        h: (x, z) => {
          const s = star(x, z);
          if (s >= A) return 0;
          const r = Math.hypot(x, z);
          return (ROCK * smoothstep(A, A - 1.3, s) + 1.7 * smoothstep(6.4, 5.9, r) + 1.7 * smoothstep(5, 4.5, r) + 1.7 * smoothstep(3.6, 3.1, r)) * cove(x, z);
        },
        tint: (x, z, h) => {
          const s = star(x, z), r = Math.hypot(x, z), cell = spots(x * 0.6, z * 0.6);
          void cell;
          let c = mixRgb(hex('#7f97a6'), hex('#93aab6'), soft(x, z));
          // A dark stone, so the pale sand shows its star; the cliff in bands; one line of pale shell let into the terrace along each square.
          if (s > A - 1.3) return mixRgb(hex('#4f6676'), hex('#6f8797'), 0.5 + 0.5 * Math.sin(h * 2.6));
          c = mixRgb(c, hex(second ? '#f6c9d4' : '#f4efe2'), 0.95 * smoothstep(0.5, 0.25, Math.abs(Math.max(Math.abs(x), Math.abs(z)) - (A - 2.6))) * (s < A - 1.6 ? 1 : 0));
          c = mixRgb(c, hex(second ? '#f4efe2' : '#f6c9d4'), 0.95 * smoothstep(0.5, 0.25, Math.abs(Math.max(Math.abs(x + z), Math.abs(x - z)) * Math.SQRT1_2 - (A - 2.6))) * (s < A - 1.6 ? 1 : 0));
          return r < 6.6 ? mixRgb(c, hex('#f2b9c6'), 0.85) : c;
        },
      };
    }
    default: // the Power Plant: only what stands on the columns' tops is asked of this; the columns themselves are built as they are
      return {
        h: (x, z) => { let h = 0; for (const c of COLUMNS) if (c[3] > h && inColumn(c, x, z)) h = c[3]; return h; },
        tint: () => [44, 42, 52],
      };
  }
}

/** The blue hole of a mine: how far the floor drops (and, as a negative number, how high its lip of rock stands). */
export const HOLE = 14.2;
export const smallHoles = (p: PieceInfo): readonly (readonly [number, number])[] => ([[18.5, -19.5], [26, 17]] as const).slice(0, Math.max(0, Number(p.kind.slice(-1)) - 1));
function holeOf(p: PieceInfo): Field | null {
  if (p.mineSlots.length === 0) return null;
  const c = p.hexCentres[0]!, small = smallHoles(p), ways = grooves(p).map(g => g.line), rough = fbm(3, 5, 2);
  return (x, z) => {
    const r = Math.hypot(x - c.x, z - c.z);
    let d = 2.9 * smoothstep(HOLE, HOLE - 3.4, r) ** 0.7;
    for (const [sx, sz] of small) d = Math.max(d, 1.9 * smoothstep(4.8, 2.4, Math.hypot(x - sx, z - sz)));
    if (d > 0.01 || r > 19) return d;
    // The lip: a ring of rock, broken where the ways out pass.
    let way = 1e9;
    for (const l of ways) way = Math.min(way, distToLine(l, x, z));
    return -(1.5 + rough(x, z)) * smoothstep(HOLE, HOLE + 1, r) * smoothstep(18.6, 16.2, r) * smoothstep(3.6, 5.2, way);
  };
}

/** The sand's own gentle shape: dunes, the same along every edge. */
function sandOf(p: PieceInfo, seed: number): Field {
  const dunes = edgeSymmetricNoise(p, { size: 26, seed, edgeSeed: 515, octaves: 2, band: 10 });
  return (x, z) => (dunes(x, z) - 0.5) * 1.7;
}

export interface Top {
  readonly material: THREE.MeshStandardMaterial; readonly painted: Painted;
  /** The sand's dunes (about 0), the body of a building above the sand, the drop of a mine's hole. */
  readonly sand: Field; readonly rock: Field | null; readonly hole: Field | null;
}

// Clean pale sand: warm white on the rises, cool blue-green in the hollows.
const sandRamp = ramp([[0, '#8fc6c4'], [0.24, '#c3dccf'], [0.5, '#ebe3cc'], [1, '#f8efda']]);

function stone(g: Ctx, x: number, z: number, w: number, h: number, rng: () => number): void {
  // A flat pale stone with a soft shadow: the symbols lie on these.
  g.save(); g.translate(x, z); g.rotate((rng() - 0.5) * 0.12);
  g.beginPath(); g.ellipse(0.5, 0.7, w / 2 + 0.6, h / 2 + 0.6, 0, 0, TAU); g.fillStyle = 'rgba(40,70,80,0.3)'; g.fill();
  g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * 0.46);
  const gr = g.createLinearGradient(0, -h / 2, 0, h / 2); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#e6e9e4');
  g.fillStyle = gr; g.fill(); g.strokeStyle = '#8fa3a6'; g.lineWidth = 0.4; g.stroke();
  g.restore();
}
/** The dark end of a stone that carries the power bolts: yellow on slate, large enough to count from afar. */
function slate(g: Ctx, x: number, z: number, w: number, h: number, from: number, to: number): void {
  g.save();
  g.beginPath(); g.roundRect(x - w / 2, z - h / 2, w, h, Math.min(w, h) * 0.46); g.clip();
  g.fillStyle = '#1d2c38'; g.fillRect(x - w, z + from, w * 2, to - from);
  g.restore();
}
const sign = (g: Ctx, what: Material, x: number, z: number, size: number): void => icon(g, what, x, z, size, { fill: GREEN[what], stroke: '#1f3520', width: 0.5 });
const BOLT = { fill: '#ffcc00', stroke: '#ffb400', width: 0.2 } as const;

function paint(g: Ctx, p: PieceInfo, variant: number, seed: number, t: Omit<Top, 'material' | 'painted'>, body: Body | null): void {
  const rng = makeRng(seed + 3);
  const tone = edgeSymmetricNoise(p, { size: 34, seed, edgeSeed: 616, octaves: 3, band: 12 });
  const ripple = seamless(p, fbm(11, seed + 11, 2), fbm(11, 1313, 2), 12), grain = fbm(1.3, 9, 2);
  const c = p.hexCentres[0]!, ways = grooves(p), power = p.kind === 'powerPlant';
  const bed = hex('#86aab0'), rim = hex('#ffffff'), deep = hex('#041a3e'), mid = hex('#1878c4'), aqua = hex('#8ff4ee'), lip = hex('#c9c2b4'), basalt = hex('#34323c');
  g.fillStyle = '#ebe7d6'; g.fillRect(-200, -200, 400, 400);
  paintField(g, p, (x, z) => {
    const r = 0.5 + 0.5 * Math.sin(ripple(x, z) * 44);
    let col = sandRamp(clamp(0.24 + 0.66 * tone(x, z) + 0.16 * (r - 0.5) + 0.1 * (grain(x, z) - 0.5)));
    // The grooves: a bed of cool grey-blue between two pale banks.
    let ch = 1e9;
    for (const w of ways) ch = Math.min(ch, distToLine(w.line, x, z));
    if (ch < 5.2) col = mixRgb(mixRgb(col, rim, 0.6 * smoothstep(5.2, 4.3, ch)), bed, 0.9 * smoothstep(4.1, 3.3, ch));
    if (power) { let d = 1e9; for (const k of COLUMNS) d = Math.min(d, Math.hypot(x - k[0], z - k[1]) - k[2]); col = mixRgb(col, basalt, 0.85 * smoothstep(2.6, 0.2, d) * (ch < 4.1 ? 0 : 1)); }
    const h = t.rock && !power ? t.rock(x, z) : 0;
    if (h > 0.05 && body) col = mixRgb(col, body.tint(x, z, h), smoothstep(0.05, 0.9, h));
    const d = t.hole ? t.hole(x, z) : 0;
    if (d < -0.01) col = mixRgb(col, lip, clamp(-d * 0.7));
    if (d > 0.01) col = mixRgb(mixRgb(mixRgb(col, aqua, smoothstep(0, 0.5, d)), mid, smoothstep(0.4, 1.6, d)), deep, smoothstep(1.4, 2.9, d));
    return col;
  }, 6);

  // Shell grit, away from the edges and off everything else.
  for (let i = 0; i < 36; i++) {
    const x = (rng() * 2 - 1) * 70, z = (rng() * 2 - 1) * 40, s = 0.18 + rng() * 0.3;
    if (edgeFrame(p, x, z).d < 4.5 || (t.rock && t.rock(x, z) > 0.1) || (t.hole && t.hole(x, z) !== 0) || ways.some(w => distToLine(w.line, x, z) < 5.4)) continue;
    g.beginPath(); g.ellipse(x, z, s, s * 0.6, rng() * 3, 0, TAU); g.fillStyle = ['#ffffff', '#9fb8b4', '#f6b7ae', '#ffffff'][i % 4]!; g.globalAlpha = 0.8; g.fill(); g.globalAlpha = 1;
  }
  // A burrow at each belt point: this is where an eel can come up.
  for (const q of p.ports) {
    if (q.role !== 'belt') continue;
    const gr = g.createRadialGradient(q.hole.x, q.hole.z, 0.2, q.hole.x, q.hole.z, 3.3);
    gr.addColorStop(0, 'rgba(52,84,92,0.85)'); gr.addColorStop(0.34, 'rgba(110,150,152,0.6)'); gr.addColorStop(0.54, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.beginPath(); g.arc(q.hole.x, q.hole.z, 3.3, 0, TAU); g.fillStyle = gr; g.fill();
  }
  // The current in the grooves: bold white chevrons the way material goes.
  for (const w of ways) {
    const mineWay = p.mineSlots.length > 0, total = w.line.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - w.line[i]!.x, q.z - w.line[i]!.z), 0), every = mineWay ? (total > 30 ? 11 : 100) : 8.4;
    let run = 0, next = mineWay ? (total > 30 ? 7 : total * 0.62) : (w.along ? 4.2 : 6.4);
    for (let i = 1; i < w.line.length; i++) {
      const a = w.line[i - 1]!, b = w.line[i]!, l = Math.hypot(b.x - a.x, b.z - a.z);
      while (next < run + l) {
        const k = (next - run) / l, x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k, s = w.along ? 1 : -1, tx = ((b.x - a.x) / l) * s, tz = ((b.z - a.z) / l) * s;
        g.beginPath(); g.moveTo(x - tx * 1.5 - tz * 2.6, z - tz * 1.5 + tx * 2.6); g.lineTo(x + tx * 1.3, z + tz * 1.3); g.lineTo(x - tx * 1.5 + tz * 2.6, z - tz * 1.5 - tx * 2.6);
        g.lineJoin = 'round'; g.lineCap = 'round';
        g.strokeStyle = '#1e3b46'; g.lineWidth = 2.1; g.stroke();
        g.strokeStyle = '#ffffff'; g.lineWidth = 1.3; g.stroke();
        next += every;
      }
      run += l;
    }
  }

  if (p.mineSlots.length > 0) {
    // Ore glinting on the walls of the hole.
    for (let i = 0; i < 60; i++) { const a = rng() * TAU, r = 3 + rng() * 10.4, s = 0.5 + rng() * 0.8; g.beginPath(); g.moveTo(c.x + r * Math.cos(a), c.z + r * Math.sin(a) - s); g.lineTo(c.x + r * Math.cos(a) + s * 0.9, c.z + r * Math.sin(a) + s * 0.6); g.lineTo(c.x + r * Math.cos(a) - s * 0.9, c.z + r * Math.sin(a) + s * 0.6); g.closePath(); g.fillStyle = i % 3 ? '#92DF7E' : '#d6fcc8'; g.globalAlpha = 0.9; g.fill(); g.globalAlpha = 1; }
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
    return;
  }
  const ins = p.recipe ? p.recipe.inputs[0]! : [], n = ins.length;
  if (n > 0) {
    const size = n === 1 ? 8.6 : n === 2 ? 7.2 : 7, gap = n === 2 ? 7.4 : 4.6;
    stone(g, PLAQUE.inputs.x, PLAQUE.inputs.z, size + 2.6, size + gap * (n - 1) + 2.6, rng);
    [...ins].reverse().forEach((m, i) => sign(g, m, PLAQUE.inputs.x, PLAQUE.inputs.z + (i - (n - 1) / 2) * gap, size));
  }
  const { x, z } = PLAQUE.product, k = p.power;
  stone(g, x, z, 11.4, 18.2, rng);
  if (p.recipe) {
    slate(g, x, z, 11.4, 18.2, -9.5, -1);
    sign(g, p.recipe.product, x, z + 4, 8.6);
    for (let i = 0; i < k; i++) bolt(g, x + (i - (k - 1) / 2) * (k === 3 ? 3.4 : 4.2), z - 5, k === 3 ? 6.2 : 7.2, BOLT);
  } else { slate(g, x, z, 11.4, 18.2, -9.5, 9.5); bolt(g, x - 0.5, z + 1.8, 13.4, { ...BOLT, width: 0.25 }); plus(g, x + 2.8, z - 5.6, 4.4, '#ffffff', 1.2); }
}

const made = new Map<string, Top>();
const bodies = new Map<string, Body | null>();
const body = (p: PieceInfo, variant: number): Body | null => { const key = `${p.kind}|${variant % 2}`; if (!bodies.has(key)) bodies.set(key, bodyOf(p, variant)); return bodies.get(key)!; };
/** How high a building's body stands above the sand (the same for both variants). */
export const rockOf = (p: PieceInfo): Field | null => body(p, 0)?.h ?? null;

export function topOf(p: PieceInfo, variant: number): Top {
  const key = `${p.kind}|${variant}`;
  let t = made.get(key);
  if (t) return t;
  const seed = hashString(`reef-${key}`) % 100000, b = body(p, variant), fields = { sand: sandOf(p, seed), rock: b?.h ?? null, hole: holeOf(p) };
  const painted = paintTop(p, PX, g => paint(g, p, variant, seed, fields, b));
  made.set(key, t = { ...fields, painted, material: new THREE.MeshStandardMaterial({ name: 'floor', map: painted.color, roughness: 0.92, metalness: 0 }) });
  return t;
}
