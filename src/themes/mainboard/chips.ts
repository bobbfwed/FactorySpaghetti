// Mainboard: the buildings (parts of rising size) and the mines (flat coils that feed the board).
//
// Every kind of building is one family: the same part on all three variants, so a player knows it at
// once, and the kinds differ in outline, mass and value: a Plate Factory is one plain black chip with
// rows of tin legs; a Sphere Factory two copper coils and two aluminium cans round a small chip; a
// Tesseract Factory a large pale processor package with its lid off; a Power Plant a coin cell
// between two rows of capacitors. The variants differ in small things only.

import { WAY_PITCH, alongWay, runOn, stackedSquares, wayMeets } from '../lib/flat';
import type { P2, PieceInfo } from '../lib/types';
import { TAU, UPGRADE_BLUE, at, between, box, fillCircle, halo, inputKinds, linear, radial, signSpots, strokeCircle, type Ctx, type Rng } from '../shared-mainboard/kit';
import { C, boltMark, can, chipBody, chipPart, choke, coinCell, fins, goldLanes, heatPipe, label, laneArrow, legs, materialMark, plusMark, screw, silkBox, spiral, terminal, toroid, traces } from './parts';
import { BUS, busToVias, corners, drawNet, net, onEdge, pigtails, type Net } from './routing';

// ── Shared by all buildings ─────────────────────────────────────────────────────────────────────

/** Arrows along a way, counted from the tile's edge (`edge` mm from the line's start), so that their rhythm runs on across a seam. */
function arrows(ctx: Ctx, pts: readonly P2[], edge: number, dir: 1 | -1, upTo = Infinity): void {
  for (let s = WAY_PITCH / 2; s <= upTo; s += WAY_PITCH) {
    const a = alongWay(pts, edge + s);
    if (!a) return;
    laneArrow(ctx, a.x, a.z, Math.atan2(a.tz * dir, a.tx * dir));
  }
}
/** The inputs and the output, `into` mm on past their ends. */
function lanes(ctx: Ctx, p: PieceInfo, into = 0.5): void {
  const ways = p.stubs.map(s => runOn(s.path, 4.2, into));
  goldLanes(ctx, ways);
  p.stubs.forEach((s, i) => arrows(ctx, ways[i]!, 4.2, s.kind === 'input' ? 1 : -1));
}
/** Broad tinned legs that clamp the lanes to a part: where each gets to it, turned the way it arrives; `out` mm before it. */
function clamps(ctx: Ctx, p: PieceInfo, inside: (x: number, z: number) => boolean, out = 0): void {
  for (const s of p.stubs) {
    const c = wayMeets(runOn(s.path, 0, 6), inside);
    at(ctx, c.x - c.tx * out, c.z - c.tz * out, Math.atan2(c.tz, c.tx), () => {
      halo(ctx, 'rgba(0,0,0,0.7)', 0.5, () => { box(ctx, 0, 0, 2.6, 7.6, 0.3); ctx.fillStyle = linear(ctx, -1.3, 0, 1.3, 0, [[0, C.tinLo], [0.3, C.tinHi], [0.6, C.tin], [1, C.tinLo]]); ctx.fill(); });
    });
  }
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
  // On a building the silkscreen is clear (on the open board it is kept faint): it gives the chip its mass.
  const silk = 'rgba(233,231,222,0.8)';
  ctx.strokeStyle = silk; ctx.lineWidth = 0.55; ctx.lineJoin = 'round';
  box(ctx, 0, 0, w, h, 1); ctx.stroke();
  ctx.fillStyle = silk;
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
  const cols = ['#55606e', '#59657a', '#4a5560', '#6a7480', '#3f4854', '#7a8794', '#465a66'];
  ctx.save();
  box(ctx, x, z, w, h, 0.2); ctx.fillStyle = heart ? '#dfe6ea' : '#2f3742'; ctx.fill(); ctx.clip();
  // Blocks of logic and memory, as a die shows under a glass.
  let cx = x - w / 2;
  while (cx < x + w / 2) {
    const bw = between(rng, w * 0.12, w * 0.3); let cz = z - h / 2;
    while (cz < z + h / 2) {
      const bh = between(rng, h * 0.12, h * 0.34);
      ctx.fillStyle = heart ? (rng() < 0.5 ? '#f3f6f8' : '#b9c4cc') : cols[Math.floor(rng() * cols.length)]!;
      ctx.fillRect(cx + 0.14, cz + 0.14, bw - 0.28, bh - 0.28);
      if (bw > 1.4 && bh > 1.2) { ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 0.12; ctx.beginPath(); for (let k = cz + 0.5; k < cz + bh - 0.3; k += 0.42) { ctx.moveTo(cx + 0.3, k); ctx.lineTo(cx + bw - 0.3, k); } ctx.stroke(); }
      cz += bh;
    }
    cx += bw;
  }
  ctx.restore();
  box(ctx, x, z, w, h, 0.2); ctx.strokeStyle = heart ? '#ffffff' : '#8a949e'; ctx.lineWidth = 0.22; ctx.stroke();
}
/** Bond wires from a die's rim out to pads on a box (hw x hh) or a circle (r). */
function bondWires(ctx: Ctx, x: number, z: number, dw: number, dh: number, out: { hw: number; hh: number } | { r: number }, n: number): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(206,214,222,0.8)'; ctx.lineWidth = 0.15; ctx.lineCap = 'round';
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
  ctx.fillStyle = '#e4e9ed';
  for (const q of ends) ctx.fillRect(q.x - 0.2, q.z - 0.2, 0.4, 0.4);
  ctx.restore();
}

