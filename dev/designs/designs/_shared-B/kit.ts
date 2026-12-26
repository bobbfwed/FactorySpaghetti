// Drawing kit shared by the three flat "other worlds" designs (flat-trattoria, flat-circuit,
// flat-woodblock). Everything is in millimetres on a canvas whose transform the viewer has set;
// nothing here knows about a style.

import { edgeFrame, makeRng } from '../../lib/noise';
import type { Material, P2, PieceInfo, Port, Stub } from '../../lib/types';

export type Ctx = CanvasRenderingContext2D;
export type Rng = () => number;
export const TAU = Math.PI * 2;

/** The game's four greens (src/ui/materialColors.ts) and the power yellow. */
export const GREEN: Readonly<Record<Material, string>> = { ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218' };
export const POWER = '#ffd21a';
export const UPGRADE_BLUE = '#1690d2';

/** Canvas pixels per millimetre now, whatever the turn. */
export const scaleOf = (ctx: Ctx): number => { const m = ctx.getTransform(); return Math.hypot(m.a, m.b); };

/** Draw `fn` with a soft halo of `blur` mm round what it draws: contact shadow (light from above) or glow. */
export function halo(ctx: Ctx, color: string, blur: number, fn: () => void): void {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = blur * scaleOf(ctx);
  ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
  fn();
  ctx.restore();
}

/** Draw `fn` blurred by `blur` mm (soft powder, mist, glow). */
export function blurred(ctx: Ctx, blur: number, fn: () => void): void {
  ctx.save();
  ctx.filter = `blur(${(blur * scaleOf(ctx)).toFixed(2)}px)`;
  fn();
  ctx.restore();
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgba = (hex: string, a: number): string => { const [r, g, b] = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; };
/** Lighter (k > 0, towards white) or darker (k < 0, towards black) by |k| (0..1). */
export function tone(hex: string, k: number): string {
  const c = hexToRgb(hex), t = k > 0 ? 255 : 0, a = Math.abs(k);
  return `rgb(${c.map(v => Math.round(v + (t - v) * a)).join(',')})`;
}
/** Mix of two '#rrggbb' as '#rrggbb'. */
export function blend(a: string, b: string, t: number): string {
  const p = hexToRgb(a), q = hexToRgb(b);
  return '#' + p.map((v, i) => Math.round(v + (q[i]! - v) * t).toString(16).padStart(2, '0')).join('');
}

export function linear(ctx: Ctx, x0: number, z0: number, x1: number, z1: number, stops: readonly (readonly [number, string])[]): CanvasGradient {
  const g = ctx.createLinearGradient(x0, z0, x1, z1);
  for (const [t, c] of stops) g.addColorStop(t, c);
  return g;
}
export function radial(ctx: Ctx, x: number, z: number, r0: number, r1: number, stops: readonly (readonly [number, string])[], fx = x, fz = z): CanvasGradient {
  const g = ctx.createRadialGradient(fx, fz, r0, x, z, r1);
  for (const [t, c] of stops) g.addColorStop(t, c);
  return g;
}

export const circle = (ctx: Ctx | Path2D, x: number, z: number, r: number): void => { if ('beginPath' in ctx) ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); };
export function fillCircle(ctx: Ctx, x: number, z: number, r: number, fill: string | CanvasGradient): void { ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); ctx.fillStyle = fill; ctx.fill(); }
export function strokeCircle(ctx: Ctx, x: number, z: number, r: number, stroke: string | CanvasGradient, width: number): void { ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
/** A rounded rectangle path, centred on (x, z). */
export function box(ctx: Ctx, x: number, z: number, w: number, h: number, r = 0): void { ctx.beginPath(); ctx.roundRect(x - w / 2, z - h / 2, w, h, Math.min(r, w / 2, h / 2)); }

/** A regular polygon path: n corners, radius r, first corner at angle `turn`. */
export function ngon(ctx: Ctx, x: number, z: number, r: number, n: number, turn = 0): void {
  ctx.beginPath();
  for (let i = 0; i < n; i++) { const a = turn + (i * TAU) / n; if (i) ctx.lineTo(x + Math.cos(a) * r, z + Math.sin(a) * r); else ctx.moveTo(x + Math.cos(a) * r, z + Math.sin(a) * r); }
  ctx.closePath();
}

/** A closed, smooth, slightly irregular outline: radius r, `n` knots moved by up to ±amp (fraction of r). */
export function blob(ctx: Ctx, x: number, z: number, r: number, rng: Rng, amp = 0.18, n = 9, squash = 1, turn = 0): void {
  const pts: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i * TAU) / n, k = r * (1 + (rng() * 2 - 1) * amp);
    const px = Math.cos(a) * k, pz = Math.sin(a) * k * squash;
    pts.push({ x: x + px * Math.cos(turn) - pz * Math.sin(turn), z: z + px * Math.sin(turn) + pz * Math.cos(turn) });
  }
  closedCurve(ctx, pts);
}
/** A closed smooth curve through the middles of the knots' sides. */
export function closedCurve(ctx: Ctx, pts: readonly P2[]): void {
  const n = pts.length;
  ctx.beginPath();
  const m = (a: P2, b: P2): P2 => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
  const s = m(pts[n - 1]!, pts[0]!);
  ctx.moveTo(s.x, s.z);
  for (let i = 0; i < n; i++) { const e = m(pts[i]!, pts[(i + 1) % n]!); ctx.quadraticCurveTo(pts[i]!.x, pts[i]!.z, e.x, e.z); }
  ctx.closePath();
}
/** An open smooth curve through knots. */
export function curve(ctx: Ctx, pts: readonly P2[]): void {
  ctx.beginPath();
  pts.forEach((p, i) => {
    if (i === 0) ctx.moveTo(p.x, p.z);
    else if (i < pts.length - 1) { const q = pts[i + 1]!; ctx.quadraticCurveTo(p.x, p.z, (p.x + q.x) / 2, (p.z + q.z) / 2); }
    else ctx.lineTo(p.x, p.z);
  });
}

