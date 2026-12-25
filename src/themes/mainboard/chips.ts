// Mainboard: the buildings (chips of rising size, a battery with its capacitor bank) and the mines
// (flat coils that feed power on to the board).
//
// Every building is a finished picture right across its middle (a Control Module is laid on it), and
// the kinds differ in outline and mass: one plain chip; a chip among coils and cans, round masses
// joined by copper; an open processor on its carrier board, a city of die blocks, bond wires,
// memory and heat pipes; a coin cell ringed by capacitors.

import { stackedSquares } from '../lib/flat';
import type { P2, PieceInfo, Stub } from '../lib/types';
import { TAU, UPGRADE_BLUE, along, at, between, box, fillCircle, halo, inputKinds, linear, radial, signSpots, strokeCircle, stubAngle, type Ctx, type Rng } from '../shared-mainboard/kit';
import { C, boltMark, can, chipBody, chipPart, choke, coinCell, fins, goldLane, heatPipe, label, laneArrow, legs, materialMark, pad, plusMark, screw, silkBox, spiral, terminal, toroid, traces } from './parts';
import { BUS, busToVias, corners, drawNet, net, onEdge, pigtails, type Net } from './routing';

// ── Shared by all buildings ─────────────────────────────────────────────────────────────────────

function lane(ctx: Ctx, s: Stub, into = 0.5): void {
  goldLane(ctx, [along(s, -6.4), along(s, s.length + into)]);
  const turn = stubAngle(s) + (s.kind === 'input' ? 0 : Math.PI);
  for (const k of [0.27, 0.6]) { const c = along(s, s.length * k); laneArrow(ctx, c.x, c.z, turn); }
}
/** A broad tinned leg that clamps a lane to the chip. */
function clamp(ctx: Ctx, s: Stub, back = 1.3): void {
  const c = along(s, s.length - back);
  at(ctx, c.x, c.z, stubAngle(s), () => {
    halo(ctx, 'rgba(0,0,0,0.7)', 0.5, () => { box(ctx, 0, 0, 2.6, 7.4, 0.3); ctx.fillStyle = linear(ctx, -1.3, 0, 1.3, 0, [[0, C.tinLo], [0.3, C.tinHi], [0.6, C.tin], [1, C.tinLo]]); ctx.fill(); });
  });
}

/** The lanes every building has: buses that dive into vias, the corner lanes, the sockets' own. */
function baseNet(p: PieceInfo, depth: (edge: number) => number): Net {
  const n = net();
  p.edges.forEach((e, i) => busToVias(n, e, depth(i)));
  corners(n, p, i => i !== 2 || p.kind !== 'tesseractFact');
  pigtails(n, p);
  return n;
}
/** Short lanes from a row of legs out to vias, alternately near and far. */
function escapes(n: Net, x0: number, pitch: number, count: number, z: number, dir: 1 | -1, skip: (x: number) => boolean = () => false): void {
  for (let i = 0; i < count; i++) {
    const x = x0 + i * pitch;
    if (skip(x)) continue;
    const far = z + dir * (1.4 + (i % 2) * 1.5), bend = (i % 2 ? 1 : -1) * 0.7;
    n.lines.push([{ x, z }, { x, z: far - dir * 0.7 }, { x: x + bend, z: far }]);
    n.vias.push({ x: x + bend, z: far });
  }
}

/** The printed outline of a chip's place, its corners marked. */
function silkFrame(ctx: Ctx, w: number, h: number): void {
  ctx.save();
  ctx.strokeStyle = C.silk; ctx.lineWidth = 0.38; ctx.lineJoin = 'round';
  box(ctx, 0, 0, w, h, 1); ctx.stroke();
  ctx.fillStyle = C.silk;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sx * w / 2, sz * h / 2 - sz * 3.2); ctx.lineTo(sx * w / 2, sz * h / 2 - sz * 1); ctx.quadraticCurveTo(sx * w / 2, sz * h / 2, sx * w / 2 - sx * 1, sz * h / 2); ctx.lineTo(sx * w / 2 - sx * 3.2, sz * h / 2); ctx.closePath(); ctx.fill(); }
  ctx.restore();
}

