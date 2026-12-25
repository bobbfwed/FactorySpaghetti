// Trattoria: the cooking stations (buildings) and the great pots (mines).
//
// Every station keeps its middle (the 30 x 26 mm where Control Modules lie) calm: a sheet of dough,
// the bottom of a pan, the crust of a lasagne, the lid of a coffee pot. What tells the stations
// apart sits round that middle, so it still shows with modules on.

import { icon, stackedSquares } from '../../lib/flat';
import type { P2, PieceInfo, Stub } from '../../lib/types';
import { TAU, UPGRADE_BLUE, along, at, between, blob, box, fillCircle, halo, inputKinds, linear, ngon, radial, rgba, signSpots, strokeCircle, stubAngle, type Ctx, type Rng } from '../_shared-B/kit';
import {
  ALU, BRASS, COPPER, INK, IRON, MAPLE, OLIVE, PASTA, STEEL, WALNUT, basilLeaf, boltSign, chevron, coffeeBean, crumbs, dish, flour, knob, lozenge, materialSign, meatball,
  metalBar, metalRing, pastaRibbon, plaque, plusSign, raviolo, strands, wood, type Metal, type WoodTone,
} from './props';

const SHADOW = 'rgba(74,48,20,0.45)';

// ── Ribbons in and out ──────────────────────────────────────────────────────────────────────────

function stubRibbon(ctx: Ctx, s: Stub, into = 1.4): void {
  pastaRibbon(ctx, [along(s, -6.4), along(s, s.length + into)], { phase: s.pos * 1.3 });
  const turn = stubAngle(s) + (s.kind === 'input' ? 0 : Math.PI);
  for (const k of [0.28, 0.6]) { const c = along(s, s.length * k); chevron(ctx, c.x, c.z, turn); }
}
/** How far along a stub the station's body begins. */
function entry(s: Stub, inside: (x: number, z: number) => boolean): number {
  for (let d = 0; d < s.length; d += 0.2) { const q = along(s, d); if (inside(q.x, q.z)) return d; }
  return s.length;
}
/** A clip across a ribbon where it runs into a station. */
function gate(ctx: Ctx, s: Stub, d: number, m: Metal, w = 8.8): void {
  const a = along(s, d, -w / 2), b = along(s, d, w / 2);
  halo(ctx, 'rgba(50,30,10,0.6)', 0.7, () => metalBar(ctx, a, b, 1.9, m));
  knob(ctx, a.x, a.z, 0.75, m); knob(ctx, b.x, b.z, 0.75, m);
}

// ── Signs ───────────────────────────────────────────────────────────────────────────────────────

function signs(ctx: Ctx, p: PieceInfo): void {
  const sp = signSpots(p), ins = inputKinds(p);
  if (ins.length === 1) { plaque(ctx, sp.inputs.x, sp.inputs.z, 11.2, 11.2, 5.6); materialSign(ctx, ins[0]!, sp.inputs.x, sp.inputs.z + 0.3, 8.3); }
  else if (ins.length === 2) {
    plaque(ctx, sp.inputs.x, sp.inputs.z, 9.6, 15.8, 4.4);
    materialSign(ctx, ins[0]!, sp.inputs.x, sp.inputs.z - 3.5, 6.7); materialSign(ctx, ins[1]!, sp.inputs.x, sp.inputs.z + 3.7, 6.9);
  } else if (ins.length >= 3) {
    const x = -25.3, z = sp.inputs.z - 0.3;
    plaque(ctx, x, z, 14.4, 14.8, 4.4);
    materialSign(ctx, ins[0]!, x - 3.3, z - 3.2, 6.1); materialSign(ctx, ins[1]!, x + 3.3, z - 3.5, 6.2); materialSign(ctx, ins[2]!, x, z + 3.5, 6.2);
  }
  if (p.recipe) { plaque(ctx, sp.product.x, sp.product.z, 11.8, 11.8, 5.9); materialSign(ctx, p.recipe.product, sp.product.x, sp.product.z, p.recipe.product === 'tesseract' ? 10 : 8.8); }
  if (p.power > 0) {
    const step = 5.5, w = p.power * step + 3.2;
    plaque(ctx, sp.power.x, sp.power.z, w, 8.8, 3.2);
    for (let i = 0; i < p.power; i++) boltSign(ctx, sp.power.x + (i - (p.power - 1) / 2) * step, sp.power.z, 6.9);
  }
}

// ── Plate Factory: the dough board ──────────────────────────────────────────────────────────────

function rollingPin(ctx: Ctx, x: number, z: number, len: number, turn: number, t: WoodTone): void {
  at(ctx, x, z, turn, () => {
    const body = len * 0.72, w = 5;
    const across = (hw: number): CanvasGradient => linear(ctx, 0, -hw, 0, hw, [[0, t.edge], [0.22, t.base], [0.5, t.light], [0.78, t.base], [1, t.edge]]);
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.roundRect(s > 0 ? body / 2 - 0.4 : -len / 2, -1.25, (len - body) / 2 + 0.4, 2.5, 1.1);
      halo(ctx, SHADOW, 0.9, () => { ctx.fillStyle = across(1.25); ctx.fill(); });
      ctx.strokeStyle = t.edge; ctx.lineWidth = 0.2; ctx.stroke();
    }
    halo(ctx, 'rgba(60,36,12,0.6)', 1.4, () => { box(ctx, 0, 0, body, w, 1.4); ctx.fillStyle = across(w / 2); ctx.fill(); });
    box(ctx, 0, 0, body, w, 1.4); ctx.strokeStyle = t.edge; ctx.lineWidth = 0.25; ctx.stroke();
    ctx.strokeStyle = rgba(t.grain, 0.35); ctx.lineWidth = 0.14;
    ctx.beginPath(); for (const k of [-1.5, -0.6, 0.5, 1.4]) { ctx.moveTo(-body / 2 + 1, k); ctx.lineTo(body / 2 - 1, k + 0.15); } ctx.stroke();
  });
}

