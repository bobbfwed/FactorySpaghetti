// "Living Rock": the night side of a cracked, still-warm asteroid. Near-black basalt, worked out
// point by point; over it a net of glowing ember seams that leaves every edge at the connection
// points, so it runs on from tile to tile and gathers in the belt sockets, which are small vents.
// Whatever is built is dark iron, lit by its own skylights and furnaces. The ember is thin lines
// from deep red to pale gold, never a flat orange band, so it cannot be taken for an orange belt.

import { bolt, icon, plus, polyline, ramp, stackedSquares } from '../../lib/flat';
import { clamp, edgeFade, edgeFrame, edgeSymmetricNoise, fbm, poissonPoints, portDistance, smoothstep, worley } from '../../lib/noise';
import type { FlatDesign, Material, P2, PieceInfo, Port } from '../../lib/types';
import { GREEN, POWER_YELLOW, TAU, UPGRADE_BLUE, atPort, between, ground, inward, isBuilding, isMine, layout, lineLength, printGrain, scaleOf, stubPath, trackPath, walk } from '../_shared-A/common';

type Ctx = CanvasRenderingContext2D;

// ── The rock ─────────────────────────────────────────────────────────────────────────────────────

const lava = ramp([[0, '#140706'], [0.28, '#4d0f08'], [0.52, '#b3270f'], [0.76, '#f47a22'], [1, '#ffe7a4']]);
interface Lake { readonly x: number; readonly z: number; readonly r: number; readonly benches?: number }

function basalt(p: PieceInfo, seed: number, lakes: readonly Lake[]): (x: number, z: number, out: Float32Array) => void {
  const base = edgeSymmetricNoise(p, { size: 24, seed, edgeSeed: 5151, octaves: 4, band: 9 });
  const fine = edgeSymmetricNoise(p, { size: 2.1, seed: seed + 3, edgeSeed: 5152, octaves: 3, band: 4 });
  const sheen = edgeSymmetricNoise(p, { size: 9, seed: seed + 17, edgeSeed: 5153, octaves: 2, band: 8 });
  const plates = worley(10.5, seed + 9, 0.95), crust = worley(3.6, seed + 21, 1), glint = worley(1.6, seed + 33), wob = fbm(8, seed + 41, 3), fade = edgeFade(p, 7.5, 1.5);
  return (x, z, out) => {
    const f = fade(x, z), c = plates(x, z);
    let v = 0.082 + (base(x, z) - 0.5) * 0.085 + (fine(x, z) - 0.5) * 0.06;
    v += f * ((c.id - 0.5) * 0.05 - 0.055 * (1 - smoothstep(0, 0.06, c.f2 - c.f1)));
    const s = Math.abs(sheen(x, z) - 0.5);
    v += 0.035 * (1 - smoothstep(0, 0.035, s)); // ropes of cooled lava catching the starlight
    let r = v * 238, g = v * 244, b = v * 292;
    for (const k of lakes) {
      const d = Math.hypot(x - k.x, z - k.z) + (wob(x, z) - 0.5) * (k.benches ? 1.6 : 3.2);
      if (d > k.r + (k.benches ? 15 : 3.5)) continue;
      if (d < k.r) { // molten rock under a breaking crust
        const q = crust(x, z), gap = 1 - smoothstep(0.0, 0.3, q.f2 - q.f1), heat = 0.26 + 0.2 * q.id + gap * (0.5 + 0.3 * smoothstep(k.r, 0, d)) - 0.25 * smoothstep(k.r - 1.6, k.r, d);
        const l = lava(clamp(heat));
        r = l[0]; g = l[1]; b = l[2];
      } else if (k.benches && d < k.r + 13) { // the benches of a pit, an ember line along each step
        const bw = 13 / k.benches, q = (d - k.r) / bw, level = Math.floor(q), mm = (q - level) * bw;
        const vv = 0.05 + 0.03 * (level / k.benches) + (fine(x, z) - 0.5) * 0.05, e = Math.exp(-((mm / 0.42) ** 2)) * (0.95 - 0.5 * (level / k.benches));
        const l = lava(clamp(0.2 + e * 0.75));
        r = vv * 250 + (l[0] - 20) * e; g = vv * 232 + (l[1] - 7) * e; b = vv * 250 + (l[2] - 6) * e;
        const o = glint(x, z);
        if (o.id < 0.16 && o.f1 < 0.28) { const a = 1 - smoothstep(0.1, 0.28, o.f1); r += (146 - r) * a; g += (223 - g) * a; b += (126 - b) * a; }
      } else { const a = Math.max(0, 1 - (d - k.r - (k.benches ? 13 : 0)) / 3.5) ** 2 * 0.5; r += 150 * a; g += 26 * a; b += 8 * a; } // the glow on the rim
    }
    out[0] = r; out[1] = g; out[2] = b;
  };
}

