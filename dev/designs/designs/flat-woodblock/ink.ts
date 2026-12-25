// Floating World: the woodblock printer's vocabulary. Flat colour blocks, gradation (bokashi)
// where a block was wiped before printing, and a dark key line cut round everything. No cast
// shadows anywhere: the style has none, so a turned tile is never lit from the wrong side.

import { bolt, icon, plus } from '../../lib/flat';
import type { Material, P2 } from '../../lib/types';
import { GREEN, POWER, TAU, at, between, blob, box, fillCircle, line, linear, radial, rgba, strokeCircle, tone, type Ctx, type Rng } from '../_shared-B/kit';

export const K = {
  ink: '#27221f', indigo: '#263d5c', indigoMid: '#55749a', indigoPale: '#98b3c2', water: '#cddbd6',
  paper: '#ecdfc0', paperLight: '#f6eeda', ochre: '#d9be82', straw: '#cda55a', moss: '#c3c79a',
  pine: '#5a7560', pineDark: '#33493e', vermilion: '#c2523a', pink: '#e8b5a6', wood: '#8a5c40', woodDark: '#5a3826',
  roof: '#3f5169', roofLight: '#63778e', plaster: '#f3ecdc', stone: '#9a9a94', gold: '#d8ad4a',
} as const;

// ── Lines ───────────────────────────────────────────────────────────────────────────────────────

/** A smooth line through knots (Catmull-Rom), as points about `step` mm apart. */
export function smooth(knots: readonly P2[], step = 0.6): P2[] {
  if (knots.length < 3) {
    const a = knots[0]!, b = knots[1]!, n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / step));
    return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n }));
  }
  // Hermite pieces whose tangents are weighed by the lengths of the neighbouring spans, so that
  // knots set close together (a river's straight mouth) never make the line overshoot.
  const out: P2[] = [], k = (i: number): P2 => knots[Math.min(knots.length - 1, Math.max(0, i))]!, len = (p: P2, q: P2): number => Math.hypot(q.x - p.x, q.z - p.z);
  for (let i = 0; i < knots.length - 1; i++) {
    const a = k(i - 1), b = k(i), c = k(i + 1), d = k(i + 2), l0 = len(a, b), l1 = len(b, c), l2 = len(c, d), n = Math.max(2, Math.round(l1 / step));
    const mb = { x: ((c.x - a.x) * l1) / (l0 + l1), z: ((c.z - a.z) * l1) / (l0 + l1) }, mc = { x: ((d.x - b.x) * l1) / (l1 + l2), z: ((d.z - b.z) * l1) / (l1 + l2) };
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t, h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = -2 * t3 + 3 * t2, h3 = t3 - t2;
      out.push({ x: h0 * b.x + h1 * mb.x + h2 * c.x + h3 * mc.x, z: h0 * b.z + h1 * mb.z + h2 * c.z + h3 * mc.z });
    }
  }
  out.push(knots[knots.length - 1]!);
  return out;
}

/** The line moved `off` mm to its left, point by point. */
export function beside(pts: readonly P2[], off: number): P2[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: p.x + ((b.z - a.z) / l) * off, z: p.z - ((b.x - a.x) / l) * off };
  });
}

/** A brushed key line: it swells in the middle and thins to both ends, as a cut line does. */
export function keyLine(ctx: Ctx, pts: readonly P2[], w = 0.34, color: string = K.ink, taper = 0.55): void {
  const n = pts.length;
  if (n < 2) return;
  const half = (i: number): number => { const t = i / (n - 1); return (w / 2) * (1 - taper + taper * Math.sin(Math.PI * Math.min(1, Math.max(0, t)))); };
  const l: P2[] = [], r: P2[] = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(n - 1, i + 1)]!, d = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = (b.z - a.z) / d, nz = -(b.x - a.x) / d, h = half(i);
    l.push({ x: p.x + nx * h, z: p.z + nz * h }); r.push({ x: p.x - nx * h, z: p.z - nz * h });
  });
  ctx.beginPath();
  [...l, ...r.reverse()].forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
  ctx.closePath();
  ctx.fillStyle = color; ctx.fill();
}
/** Stroke the current path as a plain key line. */
export function outline(ctx: Ctx, w = 0.32, color: string = K.ink): void { ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(); }

