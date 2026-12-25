// "One-Eyed Tom's Delivery": a hand-inked comic. Tom launched every building "in the general
// vicinity of the main mine"; each one came down crooked in its own crater. Wobbly ink outlines of
// uneven weight, flat colour printed a little out of register, halftone dots and hatching for
// shade, dusty lilac ground with ochre dust. Every variant holds a small joke, and Tom's stamp
// (a one-eyed face) is on everything he delivered.

import { bolt, icon, plus, stackedSquares } from '../../lib/flat';
import { edgeFrame, poissonPoints, portDistance, valueNoise } from '../../lib/noise';
import type { FlatDesign, Material, P2, PieceInfo, Port } from '../../lib/types';
import { GREEN, POWER_YELLOW, TAU, UPGRADE_BLUE, atPort, between, isBuilding, isMine, layout, lineLength, printGrain, stubPath, trackPath, walk } from '../_shared-A/common';

type Ctx = CanvasRenderingContext2D;
const INK = '#2a2030';
const T = {
  ground: '#c8b6c3', shade: '#a791ad', dust: '#e3cb98', dustDark: '#cfb078', hull: '#f1e8d4', hullShade: '#d9ccb6', chute: '#5d4f63', wood: '#b98f5f', woodDark: '#8f6a45',
  pink: '#e9a99d', maroon: '#8d3b3b', chalk: '#f8f2e4', slate: '#3c3244', panel: '#454a66', metal: '#b9b3b8', pit: '#3f3046',
} as const;

// ── The pen ──────────────────────────────────────────────────────────────────────────────────────

const n1 = valueNoise(2.6, 911), n2 = valueNoise(2.6, 577), n3 = valueNoise(1.9, 313);

/** Points every `step` mm along a line (closed: back to the start). */
function resample(pts: readonly P2[], closed: boolean, step = 0.9): P2[] {
  const out: P2[] = [], n = pts.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = pts[i]!, b = pts[(i + 1) % n]!, k = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let j = 0; j < k; j++) out.push({ x: a.x + ((b.x - a.x) * j) / k, z: a.z + ((b.z - a.z) * j) / k });
  }
  if (!closed) out.push(pts[n - 1]!);
  return out;
}
/** A hand is never quite steady. */
const wob = (pts: readonly P2[], amp = 0.3): P2[] => pts.map(q => ({ x: q.x + (n1(q.x, q.z) - 0.5) * 2 * amp, z: q.z + (n2(q.x, q.z) - 0.5) * 2 * amp }));
const trace = (ctx: Ctx, pts: readonly P2[], close = true): void => { ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.z) : ctx.moveTo(q.x, q.z))); if (close) ctx.closePath(); };

/** An ink line whose weight swells and thins; open lines taper at both ends. */
function ink(ctx: Ctx, pts: readonly P2[], w = 0.55, closed = false, colour: string = INK): void {
  const n = pts.length, L: P2[] = [], R: P2[] = [];
  if (n < 2) return;
  for (let i = 0; i < n; i++) {
    const q = pts[i]!, a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)]!, b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const t = closed ? 1 : Math.min(1, i / 2.5 + 0.25, (n - 1 - i) / 2.5 + 0.25), hw = Math.max(0.08, (w / 2) * (0.62 + 0.8 * n3(q.x + 40, q.z))) * t;
    L.push({ x: q.x - ((b.z - a.z) / l) * hw, z: q.z + ((b.x - a.x) / l) * hw }); R.push({ x: q.x + ((b.z - a.z) / l) * hw, z: q.z - ((b.x - a.x) / l) * hw });
  }
  ctx.beginPath();
  if (closed) { L.forEach((q, i) => (i ? ctx.lineTo(q.x, q.z) : ctx.moveTo(q.x, q.z))); ctx.closePath(); R.forEach((q, i) => (i ? ctx.lineTo(q.x, q.z) : ctx.moveTo(q.x, q.z))); ctx.closePath(); }
  else { L.forEach((q, i) => (i ? ctx.lineTo(q.x, q.z) : ctx.moveTo(q.x, q.z))); for (let i = n - 1; i >= 0; i--) ctx.lineTo(R[i]!.x, R[i]!.z); ctx.closePath(); }
  ctx.fillStyle = colour; ctx.fill('evenodd');
}
/** A freehand stroke through a few points. */
const stroke = (ctx: Ctx, pts: readonly P2[], w = 0.4, colour: string = INK, amp = 0.25): void => ink(ctx, wob(resample(pts, false), amp), w, false, colour);

/** A shape: flat colour printed slightly off the line, then the outline. Returns its wobbled outline. */
function blot(ctx: Ctx, pts: readonly P2[], fill: string | null, w = 0.55, amp = 0.3): P2[] {
  const q = wob(resample(pts, true), amp);
  if (fill) { ctx.save(); ctx.translate(0.2, 0.15); trace(ctx, q); ctx.fillStyle = fill; ctx.fill(); ctx.restore(); }
  if (w > 0) ink(ctx, q, w, true);
  return q;
}
const circle = (x: number, z: number, r: number, n = 26): P2[] => Array.from({ length: n }, (_, i) => ({ x: x + Math.cos((i / n) * TAU) * r, z: z + Math.sin((i / n) * TAU) * r }));
function box(x: number, z: number, w: number, h: number, turn = 0, r = 0): P2[] {
  const c = Math.cos(turn), s = Math.sin(turn), out: P2[] = [];
  const add = (px: number, pz: number): void => { out.push({ x: x + px * c - pz * s, z: z + px * s + pz * c }); };
  if (r <= 0) { add(-w / 2, -h / 2); add(w / 2, -h / 2); add(w / 2, h / 2); add(-w / 2, h / 2); return out; }
  for (const [cx, cz, a0] of [[w / 2 - r, -h / 2 + r, -Math.PI / 2], [w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2], [-w / 2 + r, -h / 2 + r, Math.PI]] as const)
    for (let i = 0; i <= 4; i++) add(cx + Math.cos(a0 + (i / 4) * (Math.PI / 2)) * r, cz + Math.sin(a0 + (i / 4) * (Math.PI / 2)) * r);
  return out;
}
/** An irregular round shape. */
function blob(x: number, z: number, r: number, rng: () => number, k = 0.14, n = 14): P2[] {
  const rad = Array.from({ length: n }, () => r * (1 + k * (rng() * 2 - 1)));
  return Array.from({ length: n * 3 }, (_, i) => {
    const f = i / 3, a = Math.floor(f), t = f - a, rr = rad[a % n]! * (1 - t) + rad[(a + 1) % n]! * t, ang = (i / (n * 3)) * TAU;
    return { x: x + Math.cos(ang) * rr, z: z + Math.sin(ang) * rr };
  });
}

/** Halftone dots inside a shape. */
function dots(ctx: Ctx, shape: readonly P2[], colour: string, pitch = 1.15, r = 0.34): void {
  const xs = shape.map(q => q.x), zs = shape.map(q => q.z), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  ctx.save(); trace(ctx, shape); ctx.clip();
  ctx.beginPath();
  let row = 0;
  for (let z = Math.floor(z0 / pitch) * pitch; z < z1 + pitch; z += pitch * 0.866, row++) for (let x = Math.floor(x0 / pitch) * pitch + (row % 2) * pitch * 0.5; x < x1 + pitch; x += pitch) { ctx.moveTo(x + r, z); ctx.arc(x, z, r, 0, TAU); }
  ctx.fillStyle = colour; ctx.fill();
  ctx.restore();
}
/** Hatching inside a shape. */
function hatch(ctx: Ctx, shape: readonly P2[], angle: number, gap = 1.1, w = 0.26, colour: string = INK): void {
  const xs = shape.map(q => q.x), zs = shape.map(q => q.z), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2, R = Math.hypot(Math.max(...xs) - cx, Math.max(...zs) - cz) + 1;
  ctx.save(); trace(ctx, shape); ctx.clip();
  const c = Math.cos(angle), s = Math.sin(angle);
  for (let d = -R; d < R; d += gap) stroke(ctx, [{ x: cx - c * R - s * d, z: cz - s * R + c * d }, { x: cx + c * R - s * d, z: cz + s * R + c * d }], w, colour, 0.2);
  ctx.restore();
}