// ── Ember ────────────────────────────────────────────────────────────────────────────────────────

/** A crack from a to b: broken at random, as points. */
function jag(a: P2, b: P2, rng: () => number, amp = 0.14, depth = 3): P2[] {
  if (depth === 0) return [a, b];
  const l = Math.hypot(b.x - a.x, b.z - a.z), k = (rng() - 0.5) * 2 * amp * l;
  const m = { x: (a.x + b.x) / 2 - ((b.z - a.z) / (l || 1)) * k, z: (a.z + b.z) / 2 + ((b.x - a.x) / (l || 1)) * k };
  return [...jag(a, m, rng, amp, depth - 1).slice(0, -1), ...jag(m, b, rng, amp, depth - 1)];
}

/** The net of seams: nodes spread over the free ground and joined to their near neighbours; every port has a stem to the edge and a seam or two into the net. */
function seams(p: PieceInfo, rng: () => number, free: (x: number, z: number) => boolean, gap = 12.5): P2[][] {
  const nodes = poissonPoints(p, rng, gap, { margin: 9, ok: free }), out: P2[][] = [];
  const clear = (a: P2, b: P2): boolean => { for (let t = 0.15; t < 0.9; t += 0.14) if (!free(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false; return true; };
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i]!, b = nodes[j]!, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, r2 = ((a.x - b.x) ** 2 + (a.z - b.z) ** 2) / 4;
    if (r2 > gap * gap * 0.9 || !clear(a, b)) continue;
    if (nodes.every((k, n) => n === i || n === j || (k.x - mx) ** 2 + (k.z - mz) ** 2 > r2 * 0.92)) out.push(jag(a, b, rng));
  }
  for (const q of p.ports) {
    if (q.role !== 'belt' && q.role !== 'disabled') continue;
    const h = q.hole, near = nodes.map(n => ({ n, d: Math.hypot(n.x - h.x, n.z - h.z) })).sort((a, b) => a.d - b.d);
    out.push([inward(q, -3.6), h]);
    near.slice(0, 2).forEach((k, i) => { if (k.d < 22 && (i === 0 || k.d < near[0]!.d * 1.45) && clear(h, k.n)) out.push(jag(h, k.n, rng, 0.11)); });
  }
  return out;
}

/** Glowing lines: a red haze, a hot body, a pale core. */
function ember(ctx: Ctx, lines: readonly (readonly P2[])[], w = 0.6, heat = 1): void {
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = 'lighter';
  ctx.shadowColor = `rgba(190,26,8,${0.75 * heat})`; ctx.shadowBlur = 1.7 * scaleOf(ctx);
  ctx.strokeStyle = `rgba(70,8,3,${0.6 * heat})`; ctx.lineWidth = w * 2.2;
  for (const l of lines) { polyline(ctx, l); ctx.stroke(); }
  ctx.restore();
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [colour, k] of (heat >= 1 ? [['#7d1509', 1.6], ['#d9441a', 0.9], ['#ffd596', 0.36]] : [['#6a1107', 1.5], ['#b92d12', 0.7]]) as [string, number][]) {
    ctx.strokeStyle = colour; ctx.lineWidth = Math.max(0.16, w * k);
    for (const l of lines) { polyline(ctx, l); ctx.stroke(); }
  }
  ctx.restore();
}

