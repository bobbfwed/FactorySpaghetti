// "Orbital Survey": asteroid A535b88R photographed from straight above. The ground is worked out
// point by point (regolith, craters, boulders, the terraces of the pits); everything built is drawn
// over it with soft contact shadows. The sun stands straight overhead, so a tile looks right
// whichever way it is turned: craters are shaded by their depth, not by a side light.

import { bolt, hexPath, icon, plus, polyline, ramp, stackedSquares } from '../../lib/flat';
import { clamp, edgeFade, edgeFrame, edgeSymmetricNoise, fbm, makeRng, poissonPoints, portDistance, smoothstep, valueNoise, worley } from '../../lib/noise';
import type { FlatDesign, Material, P2, PieceInfo, Port } from '../../lib/types';
import { GREEN, POWER_YELLOW, TAU, UPGRADE_BLUE, atPort, between, ground, inward, isBuilding, isMine, layout, lineLength, offsetLine, portCurve, scaleOf, stubPath, trackPath, walk } from '../_shared-A/common';

type Ctx = CanvasRenderingContext2D;

// ── The ground ───────────────────────────────────────────────────────────────────────────────────

interface Crater { readonly x: number; readonly z: number; readonly r: number; readonly depth: number; readonly fresh: number }
interface Pit { readonly x: number; readonly z: number; readonly benches: number }
interface GroundOptions { readonly boulders: number; readonly yard?: ((x: number, z: number) => number) | undefined; readonly pit?: Pit | undefined }

const tone = ramp([[0, '#2d2925'], [0.2, '#665f56'], [0.5, '#a39b8e'], [0.78, '#cbc3b4'], [1, '#f1ecdf']]);
const PIT_OUT = 24.6, PIT_IN = 11.6;
let grainTile: HTMLCanvasElement | null = null, weatherTile: HTMLCanvasElement | null = null;

/** Brightness a crater adds at `t` = distance / radius: dark walls, a bright crest, pale ejecta. */
function craterTone(t: number, depth: number, fresh: number, ray: number): number {
  if (t > 4.2) return 0;
  let v = 0;
  if (t < 1.04) v -= (1 - smoothstep(0.84, 1.04, t)) * depth * (0.42 + 0.58 * Math.exp(-(((t - 0.72) / 0.22) ** 2)));
  v += Math.exp(-(((t - 1.08) / 0.1) ** 2)) * (0.42 * depth + 0.1 * fresh);
  if (t > 0.95 && fresh > 0) v += fresh * 0.17 * Math.max(0, 1 - (t - 0.95) / (1.3 + 1.9 * ray)) ** 2 * (0.35 + ray);
  return v;
}

function regolith(p: PieceInfo, seed: number, craters: readonly Crater[], o: GroundOptions): (x: number, z: number, out: Float32Array) => void {
  const base = edgeSymmetricNoise(p, { size: 30, seed, edgeSeed: 4242, octaves: 4, band: 10 });
  const mott = edgeSymmetricNoise(p, { size: 7, seed: seed + 11, edgeSeed: 4243, octaves: 3, band: 7 });
  const grain = edgeSymmetricNoise(p, { size: 0.9, seed: seed + 23, edgeSeed: 4244, octaves: 2, band: 3 });
  const hue = edgeSymmetricNoise(p, { size: 46, seed: seed + 5, edgeSeed: 4245, octaves: 2, band: 12 });
  const fade = edgeFade(p, 6, 1.2);
  const pits = worley(4.4, seed + 31), specks = worley(1.5, seed + 47), dens = fbm(17, seed + 3, 2), ray = valueNoise(1, seed + 9), wob = fbm(9, seed + 77, 3);
  const c = [0, 0, 0] as [number, number, number];
  return (x, z, out) => {
    let v = 0.5 + (base(x, z) - 0.5) * 0.72 + (mott(x, z) - 0.5) * 0.28;
    const f = fade(x, z), yard = o.yard ? o.yard(x, z) : 0;
    let ore = 0, strata = 0;
    if (f > 0) {
      const wild = f * (1 - yard * 0.85);
      const k = pits(x, z);
      if (k.id < 0.6) v += wild * craterTone((k.f1 * 4.4) / (0.36 + 1.5 * k.id * k.id), 0.16 + 0.2 * k.id, 0.15, 0.3);
      const b = specks(x, z), d = b.f1 * 1.5, den = dens(x, z);
      if (b.id < o.boulders * (0.25 + 1.8 * den * den)) {
        const br = 0.17 + 0.3 * ((b.id * 97) % 1);
        if (d < br) v += wild * (0.2 + 0.1 * (1 - d / br)); else if (d < br * 2.2) v -= wild * 0.11 * (1 - (d - br) / (br * 1.2));
      }
      for (const q of craters) {
        const dx = x - q.x, dz = z - q.z, t = Math.hypot(dx, dz) / q.r;
        if (t > 4.2) continue;
        const a = Math.atan2(dz, dx), rv = q.fresh > 0.3 ? smoothstep(0.42, 0.85, ray(Math.cos(a) * 3.3 + q.x, Math.sin(a) * 3.3 + q.z)) : 0.3;
        v += f * craterTone(t, q.depth, q.fresh, rv);
      }
    }
    v -= yard * 0.07;
    if (o.pit) {
      const d = Math.hypot(x - o.pit.x, z - o.pit.z) + (wob(x, z) - 0.5) * 2.2;
      if (d < PIT_OUT + 1.4) {
        if (d < PIT_IN) { // the floor, deep down: dark, with ore glinting
          const s = specks(x * 1.15 + 40, z * 1.15);
          v = 0.015 + (mott(x, z) - 0.5) * 0.08 + 0.1 * smoothstep(PIT_IN - 5, PIT_IN, d);
          if (s.id < 0.3) ore = 1 - smoothstep(0.12, 0.3, s.f1);
        } else if (d < PIT_OUT) { // the benches: each a step down, each another layer of rock
          const n = o.pit.benches, bw = (PIT_OUT - PIT_IN) / n, q = (PIT_OUT - d) / bw, level = Math.floor(q), mm = (q - level) * bw;
          v = 0.64 - 0.46 * (level / n) + (mott(x, z) - 0.5) * 0.14 - 0.36 * Math.exp(-((mm / 0.62) ** 2)) + 0.09 * Math.exp(-(((bw - mm) / 0.5) ** 2));
          strata = level % 2 === 0 ? 0.7 : -0.5;
          const s = specks(x * 0.9 + 11, z * 0.9 + 7);
          if (level >= n - 2 && s.id < 0.12) ore = (1 - smoothstep(0.1, 0.26, s.f1)) * 0.8;
        } else v += 0.1 * (1 - (d - PIT_OUT) / 1.4); // the lip, piled a little
      }
    }
    v += (grain(x, z) - 0.5) * (0.17 - 0.07 * yard);
    const rgb = tone(clamp(v)), h = hue(x, z) - 0.5 + strata * 0.35;
    c[0] = rgb[0] + h * 13; c[1] = rgb[1] + h * 3; c[2] = rgb[2] - h * 15;
    if (ore > 0) { c[0] += (146 - c[0]) * ore; c[1] += (223 - c[1]) * ore; c[2] += (126 - c[2]) * ore; }
    out[0] = c[0]; out[1] = c[1]; out[2] = c[2];
  };
}

/** Craters scattered where `ok` allows; each stays clear of the edge with its ejecta. */
function scatter(p: PieceInfo, rng: () => number, n: number, r0: number, r1: number, ok: (x: number, z: number, r: number) => boolean, fresh = 0.2): Crater[] {
  const out: Crater[] = [];
  for (const q of poissonPoints(p, rng, 7.5, { margin: 5 })) {
    if (out.length >= n) break;
    let r = r0 + (r1 - r0) * rng() ** 2;
    r = Math.min(r, (edgeFrame(p, q.x, q.z).d - 3) / 1.35);
    if (r < 0.7 || !ok(q.x, q.z, r)) continue;
    out.push({ x: q.x, z: q.z, r, depth: between(rng, 0.2, 0.34), fresh: rng() < 0.25 ? between(rng, 0.5, 0.9) : fresh * rng() });
  }
  return out;
}

