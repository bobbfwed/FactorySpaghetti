// Trattoria: the kitchen things, all seen from straight above and lit from straight above (so a
// turned tile is never lit from the wrong side): highlights sit in the middle, shadows hug the foot.

import { icon, bolt, plus } from '../../lib/flat';
import type { Material, P2 } from '../../lib/types';
import { GREEN, POWER, TAU, at, between, blob, box, fillCircle, halo, linear, radial, rgba, strokeCircle, tone, type Ctx, type Rng } from '../_shared-B/kit';

export const INK = '#5a3a1c'; // warm sepia line
const SHADOW = 'rgba(74,48,20,0.42)';

// ── Wood ────────────────────────────────────────────────────────────────────────────────────────

export interface WoodTone { readonly base: string; readonly light: string; readonly grain: string; readonly edge: string }
export const MAPLE: WoodTone = { base: '#e3c591', light: '#f0dab0', grain: '#b88d55', edge: '#a87b47' };
export const OLIVE: WoodTone = { base: '#c99b62', light: '#e0bb85', grain: '#7d5326', edge: '#7b5229' };
export const WALNUT: WoodTone = { base: '#8a5f3c', light: '#a77a52', grain: '#4f3018', edge: '#4a2d17' };

/** Fill the current path's shape (given as a function that begins it) with wood, grain running along x of the current frame. */
export function wood(ctx: Ctx, path: () => void, t: WoodTone, rng: Rng, span: { x0: number; x1: number; z0: number; z1: number }, o: { shadow?: number; bevel?: boolean } = {}): void {
  if (o.shadow !== 0) halo(ctx, SHADOW, o.shadow ?? 1.6, () => { path(); ctx.fillStyle = t.edge; ctx.fill(); });
  ctx.save();
  path(); ctx.clip();
  ctx.fillStyle = linear(ctx, 0, span.z0, 0, span.z1, [[0, t.base], [0.5, t.light], [1, t.base]]);
  ctx.fillRect(span.x0 - 1, span.z0 - 1, span.x1 - span.x0 + 2, span.z1 - span.z0 + 2);
  const ph = rng() * 9, f = between(rng, 0.05, 0.09), amp = between(rng, 0.5, 1.1);
  // Broad soft bands, then fine grain lines that follow one slow wave.
  for (let z = span.z0 - 2; z < span.z1 + 2; z += between(rng, 1.6, 3.4)) {
    ctx.strokeStyle = rgba(rng() < 0.5 ? t.grain : '#fff4d8', between(rng, 0.05, 0.12)); ctx.lineWidth = between(rng, 1, 2.6);
    ctx.beginPath();
    for (let x = span.x0 - 1; x <= span.x1 + 1; x += 1.5) { const y = z + Math.sin(x * f + ph) * amp; if (x === span.x0 - 1) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.stroke();
  }
  for (let z = span.z0 - 2; z < span.z1 + 2; z += between(rng, 0.35, 0.95)) {
    ctx.strokeStyle = rgba(t.grain, between(rng, 0.12, 0.42)); ctx.lineWidth = between(rng, 0.1, 0.28);
    const a2 = between(rng, 0, 0.25), p2 = rng() * 7;
    ctx.beginPath();
    for (let x = span.x0 - 1; x <= span.x1 + 1; x += 1.2) { const y = z + Math.sin(x * f + ph) * amp + Math.sin(x * 0.31 + p2) * a2; if (x === span.x0 - 1) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.stroke();
  }
  ctx.restore();
  if (o.bevel !== false) {
    // Rounded-over edge: a darker rim outside, a thin light line just inside.
    path(); ctx.strokeStyle = t.edge; ctx.lineWidth = 0.55; ctx.stroke();
  }
}

// ── Metal ───────────────────────────────────────────────────────────────────────────────────────

export interface Metal { readonly dark: string; readonly mid: string; readonly light: string; readonly shine: string }
export const COPPER: Metal = { dark: '#7a3f22', mid: '#b96a3c', light: '#dc9a66', shine: '#f7d2ae' };
export const BRASS: Metal = { dark: '#7d5c22', mid: '#b98f3a', light: '#dcbb62', shine: '#fbeeb4' };
export const STEEL: Metal = { dark: '#6f747a', mid: '#a4a9ae', light: '#d3d7da', shine: '#f8fafb' };
export const IRON: Metal = { dark: '#17181a', mid: '#2c2e31', light: '#4b4f54', shine: '#868b91' };
export const ALU: Metal = { dark: '#83888c', mid: '#b6babd', light: '#dcdfe1', shine: '#ffffff' };

/** A ring (rim of a pot, a pan, an eyelet) rounded over: dark at both edges, a shine round the crest. */
export function metalRing(ctx: Ctx, x: number, z: number, r0: number, r1: number, m: Metal): void {
  const g = ctx.createRadialGradient(x, z, r0, x, z, r1);
  g.addColorStop(0, m.dark); g.addColorStop(0.28, m.mid); g.addColorStop(0.5, m.shine); g.addColorStop(0.68, m.light); g.addColorStop(1, m.dark);
  ctx.beginPath(); ctx.arc(x, z, r1, 0, TAU); ctx.arc(x, z, r0, 0, TAU, true);
  ctx.fillStyle = g; ctx.fill();
}
/** A bar of round metal from a to b (a handle, a pipe): shine along its middle. */
export function metalBar(ctx: Ctx, a: P2, b: P2, w: number, m: Metal, cap: CanvasLineCap = 'round'): void {
  const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
  const g = linear(ctx, a.x + nx * w / 2, a.z + nz * w / 2, a.x - nx * w / 2, a.z - nz * w / 2, [[0, m.dark], [0.25, m.mid], [0.5, m.shine], [0.72, m.light], [1, m.dark]]);
  ctx.save();
  ctx.lineCap = cap; ctx.lineWidth = w; ctx.strokeStyle = g;
  ctx.beginPath(); ctx.moveTo(a.x, a.z); ctx.lineTo(b.x, b.z); ctx.stroke();
  ctx.restore();
}
/** A domed rivet or knob. */
export function knob(ctx: Ctx, x: number, z: number, r: number, m: Metal): void {
  fillCircle(ctx, x, z, r, radial(ctx, x, z, 0, r, [[0, m.shine], [0.45, m.light], [0.85, m.mid], [1, m.dark]]));
}

// ── Pasta ───────────────────────────────────────────────────────────────────────────────────────

export const PASTA = { frill: '#d49f3f', band: '#edc662', shine: '#f9e3a0', crease: '#b07f2c', line: '#86601f' };

interface Sample { x: number; z: number; nx: number; nz: number; s: number }
function resample(pts: readonly P2[], step = 0.45): Sample[] {
  const out: Sample[] = [];
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!, b = pts[i + 1]!, l = Math.hypot(b.x - a.x, b.z - a.z);
    if (l < 1e-6) continue;
    const tx = (b.x - a.x) / l, tz = (b.z - a.z) / l, n = Math.max(1, Math.round(l / step));
    for (let j = 0; j < n; j++) out.push({ x: a.x + tx * (l * j) / n, z: a.z + tz * (l * j) / n, nx: -tz, nz: tx, s: s + (l * j) / n });
    s += l;
    if (i === pts.length - 2) out.push({ x: b.x, z: b.z, nx: -tz, nz: tx, s });
  }
  // Smooth the normals over the joints so the frill does not kink.
  for (let k = 0; k < 2; k++) for (let i = 1; i < out.length - 1; i++) {
    const a = out[i - 1]!, b = out[i]!, c = out[i + 1]!, nx = a.nx + 2 * b.nx + c.nx, nz = a.nz + 2 * b.nz + c.nz, l = Math.hypot(nx, nz) || 1;
    b.nx = nx / l; b.nz = nz / l;
  }
  return out;
}

/**
 * A ribbon of fresh pasta with frilled edges (mafaldine) along a line: this kitchen's conveyor.
 * 6.6 mm wide over the frills, so a belt laid against its end continues it.
 */
export function pastaRibbon(ctx: Ctx, pts: readonly P2[], o: { width?: number; phase?: number; shadow?: number } = {}): void {
  const w = o.width ?? 6.6, hw = w / 2 - 0.36, sm = resample(pts), ph = o.phase ?? 0;
  const edge = (side: 1 | -1, k: number): P2[] => sm.map(q => {
    const off = side * (k + 0.36 * Math.sin((q.s * TAU) / 2.25 + ph + (side > 0 ? 0 : 1.7)));
    return { x: q.x + q.nx * off, z: q.z + q.nz * off };
  });
  const outline = (): void => {
    const l = edge(1, hw), r = edge(-1, hw).reverse();
    ctx.beginPath();
    [...l, ...r].forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
    ctx.closePath();
  };
  const centre = (): void => { ctx.beginPath(); sm.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z))); };
  halo(ctx, 'rgba(70,44,12,0.55)', o.shadow ?? 1.3, () => { outline(); ctx.fillStyle = PASTA.frill; ctx.fill(); });
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
  // The flat middle of the ribbon, lit along its crown.
  centre(); ctx.strokeStyle = PASTA.band; ctx.lineWidth = w - 2.5; ctx.stroke();
  centre(); ctx.strokeStyle = rgba(PASTA.shine, 0.85); ctx.lineWidth = w - 4.6; ctx.stroke();
  // The creases where the frills begin, and the frills' own little folds.
  for (const side of [1, -1] as const) {
    const c = edge(side, hw - 1.05);
    ctx.beginPath(); c.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
    ctx.strokeStyle = rgba(PASTA.crease, 0.75); ctx.lineWidth = 0.28; ctx.stroke();
    ctx.strokeStyle = rgba(PASTA.crease, 0.5); ctx.lineWidth = 0.2;
    ctx.beginPath();
    for (const q of sm) {
      const t = ((q.s * TAU) / 2.25 + ph + (side > 0 ? 0 : 1.7)) / TAU;
      if (Math.abs(t - Math.round(t)) > 0.1) continue; // near each crest of the frill
      ctx.moveTo(q.x + q.nx * side * (hw - 0.95), q.z + q.nz * side * (hw - 0.95)); ctx.lineTo(q.x + q.nx * side * (hw + 0.2), q.z + q.nz * side * (hw + 0.2));
    }
    ctx.stroke();
  }
  outline(); ctx.strokeStyle = PASTA.line; ctx.lineWidth = 0.26; ctx.stroke();
  ctx.restore();
}

