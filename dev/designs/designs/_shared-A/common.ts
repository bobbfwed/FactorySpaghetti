// Shared by the four flat planet designs (flat-survey, flat-poster, flat-magma, flat-tom): where the
// functional things of a piece go (the same on all four, so a player finds them in the same place),
// a kept ground painter, and small geometry helpers. Each design draws in its own style.
//
// The layout of a building, at rotation 0 (inputs left, output right):
//   left of the module square   round places for the input symbols (what goes in)
//   right of it                 one larger round place for the product (Power Plant: bolt with a plus)
//   above it (Tesseract: below) the power cost, one bolt per Power Token
// All of it stays clear of the stubs, of the material lying on them and of the meeple's place.

import { edgeFrame } from '../../lib/noise';
import type { Material, P2, PieceInfo, Port, Stub } from '../../lib/types';

export const GREEN: Readonly<Record<Material, string>> = { ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218' };
export const POWER_YELLOW = '#ffd21a';
export const UPGRADE_BLUE = '#1690d2';
export const TAU = Math.PI * 2;

export const isMine = (p: PieceInfo): boolean => p.mineSlots.length > 0;
export const isBuilding = (p: PieceInfo): boolean => p.moduleSquare !== null;

export interface Spot extends P2 { readonly r: number }
export interface Layout {
  /** Round places for the input symbols, with the material shown there. */
  readonly inputs: readonly (Spot & { readonly material: Material })[];
  /** The place of the product symbol (Power Plant: the bolt with a plus). */
  readonly product: Spot & { readonly material: Material | null };
  /** Centres of the power-cost bolts, and their height in mm. */
  readonly bolts: readonly P2[];
  readonly boltSize: number;
}

const layouts = new Map<string, Layout>();
export function layout(p: PieceInfo): Layout {
  let l = layouts.get(p.kind);
  if (l) return l;
  const m = p.recipe?.inputs[0] ?? [];
  const inputs = m.length === 1 ? [{ x: -24.9, z: -3.9, r: 5.7, material: m[0]! }]
    : m.length === 2 ? [{ x: -27.7, z: -3.4, r: 4.2, material: m[0]! }, { x: -19.2, z: -3.4, r: 4.2, material: m[1]! }]
    : m.length === 3 ? [{ x: -27.9, z: -5.9, r: 3.75, material: m[0]! }, { x: -20.2, z: -5.9, r: 3.75, material: m[1]! }, { x: -24.05, z: 0.75, r: 3.75, material: m[2]! }]
    : [];
  const product = p.recipe ? { x: 24.2, z: -4.7, r: 7.3, material: p.recipe.product } : { x: 22.9, z: 0, r: 8.6, material: null };
  // The bolts stand on the side away from the meeple: above the square, on a Tesseract Factory below it.
  const z = p.kind === 'tesseractFact' ? 19 : -19;
  const xs = p.power === 1 ? [1.5] : p.power === 2 ? [-2, 5.4] : p.power === 3 ? [-4.4, 3, 10.4] : [];
  l = { inputs, product, bolts: xs.map(x => ({ x, z })), boltSize: 7.6 };
  layouts.set(p.kind, l);
  return l;
}

/** A point `d` mm in from the edge at a port, moved `side` mm along the edge. */
export const inward = (q: Port, d: number, side = 0): P2 => ({ x: q.x - q.nx * d - q.nz * side, z: q.z - q.nz * d + q.nx * side });

/** Draw in a port's own frame: origin on the edge at the port, +x into the piece, y along the edge. */
export function atPort(ctx: CanvasRenderingContext2D, q: Port, draw: () => void): void {
  ctx.save();
  ctx.translate(q.x, q.z);
  ctx.rotate(Math.atan2(-q.nz, -q.nx));
  draw();
  ctx.restore();
}

export const portOf = (p: PieceInfo, pos: number): Port => p.ports.find(q => q.pos === pos)!;

/**
 * The centre line of a stub as points, from `out` mm outside the edge to `into` mm past its end at
 * the module square. It leaves the edge exactly at the connection point and square to it (the
 * printed slanted bars miss the point by a millimetre), then bends onto the printed line.
 */
export function stubPath(p: PieceInfo, s: Stub, out = 3.5, into = 0): P2[] {
  const q = portOf(p, s.pos), end = { x: s.start.x + s.dir.x * (s.length + into), z: s.start.z + s.dir.z * (s.length + into) };
  const pts: P2[] = [inward(q, -out), inward(q, 0)];
  const straight = Math.abs(s.dir.x * q.nz - s.dir.z * q.nx) < 0.05;
  if (straight) { pts.push(end); return pts; }
  const a = inward(q, 3.2), c = inward(q, 8.5);
  pts.push(a);
  for (let i = 1; i <= 10; i++) { const t = i / 10, w = 1 - t; pts.push({ x: w * w * a.x + 2 * w * t * c.x + t * t * end.x, z: w * w * a.z + 2 * w * t * c.z + t * t * end.z }); }
  return pts;
}

/** A smooth line from one port to another that leaves both edges square to them, as points (edge to edge; `out` mm more into the bleed). */
export function portCurve(a: Port, b: Port, pull = 14, out = 3.5, n = 28): P2[] {
  const p0 = inward(a, 0), p1 = inward(a, pull), p2 = inward(b, pull), p3 = inward(b, 0), pts: P2[] = [inward(a, -out)];
  for (let i = 0; i <= n; i++) {
    const t = i / n, w = 1 - t;
    pts.push({ x: w * w * w * p0.x + 3 * w * w * t * p1.x + 3 * w * t * t * p2.x + t * t * t * p3.x, z: w * w * w * p0.z + 3 * w * w * t * p1.z + 3 * w * t * t * p2.z + t * t * t * p3.z });
  }
  pts.push(inward(b, -out));
  return pts;
}

/** A line moved sideways by `d` mm (to the right of its direction for positive d). */
export function offsetLine(pts: readonly P2[], d: number): P2[] {
  return pts.map((q, i) => {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: q.x - ((b.z - a.z) / l) * d, z: q.z + ((b.x - a.x) / l) * d };
  });
}