// ── Things Tom delivered ─────────────────────────────────────────────────────────────────────────

/** Tom's stamp: a round face with an eye patch. */
function stamp(ctx: Ctx, x: number, z: number, r: number, turn = 0, colour: string = T.maroon): void {
  ctx.save(); ctx.translate(x, z); ctx.rotate(turn);
  ink(ctx, wob(circle(0, 0, r, 22), r * 0.03), r * 0.16, true, colour);
  ink(ctx, wob(circle(0, 0, r * 0.8, 22), r * 0.03), r * 0.06, true, colour);
  stroke(ctx, [{ x: -r * 0.78, z: -r * 0.42 }, { x: r * 0.6, z: -r * 0.05 }], r * 0.13, colour, 0.05);
  ctx.beginPath(); ctx.ellipse(-r * 0.3, -r * 0.14, r * 0.25, r * 0.2, 0.25, 0, TAU); ctx.fillStyle = colour; ctx.fill();
  ctx.beginPath(); ctx.arc(r * 0.32, -r * 0.2, r * 0.09, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(0.02 * r, r * 0.1, r * 0.42, 0.35, Math.PI - 0.35); ctx.strokeStyle = colour; ctx.lineWidth = r * 0.11; ctx.lineCap = 'round'; ctx.stroke();
  ctx.restore();
}

/** A parachute lying where it fell: a striped canopy and its cords to `to`. */
function parachute(ctx: Ctx, x: number, z: number, r: number, turn: number, to: P2 | null): void {
  if (to) for (const a of [-0.9, -0.3, 0.3, 0.9]) stroke(ctx, [{ x: x + Math.cos(turn + Math.PI + a) * r * 0.95, z: z + Math.sin(turn + Math.PI + a) * r * 0.95 }, to], 0.22, INK, 0.3);
  const n = 7, rim: P2[] = [];
  for (let i = 0; i <= n; i++) { const a = turn - Math.PI / 2 + (i / n) * Math.PI; rim.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r }); }
  for (let i = n; i > 0; i--) { const a = turn - Math.PI / 2 + ((i - 0.5) / n) * Math.PI; rim.push({ x: x + Math.cos(a) * r * 0.42 * -1 + Math.cos(turn) * 0, z: z + Math.sin(a) * r * 0.42 * -1 }); }
  const out = circle(x, z, r, 20);
  blot(ctx, out, T.hull, 0.5, 0.35);
  for (let i = 0; i < 8; i += 2) {
    const a0 = turn + (i / 8) * TAU, a1 = turn + ((i + 1) / 8) * TAU, wedge: P2[] = [{ x, z }];
    for (let k = 0; k <= 4; k++) { const a = a0 + ((a1 - a0) * k) / 4; wedge.push({ x: x + Math.cos(a) * r * 0.96, z: z + Math.sin(a) * r * 0.96 }); }
    const q = wob(wedge, 0.2); trace(ctx, q); ctx.fillStyle = T.pink; ctx.fill();
  }
  for (let i = 0; i < 8; i++) { const a = turn + (i / 8) * TAU; stroke(ctx, [{ x, z }, { x: x + Math.cos(a) * r * 0.97, z: z + Math.sin(a) * r * 0.97 }], 0.24, INK, 0.15); }
  ink(ctx, wob(resample(out, true), 0.35), 0.5, true);
  ctx.beginPath(); ctx.arc(x, z, r * 0.14, 0, TAU); ctx.fillStyle = INK; ctx.fill();
}

/** A crate with Tom's stamp. */
function crate(ctx: Ctx, x: number, z: number, s: number, turn: number): void {
  blot(ctx, box(x, z, s, s * 0.8, turn), T.wood, 0.45, 0.2);
  const c = Math.cos(turn), sn = Math.sin(turn);
  stroke(ctx, [{ x: x - c * s * 0.5, z: z - sn * s * 0.5 }, { x: x + c * s * 0.5, z: z + sn * s * 0.5 }], 0.22);
  stroke(ctx, [{ x: x + sn * s * 0.4, z: z - c * s * 0.4 }, { x: x - sn * s * 0.4, z: z + c * s * 0.4 }], 0.22);
}

/** Boot prints walking along a line. */
function bootprints(ctx: Ctx, pts: readonly P2[]): void {
  walk(pts, 2.6, 1).forEach((q, i) => {
    const s = i % 2 ? 0.7 : -0.7, x = q.x - q.tz * s, z = q.z + q.tx * s;
    ctx.save(); ctx.translate(x, z); ctx.rotate(Math.atan2(q.tz, q.tx));
    ctx.fillStyle = T.shade; ctx.beginPath(); ctx.ellipse(0.25, 0, 0.62, 0.36, 0, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(-0.7, 0, 0.3, 0.3, 0, 0, TAU); ctx.fill();
    ctx.restore();
  });
}

/** Cracks in the ground running out from a point: jagged ink lines. */
function cracks(ctx: Ctx, p: PieceInfo, rng: () => number, r0: number, r1: number, n: number, cx = 0, cz = 0): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rng() * 0.5, len = between(rng, 0.45, 1) * (r1 - r0), pts: P2[] = [];
    for (let k = 0; k <= 4; k++) { const r = r0 + (len * k) / 4, da = k === 0 || k === 4 ? 0 : (rng() - 0.5) * 0.16; pts.push({ x: cx + Math.cos(a + da) * r, z: cz + Math.sin(a + da) * r }); }
    const end = pts[4]!;
    if (edgeFrame(p, end.x, end.z).d < 4 || pts.some(q => portDistance(p, q.x, q.z) < 4.6)) continue;
    ink(ctx, pts, 0.42);
    if (rng() < 0.6) { const m = pts[2]!, b = a + (rng() < 0.5 ? 0.8 : -0.8); ink(ctx, [m, { x: m.x + Math.cos(b) * 2.2, z: m.z + Math.sin(b) * 2.2 }], 0.3); }
  }
}