function doughSheet(ctx: Ctx, rng: Rng, ragged: boolean): void {
  const path = (): void => {
    if (!ragged) { box(ctx, 0, 0, 31.6, 27.6, 2.8); return; }
    // A hand-rolled sheet: a rounded oblong with a wandering edge.
    ctx.beginPath();
    const n = 40;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU, c = Math.cos(a), s = Math.sin(a), k = Math.pow(Math.pow(Math.abs(c), 5) + Math.pow(Math.abs(s), 5), -1 / 5);
      const wob = 1 + 0.018 * Math.sin(a * 7 + 1) + 0.014 * Math.sin(a * 11 + 3);
      const x = c * k * 16.2 * wob, z = s * k * 14.1 * wob;
      if (i) ctx.lineTo(x, z); else ctx.moveTo(x, z);
    }
    ctx.closePath();
  };
  halo(ctx, 'rgba(90,60,20,0.5)', 1.1, () => { path(); ctx.fillStyle = '#ecd28a'; ctx.fill(); });
  path(); ctx.fillStyle = radial(ctx, 0, 0, 3, 21, [[0, '#f9ebbb'], [0.7, '#f3dd9c'], [1, '#e6c97e']]); ctx.fill();
  ctx.strokeStyle = PASTA.line; ctx.lineWidth = 0.24; ctx.stroke();
  ctx.save(); path(); ctx.clip();
  for (let i = 0; i < 46; i++) fillCircle(ctx, between(rng, -15, 15), between(rng, -13, 13), between(rng, 0.1, 0.26), 'rgba(255,253,244,0.75)');
  ctx.restore();
}

function plateStation(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const tone = v === 0 ? MAPLE : OLIVE, bw = 45.2, bh = 39.2, round = v === 0 ? 3.6 : 8;
  flour(ctx, -2, 2, 19, rng, 0.75);
  const board = (): void => box(ctx, 0, 0, bw, bh, round);
  wood(ctx, board, tone, rng, { x0: -23, x1: 23, z0: -20, z1: 20 }, { shadow: 2.2 });
  box(ctx, 0, 0, bw - 1.3, bh - 1.3, round - 0.6); ctx.strokeStyle = 'rgba(255,244,214,0.55)'; ctx.lineWidth = 0.25; ctx.stroke();
  // The hole it hangs by.
  const hole: P2 = v === 0 ? { x: 19.6, z: -16.6 } : { x: -19.2, z: 15.8 };
  fillCircle(ctx, hole.x, hole.z, 1.25, radial(ctx, hole.x, hole.z, 0.3, 1.25, [[0, '#cdbd9d'], [0.75, '#b7a685'], [1, tone.edge]]));
  flour(ctx, 3, -2, 13, rng, 0.6);
  for (const s of p.stubs) stubRibbon(ctx, s);
  for (const s of p.stubs) gate(ctx, s, entry(s, (x, z) => Math.abs(x) < bw / 2 && Math.abs(z) < bh / 2) + 0.2, BRASS);
  doughSheet(ctx, rng, v === 1);
  if (v === 0) {
    rollingPin(ctx, 0, 16.3, 41, 0, OLIVE);
    for (const [x, z, a] of [[18.7, -15.6, 0.3], [19.3, -11.4, -0.5], [-18.8, -16.2, 1.2]] as const) lozenge(ctx, x, z, 4.3, a);
    // The well of flour with an egg in it, where it all begins.
    flour(ctx, -28.3, -13.6, 3.4, rng, 1.6);
    fillCircle(ctx, -28.3, -13.6, 2.0, 'rgba(236,226,204,0.9)');
    fillCircle(ctx, -28.3, -13.6, 1.45, radial(ctx, -28.3, -13.6, 0, 1.45, [[0, '#ffd257'], [0.6, '#f4b022'], [1, '#d48a12']]));
  } else {
    rollingPin(ctx, -1.5, -16.4, 30, 0.03, MAPLE);
    // A pasta wheel and the lozenges it has cut.
    at(ctx, -9, 16.6, -0.12, () => {
      metalBar(ctx, { x: 2.2, z: 0 }, { x: 11.5, z: 0 }, 2.3, { dark: WALNUT.edge, mid: WALNUT.base, light: WALNUT.light, shine: '#c79a6c' });
      metalBar(ctx, { x: -1.2, z: 0 }, { x: 2.6, z: 0 }, 1.1, BRASS, 'butt');
      halo(ctx, SHADOW, 0.6, () => { ngon(ctx, -2.6, 0, 2.5, 14, 0.2); ctx.fillStyle = STEEL.mid; ctx.fill(); });
      fillCircle(ctx, -2.6, 0, 2.2, radial(ctx, -2.6, 0, 0, 2.2, [[0, STEEL.shine], [0.6, STEEL.light], [1, STEEL.dark]]));
      fillCircle(ctx, -2.6, 0, 0.5, BRASS.dark);
    });
    for (const [x, z, a] of [[8.5, 16.2, 0.2], [13.6, 17, -0.3], [18.4, -15.4, 0.9], [18.9, -10.9, 0.1]] as const) lozenge(ctx, x, z, 4.3, a);
    flour(ctx, -27.6, -13.8, 3.2, rng, 1.3);
  }
  crumbs(ctx, 0, 0, 30, 10, rng, ['#f8f1dd', '#e9d7a8']);
}