function signs(ctx: Ctx, p: PieceInfo): void {
  const sp = signSpots(p), ins = inputKinds(p);
  if (ins.length === 1) { label(ctx, sp.inputs.x, sp.inputs.z, 11, 11, 1.8); materialMark(ctx, ins[0]!, sp.inputs.x, sp.inputs.z + 0.3, 8.2); }
  else if (ins.length === 2) {
    label(ctx, sp.inputs.x, sp.inputs.z, 9.4, 15.8, 1.8);
    materialMark(ctx, ins[0]!, sp.inputs.x, sp.inputs.z - 3.5, 6.6); materialMark(ctx, ins[1]!, sp.inputs.x, sp.inputs.z + 3.7, 6.8);
  } else if (ins.length >= 3) {
    const x = -25.3, z = sp.inputs.z - 0.3;
    label(ctx, x, z, 14.2, 14.6, 1.8);
    materialMark(ctx, ins[0]!, x - 3.3, z - 3.2, 6); materialMark(ctx, ins[1]!, x + 3.3, z - 3.5, 6.1); materialMark(ctx, ins[2]!, x, z + 3.5, 6.1);
  }
  if (p.recipe) { label(ctx, sp.product.x, sp.product.z, 11.6, 11.6, 1.8); materialMark(ctx, p.recipe.product, sp.product.x, sp.product.z, p.recipe.product === 'tesseract' ? 9.8 : 8.6); }
  if (p.power > 0) {
    const step = 5.5, w = p.power * step + 3;
    label(ctx, sp.power.x, sp.power.z, w, 8.6, 1.6);
    for (let i = 0; i < p.power; i++) boltMark(ctx, sp.power.x + (i - (p.power - 1) / 2) * step, sp.power.z, 6.8);
  }
}

// ── Plate Factory: one plain chip ───────────────────────────────────────────────────────────────

/** A small bare die: a gold-brown square of fine blocks. */
function die(ctx: Ctx, x: number, z: number, w: number, h: number, rng: Rng, heart = false): void {
  const cols = ['#8a6f3a', '#59657a', '#6a5870', '#646c46', '#93603f', '#3f4854', '#a58a4a'];
  ctx.save();
  box(ctx, x, z, w, h, 0.2); ctx.fillStyle = heart ? '#c9a24e' : '#2f3742'; ctx.fill(); ctx.clip();
  // Blocks of logic and memory, as a die shows under a glass.
  let cx = x - w / 2;
  while (cx < x + w / 2) {
    const bw = between(rng, w * 0.12, w * 0.3); let cz = z - h / 2;
    while (cz < z + h / 2) {
      const bh = between(rng, h * 0.12, h * 0.34);
      ctx.fillStyle = heart ? (rng() < 0.5 ? '#e6c66e' : '#b58a3a') : cols[Math.floor(rng() * cols.length)]!;
      ctx.fillRect(cx + 0.14, cz + 0.14, bw - 0.28, bh - 0.28);
      if (bw > 1.4 && bh > 1.2) { ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 0.12; ctx.beginPath(); for (let k = cz + 0.5; k < cz + bh - 0.3; k += 0.42) { ctx.moveTo(cx + 0.3, k); ctx.lineTo(cx + bw - 0.3, k); } ctx.stroke(); }
      cz += bh;
    }
    cx += bw;
  }
  ctx.restore();
  box(ctx, x, z, w, h, 0.2); ctx.strokeStyle = heart ? '#f6e3a0' : '#8f7a48'; ctx.lineWidth = 0.22; ctx.stroke();
}
/** Bond wires from a die's rim out to pads on a box (hw x hh) or a circle (r). */
function bondWires(ctx: Ctx, x: number, z: number, dw: number, dh: number, out: { hw: number; hh: number } | { r: number }, n: number): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(232,202,116,0.9)'; ctx.lineWidth = 0.15; ctx.lineCap = 'round';
  ctx.beginPath();
  const ends: P2[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, side = Math.floor(t * 4), k = (t * 4 - side) * 2 - 1;
    const a: P2 = side === 0 ? { x: x + k * dw / 2, z: z - dh / 2 } : side === 1 ? { x: x + dw / 2, z: z + k * dh / 2 } : side === 2 ? { x: x - k * dw / 2, z: z + dh / 2 } : { x: x - dw / 2, z: z - k * dh / 2 };
    let b: P2;
    if ('r' in out) { const ang = Math.atan2(a.z - z, a.x - x) + k * 0.05 * (side % 2 ? 1 : -1); b = { x: x + Math.cos(ang) * out.r, z: z + Math.sin(ang) * out.r }; }
    else b = side === 0 ? { x: x + k * out.hw, z: z - out.hh } : side === 1 ? { x: x + out.hw, z: z + k * out.hh } : side === 2 ? { x: x - k * out.hw, z: z + out.hh } : { x: x - out.hw, z: z - k * out.hh };
    ctx.moveTo(a.x, a.z); ctx.lineTo(b.x, b.z); ends.push(a, b);
  }
  ctx.stroke();
  ctx.fillStyle = C.goldHi;
  for (const q of ends) ctx.fillRect(q.x - 0.2, q.z - 0.2, 0.4, 0.4);
  ctx.restore();
}