/** A chute for the material: dark, patched, with chalked arrows. */
function chute(ctx: Ctx, pts: readonly P2[], dir: 1 | -1, o: { width?: number; fill?: string; arrows?: boolean; optional?: boolean; patch?: number } = {}): void {
  const w = o.width ?? 6.6, line = resample(pts, false, 1.2), L: P2[] = [], R: P2[] = [];
  line.forEach((q, i) => {
    const a = line[Math.max(0, i - 1)]!, b = line[Math.min(line.length - 1, i + 1)]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    L.push({ x: q.x - ((b.z - a.z) / l) * w / 2, z: q.z + ((b.x - a.x) / l) * w / 2 }); R.push({ x: q.x + ((b.z - a.z) / l) * w / 2, z: q.z - ((b.x - a.x) / l) * w / 2 });
  });
  trace(ctx, [...L, ...R.slice().reverse()]); ctx.fillStyle = o.fill ?? T.chute; ctx.fill();
  if (o.optional) { // an input that may stay empty: only chalked out, not built
    trace(ctx, [...L, ...R.slice().reverse()]); ctx.fillStyle = T.shade; ctx.fill();
    for (const side of [L, R]) for (let i = 0; i + 3 < side.length; i += 5) ink(ctx, wob(side.slice(i, i + 4), 0.16), 0.6, false, T.chalk);
  } else { ink(ctx, wob(L, 0.16), 0.55); ink(ctx, wob(R, 0.16), 0.55); }
  const total = lineLength(pts);
  if (o.patch !== undefined) for (const q of walk(pts, 400, o.patch)) { // a patch sewn over a hole
    const a = Math.atan2(q.tz, q.tx) + 0.25;
    blot(ctx, box(q.x, q.z, 3.6, w * 0.78, a), T.pink, 0.35, 0.15);
    for (const s of [-1, 1]) for (const t of [-1, 0, 1]) stroke(ctx, [{ x: q.x + Math.cos(a) * 1.5 * s - Math.sin(a) * t * 1.5 - 0.35, z: q.z + Math.sin(a) * 1.5 * s + Math.cos(a) * t * 1.5 }, { x: q.x + Math.cos(a) * 1.5 * s - Math.sin(a) * t * 1.5 + 0.35, z: q.z + Math.sin(a) * 1.5 * s + Math.cos(a) * t * 1.5 }], 0.18, INK, 0.05);
  }
  if (o.arrows === false) return;
  for (const q of walk(pts, 5, 5.6)) {
    if (q.s > total - 1.5 || (o.patch !== undefined && Math.abs(q.s - o.patch) < 3)) continue;
    const a = Math.atan2(q.tz * dir, q.tx * dir), c = Math.cos(a), s = Math.sin(a);
    stroke(ctx, [{ x: q.x - c * 1.2 + s * 1.9, z: q.z - s * 1.2 - c * 1.9 }, { x: q.x + c * 0.9, z: q.z + s * 0.9 }, { x: q.x - c * 1.2 - s * 1.9, z: q.z - s * 1.2 + c * 1.9 }], 0.75, T.chalk, 0.12);
  }
}

/** The belt socket: a ring chalked on the ground by Tom's surveyor, a peg in the middle. */
function socket(ctx: Ctx, q: Port): void {
  atPort(ctx, q, () => {
    const ring = wob(circle(4.65, 0, 2.9, 22), 0.22);
    for (let i = 0; i < 4; i++) ink(ctx, ring.slice(Math.round(i * 5.5), Math.round(i * 5.5) + 5), 0.62, false, T.chalk); // a ring chalked in four strokes
    stroke(ctx, [{ x: -3.6, z: 0 }, { x: 1.4, z: 0 }], 0.5, T.chalk, 0.12);
    ctx.beginPath(); ctx.arc(4.65, 0, 0.8, 0, TAU); ctx.fillStyle = T.woodDark; ctx.fill(); // the peg
    ctx.beginPath(); ctx.arc(4.65, 0, 0.8, 0, TAU); ctx.strokeStyle = INK; ctx.lineWidth = 0.28; ctx.stroke();
  });
}

/** A shipping tag with a symbol on it, tied on with string. */
function tag(ctx: Ctx, x: number, z: number, r: number, to: P2 | null): void {
  if (to) stroke(ctx, [{ x, z }, { x: (x + to.x) / 2 + 0.8, z: (z + to.z) / 2 - 0.9 }, to], 0.3, INK, 0.3);
  blot(ctx, circle(x, z, r, 24), T.chalk, 0.5, 0.22);
}
function symbol(ctx: Ctx, m: Material, x: number, z: number, size: number): void {
  icon(ctx, m, x, z, size, { fill: GREEN[m], stroke: INK, width: Math.max(0.32, size * 0.055) });
}

/** The crater a building dug when it landed, the dust it threw out, the gouge of its skid. */
function crashSite(ctx: Ctx, p: PieceInfo, rng: () => number, skid: number): void {
  const out = blob(0, 0, 27, rng, 0.07, 16);
  const dust = wob(out, 0.3); trace(ctx, dust); ctx.fillStyle = T.dust; ctx.fill();
  dots(ctx, dust, T.dustDark, 1.3, 0.3);
  const c = Math.cos(skid), s = Math.sin(skid);
  for (const side of [-4.2, 4.2]) { // the skid: two gouges that end at the crater
    const a = { x: c * 31.5 - s * side * 0.8, z: s * 31.5 + c * side * 0.8 }, b = { x: c * 20 - s * side, z: s * 20 + c * side };
    blot(ctx, [{ x: a.x - s * 0.25, z: a.z + c * 0.25 }, { x: b.x - s * 1.7, z: b.z + c * 1.7 }, { x: b.x + s * 1.7, z: b.z - c * 1.7 }, { x: a.x + s * 0.25, z: a.z - c * 0.25 }], T.shade, 0.4, 0.25);
    for (const t of [0.35, 0.6, 0.85]) { const m = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }; stroke(ctx, [{ x: m.x - s * 1.1 * t, z: m.z + c * 1.1 * t }, { x: m.x + s * 1.1 * t + c * 0.8, z: m.z - c * 1.1 * t + s * 0.8 }], 0.22, INK, 0.05); }
  }
  const bowl = blot(ctx, blob(0, 0, 23.4, rng, 0.05, 14), T.shade, 0.6, 0.35);
  ctx.save(); trace(ctx, bowl); ctx.clip(); hatch(ctx, wob(circle(4, 5, 25.5, 30), 0), 0.7, 1.25, 0.22); trace(ctx, wob(circle(-1.2, -1.6, 22.2, 30), 0.3)); ctx.fillStyle = T.shade; ctx.fill(); ctx.restore();
  cracks(ctx, p, rng, 24.2, 30.5, 9);
}

/** Rivets along a line. */
function rivets(ctx: Ctx, pts: readonly P2[], gap = 2.6): void {
  ctx.fillStyle = INK; ctx.beginPath();
  for (const q of walk(pts, gap, gap / 2)) { ctx.moveTo(q.x + 0.2, q.z); ctx.arc(q.x, q.z, 0.2, 0, TAU); }
  ctx.fill();
}

/** A chimney bent like a straw, puffing. */
function bentStack(ctx: Ctx, x: number, z: number, a: number): void {
  const c = Math.cos(a), s = Math.sin(a), tip = { x: x + c * 4.6, z: z + s * 4.6 };
  chute(ctx, [{ x, z }, { x: x + c * 2.4 - s * 0.9, z: z + s * 2.4 + c * 0.9 }, tip], 1, { width: 2.6, fill: T.metal, arrows: false });
  blot(ctx, circle(x, z, 1.9, 14), T.hullShade, 0.45, 0.12);
  for (let i = 0; i < 3; i++) blot(ctx, circle(tip.x + c * (1.8 + i * 2.2) - s * i * 0.9, tip.z + s * (1.8 + i * 2.2) + c * i * 0.9, 0.9 + i * 0.42, 12), T.chalk, 0.3, 0.2);
}

