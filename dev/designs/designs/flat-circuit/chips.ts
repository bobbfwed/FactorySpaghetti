// Mainboard: the buildings (chips of rising size, a battery with its capacitor bank) and the mines
// (flat coils that feed power on to the board).
//
// The middle of every building (30 x 26 mm, where Control Modules lie) is the calm top of a chip, a
// processor's lid or a coin cell. What tells the buildings apart sits round it.

import { stackedSquares } from '../../lib/flat';
import type { P2, PieceInfo, Stub } from '../../lib/types';
import { TAU, UPGRADE_BLUE, along, at, box, fillCircle, halo, inputKinds, linear, radial, signSpots, strokeCircle, stubAngle, type Ctx, type Rng } from '../_shared-B/kit';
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

// ── Plate Factory: a plain chip ─────────────────────────────────────────────────────────────────

function plateChip(ctx: Ctx, p: PieceInfo, v: number): void {
  const count = v === 0 ? 9 : 12, pitch = v === 0 ? 3.1 : 2.3, x0 = (-(count - 1) / 2) * pitch;
  const n = baseNet(p, i => (i === 0 || i === 3 ? 15.4 : 7));
  escapes(n, x0, pitch, count, -17.2, -1, x => Math.abs(x) < 5.4);
  escapes(n, x0, pitch, count, 17.2, 1);
  drawNet(ctx, n);
  silkFrame(ctx, 34.6, 39.4);
  for (const s of p.stubs) lane(ctx, s);
  legs(ctx, 0, -13.6, -Math.PI / 2, count, pitch, 3.1);
  legs(ctx, 0, 13.6, Math.PI / 2, count, pitch, 3.1);
  chipBody(ctx, 0, 0, 31.4, 27.6, 1);
  for (const s of p.stubs) clamp(ctx, s, 0.2);
  // The mark of pin one, and the product etched faintly into the lid.
  if (v === 0) fillCircle(ctx, -12.6, 10.4, 1.1, 'rgba(233,231,222,0.6)');
  else { ctx.beginPath(); ctx.arc(-15.7, 0, 2.2, -Math.PI / 2, Math.PI / 2); ctx.fillStyle = '#25272b'; ctx.fill(); }
  ctx.save();
  ctx.translate(0, 0.5); ctx.transform(1, 0, -0.45, 1, 0, 0);
  box(ctx, 0, 0, 13, 8.5, 1); ctx.strokeStyle = 'rgba(255,255,255,0.13)'; ctx.lineWidth = 0.5; ctx.stroke();
  ctx.restore();
  // Two capacitors keep it steady.
  if (v === 0) { chipPart(ctx, -27.4, -13.6, Math.PI / 2, 3.2); chipPart(ctx, 21, 18.4, 0, 3.2); }
  else { chipPart(ctx, 27.2, -14.2, Math.PI / 2, 3.2); chipPart(ctx, -27.4, -13.8, Math.PI / 2, 3.2, 'res'); chipPart(ctx, -20.6, 18.6, 0, 3.2); }
}

// ── Sphere Factory: a chip with coils ───────────────────────────────────────────────────────────

