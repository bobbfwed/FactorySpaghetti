// Mainboard: the parts soldered to the board, seen from straight above and lit from straight above.
// Precise shapes, no outlines: depth comes from bevels, pads under the parts and close shadows.

import { bolt, icon, plus } from '../lib/flat';
import type { Material, P2 } from '../lib/types';
import { GREEN, POWER, TAU, at, box, fillCircle, halo, line, linear, ngon, radial, rgba, strokeCircle, tone, type Ctx, type Rng } from '../shared-mainboard/kit';

export const C = {
  mask: '#191b1f', maskDeep: '#0f1012', trace: '#4f4332', traceHi: '#866e49', hatch: '#23262b',
  gold: '#d6b25a', goldHi: '#f8e9ac', goldLo: '#8a6f2c', copper: '#c97a45', copperHi: '#f1b98a', copperLo: '#7a4324',
  silk: '#e9e7de', tin: '#c6cace', tinHi: '#f6f8f9', tinLo: '#7d838a', chip: '#2a2c30', chipHi: '#40444a', chipLo: '#17181b',
} as const;
const SHADOW = 'rgba(0,0,0,0.75)';

// ── Copper under the mask, gold where it is bare ────────────────────────────────────────────────

/** Traces under the solder mask: every line of `lines` as one lane `w` mm wide. */
export function traces(ctx: Ctx, lines: readonly (readonly P2[])[], w = 0.62): void {
  ctx.save();
  ctx.lineJoin = 'miter'; ctx.miterLimit = 4; ctx.lineCap = 'butt';
  for (const [color, width] of [[C.maskDeep, w + 0.5], [C.trace, w], [C.traceHi, w * 0.36]] as const) {
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath();
    for (const l of lines) l.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
    ctx.stroke();
  }
  ctx.restore();
}

/** A via: a small plated hole. */
export function via(ctx: Ctx, x: number, z: number, r = 0.66): void {
  fillCircle(ctx, x, z, r + 0.3, C.maskDeep);
  fillCircle(ctx, x, z, r, radial(ctx, x, z, r * 0.3, r, [[0, '#5c4c2a'], [0.55, '#b39552'], [1, '#7f6a3a']]));
  fillCircle(ctx, x, z, r * 0.42, '#08090a');
}

const goldAcross = (ctx: Ctx, a: P2, b: P2): CanvasGradient => linear(ctx, a.x, a.z, b.x, b.z, [[0, C.goldLo], [0.14, C.gold], [0.5, C.goldHi], [0.86, C.gold], [1, C.goldLo]]);

/** A bare gold lane along a line (an input, an output, a mine's exit): the board's own conveyor. */
export function goldLane(ctx: Ctx, pts: readonly P2[], w = 6.4): void {
  const a = pts[0]!, b = pts[pts.length - 1]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = (-(b.z - a.z) / l) * w / 2, nz = ((b.x - a.x) / l) * w / 2;
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
  line(ctx, pts); ctx.strokeStyle = C.maskDeep; ctx.lineWidth = w + 0.9; ctx.stroke();
  // Straight lanes shine along their middle; a winding one is laid in three passes.
  const straight = pts.length === 2;
  line(ctx, pts); ctx.strokeStyle = straight ? goldAcross(ctx, { x: a.x + nx, z: a.z + nz }, { x: a.x - nx, z: a.z - nz }) : C.goldLo; ctx.lineWidth = w; ctx.stroke();
  if (!straight) {
    line(ctx, pts); ctx.strokeStyle = C.gold; ctx.lineWidth = w * 0.74; ctx.stroke();
    line(ctx, pts); ctx.strokeStyle = rgba(C.goldHi, 0.8); ctx.lineWidth = w * 0.3; ctx.stroke();
  }
  ctx.restore();
}
/** An arrow head etched out of a gold lane. */
export function laneArrow(ctx: Ctx, x: number, z: number, turn: number, w = 6.4): void {
  at(ctx, x, z, turn, () => {
    ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(-w * 0.22, -w * 0.34); ctx.lineTo(w * 0.16, 0); ctx.lineTo(-w * 0.22, w * 0.34);
    ctx.strokeStyle = C.mask; ctx.lineWidth = w * 0.2; ctx.stroke();
  });
}