// ── Sphere Factory: the meatball pan ────────────────────────────────────────────────────────────

function sphereStation(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const R = 25.6, floor = 22.3;
  // Spatters of oil on the worktop.
  for (let i = 0; i < 16; i++) { const a = rng() * TAU, d = between(rng, 26.5, 31), r = between(rng, 0.25, 0.7), x = Math.cos(a) * d, z = Math.sin(a) * d; fillCircle(ctx, x, z, r, radial(ctx, x, z, 0, r, [[0, 'rgba(224,186,84,0.55)'], [1, 'rgba(170,120,40,0.35)']])); }
  // The handle goes out to a corner no belt uses.
  const ha = v === 0 ? -Math.PI / 6 : Math.PI / 4, hl = v === 0 ? 35.2 : 31.6, h0 = { x: Math.cos(ha) * 23, z: Math.sin(ha) * 23 }, h1 = { x: Math.cos(ha) * hl, z: Math.sin(ha) * hl };
  halo(ctx, SHADOW, 1.6, () => metalBar(ctx, h0, h1, v === 0 ? 4.6 : 5, v === 0 ? IRON : { dark: OLIVE.edge, mid: OLIVE.base, light: OLIVE.light, shine: '#f0d6a6' }));
  if (v === 0) fillCircle(ctx, Math.cos(ha) * (hl - 1.2), Math.sin(ha) * (hl - 1.2), 0.95, '#d6cab0');
  else { const k = { x: Math.cos(ha) * 26.6, z: Math.sin(ha) * 26.6 }; knob(ctx, k.x, k.z, 0.8, BRASS); }
  halo(ctx, 'rgba(50,32,14,0.6)', 2.4, () => fillCircle(ctx, 0, 0, R, '#1a1b1d'));
  const metal = v === 0 ? IRON : COPPER;
  metalRing(ctx, 0, 0, floor + 0.9, R, metal);
  // The wall falls away to the floor of the pan.
  fillCircle(ctx, 0, 0, floor + 1, radial(ctx, 0, 0, floor - 2.2, floor + 1, [[0, '#2f2b28'], [0.6, '#1d1b1a'], [1, '#0e0d0d']]));
  fillCircle(ctx, 0, 0, floor - 1.2, radial(ctx, 0, 0, 2, floor - 1.2, [[0, '#4b443d'], [0.75, '#3c3631'], [1, '#2e2a27']]));
  // Oil shining on it.
  ctx.save(); ctx.beginPath(); ctx.arc(0, 0, floor - 1.2, 0, TAU); ctx.clip();
  for (let i = 0; i < 9; i++) { const a = rng() * TAU, d = between(rng, 3, 19), r = between(rng, 2.5, 6), x = Math.cos(a) * d, z = Math.sin(a) * d; ctx.fillStyle = radial(ctx, x, z, 0, r, [[0, 'rgba(214,170,84,0.2)'], [1, 'rgba(214,170,84,0)']]); ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); ctx.fill(); }
  ctx.restore();
  for (const s of p.stubs) stubRibbon(ctx, s);
  // The rim again where a ribbon climbs over it.
  for (const s of p.stubs) gate(ctx, s, entry(s, (x, z) => Math.hypot(x, z) < R - 1), metal === IRON ? STEEL : BRASS, 8.4);
  // Meatballs round the middle, clear of the ribbons, the modules and the signs.
  const spots: (readonly [number, number])[] = v === 0
    ? [[-8.4, 16.3], [-2.8, 16.9], [2.8, 16.9], [8.4, 16.3], [10.6, -16.1], [-18.9, -4.6], [-19.1, 1.4], [18.9, -4.2], [19.1, 1.6], [0, 20.4]]
    : [[-9.6, 16.2], [-4.2, 17.3], [1.4, 17.5], [6.9, 16.9], [11.8, 15.4], [10.4, -16.2], [-19, -3.8], [-18.9, 1.9], [19, -4.4], [18.9, 1.4], [-2.6, 21]];
  for (const [x, z] of spots) {
    strokeCircle(ctx, x, z, 3.5, 'rgba(226,186,110,0.22)', 0.5);
    meatball(ctx, x, z, 2.75, rng);
  }
  // A few needles of rosemary in the oil, and a leaf of basil beside the pan.
  ctx.strokeStyle = '#6f8f4e'; ctx.lineWidth = 0.35; ctx.lineCap = 'round';
  ctx.beginPath();
  for (const [x, z, a] of [[5.6, 20.1, 0.4], [-6.2, 20, 2.2], [14.2, -14.9, 1], [-17.6, -9.2, 2.6], [17.2, -9.4, 0.3]] as const) { ctx.moveTo(x - Math.cos(a) * 1.1, z - Math.sin(a) * 1.1); ctx.lineTo(x + Math.cos(a) * 1.1, z + Math.sin(a) * 1.1); }
  ctx.stroke();
  if (v === 0) basilLeaf(ctx, 24.6, 19.6, 6, 0.9); else { basilLeaf(ctx, 29.4, -13, 6.5, -0.6); crumbs(ctx, 27, -15, 4, 8, rng); }
}

// ── Tesseract Factory: the many-layered lasagne machine ─────────────────────────────────────────