function sphereChip(ctx: Ctx, p: PieceInfo, v: number): void {
  const count = 11, pitch = 2.5, x0 = (-(count - 1) / 2) * pitch;
  const n = baseNet(p, i => (i === 0 || i === 3 ? 15.4 : i === 1 || i === 2 ? 4.4 : 6.4));
  escapes(n, x0, pitch, count, -16.6, -1, x => Math.abs(x) < 8.6 || x < -8);
  // The coils and cans in a row below the chip, wired to its legs.
  const row: { x: number; z: number; r: number; what: 'coil' | 'can' }[] = v === 0
    ? [{ x: -11.9, z: 21.9, r: 4.2, what: 'can' }, { x: 0, z: 22.3, r: 5.1, what: 'coil' }, { x: 11.9, z: 21.9, r: 4.2, what: 'can' }, { x: 22, z: 19.8, r: 4.8, what: 'coil' }]
    : [{ x: -11.6, z: 22, r: 4.9, what: 'coil' }, { x: 0, z: 22.6, r: 4.3, what: 'can' }, { x: 11.6, z: 22, r: 4.9, what: 'coil' }, { x: 21.9, z: 19.9, r: 4.1, what: 'can' }];
  for (const c of row) for (const s of [-1, 1]) {
    const lx = Math.max(-12.5, Math.min(12.5, Math.round((c.x + s * 1.9 - x0) / pitch) * pitch + x0));
    n.lines.push([{ x: lx, z: 16.4 }, { x: lx, z: 17.6 }, { x: c.x + s * 1.9, z: c.z - c.r * 0.5 }]);
  }
  drawNet(ctx, n);
  silkFrame(ctx, 34.6, 38.4);
  for (const c of row) strokeCircle(ctx, c.x, c.z, c.r + 0.75, C.silk, 0.24);
  for (const s of p.stubs) lane(ctx, s);
  legs(ctx, 0, -13.6, -Math.PI / 2, count, pitch, 2.6);
  legs(ctx, 0, 13.6, Math.PI / 2, count, pitch, 2.6);
  chipBody(ctx, 0, 0, 31.4, 27.6, 1.4);
  for (const s of p.stubs) clamp(ctx, s, s.slot === 1 && s.kind === 'input' ? 1.4 : 0.2);
  fillCircle(ctx, -12.6, 10.4, 1.1, 'rgba(233,231,222,0.6)');
  strokeCircle(ctx, 0, 0.4, 5.4, 'rgba(255,255,255,0.13)', 0.5);
  row.forEach((c, i) => (c.what === 'coil' ? toroid(ctx, c.x, c.z, c.r, 20, i) : can(ctx, c.x, c.z, c.r, Math.PI / 2 + i)));
  chipPart(ctx, 13.4, -18.6, 0, 3.1); chipPart(ctx, 18.4, -15.2 - (v ? 0.6 : 0), Math.PI / 2, 3.1, v ? 'res' : 'cap');
}

// ── Tesseract Factory: the monstrous processor ──────────────────────────────────────────────────