/** An arrow head pressed across a ribbon, pointing along `turn`. */
export function chevron(ctx: Ctx, x: number, z: number, turn: number, w = 6.6, color = '#74441a'): void {
  at(ctx, x, z, turn, () => {
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-w * 0.2, -w * 0.3); ctx.lineTo(w * 0.16, 0); ctx.lineTo(-w * 0.2, w * 0.3);
    ctx.strokeStyle = rgba('#fff3c4', 0.7); ctx.lineWidth = w * 0.3; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = w * 0.19; ctx.stroke();
  });
}

/** A lozenge of rolled dough (the Plate's shape), `s` mm long. */
export function lozenge(ctx: Ctx, x: number, z: number, s: number, turn: number): void {
  at(ctx, x, z, turn, () => {
    const p = (): void => { ctx.beginPath(); ctx.moveTo(-s * 0.32, -s * 0.3); ctx.lineTo(s * 0.5, -s * 0.3); ctx.lineTo(s * 0.32, s * 0.3); ctx.lineTo(-s * 0.5, s * 0.3); ctx.closePath(); };
    halo(ctx, SHADOW, 0.6, () => { p(); ctx.fillStyle = PASTA.band; ctx.fill(); });
    p(); ctx.fillStyle = linear(ctx, 0, -s * 0.3, 0, s * 0.3, [[0, PASTA.band], [0.5, PASTA.shine], [1, PASTA.band]]); ctx.fill();
    ctx.strokeStyle = PASTA.line; ctx.lineWidth = 0.2; ctx.lineJoin = 'round'; ctx.stroke();
  });
}