// ── Built things ─────────────────────────────────────────────────────────────────────────────────

const C = {
  hull: '#dedcd5', hullEdge: '#8e8c86', hullShade: '#b4b2ab', graphite: '#2c2e31', deck: '#3d4044', deckLine: '#565a5f', bed: '#232527', rail: '#9a9da1',
  roller: '#3a3d41', white: '#f2f0e9', hazard: '#d3a82c', panel: '#1b222d', panelLine: '#4a5a70', concrete: '#8b8780', steel: '#56585b', pipe: '#c9c7c0', foil: '#b79b62',
} as const;

/** Draw with a soft shadow all round: what stands on the ground under a sun straight overhead. */
function standing(ctx: Ctx, blur: number, alpha: number, draw: () => void): void {
  ctx.save();
  ctx.shadowColor = `rgba(14,11,8,${alpha})`; ctx.shadowBlur = blur * scaleOf(ctx); ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
  draw();
  ctx.restore();
}
const disc = (ctx: Ctx, x: number, z: number, r: number): void => { ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); };
const rrect = (ctx: Ctx, x: number, z: number, w: number, h: number, r: number): void => { ctx.beginPath(); ctx.roundRect(x - w / 2, z - h / 2, w, h, r); };

/** A dome or tank lid seen from above: brightest on top. */
function tank(ctx: Ctx, x: number, z: number, r: number, colour: string = C.hull, dark: string = C.hullShade): void {
  standing(ctx, 1.6, 0.6, () => { disc(ctx, x, z, r); ctx.fillStyle = dark; ctx.fill(); });
  const g = ctx.createRadialGradient(x, z, r * 0.1, x, z, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, colour); g.addColorStop(0.86, dark); g.addColorStop(1, C.hullEdge);
  disc(ctx, x, z, r); ctx.fillStyle = g; ctx.fill();
  disc(ctx, x, z, r); ctx.strokeStyle = 'rgba(60,58,54,0.55)'; ctx.lineWidth = 0.22; ctx.stroke();
}

/** A pipe: a thin cylinder lit along its top. */
function pipe(ctx: Ctx, pts: readonly P2[], w = 1.5, colour: string = C.pipe): void {
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  standing(ctx, 0.9, 0.5, () => { polyline(ctx, pts); ctx.strokeStyle = '#77756f'; ctx.lineWidth = w; ctx.stroke(); });
  polyline(ctx, pts); ctx.strokeStyle = colour; ctx.lineWidth = w * 0.62; ctx.stroke();
  polyline(ctx, pts); ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = w * 0.2; ctx.stroke();
  ctx.restore();
}

/** A radiator: a white panel with fine fins. */
function radiator(ctx: Ctx, x: number, z: number, w: number, h: number, turn = 0): void {
  ctx.save();
  ctx.translate(x, z); ctx.rotate(turn);
  standing(ctx, 1.1, 0.55, () => { ctx.fillStyle = C.white; ctx.fillRect(-w / 2, -h / 2, w, h); });
  ctx.strokeStyle = 'rgba(120,124,130,0.6)'; ctx.lineWidth = 0.16;
  ctx.beginPath();
  for (let a = -w / 2 + 0.5; a < w / 2; a += 0.55) { ctx.moveTo(a, -h / 2 + 0.3); ctx.lineTo(a, h / 2 - 0.3); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(70,72,76,0.8)'; ctx.lineWidth = 0.25; ctx.strokeRect(-w / 2, -h / 2, w, h);
  ctx.beginPath(); ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); ctx.stroke();
  ctx.restore();
}

/** A solar panel field: `n` dark panels side by side. */
function panels(ctx: Ctx, x: number, z: number, w: number, h: number, n: number, rows = 1): void {
  const gap = 0.7, pw = (w - gap * (n - 1)) / n, ph = (h - gap * (rows - 1)) / rows;
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
    const px = x - w / 2 + i * (pw + gap), pz = z - h / 2 + j * (ph + gap);
    standing(ctx, 1, 0.6, () => { ctx.fillStyle = '#c4c6c8'; ctx.fillRect(px, pz, pw, ph); });
    const g = ctx.createLinearGradient(px, pz, px + pw, pz + ph);
    g.addColorStop(0, '#1a2029'); g.addColorStop(0.5, '#27303f'); g.addColorStop(1, '#161b23');
    ctx.fillStyle = g; ctx.fillRect(px + 0.22, pz + 0.22, pw - 0.44, ph - 0.44);
    ctx.strokeStyle = 'rgba(120,140,170,0.42)'; ctx.lineWidth = 0.16;
    ctx.beginPath();
    for (let a = 1; a < 4; a++) { ctx.moveTo(px + (pw * a) / 4, pz + 0.25); ctx.lineTo(px + (pw * a) / 4, pz + ph - 0.25); }
    for (let a = 1; a < Math.round(ph / 1.6); a++) { const zz = pz + (ph * a) / Math.round(ph / 1.6); ctx.moveTo(px + 0.25, zz); ctx.lineTo(px + pw - 0.25, zz); }
    ctx.stroke();
  }
}