// ── Water ───────────────────────────────────────────────────────────────────────────────────────

/**
 * A watercourse along points: deep indigo at the banks wiped to pale in the middle, a key line on
 * each bank, and the white flow lines of the wave block. `quiet` says where no flow line may be
 * drawn (near a tile's edge everything must be the same on every piece).
 */
export function water(ctx: Ctx, pts: readonly P2[], w: number, rng: Rng, o: { quiet?: (x: number, z: number) => boolean; cap?: CanvasLineCap; marks?: boolean; banks?: boolean; taper?: number } = {}): void {
  // The wipe from bank to middle is as wide in proportion on a broad canal as on a river.
  const k = w / 4.4, layers = ([['#2c4a72', 0], ['#4a709b', 0.5], ['#7ea2bf', 1], ['#b4cdd8', 1.55], ['#dbe7e2', 2.15], ['#eef1e6', 2.9]] as const).filter(([, inset]) => w - inset * k > 0.3 && (w < 6 || inset < 2.5));
  if (o.taper) {
    // A river that runs out: its width falls away to nothing over the last `taper` mm.
    let len = 0; const at2: number[] = [0];
    for (let i = 1; i < pts.length; i++) { len += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z); at2.push(len); }
    const prof = (i: number): number => Math.min(1, Math.pow(Math.max(0, (len - at2[i]!) / o.taper!), 0.7));
    const side = (half: number, sgn: number): P2[] => pts.map((q, i) => {
      const p0 = pts[Math.max(0, i - 1)]!, p1 = pts[Math.min(pts.length - 1, i + 1)]!, l = Math.hypot(p1.x - p0.x, p1.z - p0.z) || 1, h = Math.max(0, half * prof(i) - (half < w / 2 ? (1 - prof(i)) * 0.3 : 0));
      return { x: q.x + ((p1.z - p0.z) / l) * h * sgn, z: q.z - ((p1.x - p0.x) / l) * h * sgn };
    });
    for (const [c, inset] of layers) { line(ctx, [...side((w - inset * k) / 2, 1), ...side((w - inset * k) / 2, -1).reverse()], true); ctx.fillStyle = c; ctx.fill(); }
    if (o.banks !== false) { line(ctx, [...side(w / 2, 1), ...side(w / 2, -1).reverse()]); outline(ctx, 0.24, '#1b2d47'); }
  } else {
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = o.cap ?? 'butt';
    for (const [c, inset] of layers) { line(ctx, pts); ctx.strokeStyle = c; ctx.lineWidth = w - inset * k; ctx.stroke(); }
    ctx.restore();
    if (o.banks !== false) for (const sg of [1, -1]) { ctx.beginPath(); beside(pts, (sg * w) / 2).forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z))); outline(ctx, 0.24, '#1b2d47'); }
  }
  if (o.marks === false) return;
  // Flow lines: short strokes that follow the water, here and there ending in a curl.
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const span = Math.max(0.2, w / 2 - 1.5);
  for (let i = 6; i < pts.length - 8; i += Math.floor(between(rng, 3, 7))) {
    const len = Math.floor(between(rng, 4, 9)), off = between(rng, -span, span), seg = beside(pts.slice(i, i + len), off);
    if (o.quiet && seg.some(p => o.quiet!(p.x, p.z))) continue;
    line(ctx, seg); ctx.strokeStyle = rgba('#3d628d', 0.7); ctx.lineWidth = 0.26; ctx.stroke();
    if (rng() < 0.35) { const e = seg[seg.length - 1]!; ctx.beginPath(); ctx.arc(e.x, e.z + 0.5, 0.5, -Math.PI / 2, Math.PI * 0.8); ctx.stroke(); }
  }
  ctx.restore();
}