function plateChip(ctx: Ctx, p: PieceInfo, v: number): void {
  const count = 9, pitch = 3.1, x0 = (-(count - 1) / 2) * pitch, hh = 11;
  const n = baseNet(p, i => (i === 0 || i === 3 ? 15.4 : 7));
  escapes(n, x0, pitch, count, -hh - 3.7, -1, x => Math.abs(x) < 5.4);
  escapes(n, x0, pitch, count, hh + 3.7, 1);
  drawNet(ctx, n);
  silkFrame(ctx, 34.6, hh * 2 + 12.4);
  lanes(ctx, p);
  // One plain black chip: two rows of tin legs, a notch at one end.
  legs(ctx, 0, -hh, -Math.PI / 2, count, pitch, 3.1);
  legs(ctx, 0, hh, Math.PI / 2, count, pitch, 3.1);
  chipBody(ctx, 0, 0, 31.4, hh * 2, 1);
  ctx.beginPath(); ctx.arc(-15.7, 0, 2.4, -Math.PI / 2, Math.PI / 2); ctx.fillStyle = '#1c1d20'; ctx.fill();
  fillCircle(ctx, -12.2, 7.6, 1, 'rgba(233,231,222,0.6)');
  // Printed and moulded marks on the lid (no words): what differs from one chip to the next.
  ctx.fillStyle = 'rgba(233,231,222,0.42)';
  if (v === 0) for (let i = 0; i < 3; i++) ctx.fillRect(-13.4, -7.6 + i * 2, 4.4 - i * 0.9, 0.7);
  else if (v === 1) for (let i = 0; i < 2; i++) ctx.fillRect(8.6, 5.4 + i * 2, 4.6, 0.7);
  else for (let i = 0; i < 4; i++) ctx.fillRect(-13.4 + i * 1.5, -7.8, 0.8, 2.6);
  for (const x of v === 1 ? [-11.4] : v === 2 ? [11.6] : [12, -11.4]) { fillCircle(ctx, x, v === 0 && x > 0 ? 6.6 : -6.4, 1.5, 'rgba(0,0,0,0.22)'); strokeCircle(ctx, x, v === 0 && x > 0 ? 6.6 : -6.4, 1.5, 'rgba(255,255,255,0.1)', 0.2); }
  if (v === 0) { chipPart(ctx, -27.4, -13.6, Math.PI / 2, 3.2); chipPart(ctx, 21, 18.4, 0, 3.2, 'res'); }
  else if (v === 1) { chipPart(ctx, 27.2, -14.2, Math.PI / 2, 3.2); chipPart(ctx, -20.6, 18.6, 0, 3.2, 'res'); }
  else { chipPart(ctx, -27.4, -13.8, Math.PI / 2, 3.2, 'res'); chipPart(ctx, 27.2, -14.2, Math.PI / 2, 3.2); }
  clamps(ctx, p, x => Math.abs(x) < 15.7);
}