/** A conveyor: steel bed, rails, rollers and arrows that show which way it runs (`dir` 1: along the points). */
function conveyor(ctx: Ctx, pts: readonly P2[], dir: 1 | -1, o: { width?: number; optional?: boolean; arrows?: number } = {}): void {
  const w = o.width ?? 6.6;
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
  standing(ctx, 1.3, 0.55, () => { polyline(ctx, pts); ctx.strokeStyle = '#17181a'; ctx.lineWidth = w + 0.5; ctx.stroke(); });
  polyline(ctx, pts); ctx.strokeStyle = C.rail; ctx.lineWidth = w; ctx.stroke();
  polyline(ctx, pts); ctx.strokeStyle = C.bed; ctx.lineWidth = w - 1.25; ctx.stroke();
  polyline(ctx, pts); ctx.strokeStyle = o.optional ? '#55585c' : C.roller; ctx.lineWidth = w - 1.9; ctx.setLineDash(o.optional ? [1.6, 1.6] : [0.32, 0.8]); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(244,242,234,0.93)'; ctx.lineWidth = w * 0.125; ctx.lineJoin = 'miter'; ctx.lineCap = 'round';
  const k = w / 6.6;
  if (o.arrows !== 0) for (const q of walk(pts, o.arrows ?? 5.4, o.arrows ? 3.4 : 6.2)) {
    ctx.save();
    ctx.translate(q.x, q.z); ctx.rotate(Math.atan2(q.tz * dir, q.tx * dir));
    ctx.beginPath(); ctx.moveTo(-1.15 * k, -1.75 * k); ctx.lineTo(0.75 * k, 0); ctx.lineTo(-1.15 * k, 1.75 * k); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/** The belt socket: a sintered pad from the edge with a steel turntable where a belt's end sits. */
function socket(ctx: Ctx, q: Port, kind: 'belt' | 'link'): void {
  atPort(ctx, q, () => {
    // Swept ground, a cable trench across the seam, and a steel collar with the hole a belt's end drops into.
    const g = ctx.createRadialGradient(4.2, 0, 1, 4.2, 0, 6.2);
    g.addColorStop(0, 'rgba(214,209,197,0.62)'); g.addColorStop(0.55, 'rgba(214,209,197,0.4)'); g.addColorStop(1, 'rgba(214,209,197,0)');
    ctx.save(); ctx.scale(1.15, 0.8); disc(ctx, 3.6, 0, 6.2); ctx.fillStyle = g; ctx.fill(); ctx.restore();
    ctx.strokeStyle = 'rgba(66,60,52,0.4)'; ctx.lineWidth = 0.26; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(-4, -0.95); ctx.lineTo(kind === 'link' ? 5 : 2.4, -0.95); ctx.moveTo(-4, 0.95); ctx.lineTo(kind === 'link' ? 5 : 2.4, 0.95); ctx.stroke();
    if (kind === 'link') return;
    standing(ctx, 0.5, 0.4, () => { disc(ctx, 4.65, 0, 2.35); ctx.fillStyle = '#8a8d90'; ctx.fill(); });
    const s = ctx.createRadialGradient(4.65, 0, 0.2, 4.65, 0, 2.35);
    s.addColorStop(0, '#17181a'); s.addColorStop(0.56, '#2a2c2f'); s.addColorStop(0.62, '#b9bbbd'); s.addColorStop(0.8, '#8e9194'); s.addColorStop(1, '#63666a');
    disc(ctx, 4.65, 0, 2.35); ctx.fillStyle = s; ctx.fill();
  });
}

/** Wheel tracks of the rovers: two faint lines. */
function wheelTracks(ctx: Ctx, pts: readonly P2[], alpha = 0.15): void {
  ctx.save();
  ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
  for (const side of [-1.2, 1.2]) {
    const l = offsetLine(pts, side);
    polyline(ctx, l); ctx.strokeStyle = `rgba(52,46,40,${alpha})`; ctx.lineWidth = 0.7; ctx.stroke();
    polyline(ctx, l); ctx.strokeStyle = `rgba(40,35,30,${alpha})`; ctx.lineWidth = 0.7; ctx.setLineDash([0.2, 0.34]); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.restore();
}

/** A pool of work light on the ground. */
function lightPool(ctx: Ctx, x: number, z: number, r: number, a = 0.2): void {
  const g = ctx.createRadialGradient(x, z, 0, x, z, r);
  g.addColorStop(0, `rgba(255,250,236,${a})`); g.addColorStop(1, 'rgba(255,250,236,0)');
  disc(ctx, x, z, r); ctx.fillStyle = g; ctx.fill();
}

/** A symbol painted on a lid or pad. */
function symbol(ctx: Ctx, m: Material, x: number, z: number, size: number): void {
  icon(ctx, m, x, z, size, { fill: GREEN[m], stroke: m === 'ore' || m === 'plate' ? '#1d3a1c' : '#0b1f0e', width: size * 0.045 });
}

/** A dark mouth where a conveyor goes into the hall, at `s` mm before the end of its line. */
function portal(ctx: Ctx, pts: readonly P2[], back: number): void {
  const a = pts[pts.length - 1]!, b = pts[pts.length - 2]!, l = Math.hypot(a.x - b.x, a.z - b.z), tx = (a.x - b.x) / l, tz = (a.z - b.z) / l;
  ctx.save();
  ctx.translate(a.x - tx * back, a.z - tz * back); ctx.rotate(Math.atan2(tz, tx));
  standing(ctx, 0.8, 0.6, () => { ctx.fillStyle = C.hull; ctx.beginPath(); ctx.roundRect(-1.3, -4.5, 3.2, 9, 0.6); ctx.fill(); });
  ctx.fillStyle = '#16171a'; ctx.beginPath(); ctx.roundRect(-1.3, -3.5, 1.5, 7, 0.3); ctx.fill();
  ctx.strokeStyle = 'rgba(70,68,63,0.8)'; ctx.lineWidth = 0.22; ctx.beginPath(); ctx.roundRect(-1.3, -4.5, 3.2, 9, 0.6); ctx.stroke();
  ctx.restore();
}

function powerUnit(ctx: Ctx, x: number, z: number, size: number): void {
  standing(ctx, 1.2, 0.6, () => { rrect(ctx, x, z, 6.5, 9.2, 1.1); ctx.fillStyle = C.graphite; ctx.fill(); });
  rrect(ctx, x, z, 6.5, 9.2, 1.1); ctx.strokeStyle = '#6f7378'; ctx.lineWidth = 0.3; ctx.stroke();
  bolt(ctx, x, z, size, { fill: POWER_YELLOW });
}

/** A little six-wheeled rover. */
function rover(ctx: Ctx, x: number, z: number, turn: number): void {
  ctx.save();
  ctx.translate(x, z); ctx.rotate(turn);
  ctx.fillStyle = '#1e1f21';
  for (const a of [-1.3, 0, 1.3]) for (const b of [-1.05, 1.05]) { ctx.beginPath(); ctx.roundRect(a - 0.45, b - 0.28, 0.9, 0.56, 0.15); ctx.fill(); }
  standing(ctx, 0.6, 0.6, () => { ctx.fillStyle = C.white; ctx.beginPath(); ctx.roundRect(-1.7, -0.8, 3.4, 1.6, 0.35); ctx.fill(); });
  ctx.fillStyle = C.panel; ctx.fillRect(-1.2, -0.55, 1.5, 1.1);
  ctx.fillStyle = C.foil; ctx.fillRect(0.6, -0.5, 0.8, 1);
  ctx.restore();
}

function crates(ctx: Ctx, x: number, z: number, rng: () => number, n: number): void {
  for (let i = 0; i < n; i++) {
    const a = x + (rng() - 0.5) * 4.5, b = z + (rng() - 0.5) * 3.5, w = between(rng, 1.1, 1.9), h = between(rng, 0.9, 1.5);
    ctx.save(); ctx.translate(a, b); ctx.rotate((rng() - 0.5) * 0.5);
    standing(ctx, 0.5, 0.6, () => { ctx.fillStyle = rng() < 0.4 ? C.foil : rng() < 0.5 ? '#d8d6cf' : '#8d9296'; ctx.fillRect(-w / 2, -h / 2, w, h); });
    ctx.strokeStyle = 'rgba(40,38,35,0.6)'; ctx.lineWidth = 0.16; ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  }
}

function mast(ctx: Ctx, x: number, z: number): void {
  ctx.strokeStyle = 'rgba(40,38,36,0.55)'; ctx.lineWidth = 0.16;
  ctx.beginPath();
  for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.4; ctx.moveTo(x, z); ctx.lineTo(x + Math.cos(a) * 2.6, z + Math.sin(a) * 2.6); }
  ctx.stroke();
  standing(ctx, 0.5, 0.7, () => { disc(ctx, x, z, 0.55); ctx.fillStyle = C.white; ctx.fill(); });
  disc(ctx, x, z, 0.2); ctx.fillStyle = '#c33a2f'; ctx.fill();
}

function cut(pts: readonly P2[], s: number): [P2[], P2[]] {
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!, l = Math.hypot(b.x - a.x, b.z - a.z);
    if (run + l >= s) { const t = (s - run) / (l || 1), m = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }; return [[...pts.slice(0, i), m], [m, ...pts.slice(i)]]; }
    run += l;
  }
  return [pts.slice(), [pts[pts.length - 1]!]];
}

function film(ctx: Ctx, p: PieceInfo): void {
  if (!grainTile) {
    grainTile = document.createElement('canvas'); grainTile.width = grainTile.height = 256;
    const g = grainTile.getContext('2d')!, img = g.createImageData(256, 256), r = makeRng(7719);
    for (let i = 0; i < 256 * 256; i++) { const v = 128 + (r() + r() - 1) * 46; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
    g.putImageData(img, 0, 0);
  }
  ctx.save();
  const pat = ctx.createPattern(grainTile, 'repeat')!;
  pat.setTransform(new DOMMatrix().scale(1 / 12.5));
  ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.55; ctx.fillStyle = pat;
  hexPath(ctx, p, 4); ctx.fill();
  ctx.restore();
}

function weathered(ctx: Ctx, path: () => void, strength = 0.62): void {
  // Dust, streaks and stains over anything built, so that it belongs to the photograph.
  if (!weatherTile) {
    weatherTile = document.createElement('canvas'); weatherTile.width = weatherTile.height = 256;
    const g = weatherTile.getContext('2d')!, img = g.createImageData(256, 256), a = fbm(70, 811, 5, 0.62), b = fbm(9, 433, 3, 0.6);
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const v = 128 + (a(i, j) - 0.5) * 210 + (b(i, j * 0.35) - 0.5) * 90, q = (j * 256 + i) * 4; img.data[q] = img.data[q + 1] = img.data[q + 2] = v; img.data[q + 3] = 255; }
    g.putImageData(img, 0, 0);
  }
  ctx.save(); path(); ctx.clip();
  const pat = ctx.createPattern(weatherTile, 'repeat')!; pat.setTransform(new DOMMatrix().scale(44 / 256));
  ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = strength; ctx.fillStyle = pat; ctx.fillRect(-80, -50, 160, 100);
  ctx.restore();
}