/** Points every `step` mm along a line, with the direction there. */
export function walk(pts: readonly P2[], step: number, start = step / 2): { x: number; z: number; tx: number; tz: number; s: number }[] {
  const out: { x: number; z: number; tx: number; tz: number; s: number }[] = [];
  let next = start, run = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!, l = Math.hypot(b.x - a.x, b.z - a.z);
    if (l < 1e-9) continue;
    while (next <= run + l) { const t = (next - run) / l; out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx: (b.x - a.x) / l, tz: (b.z - a.z) / l, s: next }); next += step; }
    run += l;
  }
  return out;
}

export const lineLength = (pts: readonly P2[]): number => pts.reduce((s, q, i) => (i ? s + Math.hypot(q.x - pts[i - 1]!.x, q.z - pts[i - 1]!.z) : 0), 0);

/** The way of a mine's ore from the pit to its exit: the printed line, bent so that it leaves the edge square at the connection point, and run `out` mm into the bleed. */
export function trackPath(p: PieceInfo, pos: number, out = 3.5): P2[] {
  const t = p.tracks.find(k => k.pos === pos)!, q = portOf(p, pos);
  if (t.points.length > 2) { // a winding one: keep it, square off the last few mm
    const keep = t.points.filter(k => Math.hypot(k.x - q.x, k.z - q.z) > 9);
    return [...keep, inward(q, 5), inward(q, 0), inward(q, -out)];
  }
  const a = t.points[0]!, c = inward(q, 10), e = inward(q, 0), pts: P2[] = [];
  for (let i = 0; i <= 10; i++) { const u = i / 10, w = 1 - u; pts.push({ x: w * w * a.x + 2 * w * u * c.x + u * u * e.x, z: w * w * a.z + 2 * w * u * c.z + u * u * e.z }); }
  return [...pts, inward(q, -out)];
}