/** Still water inside the current closed path: wiped from deep at the rim to pale, with the fish-scale wave pattern. */
export function stillWater(ctx: Ctx, path: () => void, x: number, z: number, r: number, waves = true): void {
  ctx.save();
  path(); ctx.fillStyle = radial(ctx, x, z, r * 0.2, r * 1.05, [[0, K.water], [0.55, K.indigoPale], [0.85, K.indigoMid], [1, K.indigo]]); ctx.fill();
  if (waves) {
    path(); ctx.clip();
    // Seigaiha: rows of overlapping arcs.
    ctx.strokeStyle = rgba(K.paperLight, 0.8); ctx.lineWidth = 0.22;
    const s = 2.4;
    for (let j = -Math.ceil(r / (s * 0.5)); j <= Math.ceil(r / (s * 0.5)); j++) for (let i = -Math.ceil(r / s) - 1; i <= Math.ceil(r / s) + 1; i++) {
      const cx = x + (i + (j & 1 ? 0.5 : 0)) * s, cz = z + j * s * 0.5;
      if (Math.hypot(cx - x, cz - z) > r * 0.78) continue;
      for (const k of [1, 0.62]) { ctx.beginPath(); ctx.arc(cx, cz, (s / 2) * k, Math.PI, TAU); ctx.stroke(); }
    }
  }
  ctx.restore();
  path(); outline(ctx, 0.34);
}

/** A belt socket: the snake's-eye ring of a sake cup, a still pool with a dark centre. */
export function pool(ctx: Ctx, x: number, z: number): void {
  fillCircle(ctx, x, z, 3.0, K.paperLight);
  fillCircle(ctx, x, z, 2.7, '#2c4a72');
  fillCircle(ctx, x, z, 2.0, radial(ctx, x, z, 0.9, 2.0, [[0, '#eef1e6'], [1, '#b4cdd8']]));
  fillCircle(ctx, x, z, 1.0, '#2c4a72');
  strokeCircle(ctx, x, z, 2.7, K.ink, 0.2);
}

// ── Land ────────────────────────────────────────────────────────────────────────────────────────

/** A pine as the print makers drew it: a bent trunk and flat pads of needles. `s` is its height in mm. */
export function pine(ctx: Ctx, x: number, z: number, s: number, turn: number, rng: Rng): void {
  at(ctx, x, z, turn, () => {
    const trunk = smooth([{ x: 0, z: s * 0.5 }, { x: s * 0.08, z: s * 0.15 }, { x: -s * 0.06, z: -s * 0.2 }, { x: s * 0.04, z: -s * 0.45 }], 0.5);
    keyLine(ctx, trunk, s * 0.11, K.woodDark, 0.4);
    const pads: [number, number, number][] = [[-s * 0.3, s * 0.12, s * 0.3], [s * 0.3, -s * 0.02, s * 0.33], [-s * 0.2, -s * 0.24, s * 0.3], [s * 0.1, -s * 0.46, s * 0.3]];
    for (const [px, pz, r] of pads) {
      const path = (): void => {
        // A pad: flat underneath, three scallops on top.
        ctx.beginPath(); ctx.moveTo(px - r, pz + r * 0.28);
        ctx.quadraticCurveTo(px - r * 1.05, pz - r * 0.3, px - r * 0.45, pz - r * 0.34);
        ctx.quadraticCurveTo(px - r * 0.2, pz - r * 0.7, px + r * 0.18, pz - r * 0.44);
        ctx.quadraticCurveTo(px + r * 0.75, pz - r * 0.62, px + r, pz + r * 0.28);
        ctx.quadraticCurveTo(px, pz + r * 0.42, px - r, pz + r * 0.28);
        ctx.closePath();
      };
      path(); ctx.fillStyle = linear(ctx, px, pz - r * 0.6, px, pz + r * 0.35, [[0, K.pine], [1, K.pineDark]]); ctx.fill();
      path(); outline(ctx, 0.24);
      ctx.strokeStyle = rgba(K.pineDark, 0.9); ctx.lineWidth = 0.16; ctx.beginPath();
      for (let i = 0; i < 6; i++) { const a = -Math.PI * (0.18 + 0.64 * (i / 5)) + between(rng, -0.05, 0.05); ctx.moveTo(px + Math.cos(a) * r * 0.15, pz + r * 0.2 + Math.sin(a) * r * 0.12); ctx.lineTo(px + Math.cos(a) * r * 0.72, pz + r * 0.2 + Math.sin(a) * r * 0.52); }
      ctx.stroke();
    }
  });
}