/** A bow of farfalle, `s` mm long. */
export function farfalla(ctx: Ctx, x: number, z: number, s: number, turn: number): void {
  at(ctx, x, z, turn, () => {
    const h = s * 0.62, p = (): void => {
      ctx.beginPath();
      ctx.moveTo(-s / 2, -h / 2);
      // zigzag left end
      for (let i = 1; i <= 4; i++) ctx.lineTo(-s / 2 + (i % 2 ? 0.07 * s : 0), -h / 2 + (h * i) / 4);
      ctx.quadraticCurveTo(-s * 0.12, h * 0.14, 0, h * 0.16);
      ctx.quadraticCurveTo(s * 0.12, h * 0.14, s / 2, h / 2);
      for (let i = 1; i <= 4; i++) ctx.lineTo(s / 2 - (i % 2 ? 0.07 * s : 0), h / 2 - (h * i) / 4);
      ctx.quadraticCurveTo(s * 0.12, -h * 0.14, 0, -h * 0.16);
      ctx.quadraticCurveTo(-s * 0.12, -h * 0.14, -s / 2, -h / 2);
      ctx.closePath();
    };
    halo(ctx, SHADOW, 0.7, () => { p(); ctx.fillStyle = PASTA.frill; ctx.fill(); });
    p(); ctx.fillStyle = linear(ctx, -s / 2, 0, s / 2, 0, [[0, PASTA.band], [0.3, PASTA.shine], [0.5, PASTA.frill], [0.7, PASTA.shine], [1, PASTA.band]]); ctx.fill();
    ctx.strokeStyle = PASTA.line; ctx.lineWidth = 0.22; ctx.lineJoin = 'round'; ctx.stroke();
    // pinch folds
    ctx.strokeStyle = rgba(PASTA.crease, 0.9); ctx.lineWidth = 0.22;
    ctx.beginPath();
    for (const k of [-0.07, 0, 0.07]) { ctx.moveTo(-s * 0.16, k * s); ctx.lineTo(s * 0.16, k * s); }
    ctx.stroke();
  });
}