/** Pixels per mm the context is drawing at: for shadowBlur and other things canvas measures in pixels. */
export const scaleOf = (ctx: CanvasRenderingContext2D): number => Math.hypot(ctx.getTransform().a, ctx.getTransform().b);

// ── A kept ground painter ────────────────────────────────────────────────────────────────────────

const kept = new Map<string, { c: HTMLCanvasElement; hx: number; hz: number; px: number }>();
/**
 * Like paintField of lib/flat.ts, but the picture is worked out once per `key` and kept (a face is
 * painted several times: for the table, the seam check, print), and `f` writes its colour (0-255)
 * into `out` without making an array per pixel.
 */
export function ground(ctx: CanvasRenderingContext2D, p: PieceInfo, key: string, f: (x: number, z: number, out: Float32Array) => void, res = 7): void {
  let k = kept.get(key);
  if (!k) {
    const hx = Math.max(...p.outline.map(q => q.x)) + 3.5, hz = Math.max(...p.outline.map(q => q.z)) + 3.5;
    const w = Math.ceil(hx * 2 * res), h = Math.ceil(hz * 2 * res), c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d')!, img = g.createImageData(w, h), out = new Float32Array(3);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = (i + 0.5) / res - hx, z = (j + 0.5) / res - hz;
      if (edgeFrame(p, x, z).d < -3.7) continue;
      f(x, z, out);
      const q = (j * w + i) * 4;
      img.data[q] = out[0]!; img.data[q + 1] = out[1]!; img.data[q + 2] = out[2]!; img.data[q + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    k = { c, hx, hz, px: res };
    kept.set(key, k);
  }
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(k.c, -k.hx, -k.hz, k.c.width / k.px, k.c.height / k.px);
  ctx.restore();
}

export const pick = <T,>(rng: () => number, list: readonly T[]): T => list[Math.floor(rng() * list.length) % list.length]!;
export const between = (rng: () => number, a: number, b: number): number => a + (b - a) * rng();

// ── Print grain ──────────────────────────────────────────────────────────────────────────────────

const grains = new Map<number, HTMLCanvasElement>();
/**
 * A fine grain over the whole face, as paper and ink have it: `strength` 0 to 1, grains of about
 * 1 / `perMm` mm. Laid over with 'overlay', so flat colours keep their value on average.
 */
export function printGrain(ctx: CanvasRenderingContext2D, p: PieceInfo, strength: number, perMm = 12.5, spread = 46): void {
  let tile = grains.get(spread);
  if (!tile) {
    tile = document.createElement('canvas'); tile.width = tile.height = 256;
    const g = tile.getContext('2d')!, img = g.createImageData(256, 256);
    let a = 7719 + spread;
    const r = (): number => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let i = 0; i < 256 * 256; i++) { const v = 128 + (r() + r() - 1) * spread; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
    g.putImageData(img, 0, 0);
    grains.set(spread, tile);
  }
  ctx.save();
  const pat = ctx.createPattern(tile, 'repeat')!;
  pat.setTransform(new DOMMatrix().scale(1 / perMm));
  ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = strength; ctx.fillStyle = pat;
  ctx.beginPath();
  const xs = p.outline.map(q => q.x), zs = p.outline.map(q => q.z);
  ctx.rect(Math.min(...xs) - 4, Math.min(...zs) - 4, Math.max(...xs) - Math.min(...xs) + 8, Math.max(...zs) - Math.min(...zs) + 8);
  ctx.fill();
  ctx.restore();
}

/** The middle of an outer edge, moved `d` mm inwards. */
export const edgeMid = (p: PieceInfo, i: number, d = 0): P2 => { const e = p.edges[i]!; return { x: (e.a.x + e.b.x) / 2 - e.nx * d, z: (e.a.z + e.b.z) / 2 - e.nz * d }; };
