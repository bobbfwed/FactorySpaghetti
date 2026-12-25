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
let grainTile: HTMLCanvasElement | null = null;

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
    ctx.strokeStyle = 'rgba(120,140,170,0.42)'; ctx.lineWidth = 0.13;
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

function hazardBorder(ctx: Ctx, hx: number, hz: number, w: number): void {
  ctx.save();
  ctx.beginPath(); ctx.rect(-hx - w, -hz - w, (hx + w) * 2, (hz + w) * 2); ctx.rect(-hx, -hz, hx * 2, hz * 2);
  ctx.clip('evenodd');
  ctx.fillStyle = C.hazard; ctx.fillRect(-hx - w, -hz - w, (hx + w) * 2, (hz + w) * 2);
  ctx.strokeStyle = '#1b1c1e'; ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let a = -hx - hz - 4; a < hx + hz + 4; a += 2.2) { ctx.moveTo(a - 30, -30); ctx.lineTo(a + 30, 30); }
  ctx.stroke();
  ctx.restore();
}

/** The module deck: calm, dark, marked at its corners. */
function deck(ctx: Ctx): void {
  hazardBorder(ctx, 15, 13, 1.25);
  const g = ctx.createLinearGradient(0, -13, 0, 13);
  g.addColorStop(0, '#42464a'); g.addColorStop(0.5, '#3b3e42'); g.addColorStop(1, '#42464a');
  ctx.fillStyle = g; ctx.fillRect(-15, -13, 30, 26);
  ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 0.18;
  ctx.beginPath();
  for (let x = -10; x <= 10; x += 5) { ctx.moveTo(x, -13); ctx.lineTo(x, 13); }
  for (let z = -8.67; z <= 9; z += 4.33) { ctx.moveTo(-15, z); ctx.lineTo(15, z); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(238,236,228,0.8)'; ctx.lineWidth = 0.42; ctx.lineCap = 'butt';
  ctx.beginPath();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { ctx.moveTo(sx * 13.6, sz * 8.6); ctx.lineTo(sx * 13.6, sz * 11.6); ctx.lineTo(sx * 10.6, sz * 11.6); }
  ctx.stroke();
}

/** The roof of the main hall, a little larger than the deck that lies on it. */
function hall(ctx: Ctx, path: () => void, ribs: number): void {
  standing(ctx, 3.2, 0.7, () => { path(); ctx.fillStyle = C.hullShade; ctx.fill(); });
  const g = ctx.createRadialGradient(0, 0, 12, 0, 0, 24);
  g.addColorStop(0, '#ecebe5'); g.addColorStop(1, '#c6c4bd');
  path(); ctx.fillStyle = g; ctx.fill();
  ctx.save(); path(); ctx.clip();
  ctx.strokeStyle = 'rgba(96,94,88,0.38)'; ctx.lineWidth = 0.2;
  ctx.beginPath();
  for (let i = 0; i <= ribs; i++) { const x = -24 + (48 * i) / ribs; ctx.moveTo(x, -22); ctx.lineTo(x, 22); }
  ctx.stroke();
  ctx.restore();
  path(); ctx.strokeStyle = 'rgba(70,68,63,0.75)'; ctx.lineWidth = 0.3; ctx.stroke();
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
    ctx.strokeStyle = 'rgba(40,38,35,0.6)'; ctx.lineWidth = 0.12; ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  }
}