function plateChip(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const count = v === 0 ? 9 : 12, pitch = v === 0 ? 3.1 : 2.3, x0 = (-(count - 1) / 2) * pitch, hh = v === 0 ? 11 : 12;
  const n = baseNet(p, i => (i === 0 || i === 3 ? 15.4 : 7));
  escapes(n, x0, pitch, count, -hh - 3.7, -1, x => Math.abs(x) < 5.4);
  escapes(n, x0, pitch, count, hh + 3.7, 1);
  drawNet(ctx, n);
  silkFrame(ctx, 34.6, hh * 2 + 12.4);
  for (const s of p.stubs) lane(ctx, s);
  if (v === 0) {
    // A black chip with a round window: the little die and its bond wires show through the glass.
    legs(ctx, 0, -hh, -Math.PI / 2, count, pitch, 3.1);
    legs(ctx, 0, hh, Math.PI / 2, count, pitch, 3.1);
    chipBody(ctx, 0, 0, 31.4, hh * 2, 1);
    ctx.beginPath(); ctx.arc(-15.7, 0, 2.4, -Math.PI / 2, Math.PI / 2); ctx.fillStyle = '#1c1d20'; ctx.fill();
    fillCircle(ctx, -12.2, 7.6, 1, 'rgba(233,231,222,0.65)');
    fillCircle(ctx, 0, 0, 7.6, '#15161a'); fillCircle(ctx, 0, 0, 6.9, radial(ctx, 0, 0, 0, 6.9, [[0, '#3a3323'], [0.8, '#2a2619'], [1, '#17150f']]));
    bondWires(ctx, 0, 0, 5.6, 5, { r: 6.2 }, 20);
    die(ctx, 0, 0, 5.6, 5, rng);
    // The glass: a ring of light and a soft sheen.
    strokeCircle(ctx, 0, 0, 7.25, 'rgba(210,220,230,0.55)', 0.5);
    ctx.save(); ctx.beginPath(); ctx.arc(0, 0, 6.9, 0, TAU); ctx.clip(); ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.beginPath(); ctx.ellipse(-2.4, -3, 5, 2.4, -0.6, 0, TAU); ctx.fill(); ctx.restore();
    // Printed marks on the lid (no words): bars, and the product's own shape.
    ctx.fillStyle = 'rgba(233,231,222,0.5)'; for (let i = 0; i < 3; i++) ctx.fillRect(-13.4, -7.6 + i * 2, 4.4 - i * 0.9, 0.7);
    ctx.save(); ctx.translate(10.6, 0.3); ctx.transform(1, 0, -0.45, 1, 0, 0); box(ctx, 0, 0, 6, 4, 0.5); ctx.strokeStyle = 'rgba(233,231,222,0.55)'; ctx.lineWidth = 0.4; ctx.stroke(); ctx.restore();
    chipPart(ctx, -27.4, -13.6, Math.PI / 2, 3.2); chipPart(ctx, 21, 18.4, 0, 3.2);
  } else {
    // A pale ceramic chip, gold legs, a gold lid brazed on.
    at(ctx, 0, 0, 0, () => {
      for (const [zz, turn] of [[-hh, -Math.PI / 2], [hh, Math.PI / 2]] as const) at(ctx, 0, zz, turn, () => { for (let i = 0; i < count; i++) { const y = (i - (count - 1) / 2) * pitch; box(ctx, 2.2, y, 4.4, 1.25, 0.15); ctx.fillStyle = linear(ctx, 0, 0, 4.4, 0, [[0, C.goldLo], [0.4, C.goldHi], [1, C.gold]]); ctx.fill(); } });
    });
    halo(ctx, 'rgba(0,0,0,0.75)', 1.4, () => { box(ctx, 0, 0, 31.4, hh * 2, 1.2); ctx.fillStyle = '#8f889a'; ctx.fill(); });
    box(ctx, 0, 0, 31.4, hh * 2, 1.2); ctx.fillStyle = linear(ctx, 0, -hh, 0, hh, [[0, '#c9c3d2'], [0.5, '#ddd8e3'], [1, '#bdb6c8']]); ctx.fill(); ctx.strokeStyle = '#7d7689'; ctx.lineWidth = 0.3; ctx.stroke();
    box(ctx, 0, 0, 29.6, hh * 2 - 1.8, 0.8); ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 0.22; ctx.stroke();
    // The brazing ring and the lid.
    box(ctx, 0, 0, 19.6, 15.6, 1.4); ctx.fillStyle = C.goldLo; ctx.fill();
    halo(ctx, 'rgba(60,40,10,0.6)', 0.6, () => { box(ctx, 0, 0, 17.8, 13.8, 1); ctx.fillStyle = C.gold; ctx.fill(); });
    box(ctx, 0, 0, 17.8, 13.8, 1); ctx.fillStyle = linear(ctx, -9, -7, 9, 7, [[0, C.gold], [0.45, C.goldHi], [0.55, '#efd98a'], [1, C.gold]]); ctx.fill(); ctx.strokeStyle = C.goldLo; ctx.lineWidth = 0.25; ctx.stroke();
    ctx.save(); ctx.translate(0, 0.2); ctx.transform(1, 0, -0.45, 1, 0, 0); box(ctx, 0, 0, 8.4, 5.4, 0.6); ctx.strokeStyle = 'rgba(120,92,30,0.6)'; ctx.lineWidth = 0.4; ctx.stroke(); ctx.restore();
    // Index mark and trimmed resistor patches on the ceramic.
    ctx.beginPath(); ctx.moveTo(-15.7, hh - 3.4); ctx.lineTo(-12.3, hh); ctx.lineTo(-15.7, hh); ctx.closePath(); ctx.fillStyle = C.gold; ctx.fill();
    for (const [x, z] of [[-12.4, -6.6], [12.4, -6.6], [12.4, 6.6]] as const) { box(ctx, x, z, 3.6, 2.4, 0.2); ctx.fillStyle = '#3a3d44'; ctx.fill(); ctx.strokeStyle = C.gold; ctx.lineWidth = 0.2; ctx.stroke(); }
    chipPart(ctx, 27.2, -14.2, Math.PI / 2, 3.2); chipPart(ctx, -27.4, -13.8, Math.PI / 2, 3.2, 'res'); chipPart(ctx, -20.6, 18.6, 0, 3.2);
  }
  for (const s of p.stubs) clamp(ctx, s, 0.2);
}