/** A cherry in flower: pale pink pads on dark boughs. */
export function cherry(ctx: Ctx, x: number, z: number, s: number, turn: number, rng: Rng): void {
  at(ctx, x, z, turn, () => {
    keyLine(ctx, smooth([{ x: 0, z: s * 0.5 }, { x: -s * 0.05, z: s * 0.1 }, { x: s * 0.12, z: -s * 0.25 }], 0.5), s * 0.1, K.woodDark, 0.5);
    keyLine(ctx, smooth([{ x: -s * 0.03, z: s * 0.15 }, { x: -s * 0.25, z: -s * 0.05 }, { x: -s * 0.3, z: -s * 0.2 }], 0.5), s * 0.06, K.woodDark, 0.6);
    for (const [px, pz, r] of [[-s * 0.3, -s * 0.2, s * 0.26], [s * 0.14, -s * 0.3, s * 0.3], [s * 0.3, s * 0.02, s * 0.22], [-s * 0.08, -s * 0.02, s * 0.2]] as const) {
      blob(ctx, px, pz, r, rng, 0.2, 8); ctx.fillStyle = radial(ctx, px, pz, 0, r, [[0, '#f6dcd0'], [1, K.pink]]); ctx.fill();
      blob(ctx, px, pz, r, rng, 0.2, 8); outline(ctx, 0.18, rgba(K.vermilion, 0.55));
      for (let i = 0; i < 5; i++) fillCircle(ctx, px + between(rng, -r, r) * 0.6, pz + between(rng, -r, r) * 0.6, 0.18, K.paperLight);
    }
  });
}