/** A square raviolo with a crimped edge, `s` mm across. */
export function raviolo(ctx: Ctx, x: number, z: number, s: number, turn = 0): void {
  at(ctx, x, z, turn, () => {
    const h = s / 2, n = 4, p = (): void => {
      ctx.beginPath();
      for (let side = 0; side < 4; side++) for (let i = 0; i < n; i++) {
        const t0 = -h + (s * i) / n, t1 = t0 + s / (2 * n), t2 = t0 + s / n;
        const pt = (t: number, d: number): [number, number] => (side === 0 ? [t, -d] : side === 1 ? [d, t] : side === 2 ? [-t, d] : [-d, -t]);
        const a = pt(t0, h), b = pt(t1, h * 0.86), c = pt(t2, h);
        if (side === 0 && i === 0) ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]);
      }
      ctx.closePath();
    };
    halo(ctx, SHADOW, 0.6, () => { p(); ctx.fillStyle = PASTA.frill; ctx.fill(); });
    p(); ctx.fillStyle = PASTA.band; ctx.fill(); ctx.strokeStyle = PASTA.line; ctx.lineWidth = 0.2; ctx.lineJoin = 'round'; ctx.stroke();
    fillCircle(ctx, 0, 0, s * 0.27, radial(ctx, 0, 0, 0, s * 0.3, [[0, '#fbeab0'], [0.7, PASTA.band], [1, rgba(PASTA.crease, 0.6)]]));
  });
}