// ── Sphere Factory: two coils and two cans round a small chip ────────────────────────────────────

function sphereChip(ctx: Ctx, p: PieceInfo, v: number): void {
  const n = baseNet(p, i => (i === 0 || i === 3 ? 12.5 : i === 1 || i === 2 ? 4.4 : 6.4));
  type Mass = { x: number; z: number; r: number; what: 'coil' | 'can' };
  // The same four round masses on every variant; on the second the coils and the cans change corners.
  const a: Mass['what'] = v === 1 ? 'can' : 'coil', b: Mass['what'] = v === 1 ? 'coil' : 'can';
  const masses: Mass[] = [{ x: -12.6, z: -12, r: 8, what: a }, { x: 12.6, z: -12, r: 8, what: b }, { x: 12.6, z: 12.2, r: 8, what: a }, { x: -12.6, z: 12.2, r: 8, what: b }];
  // Broad lanes under the mask join the masses into one.
  n.lines.push([...masses.map(m => ({ x: m.x, z: m.z })), { x: masses[0]!.x, z: masses[0]!.z }]);
  drawNet(ctx, n);
  traces(ctx, [[...masses, masses[0]!].map(m => ({ x: m.x, z: m.z }))], 2.6);
  // One round island under all of them, ringed in silkscreen: the works reads as one round thing.
  fillCircle(ctx, 0, 0.1, 21.4, 'rgba(255,255,255,0.05)'); strokeCircle(ctx, 0, 0.1, 21.4, 'rgba(233,231,222,0.8)', 0.6);
  lanes(ctx, p);
  clamps(ctx, p, (x, z) => masses.some(m => Math.hypot(x - m.x, z - m.z) < m.r), 0.4);
  masses.forEach((m, i) => (m.what === 'coil' ? toroid(ctx, m.x, m.z, m.r, v === 2 ? 20 : 24, i) : can(ctx, m.x, m.z, m.r, Math.atan2(m.z, m.x) + (v === 2 ? Math.PI / 2 : 0))));
  // The chip sits in the middle of them, a round mark etched in its lid.
  legs(ctx, 0, -5.6, -Math.PI / 2, 5, 2.2, 1.6); legs(ctx, 0, 5.6, Math.PI / 2, 5, 2.2, 1.6); legs(ctx, -6.6, 0, Math.PI, 4, 2.2, 1.6); legs(ctx, 6.6, 0, 0, 4, 2.2, 1.6);
  chipBody(ctx, 0, 0, 13.2, 11.2, 0.8);
  strokeCircle(ctx, 0, 0, 3.1, 'rgba(233,231,222,0.45)', 0.4); fillCircle(ctx, -4.6, 3.6, 0.6, 'rgba(233,231,222,0.6)');
  if (v === 0) { chipPart(ctx, 21.6, 19.4, 0, 3.1); chipPart(ctx, 0, 20.8, 0, 3.1, 'res'); }
  else if (v === 1) { chipPart(ctx, 21.6, 19.4, 0, 3.1, 'res'); chipPart(ctx, 0, -14.2, 0, 3); }
  else { chipPart(ctx, 0, 20.8, 0, 3.1); chipPart(ctx, 21.6, -19.6, 0, 3.1, 'res'); }
}