/** Rice terraces: curved steps of paddy inside a soft outline, radius r. */
export function terraces(ctx: Ctx, x: number, z: number, r: number, turn: number, rng: Rng, colors: readonly string[] = ['#d5d6a4', '#e3d9a6', '#c4cf9f', '#dcd3a0']): void {
  at(ctx, x, z, turn, () => {
    const seedA = rng() * 99, pathR = (): void => { const q = seedRng(seedA); blob(ctx, 0, 0, r, q, 0.16, 9, 0.78); };
    ctx.save();
    pathR(); ctx.clip();
    const cz = r * 2.4, n = Math.round(r / 1.25) + 2;
    for (let i = n; i >= 0; i--) {
      const rr = cz - r * 1.05 + (i * (r * 2.1)) / n;
      ctx.beginPath(); ctx.arc(r * 0.3, cz, rr, 0, TAU);
      ctx.fillStyle = linear(ctx, 0, cz - rr, 0, cz - rr + 2.2, [[0, tone(colors[i % colors.length]!, -0.12)], [1, colors[i % colors.length]!]]); ctx.fill();
      outline(ctx, 0.2, rgba(K.ink, 0.75));
    }
    // Seedlings.
    ctx.fillStyle = rgba(K.pine, 0.7);
    for (let i = 0; i < r * r * 0.55; i++) { const a = rng() * TAU, d = r * Math.sqrt(rng()); ctx.fillRect(Math.cos(a) * d, Math.sin(a) * d * 0.78, 0.16, 0.42); }
    ctx.restore();
    pathR(); outline(ctx, 0.3);
  });
}
function seedRng(seed: number): Rng { let a = Math.floor(seed * 1e6) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Bands of mist: the pale bars with rounded ends that drift across every view of the floating world. */
export function mist(ctx: Ctx, x: number, z: number, len: number, turn: number, bars = 3, tint: string = '#f8f1df'): void {
  at(ctx, x, z, turn, () => {
    for (let i = 0; i < bars; i++) {
      const w = len * [1, 0.72, 0.5, 0.62][i % 4]!, off = [0, len * 0.2, -len * 0.16, len * 0.08][i % 4]!, y = (i - (bars - 1) / 2) * 2.5, h = 2.5;
      ctx.beginPath(); ctx.roundRect(off - w / 2, y - h / 2, w, h + 0.05, h / 2);
      ctx.fillStyle = linear(ctx, off - w / 2, 0, off + w / 2, 0, [[0, rgba(tint, 0.86)], [0.2, rgba(tint, 1)], [0.8, rgba(tint, 1)], [1, rgba(tint, 0.86)]]); ctx.fill();
      ctx.strokeStyle = 'rgba(74,104,146,0.5)'; ctx.lineWidth = 0.2; ctx.stroke();
    }
  });
}

/** A crane seen from above, wings spread. `s` is the wing span. */
export function crane(ctx: Ctx, x: number, z: number, s: number, turn: number): void {
  at(ctx, x, z, turn, () => {
    const wing = (side: 1 | -1): void => {
      ctx.beginPath(); ctx.moveTo(0, -s * 0.04);
      ctx.quadraticCurveTo(side * s * 0.25, -s * 0.2, side * s * 0.5, -s * 0.06);
      ctx.quadraticCurveTo(side * s * 0.3, s * 0.02, side * s * 0.04, s * 0.1);
      ctx.closePath();
    };
    for (const side of [1, -1] as const) {
      wing(side); ctx.fillStyle = K.paperLight; ctx.fill();
      ctx.save(); wing(side); ctx.clip(); ctx.fillStyle = K.ink; ctx.fillRect(side > 0 ? s * 0.3 : -s * 0.5, -s * 0.3, s * 0.2, s * 0.5); ctx.restore();
      wing(side); outline(ctx, 0.2);
    }
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.06, s * 0.15, 0, 0, TAU); ctx.fillStyle = K.paperLight; ctx.fill(); outline(ctx, 0.2);
    keyLine(ctx, [{ x: 0, z: -s * 0.12 }, { x: s * 0.02, z: -s * 0.24 }, { x: 0, z: -s * 0.36 }], s * 0.035, K.ink, 0.3);
    fillCircle(ctx, 0, -s * 0.3, s * 0.03, K.vermilion);
    keyLine(ctx, [{ x: 0, z: s * 0.14 }, { x: -s * 0.01, z: s * 0.32 }], s * 0.022, K.ink, 0.2);
  });
}

/** A rock or two, cut with hard corners. */
export function rocks(ctx: Ctx, x: number, z: number, s: number, rng: Rng): void {
  for (let i = 0; i < 3; i++) {
    const px = x + between(rng, -s, s) * 0.7, pz = z + between(rng, -s, s) * 0.5, r = s * between(rng, 0.3, 0.55);
    ctx.beginPath();
    for (let k = 0; k < 6; k++) { const a = (k * TAU) / 6 + between(rng, -0.3, 0.3), d = r * between(rng, 0.7, 1.1); ctx.lineTo(px + Math.cos(a) * d, pz + Math.sin(a) * d * 0.8); }
    ctx.closePath();
    ctx.fillStyle = linear(ctx, px, pz - r, px, pz + r, [[0, '#b4b3ab'], [1, '#77808a']]); ctx.fill(); outline(ctx, 0.24);
  }
}

/** Reeds: a few upright strokes with a seed head. */
export function reeds(ctx: Ctx, x: number, z: number, s: number, turn: number, rng: Rng): void {
  at(ctx, x, z, turn, () => {
    for (let i = 0; i < 5; i++) {
      const bx = (i - 2) * s * 0.16, lean = between(rng, -0.25, 0.25) * s;
      keyLine(ctx, [{ x: bx, z: s * 0.4 }, { x: bx + lean * 0.4, z: 0 }, { x: bx + lean, z: -s * 0.5 }], s * 0.05, K.pineDark, 0.5);
      if (i % 2 === 0) { ctx.beginPath(); ctx.ellipse(bx + lean, -s * 0.5, s * 0.04, s * 0.11, lean / s, 0, TAU); ctx.fillStyle = K.wood; ctx.fill(); }
    }
  });
}