function gear(ctx: Ctx, x: number, z: number, r: number, teeth: number, m: Metal, turn = 0): void {
  const path = (): void => {
    ctx.beginPath();
    for (let i = 0; i < teeth * 4; i++) {
      const a = turn + (i * TAU) / (teeth * 4), k = i % 4 < 2 ? r : r * 0.8;
      ctx.lineTo(x + Math.cos(a) * k, z + Math.sin(a) * k);
    }
    ctx.closePath();
  };
  halo(ctx, SHADOW, 0.9, () => { path(); ctx.fillStyle = m.mid; ctx.fill(); });
  path(); ctx.fillStyle = radial(ctx, x, z, r * 0.2, r, [[0, m.shine], [0.5, m.light], [1, m.dark]]); ctx.fill();
  ctx.strokeStyle = m.dark; ctx.lineWidth = 0.18; ctx.stroke();
  fillCircle(ctx, x, z, r * 0.42, m.dark); knob(ctx, x, z, r * 0.3, m);
}

/** Points evenly spaced along a rounded box round the origin. */
function roundedBoxPoints(hw: number, hh: number, r: number, gap: number): P2[] {
  const out: P2[] = [], sx = hw - r, sz = hh - r, quarter = (Math.PI * r) / 2, total = 4 * (sx + sz) + 4 * quarter, n = Math.round(total / gap);
  for (let i = 0; i < n; i++) {
    let d = (i / n) * total;
    // Top side from its middle, clockwise.
    const legs: (readonly [number, (t: number) => P2])[] = [
      [sx, t => ({ x: t, z: -hh })], [quarter, t => ({ x: sx + Math.sin(t / r) * r, z: -sz - Math.cos(t / r) * r })], [2 * sz, t => ({ x: hw, z: -sz + t })],
      [quarter, t => ({ x: sx + Math.cos(t / r) * r, z: sz + Math.sin(t / r) * r })], [2 * sx, t => ({ x: sx - t, z: hh })], [quarter, t => ({ x: -sx - Math.sin(t / r) * r, z: sz + Math.cos(t / r) * r })],
      [2 * sz, t => ({ x: -hw, z: sz - t })], [quarter, t => ({ x: -sx - Math.cos(t / r) * r, z: -sz - Math.sin(t / r) * r })], [sx, t => ({ x: -sx + t, z: -hh })],
    ];
    for (const [len, at] of legs) { if (d <= len) { out.push(at(d)); break; } d -= len; }
  }
  return out;
}