// ── Tesseract Factory: the monstrous processor, its lid off ─────────────────────────────────────

/** A stick of memory: a slim board with a row of chips. */
function memory(ctx: Ctx, x: number, z: number, turn: number, len = 10.6): void {
  at(ctx, x, z, turn, () => {
    halo(ctx, 'rgba(0,0,0,0.75)', 0.7, () => { box(ctx, 0, 0, len, 3, 0.3); ctx.fillStyle = '#26323c'; ctx.fill(); });
    box(ctx, 0, 0, len, 3, 0.3); ctx.fillStyle = linear(ctx, 0, -1.5, 0, 1.5, [[0, '#3c4a55'], [1, '#2a3640']]); ctx.fill();
    ctx.fillStyle = C.tinDull; ctx.fillRect(-len / 2 + 0.4, 1, len - 0.8, 0.42);
    const k = Math.floor((len - 1) / 2.3);
    for (let i = 0; i < k; i++) { const cx = (i - (k - 1) / 2) * 2.3; box(ctx, cx, -0.35, 1.8, 1.5, 0.15); ctx.fillStyle = '#0e0f12'; ctx.fill(); ctx.strokeStyle = 'rgba(190,196,204,0.5)'; ctx.lineWidth = 0.12; ctx.stroke(); }
  });
}