/** Light thrown on the ground: warm by default. */
function glow(ctx: Ctx, x: number, z: number, r: number, a = 0.3, rgb = '255,96,28'): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(x, z, 0, x, z, r);
  g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.5, `rgba(${rgb},${a * 0.35})`); g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); ctx.fillStyle = g; ctx.fill();
  ctx.restore();
}

/** A pool of molten rock seen from above. */
function melt(ctx: Ctx, x: number, z: number, r: number): void {
  const g = ctx.createRadialGradient(x, z, 0, x, z, r);
  g.addColorStop(0, '#fff0c2'); g.addColorStop(0.42, '#ffad48'); g.addColorStop(0.78, '#cf3712'); g.addColorStop(1, '#4f0d07');
  ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); ctx.fillStyle = g; ctx.fill();
}

// ── Iron ─────────────────────────────────────────────────────────────────────────────────────────

const M = { iron: '#2a2e39', ironLight: '#3b4152', edge: '#6d778c', deck: '#1b1d24', bed: '#0b0b0e', lit: '#ffe9ad', sign: '#e9dfc3', green: '#c9ffc0' } as const;
const disc = (ctx: Ctx, x: number, z: number, r: number): void => { ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); };

/** A piece of building: dark iron with a cool light along its edge. */
function iron(ctx: Ctx, path: () => void, fill: string = M.iron): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 2.2 * scaleOf(ctx);
  path(); ctx.fillStyle = fill; ctx.fill();
  ctx.restore();
  path(); ctx.strokeStyle = M.edge; ctx.lineWidth = 0.28; ctx.stroke();
}

/** Skylights: small lit panes, each with a little haze. */
function skylights(ctx: Ctx, at: readonly (readonly [number, number, number])[], w: number, h: number, colour: string = M.lit, haze = '255,170,60'): void {
  ctx.save();
  ctx.shadowColor = `rgba(${haze},0.95)`; ctx.shadowBlur = 1.1 * scaleOf(ctx);
  ctx.fillStyle = colour;
  for (const [x, z, turn] of at) { ctx.save(); ctx.translate(x, z); ctx.rotate(turn); ctx.fillRect(-w / 2, -h / 2, w, h); ctx.restore(); }
  ctx.restore();
}