/** A nest of thin strands inside a circle (the pot's pasta). */
export function strands(ctx: Ctx, x: number, z: number, r: number, rng: Rng, n = 16): void {
  ctx.save();
  ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); ctx.clip();
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const a = rng() * TAU, rr = r * between(rng, 0.25, 0.92), cx = x + Math.cos(a) * (r - rr) * rng(), cz = z + Math.sin(a) * (r - rr) * rng(), a0 = rng() * TAU, len = between(rng, 2.2, 5.2);
    for (const [c, wd] of [[PASTA.line, 0.9], [PASTA.band, 0.62], [PASTA.shine, 0.22]] as const) {
      ctx.strokeStyle = c; ctx.lineWidth = wd;
      ctx.beginPath(); ctx.ellipse(cx, cz, rr, rr * between(rng, 0.7, 1), a, a0, a0 + len); ctx.stroke();
    }
  }
  ctx.restore();
}

// ── Greens and other food ───────────────────────────────────────────────────────────────────────

export function basilLeaf(ctx: Ctx, x: number, z: number, len: number, turn: number, bend = 0.12): void {
  at(ctx, x, z, turn, () => {
    const w = len * 0.6, p = (): void => {
      ctx.beginPath(); ctx.moveTo(-len / 2, 0);
      ctx.bezierCurveTo(-len * 0.3, -w * 0.7, len * 0.22, -w * 0.62, len / 2, len * bend);
      ctx.bezierCurveTo(len * 0.2, w * 0.66, -len * 0.3, w * 0.62, -len / 2, 0);
      ctx.closePath();
    };
    halo(ctx, 'rgba(40,46,18,0.45)', 0.9, () => { p(); ctx.fillStyle = '#44702a'; ctx.fill(); });
    p(); ctx.fillStyle = linear(ctx, 0, -w * 0.55, 0, w * 0.55, [[0, '#3c6a27'], [0.3, '#5e9238'], [0.5, '#86b552'], [0.7, '#5e9238'], [1, '#3c6a27']]); ctx.fill();
    ctx.strokeStyle = '#2f5420'; ctx.lineWidth = 0.22; ctx.stroke();
    ctx.strokeStyle = 'rgba(190,222,140,0.85)'; ctx.lineWidth = 0.24; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.quadraticCurveTo(0, -len * 0.02, len * 0.46, len * bend); ctx.stroke();
    ctx.strokeStyle = 'rgba(40,80,28,0.55)'; ctx.lineWidth = 0.16;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) { const t = -0.28 + i * 0.17; for (const s of [-1, 1]) { ctx.moveTo(len * t, 0); ctx.quadraticCurveTo(len * (t + 0.08), s * w * 0.2, len * (t + 0.15), s * w * (0.36 - i * 0.05)); } }
    ctx.stroke();
    // the stalk
    ctx.strokeStyle = '#5e8a3a'; ctx.lineWidth = 0.4;
    ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.lineTo(-len * 0.62, 0); ctx.stroke();
  });
}

