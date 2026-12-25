// "Living Rock": the night side of a cracked, still-warm asteroid. Near-black basalt, worked out
// point by point; over it a net of glowing ember seams that leaves every edge at the connection
// points, so it runs on from tile to tile and gathers in the belt sockets, which are small vents.
// Whatever is built is dark iron, lit by its own skylights and furnaces. The ember is thin lines
// from deep red to pale gold, never a flat orange band, so it cannot be taken for an orange belt.

import { bolt, css, icon, plus, polyline, ramp, stackedSquares } from '../../lib/flat';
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
const IRON = '#3a4152', IRON_HI = '#515b72', RIM = '#9aa7c0';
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

function works(ctx: Ctx, path: () => void, fill: string = IRON): void {
  // A hall or a tower: iron that stands clear of the ground, a cold light along its rim.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 2.6 * scaleOf(ctx);
  path(); ctx.fillStyle = fill; ctx.fill();
  ctx.restore();
  path(); ctx.strokeStyle = RIM; ctx.lineWidth = 0.36; ctx.stroke();
}

function fire(ctx: Ctx, x: number, z: number, r: number, hot = 1): void {
  const g = ctx.createRadialGradient(x, z, 0, x, z, r);
  g.addColorStop(0, hot >= 1 ? '#fff0c2' : '#ffc46a'); g.addColorStop(0.4, '#ffa13e'); g.addColorStop(0.75, '#cf3712'); g.addColorStop(1, '#5a1008');
  ctx.fillStyle = g; ctx.fillRect(x - r, z - r, r * 2, r * 2);
}

function grate(ctx: Ctx, path: () => void, paint: () => void, bars: 'x' | 'z' | 'grid' | 'ring' | 'none', gap = 1.8, cx = 0, cz = 0, rgb = '255,96,24'): void {
  // An opening in a roof: the fire below, seen through the bars.
  ctx.save(); ctx.shadowColor = `rgba(${rgb},0.95)`; ctx.shadowBlur = 2.4 * scaleOf(ctx); path(); ctx.fillStyle = '#120806'; ctx.fill(); ctx.restore();
  ctx.save(); path(); ctx.clip();
  paint();
  ctx.strokeStyle = '#14161c'; ctx.lineWidth = 0.55; ctx.beginPath();
  if (bars === 'x' || bars === 'grid') for (let x = cx - 40; x < cx + 40; x += gap) { ctx.moveTo(x, cz - 40); ctx.lineTo(x, cz + 40); }
  if (bars === 'z' || bars === 'grid') for (let z = cz - 40; z < cz + 40; z += gap) { ctx.moveTo(cx - 40, z); ctx.lineTo(cx + 40, z); }
  if (bars === 'ring') { for (let r = gap; r < 30; r += gap) { ctx.moveTo(cx + r, cz); ctx.arc(cx, cz, r, 0, TAU); } for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI; ctx.moveTo(cx - Math.cos(a) * 30, cz - Math.sin(a) * 30); ctx.lineTo(cx + Math.cos(a) * 30, cz + Math.sin(a) * 30); } }
  ctx.stroke();
  ctx.restore();
  path(); ctx.strokeStyle = '#7d879c'; ctx.lineWidth = 0.3; ctx.stroke();
}

function furnace(ctx: Ctx, x: number, z: number, r: number, open = 0.58): void {
  // A round furnace seen from above: its mouth glows.
  glow(ctx, x, z, r * 2, 0.42);
  works(ctx, () => disc(ctx, x, z, r));
  grate(ctx, () => disc(ctx, x, z, r * open), () => fire(ctx, x, z, r * open), r > 5 ? 'ring' : 'none', 1.9, x, z);
}

function lightbox(ctx: Ctx, x: number, z: number, w: number, h: number, r = 2): void {
  glow(ctx, x, z, Math.max(w, h) * 1.05, 0.28, '255,214,150');
  ctx.beginPath(); ctx.roundRect(x - w / 2, z - h / 2, w, h, r); ctx.fillStyle = '#101013'; ctx.fill();
  const g = ctx.createRadialGradient(x, z, 0, x, z, Math.max(w, h) * 0.7);
  g.addColorStop(0, '#f6eed6'); g.addColorStop(0.7, M.sign); g.addColorStop(1, '#c4b58e');
  ctx.beginPath(); ctx.roundRect(x - w / 2 + 0.45, z - h / 2 + 0.45, w - 0.9, h - 0.9, Math.max(0.2, r - 0.45)); ctx.fillStyle = g; ctx.fill();
}