/** A small boat seen from above. */
export function boat(ctx: Ctx, x: number, z: number, s: number, turn: number): void {
  at(ctx, x, z, turn, () => {
    ctx.beginPath(); ctx.moveTo(-s / 2, 0); ctx.quadraticCurveTo(-s * 0.2, -s * 0.2, s * 0.42, -s * 0.12); ctx.lineTo(s / 2, 0); ctx.lineTo(s * 0.42, s * 0.12); ctx.quadraticCurveTo(-s * 0.2, s * 0.2, -s / 2, 0); ctx.closePath();
    ctx.fillStyle = K.ochre; ctx.fill(); outline(ctx, 0.24);
    box(ctx, s * 0.06, 0, s * 0.3, s * 0.16, 0.2); ctx.fillStyle = K.straw; ctx.fill(); outline(ctx, 0.18);
    keyLine(ctx, [{ x: -s * 0.3, z: -s * 0.02 }, { x: -s * 0.75, z: -s * 0.3 }], 0.2, K.ink, 0.2);
  });
}

/** A shrine gate, drawn standing as on the old maps. `s` is its width. */
export function torii(ctx: Ctx, x: number, z: number, s: number, turn: number): void {
  at(ctx, x, z, turn, () => {
    const red = K.vermilion;
    for (const px of [-s * 0.3, s * 0.3]) { ctx.beginPath(); ctx.rect(px - s * 0.045, -s * 0.28, s * 0.09, s * 0.72); ctx.fillStyle = red; ctx.fill(); outline(ctx, 0.2); }
    ctx.beginPath(); ctx.rect(-s * 0.4, -s * 0.12, s * 0.8, s * 0.08); ctx.fillStyle = red; ctx.fill(); outline(ctx, 0.2);
    ctx.beginPath(); ctx.moveTo(-s * 0.56, -s * 0.42); ctx.quadraticCurveTo(0, -s * 0.32, s * 0.56, -s * 0.42); ctx.lineTo(s * 0.52, -s * 0.28); ctx.quadraticCurveTo(0, -s * 0.2, -s * 0.52, -s * 0.28); ctx.closePath();
    ctx.fillStyle = red; ctx.fill(); outline(ctx, 0.22);
    keyLine(ctx, smooth([{ x: -s * 0.57, z: -s * 0.43 }, { x: 0, z: -s * 0.33 }, { x: s * 0.57, z: -s * 0.43 }]), s * 0.06, K.ink, 0.2);
  });
}

// ── Buildings, seen from straight above ─────────────────────────────────────────────────────────

/**
 * A tiled hip roof, w x h, centred on (x, z): four slopes wiped lighter towards the ridge, the
 * rows of tiles as fine lines down every slope, heavy ridge and hips.
 */
