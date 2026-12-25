// Trattoria: the cooking stations (buildings) and the great pots (mines).
//
// Every station is a finished picture right across its middle (a Control Module is laid on top of
// it), and the kinds differ in outline and mass: a board with dough being cut, a round pan full of
// meatballs, a machine of many layers that fills the piece, a coffee pot on its burner.

import { icon, stackedSquares } from '../../lib/flat';
import type { P2, PieceInfo, Stub } from '../../lib/types';
import { TAU, UPGRADE_BLUE, along, at, between, blob, box, fillCircle, halo, inputKinds, linear, ngon, radial, rgba, signSpots, strokeCircle, stubAngle, tone, type Ctx, type Rng } from '../_shared-B/kit';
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

// ── Plate Factory: dough rolled out and cut into lozenges ───────────────────────────────────────

function rollingPin(ctx: Ctx, x: number, z: number, len: number, turn: number, t: WoodTone): void {
  at(ctx, x, z, turn, () => {
    const body = len * 0.72, w = 5;
    const across = (hw: number): CanvasGradient => linear(ctx, 0, -hw, 0, hw, [[0, t.edge], [0.22, t.base], [0.5, t.light], [0.78, t.base], [1, t.edge]]);
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.roundRect(s > 0 ? body / 2 - 0.4 : -len / 2, -1.25, (len - body) / 2 + 0.4, 2.5, 1.1);
      halo(ctx, SHADOW, 0.9, () => { ctx.fillStyle = across(1.25); ctx.fill(); });
      ctx.strokeStyle = t.edge; ctx.lineWidth = 0.2; ctx.stroke();
    }
    halo(ctx, 'rgba(60,36,12,0.7)', 1.6, () => { box(ctx, 0, 0, body, w, 1.4); ctx.fillStyle = across(w / 2); ctx.fill(); });
    box(ctx, 0, 0, body, w, 1.4); ctx.strokeStyle = t.edge; ctx.lineWidth = 0.25; ctx.stroke();
    ctx.strokeStyle = rgba(t.grain, 0.35); ctx.lineWidth = 0.14;
    ctx.beginPath(); for (const k of [-1.5, -0.6, 0.5, 1.4]) { ctx.moveTo(-body / 2 + 1, k); ctx.lineTo(body / 2 - 1, k + 0.15); } ctx.stroke();
  });
}

/** A sheet of dough inside a closed path, lightly floured. */
function dough(ctx: Ctx, path: () => void, rng: Rng, span = 18): void {
  halo(ctx, 'rgba(90,60,20,0.55)', 1.2, () => { path(); ctx.fillStyle = '#ecd28a'; ctx.fill(); });
  path(); ctx.fillStyle = radial(ctx, 0, 0, 3, span * 1.25, [[0, '#f9ebbb'], [0.7, '#f3dd9c'], [1, '#e6c97e']]); ctx.fill();
  ctx.strokeStyle = PASTA.line; ctx.lineWidth = 0.24; ctx.stroke();
  ctx.save(); path(); ctx.clip();
  for (let i = 0; i < 60; i++) fillCircle(ctx, between(rng, -span, span), between(rng, -span, span), between(rng, 0.1, 0.26), 'rgba(255,253,244,0.75)');
  ctx.restore();
}
/** The cuts of the pasta wheel across a sheet: slanted one way, straight the other, so every piece is a lozenge. */
function lozengeCuts(ctx: Ctx, x0: number, x1: number, z0: number, z1: number, step = 4.3): void {
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, z0, x1 - x0, z1 - z0); ctx.clip();
  for (const [c, w, off] of [['rgba(120,84,30,0.75)', 0.26, 0], ['rgba(255,248,220,0.8)', 0.16, 0.2]] as const) {
    ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath();
    for (let z = z0 + step * 0.6; z < z1; z += step) { ctx.moveTo(x0 - 6, z + off); ctx.lineTo(x1 + 6, z + off); }
    for (let x = x0 - 12; x < x1 + 12; x += step * 1.05) { ctx.moveTo(x + off, z1); ctx.lineTo(x + off + (z1 - z0) * 0.42, z0); }
    ctx.stroke();
  }
  ctx.restore();
}
function pastaWheel(ctx: Ctx, x: number, z: number, turn: number): void {
  at(ctx, x, z, turn, () => {
    metalBar(ctx, { x: 2.2, z: 0 }, { x: 12, z: 0 }, 2.4, { dark: WALNUT.edge, mid: WALNUT.base, light: WALNUT.light, shine: '#c79a6c' });
    metalBar(ctx, { x: -1.2, z: 0 }, { x: 2.6, z: 0 }, 1.1, BRASS, 'butt');
    halo(ctx, SHADOW, 0.7, () => { ngon(ctx, -2.6, 0, 2.7, 14, 0.2); ctx.fillStyle = STEEL.mid; ctx.fill(); });
    fillCircle(ctx, -2.6, 0, 2.35, radial(ctx, -2.6, 0, 0, 2.35, [[0, STEEL.shine], [0.6, STEEL.light], [1, STEEL.dark]]));
    fillCircle(ctx, -2.6, 0, 0.55, BRASS.dark);
  });
}
/** A slab of marble: cool white with grey veins. */
function marble(ctx: Ctx, path: () => void, rng: Rng): void {
  halo(ctx, 'rgba(74,48,20,0.55)', 2.2, () => { path(); ctx.fillStyle = '#d9d6d0'; ctx.fill(); });
  ctx.save(); path(); ctx.clip();
  ctx.fillStyle = linear(ctx, -24, -20, 24, 20, [[0, '#f3f1ee'], [0.5, '#e6e4e1'], [1, '#f1efeb']]); ctx.fillRect(-26, -22, 52, 44);
  ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    let x = between(rng, -26, 10), z = between(rng, -20, 20); const a = between(rng, -0.5, 0.5);
    ctx.strokeStyle = `rgba(120,124,132,${between(rng, 0.18, 0.4)})`; ctx.lineWidth = between(rng, 0.15, 0.5);
    ctx.beginPath(); ctx.moveTo(x, z);
    for (let k = 0; k < 9; k++) { x += 4 * Math.cos(a + between(rng, -0.6, 0.6)); z += 4 * Math.sin(a + between(rng, -0.6, 0.6)); ctx.lineTo(x, z); }
    ctx.stroke();
  }
  ctx.restore();
  path(); ctx.strokeStyle = '#a9a59c'; ctx.lineWidth = 0.5; ctx.stroke();
}