// ── Sphere Factory: a chip among coils, round masses joined ─────────────────────────────────────

function strap(ctx: Ctx, a: P2, b: P2, w = 2.6): void {
  ctx.save(); ctx.lineCap = 'butt';
  for (const [c, k] of [[C.maskDeep, w + 0.7], [C.copperLo, w], [C.copper, w * 0.72], [C.copperHi, w * 0.22]] as const) { ctx.beginPath(); ctx.moveTo(a.x, a.z); ctx.lineTo(b.x, b.z); ctx.strokeStyle = c; ctx.lineWidth = k; ctx.stroke(); }
  ctx.restore();
}

function sphereChip(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const n = baseNet(p, i => (i === 0 || i === 3 ? 12.5 : i === 1 || i === 2 ? 4.4 : 6.4));
  type Mass = { x: number; z: number; r: number; what: 'coil' | 'can' };
  const masses: Mass[] = v === 0
    ? [{ x: -12.7, z: -12.3, r: 7.9, what: 'coil' }, { x: 12.9, z: -12.1, r: 7.3, what: 'can' }, { x: 12.7, z: 12.5, r: 7.9, what: 'coil' }, { x: -12.9, z: 12.3, r: 7.3, what: 'can' }]
    : [{ x: 0, z: 0.4, r: 11.8, what: 'coil' }, { x: -15.6, z: -12.4, r: 6.1, what: 'can' }, { x: 15.6, z: 12.6, r: 6.1, what: 'can' }];
  drawNet(ctx, n);
  for (const m of masses) strokeCircle(ctx, m.x, m.z, m.r + 0.8, C.silk, 0.3);
  for (const s of p.stubs) lane(ctx, s);
  // Copper straps join the masses into one.
  if (v === 0) for (let i = 0; i < 4; i++) strap(ctx, masses[i]!, masses[(i + 1) % 4]!, 3);
  else { strap(ctx, masses[1]!, { x: -6, z: -5 }, 3); strap(ctx, masses[2]!, { x: 6, z: 5.8 }, 3); }
  for (const s of p.stubs) clamp(ctx, s, s.kind === 'input' && s.slot === 1 ? 2 : 1.2);
  masses.forEach((m, i) => (m.what === 'coil' ? toroid(ctx, m.x, m.z, m.r, Math.round(m.r * 3.1), i) : can(ctx, m.x, m.z, m.r, Math.atan2(m.z, m.x))));
  if (v === 0) {
    // The chip sits in the middle of them, a round mark etched in its lid.
    legs(ctx, 0, -5.6, -Math.PI / 2, 5, 2.2, 1.6); legs(ctx, 0, 5.6, Math.PI / 2, 5, 2.2, 1.6); legs(ctx, -6.6, 0, Math.PI, 4, 2.2, 1.6); legs(ctx, 6.6, 0, 0, 4, 2.2, 1.6);
    chipBody(ctx, 0, 0, 13.2, 11.2, 0.8);
    strokeCircle(ctx, 0, 0, 3.1, 'rgba(233,231,222,0.5)', 0.4); fillCircle(ctx, -4.6, 3.6, 0.6, 'rgba(233,231,222,0.6)');
  } else {
    // Two driver chips beside the great coil, its core showing the board through the middle.
    for (const [x, z, t] of [[15.2, -12.6, 0], [-15.2, 12.8, 0]] as const) { at(ctx, x, z, t, () => { legs(ctx, 0, -3.6, -Math.PI / 2, 4, 2.1, 1.5); legs(ctx, 0, 3.6, Math.PI / 2, 4, 2.1, 1.5); chipBody(ctx, 0, 0, 9.6, 7.2, 0.6); strokeCircle(ctx, 0, 0, 1.9, 'rgba(233,231,222,0.5)', 0.35); }); }
    pad(ctx, 0, 0.4, 1.7, false); strokeCircle(ctx, 0, 0.4, 2.9, C.silk, 0.24);
  }
  chipPart(ctx, 21.6, 19.4, 0, 3.1); chipPart(ctx, v === 0 ? 0 : 6.5, v === 0 ? 20.8 : 21.6, 0, 3.1, 'res'); chipPart(ctx, v === 0 ? 0 : -6.5, v === 0 ? -14.2 : 21.6, 0, 3, v === 0 ? 'cap' : 'res');
  void rng;
}