export function roof(ctx: Ctx, x: number, z: number, w: number, h: number, o: { color?: string; light?: string; tiles?: number; ridge?: boolean; eave?: string } = {}): void {
  const c = o.color ?? K.roof, l = o.light ?? K.roofLight, hw = w / 2, hh = h / 2, long = w >= h, r = Math.abs(hw - hh);
  const A = { x: x - hw, z: z - hh }, B = { x: x + hw, z: z - hh }, C2 = { x: x + hw, z: z + hh }, D = { x: x - hw, z: z + hh };
  const R0 = long ? { x: x - r, z } : { x, z: z - r }, R1 = long ? { x: x + r, z } : { x, z: z + r };
  const faces: { pts: P2[]; fall: P2 }[] = long
    ? [{ pts: [A, B, R1, R0], fall: { x: 0, z: -1 } }, { pts: [D, C2, R1, R0], fall: { x: 0, z: 1 } }, { pts: [A, D, R0], fall: { x: -1, z: 0 } }, { pts: [B, C2, R1], fall: { x: 1, z: 0 } }]
    : [{ pts: [A, D, R1, R0], fall: { x: -1, z: 0 } }, { pts: [B, C2, R1, R0], fall: { x: 1, z: 0 } }, { pts: [A, B, R0], fall: { x: 0, z: -1 } }, { pts: [D, C2, R1], fall: { x: 0, z: 1 } }];
  const depth = Math.min(hw, hh), step = o.tiles ?? 1.15;
  for (const f of faces) {
    ctx.save();
    line(ctx, f.pts, true); ctx.clip();
    const m = { x: x + f.fall.x * (f.fall.x ? hw : 0), z: z + f.fall.z * (f.fall.z ? hh : 0) };
    ctx.fillStyle = linear(ctx, m.x, m.z, m.x - f.fall.x * depth, m.z - f.fall.z * depth, [[0, c], [0.35, c], [1, l]]);
    ctx.fillRect(x - hw - 1, z - hh - 1, w + 2, h + 2);
    ctx.strokeStyle = rgba(K.paperLight, 0.26); ctx.lineWidth = 0.17; ctx.beginPath();
    for (let t = -Math.max(hw, hh); t <= Math.max(hw, hh); t += step) {
      if (f.fall.z) { ctx.moveTo(x + t, z - hh); ctx.lineTo(x + t, z + hh); } else { ctx.moveTo(x - hw, z + t); ctx.lineTo(x + hw, z + t); }
    }
    ctx.stroke();
    ctx.restore();
  }
  // The eaves, the hips and the ridge.
  ctx.beginPath(); ctx.rect(x - hw + 0.45, z - hh + 0.45, w - 0.9, h - 0.9); outline(ctx, 0.22, o.eave ?? rgba(K.paperLight, 0.55));
  ctx.beginPath(); ctx.rect(x - hw, z - hh, w, h); outline(ctx, 0.4);
  for (const [p, q] of [[A, R0], [D, R0], [B, R1], [C2, R1]] as const) keyLine(ctx, [p, { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }, q], 0.55, K.ink, 0.25);
  if (o.ridge !== false && r > 0.3) {
    ctx.save(); ctx.lineCap = 'round';
    line(ctx, [R0, R1]); ctx.strokeStyle = K.ink; ctx.lineWidth = 1.15; ctx.stroke();
    line(ctx, [R0, R1]); ctx.strokeStyle = rgba(K.roofLight, 0.9); ctx.lineWidth = 0.34; ctx.stroke();
    ctx.restore();
    fillCircle(ctx, R0.x, R0.z, 0.72, K.ink); fillCircle(ctx, R1.x, R1.z, 0.72, K.ink);
  } else if (o.ridge !== false) fillCircle(ctx, x, z, 0.8, K.ink);
}

/** A water wheel laid flat, as a map maker would show it: rim, spokes and paddles, radius r. */
export function wheel(ctx: Ctx, x: number, z: number, r: number, turn = 0): void {
  // Splashes under it.
  ctx.save();
  ctx.strokeStyle = rgba(K.paperLight, 0.95); ctx.lineWidth = 0.3; ctx.lineCap = 'round';
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(x + s * r * 1.12, z + r * 0.1, r * 0.22, s > 0 ? -2.6 : -0.5, s > 0 ? 0.3 : 2.5, s < 0); ctx.stroke(); }
  ctx.restore();
  const n = 10;
  for (let i = 0; i < n; i++) at(ctx, x, z, turn + (i * TAU) / n, () => { ctx.beginPath(); ctx.rect(r * 0.86, -r * 0.13, r * 0.3, r * 0.26); ctx.fillStyle = K.wood; ctx.fill(); outline(ctx, 0.2); });
  strokeCircle(ctx, x, z, r * 0.86, K.ink, r * 0.2); strokeCircle(ctx, x, z, r * 0.86, K.ochre, r * 0.11);
  strokeCircle(ctx, x, z, r * 0.52, K.ink, r * 0.12); strokeCircle(ctx, x, z, r * 0.52, K.ochre, r * 0.05);
  for (let i = 0; i < n; i++) at(ctx, x, z, turn + (i * TAU) / n + TAU / (2 * n), () => keyLine(ctx, [{ x: r * 0.12, z: 0 }, { x: r * 0.5, z: 0 }, { x: r * 0.84, z: 0 }], r * 0.1, K.woodDark, 0.15));
  fillCircle(ctx, x, z, r * 0.2, K.ink); fillCircle(ctx, x, z, r * 0.11, K.ochre);
}