/** A cog wheel. */
function cog(ctx: Ctx, x: number, z: number, r: number, teeth: number, fill: string, turn = 0): void {
  const pts: P2[] = [];
  for (let i = 0; i < teeth; i++) for (const [da, k] of [[-0.28, 0.8], [-0.18, 1], [0.18, 1], [0.28, 0.8]] as const) { const a = turn + ((i + da) / teeth) * TAU; pts.push({ x: x + Math.cos(a) * r * k, z: z + Math.sin(a) * r * k }); }
  blot(ctx, pts, fill, 0.45, 0.12);
  blot(ctx, circle(x, z, r * 0.3, 12), T.slate, 0.3, 0.08);
}

function dish(ctx: Ctx, x: number, z: number, r: number, a: number): void {
  // An aerial dish, knocked askew, its feed arm bent.
  blot(ctx, circle(x, z, r, 18), T.metal, 0.45, 0.12);
  ink(ctx, wob(circle(x, z, r * 0.62, 14), 0.08), 0.22, true);
  const c = Math.cos(a), s = Math.sin(a);
  stroke(ctx, [{ x, z }, { x: x + c * r * 0.9, z: z + s * r * 0.9 }, { x: x + c * r * 1.3 - s * r * 0.5, z: z + s * r * 1.3 + c * r * 0.5 }], 0.34, INK, 0.05);
  ctx.beginPath(); ctx.arc(x + c * r * 1.3 - s * r * 0.5, z + s * r * 1.3 + c * r * 0.5, 0.45, 0, TAU); ctx.fillStyle = T.maroon; ctx.fill();
}

// ── The pieces ───────────────────────────────────────────────────────────────────────────────────