// ── Tesseract Factory: the monstrous processor, its lid off ─────────────────────────────────────

/** A stick of memory: a slim board with a row of chips and a gold edge. */
function memory(ctx: Ctx, x: number, z: number, turn: number, len = 10.6): void {
  at(ctx, x, z, turn, () => {
    halo(ctx, 'rgba(0,0,0,0.75)', 0.7, () => { box(ctx, 0, 0, len, 3, 0.3); ctx.fillStyle = '#26323c'; ctx.fill(); });
    box(ctx, 0, 0, len, 3, 0.3); ctx.fillStyle = linear(ctx, 0, -1.5, 0, 1.5, [[0, '#34444f'], [1, '#22303a']]); ctx.fill();
    ctx.fillStyle = C.gold; ctx.fillRect(-len / 2 + 0.4, 1, len - 0.8, 0.42);
    const k = Math.floor((len - 1) / 2.3);
    for (let i = 0; i < k; i++) { const cx = (i - (k - 1) / 2) * 2.3; box(ctx, cx, -0.35, 1.8, 1.5, 0.15); ctx.fillStyle = '#0e0f12'; ctx.fill(); ctx.strokeStyle = 'rgba(190,196,204,0.5)'; ctx.lineWidth = 0.12; ctx.stroke(); }
  });
}