/** A plated socket hole: where a belt plugs in. */
export function socket(ctx: Ctx, x: number, z: number, turn: number): void {
  fillCircle(ctx, x, z, 3.25, C.maskDeep);
  fillCircle(ctx, x, z, 2.75, radial(ctx, x, z, 1.1, 2.75, [[0, C.goldLo], [0.3, C.gold], [0.55, C.goldHi], [0.8, C.gold], [1, C.goldLo]]));
  fillCircle(ctx, x, z, 1.2, radial(ctx, x, z, 0, 1.2, [[0, '#22201c'], [0.7, '#0c0c0c'], [1, '#000000']]));
  // Silkscreen brackets on both sides.
  ctx.save();
  ctx.strokeStyle = C.silk; ctx.lineWidth = 0.28; ctx.lineCap = 'butt';
  for (const s of [0, Math.PI]) { ctx.beginPath(); ctx.arc(x, z, 3.85, turn + s + Math.PI / 2 - 0.62, turn + s + Math.PI / 2 + 0.62); ctx.stroke(); }
  ctx.restore();
}

/** A bare round gold pad (test point, fiducial). */
export function pad(ctx: Ctx, x: number, z: number, r: number, ring = true): void {
  if (ring) fillCircle(ctx, x, z, r * 2, C.maskDeep);
  fillCircle(ctx, x, z, r, radial(ctx, x, z, 0, r, [[0, C.goldHi], [0.6, C.gold], [1, C.goldLo]]));
}

// ── Silkscreen ──────────────────────────────────────────────────────────────────────────────────

export function silkBox(ctx: Ctx, x: number, z: number, w: number, h: number, r = 0.6, gap = 0): void {
  ctx.save();
  ctx.strokeStyle = C.silk; ctx.lineWidth = 0.26;
  if (gap > 0) ctx.setLineDash([w - gap, gap]);
  box(ctx, x, z, w, h, r); ctx.stroke();
  ctx.restore();
}
/** A white printed label for the game's symbols. */
export function label(ctx: Ctx, x: number, z: number, w: number, h: number, r: number): void {
  halo(ctx, 'rgba(0,0,0,0.6)', 0.7, () => { box(ctx, x, z, w, h, r); ctx.fillStyle = C.silk; ctx.fill(); });
  box(ctx, x, z, w, h, r); ctx.fillStyle = linear(ctx, x, z - h / 2, x, z + h / 2, [[0, '#f6f5ee'], [1, '#e2e0d5']]); ctx.fill();
  box(ctx, x, z, w - 1, h - 1, Math.max(0.2, r - 0.5)); ctx.strokeStyle = 'rgba(40,44,50,0.55)'; ctx.lineWidth = 0.18; ctx.stroke();
}
export function materialMark(ctx: Ctx, m: Material, x: number, z: number, size: number): void {
  icon(ctx, m, x, z, size, { fill: GREEN[m], stroke: m === 'tesseract' ? '#06200b' : tone(GREEN[m], -0.45), width: size * 0.05 });
}
export function boltMark(ctx: Ctx, x: number, z: number, size: number): void { bolt(ctx, x, z, size, { fill: POWER, stroke: '#4a3806', width: size * 0.06 }); }
export function plusMark(ctx: Ctx, x: number, z: number, size: number, color = '#16181b'): void { plus(ctx, x, z, size, color, size * 0.22); }

// ── Parts ───────────────────────────────────────────────────────────────────────────────────────