function building(ctx: Ctx, p: PieceInfo, variant: number, rng: () => number): void {
  const L = layout(p), k = p.kind, v = variant === 0, tilt = (v ? -1 : 1) * between(rng, 0.065, 0.1);
  crashSite(ctx, p, rng, k === 'tesseractFact' ? -0.62 : k === 'sphereFact' ? 2.2 : v ? 0.95 : -2.2);
  for (const q of p.ports) if (q.role === 'belt') socket(ctx, q);
  p.stubs.forEach((s, i) => chute(ctx, stubPath(p, s, 3.5, 2), s.kind === 'input' ? 1 : -1, { optional: k === 'powerPlant', ...(i === (v ? 0 : p.stubs.length - 1) && k !== 'powerPlant' ? { patch: 9.2 } : {}) }));
  const rot = (x: number, z: number): P2 => ({ x: x * Math.cos(tilt) - z * Math.sin(tilt), z: x * Math.sin(tilt) + z * Math.cos(tilt) });

  if (k === 'plateFact') {
    // A plain box of a hall. Joke 1: it still wears its parachute. Joke 2: it landed on the delivery rover.
    if (v) parachute(ctx, 17.5, -19.5, 7.6, 0.4, rot(15, -14));
    else { // the rover's back half sticks out from under the hall
      const a = rot(13, 18.5);
      for (const s of [-2.6, 2.6]) blot(ctx, box(a.x + 4.4, a.z + 3.2 + s * 0.2 + (s > 0 ? 2.4 : -2.4), 2.6, 1.5, 0.6), T.slate, 0.35, 0.1);
      blot(ctx, box(a.x + 2.6, a.z + 2.4, 6.4, 4, 0.6, 0.8), T.metal, 0.45, 0.15);
      stroke(ctx, [{ x: a.x + 5, z: a.z + 2.6 }, { x: a.x + 8, z: a.z + 1.2 }, { x: a.x + 8.6, z: a.z + 3.6 }], 0.3); // its aerial, bent
      ctx.beginPath(); ctx.arc(a.x + 8.6, a.z + 3.6, 0.4, 0, TAU); ctx.fillStyle = T.maroon; ctx.fill();
    }
    bentStack(ctx, v ? -11.5 : 11, -20.9, v ? -0.35 : -2.75);
    ctx.save(); ctx.rotate(tilt);
    const hull = blot(ctx, box(0, 0, 39, 33, 0, 1.6), T.hull, 0.65, 0.3);
    dots(ctx, wob(box(0, 15.2, 39, 3, 0), 0.2), T.hullShade, 1, 0.3);
    rivets(ctx, box(0, 0, 36.6, 30.6, 0)); void hull;
    for (const [x, z] of [[19, 16], [17.4, 17.2]] as const) stroke(ctx, [{ x: x - 2.6, z }, { x: x - 1.2, z: z - 1.5 }, { x, z: z - 0.4 }, { x: x + 1.2, z: z - 2 }], 0.32); // the crumpled corner
    ctx.restore();
  } else if (k === 'sphereFact') {
    // A round boiler of a hall. Joke 1: it bounced (three craters lead up to it). Joke 2: sticking plaster over the split.
    if (v) { // it rolled before it settled: the marks of its last quarter turn
      for (const [r, a0, a1] of [[24.4, 1.28, 2.3], [25.8, 1.4, 2.12], [27.1, 1.55, 1.95]] as const) {
        const arc: P2[] = []; for (let i = 0; i <= 10; i++) { const a = a0 + ((a1 - a0) * i) / 10; arc.push({ x: Math.cos(a) * r, z: Math.sin(a) * r }); }
        stroke(ctx, arc, 0.42, INK, 0.12);
      }
      for (const [x, z, r] of [[5.4, 25.6, 1.3], [3.2, 27.2, 0.9]] as const) blot(ctx, circle(x, z, r, 10), T.chalk, 0.3, 0.12);
    }
    for (const [x, z, r] of v ? [[20, 19, 4.5], [14, -21.6, 3.2]] as const : [[20, 19, 4.1], [14, -21.6, 3.4], [-14.6, 21.4, 2.9]] as const) {
      stroke(ctx, [{ x, z }, { x: x * 0.7, z: z * 0.7 }], 1.5, INK, 0.2); stroke(ctx, [{ x, z }, { x: x * 0.7, z: z * 0.7 }], 0.9, T.metal, 0.2);
      blot(ctx, circle(x, z, r, 18), T.hullShade, 0.5, 0.18); rivets(ctx, [...circle(x, z, r * 0.62, 10), { x: x + r * 0.62, z }], 1.5);
    }
    ctx.save(); ctx.rotate(tilt);
    const hull = blot(ctx, circle(0, 0, 21.4, 44), T.hull, 0.65, 0.3);
    ctx.save(); trace(ctx, hull); ctx.clip(); dots(ctx, circle(5, 6, 26, 30), T.hullShade, 1, 0.3); trace(ctx, circle(-1.6, -2, 20.2, 40)); ctx.fillStyle = T.hull; ctx.fill(); ctx.restore();
    ink(ctx, wob(circle(0, 0, 18.6, 40), 0.25), 0.3, true);
    rivets(ctx, [...circle(0, 0, 20, 40), { x: 20, z: 0 }], 2.4);
    if (!v) { // the split, and the plasters over it
      stroke(ctx, [{ x: 4, z: -20.6 }, { x: 6, z: -17.6 }, { x: 4.6, z: -15.6 }, { x: 7, z: -13.2 }], 0.42);
      for (const a of [0.7, -0.75]) { blot(ctx, box(5.6, -17, 7.6, 2.3, a, 1.1), T.pink, 0.35, 0.1); blot(ctx, box(5.6, -17, 2.2, 1.9, a), T.chalk, 0.2, 0.05); }
    }
    ctx.restore();
  } else if (k === 'tesseractFact') {
    // Some assembly required: modules that do not quite line up, strapped together; cogs, a boiler, pipes like spaghetti, and a key to wind it up.
    for (const [x, z, a] of v ? [[21.6, -17.2, -0.7]] as const : [[21.4, 17.6, 0.72]] as const) { // the key
      const c = Math.cos(a), s = Math.sin(a);
      stroke(ctx, [{ x: x - c * 7, z: z - s * 7 }, { x, z }], 1.6, INK, 0.1); stroke(ctx, [{ x: x - c * 7, z: z - s * 7 }, { x, z }], 0.9, T.metal, 0.1);
      for (const side of [-1, 1]) blot(ctx, circle(x + c * 1.6 - s * side * 2.3, z + s * 1.6 + c * side * 2.3, 2.3, 14), T.dustDark, 0.45, 0.12);
      for (const side of [-1, 1]) blot(ctx, circle(x + c * 1.6 - s * side * 2.3, z + s * 1.6 + c * side * 2.3, 0.9, 10), T.ground, 0.3, 0.06);
    }
    cog(ctx, v ? 20 : 19.6, v ? 18.6 : -18.4, 5.2, 9, T.metal, 0.2); cog(ctx, v ? 12.8 : 12.4, v ? 22.4 : -22.6, 3.1, 7, T.pink, 0.5);
    ctx.save(); ctx.rotate(tilt);
    blot(ctx, box(-1, -19.6, 22, 7.6, -0.05, 2.6), T.pink, 0.55, 0.25); rivets(ctx, [{ x: -10, z: -21.6 }, { x: 8, z: -22.4 }], 2.2); // the boiler
    for (let i = 0; i < 3; i++) stroke(ctx, [{ x: -8 + i * 5.6, z: -17 }, { x: -6 + i * 5.6, z: -23.6 }, { x: -3.6 + i * 5.6, z: -17.4 }], 0.9, T.metal, 0.3);
    blot(ctx, box(-9.6, -1.2, 19.5, 33, -0.035, 1.2), T.hull, 0.6, 0.3);
    blot(ctx, box(9.6, 1, 19.5, 33.4, 0.05, 1.2), T.hullShade, 0.6, 0.3);
    blot(ctx, box(0.4, 15.4, 37, 4.2, -0.02, 0.8), T.hull, 0.5, 0.25);
    dots(ctx, wob(box(9.6, 1, 18.6, 32.4, 0.05), 0.2), T.hull, 1.1, 0.3);
    for (const z of [-11.5, 9.5]) { blot(ctx, box(0, z, 9, 2.1, z < 0 ? 0.12 : -0.1), T.dustDark, 0.3, 0.1); for (const x of [-3, 0, 3]) stroke(ctx, [{ x, z: z - 0.9 }, { x: x + 0.5, z: z + 0.9 }], 0.16, INK, 0.04); } // tape
    ctx.restore();
    // spaghetti: pipes looping from the boiler round to the far corner
    const loop: P2[] = [];
    for (let i = 0; i <= 22; i++) { const t = i / 22, a = -1.9 + t * 1.5, r = 20.5 + Math.sin(t * 19) * 1.6; loop.push({ x: Math.cos(a) * r, z: Math.sin(a) * r }); }
    stroke(ctx, loop, 1.7, INK, 0.1); stroke(ctx, loop, 1, T.dust, 0.1);
    const loop2: P2[] = [];
    for (let i = 0; i <= 18; i++) { const t = i / 18, a = (v ? 1.05 : -0.95) + t * 0.95 * (v ? 1 : -1), r = 21.2 + Math.sin(t * 15) * 1.4; loop2.push({ x: Math.cos(a) * r, z: Math.sin(a) * r }); }
    stroke(ctx, loop2, 1.5, INK, 0.1); stroke(ctx, loop2, 0.85, T.pink, 0.1);
    dish(ctx, v ? 3.4 : 4, v ? 23.6 : -24, 2.7, v ? 0.6 : -0.7);
    for (const [x, z] of v ? [[-4.6, 25.4], [-2.4, 26.6], [-6.4, 26.8]] as const : [[-17.6, -15.4], [-15.4, -17.2]] as const) { blot(ctx, circle(x, z, 0.75, 8), T.metal, 0.26, 0.04); stroke(ctx, [{ x: x - 0.4, z: z - 0.3 }, { x: x + 0.4, z: z + 0.3 }], 0.16, INK, 0.02); } // screws left over
  } else {
    // Power Plant. Joke 1: the cable is there, the plug is not in. Joke 2: a wind turbine, on a rock with no air.
    const at: (readonly [number, number, number])[] = v ? [[-10.5, -21, -0.14], [1, -21.6, 0.08], [12.4, -20.4, 0.3], [-10, 21, 0.1], [2, 21.6, -0.07], [15.2, 20.2, 0.6]] : [[-10.5, -21, 0.1], [1, -21.6, -0.1], [-10, 21, -0.12], [2, 21.6, 0.06], [13.4, 20.6, -0.3]];
    for (const [x, z, a] of at) {
      blot(ctx, box(x, z, 9.6, 7.4, a), T.panel, 0.5, 0.2);
      const c = Math.cos(a), s = Math.sin(a);
      for (const t of [-1.6, 1.6]) stroke(ctx, [{ x: x + c * t + s * 3.4, z: z + s * t - c * 3.4 }, { x: x + c * t - s * 3.4, z: z + s * t + c * 3.4 }], 0.2, T.shade, 0.08);
      stroke(ctx, [{ x: x - c * 4.5, z: z - s * 4.5 }, { x: x + c * 4.5, z: z + s * 4.5 }], 0.2, T.shade, 0.08);
    }
    if (v) { // the thrown panel is cracked; the plug lies beside its socket
      stroke(ctx, [{ x: 12.6, z: 18.4 }, { x: 14.8, z: 19.8 }, { x: 14.4, z: 21.2 }, { x: 17, z: 22.2 }], 0.3, T.chalk, 0.05);
      const cord: P2[] = [];
      for (let i = 0; i <= 16; i++) { const t = i / 16; cord.push({ x: -16 - t * 8.5 + Math.sin(t * 15) * 1.1, z: -9.5 - t * 5.5 + Math.cos(t * 12) * 1.3 }); }
      stroke(ctx, cord, 0.5, INK, 0.1);
      blot(ctx, box(-25.6, -15.6, 3.2, 2.4, 0.5, 0.5), T.chalk, 0.4, 0.1);
      for (const s of [-0.6, 0.6]) stroke(ctx, [{ x: -26.9 - s * 0.5, z: -16.6 + s }, { x: -28.3 - s * 0.5, z: -17.4 + s }], 0.3, INK, 0.02);
      blot(ctx, box(-29.4, -11.6, 3.6, 3.6, 0.2, 0.6), T.hullShade, 0.4, 0.1);
      for (const s of [-0.6, 0.6]) { ctx.beginPath(); ctx.arc(-29.4 + s, -11.6, 0.3, 0, TAU); ctx.fillStyle = INK; ctx.fill(); }
    } else { // the turbine: three limp blades, not a breath of wind
      const x = 15.5, z = -20.4;
      for (let i = 0; i < 3; i++) { const a = 0.5 + (i / 3) * TAU, c = Math.cos(a), s = Math.sin(a); blot(ctx, [{ x, z }, { x: x + c * 3 - s * 1.5, z: z + s * 3 + c * 1.5 }, { x: x + c * 7.4, z: z + s * 7.4 }, { x: x + c * 3 + s * 0.5, z: z + s * 3 - c * 0.5 }], T.chalk, 0.42, 0.12); }
      blot(ctx, circle(x, z, 1.3, 12), T.maroon, 0.35, 0.06);
      const web = [0.9, 1.7].map(r => Array.from({ length: 5 }, (_, i) => ({ x: x + 5.6 + Math.cos(2.2 + i * 0.32) * r * 2.4, z: z + 4.4 + Math.sin(2.2 + i * 0.32) * r * 2.4 })));
      for (const w of web) stroke(ctx, w, 0.16, INK, 0.03); // a cobweb between blade and mast
    }
    ctx.save(); ctx.rotate(tilt);
    blot(ctx, box(0, 0, 36, 31.6, 0, 1.4), T.hull, 0.65, 0.3);
    dots(ctx, wob(box(0, 14.4, 36, 3, 0), 0.2), T.hullShade, 1, 0.3);
    rivets(ctx, box(0, 0, 33.6, 29.2, 0));
    ctx.restore();
  }
  // The roof under the Control Modules: Tom's stamp, pale, and a dotted box "stick here".
  stamp(ctx, 0, 0, 7.6, tilt * 2.2 - 0.2, '#e3cdbd');
  ctx.save(); ctx.strokeStyle = 'rgba(42,32,48,0.55)'; ctx.lineWidth = 0.3; ctx.setLineDash([1.6, 1.2]); ctx.strokeRect(-14.4, -12.4, 28.8, 24.8); ctx.restore();

  for (const s of L.inputs) { tag(ctx, s.x, s.z, s.r, null); symbol(ctx, s.material, s.x, s.z + (s.material === 'ore' ? s.r * 0.08 : 0), s.r * 1.46); }
  const o = L.product;
  if (o.material) { tag(ctx, o.x, o.z, o.r, null); ink(ctx, wob(circle(o.x, o.z, o.r - 1.1, 24), 0.15), 0.25, true, T.maroon); symbol(ctx, o.material, o.x, o.z, o.r * 1.4); }
  else {
    blot(ctx, circle(o.x, o.z, o.r, 26), T.slate, 0.6, 0.22);
    bolt(ctx, o.x - 1.3, o.z + 0.4, 12.6, { fill: POWER_YELLOW, stroke: INK, width: 0.4 });
    plus(ctx, o.x + 4.3, o.z - 3.7, 4.4, T.chalk, 1.1);
  }
  for (const b of L.bolts) { blot(ctx, box(b.x, b.z, 6.3, 9, (n1(b.x * 3, b.z) - 0.5) * 0.3, 1), T.slate, 0.45, 0.12); bolt(ctx, b.x, b.z, L.boltSize, { fill: POWER_YELLOW, stroke: INK, width: 0.3 }); }
  if (k === 'plateFact' && v) bootprints(ctx, [{ x: -14, z: 20 }, { x: -19, z: 24 }, { x: -17, z: 28.5 }]);
  stamp(ctx, k === 'sphereFact' ? -12 : k === 'tesseractFact' ? -10.4 : 12.4, k === 'tesseractFact' ? -19.4 : k === 'sphereFact' ? -16.8 : 15, 2.1, 0.3);
}