function roof(ctx: Ctx, path: () => void, o: { plates?: number; light?: string; dark?: string } = {}): void {
  // A flat roof: plating, a parapet, shade gathering towards its edge.
  standing(ctx, 3.2, 0.72, () => { path(); ctx.fillStyle = C.hullShade; ctx.fill(); });
  const g = ctx.createRadialGradient(0, 0, 6, 0, 0, 27);
  g.addColorStop(0, o.light ?? '#e9e8e2'); g.addColorStop(1, o.dark ?? '#bcbab3');
  path(); ctx.fillStyle = g; ctx.fill();
  ctx.save(); path(); ctx.clip();
  const s = o.plates ?? 4.6;
  ctx.strokeStyle = 'rgba(92,90,84,0.4)'; ctx.lineWidth = 0.2; ctx.beginPath();
  for (let z = -30, r = 0; z < 30; z += s, r++) { ctx.moveTo(-30, z); ctx.lineTo(30, z); for (let x = -30 + (r % 2) * s; x < 30; x += s * 2) { ctx.moveTo(x, z); ctx.lineTo(x, z + s); } }
  ctx.stroke();
  ctx.restore();
  weathered(ctx, path);
  path(); ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 0.9; ctx.stroke();
  path(); ctx.strokeStyle = 'rgba(62,60,56,0.85)'; ctx.lineWidth = 0.3; ctx.stroke();
}

function vault(ctx: Ctx, x: number, z: number, w: number, h: number, along: 'x' | 'z', ribs = 3.4): void {
  // A vaulted hall: half a cylinder lying on the ground, brightest along its ridge.
  const path = (): void => rrect(ctx, x, z, w, h, 1.4);
  standing(ctx, 3.4, 0.75, () => { path(); ctx.fillStyle = C.hullShade; ctx.fill(); });
  const g = along === 'x' ? ctx.createLinearGradient(0, z - h / 2, 0, z + h / 2) : ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  for (const [t, c] of [[0, '#7f7d77'], [0.14, '#b3b1aa'], [0.38, '#e6e5df'], [0.5, '#f7f6f1'], [0.62, '#e6e5df'], [0.86, '#b3b1aa'], [1, '#7f7d77']] as const) g.addColorStop(t, c);
  path(); ctx.fillStyle = g; ctx.fill();
  ctx.save(); path(); ctx.clip();
  ctx.lineWidth = 0.24; ctx.beginPath();
  if (along === 'x') for (let a = x - w / 2 + ribs / 2; a < x + w / 2; a += ribs) { ctx.moveTo(a, z - h / 2); ctx.lineTo(a, z + h / 2); }
  else for (let a = z - h / 2 + ribs / 2; a < z + h / 2; a += ribs) { ctx.moveTo(x - w / 2, a); ctx.lineTo(x + w / 2, a); }
  ctx.strokeStyle = 'rgba(70,68,62,0.5)'; ctx.stroke();
  ctx.translate(0.28, 0.28); ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.stroke();
  ctx.restore();
  weathered(ctx, path);
  path(); ctx.strokeStyle = 'rgba(62,60,56,0.85)'; ctx.lineWidth = 0.3; ctx.stroke();
}

function sawtooth(ctx: Ctx, x0: number, z0: number, x1: number, z1: number, n: number): void {
  // A north-light roof: `n` ridges, each a lit slope and a strip of dark glass.
  const path = (): void => { ctx.beginPath(); ctx.rect(x0, z0, x1 - x0, z1 - z0); };
  standing(ctx, 3.2, 0.72, () => { path(); ctx.fillStyle = C.hullShade; ctx.fill(); });
  const w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const a = x0 + i * w, g = ctx.createLinearGradient(a, 0, a + w * 0.7, 0);
    g.addColorStop(0, '#f3f2ec'); g.addColorStop(1, '#bdbbb4');
    ctx.fillStyle = g; ctx.fillRect(a, z0, w * 0.7, z1 - z0);
    const d = ctx.createLinearGradient(a + w * 0.7, 0, a + w, 0);
    d.addColorStop(0, '#3a4350'); d.addColorStop(1, '#1d222b');
    ctx.fillStyle = d; ctx.fillRect(a + w * 0.7, z0, w * 0.3, z1 - z0);
    ctx.strokeStyle = 'rgba(160,180,200,0.4)'; ctx.lineWidth = 0.16; ctx.beginPath();
    for (let z = z0 + 2; z < z1; z += 2) { ctx.moveTo(a + w * 0.7, z); ctx.lineTo(a + w, z); } ctx.stroke();
  }
  weathered(ctx, path);
  path(); ctx.strokeStyle = 'rgba(62,60,56,0.85)'; ctx.lineWidth = 0.3; ctx.stroke();
}

function dome(ctx: Ctx, x: number, z: number, r: number, ribs = 0, colour: string = C.hull, dark: string = C.hullShade): void {
  tank(ctx, x, z, r, colour, dark);
  ctx.strokeStyle = 'rgba(84,82,76,0.42)'; ctx.lineWidth = 0.2;
  if (r > 5) for (const k of [0.46, 0.76]) { disc(ctx, x, z, r * k); ctx.stroke(); }
  if (ribs) { ctx.beginPath(); for (let i = 0; i < ribs; i++) { const a = (i / ribs) * TAU + 0.2; ctx.moveTo(x + Math.cos(a) * r * 0.2, z + Math.sin(a) * r * 0.2); ctx.lineTo(x + Math.cos(a) * r * 0.98, z + Math.sin(a) * r * 0.98); } ctx.stroke(); }
  weathered(ctx, () => disc(ctx, x, z, r), 0.5);
  if (r > 5) { disc(ctx, x, z, r * 0.14); ctx.fillStyle = C.graphite; ctx.fill(); }
}

function fan(ctx: Ctx, x: number, z: number, r: number): void {
  standing(ctx, 0.5, 0.5, () => { disc(ctx, x, z, r); ctx.fillStyle = '#c9c7c0'; ctx.fill(); });
  disc(ctx, x, z, r * 0.78); ctx.fillStyle = '#25272a'; ctx.fill();
  ctx.strokeStyle = '#8b8e92'; ctx.lineWidth = r * 0.22; ctx.beginPath();
  for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + x; ctx.moveTo(x, z); ctx.lineTo(x + Math.cos(a) * r * 0.7, z + Math.sin(a) * r * 0.7); } ctx.stroke();
}

function gantry(ctx: Ctx, ax: number, az: number, bx: number, bz: number, w = 2): void {
  // A crane beam: a white lattice girder with its trolley.
  const l = Math.hypot(bx - ax, bz - az);
  ctx.save(); ctx.translate(ax, az); ctx.rotate(Math.atan2(bz - az, bx - ax));
  standing(ctx, 1.2, 0.6, () => { ctx.fillStyle = '#e9e7e0'; ctx.fillRect(0, -w / 2, l, w); });
  ctx.strokeStyle = 'rgba(52,50,46,0.8)'; ctx.lineWidth = 0.2; ctx.beginPath();
  for (let x = 0; x < l - 0.1; x += w) { ctx.moveTo(x, -w / 2); ctx.lineTo(Math.min(l, x + w), w / 2); ctx.moveTo(x, w / 2); ctx.lineTo(Math.min(l, x + w), -w / 2); }
  ctx.rect(0, -w / 2, l, w); ctx.stroke();
  standing(ctx, 0.6, 0.6, () => { ctx.fillStyle = C.hazard; ctx.fillRect(l * 0.58, -w * 0.8, w * 1.2, w * 1.6); });
  for (const x of [0, l]) { ctx.fillStyle = C.graphite; ctx.fillRect(x - 0.7, -w * 0.9, 1.4, w * 1.8); }
  ctx.restore();
}

function slab(ctx: Ctx, x: number, z: number, w: number, h: number): void {
  // A painted slab that carries a symbol.
  const path = (): void => rrect(ctx, x, z, w, h, 1.6);
  standing(ctx, 1.4, 0.55, () => { path(); ctx.fillStyle = '#b9b6ad'; ctx.fill(); });
  path(); ctx.fillStyle = '#e4e2d9'; ctx.fill();
  weathered(ctx, path, 0.4);
  rrect(ctx, x, z, w - 1.5, h - 1.5, 1.1); ctx.strokeStyle = 'rgba(44,46,49,0.75)'; ctx.lineWidth = 0.34; ctx.stroke();
}