function ticks(ctx: Ctx, colour: string): void {
  // Where a Control Module sets down: four corner marks.
  ctx.save(); ctx.strokeStyle = colour; ctx.lineWidth = 0.45; ctx.lineCap = 'butt'; ctx.beginPath();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { ctx.moveTo(sx * 8.5, sz * 5.6); ctx.lineTo(sx * 8.5, sz * 8.5); ctx.lineTo(sx * 5.6, sz * 8.5); }
  ctx.stroke(); ctx.restore();
}

function heart(ctx: Ctx, turned: boolean): void {
  // The Tesseract's own light: a cube within a cube, drawn in pale green over the pit where it is made.
  grate(ctx, () => { ctx.beginPath(); ctx.rect(-9.6, -9.6, 19.2, 19.2); }, () => {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 13); g.addColorStop(0, '#2f8a44'); g.addColorStop(0.5, '#124a24'); g.addColorStop(1, '#06180c');
    ctx.fillStyle = g; ctx.fillRect(-10, -10, 20, 20);
  }, 'none', 2, 0, 0, '110,255,130');
  const q = turned ? 5.4 : 3.9, inner: [number, number][] = turned ? [[0, -q], [q, 0], [0, q], [-q, 0]] : [[-q, -q], [q, -q], [q, q], [-q, q]], outer: [number, number][] = [[-8.5, -8.5], [8.5, -8.5], [8.5, 8.5], [-8.5, 8.5]];
  ctx.save(); ctx.shadowColor = 'rgba(120,255,140,1)'; ctx.shadowBlur = 1.5 * scaleOf(ctx); ctx.lineJoin = 'miter';
  ctx.beginPath(); inner.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.closePath(); ctx.fillStyle = '#7fe58d'; ctx.fill();
  ctx.strokeStyle = '#c9ffc8'; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.rect(-8.5, -8.5, 17, 17);
  outer.forEach(([x, z], i) => { ctx.moveTo(x, z); ctx.lineTo(inner[i]![0], inner[i]![1]); if (turned) { ctx.moveTo(x, z); ctx.lineTo(inner[(i + 3) % 4]![0], inner[(i + 3) % 4]![1]); } });
  ctx.stroke();
  ctx.beginPath(); inner.forEach(([x, z], i) => (i ? ctx.lineTo(x * 0.42, z * 0.42) : ctx.moveTo(x * 0.42, z * 0.42))); ctx.closePath(); ctx.fillStyle = '#f2fff0'; ctx.fill();
  ctx.restore();
}

// ── The pieces ───────────────────────────────────────────────────────────────────────────────────