function plateStation(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const bw = 45.2, bh = 39.2;
  flour(ctx, -2, 2, 19, rng, 0.75);
  const inBoard = (x: number, z: number): boolean => Math.abs(x) < bw / 2 && Math.abs(z) < bh / 2;
  if (v === 0) {
    // A maple board: the sheet rolled out on the left, the wheel cutting it into lozenges on the right.
    const board = (): void => box(ctx, 0, 0, bw, bh, 3.6);
    wood(ctx, board, MAPLE, rng, { x0: -23, x1: 23, z0: -20, z1: 20 }, { shadow: 2.2 });
    box(ctx, 0, 0, bw - 1.3, bh - 1.3, 3); ctx.strokeStyle = 'rgba(255,244,214,0.55)'; ctx.lineWidth = 0.25; ctx.stroke();
    fillCircle(ctx, 19.6, -16.9, 1.25, radial(ctx, 19.6, -16.9, 0.3, 1.25, [[0, '#cdbd9d'], [0.75, '#b7a685'], [1, MAPLE.edge]]));
    flour(ctx, 0, 0, 14, rng, 0.7);
    for (const s of p.stubs) stubRibbon(ctx, s);
    for (const s of p.stubs) gate(ctx, s, entry(s, inBoard) + 0.2, BRASS);
    const sheet = (): void => {
      ctx.beginPath();
      for (let i = 0; i <= 44; i++) {
        const a = (i / 44) * TAU, c = Math.cos(a), s = Math.sin(a), k = Math.pow(Math.pow(Math.abs(c), 6) + Math.pow(Math.abs(s), 6), -1 / 6);
        const wob = 1 + 0.016 * Math.sin(a * 7 + 1) + 0.012 * Math.sin(a * 11 + 3);
        if (i) ctx.lineTo(c * k * 17.6 * wob - 0.5, s * k * 15.4 * wob - 0.6); else ctx.moveTo(c * k * 17.6 * wob - 0.5, s * k * 15.4 * wob - 0.6);
      }
      ctx.closePath();
    };
    dough(ctx, sheet, rng);
    ctx.save(); sheet(); ctx.clip(); lozengeCuts(ctx, 0.5, 19, -17, 16); ctx.restore();
    // Lozenges already lifted from the sheet, on their way out.
    for (const [x, z, a] of [[18.6, -15.4, 0.3], [19.4, 1.2, -0.4], [19.8, -4.6, 0.25], [14.6, 17.2, 0.1], [9.2, 17.6, -0.3]] as const) lozenge(ctx, x, z, 4.4, a);
    rollingPin(ctx, -8.6, -1, 33, Math.PI / 2 - 0.12, OLIVE);
    pastaWheel(ctx, 1.6, 6.8, -2.2);
    // The well of flour with an egg in it, where it all begins.
    flour(ctx, -28.3, -13.6, 3.4, rng, 1.6);
    fillCircle(ctx, -28.3, -13.6, 2.0, 'rgba(236,226,204,0.9)');
    fillCircle(ctx, -28.3, -13.6, 1.45, radial(ctx, -28.3, -13.6, 0, 1.45, [[0, '#ffd257'], [0.6, '#f4b022'], [1, '#d48a12']]));
  } else {
    // A marble slab: the sheet half rolled up, the cut lozenges laid out in rows on a floured tray.
    marble(ctx, () => box(ctx, 0, 0, bw, bh, 1.6), rng);
    flour(ctx, -6, 2, 13, rng, 0.9);
    for (const s of p.stubs) stubRibbon(ctx, s);
    for (const s of p.stubs) gate(ctx, s, entry(s, inBoard) + 0.2, STEEL);
    const sheet = (): void => { ctx.beginPath(); ctx.moveTo(-17.5, -14.4); ctx.quadraticCurveTo(-8, -15.6, -1.4, -14.2); ctx.lineTo(-0.8, 14.6); ctx.quadraticCurveTo(-9, 15.8, -17.8, 14.4); ctx.quadraticCurveTo(-18.8, 0, -17.5, -14.4); ctx.closePath(); };
    dough(ctx, sheet, rng);
    ctx.save(); sheet(); ctx.clip(); lozengeCuts(ctx, -19, -1, 2.5, 16, 4.1); ctx.restore();
    // The rolled end of the sheet.
    at(ctx, -9.4, -14.6, 0, () => {
      halo(ctx, 'rgba(90,60,20,0.6)', 1, () => { box(ctx, 0, 0, 18.6, 4.6, 2.2); ctx.fillStyle = '#eccf84'; ctx.fill(); });
      box(ctx, 0, 0, 18.6, 4.6, 2.2); ctx.fillStyle = linear(ctx, 0, -2.3, 0, 2.3, [[0, '#d9b660'], [0.45, '#fbeebe'], [1, '#d9b660']]); ctx.fill(); ctx.strokeStyle = PASTA.line; ctx.lineWidth = 0.24; ctx.stroke();
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 9.1, 0, 0.9, 2, 0, 0, TAU); ctx.fillStyle = '#e2c172'; ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.ellipse(s * 9.1, 0, 0.4, 1, 0, 0, TAU); ctx.stroke(); }
    });
    // The tray of finished lozenges.
    const tray = (): void => box(ctx, 10.4, 0, 18.4, 30.4, 1.6);
    wood(ctx, tray, OLIVE, rng, { x0: 1, x1: 20, z0: -16, z1: 16 }, { shadow: 1.5 });
    box(ctx, 10.4, 0, 16.2, 28.2, 1); ctx.strokeStyle = rgba(OLIVE.edge, 0.7); ctx.lineWidth = 0.3; ctx.stroke();
    flour(ctx, 10.4, 0, 9, rng, 0.8);
    for (let r = 0; r < 6; r++) for (let c = 0; c < 3; c++) lozenge(ctx, 5.6 + c * 4.9 + (r % 2) * 0.8, -11.6 + r * 4.7, 4.4, between(rng, -0.08, 0.08));
    rollingPin(ctx, -9, 5.4, 22, 0.05, MAPLE);
    pastaWheel(ctx, -10.6, 18.2, 0.1);
    flour(ctx, -27.6, -13.8, 3.2, rng, 1.3);
  }
  crumbs(ctx, 0, 0, 30, 10, rng, ['#f8f1dd', '#e9d7a8']);
}