function tesseractStation(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const RX = 24.4, RZ = 22, flip = v === 0 ? 1 : -1;
  const rim: Metal = v === 0 ? COPPER : BRASS;
  flour(ctx, -3, 24, 7, rng, 0.8); flour(ctx, 6, -25, 5, rng, 0.6);
  // Ravioli wait in a row along the foot of the machine.
  for (let i = 0; i < 5; i++) raviolo(ctx, (i - 2) * 4.75 + (v ? 0.8 : 0), 24.9 + (i % 2) * 0.25, 3.7, (i - 2) * 0.05);
  // A fluted mould: the rim is a row of scallops.
  const flutes = roundedBoxPoints(RX + 0.5, RZ + 0.5, 5.4, 3.55);
  halo(ctx, 'rgba(50,30,12,0.62)', 2.4, () => { for (const q of flutes) fillCircle(ctx, q.x, q.z, 1.95, rim.dark); });
  for (const q of flutes) { fillCircle(ctx, q.x, q.z, 1.95, radial(ctx, q.x, q.z, 0, 1.95, [[0, rim.shine], [0.5, rim.light], [0.9, rim.mid], [1, rim.dark]])); strokeCircle(ctx, q.x, q.z, 1.95, rgba(rim.dark, 0.8), 0.16); }
  box(ctx, 0, 0, RX * 2, RZ * 2, 5); ctx.fillStyle = rim.dark; ctx.fill();
  // The rim, rounded over.
  for (const [inset, c] of [[0, rim.dark], [0.3, rim.mid], [0.65, rim.light], [0.95, rim.shine], [1.25, rim.light], [1.6, rim.mid], [1.95, rim.dark]] as const) { box(ctx, 0, 0, (RX - inset) * 2, (RZ - inset) * 2, 5 - inset * 0.6); ctx.fillStyle = c; ctx.fill(); }
  // The layers, cut away in steps down to... up to the crust: pasta, ragù, béchamel, green pasta, cheese.
  const layers = v === 0 ? ['#e6bd58', '#a8492b', '#f6ecd0', '#7fa34c', '#e9c15c'] : ['#f6ecd0', '#7fa34c', '#e6bd58', '#a8492b', '#f6ecd0'];
  layers.forEach((c, i) => {
    const inset = 2.2 + i * 1.3;
    box(ctx, 0, 0, (RX - inset) * 2, (RZ - inset) * 2, Math.max(1.4, 4 - i * 0.4)); ctx.fillStyle = c; ctx.fill();
    ctx.strokeStyle = 'rgba(70,36,14,0.45)'; ctx.lineWidth = 0.16; ctx.stroke();
  });
  // The four struts from the outer corners to the inner ones: the cube within the cube.
  ctx.lineCap = 'round';
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    metalBar(ctx, { x: sx * (RX - 1.6), z: sz * (RZ - 1.6) }, { x: sx * 15.4, z: sz * 13.4 }, 1.9, BRASS);
    halo(ctx, 'rgba(50,30,10,0.6)', 0.6, () => knob(ctx, sx * (RX - 2.5), sz * (RZ - 2.5), 2.3, BRASS));
    fillCircle(ctx, sx * (RX - 2.5), sz * (RZ - 2.5), 0.8, rim.dark); knob(ctx, sx * (RX - 2.5), sz * (RZ - 2.5), 0.6, COPPER);
  }
  // Rivets round the rim.
  for (let i = -5; i <= 5; i++) { if (Math.abs(i) < 3) continue; for (const s of [-1, 1]) knob(ctx, i * 3.9, s * (RZ - 1.15), 0.42, rim); }
  for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) knob(ctx, s * (RX - 1.15), i * 4.4, 0.42, rim);
  for (let i = -2; i <= 2; i++) knob(ctx, i * 3.9, RZ - 1.15, 0.42, rim);
  for (const s of p.stubs) stubRibbon(ctx, s);
  for (const s of p.stubs) gate(ctx, s, entry(s, (x, z) => Math.abs(x) < RX - 0.4 && Math.abs(z) < RZ - 0.4) + 0.9, BRASS, 9.2);
  // The crust.
  halo(ctx, 'rgba(60,30,10,0.55)', 1, () => { box(ctx, 0, 0, 31.4, 27.4, 1.8); ctx.fillStyle = '#ecd7a4'; ctx.fill(); });
  box(ctx, 0, 0, 31.4, 27.4, 1.8); ctx.fillStyle = radial(ctx, 0, 0, 2, 22, [[0, '#f8ebc6'], [0.7, '#f0dcab'], [1, '#dfbf7c']]); ctx.fill();
  ctx.strokeStyle = '#8d5a26'; ctx.lineWidth = 0.28; ctx.stroke();
  ctx.save(); box(ctx, 0, 0, 31.4, 27.4, 1.8); ctx.clip();
  for (let i = 0; i < 30; i++) { const x = between(rng, -15, 15), z = between(rng, -13, 13), r = between(rng, 0.5, 1.6); ctx.fillStyle = radial(ctx, x, z, 0, r, [[0, 'rgba(190,130,60,0.22)'], [1, 'rgba(190,130,60,0)']]); ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); ctx.fill(); }
  icon(ctx, 'tesseract', 0, 0, 25, { fill: 'rgba(176,120,52,0.2)', stroke: 'rgba(150,96,40,0.4)', width: 0.3 });
  ctx.restore();
  // The sauce boiler on one free corner, piped to the machine; a crank on the other.
  const bx = 25.2, bz = -16.4 * flip;
  metalBar(ctx, { x: bx - 3.4, z: bz - 2.8 * flip }, { x: 18.2, z: -21.2 * flip }, 1.5, rim);
  halo(ctx, SHADOW, 1.4, () => fillCircle(ctx, bx, bz, 5.1, rim.dark));
  metalRing(ctx, bx, bz, 3.9, 5.1, COPPER);
  fillCircle(ctx, bx, bz, 4, radial(ctx, bx, bz, 0, 4, [[0, '#c0563a'], [0.7, '#9c3a26'], [1, '#6c2417']]));
  for (let i = 0; i < 6; i++) { const a = rng() * TAU, d = between(rng, 0.4, 2.9); strokeCircle(ctx, bx + Math.cos(a) * d, bz + Math.sin(a) * d, between(rng, 0.3, 0.7), 'rgba(246,190,160,0.75)', 0.16); }
  knob(ctx, 20.6, -19.6 * flip, 1.15, BRASS);
  gear(ctx, 24.5, 19.7 * flip, 3.4, 8, BRASS, 0.2);
  metalBar(ctx, { x: 24.5, z: 19.7 * flip }, { x: 27.3, z: 21.3 * flip }, 1, STEEL);
  knob(ctx, 27.3, 21.3 * flip, 0.9, { dark: WALNUT.edge, mid: WALNUT.base, light: WALNUT.light, shine: '#d4a878' });
  // A pressure gauge on the foot of the rim.
  const gx = 15.2 * flip, gz = RZ + 0.4;
  halo(ctx, SHADOW, 0.8, () => fillCircle(ctx, gx, gz, 2.7, BRASS.dark));
  metalRing(ctx, gx, gz, 1.9, 2.7, BRASS);
  fillCircle(ctx, gx, gz, 2, radial(ctx, gx, gz, 0, 2, [[0, '#ffffff'], [0.8, '#f1ecdf'], [1, '#c9c0aa']]));
  ctx.strokeStyle = '#5a3a1c'; ctx.lineWidth = 0.18; ctx.beginPath(); for (let i = 0; i < 7; i++) { const a = Math.PI * (1 + i / 6); ctx.moveTo(gx + Math.cos(a) * 1.3, gz + Math.sin(a) * 1.3); ctx.lineTo(gx + Math.cos(a) * 1.75, gz + Math.sin(a) * 1.75); } ctx.stroke();
  ctx.strokeStyle = '#b3261c'; ctx.lineWidth = 0.3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(gx, gz); ctx.lineTo(gx + 1.1, gz - 1.25); ctx.stroke();
  fillCircle(ctx, gx, gz, 0.35, '#3a2412');
  // Steam valves beside the power sign.
  for (const s of [-1, 1]) {
    const vx = s * 15.8, vz = -RZ + 1.4;
    fillCircle(ctx, vx, vz, 1.9, rim.dark); metalRing(ctx, vx, vz, 0.8, 1.8, BRASS); fillCircle(ctx, vx, vz, 0.8, '#2a1a10');
    ctx.fillStyle = radial(ctx, vx + s * 0.6, vz - 3, 0, 3.2, [[0, 'rgba(255,255,255,0.75)'], [0.5, 'rgba(255,255,255,0.3)'], [1, 'rgba(255,255,255,0)']]);
    ctx.beginPath(); ctx.arc(vx + s * 0.6, vz - 3, 3.2, 0, TAU); ctx.fill();
  }
}

// ── Power Plant: the coffee pot on the stove ────────────────────────────────────────────────────