function mast(ctx: Ctx, x: number, z: number): void {
  ctx.strokeStyle = 'rgba(40,38,36,0.55)'; ctx.lineWidth = 0.12;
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

// ── The pieces ───────────────────────────────────────────────────────────────────────────────────

function building(ctx: Ctx, p: PieceInfo, variant: number, rng: () => number): void {
  const L = layout(p), k = p.kind, power = k === 'powerPlant';
  // Ducts between the bins, the silo and the hall.
  for (const s of L.inputs) pipe(ctx, [s, { x: -15, z: s.z + 2.2 }], 2.6);
  if (!power) pipe(ctx, [L.product, { x: 15, z: L.product.z + 2 }], 3.2);
  // The conveyors of the inputs and the output.
  const paths = p.stubs.map(s => ({ s, pts: stubPath(p, s, 3.5, 1.5) }));
  for (const { s, pts } of paths) { socket(ctx, p.ports.find(q => q.pos === s.pos)!, 'link'); conveyor(ctx, pts, s.kind === 'input' ? 1 : -1, { optional: power }); }
  let mouth = 3.4;

  if (k === 'plateFact') {
    // One plain hall.
    if (variant === 0) {
      tank(ctx, -11.2, -21.4, 3.2);
      pipe(ctx, [{ x: -11.2, z: -21.4 }, { x: -11.2, z: -15 }], 1.3);
      radiator(ctx, 16.6, 22.2, 7.5, 4.2, 0.52);
    } else {
      radiator(ctx, -11.5, -21, 8.5, 4.2, 0);
      tank(ctx, 15.8, 22.4, 3);
      pipe(ctx, [{ x: 15.8, z: 22.4 }, { x: 13, z: 15 }], 1.3);
    }
    hall(ctx, variant === 0 ? (): void => rrect(ctx, 0, 0, 39, 33.4, 2) : (): void => rrect(ctx, 0, 0, 40.5, 32.6, 9), variant === 0 ? 8 : 12);
  } else if (k === 'sphereFact') {
    // A round drum with its pressure spheres.
    const R = 21.3;
    pipe(ctx, [{ x: 20.4, z: 19.6 }, { x: 13, z: 13 }], 1.9);
    pipe(ctx, [{ x: 14.4, z: -22.2 }, { x: 9, z: -14 }], 1.6);
    hall(ctx, () => disc(ctx, 0, 0, R), 0);
    ctx.strokeStyle = 'rgba(96,94,88,0.4)'; ctx.lineWidth = 0.2;
    for (const r of [R - 1.5, R - 4.6]) { disc(ctx, 0, 0, r); ctx.stroke(); }
    ctx.beginPath();
    for (let i = 0; i < (variant === 0 ? 16 : 24); i++) { const a = (i / (variant === 0 ? 16 : 24)) * TAU + 0.2; ctx.moveTo(Math.cos(a) * 14, Math.sin(a) * 14); ctx.lineTo(Math.cos(a) * (R - 1.5), Math.sin(a) * (R - 1.5)); }
    ctx.stroke();
    tank(ctx, 20.4, 19.6, 4.9);
    disc(ctx, 20.4, 19.6, 2.7); ctx.strokeStyle = 'rgba(90,88,84,0.5)'; ctx.lineWidth = 0.2; ctx.stroke();
    tank(ctx, 14.4, -22.2, 3.5);
    if (variant === 1) { tank(ctx, -14.6, 22.4, 3.3); pipe(ctx, [{ x: -14.6, z: 22.4 }, { x: -11, z: 15 }], 1.2); }
    else radiator(ctx, -14.6, 22, 4, 7, -0.62);
    mouth = 6.6;
  } else if (k === 'tesseractFact') {
    // A cube within a cube, seen from above: the hall, an accelerator gallery round it, struts between their corners.
    const ring = (): void => { if (variant === 0) { ctx.beginPath(); ctx.roundRect(-22.3, -20.3, 44.6, 40.6, 5); } else disc(ctx, 0, 0, 23.2); };
    ctx.save();
    standing(ctx, 1.6, 0.65, () => { ring(); ctx.strokeStyle = '#4c4f53'; ctx.lineWidth = 3.6; ctx.stroke(); });
    ring(); ctx.strokeStyle = '#d9d7d0'; ctx.lineWidth = 2.7; ctx.stroke();
    ring(); ctx.strokeStyle = '#f6f5f0'; ctx.lineWidth = 0.8; ctx.stroke();
    ring(); ctx.strokeStyle = '#34373b'; ctx.lineWidth = 3.4; ctx.setLineDash([1.5, 6.1]); ctx.stroke();
    ring(); ctx.strokeStyle = '#b08a3c'; ctx.lineWidth = 3.4; ctx.setLineDash([0.5, 7.1]); ctx.lineDashOffset = -0.5; ctx.stroke();
    ctx.restore();
    for (const [sx, sz] of [[1, -1], [1, 1]] as const) {
      const cx = variant === 0 ? sx * 20.2 : sx * 16.4, cz = variant === 0 ? sz * 18.2 : sz * 16.4;
      pipe(ctx, [{ x: cx, z: cz }, { x: sx * 14, z: sz * 12 }], 2.4);
      tank(ctx, cx, cz, 4.1, '#d8d6cf', '#9c9a94');
      disc(ctx, cx, cz, 1.7); ctx.fillStyle = C.graphite; ctx.fill();
      disc(ctx, cx, cz, 0.7); ctx.fillStyle = '#9fd9ff'; ctx.fill();
    }
    for (let i = 0; i < 6; i++) radiator(ctx, -7.4 + i * 3.4, -22.4, 2.7, 7.2, 0);
    pipe(ctx, [{ x: -9, z: -17.6 }, { x: 11.5, z: -17.6 }], 1.2, C.foil);
    hall(ctx, () => rrect(ctx, 0, 0, 37, 33, 1.4), 16);
    ctx.strokeStyle = '#b08a3c'; ctx.lineWidth = 0.55; ctx.strokeRect(-17.45, -15.45, 34.9, 30.9);
    mouth = 3.6;
  } else {
    // Power Plant: fields of dark panels round the deck, a battery bank by the input.
    if (variant === 0) { panels(ctx, 0, -20.6, 33, 9.6, 5); panels(ctx, 0, 20.6, 33, 9.6, 5); }
    else { panels(ctx, 0, -20.6, 34, 9.8, 2, 3); panels(ctx, 0, 20.6, 34, 9.8, 2, 3); }
    for (const x of [-27.6, -20.6]) {
      standing(ctx, 1, 0.6, () => { rrect(ctx, x, -4.6, 5.6, 8.6, 0.6); ctx.fillStyle = '#d9d7d0'; ctx.fill(); });
      ctx.strokeStyle = 'rgba(80,78,74,0.7)'; ctx.lineWidth = 0.18;
      ctx.beginPath(); for (let z = -7.6; z < -1; z += 1) { ctx.moveTo(x - 2.2, z); ctx.lineTo(x + 2.2, z); } ctx.stroke();
    }
    pipe(ctx, [{ x: -24, z: 0.6 }, { x: -15, z: 0.6 }], 1.2, C.foil);
    pipe(ctx, [{ x: 15, z: 0 }, L.product], 2.2, '#3a3d41');
    standing(ctx, 2.6, 0.65, () => { rrect(ctx, 0, 0, 34.6, 30.6, 1.2); ctx.fillStyle = '#6d7074'; ctx.fill(); });
    mouth = 0.4;
  }
  for (const { pts } of paths) portal(ctx, pts, pts.length > 4 && k !== 'sphereFact' ? 0.2 : pts.length > 4 ? 4.6 : mouth);
  deck(ctx);

  // The symbols: what goes in, what comes out, what it costs.
  for (const s of L.inputs) {
    tank(ctx, s.x, s.z, s.r, '#efeee8', '#c9c7c0');
    symbol(ctx, s.material, s.x, s.z + (s.material === 'ore' ? s.r * 0.08 : 0), s.r * 1.56);
  }
  const o = L.product;
  if (o.material) {
    tank(ctx, o.x, o.z, o.r, '#f1f0ea', '#cfcdc6');
    disc(ctx, o.x, o.z, o.r - 0.75); ctx.strokeStyle = 'rgba(40,44,40,0.5)'; ctx.lineWidth = 0.28; ctx.stroke();
    symbol(ctx, o.material, o.x, o.z, o.r * 1.5);
  } else {
    standing(ctx, 1.6, 0.6, () => { disc(ctx, o.x, o.z, o.r); ctx.fillStyle = C.graphite; ctx.fill(); });
    disc(ctx, o.x, o.z, o.r - 0.9); ctx.strokeStyle = C.hazard; ctx.lineWidth = 0.5; ctx.stroke();
    bolt(ctx, o.x - 1.4, o.z + 0.4, 13.5, { fill: POWER_YELLOW });
    plus(ctx, o.x + 4.6, o.z - 3.9, 4.6, '#f4f2ea', 1.05);
  }
  for (const b of L.bolts) powerUnit(ctx, b.x, b.z, L.boltSize);

  // Loose things on the yard, different on every variant.
  if (k !== 'tesseractFact') { rover(ctx, between(rng, -9, 9), 24.5 + rng() * 2.5, rng() * TAU); crates(ctx, variant === 0 ? -14 : 14, 25.2, rng, 4); }
  else { rover(ctx, between(rng, -2, 8), 27.5, rng() * TAU); crates(ctx, 17, -23, rng, 5); }
  mast(ctx, k === 'powerPlant' ? 27 : -29.5, k === 'powerPlant' ? -14.5 : 16.5);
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