/** A conveyor trough: black, with arrows of light running the way the material goes. */
function trough(ctx: Ctx, pts: readonly P2[], dir: 1 | -1, o: { width?: number; optional?: boolean; arrows?: boolean } = {}): void {
  const w = o.width ?? 6.6;
  ctx.save();
  ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
  polyline(ctx, pts); ctx.strokeStyle = M.edge; ctx.lineWidth = w; ctx.stroke();
  polyline(ctx, pts); ctx.strokeStyle = M.bed; ctx.lineWidth = w - 0.7; ctx.stroke();
  polyline(ctx, pts); ctx.strokeStyle = '#1d2028'; ctx.lineWidth = w - 2; ctx.setLineDash([0.4, 0.9]); ctx.stroke(); ctx.setLineDash([]);
  if (o.arrows !== false) {
    ctx.shadowColor = 'rgba(255,90,20,0.95)'; ctx.shadowBlur = 1.3 * scaleOf(ctx);
    ctx.strokeStyle = o.optional ? '#b9662c' : '#ffd58a'; ctx.lineWidth = o.optional ? 0.5 : 0.95; ctx.lineJoin = 'miter'; ctx.lineCap = 'round';
    for (const q of walk(pts, 5.2, 6.2)) {
      if (q.s > lineLength(pts) - 1.2) continue;
      ctx.save(); ctx.translate(q.x, q.z); ctx.rotate(Math.atan2(q.tz * dir, q.tx * dir));
      ctx.beginPath(); ctx.moveTo(-1.2, -1.85); ctx.lineTo(0.8, 0); ctx.lineTo(-1.2, 1.85); ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
}

/** The belt socket: a vent in the rock where the seams gather, ringed with iron. */
function vent(ctx: Ctx, q: Port): void {
  glow(ctx, q.hole.x, q.hole.z, 4.2, 0.3, '230,60,16');
  atPort(ctx, q, () => {
    disc(ctx, 4.65, 0, 2.7); ctx.fillStyle = '#0e0e11'; ctx.fill();
    disc(ctx, 4.65, 0, 2.7); ctx.strokeStyle = M.edge; ctx.lineWidth = 0.4; ctx.stroke();
    melt(ctx, 4.65, 0, 1.35);
  });
}

/** A lit sign with a symbol on it. */
function sign(ctx: Ctx, x: number, z: number, r: number): void {
  glow(ctx, x, z, r * 1.9, 0.3, '255,214,150');
  disc(ctx, x, z, r); ctx.fillStyle = '#101013'; ctx.fill();
  const g = ctx.createRadialGradient(x, z, 0, x, z, r);
  g.addColorStop(0, '#f6eed6'); g.addColorStop(0.75, M.sign); g.addColorStop(1, '#bfb08a');
  disc(ctx, x, z, r - 0.45); ctx.fillStyle = g; ctx.fill();
}
function symbol(ctx: Ctx, m: Material, x: number, z: number, size: number): void {
  icon(ctx, m, x, z, size, { fill: GREEN[m], stroke: '#0c1a0d', width: Math.max(0.28, size * 0.045) });
}

function deck(ctx: Ctx, rim: string): void {
  ctx.save();
  ctx.shadowColor = rim; ctx.shadowBlur = 1.6 * scaleOf(ctx);
  ctx.fillStyle = M.deck; ctx.fillRect(-15, -13, 30, 26);
  ctx.restore();
  ctx.fillStyle = M.deck; ctx.fillRect(-15, -13, 30, 26);
  ctx.strokeStyle = 'rgba(120,130,150,0.14)'; ctx.lineWidth = 0.2;
  ctx.beginPath(); for (let x = -10; x <= 10; x += 5) { ctx.moveTo(x, -13); ctx.lineTo(x, 13); } ctx.moveTo(-15, 0); ctx.lineTo(15, 0); ctx.stroke();
}

// ── The pieces ───────────────────────────────────────────────────────────────────────────────────

function building(ctx: Ctx, p: PieceInfo, variant: number, rng: () => number): void {
  const L = layout(p), k = p.kind, v = variant === 0;
  glow(ctx, 0, 0, 31, 0.2);
  for (const s of p.stubs) trough(ctx, stubPath(p, s, 3.5, 1.5), s.kind === 'input' ? 1 : -1, { optional: k === 'powerPlant' });
  let rim = 'rgba(255,120,40,0.9)';

  if (k === 'plateFact') {
    // A rolling mill: one long hall, one furnace, one row of skylights along each side.
    const hx = v ? 19.4 : 20.2, hz = v ? 16.6 : 16.2;
    iron(ctx, () => { ctx.beginPath(); ctx.roundRect(-hx, -hz, hx * 2, hz * 2, v ? 1.2 : 5); });
    skylights(ctx, [-11, -5.5, 0, 5.5, 11].flatMap(x => [[x, -14.8, 0], [x, 14.8, 0]] as const).filter(([x, z]) => !(z > 0 && Math.abs(x) < 6)), 3.2, 1.3);
    const cx = v ? -10.6 : 11.4, cz = -21.6;
    glow(ctx, cx, cz, 6, 0.5); iron(ctx, () => disc(ctx, cx, cz, 2.9)); melt(ctx, cx, cz, 1.6); // the stack of the furnace
    glow(ctx, -17.2, 9.14, 7, 0.55); melt(ctx, -17.2, 9.14, 2.2);
  } else if (k === 'sphereFact') {
    // A round casting house: a ring of skylights, crucibles of molten metal beside it.
    const R = 21.2;
    iron(ctx, () => disc(ctx, 0, 0, R));
    disc(ctx, 0, 0, R - 3.3); ctx.strokeStyle = 'rgba(91,100,119,0.55)'; ctx.lineWidth = 0.25; ctx.stroke();
    const n = v ? 22 : 30;
    skylights(ctx, Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU + 0.14; return [Math.cos(a) * (R - 1.7), Math.sin(a) * (R - 1.7), a + Math.PI / 2] as const; }), v ? 2.4 : 1.7, 1.2);
    for (const [x, z, r] of v ? [[19.6, 18.9, 4.6], [14, -21.6, 3.3]] as const : [[19.6, 18.9, 4.2], [14, -21.6, 3.5], [-14.4, 21.6, 3]] as const) {
      glow(ctx, x, z, r * 2.3, 0.55); iron(ctx, () => disc(ctx, x, z, r)); melt(ctx, x, z, r - 1.15);
    }
  } else if (k === 'tesseractFact') {
    // The strangest house on the rock: a ring of iron, towers at its corners, and from the hall the pale green light of the Tesseract in a four-point star.
    rim = 'rgba(150,255,150,0.9)';
    glow(ctx, 0, 0, 30, 0.16, '120,255,140');
    const star: P2[] = [];
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, r = i % 2 === 0 ? (i % 4 === 0 ? 31 : 28) : v ? 12.5 : 14; star.push({ x: Math.cos(a) * r * (i % 2 ? 1.12 : 1), z: Math.sin(a) * r }); }
    star.push(star[0]!);
    ctx.save(); ctx.lineJoin = 'miter';
    ctx.shadowColor = 'rgba(110,255,130,0.9)'; ctx.shadowBlur = 2 * scaleOf(ctx);
    polyline(ctx, star); ctx.fillStyle = '#13251a'; ctx.fill();
    polyline(ctx, star); ctx.strokeStyle = '#8df59a'; ctx.lineWidth = 0.55; ctx.stroke();
    ctx.restore();
    polyline(ctx, star); ctx.strokeStyle = '#e9ffe4'; ctx.lineWidth = 0.2; ctx.stroke();
    const ringPath = (): void => { if (v) { ctx.beginPath(); ctx.roundRect(-22, -20, 44, 40, 5.5); } else disc(ctx, 0, 0, 22.8); };
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 1.5 * scaleOf(ctx);
    ringPath(); ctx.strokeStyle = M.ironLight; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
    ringPath(); ctx.strokeStyle = M.edge; ctx.lineWidth = 3.3; ctx.setLineDash([0.3, 3.2]); ctx.stroke(); ctx.setLineDash([]);
    ctx.save(); ctx.shadowColor = 'rgba(120,255,140,0.95)'; ctx.shadowBlur = 0.9 * scaleOf(ctx);
    ringPath(); ctx.strokeStyle = M.green; ctx.lineWidth = 0.9; ctx.setLineDash([1.1, 2.4]); ctx.stroke(); ctx.restore();
    for (const [sx, sz] of [[1, -1], [1, 1]] as const) {
      const cx = v ? sx * 19.9 : sx * 16.1, cz = v ? sz * 17.9 : sz * 16.1;
      glow(ctx, cx, cz, 8, 0.4, '120,255,140'); iron(ctx, () => disc(ctx, cx, cz, 4)); iron(ctx, () => disc(ctx, cx, cz, 2.6), M.ironLight);
      ctx.save(); ctx.shadowColor = 'rgba(120,255,140,1)'; ctx.shadowBlur = 1.4 * scaleOf(ctx); icon(ctx, 'tesseract', cx, cz, 4.2, { fill: '#dcffd6' }); ctx.restore();
    }
    iron(ctx, () => { ctx.beginPath(); ctx.rect(-18, -16, 36, 32); });
    skylights(ctx, [-12.5, -7.5, -2.5, 2.5, 7.5, 12.5].flatMap(x => [[x, -14.6, 0], [x, 14.6, 0]] as const).filter(([x, z]) => !(z > 0 && x > -8 && x < 13.5)), 2.6, 1.1, M.green, '110,255,130');
    skylights(ctx, [-8, -2.7, 2.7, 8].flatMap(z => [[16.6, z, 0]] as const), 1.1, 2.6, M.green, '110,255,130');
  } else {
    // Power Plant: a well sunk into the hot rock. A ring of bright magma between cooling fins.
    const R = 20.4;
    glow(ctx, 0, 0, 33, 0.3);
    iron(ctx, () => disc(ctx, 0, 0, R + 2.6));
    ctx.save();
    ctx.shadowColor = 'rgba(255,90,20,0.95)'; ctx.shadowBlur = 2.2 * scaleOf(ctx);
    disc(ctx, 0, 0, R); ctx.strokeStyle = '#d23a14'; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.restore();
    disc(ctx, 0, 0, R); ctx.strokeStyle = '#ff9a3a'; ctx.lineWidth = 2; ctx.stroke();
    disc(ctx, 0, 0, R); ctx.strokeStyle = '#fff0c0'; ctx.lineWidth = 0.75; ctx.stroke();
    const n = v ? 18 : 28;
    ctx.strokeStyle = M.iron; ctx.lineWidth = v ? 2.3 : 1.5; ctx.lineCap = 'butt';
    ctx.beginPath(); for (let i = 0; i < n; i++) { const a = (i / n) * TAU + 0.1; ctx.moveTo(Math.cos(a) * (R - 2.6), Math.sin(a) * (R - 2.6)); ctx.lineTo(Math.cos(a) * (R + 2.6), Math.sin(a) * (R + 2.6)); } ctx.stroke();
    ctx.strokeStyle = M.edge; ctx.lineWidth = 0.25;
    ctx.beginPath(); for (let i = 0; i < n; i++) { const a = (i / n) * TAU + 0.1 - (v ? 0.058 : 0.04); ctx.moveTo(Math.cos(a) * (R - 2.6), Math.sin(a) * (R - 2.6)); ctx.lineTo(Math.cos(a) * (R + 2.6), Math.sin(a) * (R + 2.6)); } ctx.stroke();
    iron(ctx, () => disc(ctx, 0, 0, R - 2.4));
  }
  deck(ctx, rim);
  ctx.strokeStyle = k === 'tesseractFact' ? '#a8f5ae' : '#ff9d47'; ctx.lineWidth = 0.32; ctx.strokeRect(-15, -13, 30, 26);

  for (const s of L.inputs) { sign(ctx, s.x, s.z, s.r); symbol(ctx, s.material, s.x, s.z + (s.material === 'ore' ? s.r * 0.08 : 0), s.r * 1.48); }
  const o = L.product;
  if (o.material) { sign(ctx, o.x, o.z, o.r); disc(ctx, o.x, o.z, o.r - 1.25); ctx.strokeStyle = 'rgba(60,40,20,0.55)'; ctx.lineWidth = 0.3; ctx.stroke(); symbol(ctx, o.material, o.x, o.z, o.r * 1.42); }
  else {
    glow(ctx, o.x, o.z, o.r * 1.8, 0.4, '255,210,60');
    iron(ctx, () => disc(ctx, o.x, o.z, o.r), '#15161b');
    ctx.save(); ctx.shadowColor = 'rgba(255,200,40,0.95)'; ctx.shadowBlur = 1.8 * scaleOf(ctx);
    bolt(ctx, o.x - 1.3, o.z + 0.4, 12.8, { fill: POWER_YELLOW }); plus(ctx, o.x + 4.3, o.z - 3.7, 4.4, '#fff3c8', 1.05);
    ctx.restore();
  }
  for (const b of L.bolts) {
    iron(ctx, () => { ctx.beginPath(); ctx.roundRect(b.x - 3.25, b.z - 4.6, 6.5, 9.2, 1.1); }, '#15161b');
    ctx.save(); ctx.shadowColor = 'rgba(255,200,40,0.95)'; ctx.shadowBlur = 1.3 * scaleOf(ctx); bolt(ctx, b.x, b.z, L.boltSize, { fill: POWER_YELLOW }); ctx.restore();
  }
  // A few sparks.
  for (let i = 0; i < 9; i++) { const a = rng() * TAU, d = between(rng, 23, 27.5); ctx.fillStyle = rng() < 0.5 ? '#ffd58a' : '#ff7a2a'; disc(ctx, Math.cos(a) * d, Math.sin(a) * d * 0.9, between(rng, 0.12, 0.26)); ctx.fill(); }
}

