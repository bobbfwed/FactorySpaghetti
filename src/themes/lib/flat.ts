// Painting helpers for flat (chit board) designs. ctx is in millimetres: x right, y = the model
// frame's z, origin at the piece's centre. Colours are CSS colours.

import { clamp, edgeFrame } from './noise';
import type { Material, P2, PieceInfo, Stub } from './types';

type Ctx = CanvasRenderingContext2D;
export type Rgb = readonly [number, number, number];
export type Paint = string | CanvasGradient | CanvasPattern;
export interface ShapeStyle { fill?: Paint; stroke?: Paint; width?: number }

export function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const css = (c: Rgb, alpha = 1): string => `rgba(${c.map(v => Math.round(clamp(v, 0, 255))).join(',')},${alpha})`;
/** Mix two '#rrggbb' colours: t 0 = a, 1 = b. */
export function mix(a: string, b: string, t: number): string {
  const p = rgb(a), q = rgb(b);
  return css([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
}
/** A colour ramp: value 0..1 to RGB through any number of '#rrggbb' stops [value, colour]. */
export function ramp(stops: readonly (readonly [number, string])[]): (v: number) => Rgb {
  const s = stops.map(([v, c]) => [v, rgb(c)] as const);
  return (v) => {
    let i = 1;
    while (i < s.length - 1 && v > s[i]![0]) i++;
    const [v0, a] = s[i - 1]!, [v1, b] = s[i]!, t = clamp((v - v0) / (v1 - v0 || 1));
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  };
}

function fillStroke(ctx: Ctx, s: ShapeStyle): void {
  if (s.fill) { ctx.fillStyle = s.fill; ctx.fill(); }
  if (s.stroke) { ctx.strokeStyle = s.stroke; ctx.lineWidth = s.width ?? 0.5; ctx.stroke(); }
}

/** Corners of the piece's outline moved outwards by `grow` mm (negative: inwards). Sharp corners. */
export function outlinePoints(info: PieceInfo, grow = 0): P2[] {
  const n = info.edges.length;
  return info.edges.map((e, i) => {
    const f = info.edges[(i + n - 1) % n]!; // the edge before: both meet at e.a
    const det = f.nx * e.nz - f.nz * e.nx;
    return { x: e.a.x + (grow * (e.nz - f.nz)) / det, z: e.a.z + (grow * (f.nx - e.nx)) / det };
  });
}

/** Begin a path along the piece's outline, grown by `grow` mm, its corners rounded by `round` mm. */
export function hexPath(ctx: Ctx | Path2D, info: PieceInfo, grow = 0, round = 0): void {
  const p = outlinePoints(info, grow), n = p.length;
  if ('beginPath' in ctx) ctx.beginPath();
  if (round <= 0) p.forEach((q, i) => (i ? ctx.lineTo(q.x, q.z) : ctx.moveTo(q.x, q.z)));
  else {
    const m = { x: (p[n - 1]!.x + p[0]!.x) / 2, z: (p[n - 1]!.z + p[0]!.z) / 2 };
    ctx.moveTo(m.x, m.z);
    p.forEach((q, i) => { const r = p[(i + 1) % n]!; ctx.arcTo(q.x, q.z, r.x, r.z, round); });
  }
  ctx.closePath();
}

/** Fill the whole face, bleed included. */
export function fillFace(ctx: Ctx, info: PieceInfo, fill: Paint): void { hexPath(ctx, info, 4); ctx.fillStyle = fill; ctx.fill(); }

/**
 * Paint every pixel from a function of the place (mm): ground, sky, texture. `f` gets the point and
 * returns RGB (0-255), or null for nothing there. `res` = pixels per mm worked out (default 7; the
 * result is scaled up smoothly, and drawn finer than that only if the picture itself is).
 */
export function paintField(ctx: Ctx, info: PieceInfo, f: (x: number, z: number) => Rgb | null, res = 7): void {
  const px = Math.min(res, ctx.getTransform().a);
  const hx = Math.max(...info.outline.map(p => p.x)) + 3.5, hz = Math.max(...info.outline.map(p => p.z)) + 3.5;
  const w = Math.ceil(hx * 2 * px), h = Math.ceil(hz * 2 * px);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!, img = g.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = (i + 0.5) / px - hx, z = (j + 0.5) / px - hz;
    if (Math.abs(x) > hx || edgeFrame(info, x, z).d < -3.6) continue;
    const v = f(x, z);
    if (!v) continue;
    const k = (j * w + i) * 4;
    img.data[k] = v[0]; img.data[k + 1] = v[1]; img.data[k + 2] = v[2]; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, -hx, -hz, w / px, h / px);
  ctx.restore();
}

/**
 * A stub's bar from the tile's edge (or past it: `out` mm) to the module square, with an arrow head
 * across it as printed today: into the building on an input, out of it on the output.
 */
export function strokeStub(ctx: Ctx, stub: Stub, style: { color: Paint; width?: number; out?: number; into?: number; arrow?: Paint | null; arrowAt?: number }): void {
  const w = style.width ?? 6.6, out = style.out ?? 0, into = style.into ?? 0;
  const at = (s: number): P2 => ({ x: stub.start.x + stub.dir.x * s, z: stub.start.z + stub.dir.z * s });
  ctx.save();
  ctx.lineCap = 'butt';
  ctx.strokeStyle = style.color;
  ctx.lineWidth = w;
  ctx.beginPath();
  // The bar ends on the printed line's start, 2.17 mm in; `out` moves it towards and past the edge.
  const a = at(-out), b = at(stub.length + into);
  ctx.moveTo(a.x, a.z); ctx.lineTo(b.x, b.z);
  ctx.stroke();
  if (style.arrow !== null) {
    const s = stub.kind === 'input' ? 1 : -1; // which way the arrow points along dir
    const c = at(style.arrowAt ?? stub.length * 0.5);
    ctx.translate(c.x, c.z);
    ctx.rotate(Math.atan2(stub.dir.z * s, stub.dir.x * s));
    ctx.strokeStyle = style.arrow ?? style.color;
    ctx.lineWidth = w * 0.3;
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(-w * 0.62, -w * 0.95); ctx.lineTo(w * 0.3, 0); ctx.lineTo(-w * 0.62, w * 0.95);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * The game's material symbols, `size` mm across: rounded triangle, parallelogram, circle, four-point
 * star (the shapes of src/ui/icons.ts), centred on (x, z), turned by `turn` radians.
 */
export function icon(ctx: Ctx, what: Material, x: number, z: number, size: number, style: ShapeStyle, turn = 0): void {
  const p = new Path2D(ICON_PATH[what]);
  const k = size / 20, m = new DOMMatrix().translate(x, z).rotate((turn * 180) / Math.PI).scale(k).translate(-12, -12);
  const q = new Path2D();
  q.addPath(p, m);
  if (style.fill) { ctx.fillStyle = style.fill; ctx.fill(q); }
  if (style.stroke) { ctx.strokeStyle = style.stroke; ctx.lineWidth = style.width ?? 0.5; ctx.lineJoin = 'round'; ctx.stroke(q); }
}
/** On a 24 x 24 grid, as SVG paths (usable in new Path2D too). */
export const ICON_PATH: Readonly<Record<Material, string>> = {
  ore: 'M12 3.2c.6 0 1.1.3 1.4.8l8 13.7c.6 1-.1 2.3-1.3 2.3H3.9c-1.2 0-1.9-1.3-1.3-2.3l8-13.7c.3-.5.8-.8 1.4-.8z',
  plate: 'M8.2 5.5h13c.9 0 1.4.9 1 1.6l-5.5 10.6c-.2.5-.7.8-1.2.8h-13c-.9 0-1.4-.9-1-1.6L7 6.3c.2-.5.7-.8 1.2-.8z',
  sphere: 'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18z',
  tesseract: 'M12 2.5l2.3 7.2 7.2 2.3-7.2 2.3L12 21.5l-2.3-7.2L2.5 12l7.2-2.3z',
};

/** The power bolt, `size` mm tall. */
export function bolt(ctx: Ctx, x: number, z: number, size: number, style: ShapeStyle, turn = 0): void {
  ctx.save();
  ctx.translate(x, z); ctx.rotate(turn); ctx.scale(size / 14.8, size / 14.8); ctx.translate(-10.6, -12);
  ctx.beginPath();
  for (const [i, [a, b]] of ([[13.6, 4.6], [7.6, 13], [11.2, 13], [9.6, 19.4], [16.2, 10.4], [12.5, 10.4], [14.4, 4.6]] as const).entries()) if (i) ctx.lineTo(a, b); else ctx.moveTo(a, b);
  ctx.closePath();
  ctx.lineJoin = 'round';
  fillStroke(ctx, style.width ? { ...style, width: (style.width * 14.8) / size } : style);
  ctx.restore();
}

/** The upgrade symbol: `n` rounded squares fanned down to the right, the last on top; `size` mm across in all. */
export function stackedSquares(ctx: Ctx, x: number, z: number, n: number, size: number, style: ShapeStyle): void {
  const step = size * 0.13, s = size - step * (n - 1);
  for (let i = 0; i < n; i++) {
    ctx.beginPath();
    ctx.roundRect(x - size / 2 + i * step, z - size / 2 + i * step, s, s, s * 0.16);
    fillStroke(ctx, style);
  }
}

export function plus(ctx: Ctx, x: number, z: number, size: number, color: Paint, width = size * 0.18): void {
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(x - size / 2, z); ctx.lineTo(x + size / 2, z); ctx.moveTo(x, z - size / 2); ctx.lineTo(x, z + size / 2);
  ctx.stroke();
  ctx.restore();
}

/** A line through points, smooth (`curve`) or straight. */
export function polyline(ctx: Ctx, pts: readonly P2[], curve = false): void {
  ctx.beginPath();
  pts.forEach((p, i) => {
    if (i === 0) ctx.moveTo(p.x, p.z);
    else if (curve && i < pts.length - 1) { const q = pts[i + 1]!; ctx.quadraticCurveTo(p.x, p.z, (p.x + q.x) / 2, (p.z + q.z) / 2); }
    else ctx.lineTo(p.x, p.z);
  });
}

// ── Ways: inputs, outputs and mine exits, drawn along Stub.path and Track.points ────────────────

/** How far apart the arrows of a way stand (mm). The first stands half of it in from the tile's edge, so the rhythm runs on across every seam. */
export const WAY_PITCH = 5.4;

/** A line made longer at both ends, straight on: `before` and `after` in mm (negative: made shorter). */
export function runOn(pts: readonly P2[], before: number, after: number): P2[] {
  const grow = (l: readonly P2[], d: number): P2[] => {
    const a = l[0]!, b = l[1]!, n = Math.hypot(a.x - b.x, a.z - b.z) || 1;
    if (d > 0) return [{ x: a.x + ((a.x - b.x) / n) * d, z: a.z + ((a.z - b.z) / n) * d }, ...l];
    if (d === 0) return l.slice();
    let left = -d;
    for (let i = 1; i < l.length; i++) {
      const p = l[i - 1]!, q = l[i]!, m = Math.hypot(q.x - p.x, q.z - p.z);
      if (m > left) return [{ x: p.x + ((q.x - p.x) * left) / m, z: p.z + ((q.z - p.z) * left) / m }, ...l.slice(i)];
      left -= m;
    }
    return l.slice(-2);
  };
  const line = pts.filter((q, i) => i === 0 || Math.hypot(q.x - pts[i - 1]!.x, q.z - pts[i - 1]!.z) > 1e-6); // a point twice has no direction
  return grow(grow(line, before).reverse(), after).reverse();
}

export interface WayPoint extends P2 { readonly tx: number; readonly tz: number; /** mm from the line's start. */ readonly s: number }
/** The place `s` mm along a line, with the direction there; null past its end. */
export function alongWay(pts: readonly P2[], s: number): WayPoint | null {
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!, l = Math.hypot(b.x - a.x, b.z - a.z);
    if (l < 1e-9) continue;
    if (run + l >= s) { const tx = (b.x - a.x) / l, tz = (b.z - a.z) / l; return { x: a.x + tx * (s - run), z: a.z + tz * (s - run), tx, tz, s }; }
    run += l;
  }
  return null;
}
/**
 * The arrows of a piece's ways: every WAY_PITCH mm, the first half of that in from the tile's edge
 * (which lies `edge` mm along each line). Where two ways of a mine share their beginning, only the
 * longer one has arrows there.
 */
export function wayArrows(ways: readonly (readonly P2[])[], edge: number): WayPoint[][] {
  const all = ways.map(pts => { const out: WayPoint[] = []; for (let s = WAY_PITCH / 2, a; (a = alongWay(pts, edge + s)); s += WAY_PITCH) out.push(a); return out; });
  return all.map((list, i) => list.filter((a, k) => k === 0 || !all.some((o, j) => (o.length > list.length || (o.length === list.length && j < i))
    && o.some(b => Math.hypot(a.x - b.x, a.z - b.z) < 5.6))));
}
/** Where a line first gets to a place `inside` says yes to, with its direction there: where a door, gate or clamp belongs. Its last point if it never does. */
export function wayMeets(pts: readonly P2[], inside: (x: number, z: number) => boolean): WayPoint {
  let run = 0, last: WayPoint = { ...pts[0]!, tx: 1, tz: 0, s: 0 };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!, l = Math.hypot(b.x - a.x, b.z - a.z);
    if (l < 1e-9) continue;
    const tx = (b.x - a.x) / l, tz = (b.z - a.z) / l;
    for (let d = 0; d < l; d += 0.1) if (inside(a.x + tx * d, a.z + tz * d)) return { x: a.x + tx * d, z: a.z + tz * d, tx, tz, s: run + d };
    run += l;
    last = { x: b.x, z: b.z, tx, tz, s: run };
  }
  return last;
}

// ── The belt holes ──────────────────────────────────────────────────────────────────────────────

/**
 * The D-shaped hole a belt's peg goes into, measured from the printed board (tile-blank.glb): a
 * round hole of `radius`, its centre `centre` mm in from the tile's edge, cut straight on the side
 * of the edge by a chord `flat` mm in from it. So it reaches from 2.165 to 7.135 mm in from the edge
 * and is 6.75 mm wide along it. Every connection position whose role is 'belt' has one; inputs,
 * outputs, mine exits and unused positions have none.
 */
export const HOLE = { radius: 3.375, centre: 3.76, flat: 2.165 } as const;

type HolePort = { readonly x: number; readonly z: number; readonly nx: number; readonly nz: number };

/**
 * The outline of the hole at a port as points, clockwise as seen from above, grown outwards by
 * `grow` mm all round (negative: shrunk). `segments` straight pieces make the round part; the
 * first and the last point are the two corners of the D, so the chord closes the outline.
 */
export function holeOutline(q: HolePort, grow = 0, segments = 8): P2[] {
  const r = HOLE.radius + grow, c = HOLE.centre - HOLE.flat + grow;
  const cx = q.x - q.nx * HOLE.centre, cz = q.z - q.nz * HOLE.centre, half = Math.acos(clamp(c / r, -1, 1));
  // Angles are measured from the outward normal; the arc runs the long way round, through the inward side.
  const out: P2[] = [], a0 = Math.atan2(q.nz, q.nx);
  for (let i = 0; i <= segments; i++) {
    const a = a0 + half + ((2 * Math.PI - 2 * half) * i) / segments;
    out.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
  }
  return out;
}

/** Begin a path round the belt hole at a port, grown by `grow` mm: for a printed edge round the cut (a die cut wanders by up to 1 mm). */
export function holePath(ctx: Ctx | Path2D, q: HolePort, grow = 0): void {
  if ('beginPath' in ctx) ctx.beginPath();
  holeOutline(q, grow, 28).forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
  ctx.closePath();
}