function flame(ctx: Ctx, a: number, r0: number, r1: number, w: number): void {
  at(ctx, 0, 0, a, () => {
    ctx.beginPath(); ctx.moveTo(r0, -w); ctx.quadraticCurveTo(r0 + (r1 - r0) * 0.55, -w * 0.9, r1, 0); ctx.quadraticCurveTo(r0 + (r1 - r0) * 0.55, w * 0.9, r0, w); ctx.closePath();
    ctx.fillStyle = linear(ctx, r0, 0, r1, 0, [[0, '#fff6c8'], [0.45, '#ffdc3c'], [1, '#f0a81a']]); ctx.fill();
  });
}

function powerStation(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  // The enamelled hob.
  const hob = (g = 0): void => { if (v === 0) { ctx.beginPath(); ctx.arc(0, 0, 26.2 - g, 0, TAU); } else box(ctx, 0, 0, 49.4 - g * 2, 45.4 - g * 2, 15.5 - g * 0.6); };
  halo(ctx, 'rgba(60,40,20,0.6)', 2.4, () => { hob(); ctx.fillStyle = '#c9c4b8'; ctx.fill(); });
  hob(); ctx.fillStyle = radial(ctx, 0, 0, 8, 27, [[0, '#ffffff'], [0.7, '#f6f3ea'], [1, '#d9d3c4']]); ctx.fill();
  ctx.strokeStyle = STEEL.dark; ctx.lineWidth = 0.35; ctx.stroke();
  hob(1.1); ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 0.5; ctx.stroke();
  // The burner's well.
  fillCircle(ctx, 0, 0, 19.6, radial(ctx, 0, 0, 12, 19.6, [[0, '#cfcabd'], [0.8, '#e6e2d6'], [1, '#f4f1e8']]));
  strokeCircle(ctx, 0, 0, 19.6, 'rgba(120,112,96,0.5)', 0.2);
  for (const s of p.stubs) stubRibbon(ctx, s, 3);
  // Flames in the game's power yellow.
  halo(ctx, 'rgba(255,200,40,0.8)', 1.6, () => { for (let i = 0; i < 26; i++) flame(ctx, (i * TAU) / 26 + 0.1, 12.2, 17.4 + (i % 2) * 0.9, 1.25); });
  // The cast-iron pan support.
  const arms = v === 0 ? [45, 135, 225, 315] : [30, 150, 270];
  halo(ctx, 'rgba(20,14,8,0.5)', 0.9, () => {
    for (const d of arms) { const a = (d * Math.PI) / 180; metalBar(ctx, { x: Math.cos(a) * 8, z: Math.sin(a) * 8 }, { x: Math.cos(a) * 24.4, z: Math.sin(a) * 24.4 }, 3.3, IRON, 'butt'); }
  });
  metalRing(ctx, 0, 0, 21.6, 23.6, IRON);
  if (v === 1) metalRing(ctx, 0, 0, 17.9, 19, IRON);
  for (const d of arms) { const a = (d * Math.PI) / 180; knob(ctx, Math.cos(a) * 22.6, Math.sin(a) * 22.6, 1.05, IRON); }
  for (const s of p.stubs) gate(ctx, s, entry(s, (x, z) => Math.hypot(x, z) < 23.6) + 0.2, STEEL, 8.6);
  // The coffee pot, eight-sided, seen from above: handle to the front, spout to the back.
  const hd = { dark: '#111', mid: '#26221f', light: '#4a4541', shine: '#8a847e' };
  halo(ctx, 'rgba(20,14,8,0.6)', 1.2, () => metalBar(ctx, { x: 0, z: 9 }, { x: 0, z: 20.6 }, 3.8, hd));
  ctx.beginPath(); ctx.moveTo(-2.6, -10.4); ctx.lineTo(0, -14.6); ctx.lineTo(2.6, -10.4); ctx.closePath(); ctx.fillStyle = ALU.mid; ctx.fill(); ctx.strokeStyle = ALU.dark; ctx.lineWidth = 0.2; ctx.stroke();
  halo(ctx, 'rgba(20,14,8,0.65)', 1.6, () => { ngon(ctx, 0, 0, 12.6, 8, TAU / 16); ctx.fillStyle = ALU.dark; ctx.fill(); });
  const facets = (r0: number, r1: number, shades: readonly string[]): void => {
    for (let i = 0; i < 8; i++) {
      const a0 = TAU / 16 + (i * TAU) / 8, a1 = a0 + TAU / 8;
      ctx.beginPath(); ctx.moveTo(Math.cos(a0) * r0, Math.sin(a0) * r0); ctx.lineTo(Math.cos(a0) * r1, Math.sin(a0) * r1); ctx.lineTo(Math.cos(a1) * r1, Math.sin(a1) * r1); ctx.lineTo(Math.cos(a1) * r0, Math.sin(a1) * r0); ctx.closePath();
      ctx.fillStyle = shades[i % shades.length]!; ctx.fill(); ctx.strokeStyle = 'rgba(90,96,100,0.6)'; ctx.lineWidth = 0.14; ctx.stroke();
    }
  };
  facets(9.4, 12.6, ['#9ea3a7', '#b4b8bb', '#a8adb0', '#bcc0c3']);
  facets(0, 9.6, ['#d9dcde', '#eceeef', '#e2e5e6', '#f6f7f7']);
  ngon(ctx, 0, 0, 9.6, 8, TAU / 16); ctx.strokeStyle = ALU.dark; ctx.lineWidth = 0.25; ctx.stroke();
  fillCircle(ctx, 0, 0, 2.5, '#151312'); knob(ctx, 0, 0, 2.1, hd);
  // A cup of it, ready.
  const cx = 25.2, cz = 14.6;
  dish(ctx, cx, cz, 6.1);
  ctx.strokeStyle = '#efe9db'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(cx + 4.1, cz + 1.2, 1.3, -1.9, 1.9); ctx.stroke();
  halo(ctx, 'rgba(70,50,30,0.5)', 0.7, () => fillCircle(ctx, cx, cz, 3.8, '#fbf8f0'));
  fillCircle(ctx, cx, cz, 3.8, radial(ctx, cx, cz, 2.6, 3.8, [[0, '#e4dccb'], [0.6, '#fffdf8'], [1, '#d9d0bd']]));
  fillCircle(ctx, cx, cz, 2.95, radial(ctx, cx, cz, 0, 2.95, [[0, '#6a4226'], [0.7, '#3d2414'], [1, '#c09058']]));
  ctx.strokeStyle = 'rgba(214,170,110,0.8)'; ctx.lineWidth = 0.3; ctx.beginPath(); ctx.arc(cx - 0.3, cz + 0.2, 1.3, 0.4, 4.4); ctx.stroke();
  if (v === 0) for (const [x, z, a] of [[-27.4, -13.4, 0.4], [-29.6, -9.6, 1.9], [-24.6, -10.6, 2.8], [-23.6, -16.2, 1.1], [27.6, -15.4, 0.7]] as const) coffeeBean(ctx, x, z, 2.7, a);
  else {
    for (const [x, z, a] of [[-27.6, -13, 0.3], [-25.2, -9.8, 0.9]] as const) at(ctx, x, z, a, () => { halo(ctx, SHADOW, 0.6, () => { box(ctx, 0, 0, 2.8, 2.8, 0.4); ctx.fillStyle = '#f4f0e6'; ctx.fill(); }); box(ctx, 0, 0, 2.8, 2.8, 0.4); ctx.fillStyle = radial(ctx, 0, 0, 0, 2.2, [[0, '#ffffff'], [1, '#e6dfd0']]); ctx.fill(); ctx.strokeStyle = '#b9ad94'; ctx.lineWidth = 0.14; ctx.stroke(); });
    for (const [x, z, a] of [[27.8, -15.6, 0.7], [-29.4, -8.2, 2.2]] as const) coffeeBean(ctx, x, z, 2.7, a);
  }
  // Makes power: the bolt with a plus.
  plaque(ctx, 25.6, -3.2, 14, 14, 7);
  boltSign(ctx, 24.5, -2.6, 10.6); plusSign(ctx, 29, -6.4, 4, INK);
}