function mine(ctx: Ctx, p: PieceInfo, rng: () => number): void {
  const c = p.hexCentres[0]!, n = Number(p.kind.slice(-1));
  // Troughs climb out of the pit; the ore on them shines pale green in the light of the lake.
  for (const t of p.tracks) {
    const line = trackPath(p, t.pos), a = line[0]!, pts = [{ x: c.x + (a.x - c.x) * 0.72, z: c.z + (a.z - c.z) * 0.72 }, ...line], total = lineLength(pts);
    trough(ctx, pts, 1, { width: 4.6, arrows: false });
    ctx.save(); ctx.shadowColor = 'rgba(140,255,150,0.9)'; ctx.shadowBlur = 0.9 * scaleOf(ctx);
    for (const q of walk(pts, 5.6, 1.2 + rng() * 3.5)) if (q.s < total - 8) icon(ctx, 'ore', q.x, q.z, 2.9, { fill: GREEN.ore }, Math.atan2(q.tz, q.tx) + Math.PI / 2 + (rng() - 0.5) * 0.5);
    ctx.restore();
    trough(ctx, pts.slice(-3), 1, { arrows: false });
    ctx.save(); ctx.shadowColor = 'rgba(255,90,20,0.95)'; ctx.shadowBlur = 1.3 * scaleOf(ctx); ctx.strokeStyle = '#ffd58a'; ctx.lineWidth = 0.95; ctx.lineCap = 'round';
    const e = pts[pts.length - 2]!, b = pts[pts.length - 3]!, l = Math.hypot(e.x - b.x, e.z - b.z) || 1;
    ctx.translate(e.x - ((e.x - b.x) / l) * 3.4, e.z - ((e.z - b.z) / l) * 3.4); ctx.rotate(Math.atan2(e.z - b.z, e.x - b.x));
    ctx.beginPath(); ctx.moveTo(-1.2, -1.85); ctx.lineTo(0.8, 0); ctx.lineTo(-1.2, 1.85); ctx.stroke();
    ctx.restore();
  }
  glow(ctx, c.x, c.z, 20, 0.28);
  // Two lit signs for the meeple, and one, two or three fires that tell the mines apart.
  for (const s of p.mineSlots) {
    sign(ctx, s.x, s.z, 11.2);
    disc(ctx, s.x, s.z, 9.6); ctx.strokeStyle = 'rgba(70,45,20,0.5)'; ctx.lineWidth = 0.35; ctx.stroke();
    if (s.what === 'resource') {
      const m = s.material!;
      icon(ctx, m, s.x, s.z + (m === 'ore' ? 0.7 : 0), 13.2, { fill: GREEN[m], stroke: '#0c1a0d', width: 0.5 });
      plus(ctx, s.x, s.z + (m === 'ore' ? 1.6 : 0), 5.8, m === 'sphere' ? '#f6eed6' : '#141414', 1.25);
    } else {
      const q = s.squares!, off = 0.13 * 14.4 * (q - 1) * 0.5;
      stackedSquares(ctx, s.x, s.z, q, 14.4, { fill: UPGRADE_BLUE, stroke: '#f6eed6', width: 0.5 });
      plus(ctx, s.x + off, s.z + off, 5.6, '#141414', 1.2);
    }
  }
  const first = p.kind === 'mine-1', fx = first ? 41 : 34.4, fz = first ? -22 : 22;
  for (let i = 0; i < n; i++) { const x = fx + (i - (n - 1) / 2) * 6.4; glow(ctx, x, fz, 5.5, 0.6); iron(ctx, () => disc(ctx, x, fz, 2.2)); melt(ctx, x, fz, 1.45); }
}