export function tomato(ctx: Ctx, x: number, z: number, r: number, turn = 0): void {
  halo(ctx, 'rgba(70,24,14,0.5)', 0.9, () => fillCircle(ctx, x, z, r, '#b52f25'));
  fillCircle(ctx, x, z, r, radial(ctx, x, z, r * 0.1, r, [[0, '#f0715c'], [0.4, '#d8402f'], [0.82, '#b22a22'], [1, '#7f1c18']]));
  // The soft ring of light a round fruit catches from above.
  strokeCircle(ctx, x, z, r * 0.5, 'rgba(255,214,196,0.5)', r * 0.13);
  at(ctx, x, z, turn, () => {
    ctx.fillStyle = '#4c7a2c'; ctx.strokeStyle = '#2f5420'; ctx.lineWidth = 0.14;
    ctx.beginPath();
    for (let i = 0; i < 5; i++) { const a = (i * TAU) / 5, b = a + TAU / 10; ctx.lineTo(Math.cos(a) * r * 0.56, Math.sin(a) * r * 0.56); ctx.lineTo(Math.cos(b) * r * 0.14, Math.sin(b) * r * 0.14); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    fillCircle(ctx, 0, 0, r * 0.12, '#7fa64a');
  });
}

export function garlicBulb(ctx: Ctx, x: number, z: number, r: number, turn = 0): void {
  at(ctx, x, z, turn, () => {
    const p = (): void => {
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) { const a = (i * TAU) / 6, b = a - TAU / 12; if (i === 0) ctx.moveTo(r, 0); else ctx.quadraticCurveTo(Math.cos(b) * r * 1.22, Math.sin(b) * r * 1.22, Math.cos(a) * r, Math.sin(a) * r); }
      ctx.closePath();
    };
    halo(ctx, 'rgba(74,48,20,0.7)', 1.2, () => { p(); ctx.fillStyle = '#d9cdb8'; ctx.fill(); });
    p(); ctx.fillStyle = radial(ctx, 0, 0, 0, r * 1.15, [[0, '#fffdf6'], [0.5, '#efe5d2'], [1, '#bda98a']]); ctx.fill();
    ctx.strokeStyle = '#7a6748'; ctx.lineWidth = 0.3; ctx.stroke();
    ctx.strokeStyle = 'rgba(160,120,150,0.5)'; ctx.lineWidth = 0.22;
    ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = (i * TAU) / 6; ctx.moveTo(Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2); ctx.lineTo(Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98); } ctx.stroke();
    fillCircle(ctx, 0, 0, r * 0.2, '#b9a27c'); fillCircle(ctx, 0, 0, r * 0.1, '#7d6a4a');
  });
}
export function garlicClove(ctx: Ctx, x: number, z: number, len: number, turn: number): void {
  at(ctx, x, z, turn, () => {
    const p = (): void => { ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.bezierCurveTo(-len * 0.3, -len * 0.42, len * 0.3, -len * 0.3, len / 2, 0); ctx.bezierCurveTo(len * 0.3, len * 0.26, -len * 0.3, len * 0.3, -len / 2, 0); ctx.closePath(); };
    halo(ctx, SHADOW, 0.7, () => { p(); ctx.fillStyle = '#e6dcc8'; ctx.fill(); });
    p(); ctx.fillStyle = linear(ctx, -len / 2, 0, len / 2, 0, [[0, '#efe4cf'], [0.6, '#fbf6ea'], [1, '#cfa3aa']]); ctx.fill();
    ctx.strokeStyle = '#7a6748'; ctx.lineWidth = 0.26; ctx.stroke();
  });
}

export function peppercorn(ctx: Ctx, x: number, z: number, r: number): void {
  halo(ctx, SHADOW, 0.4, () => fillCircle(ctx, x, z, r, '#2a211b'));
  fillCircle(ctx, x, z, r, radial(ctx, x, z, 0, r, [[0, '#7a6a5c'], [0.45, '#40332a'], [1, '#1c1511']]));
}