/** A small ceramic capacitor or resistor on its two pads, `l` long. */
export function chipPart(ctx: Ctx, x: number, z: number, turn: number, l = 3, kind: 'cap' | 'res' = 'cap'): void {
  at(ctx, x, z, turn, () => {
    const w = l * 0.52;
    for (const s of [-1, 1]) { box(ctx, s * l * 0.4, 0, l * 0.42, w + 0.5, 0.15); ctx.fillStyle = C.gold; ctx.fill(); }
    halo(ctx, SHADOW, 0.35, () => { box(ctx, 0, 0, l, w, 0.12); ctx.fillStyle = kind === 'cap' ? '#b89264' : '#1c1d20'; ctx.fill(); });
    box(ctx, 0, 0, l * 0.56, w, 0); ctx.fillStyle = kind === 'cap' ? linear(ctx, 0, -w / 2, 0, w / 2, [[0, '#a37d52'], [0.5, '#d2b184'], [1, '#a37d52']]) : linear(ctx, 0, -w / 2, 0, w / 2, [[0, '#141518'], [0.5, '#30333a'], [1, '#141518']]); ctx.fill();
    for (const s of [-1, 1]) { box(ctx, s * l * 0.39, 0, l * 0.22, w, 0.1); ctx.fillStyle = linear(ctx, 0, -w / 2, 0, w / 2, [[0, C.tinLo], [0.5, C.tinHi], [1, C.tinLo]]); ctx.fill(); }
    if (kind === 'res') { ctx.fillStyle = 'rgba(233,231,222,0.8)'; for (const k of [-0.2, 0, 0.2]) ctx.fillRect(k * l - 0.07 * l, -w * 0.22, 0.1 * l, w * 0.44); }
  });
}

/** An electrolytic capacitor: an aluminium can with its sleeve, radius r. */
export function can(ctx: Ctx, x: number, z: number, r: number, turn = 0): void {
  halo(ctx, SHADOW, 1.1, () => fillCircle(ctx, x, z, r, '#15161a'));
  fillCircle(ctx, x, z, r, radial(ctx, x, z, r * 0.8, r, [[0, '#2a2d35'], [0.5, '#1a1c22'], [1, '#0c0d10']]));
  // The stripe that marks its minus side.
  ctx.beginPath(); ctx.arc(x, z, r, turn - 0.62, turn + 0.62); ctx.arc(x, z, r * 0.8, turn + 0.62, turn - 0.62, true); ctx.closePath(); ctx.fillStyle = '#c9a856'; ctx.fill();
  fillCircle(ctx, x, z, r * 0.82, radial(ctx, x, z, 0, r * 0.82, [[0, '#fafbfb'], [0.55, '#d5d9dc'], [0.9, '#a1a6ac'], [1, '#6f757c']]));
  // The pressed vent.
  ctx.save();
  ctx.strokeStyle = 'rgba(90,96,104,0.75)'; ctx.lineWidth = r * 0.05; ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 3; i++) { const a = turn + Math.PI / 2 + (i * TAU) / 3; ctx.moveTo(x, z); ctx.lineTo(x + Math.cos(a) * r * 0.6, z + Math.sin(a) * r * 0.6); }
  ctx.stroke();
  ctx.restore();
  strokeCircle(ctx, x, z, r * 0.66, 'rgba(255,255,255,0.5)', r * 0.04);
}

/** A ring coil: copper wire wound round a dark core. */
export function toroid(ctx: Ctx, x: number, z: number, r: number, turns = 22, turn = 0): void {
  halo(ctx, SHADOW, 1.2, () => fillCircle(ctx, x, z, r, '#1b1c1f'));
  fillCircle(ctx, x, z, r, radial(ctx, x, z, r * 0.4, r, [[0, '#141516'], [0.5, '#2b2c2f'], [1, '#131415']]));
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < turns; i++) {
    const a = turn + (i * TAU) / turns, c = Math.cos(a), s = Math.sin(a);
    const g = linear(ctx, x + c * r * 0.36, z + s * r * 0.36, x + c * r, z + s * r, [[0, C.copperLo], [0.3, C.copper], [0.62, C.copperHi], [0.85, C.copper], [1, C.copperLo]]);
    ctx.strokeStyle = g; ctx.lineWidth = (r * 0.62 * TAU) / turns * 0.74;
    ctx.beginPath(); ctx.moveTo(x + c * r * 0.4, z + s * r * 0.4); ctx.lineTo(x + c * r * 0.98, z + s * r * 0.98); ctx.stroke();
  }
  ctx.restore();
  fillCircle(ctx, x, z, r * 0.36, radial(ctx, x, z, 0, r * 0.36, [[0, '#1d2024'], [1, '#0a0b0c']]));
}