function landing(ctx: Ctx, x = 0, z = 0): void {
  // Where a Control Module sets down: four painted corners.
  ctx.save(); ctx.strokeStyle = 'rgba(210,168,44,0.95)'; ctx.lineWidth = 0.55; ctx.lineCap = 'butt'; ctx.beginPath();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { ctx.moveTo(x + sx * 8.5, z + sz * 5.4); ctx.lineTo(x + sx * 8.5, z + sz * 8.5); ctx.lineTo(x + sx * 5.4, z + sz * 8.5); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(40,40,42,0.6)'; ctx.lineWidth = 0.55; ctx.setLineDash([0.7, 0.7]); ctx.stroke();
  ctx.restore();
}

function portalAt(ctx: Ctx, x: number, z: number, turn: number): void {
  ctx.save(); ctx.translate(x, z); ctx.rotate(turn);
  standing(ctx, 0.8, 0.6, () => { ctx.fillStyle = C.hull; ctx.beginPath(); ctx.roundRect(-1.9, -4.5, 3.4, 9, 0.6); ctx.fill(); });
  ctx.fillStyle = '#16171a'; ctx.beginPath(); ctx.roundRect(-1.9, -3.5, 1.6, 7, 0.3); ctx.fill();
  ctx.fillStyle = C.hazard; ctx.fillRect(-0.2, -4.5, 0.5, 9);
  ctx.strokeStyle = 'rgba(70,68,63,0.8)'; ctx.lineWidth = 0.22; ctx.beginPath(); ctx.roundRect(-1.9, -4.5, 3.4, 9, 0.6); ctx.stroke();
  ctx.restore();
}

function apron(ctx: Ctx, rx: number, rz: number): void {
  // Ground stained and packed hard by the work round a building.
  ctx.save(); ctx.scale(1, rz / rx);
  const g = ctx.createRadialGradient(0, 0, rx * 0.45, 0, 0, rx);
  g.addColorStop(0, 'rgba(58,52,46,0.3)'); g.addColorStop(0.7, 'rgba(58,52,46,0.16)'); g.addColorStop(1, 'rgba(58,52,46,0)');
  disc(ctx, 0, 0, rx); ctx.fillStyle = g; ctx.fill();
  ctx.restore();
}

function heartCube(ctx: Ctx, turned: boolean): void {
  // The heart of the Tesseract Factory: a cube held inside a cube, under glass.
  standing(ctx, 1.4, 0.6, () => { ctx.fillStyle = '#eceae3'; ctx.fillRect(-9.6, -9.6, 19.2, 19.2); });
  const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 12);
  g.addColorStop(0, '#39536a'); g.addColorStop(0.6, '#1c2733'); g.addColorStop(1, '#10151c');
  ctx.fillStyle = g; ctx.fillRect(-8.5, -8.5, 17, 17);
  const q = turned ? 5.2 : 3.8, inner: [number, number][] = turned ? [[0, -q], [q, 0], [0, q], [-q, 0]] : [[-q, -q], [q, -q], [q, q], [-q, q]], outer: [number, number][] = [[-8.5, -8.5], [8.5, -8.5], [8.5, 8.5], [-8.5, 8.5]];
  outer.forEach(([x, z], i) => { pipe(ctx, [{ x, z }, { x: inner[i]![0], z: inner[i]![1] }], 1.1); if (turned) pipe(ctx, [{ x, z }, { x: inner[(i + 3) % 4]![0], z: inner[(i + 3) % 4]![1] }], 1.1); });
  standing(ctx, 1, 0.7, () => { ctx.beginPath(); inner.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.closePath(); ctx.fillStyle = '#f4f3ee'; ctx.fill(); });
  ctx.beginPath(); inner.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.closePath(); ctx.strokeStyle = 'rgba(60,60,58,0.8)'; ctx.lineWidth = 0.25; ctx.stroke();
  ctx.beginPath(); inner.forEach(([x, z], i) => (i ? ctx.lineTo(x * 0.5, z * 0.5) : ctx.moveTo(x * 0.5, z * 0.5))); ctx.closePath(); ctx.fillStyle = '#16202b'; ctx.fill();
  disc(ctx, 0, 0, 0.9); ctx.fillStyle = '#aee4ff'; ctx.fill();
  ctx.strokeStyle = 'rgba(52,50,46,0.9)'; ctx.lineWidth = 0.3; ctx.strokeRect(-8.5, -8.5, 17, 17); ctx.strokeRect(-9.6, -9.6, 19.2, 19.2);
  ctx.fillStyle = C.hazard; for (const [x, z] of outer) ctx.fillRect(x * 1.06 - 0.55, z * 1.06 - 0.55, 1.1, 1.1);
}

// ── The pieces ───────────────────────────────────────────────────────────────────────────────────