function building(ctx: Ctx, p: PieceInfo, variant: number, rng: () => number): void {
  const L = layout(p), k = p.kind, v = variant === 0, green = '110,255,130';
  glow(ctx, 0, 0, 32, k === 'tesseractFact' ? 0.1 : 0.2);
  if (k === 'tesseractFact') glow(ctx, 0, 0, 31, 0.2, green);
  if (k === 'powerPlant' && !v) { // the fissure the plant stands astride
    const crack = jag({ x: -21.5, z: -15.5 }, { x: 21, z: 13.5 }, rng, 0.07, 4);
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(255,80,16,0.95)'; ctx.shadowBlur = 3 * scaleOf(ctx);
    for (const [c, w] of [['#5a0f08', 6.4], ['#cf3712', 4.6], ['#ffa13e', 2.8], ['#fff0c2', 1.1]] as const) { polyline(ctx, crack); ctx.strokeStyle = c; ctx.lineWidth = w; ctx.stroke(); ctx.shadowBlur = 0; }
    ctx.restore();
  }
  for (const s of p.stubs) trough(ctx, stubPath(p, s, 3.5, 1.5), s.kind === 'input' ? 1 : -1, { optional: k === 'powerPlant' });

  if (k === 'plateFact' && v) {
    // A rolling mill: one long hall. Through the roof you see the furnace floor and the glowing strip on its way out.
    works(ctx, () => { ctx.beginPath(); ctx.roundRect(-20.4, -14.4, 40.8, 31.8, 1.2); });
    skylights(ctx, [-15, -9, -3, 3, 9, 15].map(x => [x, -12.4, 0] as const), 3.4, 1.3);
    grate(ctx, () => { ctx.beginPath(); ctx.rect(-10, -9.4, 20, 12); }, () => fire(ctx, 0, -3.4, 13), 'grid', 2);
    grate(ctx, () => { ctx.beginPath(); ctx.rect(-15.4, 6.8, 30.8, 4.7); }, () => {
      const g = ctx.createLinearGradient(-15, 0, 15, 0); g.addColorStop(0, '#6a1107'); g.addColorStop(0.35, '#ff9a3c'); g.addColorStop(0.55, '#ffe9a6'); g.addColorStop(1, '#d9441a');
      ctx.fillStyle = g; ctx.fillRect(-16, 6, 32, 6);
    }, 'x', 2.3);
    furnace(ctx, -13.4, -20.6, 2.9, 0.55);
    ticks(ctx, RIM);
  } else if (k === 'plateFact') {
    // Twin halls with the cooling bed between them: slabs going from white heat to dull red.
    for (let i = 0; i < 9; i++) { const x = -16 + i * 4, heat = 1 - i / 9; glow(ctx, x, 0, 4, 0.25 * heat + 0.08); ctx.fillStyle = css(lava(0.36 + 0.62 * heat)); ctx.fillRect(x - 1.5, -3.2, 3, 6.2); }
    works(ctx, () => { ctx.beginPath(); ctx.roundRect(-20.4, -16.4, 40.8, 12.6, 1.2); });
    works(ctx, () => { ctx.beginPath(); ctx.roundRect(-20.4, 3.6, 40.8, 13.6, 1.2); });
    for (const x of [-19, 17]) works(ctx, () => { ctx.beginPath(); ctx.rect(x, -4.4, 2, 8.6); }, IRON_HI);
    grate(ctx, () => { ctx.beginPath(); ctx.rect(-15.4, 7.3, 30.8, 3.8); }, () => {
      const g = ctx.createLinearGradient(-15, 0, 15, 0); g.addColorStop(0, '#6a1107'); g.addColorStop(0.5, '#ffb04a'); g.addColorStop(1, '#fff0c2');
      ctx.fillStyle = g; ctx.fillRect(-16, 6, 32, 6);
    }, 'x', 2.3);
    grate(ctx, () => disc(ctx, -11.4, -10.2, 4.6), () => fire(ctx, -11.4, -10.2, 4.6), 'ring', 1.6, -11.4, -10.2);
    skylights(ctx, [-2, 3.5, 9, 14.5].map(x => [x, -10.2, 0] as const), 3.2, 1.3);
    skylights(ctx, [-14, -7, 0, 7, 14].map(x => [x, 14.6, 0] as const), 3.2, 1.2);
    furnace(ctx, 12.4, -21.2, 2.7, 0.55);
    ticks(ctx, RIM);
  } else if (k === 'sphereFact' && v) {
    // A round casting house, open in the middle: a carousel of crucibles turns over the pit.
    const R = 21.3;
    works(ctx, () => disc(ctx, 0, 0, R));
    const n = 20;
    skylights(ctx, Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU + 0.16; return [Math.cos(a) * (R - 3.6), Math.sin(a) * (R - 3.6), a + Math.PI / 2] as const; }), 2.6, 1.2);
    grate(ctx, () => disc(ctx, 0, 0, 13), () => { ctx.fillStyle = '#1a0a07'; ctx.fillRect(-14, -14, 28, 28); fire(ctx, 0, 0, 5); }, 'none');
    ctx.strokeStyle = IRON_HI; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.3; ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 8, Math.sin(a) * 8); } ctx.stroke();
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.3, x = Math.cos(a) * 8.2, z = Math.sin(a) * 8.2; glow(ctx, x, z, 5, 0.4); disc(ctx, x, z, 3.3); ctx.fillStyle = '#1b1e26'; ctx.fill(); disc(ctx, x, z, 3.3); ctx.strokeStyle = RIM; ctx.lineWidth = 0.3; ctx.stroke(); melt(ctx, x, z, 2.4); }
    works(ctx, () => disc(ctx, 0, 0, 2.6), IRON_HI);
    furnace(ctx, 19.4, 18.8, 4.3, 0.62); furnace(ctx, 14, -21.6, 3.1, 0.6);
    ticks(ctx, RIM);
  } else if (k === 'sphereFact') {
    // Three round furnaces of three sizes, joined by iron bridges.
    const f: [number, number, number][] = [[-6.4, -1.4, 12.9], [11.8, 6.4, 8.7], [10, -11.6, 6.2]];
    ctx.save(); ctx.lineCap = 'butt';
    for (const [a, b] of [[0, 1], [0, 2], [1, 2]] as const) { ctx.strokeStyle = IRON_HI; ctx.lineWidth = 3.2; ctx.beginPath(); ctx.moveTo(f[a]![0], f[a]![1]); ctx.lineTo(f[b]![0], f[b]![1]); ctx.stroke(); ctx.strokeStyle = RIM; ctx.lineWidth = 0.3; ctx.setLineDash([0.9, 0.9]); ctx.stroke(); ctx.setLineDash([]); }
    ctx.restore();
    for (const [x, z, r] of f) furnace(ctx, x, z, r, 0.6);
    const n = 16;
    skylights(ctx, Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; return [-6.4 + Math.cos(a) * 10.6, -1.4 + Math.sin(a) * 10.6, a + Math.PI / 2] as const; }), 2, 1);
    furnace(ctx, -14.6, 21.2, 2.8, 0.55);
    ticks(ctx, RIM);
  } else if (k === 'tesseractFact') {
    // The strangest works on the rock, and the largest: feeder furnaces, a gallery with towers, cooling fins, and in the middle the pale green heart.
    const star: P2[] = [];
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, r = i % 2 === 0 ? (i % 4 === 0 ? 31.4 : 28.4) : v ? 13 : 15.5; star.push({ x: Math.cos(a) * r * (i % 2 ? 1.12 : 1), z: Math.sin(a) * r }); }
    star.push(star[0]!);
    ctx.save(); ctx.lineJoin = 'miter'; ctx.shadowColor = `rgba(${green},0.9)`; ctx.shadowBlur = 2 * scaleOf(ctx);
    polyline(ctx, star); ctx.fillStyle = '#13281b'; ctx.fill(); polyline(ctx, star); ctx.strokeStyle = '#8df59a'; ctx.lineWidth = 0.55; ctx.stroke(); ctx.restore();
    for (let i = 0; i < 7; i++) works(ctx, () => { ctx.beginPath(); ctx.rect(-9.6 + i * 3.1, -27, 2.2, 6.6); }, IRON_HI); // cooling fins
    const ringPath = (): void => { if (v) { ctx.beginPath(); ctx.roundRect(-22.4, -20.4, 44.8, 40.8, 5.5); } else disc(ctx, 0, 0, 23); };
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 1.6 * scaleOf(ctx); ringPath(); ctx.strokeStyle = IRON_HI; ctx.lineWidth = 3.4; ctx.stroke(); ctx.restore();
    ringPath(); ctx.strokeStyle = RIM; ctx.lineWidth = 3.7; ctx.setLineDash([0.3, 3.2]); ctx.stroke(); ctx.setLineDash([]);
    ctx.save(); ctx.shadowColor = `rgba(${green},1)`; ctx.shadowBlur = 0.9 * scaleOf(ctx); ringPath(); ctx.strokeStyle = M.green; ctx.lineWidth = 0.9; ctx.setLineDash([1.1, 2.4]); ctx.stroke(); ctx.restore();
    if (!v) { ctx.save(); ctx.strokeStyle = IRON_HI; ctx.lineWidth = 2; ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + Math.PI / 8; ctx.moveTo(Math.cos(a) * 17, Math.sin(a) * 17); ctx.lineTo(Math.cos(a) * 22, Math.sin(a) * 22); } ctx.stroke(); ctx.restore(); }
    for (const [sx, sz] of [[1, -1], [1, 1]] as const) {
      const cx = v ? sx * 20.2 : sx * 16.4, cz = v ? sz * 18.2 : sz * 16.4;
      glow(ctx, cx, cz, 8, 0.4, green); works(ctx, () => disc(ctx, cx, cz, 4.2)); works(ctx, () => disc(ctx, cx, cz, 2.7), IRON_HI);
      ctx.save(); ctx.shadowColor = `rgba(${green},1)`; ctx.shadowBlur = 1.4 * scaleOf(ctx); icon(ctx, 'tesseract', cx, cz, 4.4, { fill: '#dcffd6' }); ctx.restore();
    }
    for (const s of p.stubs) if (s.kind === 'input') { const e = { x: s.start.x + s.dir.x * (s.length - 3.4), z: s.start.z + s.dir.z * (s.length - 3.4) }; furnace(ctx, e.x, e.z, 3.7, 0.6); } // each input feeds a furnace of its own
    if (v) works(ctx, () => { ctx.beginPath(); ctx.rect(-18.2, -16.2, 36.4, 32.4); });
    else works(ctx, () => { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + Math.PI / 8; ctx.lineTo(Math.cos(a) * 19.4, Math.sin(a) * 19.4 * 0.92); } ctx.closePath(); });
    const lights: (readonly [number, number, number])[] = v
      ? [...[-13, -7.8, -2.6, 2.6, 7.8, 13].flatMap(x => [[x, -14.2, 0], [x, 14.2, 0]] as const).filter(([x, z]) => !(z > 0 && x > -8 && x < 13.5)), ...[-9, -3, 3, 9].flatMap(z => [[16.2, z, Math.PI / 2], [-16.2, z, Math.PI / 2]] as const).filter(([x, z]) => !(x < 0 && z > 3))]
      : Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * TAU + 0.2; return [Math.cos(a) * 15.2, Math.sin(a) * 15.2 * 0.92, a + Math.PI / 2] as const; }).filter(([x, z]) => !(z > 9 && x > -8 && x < 13));
    skylights(ctx, lights, 2.6, 1.1, M.green, green);
    ctx.save(); ctx.strokeStyle = 'rgba(147,160,184,0.5)'; ctx.lineWidth = 0.3; ctx.beginPath(); for (const [x, z] of [[-18, -16], [18, -16], [18, 16], [-18, 16]] as const) { ctx.moveTo(x * (v ? 1 : 0.76), z * (v ? 1 : 0.76)); ctx.lineTo(Math.sign(x) * 9.6, Math.sign(z) * 9.6); } ctx.stroke(); ctx.restore();
    heart(ctx, !v);
  } else if (v) {
    // Power Plant: a well sunk into the hot rock: the open shaft in the middle, a ring of magma between cooling fins round it.
    const R = 17.4;
    glow(ctx, 0, 0, 33, 0.28);
    works(ctx, () => disc(ctx, 0, 0, R + 4.6));
    ctx.save(); ctx.shadowColor = 'rgba(255,90,20,0.95)'; ctx.shadowBlur = 2 * scaleOf(ctx); disc(ctx, 0, 0, R); ctx.strokeStyle = '#d23a14'; ctx.lineWidth = 3; ctx.stroke(); ctx.restore();
    disc(ctx, 0, 0, R); ctx.strokeStyle = '#ff9a3a'; ctx.lineWidth = 1.8; ctx.stroke();
    disc(ctx, 0, 0, R); ctx.strokeStyle = '#fff0c0'; ctx.lineWidth = 0.7; ctx.stroke();
    ctx.strokeStyle = IRON; ctx.lineWidth = 2.2; ctx.lineCap = 'butt';
    ctx.beginPath(); for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU + 0.1; ctx.moveTo(Math.cos(a) * (R - 2.4), Math.sin(a) * (R - 2.4)); ctx.lineTo(Math.cos(a) * (R + 4.4), Math.sin(a) * (R + 4.4)); } ctx.stroke();
    works(ctx, () => disc(ctx, 0, 0, R - 2.2));
    grate(ctx, () => disc(ctx, 0, 0, 9.4), () => fire(ctx, 0, 0, 9.4), 'ring', 2.3);
    works(ctx, () => disc(ctx, 0, 0, 2.3), IRON_HI);
    ticks(ctx, RIM);
  } else {
    // Power Plant: a platform astride a fissure, which shows through its grating; cooling fins along both sides.
    for (const z of [-20.4, 20.4]) for (let i = 0; i < 9; i++) works(ctx, () => { ctx.beginPath(); ctx.rect(-13.6 + i * 3.1, z - 3.4, 2.2, 6.8); }, IRON_HI);
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 2.6 * scaleOf(ctx);
    ctx.fillStyle = IRON; ctx.beginPath(); ctx.roundRect(-18.6, -16.2, 37.2, 32.4, 1.4); ctx.rect(-12.4, -9.6, 24.8, 19.2); ctx.fill('evenodd');
    ctx.restore();
    ctx.save(); ctx.beginPath(); ctx.rect(-12.4, -9.6, 24.8, 19.2); ctx.clip();
    ctx.strokeStyle = '#14161c'; ctx.lineWidth = 0.6; ctx.beginPath(); for (let x = -12; x < 13; x += 2.4) { ctx.moveTo(x, -10); ctx.lineTo(x, 10); } for (let z = -9; z < 10; z += 2.4) { ctx.moveTo(-13, z); ctx.lineTo(13, z); } ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = RIM; ctx.lineWidth = 0.34; ctx.strokeRect(-12.4, -9.6, 24.8, 19.2); ctx.beginPath(); ctx.roundRect(-18.6, -16.2, 37.2, 32.4, 1.4); ctx.stroke();
    skylights(ctx, [-15.5, 15.5].flatMap(x => [-10, -4, 4, 10].map(z => [x, z, Math.PI / 2] as const)), 2.6, 1.1);
    ticks(ctx, RIM);
  }

  // The signs: light boxes for what goes in, an eight-sided one for what comes out.
  const m = L.inputs.map(s => s.material);
  if (m.length === 1) { lightbox(ctx, -25.6, -3.6, 11.2, 10.8, 2.4); symbol(ctx, m[0]!, -25.6, -3.2, 8.2); }
  if (m.length === 2) { lightbox(ctx, -23.8, -3.6, 16.6, 9.2, 2.2); symbol(ctx, m[0]!, -27.9, -3.4, 6.4); symbol(ctx, m[1]!, -19.8, -3.6, 6.4); }
  if (m.length === 3) { lightbox(ctx, -24.2, -2.9, 16.2, 14.4, 2.6); symbol(ctx, m[0]!, -28, -6, 5.8); symbol(ctx, m[1]!, -20.4, -6.2, 5.8); symbol(ctx, m[2]!, -24.2, 0.7, 5.8); }
  const o = L.product;
  if (o.material) {
    const oct = (r: number): void => { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + Math.PI / 8; ctx.lineTo(o.x + Math.cos(a) * r, o.z + Math.sin(a) * r); } ctx.closePath(); };
    glow(ctx, o.x, o.z, o.r * 1.9, 0.3, '255,214,150');
    oct(o.r + 0.5); ctx.fillStyle = '#101013'; ctx.fill(); oct(o.r); ctx.fillStyle = M.sign; ctx.fill(); oct(o.r - 1.1); ctx.strokeStyle = 'rgba(60,40,20,0.5)'; ctx.lineWidth = 0.3; ctx.stroke();
    symbol(ctx, o.material, o.x, o.z, o.r * 1.36);
  } else {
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
  for (let i = 0; i < 9; i++) { const a = rng() * TAU, d = between(rng, 24, 27.5); ctx.fillStyle = rng() < 0.5 ? '#ffd58a' : '#ff7a2a'; disc(ctx, Math.cos(a) * d, Math.sin(a) * d * 0.9, between(rng, 0.12, 0.26)); ctx.fill(); }
}