/** A moulded power choke: a grey block with rounded corners. */
export function choke(ctx: Ctx, x: number, z: number, s: number): void {
  for (const k of [-1, 1]) { box(ctx, x + k * s * 0.5, z, s * 0.3, s * 0.7, 0.1); ctx.fillStyle = C.gold; ctx.fill(); }
  halo(ctx, SHADOW, 0.8, () => { box(ctx, x, z, s, s, s * 0.16); ctx.fillStyle = '#4c5057'; ctx.fill(); });
  box(ctx, x, z, s, s, s * 0.16); ctx.fillStyle = radial(ctx, x, z, 0, s * 0.75, [[0, '#7b8088'], [0.7, '#5a5e66'], [1, '#3a3d43']]); ctx.fill();
  box(ctx, x, z, s * 0.66, s * 0.66, s * 0.2); ctx.strokeStyle = 'rgba(20,22,25,0.5)'; ctx.lineWidth = 0.2; ctx.stroke();
}

/** A stack of cooling fins, w x h, fins running along x. */
export function fins(ctx: Ctx, x: number, z: number, w: number, h: number, turn = 0, n = 7): void {
  at(ctx, x, z, turn, () => {
    halo(ctx, SHADOW, 1, () => { box(ctx, 0, 0, w, h, 0.3); ctx.fillStyle = '#3a3e44'; ctx.fill(); });
    const step = h / n;
    for (let i = 0; i < n; i++) {
      const y = -h / 2 + i * step;
      ctx.fillStyle = linear(ctx, 0, y, 0, y + step, [[0, '#30343a'], [0.25, '#aeb3b9'], [0.5, '#f1f3f4'], [0.75, '#aeb3b9'], [1, '#30343a']]);
      ctx.fillRect(-w / 2, y, w, step);
    }
    box(ctx, 0, 0, w, h, 0.3); ctx.strokeStyle = '#22252a'; ctx.lineWidth = 0.25; ctx.stroke();
  });
}

/** A copper heat pipe through points (straight runs, rounded bends). */
export function heatPipe(ctx: Ctx, pts: readonly P2[], w = 2.1): void {
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  halo(ctx, SHADOW, 0.8, () => { line(ctx, pts); ctx.strokeStyle = C.copperLo; ctx.lineWidth = w; ctx.stroke(); });
  line(ctx, pts); ctx.strokeStyle = C.copper; ctx.lineWidth = w * 0.72; ctx.stroke();
  line(ctx, pts); ctx.strokeStyle = C.copperHi; ctx.lineWidth = w * 0.26; ctx.stroke();
  ctx.restore();
}

/** The black body of a chip, w x h, with a bevelled top. */
export function chipBody(ctx: Ctx, x: number, z: number, w: number, h: number, r = 1): void {
  halo(ctx, SHADOW, 1.4, () => { box(ctx, x, z, w, h, r); ctx.fillStyle = C.chipLo; ctx.fill(); });
  box(ctx, x, z, w, h, r); ctx.fillStyle = C.chipLo; ctx.fill();
  box(ctx, x, z, w - 0.5, h - 0.5, r); ctx.fillStyle = '#6a6f77'; ctx.fill();
  box(ctx, x, z, w - 1.5, h - 1.5, r * 0.7); ctx.fillStyle = radial(ctx, x, z, 2, Math.max(w, h) * 0.7, [[0, '#4d5158'], [1, '#3c4046']]); ctx.fill();
}