export function olive(ctx: Ctx, x: number, z: number, len: number, turn: number, green = false): void {
  at(ctx, x, z, turn, () => {
    const c = green ? ['#c6cf7a', '#8a9440', '#566022'] : ['#7a6a80', '#3a2c3e', '#1d1420'];
    halo(ctx, SHADOW, 0.7, () => { ctx.beginPath(); ctx.ellipse(0, 0, len / 2, len * 0.36, 0, 0, TAU); ctx.fillStyle = c[1]!; ctx.fill(); });
    ctx.beginPath(); ctx.ellipse(0, 0, len / 2, len * 0.36, 0, 0, TAU);
    ctx.fillStyle = radial(ctx, 0, 0, 0, len / 2, [[0, c[0]!], [0.5, c[1]!], [1, c[2]!]]); ctx.fill();
    fillCircle(ctx, len * 0.42, 0, len * 0.06, 'rgba(20,14,10,0.7)');
  });
}
export function oliveLeaf(ctx: Ctx, x: number, z: number, len: number, turn: number): void {
  at(ctx, x, z, turn, () => {
    const w = len * 0.2, p = (): void => { ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.quadraticCurveTo(0, -w * 1.5, len / 2, 0); ctx.quadraticCurveTo(0, w * 1.5, -len / 2, 0); ctx.closePath(); };
    halo(ctx, 'rgba(40,46,18,0.4)', 0.6, () => { p(); ctx.fillStyle = '#7d8c5c'; ctx.fill(); });
    p(); ctx.fillStyle = linear(ctx, 0, -w, 0, w, [[0, '#66784a'], [0.5, '#a3b07c'], [1, '#66784a']]); ctx.fill();
    ctx.strokeStyle = '#4c5a36'; ctx.lineWidth = 0.16; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.lineTo(len / 2, 0); ctx.strokeStyle = 'rgba(220,228,190,0.7)'; ctx.lineWidth = 0.16; ctx.stroke();
  });
}

/** A meatball, browned. */
export function meatball(ctx: Ctx, x: number, z: number, r: number, rng: Rng): void {
  halo(ctx, 'rgba(10,6,4,0.7)', 0.9, () => fillCircle(ctx, x, z, r, '#5a3220'));
  fillCircle(ctx, x, z, r, radial(ctx, x, z, 0, r, [[0, '#c98a58'], [0.45, '#96582f'], [0.85, '#63341c'], [1, '#3d1e10']]));
  for (let i = 0; i < 7; i++) { const a = rng() * TAU, d = r * Math.sqrt(rng()) * 0.8; fillCircle(ctx, x + Math.cos(a) * d, z + Math.sin(a) * d, r * between(rng, 0.06, 0.14), rng() < 0.4 ? 'rgba(70,110,40,0.75)' : 'rgba(60,28,12,0.55)'); }
  strokeCircle(ctx, x, z, r * 0.42, 'rgba(255,220,180,0.28)', r * 0.16);
}

export function coffeeBean(ctx: Ctx, x: number, z: number, len: number, turn: number): void {
  at(ctx, x, z, turn, () => {
    halo(ctx, SHADOW, 0.5, () => { ctx.beginPath(); ctx.ellipse(0, 0, len / 2, len * 0.34, 0, 0, TAU); ctx.fillStyle = '#4a2a17'; ctx.fill(); });
    ctx.beginPath(); ctx.ellipse(0, 0, len / 2, len * 0.34, 0, 0, TAU);
    ctx.fillStyle = radial(ctx, 0, 0, 0, len / 2, [[0, '#8a5a38'], [0.6, '#5a3520'], [1, '#2e190d']]); ctx.fill();
    ctx.strokeStyle = '#1f0f07'; ctx.lineWidth = 0.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-len * 0.4, 0); ctx.bezierCurveTo(-len * 0.15, -len * 0.12, len * 0.15, len * 0.12, len * 0.4, 0); ctx.stroke();
  });
}

/** Crumbs, flecks: `n` small irregular dots around (x, z) within radius r. */
export function crumbs(ctx: Ctx, x: number, z: number, r: number, n: number, rng: Rng, colors: readonly string[] = ['#c89d5e', '#b07f44', '#e2c389']): void {
  for (let i = 0; i < n; i++) {
    const a = rng() * TAU, d = r * Math.sqrt(rng()), s = between(rng, 0.18, 0.5);
    ctx.fillStyle = colors[Math.floor(rng() * colors.length)]!;
    blob(ctx, x + Math.cos(a) * d, z + Math.sin(a) * d, s, rng, 0.35, 5);
    ctx.fill();
  }
}