function processor(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const flip = v === 1 ? -1 : 1;
  const n = baseNet(p, i => (i === 0 || i === 3 ? 8.6 : 3.6));
  drawNet(ctx, n);
  // Chokes in a row at its foot.
  for (let i = 0; i < (v === 2 ? 3 : 4); i++) { const x = (v === 2 ? -6.4 : -9.6) + i * 6.4; silkBox(ctx, x, 25.2, 5, 5, 0.8); choke(ctx, x, 25.2, 4); }
  // The carrier board under everything: a board on the board.
  const RX = 24.2, RZ = 21.8;
  const carrier = (g = 0): void => box(ctx, 0, 0, (RX - g) * 2, (RZ - g) * 2, 2.6);
  halo(ctx, 'rgba(0,0,0,0.85)', 1.8, () => { carrier(); ctx.fillStyle = '#27333d'; ctx.fill(); });
  carrier(); ctx.fillStyle = radial(ctx, 0, 0, 6, 28, [[0, '#3a4853'], [1, '#2a3640']]); ctx.fill();
  ctx.save(); carrier(); ctx.clip();
  // Its own fine lanes, fanning out from the socket.
  ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 0.2; ctx.beginPath();
  for (let i = 0; i < 64; i++) { const a = (i * TAU) / 64, r0 = 17.5, r1 = 24 + (i % 3) * 1.2, k = Math.sign(Math.cos(a * 2)) * 0.12; ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0 * 0.9); ctx.lineTo(Math.cos(a + k * 0.5) * (r0 + 3), Math.sin(a + k * 0.5) * (r0 + 3) * 0.9); ctx.lineTo(Math.cos(a + k) * r1, Math.sin(a + k) * r1 * 0.9); }
  ctx.stroke(); ctx.restore();
  carrier(0.5); ctx.strokeStyle = 'rgba(206,214,220,0.4)'; ctx.lineWidth = 0.3; ctx.stroke();
  carrier(); ctx.strokeStyle = '#0b0f14'; ctx.lineWidth = 0.4; ctx.stroke();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) screw(ctx, sx * (RX - 2.6), sz * (RZ - 2.6), 1.35, sx + sz);
  // Heat pipes run out to the fins on the two free corners.
  const top = -16.6 * flip, bot = 19.6 * flip;
  heatPipe(ctx, [{ x: 16, z: -9.5 * flip }, { x: 19.4, z: top - 1.3 * flip }, { x: 22.6, z: top - 1.3 * flip }]);
  heatPipe(ctx, [{ x: 16, z: -6 * flip }, { x: 20.6, z: top + 1.5 * flip }, { x: 22.6, z: top + 1.5 * flip }]);
  heatPipe(ctx, [{ x: 16, z: 10.5 * flip }, { x: 19.2, z: bot - 0.6 * flip }, { x: 22, z: bot - 0.6 * flip }]);
  fins(ctx, 25.4, top, 7.6, 7.6, 0, 6);
  fins(ctx, 24.5, bot, 6.6, 6.4, 0, 5);
  lanes(ctx, p, 0);
  clamps(ctx, p, (x, z) => Math.abs(x) < 17.5 && Math.abs(z) < 15.6, 0.5);
  // Sticks of memory stand above and below the socket.
  for (const sx of [-1, 1]) for (const sz of v === 2 ? [-1] : [-1, 1]) memory(ctx, sx * 7.6, sz * 18.9, 0, 11.4);
  // The package: a pale frame with a ring of pads round an open well.
  const pack = (r: number): void => box(ctx, 0, 0, r * 2.24, r * 2, 1.2);
  halo(ctx, 'rgba(0,0,0,0.8)', 1.2, () => { pack(15.6); ctx.fillStyle = '#8f979e'; ctx.fill(); });
  pack(15.6); ctx.fillStyle = linear(ctx, -17, -15, 17, 15, [[0, '#c9ced3'], [0.5, '#a3abb2'], [1, '#c9ced3']]); ctx.fill(); ctx.strokeStyle = '#2c3237'; ctx.lineWidth = 0.35; ctx.stroke();
  ctx.fillStyle = '#6b737a'; ctx.beginPath();
  for (let i = 0; i < 72; i++) { const a = (i * TAU) / 72, k = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))), x = Math.cos(a) * 14.4 * k * 1.12, z = Math.sin(a) * 14.4 * k; ctx.moveTo(x + 0.34, z); ctx.arc(x, z, 0.34, 0, TAU); }
  ctx.fill();
  // The well, the bond wires, and the die: a city of blocks with a brighter square at its heart.
  box(ctx, 0, 0, 27.2, 23.6, 1); ctx.fillStyle = radial(ctx, 0, 0, 4, 15, [[0, '#15181c'], [1, '#07080a']]); ctx.fill(); ctx.strokeStyle = '#4a5158'; ctx.lineWidth = 0.3; ctx.stroke();
  const dw = 20.6, dh = 17.2;
  bondWires(ctx, 0, 0, dw, dh, { hw: 12.9, hh: 11.1 }, 76);
  halo(ctx, 'rgba(0,0,0,0.9)', 0.9, () => { box(ctx, 0, 0, dw, dh, 0.2); ctx.fillStyle = '#2f3742'; ctx.fill(); });
  die(ctx, 0, 0, dw, dh, rng);
  // The cube within the cube: the inner die, joined to the outer by its corners.
  const ix = dw * 0.2, iz = dh * 0.2, sx = dw * 0.06, sz = -dh * 0.06;
  ctx.strokeStyle = 'rgba(232,238,243,0.85)'; ctx.lineWidth = 0.3; ctx.beginPath();
  for (const a of [-1, 1]) for (const b of [-1, 1]) { ctx.moveTo(a * (dw / 2 - 0.3), b * (dh / 2 - 0.3)); ctx.lineTo(a * ix + sx, b * iz + sz); }
  ctx.stroke();
  halo(ctx, 'rgba(214,236,255,0.6)', 1.2, () => { box(ctx, sx, sz, ix * 2, iz * 2, 0.2); ctx.fillStyle = '#dfe6ea'; ctx.fill(); });
  die(ctx, sx, sz, ix * 2, iz * 2, rng, true);
  // Small capacitors on the package.
  for (const [x, z] of [[1, -1], [-1, -1], [1, 1], [-1, 1]] as const) chipPart(ctx, x * 15.9, z * 12.6, Math.PI / 2, 2.3);
}

// ── Power Plant: a coin cell and its bank of capacitors ─────────────────────────────────────────