function processor(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const square = v === 0, flip = square ? 1 : -1;
  const n = baseNet(p, i => (i === 0 || i === 3 ? 8.6 : 3.6));
  drawNet(ctx, n);
  // Chokes in a row at its foot.
  for (let i = 0; i < 4; i++) { silkBox(ctx, -9.6 + i * 6.4, 25.2, 5, 5, 0.8); choke(ctx, -9.6 + i * 6.4, 25.2, 4); }
  // The carrier board under everything: a board on the board.
  const RX = 24.2, RZ = 21.8;
  const carrier = (g = 0): void => { if (square) box(ctx, 0, 0, (RX - g) * 2, (RZ - g) * 2, 2.6); else { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = TAU / 16 + (i * TAU) / 8; ctx.lineTo(Math.cos(a) * (25.6 - g), Math.sin(a) * (23.4 - g)); } ctx.closePath(); } };
  halo(ctx, 'rgba(0,0,0,0.85)', 1.8, () => { carrier(); ctx.fillStyle = '#1c2732'; ctx.fill(); });
  carrier(); ctx.fillStyle = radial(ctx, 0, 0, 6, 28, [[0, '#263442'], [1, '#18222c']]); ctx.fill();
  ctx.save(); carrier(); ctx.clip();
  // Its own fine lanes, fanning out from the socket.
  ctx.strokeStyle = 'rgba(190,150,84,0.5)'; ctx.lineWidth = 0.2; ctx.beginPath();
  for (let i = 0; i < 64; i++) { const a = (i * TAU) / 64, r0 = 17.5, r1 = 24 + (i % 3) * 1.2, k = Math.sign(Math.cos(a * 2)) * 0.12; ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0 * 0.9); ctx.lineTo(Math.cos(a + k * 0.5) * (r0 + 3), Math.sin(a + k * 0.5) * (r0 + 3) * 0.9); ctx.lineTo(Math.cos(a + k) * r1, Math.sin(a + k) * r1 * 0.9); }
  ctx.stroke(); ctx.restore();
  carrier(0.5); ctx.strokeStyle = C.gold; ctx.lineWidth = 0.3; ctx.stroke();
  carrier(); ctx.strokeStyle = '#0b0f14'; ctx.lineWidth = 0.4; ctx.stroke();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) screw(ctx, sx * (square ? RX - 2.6 : 20.6), sz * (square ? RZ - 2.6 : 18.6), 1.35, sx + sz);
  // Heat pipes run out to the fins on the two free corners.
  const top = -16.6 * flip, bot = 19.6 * flip;
  heatPipe(ctx, [{ x: 16, z: -9.5 * flip }, { x: 19.4, z: top - 1.3 * flip }, { x: 22.6, z: top - 1.3 * flip }]);
  heatPipe(ctx, [{ x: 16, z: -6 * flip }, { x: 20.6, z: top + 1.5 * flip }, { x: 22.6, z: top + 1.5 * flip }]);
  heatPipe(ctx, [{ x: 16, z: 10.5 * flip }, { x: 19.2, z: bot - 0.6 * flip }, { x: 22, z: bot - 0.6 * flip }]);
  fins(ctx, 25.4, top, 7.6, 7.6, 0, 6);
  fins(ctx, 24.5, bot, 6.6, 6.4, 0, 5);
  for (const s of p.stubs) lane(ctx, s, -2.2);
  for (const s of p.stubs) clamp(ctx, s, 3);
  // Sticks of memory stand round the socket.
  if (square) for (const sx of [-1, 1]) for (const sz of [-1, 1]) memory(ctx, sx * 7.6, sz * 18.9, 0, 11.4);
  else for (const d of [90, 135, 225, 270]) { const a = (d * Math.PI) / 180; memory(ctx, Math.cos(a) * 19.4, Math.sin(a) * 18.6, a + Math.PI / 2, 8.6); }
  // The package: a ring of gold pads round an open well.
  const pack = (r: number): void => { if (square) box(ctx, 0, 0, r * 2.24, r * 2, 1.2); else { ctx.beginPath(); ctx.arc(0, 0, r * 1.06, 0, TAU); } };
  halo(ctx, 'rgba(0,0,0,0.8)', 1.2, () => { pack(15.6); ctx.fillStyle = '#3a4a56'; ctx.fill(); });
  pack(15.6); ctx.fillStyle = linear(ctx, -17, -15, 17, 15, [[0, '#4a5c69'], [0.5, '#35454f'], [1, '#4a5c69']]); ctx.fill(); ctx.strokeStyle = '#141b21'; ctx.lineWidth = 0.3; ctx.stroke();
  ctx.fillStyle = C.gold; ctx.beginPath();
  for (let i = 0; i < 72; i++) { const a = (i * TAU) / 72, k = square ? 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) : 1, x = Math.cos(a) * 14.4 * k * (square ? 1.12 : 1.06), z = Math.sin(a) * 14.4 * k; ctx.moveTo(x + 0.34, z); ctx.arc(x, z, 0.34, 0, TAU); }
  ctx.fill();
  // The well, the bond wires, and the die: a city of blocks with a brighter square at its heart.
  const well = (): void => { if (square) box(ctx, 0, 0, 27.2, 23.6, 1); else { ctx.beginPath(); ctx.arc(0, 0, 13.4, 0, TAU); } };
  well(); ctx.fillStyle = radial(ctx, 0, 0, 4, 15, [[0, '#15181c'], [1, '#07080a']]); ctx.fill(); ctx.strokeStyle = C.goldLo; ctx.lineWidth = 0.3; ctx.stroke();
  const dw = square ? 20.6 : 15.4, dh = square ? 17.2 : 15.4;
  at(ctx, 0, 0, square ? 0 : Math.PI / 4, () => {
    bondWires(ctx, 0, 0, dw, dh, square ? { hw: 12.9, hh: 11.1 } : { r: 12.6 }, square ? 76 : 64);
    halo(ctx, 'rgba(0,0,0,0.9)', 0.9, () => { box(ctx, 0, 0, dw, dh, 0.2); ctx.fillStyle = '#2f3742'; ctx.fill(); });
    die(ctx, 0, 0, dw, dh, rng);
    // The cube within the cube: the inner die, joined to the outer by its corners.
    const ix = dw * 0.2, iz = dh * 0.2, sx = dw * 0.06, sz = -dh * 0.06;
    ctx.strokeStyle = C.goldHi; ctx.lineWidth = 0.3; ctx.beginPath();
    for (const a of [-1, 1]) for (const b of [-1, 1]) { ctx.moveTo(a * (dw / 2 - 0.3), b * (dh / 2 - 0.3)); ctx.lineTo(a * ix + sx, b * iz + sz); }
    ctx.stroke();
    halo(ctx, 'rgba(255,220,120,0.55)', 1.2, () => { box(ctx, sx, sz, ix * 2, iz * 2, 0.2); ctx.fillStyle = '#c9a24e'; ctx.fill(); });
    die(ctx, sx, sz, ix * 2, iz * 2, rng, true);
  });
  // Rows of small capacitors on the package.
  for (const [x, z] of [[1, -1], [-1, -1], [1, 1], [-1, 1]] as const) chipPart(ctx, x * (square ? 15.9 : 11.2), z * (square ? 12.6 : 11.2), square ? Math.PI / 2 : Math.PI / 4 * x * z, 2.3);
}