/** A heap or dusting of flour: soft white, densest in the middle. */
export function flour(ctx: Ctx, x: number, z: number, r: number, rng: Rng, strength = 0.8): void {
  ctx.save();
  for (let i = 0; i < 5; i++) {
    const a = rng() * TAU, d = r * 0.45 * rng(), rr = r * between(rng, 0.45, 0.8);
    const cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d;
    ctx.fillStyle = radial(ctx, cx, cz, 0, rr, [[0, `rgba(255,253,246,${0.5 * strength})`], [0.6, `rgba(255,253,246,${0.22 * strength})`], [1, 'rgba(255,253,246,0)']]);
    ctx.beginPath(); ctx.arc(cx, cz, rr, 0, TAU); ctx.fill();
  }
  for (let i = 0; i < r * r * 0.9; i++) {
    const a = rng() * TAU, d = r * 1.15 * Math.pow(rng(), 0.7);
    fillCircle(ctx, x + Math.cos(a) * d, z + Math.sin(a) * d, between(rng, 0.08, 0.24), `rgba(255,254,250,${between(rng, 0.35, 0.9) * strength})`);
  }
  ctx.restore();
}

// ── Dishes ──────────────────────────────────────────────────────────────────────────────────────

/** A small white dish seen from above, radius r; returns nothing, the caller fills it. */
export function dish(ctx: Ctx, x: number, z: number, r: number, rim = '#b5533a'): void {
  halo(ctx, SHADOW, 1.3, () => fillCircle(ctx, x, z, r, '#e9e2d2'));
  fillCircle(ctx, x, z, r, radial(ctx, x, z, r * 0.55, r, [[0, '#f4efe4'], [0.35, '#fffdf8'], [0.8, '#f3ede0'], [1, '#d9cfbb']]));
  fillCircle(ctx, x, z, r * 0.68, radial(ctx, x, z, r * 0.3, r * 0.68, [[0, '#fbf8f0'], [0.8, '#f1ebdd'], [1, '#ddd3bf']]));
  strokeCircle(ctx, x, z, r * 0.9, rim, r * 0.045);
}

// ── Signs: glazed tiles that carry the game's symbols ───────────────────────────────────────────

const SIGN_LINE = '#8b3f28';
export function plaque(ctx: Ctx, x: number, z: number, w: number, h: number, r: number): void {
  halo(ctx, 'rgba(60,36,16,0.6)', 1.1, () => { box(ctx, x, z, w, h, r); ctx.fillStyle = '#efe7d6'; ctx.fill(); });
  box(ctx, x, z, w, h, r);
  ctx.fillStyle = linear(ctx, x, z - h / 2, x, z + h / 2, [[0, '#fffdf7'], [0.5, '#fbf7ec'], [1, '#ece3cf']]); ctx.fill();
  ctx.strokeStyle = '#b9a987'; ctx.lineWidth = 0.22; ctx.stroke();
  box(ctx, x, z, w - 1.1, h - 1.1, Math.max(0.2, r - 0.55));
  ctx.strokeStyle = SIGN_LINE; ctx.lineWidth = 0.3; ctx.stroke();
}
export function materialSign(ctx: Ctx, m: Material, x: number, z: number, size: number): void {
  icon(ctx, m, x, z, size, { fill: GREEN[m], stroke: m === 'tesseract' ? '#0a2a0f' : tone(GREEN[m], -0.42), width: size * 0.05 });
}
export function boltSign(ctx: Ctx, x: number, z: number, size: number): void {
  bolt(ctx, x, z, size, { fill: POWER, stroke: '#6b4a08', width: size * 0.055 });
}
export function plusSign(ctx: Ctx, x: number, z: number, size: number, color = '#2a1c10'): void { plus(ctx, x, z, size, color, size * 0.22); }