// ── Sphere Factory: a pan full of meatballs ─────────────────────────────────────────────────────

function sphereStation(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const R = 25.6, floor = 22.3, iron = v === 0;
  for (let i = 0; i < 16; i++) { const a = rng() * TAU, d = between(rng, 26.5, 31), r = between(rng, 0.25, 0.7), x = Math.cos(a) * d, z = Math.sin(a) * d; fillCircle(ctx, x, z, r, radial(ctx, x, z, 0, r, iron ? [[0, 'rgba(190,84,44,0.6)'], [1, 'rgba(150,50,30,0.4)']] : [[0, 'rgba(224,186,84,0.55)'], [1, 'rgba(170,120,40,0.35)']])); }
  if (iron) {
    // A black skillet, its handle out to a corner no belt uses.
    const ha = -Math.PI / 6, h0 = { x: Math.cos(ha) * 23, z: Math.sin(ha) * 23 }, h1 = { x: Math.cos(ha) * 35.2, z: Math.sin(ha) * 35.2 };
    halo(ctx, SHADOW, 1.6, () => metalBar(ctx, h0, h1, 4.6, IRON));
    fillCircle(ctx, Math.cos(ha) * 34, Math.sin(ha) * 34, 0.95, '#d6cab0');
  } else {
    // A copper pan with two brass ears.
    for (const a of [Math.PI / 4, Math.PI / 4 + Math.PI]) {
      if (a > Math.PI) continue;
      const c = { x: Math.cos(a) * 27.4, z: Math.sin(a) * 27.4 };
      halo(ctx, SHADOW, 1.2, () => { ctx.beginPath(); ctx.arc(c.x, c.z, 3.3, 0, TAU); ctx.strokeStyle = BRASS.mid; ctx.lineWidth = 1.7; ctx.stroke(); });
      ctx.beginPath(); ctx.arc(c.x, c.z, 3.3, 0, TAU); ctx.strokeStyle = BRASS.shine; ctx.lineWidth = 0.6; ctx.stroke();
    }
  }
  halo(ctx, 'rgba(50,32,14,0.65)', 2.4, () => fillCircle(ctx, 0, 0, R, '#1a1b1d'));
  const metal = iron ? IRON : COPPER;
  metalRing(ctx, 0, 0, floor + 0.9, R, metal);
  fillCircle(ctx, 0, 0, floor + 1, radial(ctx, 0, 0, floor - 2.2, floor + 1, iron ? [[0, '#2f2b28'], [0.6, '#1d1b1a'], [1, '#0e0d0d']] : [[0, '#d9b08a'], [0.6, '#a86a42'], [1, '#6a3a20']]));
  // The sauce: a dark ragù in the skillet, a pale wine sauce in the copper.
  const sauce = iron ? ['#b3522f', '#98401f', '#7a2f18'] : ['#f3e6bf', '#e6d29c', '#c9ad6c'];
  fillCircle(ctx, 0, 0, floor - 0.6, radial(ctx, 0, 0, 3, floor - 0.6, [[0, sauce[0]!], [0.7, sauce[1]!], [1, sauce[2]!]]));
  ctx.save(); ctx.beginPath(); ctx.arc(0, 0, floor - 0.6, 0, TAU); ctx.clip();
  for (let i = 0; i < 70; i++) { const a = rng() * TAU, d = (floor - 1) * Math.sqrt(rng()), r = between(rng, 0.25, 1.1), x = Math.cos(a) * d, z = Math.sin(a) * d; fillCircle(ctx, x, z, r, iron ? `rgba(236,150,70,${between(rng, 0.2, 0.5)})` : `rgba(255,250,225,${between(rng, 0.3, 0.6)})`); }
  for (let i = 0; i < 26; i++) { const a = rng() * TAU, d = (floor - 1.4) * Math.sqrt(rng()); strokeCircle(ctx, Math.cos(a) * d, Math.sin(a) * d, between(rng, 0.4, 0.9), iron ? 'rgba(255,200,150,0.5)' : 'rgba(150,120,60,0.45)', 0.16); }
  ctx.restore();
  for (const s of p.stubs) stubRibbon(ctx, s);
  for (const s of p.stubs) gate(ctx, s, entry(s, (x, z) => Math.hypot(x, z) < R - 1), iron ? STEEL : BRASS, 8.4);
  // The pan is full: meatballs wherever there is room between the ribbons.
  const clear = (x: number, z: number): boolean => p.stubs.every(s => {
    const q = along(s, s.length + 1.4), dx = q.x - s.start.x, dz = q.z - s.start.z, l2 = dx * dx + dz * dz, t = Math.max(0, Math.min(1, ((x - s.start.x) * dx + (z - s.start.z) * dz) / l2));
    return Math.hypot(x - s.start.x - dx * t, z - s.start.z - dz * t) > 5.5;
  });
  const balls: [number, number][] = [];
  const rings: (readonly [number, number, number])[] = iron ? [[18.9, 19, 0.1], [12.9, 13, 0.3], [6.7, 7, 0.2], [0, 1, 0]] : [[18.6, 16, 0.25], [12, 10, 0.1], [5.4, 5, 0.5]];
  for (const [rad, n, a0] of rings) for (let i = 0; i < n; i++) { const a = a0 + (i * TAU) / n, x = Math.cos(a) * rad + between(rng, -0.35, 0.35), z = Math.sin(a) * rad + between(rng, -0.35, 0.35); if (clear(x, z)) balls.push([x, z]); }
  for (const [x, z] of balls) { strokeCircle(ctx, x, z, iron ? 3.25 : 3.5, iron ? 'rgba(60,20,8,0.35)' : 'rgba(150,120,60,0.35)', 0.5); meatball(ctx, x, z, iron ? 2.85 : 3.1, rng); }
  if (iron) { basilLeaf(ctx, -3.2, 3.4, 6.4, 0.6); basilLeaf(ctx, 9.6, -6.8, 5.6, -1.9); basilLeaf(ctx, 24.6, 19.6, 6, 0.9); }
  else {
    // Slices of lemon and sprigs of parsley in the pale sauce.
    for (const [x, z] of [[-9.4, -5.6], [8.8, 5.2]] as const) { fillCircle(ctx, x, z, 2.7, '#f2d95a'); strokeCircle(ctx, x, z, 2.7, '#c9a52c', 0.3); fillCircle(ctx, x, z, 2.1, '#fbf0a4'); ctx.strokeStyle = '#e2c440'; ctx.lineWidth = 0.18; ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * TAU) / 8; ctx.moveTo(x, z); ctx.lineTo(x + Math.cos(a) * 2.1, z + Math.sin(a) * 2.1); } ctx.stroke(); }
    for (let i = 0; i < 14; i++) { const a = rng() * TAU, d = between(rng, 2, 20); basilLeaf(ctx, Math.cos(a) * d, Math.sin(a) * d, 1.7, rng() * TAU); }
    woodenSpoonSmall(ctx, 27.4, -14.6, 2.2);
  }
}
function woodenSpoonSmall(ctx: Ctx, x: number, z: number, turn: number): void {
  at(ctx, x, z, turn, () => {
    const m = { dark: OLIVE.edge, mid: OLIVE.base, light: OLIVE.light, shine: '#f6e2ba' };
    halo(ctx, SHADOW, 1, () => metalBar(ctx, { x: -1, z: 0 }, { x: 5.4, z: 0 }, 1.7, m));
    halo(ctx, SHADOW, 1, () => { ctx.beginPath(); ctx.ellipse(-3, 0, 3, 2.3, 0, 0, TAU); ctx.fillStyle = OLIVE.base; ctx.fill(); });
    ctx.beginPath(); ctx.ellipse(-3, 0, 3, 2.3, 0, 0, TAU); ctx.fillStyle = radial(ctx, -3, 0, 0.3, 3, [[0, OLIVE.edge], [0.55, OLIVE.base], [0.85, OLIVE.light], [1, OLIVE.edge]]); ctx.fill();
  });
}