/** Run `fn` in a frame moved to (x, z) and turned by `turn`. */
export function at(ctx: Ctx, x: number, z: number, turn: number, fn: () => void): void {
  ctx.save(); ctx.translate(x, z); if (turn) ctx.rotate(turn); fn(); ctx.restore();
}

export const rngFrom = (seed: number): Rng => makeRng(seed >>> 0);
export const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length) % list.length]!;
export const between = (rng: Rng, a: number, b: number): number => a + (b - a) * rng();

/** A place along a stub: s mm in from its start (2.17 mm inside the edge), `side` mm to its left. */
export function along(stub: Stub, s: number, side = 0): P2 {
  return { x: stub.start.x + stub.dir.x * s - stub.dir.z * side, z: stub.start.z + stub.dir.z * s + stub.dir.x * side };
}
export const stubAngle = (stub: Stub): number => Math.atan2(stub.dir.z, stub.dir.x);

export const beltPorts = (p: PieceInfo): Port[] => p.ports.filter(q => q.role === 'belt');
/** Angle of a port's inward direction (from the edge into the piece). */
export const inward = (q: Port): number => Math.atan2(-q.nz, -q.nx);

/** The different materials a building takes in, cheapest first (as printed beside its inputs). */
export function inputKinds(p: PieceInfo): Material[] {
  const order: Material[] = ['ore', 'plate', 'sphere', 'tesseract'], seen = new Set<Material>();
  for (const r of p.recipe?.inputs ?? []) for (const m of r) seen.add(m);
  return order.filter(m => seen.has(m));
}

/**
 * Paint a see-through layer from a function of the place: `f` returns [r, g, b, alpha 0..1] or null.
 * `res` pixels per mm are worked out (never more than the canvas has); `area` limits the work.
 */
export function paintVeil(ctx: Ctx, info: PieceInfo, f: (x: number, z: number) => readonly [number, number, number, number] | null, res = 5, area?: { x0: number; z0: number; x1: number; z1: number }): void {
  const px = Math.min(res, scaleOf(ctx));
  const hx = Math.max(...info.outline.map(p => p.x)) + 3.5, hz = Math.max(...info.outline.map(p => p.z)) + 3.5;
  const x0 = Math.max(-hx, area?.x0 ?? -hx), x1 = Math.min(hx, area?.x1 ?? hx), z0 = Math.max(-hz, area?.z0 ?? -hz), z1 = Math.min(hz, area?.z1 ?? hz);
  const w = Math.ceil((x1 - x0) * px), h = Math.ceil((z1 - z0) * px);
  if (w < 1 || h < 1) return;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!, img = g.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = (i + 0.5) / px + x0, z = (j + 0.5) / px + z0;
    if (edgeFrame(info, x, z).d < -3.6) continue;
    const v = f(x, z);
    if (!v || v[3] <= 0) continue;
    const k = (j * w + i) * 4;
    img.data[k] = v[0]; img.data[k + 1] = v[1]; img.data[k + 2] = v[2]; img.data[k + 3] = Math.round(Math.min(1, v[3]) * 255);
  }
  g.putImageData(img, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, x0, z0, w / px, h / px);
  ctx.restore();
}

/** A line parallel to `pts`, `off` mm to its left, with mitred corners (for bundles of lanes that turn together). */
export function offsetLine(pts: readonly P2[], off: number): P2[] {
  const n = pts.length, out: P2[] = [];
  const dir = (a: P2, b: P2): P2 => { const l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return { x: (b.x - a.x) / l, z: (b.z - a.z) / l }; };
  for (let i = 0; i < n; i++) {
    const d0 = i > 0 ? dir(pts[i - 1]!, pts[i]!) : dir(pts[0]!, pts[1]!), d1 = i < n - 1 ? dir(pts[i]!, pts[i + 1]!) : d0;
    // Left normals of both sides; the mitre lies along their sum.
    const n0 = { x: d0.z, z: -d0.x }, n1 = { x: d1.z, z: -d1.x };
    const mx = n0.x + n1.x, mz = n0.z + n1.z, ml = Math.hypot(mx, mz) || 1, cos = (mx / ml) * n0.x + (mz / ml) * n0.z;
    const k = off / Math.max(0.3, cos);
    out.push({ x: pts[i]!.x + (mx / ml) * k, z: pts[i]!.z + (mz / ml) * k });
  }
  return out;
}
export function line(ctx: Ctx, pts: readonly P2[], close = false): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
  if (close) ctx.closePath();
}

/** Where the signs of a building go, clear of stubs, materials and the module square. */
export interface SignSpots { readonly inputs: P2; readonly product: P2; readonly power: P2 }
export function signSpots(_p: PieceInfo): SignSpots {
  return { inputs: { x: -26.3, z: -3.6 }, product: { x: 26.3, z: -4.2 }, power: { x: 0, z: -19.4 } };
}

/** A place given by an edge of the piece: `u` mm along it from its middle (towards its end corner), `d` mm inside it. */
export function edgePoint(e: { readonly a: P2; readonly b: P2; readonly nx: number; readonly nz: number }, u: number, d: number): P2 {
  const mx = (e.a.x + e.b.x) / 2, mz = (e.a.z + e.b.z) / 2;
  return { x: mx - e.nz * u - e.nx * d, z: mz + e.nx * u - e.nz * d };
}