function processor(ctx: Ctx, p: PieceInfo, v: number): void {
  const RX = 23.6, RZ = 21.6, flip = v === 0 ? 1 : -1;
  const n = baseNet(p, i => (i === 0 || i === 3 ? 8.6 : 3.6));
  drawNet(ctx, n);
  // Chokes in a row at its foot, the cooling fins on the two free corners.
  for (let i = 0; i < 4; i++) { silkBox(ctx, -9.6 + i * 6.4, 24.9, 5.2, 5.2, 0.8); choke(ctx, -9.6 + i * 6.4, 24.9, 4.2); }
  // The socket: a steel frame round a field of pins.
  halo(ctx, 'rgba(0,0,0,0.8)', 1.8, () => { box(ctx, 0, 0, RX * 2, RZ * 2, 2.4); ctx.fillStyle = C.tinLo; ctx.fill(); });
  box(ctx, 0, 0, RX * 2, RZ * 2, 2.4); ctx.fillStyle = linear(ctx, -RX, -RZ, RX, RZ, [[0, '#8e949b'], [0.5, '#c3c8cd'], [1, '#8e949b']]); ctx.fill();
  box(ctx, 0, 0, RX * 2 - 0.9, RZ * 2 - 0.9, 2); ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 0.25; ctx.stroke();
  box(ctx, 0, 0, RX * 2 - 3.4, RZ * 2 - 3.4, 1.2); ctx.fillStyle = v === 0 ? '#1f2732' : '#2a2530'; ctx.fill();
  ctx.strokeStyle = '#0b0c0e'; ctx.lineWidth = 0.3; ctx.stroke();
  ctx.beginPath();
  const pitch = 1.34;
  for (let i = -16; i <= 16; i++) for (let j = -15; j <= 15; j++) {
    const x = i * pitch, z = j * pitch;
    if (Math.abs(x) > RX - 2.6 || Math.abs(z) > RZ - 2.6 || (Math.abs(x) < 16.4 && Math.abs(z) < 14.4)) continue;
    if (Math.abs(x) > RX - 5.2 && Math.abs(z) > RZ - 5.2) continue;
    ctx.moveTo(x + 0.36, z); ctx.arc(x, z, 0.36, 0, TAU);
  }
  ctx.fillStyle = C.gold; ctx.fill();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) screw(ctx, sx * (RX - 3.5), sz * (RZ - 3.5), 1.55, sx + sz);
  // The heat pipes come out from under the lid and run to the fins.
  const top = -16.6 * flip, bot = 19.6 * flip;
  heatPipe(ctx, [{ x: 8.4, z: -12 * flip }, { x: 8.4, z: top - 1.3 * flip }, { x: 22.6, z: top - 1.3 * flip }]);
  heatPipe(ctx, [{ x: 12.2, z: -12 * flip }, { x: 12.2, z: top + 1.5 * flip }, { x: 22.6, z: top + 1.5 * flip }]);
  heatPipe(ctx, [{ x: 10.6, z: 12 * flip }, { x: 10.6, z: bot - 0.6 * flip }, { x: 22, z: bot - 0.6 * flip }]);
  fins(ctx, 25.4, top, 7.6, 7.6, 0, 6);
  fins(ctx, 24.5, bot, 6.6, 6.4, 0, 5);
  for (const s of p.stubs) lane(ctx, s);
  // The lid: brushed nickel, with the cube inside the cube engraved in it.
  halo(ctx, 'rgba(0,0,0,0.85)', 1.3, () => { box(ctx, 0, 0, 31.8, 27.8, 2.6); ctx.fillStyle = '#9aa0a6'; ctx.fill(); });
  box(ctx, 0, 0, 31.8, 27.8, 2.6); ctx.fillStyle = linear(ctx, 0, -14, 0, 14, [[0, '#aeb4ba'], [0.5, '#d9dde0'], [1, '#aeb4ba']]); ctx.fill();
  ctx.save(); box(ctx, 0, 0, 31.8, 27.8, 2.6); ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 0.12; ctx.beginPath(); for (let z = -14; z < 14; z += 0.45) { ctx.moveTo(-16, z); ctx.lineTo(16, z + 0.1); } ctx.stroke();
  ctx.strokeStyle = 'rgba(70,78,86,0.4)'; ctx.lineWidth = 0.32; ctx.lineJoin = 'round';
  const ox = 12.4, oz = 10.4, ix = 5.6, iz = 4.6, sh = v === 0 ? 1.6 : -1.6;
  box(ctx, 0, 0, ox * 2, oz * 2, 0.6); ctx.stroke();
  box(ctx, sh, -sh * 0.6, ix * 2, iz * 2, 0.4); ctx.stroke();
  ctx.beginPath(); for (const sx of [-1, 1]) for (const sz of [-1, 1]) { ctx.moveTo(sx * ox, sz * oz); ctx.lineTo(sx * ix + sh, sz * iz - sh * 0.6); } ctx.stroke();
  ctx.restore();
  box(ctx, 0, 0, 31.8, 27.8, 2.6); ctx.strokeStyle = '#6f757c'; ctx.lineWidth = 0.3; ctx.stroke();
  box(ctx, 0, 0, 30.6, 26.6, 2.1); ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 0.22; ctx.stroke();
  for (const s of p.stubs) clamp(ctx, s, 0.3);
  // Rows of small capacitors on the frame's left, between the lanes, and one row at the top.
  for (let i = 0; i < 3; i++) chipPart(ctx, -18.6, (i - 1) * 2.5 - 3.4, 0, 2.4);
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
  if (p.kind === 'plateFact') plateChip(ctx, p, variant);
  else if (p.kind === 'sphereFact') sphereChip(ctx, p, variant);
  else if (p.kind === 'tesseractFact') processor(ctx, p, variant);
  else powerBank(ctx, p, variant);
  signs(ctx, p);
  void rng;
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
  if (num > 1) traces(ctx, [[{ x: term.x - 2.3, z: term.z + 2 }, { x: term.x - 2.3, z: -15.5 }, { x: -6.5, z: -15.5 }, { x: -17.4, z: -9.2 }], [{ x: term.x + 2.3, z: term.z + 2 }, { x: term.x + 2.3, z: -13.4 }, { x: -6, z: -13.4 }, { x: -16.4, z: -7.4 }]], 1.25);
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