function mine(ctx: Ctx, p: PieceInfo, rng: () => number): void {
  const c = p.hexCentres[0]!, n = Number(p.kind.slice(-1));
  const dust = wob(blob(c.x, c.z, 26, rng, 0.05, 16), 0.3);
  trace(ctx, dust); ctx.fillStyle = T.dust; ctx.fill(); dots(ctx, dust, T.dustDark, 1.3, 0.3);
  // Benches drawn as wobbly rings, hatched on their walls.
  const outer = blot(ctx, blob(c.x, c.z, 23.2, rng, 0.04, 16), T.shade, 0.55, 0.3);
  ctx.save(); trace(ctx, outer); ctx.clip(); hatch(ctx, circle(c.x, c.z, 24, 20), 0.6, 1.3, 0.2); ctx.restore();
  blot(ctx, blob(c.x, c.z, 20.6, rng, 0.04, 16), '#b39db6', 0.45, 0.3);
  blot(ctx, blob(c.x, c.z, 17.6, rng, 0.04, 16), T.shade, 0.45, 0.3);
  // Plank chutes carry the ore out.
  for (const t of p.tracks) {
    const line = trackPath(p, t.pos), a = line[0]!, pts = [{ x: c.x + (a.x - c.x) * 0.86, z: c.z + (a.z - c.z) * 0.86 }, ...line], total = lineLength(pts);
    chute(ctx, pts, 1, { width: 4.8, fill: T.wood, arrows: false });
    { // the chute widens to a belt's width where it leaves the mine
      const end: P2[] = []; let run = 0;
      pts.forEach((q, i) => { if (i) run += Math.hypot(q.x - pts[i - 1]!.x, q.z - pts[i - 1]!.z); if (run > total - 3.5 - 7.5) end.push(q); });
      chute(ctx, end, 1, { fill: T.wood, arrows: false });
      const h = end[0]!, g = end[1]!, hl = Math.hypot(g.x - h.x, g.z - h.z) || 1;
      stroke(ctx, [{ x: h.x - ((g.z - h.z) / hl) * 3.4, z: h.z + ((g.x - h.x) / hl) * 3.4 }, { x: h.x + ((g.z - h.z) / hl) * 3.4, z: h.z - ((g.x - h.x) / hl) * 3.4 }], 0.55, INK, 0.08);
    }
    for (const q of walk(pts, 3.1, 1.6)) if (q.s < total - 9) stroke(ctx, [{ x: q.x - q.tz * 2.1, z: q.z + q.tx * 2.1 }, { x: q.x + q.tz * 2.1, z: q.z - q.tx * 2.1 }], 0.2, T.woodDark, 0.05);
    for (const q of walk(pts, 6.2, 2 + rng() * 3)) if (q.s < total - 10) icon(ctx, 'ore', q.x, q.z, 3.1, { fill: GREEN.ore, stroke: INK, width: 0.28 }, Math.atan2(q.tz, q.tx) + Math.PI / 2 + (rng() - 0.5) * 0.6);
    const e = pts[pts.length - 2]!, b = pts[pts.length - 3]!, l = Math.hypot(e.x - b.x, e.z - b.z) || 1, tx = (e.x - b.x) / l, tz = (e.z - b.z) / l, m = { x: e.x - tx * 3.3, z: e.z - tz * 3.3 };
    stroke(ctx, [{ x: m.x - tx * 1.2 + tz * 1.9, z: m.z - tz * 1.2 - tx * 1.9 }, { x: m.x + tx * 0.9, z: m.z + tz * 0.9 }, { x: m.x - tx * 1.2 - tz * 1.9, z: m.z - tz * 1.2 + tx * 1.9 }], 0.75, T.chalk, 0.1);
  }
  const hole = blot(ctx, blob(c.x, c.z, 14.6, rng, 0.05, 14), T.pit, 0.7, 0.3);
  ctx.save(); trace(ctx, hole); ctx.clip();
  const spiral: P2[] = []; for (let i = 0; i <= 60; i++) { const t = i / 60, a = t * 11 + n, r = 13.2 * (1 - t * 0.86); spiral.push({ x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r }); }
  stroke(ctx, spiral, 0.55, '#7a6584', 0.2);
  ctx.restore();
  for (let i = 0; i < 9; i++) { const a = i * 2.4 + n * 1.3, r = 3 + ((i * 3.7) % 8); icon(ctx, 'ore', c.x + Math.cos(a) * r, c.z + Math.sin(a) * r, 2.9, { fill: GREEN.ore, stroke: INK, width: 0.26 }, a); }
  // Each mine has its own find: a ladder that is too short, a fossil fish, a bone.
  const la = 2.5 + n * 1.25, lc = Math.cos(la), ls = Math.sin(la);
  for (const s of [-1.1, 1.1]) stroke(ctx, [{ x: c.x + lc * 7 - ls * s, z: c.z + ls * 7 + lc * s }, { x: c.x + lc * 19.5 - ls * s, z: c.z + ls * 19.5 + lc * s }], 0.5, T.woodDark, 0.12);
  for (let r = 8.4; r < 19.4; r += 1.9) stroke(ctx, [{ x: c.x + lc * r - ls * 1.2, z: c.z + ls * r + lc * 1.2 }, { x: c.x + lc * r + ls * 1.2, z: c.z + ls * r - lc * 1.2 }], 0.36, T.woodDark, 0.05);
  if (n >= 2) { // a fossil on the bench
    const fa = la + 2.4, fx = c.x + Math.cos(fa) * 19.2, fz = c.z + Math.sin(fa) * 19.2;
    ctx.save(); ctx.translate(fx, fz); ctx.rotate(fa + Math.PI / 2);
    if (n === 2) { stroke(ctx, [{ x: -3.4, z: 0 }, { x: 2.6, z: 0 }], 0.4, T.chalk, 0.06); for (let x = -2.2; x < 2.4; x += 1.1) stroke(ctx, [{ x: x + 0.3, z: -1.3 + Math.abs(x) * 0.2 }, { x, z: 0 }, { x: x + 0.3, z: 1.3 - Math.abs(x) * 0.2 }], 0.26, T.chalk, 0.04); blot(ctx, [{ x: 2.6, z: 0 }, { x: 4.4, z: -1.3 }, { x: 4.4, z: 1.3 }], T.chalk, 0.2, 0.05); blot(ctx, circle(-3.8, 0, 1, 10), T.chalk, 0.25, 0.05); }
    else { stroke(ctx, [{ x: -2.6, z: 0 }, { x: 2.6, z: 0 }], 1.1, T.chalk, 0.05); for (const [x, z] of [[-3, -0.7], [-3, 0.7], [3, -0.7], [3, 0.7]] as const) { ctx.beginPath(); ctx.arc(x, z, 0.85, 0, TAU); ctx.fillStyle = T.chalk; ctx.fill(); } }
    ctx.restore();
  }
  // The second half: two doormats for the meeple, and one, two or three pickaxes.
  for (const s of p.mineSlots) {
    blot(ctx, box(s.x + 0.7, s.z + 0.8, 22.6, 22.6, 0.03, 3), T.shade, 0, 0.3);
    blot(ctx, box(s.x, s.z, 22.6, 22.6, s.what === 'resource' ? -0.05 : 0.04, 3), T.chalk, 0.65, 0.3);
    ctx.save(); ctx.strokeStyle = T.maroon; ctx.lineWidth = 0.35; ctx.setLineDash([1.8, 1.3]); ctx.beginPath(); ctx.roundRect(s.x - 9.8, s.z - 9.8, 19.6, 19.6, 2); ctx.stroke(); ctx.restore();
    if (s.what === 'resource') {
      const m = s.material!;
      icon(ctx, m, s.x, s.z + (m === 'ore' ? 0.7 : 0), 14, { fill: GREEN[m], stroke: INK, width: 0.55 });
      plus(ctx, s.x, s.z + (m === 'ore' ? 1.6 : 0), 5.8, m === 'sphere' ? T.chalk : INK, 1.25);
    } else {
      const q = s.squares!, off = 0.13 * 15 * (q - 1) * 0.5;
      stackedSquares(ctx, s.x, s.z, q, 15, { fill: UPGRADE_BLUE, stroke: INK, width: 0.45 });
      plus(ctx, s.x + off, s.z + off, 5.6, INK, 1.2);
    }
  }
  const first = p.kind === 'mine-1', px = first ? 42 : 34.4, pz = first ? -22 : 22.5;
  for (let i = 0; i < n; i++) {
    const x = px + (i - (n - 1) / 2) * 7, a = -0.5 + i * 0.5;
    stroke(ctx, [{ x: x - Math.cos(a) * 3, z: pz - Math.sin(a) * 3 }, { x: x + Math.cos(a) * 3, z: pz + Math.sin(a) * 3 }], 0.7, T.woodDark, 0.06);
    const hx = x + Math.cos(a) * 3, hz = pz + Math.sin(a) * 3;
    stroke(ctx, [{ x: hx + Math.sin(a) * 2.6 - Math.cos(a) * 0.9, z: hz - Math.cos(a) * 2.6 - Math.sin(a) * 0.9 }, { x: hx + Math.cos(a) * 0.3, z: hz + Math.sin(a) * 0.3 }, { x: hx - Math.sin(a) * 2.6 - Math.cos(a) * 0.9, z: hz + Math.cos(a) * 2.6 - Math.sin(a) * 0.9 }], 0.8, T.slate, 0.05);
  }
  stamp(ctx, first ? 53 : 30, first ? -14 : -22, 3, -0.3);
  // A wheelbarrow tipped over, and the way the crew walks to the pit.
  const wx = first ? 52 : 47, wz = first ? 21.5 : -21;
  if (!first) bootprints(ctx, [{ x: 24, z: 14 }, { x: 14, z: 17.5 }, { x: 3, z: 15 }, { x: -6, z: 10.5 }]);
  stroke(ctx, [{ x: wx - 4.6, z: wz - 2.2 }, { x: wx - 0.6, z: wz - 1.2 }], 0.45, T.woodDark, 0.05); stroke(ctx, [{ x: wx - 4.6, z: wz + 1.6 }, { x: wx - 0.6, z: wz + 1.2 }], 0.45, T.woodDark, 0.05);
  blot(ctx, [{ x: wx - 1, z: wz - 2.2 }, { x: wx + 3, z: wz - 1.5 }, { x: wx + 3, z: wz + 1.5 }, { x: wx - 1, z: wz + 2.2 }], T.metal, 0.45, 0.12);
  blot(ctx, box(wx + 4.2, wz, 2.2, 1, 0, 0.4), T.slate, 0.3, 0.05);
  for (const [dx, dz, a] of [[-1.2, 4.2, 0.3], [1.6, 5, 2], [0.2, 6.6, 4]] as const) icon(ctx, 'ore', wx + dx, wz + dz * (first ? -0.55 : 1) + (first ? -1 : 0), 2.6, { fill: GREEN.ore, stroke: INK, width: 0.24 }, a);
}