const design: FlatDesign = {
  type: 'flat', id: 'flat-magma', name: 'Living Rock', group: 'planet',
  blurb: 'The night side of a still-warm asteroid: near-black basalt with glowing ember seams that run on from tile to tile and gather in the belt sockets; iron buildings lit by their own skylights and furnaces, a lake of molten rock at the bottom of every mine.',
  variants: { blank: 5, plateFact: 2, sphereFact: 2, tesseractFact: 2, powerPlant: 2 },
  look: { core: '#1b191b', cutLine: 0.15, faceRoughness: 0.55, table: { color: '#09090b', roughness: 0.85 }, background: '#050506' },
  draw(ctx, p, variant, rng) {
    const seed = Math.floor(rng() * 1e6), built = isBuilding(p), mineP = isMine(p), c0 = p.hexCentres[0]!;
    const lakes: Lake[] = [];
    let free: (x: number, z: number) => boolean = () => true, pool: P2 | null = null;
    if (mineP) {
      lakes.push({ x: c0.x, z: c0.z, r: 10.4, benches: 2 + Number(p.kind.slice(-1)) });
      const tracks = p.tracks.filter(t => t.points.length > 2).flatMap(t => t.points);
      free = (x, z) => Math.hypot(x - c0.x, z - c0.z) > 27 && p.mineSlots.every(s => Math.hypot(x - s.x, z - s.z) > 14) && tracks.every(t => Math.hypot(x - t.x, z - t.z) > 5.5);
    } else if (built) free = (x, z) => Math.hypot(x * 0.93, z) > 24.5 && p.stubs.every(s => Math.hypot(x - s.material.x, z - s.material.z) > 8);
    else if (variant === 1 || variant === 3) {
      const a = rng() * TAU, d = between(rng, 0, 7);
      pool = { x: Math.cos(a) * d, z: Math.sin(a) * d };
      lakes.push({ ...pool, r: variant === 1 ? 6.2 : 3.4 });
      const q = pool, r = variant === 1 ? 10.5 : 7;
      free = (x, z) => Math.hypot(x - q.x, z - q.z) > r;
    }
    ground(ctx, p, `magma:${p.kind}:${variant}`, basalt(p, seed, lakes));

    const net = seams(p, rng, free, built ? 11.5 : mineP ? 14 : 16.5);
    if (pool) { // seams run into the pool
      const q = pool, r = variant === 1 ? 6.2 : 3.4;
      for (let i = 0; i < (variant === 1 ? 5 : 3); i++) { const a = (i / (variant === 1 ? 5 : 3)) * TAU + rng(), far = { x: q.x + Math.cos(a) * (r + between(rng, 6, 9)), z: q.z + Math.sin(a) * (r + between(rng, 6, 9)) }; if (edgeFrame(p, far.x, far.z).d > 8) net.push(jag({ x: q.x + Math.cos(a) * (r - 0.4), z: q.z + Math.sin(a) * (r - 0.4) }, far, rng)); }
    }
    ember(ctx, net.filter((_, i) => i % 3 !== 0), 0.42, 0.7);
    ember(ctx, net.filter((_, i) => i % 3 === 0), 0.62);
    if (p.kind === 'blank' && (variant === 2 || variant === 4)) { // small vents steaming in the cold, or shards of rock that catch the starlight
      for (const q of poissonPoints(p, rng, 9, { margin: 10, ok: (x, z) => portDistance(p, x, z) > 9, max: variant === 2 ? 7 : 5 })) {
        if (variant === 2) { glow(ctx, q.x, q.z, 3.4, 0.5); melt(ctx, q.x, q.z, between(rng, 0.45, 0.95)); }
        else {
          const a = rng() * TAU, r = between(rng, 1.6, 3);
          const pt = (k: number, s = 1): [number, number] => [q.x + Math.cos(a + k) * r * s, q.z + Math.sin(a + k) * r * s];
          for (const [tri, fill] of [[[pt(0), pt(2.1, 0.8), pt(4.2, 0.9)], '#3a4152'], [[pt(0), pt(2.1, 0.8), [q.x, q.z] as [number, number]], '#59627a'], [[pt(2.1, 0.8), pt(4.2, 0.9), [q.x, q.z] as [number, number]], '#252a36']] as const) {
            ctx.beginPath(); tri.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
          }
        }
      }
    }
    for (const q of p.ports) if (q.role === 'belt') vent(ctx, q);
    if (built) building(ctx, p, variant, rng);
    if (mineP) mine(ctx, p, rng);
    printGrain(ctx, p, 0.35, 12.5, 40);
  },
};
export default design;