/** A row of legs along one side of a chip: `n` of them, `pitch` apart, centred on (x, z), pointing along `turn`. */
export function legs(ctx: Ctx, x: number, z: number, turn: number, n: number, pitch: number, len = 2.9, w = pitch * 0.46): void {
  at(ctx, x, z, turn, () => {
    for (let i = 0; i < n; i++) {
      const y = (i - (n - 1) / 2) * pitch;
      box(ctx, len * 0.78, y, len * 0.62, w + 0.55, 0.12); ctx.fillStyle = C.gold; ctx.fill();
      halo(ctx, 'rgba(0,0,0,0.6)', 0.3, () => { ctx.fillStyle = linear(ctx, 0, 0, len, 0, [[0, C.tinLo], [0.28, C.tinHi], [0.5, C.tin], [0.72, C.tinLo], [0.9, C.tinHi], [1, C.tin]]); ctx.fillRect(-0.2, y - w / 2, len + 0.2, w); });
    }
  });
}

/** A screw head. */
export function screw(ctx: Ctx, x: number, z: number, r: number, turn = 0.6): void {
  halo(ctx, SHADOW, 0.5, () => fillCircle(ctx, x, z, r, C.tinLo));
  fillCircle(ctx, x, z, r, radial(ctx, x, z, 0, r, [[0, C.tinHi], [0.6, C.tin], [1, C.tinLo]]));
  ctx.save();
  ctx.strokeStyle = '#3b4046'; ctx.lineWidth = r * 0.24; ctx.lineCap = 'round';
  for (const a of [turn, turn + Math.PI / 2]) { ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * r * 0.55, z - Math.sin(a) * r * 0.55); ctx.lineTo(x + Math.cos(a) * r * 0.55, z + Math.sin(a) * r * 0.55); ctx.stroke(); }
  ctx.restore();
}

/** A crystal: a small silver can with rounded ends. */
export function crystal(ctx: Ctx, x: number, z: number, turn: number, l = 7.5): void {
  at(ctx, x, z, turn, () => {
    const w = l * 0.38;
    halo(ctx, SHADOW, 0.7, () => { box(ctx, 0, 0, l, w, w / 2); ctx.fillStyle = C.tinLo; ctx.fill(); });
    box(ctx, 0, 0, l, w, w / 2); ctx.fillStyle = linear(ctx, 0, -w / 2, 0, w / 2, [[0, C.tinLo], [0.3, C.tin], [0.5, C.tinHi], [0.7, C.tin], [1, C.tinLo]]); ctx.fill();
    box(ctx, 0, 0, l - 1, w - 1, (w - 1) / 2); ctx.strokeStyle = 'rgba(80,86,94,0.5)'; ctx.lineWidth = 0.16; ctx.stroke();
  });
}

/** A small chip with legs on two sides. */
export function smallChip(ctx: Ctx, x: number, z: number, turn: number, w = 7, h = 5, n = 4): void {
  at(ctx, x, z, turn, () => {
    legs(ctx, 0, -h / 2, -Math.PI / 2, n, w / (n + 0.4), 1.5);
    legs(ctx, 0, h / 2, Math.PI / 2, n, w / (n + 0.4), 1.5);
    chipBody(ctx, 0, 0, w, h, 0.4);
    fillCircle(ctx, -w / 2 + 1.1, h / 2 - 1.1, 0.4, 'rgba(233,231,222,0.6)');
  });
}