/** What lies about on open ground: a joke for each variant. */
function vignette(ctx: Ctx, p: PieceInfo, variant: number, rng: () => number): void {
  const a = rng() * TAU, d = between(rng, 0, 5), x = Math.cos(a) * d, z = Math.sin(a) * d;
  if (variant === 0) { // a parcel nobody collected
    parachute(ctx, x - 5, z - 4, 5.6, 0.6, { x: x + 2.4, z: z + 2.6 });
    crate(ctx, x + 3.4, z + 3.6, 5.6, 0.35); stamp(ctx, x + 3.6, z + 3.4, 1.7, 0.35);
  } else if (variant === 1) { // the landing cross, and where it really came down
    blot(ctx, circle(x, z, 7.4, 26), null, 0.5, 0.3);
    ink(ctx, wob(circle(x, z, 7.4, 26), 0.3), 0.9, true, T.chalk);
    for (const t of [0.78, -0.78]) stroke(ctx, [{ x: x - Math.cos(t) * 5.6, z: z - Math.sin(t) * 5.6 }, { x: x + Math.cos(t) * 5.6, z: z + Math.sin(t) * 5.6 }], 1.5, T.chalk, 0.2);
    const q = { x: x + 12.5, z: z + 6.5 };
    blot(ctx, blob(q.x, q.z, 4, rng, 0.12, 9), T.shade, 0.5, 0.2); cracks(ctx, p, rng, 4.4, 7.6, 6, q.x, q.z);
  } else if (variant === 2) { // somebody walked in a circle
    const ring = circle(x, z, 9.5, 30); bootprints(ctx, [...ring, ring[0]!, ring[1]!]);
    blot(ctx, blob(x, z, 2.6, rng, 0.2, 7), T.shade, 0.45, 0.15); stroke(ctx, [{ x: x - 1, z: z - 0.6 }, { x: x + 0.4, z: z + 0.5 }], 0.25);
  } else if (variant === 3) { // a rocket that did not make it
    blot(ctx, blob(x, z, 6.4, rng, 0.1, 10), T.shade, 0.5, 0.25); cracks(ctx, p, rng, 6.8, 11, 7, x, z);
    blot(ctx, [{ x: x - 2.2, z: z + 1 }, { x: x + 0.6, z: z - 5.4 }, { x: x + 3, z: z - 3.4 }, { x: x + 2.4, z: z + 1.6 }], T.hull, 0.5, 0.15);
    blot(ctx, [{ x: x + 0.6, z: z - 5.4 }, { x: x + 3, z: z - 3.4 }, { x: x + 3.4, z: z - 7 }], T.pink, 0.45, 0.1);
    for (let i = 0; i < 3; i++) blot(ctx, circle(x + 5 + i * 2.6, z - 8 - i * 1.6, 1 + i * 0.5, 12), T.chalk, 0.3, 0.2);
  } else if (variant === 4) { // the pioneers' picnic, left in a hurry
    const cloth = wob(resample(box(x, z, 11, 9, 0.3), true), 0.25);
    trace(ctx, cloth); ctx.fillStyle = T.chalk; ctx.fill();
    ctx.save(); trace(ctx, cloth); ctx.clip(); ctx.fillStyle = T.pink; for (let i = -6; i < 6; i += 2) for (let j = -6; j < 6; j += 2) { if ((i + j) % 4 === 0) { ctx.save(); ctx.translate(x, z); ctx.rotate(0.3); ctx.fillRect(i * 1.1, j * 1.1, 2.2, 2.2); ctx.restore(); } } ctx.restore();
    ink(ctx, cloth, 0.45, true);
    blot(ctx, circle(x - 1.6, z + 0.6, 1.6, 12), T.hull, 0.35, 0.08); blot(ctx, box(x + 2.4, z - 1.4, 1.6, 3.4, 0.9, 0.6), T.metal, 0.35, 0.08);
    bootprints(ctx, [{ x: x + 6, z: z + 5 }, { x: x + 10, z: z + 8.6 }, { x: x + 15.6, z: z + 9.6 }]);
  } else { // spare parts that were left over
    cog(ctx, x - 3, z + 1, 3.4, 8, T.metal, 0.3); cog(ctx, x + 3.2, z - 2.6, 2.1, 6, T.pink, 0.1);
    stroke(ctx, [{ x: x + 2, z: z + 4.6 }, { x: x + 7.4, z: z + 3.2 }], 1.2, INK, 0.06); stroke(ctx, [{ x: x + 2, z: z + 4.6 }, { x: x + 7.4, z: z + 3.2 }], 0.6, T.metal, 0.06);
    blot(ctx, circle(x + 8.4, z + 2.9, 1.3, 10), T.metal, 0.35, 0.06);
    const coil: P2[] = []; for (let i = 0; i <= 30; i++) { const t = i / 30; coil.push({ x: x - 8 + t * 5 + Math.cos(t * 26) * 1.1, z: z - 5 + Math.sin(t * 26) * 1.1 }); }
    stroke(ctx, coil, 0.3, INK, 0.03);
  }
}