export function drawBuilding(ctx: Ctx, p: PieceInfo, variant: number, rng: Rng): void {
  if (p.kind === 'plateFact') plateStation(ctx, p, variant, rng);
  else if (p.kind === 'sphereFact') sphereStation(ctx, p, variant, rng);
  else if (p.kind === 'tesseractFact') tesseractStation(ctx, p, variant, rng);
  else powerStation(ctx, p, variant, rng);
  signs(ctx, p);
}

// ── Mines: the great pots ───────────────────────────────────────────────────────────────────────

function woodenSpoon(ctx: Ctx, x: number, z: number, len: number, turn: number, t: WoodTone): void {
  at(ctx, x, z, turn, () => {
    const m = { dark: t.edge, mid: t.base, light: t.light, shine: '#f6e2ba' };
    halo(ctx, SHADOW, 1.2, () => metalBar(ctx, { x: -len / 2 + 6, z: 0 }, { x: len / 2, z: 0 }, 2.6, m));
    halo(ctx, SHADOW, 1.2, () => { ctx.beginPath(); ctx.ellipse(-len / 2 + 4.4, 0, 5.4, 3.9, 0, 0, TAU); ctx.fillStyle = t.base; ctx.fill(); });
    ctx.beginPath(); ctx.ellipse(-len / 2 + 4.4, 0, 5.4, 3.9, 0, 0, TAU);
    ctx.fillStyle = radial(ctx, -len / 2 + 4.4, 0, 0.5, 5.4, [[0, t.edge], [0.55, t.base], [0.85, t.light], [1, t.edge]]); ctx.fill();
    ctx.strokeStyle = t.edge; ctx.lineWidth = 0.22; ctx.stroke();
  });
}

function colander(ctx: Ctx, x: number, z: number, r: number): void {
  halo(ctx, SHADOW, 1.6, () => fillCircle(ctx, x, z, r, STEEL.mid));
  for (const s of [-1, 1]) { ctx.strokeStyle = STEEL.dark; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x + s * r, z, 1.9, 0, TAU); ctx.stroke(); ctx.strokeStyle = STEEL.light; ctx.lineWidth = 0.8; ctx.stroke(); }
  metalRing(ctx, x, z, r - 1.5, r, STEEL);
  fillCircle(ctx, x, z, r - 1.4, radial(ctx, x, z, 0, r - 1.4, [[0, '#e9ecee'], [0.6, '#bfc4c8'], [1, '#8d9398']]));
  for (let ring = 1; ring <= 3; ring++) for (let i = 0; i < ring * 6; i++) { const a = (i * TAU) / (ring * 6) + ring * 0.3, d = ring * (r - 2.2) / 3.4; fillCircle(ctx, x + Math.cos(a) * d, z + Math.sin(a) * d, 0.42, '#4d5358'); }
  fillCircle(ctx, x, z, 0.42, '#4d5358');
}