/** A thunder drum from above: the three-comma crest on its skin, studs round the rim. */
export function drum(ctx: Ctx, x: number, z: number, r: number, turn = 0): void {
  fillCircle(ctx, x, z, r, K.woodDark); strokeCircle(ctx, x, z, r, K.ink, 0.3);
  for (let i = 0; i < 10; i++) { const a = turn + (i * TAU) / 10; fillCircle(ctx, x + Math.cos(a) * r * 0.87, z + Math.sin(a) * r * 0.87, r * 0.07, K.gold); }
  fillCircle(ctx, x, z, r * 0.74, K.plaster); strokeCircle(ctx, x, z, r * 0.74, K.ink, 0.2);
  // Mitsudomoe.
  ctx.save();
  ctx.fillStyle = K.indigo;
  for (let k = 0; k < 3; k++) at(ctx, x, z, turn + (k * TAU) / 3, () => {
    const R = r * 0.36, hr = r * 0.21;
    ctx.beginPath(); ctx.arc(R, 0, hr, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(R + hr, 0);
    ctx.arc(0, 0, R + hr, 0, 1.75);
    ctx.quadraticCurveTo(Math.cos(1.2) * (R + hr * 0.2), Math.sin(1.2) * (R + hr * 0.2), R - hr * 0.2, hr * 0.8);
    ctx.closePath(); ctx.fill();
  });
  ctx.restore();
}

/** A storehouse: thick white walls under a small dark roof. */
export function storehouse(ctx: Ctx, x: number, z: number, w: number, h: number): void {
  ctx.beginPath(); ctx.rect(x - w / 2, z - h / 2, w, h); ctx.fillStyle = K.plaster; ctx.fill(); outline(ctx, 0.34);
  roof(ctx, x, z, w - 2, h - 2, { tiles: 0.9 });
}

/** A flat cloud of gold leaf, as on painted screens. */
export function goldCloud(ctx: Ctx, x: number, z: number, s: number, turn: number): void {
  at(ctx, x, z, turn, () => {
    ctx.beginPath();
    ctx.moveTo(-s, 0); ctx.quadraticCurveTo(-s, -s * 0.3, -s * 0.6, -s * 0.3); ctx.quadraticCurveTo(-s * 0.5, -s * 0.62, -s * 0.1, -s * 0.5); ctx.quadraticCurveTo(s * 0.2, -s * 0.75, s * 0.5, -s * 0.4);
    ctx.quadraticCurveTo(s, -s * 0.4, s, 0); ctx.quadraticCurveTo(s, s * 0.25, s * 0.5, s * 0.22); ctx.lineTo(-s * 0.55, s * 0.22); ctx.quadraticCurveTo(-s, s * 0.25, -s, 0); ctx.closePath();
    ctx.fillStyle = linear(ctx, 0, -s * 0.7, 0, s * 0.25, [[0, '#e9cf8a'], [1, '#d3a94e']]); ctx.fill(); outline(ctx, 0.22, rgba(K.wood, 0.8));
  });
}

// ── Signs: paper cartouches for the game's symbols ──────────────────────────────────────────────

export function cartouche(ctx: Ctx, x: number, z: number, w: number, h: number, r = 1): void {
  box(ctx, x, z, w, h, r); ctx.fillStyle = K.paperLight; ctx.fill(); outline(ctx, 0.42, K.indigo);
  box(ctx, x, z, w - 1.3, h - 1.3, Math.max(0.2, r - 0.6)); outline(ctx, 0.18, K.vermilion);
}
export function materialSeal(ctx: Ctx, m: Material, x: number, z: number, size: number): void {
  icon(ctx, m, x, z, size, { fill: GREEN[m], stroke: K.ink, width: size * 0.045 });
}
export function boltSeal(ctx: Ctx, x: number, z: number, size: number): void { bolt(ctx, x, z, size, { fill: POWER, stroke: K.ink, width: size * 0.055 }); }
export function plusSeal(ctx: Ctx, x: number, z: number, size: number, color: string = K.ink): void { plus(ctx, x, z, size, color, size * 0.22); }