const design: FlatDesign = {
  type: 'flat', id: 'flat-tom', name: "One-Eyed Tom's Delivery", group: 'planet',
  blurb: 'A hand-inked comic: every building was dropped from orbit and sits crooked in its own crater, with skid marks, cracked ground, patched chutes and Tom\'s one-eyed stamp on the roof. Lilac ground, ochre dust, halftone dots; a small joke on every tile.',
  variants: { blank: 6, plateFact: 2, sphereFact: 2, tesseractFact: 2, powerPlant: 2 },
  look: { core: '#b9a58f', cutLine: 0.25, faceRoughness: 0.8, table: { color: '#33283a', roughness: 0.9 }, background: '#211a27' },
  draw(ctx, p, variant, rng) {
    ctx.fillStyle = T.ground;
    ctx.fillRect(-80, -50, 160, 100);
    const built = isBuilding(p), mineP = isMine(p);
    // The ground: patches of halftone shade, pebbles and little ticks of the pen, all well inside the edge.
    const clear = (x: number, z: number, m: number): boolean => edgeFrame(p, x, z).d > m && (!built || Math.hypot(x, z) > 28.5) && (!mineP || (Math.hypot(x - p.hexCentres[0]!.x, z) > 27 && p.mineSlots.every(s => Math.hypot(x - s.x, z - s.z) > 15)));
    for (const q of poissonPoints(p, rng, 19, { margin: 12, max: built ? 0 : 5 })) if (clear(q.x, q.z, 12)) dots(ctx, wob(blob(q.x, q.z, between(rng, 4.5, 7.5), rng, 0.25, 8), 0.2), T.shade, 1.2, 0.3);
    for (const q of poissonPoints(p, rng, 6.5, { margin: 5 })) {
      if (!clear(q.x, q.z, 5) || portDistance(p, q.x, q.z) < 5.5) continue;
      const k = rng();
      if (k < 0.5) stroke(ctx, [{ x: q.x - 1.1, z: q.z }, { x: q.x + 1.1, z: q.z + (rng() - 0.5) * 0.5 }], 0.26, T.shade, 0.1);
      else if (k < 0.8) blot(ctx, blob(q.x, q.z, between(rng, 0.5, 1), rng, 0.2, 6), T.dust, 0.26, 0.05);
      else { blot(ctx, blob(q.x, q.z, between(rng, 1.1, 2), rng, 0.12, 8), T.shade, 0.32, 0.1); stroke(ctx, [{ x: q.x - 0.9, z: q.z - 0.5 }, { x: q.x - 0.2, z: q.z - 0.9 }], 0.2); }
    }
    if (p.kind === 'blank') {
      // a drift of ochre dust under the joke
      const big = variant % 2 === 0;
      for (let i = 0; i < (big ? 1 : 2); i++) {
        const drift = wob(blob((rng() - 0.5) * (big ? 10 : 26), (rng() - 0.5) * (big ? 10 : 22), big ? between(rng, 13, 18) : between(rng, 5, 8), rng, 0.24, 9), 0.3);
        trace(ctx, drift); ctx.fillStyle = T.dust; ctx.fill(); dots(ctx, drift, T.dustDark, 1.3, 0.28);
      }
      ctx.save(); ctx.scale(1.3, 1.3); vignette(ctx, p, variant, rng); ctx.restore();
      for (const q of p.ports) socket(ctx, q);
    }
    if (built) building(ctx, p, variant, rng);
    if (mineP) mine(ctx, p, rng);
    printGrain(ctx, p, 0.42, 10, 52);
  },
};
export default design;