// ── Tesseract Factory: the towering, many-layered lasagne machine ───────────────────────────────

function gear(ctx: Ctx, x: number, z: number, r: number, teeth: number, m: Metal, turn = 0): void {
  const path = (): void => {
    ctx.beginPath();
    for (let i = 0; i < teeth * 4; i++) { const a = turn + (i * TAU) / (teeth * 4), k = i % 4 < 2 ? r : r * 0.8; ctx.lineTo(x + Math.cos(a) * k, z + Math.sin(a) * k); }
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
    const legs: (readonly [number, (t: number) => P2])[] = [
      [sx, t => ({ x: t, z: -hh })], [quarter, t => ({ x: sx + Math.sin(t / r) * r, z: -sz - Math.cos(t / r) * r })], [2 * sz, t => ({ x: hw, z: -sz + t })],
      [quarter, t => ({ x: sx + Math.cos(t / r) * r, z: sz + Math.sin(t / r) * r })], [2 * sx, t => ({ x: sx - t, z: hh })], [quarter, t => ({ x: -sx - Math.sin(t / r) * r, z: sz + Math.cos(t / r) * r })],
      [2 * sz, t => ({ x: -hw, z: sz - t })], [quarter, t => ({ x: -sx - Math.cos(t / r) * r, z: -sz - Math.sin(t / r) * r })], [sx, t => ({ x: -sx + t, z: -hh })],
    ];
    for (const [len, at2] of legs) { if (d <= len) { out.push(at2(d)); break; } d -= len; }
  }
  return out;
}
const LAYERS = ['#e6bd58', '#a8492b', '#f6ecd0', '#7fa34c', '#e9c15c'] as const;
/** A zigzag of béchamel across a layer. */
function drizzle(ctx: Ctx, x0: number, x1: number, z0: number, z1: number, n: number): void {
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i <= n; i++) { const x = x0 + ((x1 - x0) * i) / n, z = i % 2 ? z1 : z0; if (i) ctx.quadraticCurveTo(x - (x1 - x0) / n / 2, i % 2 ? z0 : z1, x, (z0 + z1) / 2 + (i % 2 ? 1 : -1) * (z1 - z0) * 0.4); else ctx.moveTo(x, (z0 + z1) / 2); }
  ctx.strokeStyle = 'rgba(120,60,20,0.5)'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.strokeStyle = '#f8efd6'; ctx.lineWidth = 0.8; ctx.stroke();
  ctx.restore();
}
/** The timballo at the machine's heart: a cube within a cube, in brass, the prize glinting inside. */
function timballo(ctx: Ctx, w: number, h: number): void {
  halo(ctx, 'rgba(50,26,8,0.7)', 1.3, () => { box(ctx, 0, 0, w, h, 0.8); ctx.fillStyle = '#e9cf8e'; ctx.fill(); });
  box(ctx, 0, 0, w, h, 0.8); ctx.fillStyle = radial(ctx, 0, 0, 1, w * 0.7, [[0, '#fbefc8'], [1, '#e4c478']]); ctx.fill();
  const ix = w * 0.24, iz = h * 0.24, ox = w / 2 - 0.6, oz = h / 2 - 0.6, sx = w * 0.07, sz = -h * 0.07;
  for (const a of [-1, 1]) for (const b of [-1, 1]) metalBar(ctx, { x: a * ox, z: b * oz }, { x: a * ix + sx, z: b * iz + sz }, 0.75, BRASS, 'butt');
  ctx.lineJoin = 'round';
  box(ctx, 0, 0, w - 1.2, h - 1.2, 0.5); ctx.strokeStyle = BRASS.dark; ctx.lineWidth = 1.3; ctx.stroke(); ctx.strokeStyle = BRASS.light; ctx.lineWidth = 0.7; ctx.stroke();
  box(ctx, sx, sz, ix * 2, iz * 2, 0.3); ctx.fillStyle = '#143f1a'; ctx.fill(); ctx.strokeStyle = BRASS.dark; ctx.lineWidth = 1.1; ctx.stroke(); ctx.strokeStyle = BRASS.shine; ctx.lineWidth = 0.5; ctx.stroke();
  icon(ctx, 'tesseract', sx, sz, Math.min(ix, iz) * 2.1, { fill: '#8fd87c' });
}