function mine(ctx: Ctx, p: PieceInfo, rng: () => number): void {
  const c = p.hexCentres[0]!, n = Number(p.kind.slice(-1));
  // Troughs climb out of the pit; the ore on them shines pale green in the light of the lake.
  for (const t of p.tracks) {
    const line = trackPath(p, t.pos), a = line[0]!, pts = [{ x: c.x + (a.x - c.x) * 0.72, z: c.z + (a.z - c.z) * 0.72 }, ...line], total = lineLength(pts);
    trough(ctx, pts, 1, { width: 4.4, arrows: false });
    const wide = pts.findIndex(q => Math.hypot(q.x - c.x, q.z - c.z) > 17.5);
    trough(ctx, pts.slice(Math.max(0, wide - 1)), 1, { arrows: false }); // as wide as a belt from the rim of the pit to the exit
    ctx.save(); ctx.shadowColor = 'rgba(140,255,150,0.9)'; ctx.shadowBlur = 0.9 * scaleOf(ctx);
    for (const q of walk(pts, 5.6, 1.2 + rng() * 3.5)) if (q.s < total - 8) icon(ctx, 'ore', q.x, q.z, 2.9, { fill: GREEN.ore }, Math.atan2(q.tz, q.tx) + Math.PI / 2 + (rng() - 0.5) * 0.5);
    ctx.restore();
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