export function drawMine(ctx: Ctx, p: PieceInfo, rng: Rng): void {
  const n = Number(p.kind.slice(-1)), c = p.hexCentres[0]!;
  const metal = n === 1 ? COPPER : n === 2 ? STEEL : IRON;
  // Splashes and flour round the pot.
  flour(ctx, c.x + 4, c.z - 3, 16, rng, 0.55);
  // The second half: where the worker fetches things.
  if (n === 2) {
    woodenSpoon(ctx, 33, 24.6, 36, 0.07, OLIVE);
    dish(ctx, 31, -23.6, 5.4, '#7f9072'); flour(ctx, 31, -23.6, 2.6, rng, 1.6);
    basilLeaf(ctx, 56, -14.5, 7, 2.4); basilLeaf(ctx, 60, -10.5, 6, 0.6);
  } else if (n === 3) {
    colander(ctx, 31, -23.4, 7.6);
    woodenSpoon(ctx, 36, 25, 34, Math.PI - 0.06, MAPLE);
    basilLeaf(ctx, 58, -12.5, 7.4, 2.1); basilLeaf(ctx, 57.6, 14.6, 6.6, -2.3);
  } else {
    basilLeaf(ctx, 55.5, -15.8, 7, 2.5); basilLeaf(ctx, 22.5, 28.6, 6.4, 0.3);
    crumbs(ctx, 34, -24, 7, 12, rng);
  }
  // The ribbons run out from under the pot's rim to every exit.
  for (const t of p.tracks) {
    const a = t.points[0]!, d = Math.hypot(a.x - c.x, a.z - c.z), e = t.points[t.points.length - 1]!, f = t.points[t.points.length - 2]!, l = Math.hypot(e.x - f.x, e.z - f.z);
    const pts = [{ x: c.x + ((a.x - c.x) * 12.5) / d, z: c.z + ((a.z - c.z) * 12.5) / d }, ...t.points, { x: e.x + ((e.x - f.x) * 4.2) / l, z: e.z + ((e.z - f.z) * 4.2) / l }];
    pastaRibbon(ctx, pts, { phase: t.pos * 0.9 });
    chevron(ctx, e.x - ((e.x - f.x) * 6.2) / l, e.z - ((e.z - f.z) * 6.2) / l, Math.atan2(e.z - f.z, e.x - f.x));
  }
  // A handle towards the second half, except where the pasta of the first mine runs.
  const R = 18.2, IN = 15;
  if (n > 1) {
    const m = n === 2 ? { dark: '#141414', mid: '#2a2725', light: '#4c4844', shine: '#8f8a84' } : IRON;
    halo(ctx, SHADOW, 1.5, () => metalBar(ctx, { x: c.x + R - 1.5, z: 0 }, { x: c.x + 30.6, z: 0 }, 4.4, m));
    fillCircle(ctx, c.x + 29.4, 0, 0.95, '#d6cab0');
    knob(ctx, c.x + R + 1.8, -0.9, 0.5, STEEL); knob(ctx, c.x + R + 1.8, 0.9, 0.5, STEEL);
  }
  // The pot, heavy-rimmed.
  halo(ctx, 'rgba(50,30,12,0.7)', 2.8, () => fillCircle(ctx, c.x, c.z, R, metal.dark));
  metalRing(ctx, c.x, c.z, IN - 0.2, R, metal);
  strokeCircle(ctx, c.x, c.z, R, 'rgba(30,18,8,0.55)', 0.22);
  if (n === 3) for (let i = 0; i < 90; i++) { const a = rng() * TAU, d = between(rng, IN + 0.2, R - 0.2); fillCircle(ctx, c.x + Math.cos(a) * d, c.z + Math.sin(a) * d, between(rng, 0.08, 0.22), 'rgba(236,236,230,0.8)'); }
  if (n === 1) for (let i = 0; i < 12; i++) { const a = (i * TAU) / 12 + 0.26; knob(ctx, c.x + Math.cos(a) * (R - 1.6), c.z + Math.sin(a) * (R - 1.6), 0.5, BRASS); }
  // Boiling water, and the pasta in it.
  fillCircle(ctx, c.x, c.z, IN, radial(ctx, c.x, c.z, 2, IN, [[0, '#eef3ee'], [0.6, '#d5e1dc'], [0.9, '#b3c6c2'], [1, '#6f8a86']]));
  strands(ctx, c.x, c.z, IN - 1.4, rng, 26);
  for (let i = 0; i < 40; i++) { const a = rng() * TAU, d = (IN - 0.6) * Math.sqrt(rng()), r = between(rng, 0.25, 0.9); strokeCircle(ctx, c.x + Math.cos(a) * d, c.z + Math.sin(a) * d, r, 'rgba(255,255,255,0.9)', 0.16); fillCircle(ctx, c.x + Math.cos(a) * d, c.z + Math.sin(a) * d, r, 'rgba(255,255,255,0.28)'); }
  // Steam.
  for (let i = 0; i < 6; i++) {
    const a = rng() * TAU, d = between(rng, 2, 11), x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d, r = between(rng, 4, 7.5);
    ctx.fillStyle = radial(ctx, x, z, 0, r, [[0, 'rgba(255,255,255,0.55)'], [0.6, 'rgba(255,255,255,0.2)'], [1, 'rgba(255,255,255,0)']]);
    blob(ctx, x, z, r, rng, 0.3, 8); ctx.fill();
  }
  // The two places for a worker: more material, and a better Control Module.
  for (const s of p.mineSlots) {
    dish(ctx, s.x, s.z, 10.8, '#b5533a');
    if (s.what === 'resource') { materialSign(ctx, s.material!, s.x, s.z + (s.material === 'ore' ? 0.8 : 0), 13.4); plusSign(ctx, s.x, s.z + (s.material === 'ore' ? 1.6 : 0), 5.4, s.material === 'ore' ? '#1c3a14' : '#f4fbe9'); }
    else { stackedSquares(ctx, s.x, s.z, s.squares!, 13.6, { fill: UPGRADE_BLUE, stroke: '#ffffff', width: 0.45 }); const k = 13.6 * 0.13 * (s.squares! - 1) / 2; plusSign(ctx, s.x + k, s.z + k, 5, '#ffffff'); }
  }
}