function tesseractStation(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const square = v === 0, flip = square ? 1 : -1, rim: Metal = square ? COPPER : BRASS;
  const RX = 24.4, RZ = 22, RR = 24.6;
  const inside = square ? (x: number, z: number): boolean => Math.abs(x) < RX - 0.4 && Math.abs(z) < RZ - 0.4 : (x: number, z: number): boolean => Math.hypot(x, z) < RR - 0.4;
  flour(ctx, -3, 24, 7, rng, 0.8); flour(ctx, 6, -25, 5, rng, 0.6);
  // What it makes besides: ravioli, waiting in a row at its foot.
  for (let i = 0; i < 5; i++) raviolo(ctx, (i - 2) * 4.75 + (square ? 0 : 0.6), (square ? 24.9 : 26.2 - Math.abs(i - 2) * 0.5) + (i % 2) * 0.25, 3.6, square ? (i - 2) * 0.05 : Math.PI / 4);
  // The fluted mould.
  const flutes = square ? roundedBoxPoints(RX + 0.5, RZ + 0.5, 5.4, 3.55) : Array.from({ length: 44 }, (_, i) => ({ x: Math.cos((i * TAU) / 44) * (RR + 0.5), z: Math.sin((i * TAU) / 44) * (RR + 0.5) }));
  halo(ctx, 'rgba(50,30,12,0.62)', 2.4, () => { for (const q of flutes) fillCircle(ctx, q.x, q.z, 1.95, rim.dark); });
  for (const q of flutes) { fillCircle(ctx, q.x, q.z, 1.95, radial(ctx, q.x, q.z, 0, 1.95, [[0, rim.shine], [0.5, rim.light], [0.9, rim.mid], [1, rim.dark]])); strokeCircle(ctx, q.x, q.z, 1.95, rgba(rim.dark, 0.8), 0.16); }
  const shape = (inset: number): void => { if (square) box(ctx, 0, 0, (RX - inset) * 2, (RZ - inset) * 2, Math.max(1.2, 5 - inset * 0.6)); else { ctx.beginPath(); ctx.arc(0, 0, RR - inset, 0, TAU); } };
  for (const [inset, c] of [[0, rim.dark], [0.3, rim.mid], [0.65, rim.light], [0.95, rim.shine], [1.25, rim.light], [1.6, rim.mid], [1.95, rim.dark]] as const) { shape(inset); ctx.fillStyle = c; ctx.fill(); }
  // The layers stand in steps, each smaller than the one below: pasta, ragù, béchamel, green pasta, cheese.
  const order = square ? LAYERS : [LAYERS[2], LAYERS[3], LAYERS[0], LAYERS[1], LAYERS[2]];
  order.forEach((c, i) => { shape(2.2 + i * 1.3); ctx.fillStyle = c; ctx.fill(); ctx.strokeStyle = 'rgba(70,36,14,0.45)'; ctx.lineWidth = 0.16; ctx.stroke(); });
  // Rivets, struts and corner knobs.
  if (square) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      metalBar(ctx, { x: sx * (RX - 1.6), z: sz * (RZ - 1.6) }, { x: sx * 15.4, z: sz * 13.4 }, 1.9, BRASS);
      halo(ctx, 'rgba(50,30,10,0.6)', 0.6, () => knob(ctx, sx * (RX - 2.5), sz * (RZ - 2.5), 2.3, BRASS));
      fillCircle(ctx, sx * (RX - 2.5), sz * (RZ - 2.5), 0.8, rim.dark); knob(ctx, sx * (RX - 2.5), sz * (RZ - 2.5), 0.6, COPPER);
    }
    for (let i = -5; i <= 5; i++) for (const s of [-1, 1]) knob(ctx, i * 3.9, s * (RZ - 1.15), 0.42, rim);
    for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) knob(ctx, s * (RX - 1.15), i * 4.4, 0.42, rim);
  } else {
    for (let i = 0; i < 8; i++) { const a = TAU / 16 + (i * TAU) / 8; metalBar(ctx, { x: Math.cos(a) * (RR - 1.4), z: Math.sin(a) * (RR - 1.4) }, { x: Math.cos(a) * 15.6, z: Math.sin(a) * 15.6 }, 1.7, COPPER); knob(ctx, Math.cos(a) * (RR - 1.4), Math.sin(a) * (RR - 1.4), 1.5, COPPER); }
    for (let i = 0; i < 32; i++) { const a = (i * TAU) / 32; knob(ctx, Math.cos(a) * (RR - 1.1), Math.sin(a) * (RR - 1.1), 0.4, rim); }
  }
  for (const s of p.stubs) stubRibbon(ctx, s);
  for (const s of p.stubs) gate(ctx, s, entry(s, inside) + 0.9, square ? BRASS : COPPER, 9.2);
  // The tower: step on step up to the timballo.
  const steps: (readonly [number, number, string, string])[] = square
    ? [[31.4, 27.4, '#edc866', '#b98a34'], [26.4, 22.6, '#a8492b', '#6c2a16'], [21.2, 17.8, '#86a852', '#52702c'], [16.2, 13.4, '#f6ecd0', '#b9a070']]
    : [[30.8, 30.8, '#f6ecd0', '#b9a070'], [25.6, 25.6, '#a8492b', '#6c2a16'], [20.2, 20.2, '#edc866', '#b98a34'], [15, 15, '#86a852', '#52702c']];
  steps.forEach(([w, h, c, line2], i) => {
    const path = (): void => { if (square) box(ctx, 0, 0, w, h, 2.2 - i * 0.3); else { ctx.beginPath(); ctx.arc(0, 0, w / 2, 0, TAU); } };
    halo(ctx, 'rgba(50,26,8,0.75)', 1.5, () => { path(); ctx.fillStyle = c; ctx.fill(); });
    path(); ctx.fillStyle = radial(ctx, 0, 0, Math.min(w, h) * 0.2, Math.max(w, h) * 0.62, [[0, tone(c, 0.18)], [1, c]]); ctx.fill();
    ctx.strokeStyle = line2; ctx.lineWidth = 0.3; ctx.stroke();
    // What lies on each step.
    if (c === '#a8492b') { if (square) { drizzle(ctx, -w / 2 + 1.5, w / 2 - 1.5, -h / 2 + 0.7, -h / 2 + 2, 14); drizzle(ctx, -w / 2 + 1.5, w / 2 - 1.5, h / 2 - 2, h / 2 - 0.7, 14); } else for (let k = 0; k < 16; k++) { const a = (k * TAU) / 16; fillCircle(ctx, Math.cos(a) * (w / 2 - 1.3), Math.sin(a) * (w / 2 - 1.3), 0.55, '#f8efd6'); } }
    if (c === '#86a852') for (let k = 0; k < 16; k++) { const a = (k * TAU) / 16 + 0.2, rx = square ? w / 2 - 1.1 : w / 2 - 1.2, rz = square ? h / 2 - 1.1 : w / 2 - 1.2, m = square ? 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)) * (rx / rz)) : 1; fillCircle(ctx, Math.cos(a) * rx * m, Math.sin(a) * (square ? rx : rz) * m, 0.38, '#f2e2a8'); }
    if (c === '#edc866') { ctx.strokeStyle = 'rgba(150,104,36,0.6)'; ctx.lineWidth = 0.2; ctx.beginPath(); for (let k = 0; k < 40; k++) { const a = rng() * TAU, d = (Math.min(w, h) / 2 - 0.5) * between(rng, 0.84, 1); ctx.moveTo(Math.cos(a) * d * (square ? w / h : 1), Math.sin(a) * d); ctx.lineTo(Math.cos(a) * d * (square ? w / h : 1) + between(rng, -0.8, 0.8), Math.sin(a) * d + between(rng, -0.8, 0.8)); } ctx.stroke(); }
  });
  timballo(ctx, square ? 11.6 : 10.2, square ? 9.6 : 10.2);
  // Sauce boiler on a free corner, piped right to the top; a second pipe feeds the lower layers.
  const bx = 25.2, bz = -16.4 * flip;
  halo(ctx, 'rgba(40,20,8,0.6)', 0.8, () => { ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(bx - 3, bz + 2.6 * flip); ctx.lineTo(13.4, -7.6 * flip); ctx.lineTo(6.6, -2.6 * flip); ctx.strokeStyle = COPPER.dark; ctx.lineWidth = 1.9; ctx.stroke(); ctx.strokeStyle = COPPER.light; ctx.lineWidth = 1; ctx.stroke(); ctx.strokeStyle = COPPER.shine; ctx.lineWidth = 0.35; ctx.stroke(); ctx.restore(); });
  knob(ctx, 13.4, -7.6 * flip, 1.25, BRASS); knob(ctx, 6.6, -2.6 * flip, 1, BRASS);
  metalBar(ctx, { x: bx - 3.4, z: bz - 2.8 * flip }, { x: 18.2, z: -21.2 * flip }, 1.5, rim);
  halo(ctx, SHADOW, 1.4, () => fillCircle(ctx, bx, bz, 5.1, rim.dark));
  metalRing(ctx, bx, bz, 3.9, 5.1, COPPER);
  fillCircle(ctx, bx, bz, 4, radial(ctx, bx, bz, 0, 4, [[0, '#c0563a'], [0.7, '#9c3a26'], [1, '#6c2417']]));
  for (let i = 0; i < 6; i++) { const a = rng() * TAU, d = between(rng, 0.4, 2.9); strokeCircle(ctx, bx + Math.cos(a) * d, bz + Math.sin(a) * d, between(rng, 0.3, 0.7), 'rgba(246,190,160,0.75)', 0.16); }
  // A train of gears with its crank on the other free corner.
  const gz = 19.7 * flip;
  gear(ctx, 24.5, gz, 3.5, 8, BRASS, 0.2); gear(ctx, 19.4, gz - 2.1 * flip, 2.5, 7, COPPER, 0.5); gear(ctx, 15.8, gz + 0.3 * flip, 1.9, 6, BRASS, 0.1);
  metalBar(ctx, { x: 24.5, z: gz }, { x: 27.3, z: gz + 1.6 * flip }, 1, STEEL);
  knob(ctx, 27.3, gz + 1.6 * flip, 0.9, { dark: WALNUT.edge, mid: WALNUT.base, light: WALNUT.light, shine: '#d4a878' });
  // The cutter wheel that crimps the ravioli, and a wedge of cheese with its grater.
  at(ctx, square ? -8.6 : 5.4, square ? 17.6 : 18.4, 0, () => {
    halo(ctx, SHADOW, 0.7, () => { ctx.beginPath(); for (let i = 0; i < 24; i++) { const a = (i * TAU) / 24, k = i % 2 ? 2.9 : 2.3; ctx.lineTo(Math.cos(a) * k, Math.sin(a) * k); } ctx.closePath(); ctx.fillStyle = BRASS.mid; ctx.fill(); });
    fillCircle(ctx, 0, 0, 2.2, radial(ctx, 0, 0, 0, 2.2, [[0, BRASS.shine], [0.6, BRASS.light], [1, BRASS.dark]])); fillCircle(ctx, 0, 0, 0.6, COPPER.dark);
    metalBar(ctx, { x: 2.2, z: 0 }, { x: 7.4, z: 0.4 }, 1.3, { dark: WALNUT.edge, mid: WALNUT.base, light: WALNUT.light, shine: '#c79a6c' });
  });
  at(ctx, square ? -17.6 : -16.6, square ? -15.6 : 15.8, square ? 0.5 : -0.5, () => {
    halo(ctx, SHADOW, 0.8, () => { ctx.beginPath(); ctx.moveTo(-3, -2); ctx.lineTo(3.4, 0); ctx.lineTo(-3, 2.2); ctx.closePath(); ctx.fillStyle = '#f0d27a'; ctx.fill(); });
    ctx.beginPath(); ctx.moveTo(-3, -2); ctx.lineTo(3.4, 0); ctx.lineTo(-3, 2.2); ctx.closePath(); ctx.fillStyle = linear(ctx, -3, 0, 3.4, 0, [[0, '#e3bc58'], [0.3, '#f8e6a4'], [1, '#f1d27c']]); ctx.fill(); ctx.strokeStyle = '#a57c2a'; ctx.lineWidth = 0.22; ctx.stroke();
    fillCircle(ctx, -1.4, 0.2, 0.42, '#d6ae4c'); fillCircle(ctx, 0.6, -0.3, 0.3, '#d6ae4c');
  });
  ctx.save(); ctx.strokeStyle = '#f6e3a0'; ctx.lineWidth = 0.22; ctx.lineCap = 'round'; ctx.beginPath();
  for (let i = 0; i < 46; i++) { const a = rng() * TAU, d = between(rng, 6, 15), x = Math.cos(a) * d, z = Math.sin(a) * d * 0.85, b = rng() * TAU; ctx.moveTo(x, z); ctx.lineTo(x + Math.cos(b) * 0.8, z + Math.sin(b) * 0.8); }
  ctx.stroke(); ctx.restore();
  // A pressure gauge, and steam valves beside the power sign.
  const gx = 15.2 * flip, gzz = (square ? RZ : 21) + 0.4;
  halo(ctx, SHADOW, 0.8, () => fillCircle(ctx, gx, gzz, 2.7, BRASS.dark));
  metalRing(ctx, gx, gzz, 1.9, 2.7, BRASS);
  fillCircle(ctx, gx, gzz, 2, radial(ctx, gx, gzz, 0, 2, [[0, '#ffffff'], [0.8, '#f1ecdf'], [1, '#c9c0aa']]));
  ctx.strokeStyle = '#5a3a1c'; ctx.lineWidth = 0.18; ctx.beginPath(); for (let i = 0; i < 7; i++) { const a = Math.PI * (1 + i / 6); ctx.moveTo(gx + Math.cos(a) * 1.3, gzz + Math.sin(a) * 1.3); ctx.lineTo(gx + Math.cos(a) * 1.75, gzz + Math.sin(a) * 1.75); } ctx.stroke();
  ctx.strokeStyle = '#b3261c'; ctx.lineWidth = 0.3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(gx, gzz); ctx.lineTo(gx + 1.1, gzz - 1.25); ctx.stroke();
  fillCircle(ctx, gx, gzz, 0.35, '#3a2412');
  for (const s of [-1, 1]) {
    const vx = s * (square ? 15.8 : 14.6), vz = square ? -RZ + 1.4 : -18.6;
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