// ── Power Plant: a battery and its bank of capacitors ───────────────────────────────────────────

function powerBank(ctx: Ctx, p: PieceInfo, v: number): void {
  const n = baseNet(p, i => (i === 0 ? 13 : i === 3 ? 11 : 4));
  const caps: P2[] = [];
  if (v === 0) for (const z of [-21.2, 21.2]) for (const x of [-13.2, -4.4, 4.4, 13.2]) caps.push({ x, z });
  else for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const a = ((-130 + i * 20) * Math.PI) / 180; caps.push({ x: Math.cos(a) * 22.4, z: Math.sin(a) * 22.4 * s }); }
  // The bank is wired in a chain, and to the cell.
  const half = caps.length / 2;
  n.lines.push(caps.slice(0, half), caps.slice(half));
  for (const k of [0, half - 1, half, caps.length - 1]) { const c = caps[k]!, l = Math.hypot(c.x, c.z); n.lines.push([c, { x: (c.x / l) * 14, z: (c.z / l) * 14 }]); }
  drawNet(ctx, n);
  for (const c of caps) strokeCircle(ctx, c.x, c.z, (v === 0 ? 4.1 : 3.6) + 0.7, C.silk, 0.24);
  for (const s of p.stubs) lane(ctx, s, 2.5);
  coinCell(ctx, 0, 0, 13.2);
  for (const s of p.stubs) clamp(ctx, s, -0.6);
  caps.forEach((c, i) => can(ctx, c.x, c.z, v === 0 ? 4.1 : 3.6, Math.atan2(c.z, c.x) + (i % 2 ? 0.2 : -0.2)));
  // Makes power: the bolt with a plus.
  label(ctx, 25.6, -3.2, 14, 14, 2.2);
  boltMark(ctx, 24.5, -2.6, 10.6); plusMark(ctx, 29, -6.6, 4);
  // A small regulator and a test pad on the free side.
  chipPart(ctx, 26.4, 10.8, 0, 3.2, 'res'); chipPart(ctx, 26.4, 14.4, 0, 3.2);
  pad(ctx, 21.4, 19.6, 1.15);
  if (v === 1) chipPart(ctx, -27.2, -13.2, Math.PI / 2, 3.2);
}

export function drawBuilding(ctx: Ctx, p: PieceInfo, variant: number, rng: Rng): void {
  if (p.kind === 'plateFact') plateChip(ctx, p, variant, rng);
  else if (p.kind === 'sphereFact') sphereChip(ctx, p, variant, rng);
  else if (p.kind === 'tesseractFact') processor(ctx, p, variant, rng);
  else powerBank(ctx, p, variant);
  signs(ctx, p);
}

// ── Mines: flat coils where power comes on to the board ─────────────────────────────────────────