function building(ctx: Ctx, p: PieceInfo, variant: number, rng: () => number): void {
  const L = layout(p), k = p.kind, v = variant === 0, power = k === 'powerPlant';
  apron(ctx, 29, 27);
  const paths = p.stubs.map(s => ({ s, pts: stubPath(p, s, 3.5, power && v ? 6 : 1.5) }));
  for (const { s, pts } of paths) { socket(ctx, p.ports.find(q => q.pos === s.pos)!, 'link'); conveyor(ctx, pts, s.kind === 'input' ? 1 : -1, { optional: power }); }
  const slanted = paths.filter(q => q.pts.length > 4);

  if (k === 'plateFact' && v) {
    // A rolling mill: one long vaulted hall from the input to the output.
    tank(ctx, -12.8, -20.2, 2.7); pipe(ctx, [{ x: -12.8, z: -20.2 }, { x: -12.8, z: -13 }], 1.4);
    pipe(ctx, [{ x: 1.5, z: -17 }, { x: 1.5, z: -13 }], 1.1, C.foil);
    vault(ctx, 0, 1.5, 40.6, 31.4, 'x');
    pipe(ctx, [{ x: -18.6, z: -11.2 }, { x: 17, z: -11.2 }, { x: 17, z: -6 }], 1.1, C.foil);
    for (const x of [-15.2, 15.2]) fan(ctx, x, 1.5, 1.7);
    for (const x of [-9.6, 9.6]) { standing(ctx, 0.6, 0.5, () => { rrect(ctx, x, -6.6, 3.2, 2.2, 0.3); ctx.fillStyle = '#d6d4cd'; ctx.fill(); }); rrect(ctx, x, -6.6, 2.2, 1.2, 0.2); ctx.fillStyle = C.graphite; ctx.fill(); }
    portalAt(ctx, -20.3, 9.14, 0); portalAt(ctx, 20.3, 9.14, Math.PI);
    for (const [x, z, a] of [[12.4, 22.6, 0.2], [14.6, 24.4, 0.26], [9.6, 24.2, 0.1]] as const) { ctx.save(); ctx.translate(x, z); ctx.rotate(a); standing(ctx, 0.6, 0.6, () => { ctx.fillStyle = '#8b8f93'; ctx.fillRect(-2.2, -1, 4.4, 2); }); ctx.strokeStyle = 'rgba(40,40,40,0.6)'; ctx.lineWidth = 0.16; ctx.strokeRect(-2.2, -1, 4.4, 2); ctx.restore(); }
  } else if (k === 'plateFact') {
    // A press shop in the shape of an L: a hall under a north-light roof and a low wing, a crane over the yard in the angle.
    for (const z of [-11.4, -4.8]) { pipe(ctx, [{ x: 16, z }, { x: 11, z }], 1.3); tank(ctx, 16, z, 2.8); }
    sawtooth(ctx, -20.6, -15.2, 12, 17, 6);
    roof(ctx, () => { ctx.beginPath(); ctx.rect(12, 1.6, 9, 15.4); }, { plates: 3.2, light: '#dddbd4', dark: '#b1afa8' });
    gantry(ctx, 12.6, -15.8, 21.4, -15.8, 1.8); gantry(ctx, 12.6, 0.2, 21.4, 0.2, 1.8); gantry(ctx, 14, -15.4, 14, -0.2, 2.2);
    fan(ctx, 16.5, 5.2, 1.5); fan(ctx, 16.5, 13.4, 1.5);
    portalAt(ctx, -20.7, 9.14, 0); portalAt(ctx, 21.1, 9.14, Math.PI);
    radiator(ctx, -11.4, -20.6, 8.4, 4, 0);
  } else if (k === 'sphereFact' && v) {
    // Pressure domes: a great one in the middle, a drum for each input and for the output, spheres of gas beside them.
    pipe(ctx, [{ x: 14.6, z: -20.2 }, { x: 8, z: -11.5 }], 1.6); pipe(ctx, [{ x: 17.8, z: 21 }, { x: 14.4, z: 13 }], 1.6); pipe(ctx, [{ x: 23.6, z: 17.8 }, { x: 17.8, z: 21 }], 1.2, C.foil);
    for (const [x, z] of [[-13.8, 9.14], [14.4, 9.14], [-12.4, -12.4]] as const) pipe(ctx, [{ x, z }, { x: 0.5, z: -0.6 }], 5.4);
    dome(ctx, -13.8, 9.14, 6.9, 10); dome(ctx, 14.4, 9.14, 6.9, 10); dome(ctx, -12.4, -12.4, 5.8, 8);
    dome(ctx, 0.5, -0.6, 13.7, 20);
    tank(ctx, 14.6, -20.2, 3.4); tank(ctx, 17.8, 21, 3.2); tank(ctx, 23.6, 17.8, 3);
    portalAt(ctx, -20.4, 9.14, 0); portalAt(ctx, 21, 9.14, Math.PI);
    for (const { pts } of slanted) portal(ctx, pts, 6.6);
  } else if (k === 'sphereFact') {
    // A ring: a hall bent into a circle round a courtyard, a mixing sphere at its hub.
    const ring = (): void => { ctx.beginPath(); ctx.arc(0, 0, 20.6, 0, TAU); ctx.arc(0, 0, 10, 0, TAU, true); };
    pipe(ctx, [{ x: 20.2, z: 19.2 }, { x: 13.4, z: 13 }], 1.8); pipe(ctx, [{ x: 14.6, z: -21.6 }, { x: 10, z: -15 }], 1.4);
    standing(ctx, 3.2, 0.72, () => { ring(); ctx.fillStyle = C.hullShade; ctx.fill('evenodd'); });
    const g = ctx.createRadialGradient(0, 0, 10, 0, 0, 20.6);
    for (const [t, c] of [[0, '#7f7d77'], [0.16, '#b3b1aa'], [0.5, '#f7f6f1'], [0.84, '#b3b1aa'], [1, '#7f7d77']] as const) g.addColorStop(t, c);
    ring(); ctx.fillStyle = g; ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(70,68,62,0.5)'; ctx.lineWidth = 0.24; ctx.beginPath();
    for (let i = 0; i < 30; i++) { const a = (i / 30) * TAU; ctx.moveTo(Math.cos(a) * 10, Math.sin(a) * 10); ctx.lineTo(Math.cos(a) * 20.6, Math.sin(a) * 20.6); } ctx.stroke();
    ctx.save(); ring(); ctx.clip('evenodd'); weathered(ctx, () => disc(ctx, 0, 0, 21)); ctx.restore();
    for (const r of [10, 20.6]) { disc(ctx, 0, 0, r); ctx.strokeStyle = 'rgba(62,60,56,0.85)'; ctx.lineWidth = 0.3; ctx.stroke(); }
    for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + Math.PI / 4; pipe(ctx, [{ x: Math.cos(a) * 5, z: Math.sin(a) * 5 }, { x: Math.cos(a) * 10.4, z: Math.sin(a) * 10.4 }], 2.4); }
    dome(ctx, 0, 0, 6.4, 8);
    tank(ctx, 20.2, 19.2, 4.6); tank(ctx, 14.6, -21.6, 3.1); radiator(ctx, -14.8, 21.8, 4, 6.6, -0.62);
    for (const { pts } of paths) portal(ctx, pts, pts.length > 4 ? 4.4 : 3.6);
  } else if (k === 'tesseractFact') {
    // The largest works on the rock: an accelerator gallery with towers, radiators, tanks and pipe runs, and under glass in the middle a cube inside a cube.
    const ring = (): void => { if (v) { ctx.beginPath(); ctx.roundRect(-22.6, -20.6, 45.2, 41.2, 5.5); } else disc(ctx, 0, 0, 23.3); };
    ctx.save();
    standing(ctx, 1.6, 0.65, () => { ring(); ctx.strokeStyle = '#4c4f53'; ctx.lineWidth = 3.8; ctx.stroke(); });
    ring(); ctx.strokeStyle = '#d9d7d0'; ctx.lineWidth = 2.9; ctx.stroke();
    ring(); ctx.strokeStyle = '#f6f5f0'; ctx.lineWidth = 0.9; ctx.stroke();
    ring(); ctx.strokeStyle = '#34373b'; ctx.lineWidth = 3.6; ctx.setLineDash([1.5, 6.1]); ctx.stroke();
    ring(); ctx.strokeStyle = '#b08a3c'; ctx.lineWidth = 3.6; ctx.setLineDash([0.5, 7.1]); ctx.lineDashOffset = -0.5; ctx.stroke();
    ctx.restore();
    if (v) for (let i = 0; i < 7; i++) radiator(ctx, -9 + i * 3.1, -24.2, 2.5, 6.4, 0);
    else for (const s of [-1, 1]) for (let i = 0; i < 4; i++) radiator(ctx, s * (3 + i * 3.1), -25 + i * 0.75, 2.5, 6, s * 0.16);
    if (!v) for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + Math.PI / 8; pipe(ctx, [{ x: Math.cos(a) * 16.5, z: Math.sin(a) * 16.5 }, { x: Math.cos(a) * 22.8, z: Math.sin(a) * 22.8 }], 1.9); }
    for (const [sx, sz] of [[1, -1], [1, 1]] as const) {
      const cx = v ? sx * 20.4 : sx * 16.6, cz = v ? sz * 18.4 : sz * 16.6;
      pipe(ctx, [{ x: cx, z: cz }, { x: sx * 13, z: sz * 11 }], 2.6);
      dome(ctx, cx, cz, 4.4, 6, '#d8d6cf', '#9c9a94');
    }
    pipe(ctx, [{ x: -2.4, z: 25.6 }, { x: -2.4, z: 16 }], 1, C.foil); tank(ctx, -2.4, 26.2, 2.1); disc(ctx, -2.4, 26.2, 0.8); ctx.fillStyle = C.graphite; ctx.fill();
    const hallPath = v ? (): void => rrect(ctx, 0, 0, 38, 33.4, 1.2) : (): void => { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + Math.PI / 8; ctx.lineTo(Math.cos(a) * 19.8, Math.sin(a) * 19.8 * 0.9); } ctx.closePath(); };
    roof(ctx, hallPath, { plates: 3.3 });
    // On the roof: pipe runs to the heart, tanks, vents, hatches.
    for (const [x, z] of [[-16, -13.6], [16, -13.6], [16, 13.6], [-16, 13.6]] as const) pipe(ctx, [{ x: x * (v ? 1 : 0.8), z: z * (v ? 1 : 0.8) }, { x: Math.sign(x) * 9.4, z: Math.sign(z) * 9.4 }], 1.5, C.foil);
    pipe(ctx, [{ x: -17, z: -4 }, { x: -11.4, z: -4 }, { x: -11.4, z: 4 }, { x: -17, z: 4 }], 0.9);
    pipe(ctx, [{ x: 17, z: -6 }, { x: 12, z: -6 }, { x: 12, z: 6 }, { x: 17, z: 6 }], 0.9);
    for (const [x, z] of [[-13.6, -10.4], [-11, -12.2], [13.4, 11.2]] as const) tank(ctx, x * (v ? 1 : 0.86), z * (v ? 1 : 0.86), 1.5);
    for (const [x, z] of [[14, -9.6], [-14.4, 8.4], [0, -12.8], [0, 12.9]] as const) fan(ctx, x * (v ? 1 : 0.9), z * (v ? 1 : 0.92), 1.35);
    for (const z of [-14.7, 14.7]) for (let i = 0; i < 6; i++) { const x = (-12.5 + i * 5) * (v ? 1 : 0.6); if (z > 0 && x > -8 && x < 13.5) continue; ctx.fillStyle = '#2b2f36'; ctx.fillRect(x - 1, z * (v ? 1 : 0.94) - 0.6, 2, 1.2); ctx.strokeStyle = 'rgba(240,240,236,0.7)'; ctx.lineWidth = 0.18; ctx.strokeRect(x - 1, z * (v ? 1 : 0.94) - 0.6, 2, 1.2); }
    heartCube(ctx, !v);
    for (const { pts } of paths) portal(ctx, pts, pts.length > 4 ? (v ? 7.4 : 5.6) : v ? 3.9 : 1.4);
  } else if (v) {
    // Power Plant: a field of panels round the inverter house.
    panels(ctx, 0, -17.9, 34, 14.6, 5, 2); panels(ctx, 0, 21.2, 34, 8.6, 5);
    panels(ctx, -14.8, -1.4, 7.6, 12.6, 1, 2);
    roof(ctx, () => rrect(ctx, 0.6, 0, 20.2, 18.4, 0.8), { plates: 3.6, light: '#d8d6cf', dark: '#a9a7a0' });
    for (const [x, z] of [[-6.6, -6.4], [7.8, 6.4]] as const) fan(ctx, x, z, 1.6);
    pipe(ctx, [{ x: 10.6, z: 0 }, L.product], 2.2, '#3a3d41');
    portalAt(ctx, -9.8, 9.14, 0);
  } else {
    // Power Plant: a reactor under its shield, radiator wings spread round it.
    for (const a of [-Math.PI / 2, Math.PI / 2, (-5 * Math.PI) / 6, -Math.PI / 6 - 0.36]) {
      ctx.save(); ctx.rotate(a);
      const long = Math.abs(a + Math.PI / 6 + 0.36) > 0.01;
      pipe(ctx, [{ x: 9, z: 0 }, { x: long ? 25 : 15.5, z: 0 }], 1.4);
      for (const s of [-1, 1]) radiator(ctx, long ? 18.9 : 14.8, s * 3.3, long ? 12.6 : 4.6, 5.2, 0);
      ctx.restore();
    }
    for (const x of [-27.4, -20.8]) { standing(ctx, 1, 0.6, () => { rrect(ctx, x, -4.4, 5.4, 8.4, 0.6); ctx.fillStyle = '#d9d7d0'; ctx.fill(); }); }
    pipe(ctx, [{ x: -24, z: 0.8 }, { x: -9, z: 0.8 }], 1.2, C.foil);
    roof(ctx, () => disc(ctx, 0, 0, 12.4), { plates: 3, light: '#dedcd5', dark: '#b5b3ac' });
    ctx.save(); disc(ctx, 0, 0, 10.6); ctx.strokeStyle = C.hazard; ctx.lineWidth = 0.9; ctx.stroke(); ctx.strokeStyle = '#1b1c1e'; ctx.setLineDash([0.9, 0.9]); ctx.stroke(); ctx.restore();
    dome(ctx, 0, 0, 8.8, 12, '#7b8086', '#3d4146');
    disc(ctx, 0, 0, 2.6); ctx.fillStyle = '#17191c'; ctx.fill(); disc(ctx, 0, 0, 1.5); ctx.fillStyle = '#bfe8ff'; ctx.fill();
    pipe(ctx, [{ x: 9, z: 0 }, L.product], 2.2, '#3a3d41');
    portalAt(ctx, -12.2, 9.14, 0);
  }
  if (k !== 'tesseractFact') landing(ctx);

  // The symbols, painted on slabs: what goes in beside the inputs, what comes out beside the output.
  const m = L.inputs.map(s => s.material);
  if (m.length === 1) { slab(ctx, -25.6, -3.6, 11.6, 11.2); symbol(ctx, m[0]!, -25.6, -3.2, 8.2); }
  if (m.length === 2) { slab(ctx, -23.8, -3.6, 16.8, 9.6); symbol(ctx, m[0]!, -27.9, -3.4, 6.4); symbol(ctx, m[1]!, -19.8, -3.6, 6.4); }
  if (m.length === 3) { slab(ctx, -24.2, -2.9, 16.4, 14.6); symbol(ctx, m[0]!, -28, -6, 5.8); symbol(ctx, m[1]!, -20.4, -6.2, 5.8); symbol(ctx, m[2]!, -24.2, 0.7, 5.8); }
  const o = L.product;
  if (o.material) {
    slab(ctx, o.x, o.z, 14.4, 14.4);
    disc(ctx, o.x, o.z, 6.1); ctx.strokeStyle = 'rgba(44,46,49,0.6)'; ctx.lineWidth = 0.3; ctx.stroke();
    symbol(ctx, o.material, o.x, o.z, o.r * 1.38);
  } else {
    standing(ctx, 1.6, 0.6, () => { disc(ctx, o.x, o.z, o.r); ctx.fillStyle = C.graphite; ctx.fill(); });
    disc(ctx, o.x, o.z, o.r - 0.9); ctx.strokeStyle = C.hazard; ctx.lineWidth = 0.5; ctx.stroke();
    bolt(ctx, o.x - 1.4, o.z + 0.4, 12.8, { fill: POWER_YELLOW });
    plus(ctx, o.x + 4.4, o.z - 3.7, 4.4, '#f4f2ea', 1.05);
  }
  for (const b of L.bolts) powerUnit(ctx, b.x, b.z, L.boltSize);

  // Loose things on the yard, different on every variant.
  if (k !== 'tesseractFact') { rover(ctx, between(rng, -9, 9), 24.5 + rng() * 2.5, rng() * TAU); crates(ctx, v ? -14 : 14, 25.2, rng, 4); }
  else { rover(ctx, between(rng, 6, 12), 27, rng() * TAU); crates(ctx, 17, -23.4, rng, 5); }
  mast(ctx, power ? 27 : -29.5, power ? -14.5 : 16.5);
}