function powerBank(ctx: Ctx, p: PieceInfo, v: number): void {
  const n = baseNet(p, i => (i === 0 ? 13 : i === 3 ? 11 : 4));
  const rows: P2[][] = [-20.6, 20.6].map(z => [-11.6, 0, 11.6].map(x => ({ x, z })));
  // The bank is wired in a chain, and to the cell.
  n.lines.push(...rows);
  for (const row of rows) for (const c of [row[0]!, row[2]!]) { const l = Math.hypot(c.x, c.z); n.lines.push([c, { x: (c.x / l) * 14, z: (c.z / l) * 14 }]); }
  drawNet(ctx, n);
  // On two of the variants one capacitor gives its place to a choke.
  const other = v === 1 ? rows[1]![2]! : v === 2 ? rows[0]![0]! : null, caps = rows.flat().filter(c => c !== other);
  for (const c of caps) strokeCircle(ctx, c.x, c.z, 5.9, C.silkFaint, 0.24);
  lanes(ctx, p, 2.5);
  coinCell(ctx, 0, 0, 13.2);
  clamps(ctx, p, (x, z) => Math.hypot(x, z) < 17);
  caps.forEach((c, i) => can(ctx, c.x, c.z, 5.2, Math.atan2(c.z, c.x) + (i % 2 ? 0.2 : -0.2)));
  if (other) { silkBox(ctx, other.x, other.z, 9.6, 9.6, 1); choke(ctx, other.x, other.z, 8); }
  // Makes power: the bolt with a plus.
  label(ctx, 25.6, -3.2, 14, 14, 2.2);
  boltMark(ctx, 24.5, -2.6, 10.6); plusMark(ctx, 29, -6.6, 4);
  // A small regulator on the free side.
  chipPart(ctx, 26.4, v === 2 ? 12.6 : 10.8, 0, 3.2, 'res'); if (v !== 2) chipPart(ctx, 26.4, 14.4, 0, 3.2);
}

export function drawBuilding(ctx: Ctx, p: PieceInfo, variant: number, rng: Rng): void {
  const v = variant % 3;
  if (p.kind === 'plateFact') plateChip(ctx, p, v);
  else if (p.kind === 'sphereFact') sphereChip(ctx, p, v);
  else if (p.kind === 'tesseractFact') processor(ctx, p, v, rng);
  else powerBank(ctx, p, v);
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
  for (const s of p.mineSlots) { strokeCircle(ctx, s.x, s.z, 12.2, C.silkFaint, 0.26); }
  const term: P2 = num === 1 ? { x: 44.5, z: -23 } : { x: 31, z: -24.5 };
  // Two broad lanes carry the power from the terminal to the coil.
  if (num > 1) traces(ctx, [[{ x: term.x - 2.3, z: term.z + 2 }, { x: term.x - 2.3, z: -15.5 }, { x: -6.5, z: -15.5 }, { x: -19.6, z: -8 }], [{ x: term.x + 2.3, z: term.z + 2 }, { x: term.x + 2.3, z: -13.4 }, { x: -6, z: -13.4 }, { x: -18.9, z: -6 }]], 1.25);
  terminal(ctx, term.x, term.z, 0, num);
  if (num > 1) {
    // Smoothing capacitors: as many as the mine's number.
    for (let i = 0; i < num; i++) { const x = 34.4 + (i - (num - 1) / 2) * 9.6; strokeCircle(ctx, x, 24.4, 4.7, C.silkFaint, 0.24); can(ctx, x, 24.4, 3.9, Math.PI / 2); }
    chipPart(ctx, 57.4, 13.6, -Math.PI / 3, 3.2, 'res');
  }
  // The gold lanes from the coil to every exit.
  const ways = p.tracks.map(t => runOn(t.points, 0, 4.2).reverse());
  goldLanes(ctx, ways);
  for (const w of ways) arrows(ctx, w.filter(q => Math.hypot(q.x - c.x, q.z - c.z) > 19), 4.2, -1);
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