export function drawMine(ctx: Ctx, p: PieceInfo, rng: Rng): void {
  const num = Number(p.kind.slice(-1)), c = p.hexCentres[0]!;
  const n = net();
  p.edges.forEach((e, i) => {
    // Beside the coil the bus has room for only a short run between two exits.
    if (e.hex === 0) BUS.forEach((o, k) => { const end = onEdge(e, o * 0.9, 5.2 - (k % 2) * 1.2); n.lines.push([onEdge(e, o, -3.7), onEdge(e, o, 1.2), end]); n.vias.push(end); });
    else busToVias(n, e, i === 7 ? 9 : 5.5);
  });
  corners(n, p, () => true);
  drawNet(ctx, n);
  // The second half: silkscreen round the two places, and the terminal the power arrives at.
  for (const s of p.mineSlots) { strokeCircle(ctx, s.x, s.z, 12.2, C.silk, 0.26); }
  const term: P2 = num === 1 ? { x: 44.5, z: -23 } : { x: 31, z: -24.5 };
  // Two broad lanes carry the power from the terminal to the coil.
  if (num > 1) traces(ctx, [[{ x: term.x - 2.3, z: term.z + 2 }, { x: term.x - 2.3, z: -15.5 }, { x: -6.5, z: -15.5 }, { x: -19.6, z: -8 }], [{ x: term.x + 2.3, z: term.z + 2 }, { x: term.x + 2.3, z: -13.4 }, { x: -6, z: -13.4 }, { x: -18.9, z: -6 }]], 1.25);
  terminal(ctx, term.x, term.z, 0, num);
  if (num > 1) {
    // Smoothing capacitors: as many as the mine's number.
    for (let i = 0; i < num; i++) { const x = 34.4 + (i - (num - 1) / 2) * 9.6; strokeCircle(ctx, x, 24.4, 4.7, C.silk, 0.24); can(ctx, x, 24.4, 3.9, Math.PI / 2); }
    chipPart(ctx, 57.4, -13.6, Math.PI / 3, 3.2); chipPart(ctx, 57.4, 13.6, -Math.PI / 3, 3.2, 'res'); pad(ctx, 8.6, -17.6, 1.1);
  }
  // The gold lanes from the coil to every exit.
  for (const t of p.tracks) {
    const e = t.points[t.points.length - 1]!, f = t.points[t.points.length - 2]!, l = Math.hypot(e.x - f.x, e.z - f.z);
    goldLane(ctx, [...t.points, { x: e.x + ((e.x - f.x) * 4.2) / l, z: e.z + ((e.z - f.z) * 4.2) / l }]);
    laneArrow(ctx, e.x - ((e.x - f.x) * 6.4) / l, e.z - ((e.z - f.z) * 6.4) / l, Math.atan2(e.z - f.z, e.x - f.x));
  }
  // The coil in its bare window.
  halo(ctx, 'rgba(0,0,0,0.8)', 1.4, () => fillCircle(ctx, c.x, c.z, 17.4, C.goldLo));
  fillCircle(ctx, c.x, c.z, 17.4, radial(ctx, c.x, c.z, 15.6, 17.4, [[0, C.goldLo], [0.35, C.gold], [0.6, C.goldHi], [0.85, C.gold], [1, C.goldLo]]));
  fillCircle(ctx, c.x, c.z, 15.9, radial(ctx, c.x, c.z, 2, 15.9, [[0, '#17140f'], [0.8, '#100e0b'], [1, '#050505']]));
  if (num === 1) spiral(ctx, c.x, c.z, 4, 14.6, 6);
  else if (num === 2) spiral(ctx, c.x, c.z, 4.4, 14.9, 6, 6);
  else { spiral(ctx, c.x, c.z, 4, 10.2, 5); for (const r of [11.9, 13.3, 14.7]) { strokeCircle(ctx, c.x, c.z, r, C.copperLo, 0.9); strokeCircle(ctx, c.x, c.z, r, C.copper, 0.62); strokeCircle(ctx, c.x, c.z, r, C.copperHi, 0.22); } }
  fillCircle(ctx, c.x, c.z, 3.3, radial(ctx, c.x, c.z, 1.2, 3.3, [[0, C.goldLo], [0.4, C.goldHi], [1, C.gold]]));
  fillCircle(ctx, c.x, c.z, 1.3, '#050505');
  // The two places for a worker: more material, and a better Control Module.
  for (const s of p.mineSlots) {
    halo(ctx, 'rgba(0,0,0,0.6)', 0.8, () => fillCircle(ctx, s.x, s.z, 10.7, C.silk));
    fillCircle(ctx, s.x, s.z, 10.7, radial(ctx, s.x, s.z, 0, 10.7, [[0, '#f8f7f1'], [0.8, '#eceae1'], [1, '#d6d4c9']]));
    strokeCircle(ctx, s.x, s.z, 9.7, 'rgba(40,44,50,0.5)', 0.2);
    if (s.what === 'resource') { materialMark(ctx, s.material!, s.x, s.z + (s.material === 'ore' ? 0.8 : 0), 13.2); plusMark(ctx, s.x, s.z + (s.material === 'ore' ? 1.6 : 0), 5.4, s.material === 'ore' ? '#12300c' : '#f4fbe9'); }
    else { stackedSquares(ctx, s.x, s.z, s.squares!, 13.4, { fill: UPGRADE_BLUE, stroke: '#ffffff', width: 0.45 }); const k = (13.4 * 0.13 * (s.squares! - 1)) / 2; plusMark(ctx, s.x + k, s.z + k, 5, '#ffffff'); }
  }
  void rng;
}