function mine(ctx: Ctx, p: PieceInfo, rng: () => number): void {
  const c = p.hexCentres[0]!, n = Number(p.kind.slice(-1));
  // Narrow conveyors climb out of the pit; a hopper at each exit feeds a belt-wide apron.
  for (const t of p.tracks) {
    const line = trackPath(p, t.pos), a = line[0]!, all = [{ x: c.x + (a.x - c.x) * 0.8, z: c.z + (a.z - c.z) * 0.8 }, ...line];
    const [up, apron] = cut(all, lineLength(all) - 3.5 - 8.6);
    socket(ctx, p.ports.find(q => q.pos === t.pos)!, 'link');
    conveyor(ctx, up, 1, { width: 3.5, arrows: 0 });
    for (const q of walk(up, 5.6, 1 + rng() * 4)) icon(ctx, 'ore', q.x, q.z, 2.7, { fill: GREEN.ore, stroke: '#1f3d1c', width: 0.2 }, Math.atan2(q.tz, q.tx) + Math.PI / 2 + (rng() - 0.5) * 0.6);
    conveyor(ctx, apron, 1, { arrows: 4.6 });
    const h = apron[0]!, e = apron[1]!, l = Math.hypot(e.x - h.x, e.z - h.z) || 1;
    ctx.save(); ctx.translate(h.x, h.z); ctx.rotate(Math.atan2((e.z - h.z) / l, (e.x - h.x) / l));
    standing(ctx, 0.9, 0.6, () => { ctx.beginPath(); ctx.roundRect(-1.6, -3.9, 3.4, 7.8, 0.7); ctx.fillStyle = C.hull; ctx.fill(); });
    ctx.fillStyle = '#17181a'; ctx.beginPath(); ctx.roundRect(0.5, -2.9, 1.3, 5.8, 0.3); ctx.fill();
    ctx.strokeStyle = 'rgba(70,68,63,0.8)'; ctx.lineWidth = 0.22; ctx.beginPath(); ctx.roundRect(-1.6, -3.9, 3.4, 7.8, 0.7); ctx.stroke();
    ctx.restore();
  }
  // A boom over the pit with its cab on the rim.
  ctx.save(); ctx.translate(c.x, c.z); ctx.rotate(2.2 + n * 0.9);
  standing(ctx, 1.2, 0.6, () => { ctx.fillStyle = C.hazard; ctx.fillRect(2, -1, 24, 2); });
  ctx.strokeStyle = '#2a2b2d'; ctx.lineWidth = 0.24;
  ctx.beginPath(); for (let x = 2; x < 25; x += 2) { ctx.moveTo(x, -1); ctx.lineTo(x + 1, 1); ctx.lineTo(x + 2, -1); } ctx.stroke();
  ctx.strokeRect(2, -1, 24, 2);
  standing(ctx, 1, 0.6, () => { ctx.fillStyle = C.white; ctx.beginPath(); ctx.roundRect(24.4, -2.6, 5.2, 5.2, 0.8); ctx.fill(); });
  ctx.fillStyle = C.panel; ctx.fillRect(25.4, -1.6, 3.2, 3.2);
  disc(ctx, 2, 0, 1.3); ctx.fillStyle = C.graphite; ctx.fill();
  ctx.restore();

  // The yard on the second half: two marked pads for the meeple.
  for (const s of p.mineSlots) {
    standing(ctx, 1.6, 0.5, () => { rrect(ctx, s.x, s.z, 22.4, 22.4, 3.4); ctx.fillStyle = C.graphite; ctx.fill(); });
    const g = ctx.createRadialGradient(s.x, s.z, 2, s.x, s.z, 15);
    g.addColorStop(0, '#474a4f'); g.addColorStop(1, '#34373a');
    rrect(ctx, s.x, s.z, 22.4, 22.4, 3.4); ctx.fillStyle = g; ctx.fill();
    rrect(ctx, s.x, s.z, 20.2, 20.2, 2.4); ctx.strokeStyle = 'rgba(238,236,228,0.8)'; ctx.lineWidth = 0.45; ctx.setLineDash([3.2, 1.6]); ctx.stroke(); ctx.setLineDash([]);
    if (s.what === 'resource') {
      const m = s.material!;
      icon(ctx, m, s.x, s.z + (m === 'ore' ? 0.6 : 0), 15, { fill: GREEN[m], stroke: '#f2f0e9', width: 0.55 });
      plus(ctx, s.x, s.z + (m === 'ore' ? 1.6 : 0), 6.4, m === 'sphere' ? '#f2f0e9' : '#141414', 1.3);
    } else {
      stackedSquares(ctx, s.x, s.z, s.squares!, 16.5, { fill: UPGRADE_BLUE, stroke: '#f2f0e9', width: 0.5 });
      plus(ctx, s.x + 0.13 * 16.5 * (s.squares! - 1) * 0.5, s.z + 0.13 * 16.5 * (s.squares! - 1) * 0.5, 6.2, '#141414', 1.3);
    }
  }
  // The crew's quarters, and one, two or three beacons that tell the mines apart.
  const hx = 43, hz = 24.5;
  pipe(ctx, [{ x: hx - 9, z: hz }, { x: hx + 6, z: hz }], 3.4, '#e4e2db');
  tank(ctx, hx + 6.5, hz, 3.1);
  radiator(ctx, hx - 1.5, hz - 4.2, 6, 2.6, 0);
  for (let i = 0; i < n; i++) {
    const x = 29.5 - i * 4.5, z = 24.5;
    lightPool(ctx, x, z, 4.6, 0.5);
    standing(ctx, 0.6, 0.7, () => { disc(ctx, x, z, 1.5); ctx.fillStyle = C.graphite; ctx.fill(); });
    disc(ctx, x, z, 0.95); ctx.fillStyle = '#fff3c4'; ctx.fill();
  }
  rover(ctx, 45, -20.5, 0.4); crates(ctx, 52, -19, rng, 5); panels(ctx, 40.5, -25.5, 13, 4.4, 3);
}