/** A screw terminal with `n` screws: where power comes on to the board. */
export function terminal(ctx: Ctx, x: number, z: number, turn: number, n: number): void {
  at(ctx, x, z, turn, () => {
    const pitch = 4.6, w = n * pitch + 1.2, h = 6.2;
    halo(ctx, SHADOW, 1.2, () => { box(ctx, 0, 0, w, h, 0.6); ctx.fillStyle = '#1b1d21'; ctx.fill(); });
    box(ctx, 0, 0, w, h, 0.6); ctx.fillStyle = linear(ctx, 0, -h / 2, 0, h / 2, [[0, '#3a3e45'], [0.5, '#2a2d33'], [1, '#17191c']]); ctx.fill();
    for (let i = 0; i < n; i++) {
      const sx = (i - (n - 1) / 2) * pitch;
      box(ctx, sx, 0, 3.6, 4.6, 0.4); ctx.fillStyle = '#101113'; ctx.fill();
      screw(ctx, sx, -0.2, 1.45, 0.5 + i);
    }
  });
}

/** A coin cell in its holder, radius r. */
export function coinCell(ctx: Ctx, x: number, z: number, r: number): void {
  halo(ctx, SHADOW, 1.6, () => fillCircle(ctx, x, z, r + 2.2, '#15161a'));
  // The holder, with three tabs soldered down.
  for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + (i * TAU) / 3 + Math.PI / 3; at(ctx, x + Math.cos(a) * (r + 2.6), z + Math.sin(a) * (r + 2.6), a, () => { box(ctx, 0, 0, 3.6, 4.4, 0.5); ctx.fillStyle = radial(ctx, 0, 0, 0, 3, [[0, C.goldHi], [1, C.gold]]); ctx.fill(); }); }
  fillCircle(ctx, x, z, r + 2.2, radial(ctx, x, z, r, r + 2.2, [[0, '#0d0e10'], [0.4, '#2c2f35'], [1, '#131417']]));
  // The cell.
  fillCircle(ctx, x, z, r, radial(ctx, x, z, 0, r, [[0, '#f3f5f6'], [0.5, '#d9dde0'], [0.86, '#b2b7bc'], [0.94, '#eef0f1'], [1, '#858b92']]));
  ctx.save();
  for (let k = 0.2; k < 0.84; k += 0.09) strokeCircle(ctx, x, z, r * k, 'rgba(120,128,136,0.14)', 0.14);
  ctx.restore();
  // Its plus, pressed into the steel.
  ctx.save();
  ctx.strokeStyle = 'rgba(96,104,112,0.5)'; ctx.lineWidth = 0.7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - 2.6, z - r * 0.62); ctx.lineTo(x + 2.6, z - r * 0.62); ctx.moveTo(x, z - r * 0.62 - 2.6); ctx.lineTo(x, z - r * 0.62 + 2.6); ctx.stroke();
  ctx.restore();
  // The spring clip that holds it.
  at(ctx, x, z, Math.PI / 2, () => {
    halo(ctx, SHADOW, 0.6, () => { ctx.beginPath(); ctx.moveTo(r + 2.4, -2.6); ctx.lineTo(r - 4.4, -1.5); ctx.lineTo(r - 4.4, 1.5); ctx.lineTo(r + 2.4, 2.6); ctx.closePath(); ctx.fillStyle = linear(ctx, 0, -2.6, 0, 2.6, [[0, C.goldLo], [0.5, C.goldHi], [1, C.goldLo]]); ctx.fill(); });
  });
}

/** A flat spiral coil in bare copper: `turns` turns from r0 out to r1; `sides` > 0 makes it many-cornered. */
export function spiral(ctx: Ctx, x: number, z: number, r0: number, r1: number, turns: number, sides = 0, w?: number): void {
  const pts: P2[] = [], steps = sides > 0 ? turns * sides : turns * 72;
  for (let i = 0; i <= steps; i++) { const t = i / steps, a = t * turns * TAU, r = r0 + (r1 - r0) * t; pts.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r }); }
  const lw = w ?? ((r1 - r0) / turns) * 0.62;
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const [c, k] of [[C.copperLo, 1], [C.copper, 0.74], [C.copperHi, 0.26]] as const) { line(ctx, pts); ctx.strokeStyle = c; ctx.lineWidth = lw * k; ctx.stroke(); }
  ctx.restore();
}

export { ngon };
export type { Rng };