const design: FlatDesign = {
  type: 'flat', id: 'flat-survey', name: 'Orbital Survey', group: 'planet',
  blurb: 'Asteroid A535b88R photographed from straight above: grey-beige regolith, craters, boulders and rover tracks, with white pressure halls, tanks, radiators and steel conveyors standing on it.',
  variants: { blank: 6, plateFact: 2, sphereFact: 2, tesseractFact: 2, powerPlant: 2 },
  look: { core: '#8f887c', cutLine: 0.3, faceRoughness: 0.7, table: { color: '#15161a', roughness: 0.9 }, background: '#0b0c0f' },
  draw(ctx, p, variant, rng) {
    const seed = Math.floor(rng() * 1e6), mineP = isMine(p), built = isBuilding(p);
    const belt = p.ports.filter(q => q.role === 'belt');
    // Where craters may lie: off the sockets, the conveyors and whatever is built.
    const free = (x: number, z: number, r: number): boolean => {
      if (portDistance(p, x, z) < r * 1.3 + 6) return false;
      if (built) return Math.hypot(x, z) > 25.5 + r * 1.3;
      if (mineP) return false;
      return true;
    };
    let craters: Crater[] = [], boulders = 0.1;
    if (p.kind === 'blank') {
      const at = (_r: number, reach: number): P2 => { const a = rng() * TAU, d = rng() * reach; return { x: Math.cos(a) * d, z: Math.sin(a) * d }; };
      if (variant === 1) craters.push({ ...at(10.5, 5), r: 10.5, depth: 0.34, fresh: 0.35 });
      if (variant === 2) boulders = 0.42;
      if (variant === 3) { const a = at(6.4, 6); craters.push({ ...a, r: 6.4, depth: 0.3, fresh: 0.2 }, { x: a.x + 8.2, z: a.z + 3.4, r: 4.6, depth: 0.32, fresh: 0.3 }, { x: a.x + 13.6, z: a.z + 8.6, r: 2.9, depth: 0.3, fresh: 0.15 }); }
      if (variant === 4) { craters.push({ x: -2, z: 1, r: 14.5, depth: 0.1, fresh: 0 }); craters.push({ ...at(3.6, 8), r: 3.6, depth: 0.36, fresh: 1 }); }
      if (variant === 5) craters.push({ x: 9, z: -8, r: 7, depth: 0.3, fresh: 0.25 });
      const big = craters.slice();
      craters = craters.concat(scatter(p, rng, variant === 0 ? 12 : 8, 0.9, 3, (x, z, r) => free(x, z, r) && big.every(b => Math.hypot(b.x - x, b.z - z) > (b.r > 12 ? 0 : b.r * 1.4 + r))));
    } else if (built) craters = scatter(p, rng, 6, 0.8, 2, free);
    const yard = built ? (x: number, z: number): number => 1 - smoothstep(20, 29, Math.hypot(x * 0.9, z))
      : mineP ? (x: number, z: number): number => Math.max(1 - smoothstep(23, 31, Math.hypot(x - 34.42, z)), (1 - smoothstep(26, 31, Math.hypot(x + 34.42, z))) * 0.8) * 0.45 : undefined;
    const pit = mineP ? { x: p.hexCentres[0]!.x, z: p.hexCentres[0]!.z, benches: 3 + Number(p.kind.slice(-1)) } : undefined;
    ground(ctx, p, `survey:${p.kind}:${variant}`, regolith(p, seed, craters, { boulders, yard, pit }));

    // Rover tracks from socket to socket (on a building: into the yard), then the sockets.
    const ports = p.ports.filter(q => q.role === 'belt' || q.role === 'disabled');
    if (p.kind === 'blank') {
      const order = ports.slice();
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
      for (let i = 0; i + 1 < order.length; i += 2) wheelTracks(ctx, portCurve(order[i]!, order[i + 1]!, 15));
    } else for (const q of ports) wheelTracks(ctx, [inward(q, -3.5), inward(q, 4), inward(q, 9, (rng() - 0.5) * 3)], 0.17);
    for (const q of belt) socket(ctx, q, 'belt');

    if (p.kind === 'blank' && variant === 5) { // a survey rover left where its battery ran out
      wheelTracks(ctx, [{ x: -24, z: 12 }, { x: -14, z: 6 }, { x: -6, z: 8 }, { x: -1, z: 13 }], 0.3);
      rover(ctx, -0.2, 13.6, 0.75); mast(ctx, -9, -13);
    }
    if (built) building(ctx, p, variant, rng);
    if (mineP) mine(ctx, p, rng);
    film(ctx, p);
  },
};
export default design;
