// Floating World: the buildings, seen from straight above, and the terraced mountain pits.
//
// Every building is a finished picture right across its middle (a Control Module is laid on its
// roofs), and the kinds differ in outline and mass: a small mill house with one great wheel; a long
// hall with a row of wheels and storehouses; a castle that fills the piece with tier on tier of
// roofs inside a moat; a round shrine court ringed with thunder drums.

import { stackedSquares } from '../../lib/flat';
import type { P2, PieceInfo, Stub } from '../../lib/types';
import { POWER, TAU, UPGRADE_BLUE, along, at, beltPorts, between, blob, box, edgePoint, fillCircle, inputKinds, line, linear, radial, rgba, signSpots, strokeCircle, stubAngle, type Ctx, type Rng } from '../_shared-B/kit';
import { K, boltSeal, cartouche, cherry, drum, goldCloud, keyLine, materialSeal, mist, outline, pine, plusSeal, pool, rocks, roof, smooth, storehouse, terraces, torii, water, wheel } from './ink';
import { RIVER, mouth, paperGrain, quietNear, riverEnd } from './rivers';

const THATCH = { color: '#a98a52', light: '#d6bb7c', tiles: 0.62, eave: 'rgba(90,56,38,0.5)' } as const;

// ── Shared ──────────────────────────────────────────────────────────────────────────────────────

function arrowMark(ctx: Ctx, x: number, z: number, turn: number, w = 6.6): void {
  at(ctx, x, z, turn, () => {
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-w * 0.2, -w * 0.3); ctx.lineTo(w * 0.16, 0); ctx.lineTo(-w * 0.2, w * 0.3);
    ctx.strokeStyle = rgba(K.paperLight, 0.92); ctx.lineWidth = w * 0.32; ctx.stroke();
    ctx.strokeStyle = K.indigo; ctx.lineWidth = w * 0.18; ctx.stroke();
  });
}
function arrows(ctx: Ctx, s: Stub, at2: readonly number[] = [0.27, 0.6]): void {
  const turn = stubAngle(s) + (s.kind === 'input' ? 0 : Math.PI);
  for (const k of at2) { const c = along(s, s.length * k); arrowMark(ctx, c.x, c.z, turn); }
}
/** An input or output: a canal from the edge towards the building, the way the water runs marked on it. */
function canal(ctx: Ctx, p: PieceInfo, s: Stub, rng: Rng, into = 1): void {
  water(ctx, smooth([along(s, -6.4), along(s, s.length + into)]), 6.6, rng, { quiet: quietNear(p), marks: false });
}
/** A river from the middle of an edge to a place inside. */
function riverTo(ctx: Ctx, p: PieceInfo, edge: number, knots: readonly P2[], rng: Rng, w = RIVER): void {
  water(ctx, smooth([...mouth(p.edges[edge]!), ...knots]), w, rng, { quiet: quietNear(p) });
}
/** A sluice gate across a canal: timber posts and a beam. */
function sluice(ctx: Ctx, s: Stub, d: number): void {
  const c = along(s, d);
  at(ctx, c.x, c.z, stubAngle(s), () => {
    ctx.beginPath(); ctx.rect(-0.8, -4.3, 1.6, 8.6); ctx.fillStyle = K.wood; ctx.fill(); outline(ctx, 0.28);
    for (const k of [-4.1, 4.1]) { ctx.beginPath(); ctx.rect(-1.2, k - 0.8, 2.4, 1.6); ctx.fillStyle = K.woodDark; ctx.fill(); outline(ctx, 0.22); }
  });
}

function signs(ctx: Ctx, p: PieceInfo): void {
  const sp = signSpots(p), ins = inputKinds(p);
  if (ins.length === 1) { cartouche(ctx, sp.inputs.x, sp.inputs.z, 11, 11, 1.4); materialSeal(ctx, ins[0]!, sp.inputs.x, sp.inputs.z + 0.3, 8); }
  else if (ins.length === 2) {
    cartouche(ctx, sp.inputs.x, sp.inputs.z, 9.6, 15.8, 1.4);
    materialSeal(ctx, ins[0]!, sp.inputs.x, sp.inputs.z - 3.5, 6.4); materialSeal(ctx, ins[1]!, sp.inputs.x, sp.inputs.z + 3.7, 6.6);
  } else if (ins.length >= 3) {
    const x = -25.3, z = sp.inputs.z - 0.3;
    cartouche(ctx, x, z, 14.4, 14.8, 1.4);
    materialSeal(ctx, ins[0]!, x - 3.3, z - 3.2, 5.8); materialSeal(ctx, ins[1]!, x + 3.3, z - 3.5, 5.9); materialSeal(ctx, ins[2]!, x, z + 3.5, 5.9);
  }
  if (p.recipe) { cartouche(ctx, sp.product.x, sp.product.z, 11.6, 11.6, 1.4); materialSeal(ctx, p.recipe.product, sp.product.x, sp.product.z, p.recipe.product === 'tesseract' ? 9.4 : 8.3); }
  if (p.power > 0) {
    const step = 5.5, w = p.power * step + 3.2;
    cartouche(ctx, sp.power.x, sp.power.z, w, 8.8, 1.2);
    for (let i = 0; i < p.power; i++) boltSeal(ctx, sp.power.x + (i - (p.power - 1) / 2) * step, sp.power.z, 6.6);
  }
}

/** A house under one roof: plaster walls showing as a rim, then the roof. */
function house(ctx: Ctx, x: number, z: number, w: number, h: number, o: Parameters<typeof roof>[5] = {}, wall: string = K.plaster): void {
  ctx.beginPath(); ctx.rect(x - w / 2 - 0.9, z - h / 2 - 0.9, w + 1.8, h + 1.8); ctx.fillStyle = wall; ctx.fill(); outline(ctx, 0.34);
  roof(ctx, x, z, w, h, o);
}

// ── Plate Factory: a mill house with one great wheel ────────────────────────────────────────────

function mill(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const e = p.edges, input = p.stubs.find(s => s.kind === 'input')!, output = p.stubs.find(s => s.kind === 'output')!;
  for (const i of [1, 2, 4, 5]) riverEnd(ctx, p, e[i]!, 9.5, rng, { dress: (i + v) % 2 ? 'rocks' : 'reeds' });
  riverTo(ctx, p, 3, [{ x: -27, z: 4.6 }, { x: -22.5, z: 8.2 }], rng); riverTo(ctx, p, 0, [{ x: 27, z: 4.6 }, { x: 22.5, z: 8.2 }], rng);
  // One canal right through: in on the left, under the wheel, out on the right.
  water(ctx, smooth([along(input, -6.4), along(output, -6.4)]), 6.6, rng, { quiet: quietNear(p), marks: false });
  arrows(ctx, input); arrows(ctx, output);
  if (v === 0) {
    terraces(ctx, 19.5, -21, 6, 0.6, rng);
    keyLine(ctx, [{ x: 0, z: 1 }, { x: 0, z: 6 }, { x: 0, z: 11.4 }], 1.5, K.woodDark, 0.1);
    house(ctx, 0, -5, 27, 16.4);
    // Three bays in its ridge: where the modules go.
    for (const k of [-7, 0, 7]) { ctx.beginPath(); ctx.rect(k - 1.5, -6, 3, 2); ctx.fillStyle = K.gold; ctx.fill(); outline(ctx, 0.2); }
    wheel(ctx, 0, 11.6, 7.5, 0.2);
    pine(ctx, -27.4, -13.6, 8, -0.3, rng); mist(ctx, 2, 24.4, 15, 0, 2);
  } else {
    // A thatched mill, the wheel at its gable end, sheaves drying beside it.
    keyLine(ctx, [{ x: -5, z: -2 }, { x: -1, z: 5 }, { x: 4.6, z: 11 }], 1.4, K.woodDark, 0.1);
    house(ctx, -5.5, -5.6, 19, 15.6, THATCH, '#d9c7a0');
    house(ctx, 9.4, -3.4, 9.6, 11.6, { ...THATCH, color: '#96784a' }, '#d9c7a0');
    ctx.strokeStyle = rgba(K.woodDark, 0.55); ctx.lineWidth = 0.18; ctx.beginPath(); for (let i = 0; i < 46; i++) { const x = between(rng, -14.5, 3.5), z = between(rng, -12.6, 1.6); ctx.moveTo(x, z); ctx.lineTo(x + between(rng, -0.3, 0.3), z + 1.3); } ctx.stroke();
    wheel(ctx, 4.8, 11.2, 6.7, 0.5);
    for (let i = 0; i < 5; i++) { const x = -12 + i * 3.1, z = 21.4 + (i % 2) * 0.8; ctx.beginPath(); ctx.moveTo(x, z - 2.2); ctx.lineTo(x + 1.3, z + 1.6); ctx.lineTo(x - 1.3, z + 1.6); ctx.closePath(); ctx.fillStyle = K.straw; ctx.fill(); outline(ctx, 0.22); keyLine(ctx, [{ x: x - 0.9, z: z + 0.2 }, { x, z: z + 0.1 }, { x: x + 0.9, z: z + 0.2 }], 0.3, K.woodDark, 0.2); }
    pine(ctx, 27.6, -14, 7.6, 0.4, rng); cherry(ctx, 19.5, 21, 7, 0.2, rng);
  }
  sluice(ctx, input, 10.4); sluice(ctx, output, 10.4);
}

// ── Sphere Factory: a long hall with a row of wheels and its storehouses ────────────────────────

function greatMill(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const e = p.edges, ins = p.stubs.filter(s => s.kind === 'input'), output = p.stubs.find(s => s.kind === 'output')!;
  for (const i of [1, 2]) riverEnd(ctx, p, e[i]!, 9, rng, { dress: i === 1 ? 'reeds' : 'rocks' });
  riverEnd(ctx, p, e[5]!, 7.5, rng, { sway: 1.5 });
  riverTo(ctx, p, 4, [{ x: -14.6, z: -25 }, { x: -17, z: -19.5 }], rng);
  riverTo(ctx, p, 3, [{ x: -27, z: 4.6 }, { x: -22.5, z: 8.2 }], rng); riverTo(ctx, p, 0, [{ x: 27, z: 4.6 }, { x: 22.5, z: 8.2 }], rng);
  water(ctx, smooth([along(ins[0]!, -6.4), along(output, -6.4)]), 6.6, rng, { quiet: quietNear(p), marks: false });
  canal(ctx, p, ins[1]!, rng, 2);
  for (const s of p.stubs) arrows(ctx, s);
  if (v === 0) {
    // Three wheels on one shaft under a long tiled hall; a storehouse behind, a granary in front.
    keyLine(ctx, [{ x: -15, z: 10.4 }, { x: 0, z: 10.4 }, { x: 15, z: 10.4 }], 1.3, K.woodDark, 0);
    ctx.beginPath(); ctx.rect(12.6, -17, 3.2, 4); ctx.fillStyle = K.wood; ctx.fill(); outline(ctx, 0.28);
    storehouse(ctx, 14.8, -20, 9, 6.6);
    house(ctx, 0, -6.4, 35, 13.4);
    house(ctx, -8.5, -1, 11, 13, {}, K.plaster);
    for (const k of [-10, 0, 10]) { ctx.beginPath(); ctx.arc(k + 3, -6.4, 1.3, 0, TAU); ctx.fillStyle = K.gold; ctx.fill(); outline(ctx, 0.2); }
    for (const [x, r] of [[-9.8, 4.9], [0.4, 4.9], [10.6, 4.9]] as const) wheel(ctx, x, 10.6, r, x * 0.1);
    storehouse(ctx, 19.6, 20, 7.6, 6.2);
    pine(ctx, -18, 21.5, 7.4, -0.2, rng); mist(ctx, 1, 23.6, 14, 0, 2);
  } else {
    // Two great wheels either side of a thatched hall set end-on, tiled wings, a watch tower.
    keyLine(ctx, [{ x: -13, z: 10.4 }, { x: 0, z: 10.4 }, { x: 13, z: 10.4 }], 1.3, K.woodDark, 0);
    house(ctx, -11.4, -7.6, 12, 12.4);
    house(ctx, 11.6, -7.6, 12, 12.4);
    house(ctx, 0, -3.6, 14.6, 25, THATCH, '#d9c7a0');
    for (const k of [-9, -3, 3]) { ctx.beginPath(); ctx.arc(0, k, 1.3, 0, TAU); ctx.fillStyle = K.gold; ctx.fill(); outline(ctx, 0.2); }
    wheel(ctx, -12.4, 10.6, 6.2, 0.1); wheel(ctx, 12.6, 10.6, 6.2, 0.6);
    house(ctx, 16.4, -20.4, 5.6, 5.6, { tiles: 0.8 });
    storehouse(ctx, 19.6, 20, 7.6, 6.2);
    cherry(ctx, 3, 23.5, 7, 0.1, rng); pine(ctx, -12.5, 22.6, 6.6, -0.2, rng);
  }
  sluice(ctx, ins[0]!, 10.2); sluice(ctx, output, 10.2); sluice(ctx, ins[1]!, 9.4);
}

// ── Tesseract Factory: the castle workshop, tier on tier ────────────────────────────────────────

/** A rectangle with its corners cut where the hexagon would cut them, as a closed line. */
function cutBox(hw: number, hh: number, reach: number): P2[] {
  const xa = Math.min(hw, (reach - 0.866 * hh) / 0.5), zb = Math.min(hh, (reach - 0.5 * hw) / 0.866);
  return [{ x: -xa, z: -hh }, { x: xa, z: -hh }, { x: hw, z: -zb }, { x: hw, z: zb }, { x: xa, z: hh }, { x: -xa, z: hh }, { x: -hw, z: zb }, { x: -hw, z: -zb }];
}

interface Tiles { readonly dark: string; readonly light: string }
/** One tier of roof round a tower: four slopes from the eave in to the wall. */
function skirt(ctx: Ctx, hw: number, hh: number, depth: number, t: Tiles): void {
  const O: P2[] = [{ x: -hw, z: -hh }, { x: hw, z: -hh }, { x: hw, z: hh }, { x: -hw, z: hh }], I: P2[] = O.map(q => ({ x: q.x - Math.sign(q.x) * depth, z: q.z - Math.sign(q.z) * depth }));
  for (let f = 0; f < 4; f++) {
    const a = O[f]!, b = O[(f + 1) % 4]!, c = I[(f + 1) % 4]!, d = I[f]!, horiz = f % 2 === 0, sign = f === 0 || f === 3 ? -1 : 1;
    ctx.save();
    line(ctx, [a, b, c, d], true); ctx.clip();
    ctx.fillStyle = horiz ? linear(ctx, 0, sign * hh, 0, sign * (hh - depth), [[0, t.dark], [1, t.light]]) : linear(ctx, sign * hw, 0, sign * (hw - depth), 0, [[0, t.dark], [1, t.light]]);
    ctx.fillRect(-hw - 1, -hh - 1, hw * 2 + 2, hh * 2 + 2);
    ctx.strokeStyle = rgba(K.paperLight, 0.3); ctx.lineWidth = 0.17; ctx.beginPath();
    for (let k = -Math.max(hw, hh); k <= Math.max(hw, hh); k += 1.1) { if (horiz) { ctx.moveTo(k, -hh); ctx.lineTo(k, hh); } else { ctx.moveTo(-hw, k); ctx.lineTo(hw, k); } }
    ctx.stroke();
    ctx.restore();
  }
  line(ctx, O, true); outline(ctx, 0.4);
  line(ctx, I, true); outline(ctx, 0.28);
  for (let f = 0; f < 4; f++) keyLine(ctx, [O[f]!, { x: (O[f]!.x + I[f]!.x) / 2, z: (O[f]!.z + I[f]!.z) / 2 }, I[f]!], 0.62, K.ink, 0.2);
}
/** A small gable set into a tier, pointing outwards from (x, z) along `turn`. */
function gable(ctx: Ctx, x: number, z: number, turn: number, s: number, t: Tiles): void {
  at(ctx, x, z, turn, () => {
    ctx.beginPath(); ctx.moveTo(-0.3, -s); ctx.lineTo(s * 1.1, 0); ctx.lineTo(-0.3, s); ctx.closePath();
    ctx.fillStyle = linear(ctx, 0, -s, 0, s, [[0, t.light], [0.5, t.dark], [1, t.light]]); ctx.fill(); outline(ctx, 0.3);
    keyLine(ctx, [{ x: -0.3, z: 0 }, { x: s * 0.5, z: 0 }, { x: s * 1.1, z: 0 }], 0.5, K.ink, 0.2);
    fillCircle(ctx, s * 1.1, 0, 0.5, K.gold); strokeCircle(ctx, s * 1.1, 0, 0.5, K.ink, 0.16);
  });
}

function castle(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const e = p.edges, white = v === 0;
  const tiles: Tiles = white ? { dark: K.roof, light: K.roofLight } : { dark: '#4f635a', light: '#87998c' }, wall = white ? K.plaster : '#3b3330';
  const roofOf = { color: tiles.dark, light: tiles.light } as const;
  // The moat, fed by all six rivers.
  const moat = cutBox(26.6, 24.1, 29.7);
  for (let i = 0; i < 6; i++) riverTo(ctx, p, i, [edgePoint(e[i]!, 0, i === 0 || i === 3 ? 7 : 6.5)], rng);
  water(ctx, [...moat, moat[0]!, moat[1]!], 3.4, rng, { quiet: quietNear(p) });
  // The stone base, its corners cut, and the masonry.
  const base = cutBox(23.2, 21, 27.9);
  line(ctx, base, true); ctx.fillStyle = linear(ctx, 0, -21, 0, 21, [[0, '#bdbcb1'], [0.5, '#a5a59c'], [1, '#bdbcb1']]); ctx.fill();
  ctx.save(); line(ctx, base, true); ctx.clip();
  ctx.strokeStyle = rgba(K.ink, 0.5); ctx.lineWidth = 0.16; ctx.beginPath();
  for (let i = 0; i < 170; i++) { const x = between(rng, -23, 23), z = between(rng, -21, 21); if (Math.abs(x) < 20.8 && Math.abs(z) < 18.8) continue; const a = rng() * TAU; ctx.moveTo(x, z); ctx.lineTo(x + Math.cos(a) * 0.9, z + Math.sin(a) * 0.9); }
  ctx.stroke(); ctx.restore();
  line(ctx, base, true); outline(ctx, 0.42);
  // The canals run in through water gates in the wall.
  for (const s of p.stubs) { canal(ctx, p, s, rng, -6.4); arrows(ctx, s, [0.24, 0.5]); }
  // A bridge over the moat at the front.
  const bz = white ? 23.6 : -23.6;
  ctx.beginPath(); ctx.rect(-2.3, bz - 3.2, 4.6, 6.4); ctx.fillStyle = K.ochre; ctx.fill(); outline(ctx, 0.26);
  ctx.strokeStyle = rgba(K.woodDark, 0.7); ctx.lineWidth = 0.16; ctx.beginPath(); for (let z = -2.6; z < 3; z += 0.8) { ctx.moveTo(-2.3, bz + z); ctx.lineTo(2.3, bz + z); } ctx.stroke();
  for (const s of [-1, 1]) keyLine(ctx, [{ x: s * 2.4, z: bz - 3.5 }, { x: s * 2.6, z: bz }, { x: s * 2.4, z: bz + 3.5 }], 0.75, K.vermilion, 0.1);
  // Turrets on the free corners, gate houses over the canals.
  for (const sz of [-1, 1]) { ctx.beginPath(); ctx.rect(20.1 - 3, sz * 18.1 - 3, 6, 6); ctx.fillStyle = wall; ctx.fill(); outline(ctx, 0.3); roof(ctx, 20.1, sz * 18.1, 5.2, 5.2, { ...roofOf, tiles: 0.8 }); }
  for (const s of p.stubs) { const c = along(s, s.kind === 'output' || s.slot === 0 ? 9.6 : 7.6); at(ctx, c.x, c.z, stubAngle(s), () => { ctx.beginPath(); ctx.rect(-1.9, -4.6, 3.8, 9.2); ctx.fillStyle = wall; ctx.fill(); outline(ctx, 0.3); roof(ctx, 0, 0, 3, 8.4, { ...roofOf, tiles: 0.7 }); }); }
  // Tier on tier, walls between.
  const tier = (hw: number, hh: number, d: number): void => { box(ctx, 0, 0, hw * 2 + 1.8, hh * 2 + 1.8, 0.2); ctx.fillStyle = wall; ctx.fill(); outline(ctx, 0.3); skirt(ctx, hw, hh, d, tiles); };
  tier(21, 19, 2.3); tier(17.8, 15.8, 2.3); tier(14.6, 12.6, 2.3); tier(11.4, 9.4, 2.2);
  // Gables: a different rhythm on every tier.
  const g = (x: number, z: number, s: number): void => gable(ctx, x, z, Math.abs(x) > Math.abs(z) * 1.05 ? (x > 0 ? 0 : Math.PI) : z > 0 ? Math.PI / 2 : -Math.PI / 2, s, tiles);
  for (const k of [-11, 11]) { g(k, -19.5, 2); g(k, 19.5, 2); }
  g(21.5, -8, 2); g(21.5, 8.4 * (white ? -0.2 : 1), 2); g(-21.5, -2.4, 2);
  g(0, -16.3, 1.9); g(0, 16.3, 1.9); g(18.3, 0, 1.9); g(-18.3, 0, 1.9);
  for (const k of [-6.5, 6.5]) { g(k, -13.2, 1.7); g(k, 13.2, 1.7); } g(15.2, -5.5, 1.7); g(15.2, 5.5, 1.7); g(-15.2, -5.5, 1.7); g(-15.2, 5.5, 1.7);
  g(0, -10.1, 1.6); g(0, 10.1, 1.6); g(12.1, 0, 1.6); g(-12.1, 0, 1.6);
  // The topmost roof, golden fish on its ridge.
  box(ctx, 0, 0, 18.4, 14.4, 0.2); ctx.fillStyle = wall; ctx.fill(); outline(ctx, 0.3);
  if (white) { roof(ctx, 0, 0, 16.6, 12.6, roofOf); for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 2.6, 0, 1.7, 0.85, 0, 0, TAU); ctx.fillStyle = K.gold; ctx.fill(); outline(ctx, 0.2); } }
  else { roof(ctx, 0, 0, 16.6, 12.6, { ...roofOf, ridge: false }); house(ctx, 0, 0, 10.4, 8, roofOf, wall); fillCircle(ctx, 0, 0, 1.3, K.gold); strokeCircle(ctx, 0, 0, 1.3, K.ink, 0.2); }
  // The black castle has a lesser keep at its shoulder.
  if (!white) { house(ctx, 15.4, 13.4, 9, 9, { ...roofOf, ridge: false }, wall); house(ctx, 15.4, 13.4, 5, 5, roofOf, wall); fillCircle(ctx, 15.4, 13.4, 0.7, K.gold); }
  // Gold clouds drift over a corner, as on a painted screen.
  goldCloud(ctx, 27.4, white ? -16.4 : 16.6, 4.4, 0.1);
  if (white) goldCloud(ctx, 24.5, 19.6, 3.4, -0.1); else pine(ctx, 27.6, -15.4, 6.2, 0.3, rng);
}

// ── Power Plant: the thunder shrine ─────────────────────────────────────────────────────────────

function zigzag(ctx: Ctx, a: number, r0: number, r1: number): void {
  at(ctx, 0, 0, a, () => {
    const l = r1 - r0, pts: P2[] = [{ x: r0, z: -0.6 }, { x: r0 + l * 0.45, z: -1.1 }, { x: r0 + l * 0.38, z: 0.2 }, { x: r1, z: 0.4 }, { x: r0 + l * 0.5, z: 1.15 }, { x: r0 + l * 0.58, z: 0.05 }, { x: r0, z: 0.7 }];
    line(ctx, pts, true); ctx.fillStyle = POWER; ctx.fill(); outline(ctx, 0.22);
  });
}

function shrine(ctx: Ctx, p: PieceInfo, v: number, rng: Rng): void {
  const e = p.edges, deg = Math.PI / 180;
  for (const i of [1, 2, 4, 5]) riverTo(ctx, p, i, [edgePoint(e[i]!, 0, 9.6)], rng);
  riverTo(ctx, p, 3, [{ x: -27, z: 4.6 }, { x: -22.5, z: 8.2 }], rng);
  riverTo(ctx, p, 0, [edgePoint(e[0]!, 0, 9.6)], rng);
  // The court of raked gravel.
  fillCircle(ctx, 0, 0, 25.4, radial(ctx, 0, 0, 10, 25.4, [[0, '#f6efdc'], [0.8, '#efe5cc'], [1, '#e2d3b0']]));
  ctx.save(); ctx.strokeStyle = rgba(K.wood, 0.3); ctx.lineWidth = 0.18; for (let r = 3; r < 25; r += 1.25) { ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke(); } ctx.restore();
  strokeCircle(ctx, 0, 0, 25.4, K.ink, 0.36);
  for (const s of p.stubs) { canal(ctx, p, s, rng, -3); arrows(ctx, s, [0.26, 0.56]); sluice(ctx, s, 13.6); }
  if (v === 0) {
    // The thunder god's ring of drums on its rope, lightning leaping out between them.
    const angles = [-150, -110, -70, -30, 35, 75, 115], R = 20.6;
    ctx.save();
    for (const [c, w, dash] of [[K.ink, 1.5, []], [K.straw, 0.95, [1.1, 0.5]]] as const) {
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.setLineDash([...dash]);
      ctx.beginPath(); ctx.arc(0, 0, R, -162 * deg, -18 * deg); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, R, 24 * deg, 128 * deg); ctx.stroke();
    }
    ctx.restore();
    angles.forEach((d, i) => drum(ctx, Math.cos(d * deg) * R, Math.sin(d * deg) * R, 3.6, i * 0.7));
    for (let i = 0; i < angles.length - 1; i++) { const d0 = angles[i]!, d1 = angles[i + 1]!; if (d1 - d0 <= 60) zigzag(ctx, ((d0 + d1) / 2) * deg, 22.3, 27.4); }
    // The hall with its porch, bark-roofed, crossed finials on the ridge; a great drum before it.
    torii(ctx, 0, 23.4, 7.4, 0);
    house(ctx, 0, 9.6, 11, 6.6, { color: '#6d4d3b', light: '#9b7558', tiles: 0.8 });
    house(ctx, 0, -2.4, 24, 16.6, { color: '#6d4d3b', light: '#9b7558', tiles: 0.8 });
    for (const s of [-1, 1]) { keyLine(ctx, [{ x: s * 3.4, z: -4.9 }, { x: s * 5.2, z: -2.4 }, { x: s * 7.4, z: 0.4 }], 0.75, K.gold, 0.1); keyLine(ctx, [{ x: s * 3.4, z: 0.1 }, { x: s * 5.2, z: -2.4 }, { x: s * 7.4, z: -5.2 }], 0.75, K.gold, 0.1); }
    pine(ctx, 27.4, 16.4, 7, 0.4, rng);
  } else {
    // The wind and thunder gods' twin halls side by side, three great drums, the wind's curls.
    for (const [d, r] of [[-125, 5.3], [-55, 5.3], [62, 5.3], [118, 4.4]] as const) drum(ctx, Math.cos(d * deg) * 19.4, Math.sin(d * deg) * 19.4, r, d);
    zigzag(ctx, -90 * deg, 21.4, 26.6); zigzag(ctx, 90 * deg, 22.4, 27);
    const green = { color: '#4c5f58', light: '#7f9388', tiles: 0.8 } as const;
    house(ctx, -7, -1.5, 12.4, 19, green); house(ctx, 7, -1.5, 12.4, 19, green);
    ctx.beginPath(); ctx.rect(-1.2, -4.5, 2.4, 6); ctx.fillStyle = K.wood; ctx.fill(); outline(ctx, 0.26);
    fillCircle(ctx, -7, -1.5, 1.2, K.gold); fillCircle(ctx, 7, -1.5, 1.2, K.gold);
    ctx.save(); ctx.strokeStyle = K.indigo; ctx.lineWidth = 0.42; ctx.lineCap = 'round';
    for (const [x, z, s] of [[-26, -12.5, 1], [25.6, -15, -1], [24.5, 15.5, 1], [0, 13, -1]] as const) { ctx.beginPath(); for (let t = 0; t < 9.5; t += 0.2) { const r = 0.35 + t * 0.33, a = t * s; ctx.lineTo(x + Math.cos(a) * r, z + Math.sin(a) * r); } ctx.stroke(); }
    ctx.restore();
    torii(ctx, 0, 23.4, 7.4, 0);
    cherry(ctx, -27, -13.4, 6.6, -0.3, rng);
  }
}

export function drawBuilding(ctx: Ctx, p: PieceInfo, variant: number, rng: Rng, seed: number): void {
  if (p.kind === 'plateFact') mill(ctx, p, variant, rng);
  else if (p.kind === 'sphereFact') greatMill(ctx, p, variant, rng);
  else if (p.kind === 'tesseractFact') castle(ctx, p, variant, rng);
  else shrine(ctx, p, variant, rng);
  for (const q of beltPorts(p)) pool(ctx, q.hole.x, q.hole.z);
  paperGrain(ctx, p, seed, rng);
  signs(ctx, p);
  if (p.kind === 'powerPlant') { cartouche(ctx, 25.6, -3.2, 14, 14, 1.6); boltSeal(ctx, 24.5, -2.6, 10.4); plusSeal(ctx, 29, -6.6, 4); }
}

// ── Mines: terraced mountain pits ───────────────────────────────────────────────────────────────

const STEPS: readonly (readonly string[])[] = [
  ['#d9bd7c', '#e6cf95', '#cfae6c', '#e9d6a4', '#c59f5e'],
  ['#b7bd92', '#cdd0a6', '#a5ad83', '#d6d8b4', '#98a078'],
  ['#c7a79a', '#dcc0b2', '#b8958a', '#e4cdc0', '#a8847a'],
];
function mk(seed: number): Rng { let a = Math.floor(seed) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function drawMine(ctx: Ctx, p: PieceInfo, rng: Rng, seed: number): void {
  const n = Number(p.kind.slice(-1)), c = p.hexCentres[0]!, e = p.edges, steps = STEPS[n - 1]!;
  // The mountain's foot round the pit.
  const s0 = Math.floor(rng() * 1e6);
  for (const [r, col] of [[22.6, '#d8c592'], [20.2, '#cbb580']] as const) { blob(ctx, c.x, c.z, r, mk(s0 + r), 0.06, 14); ctx.fillStyle = col; ctx.fill(); blob(ctx, c.x, c.z, r, mk(s0 + r), 0.06, 14); outline(ctx, 0.3); }
  // Rivers: springs between the exits, bends on the second half.
  e.forEach((edge, i) => {
    if (edge.hex === 0) riverTo(ctx, p, i, [edgePoint(edge, 0, 18.8)], rng);
    else if (n === 1 || i === 7) riverEnd(ctx, p, edge, n === 1 ? 7.5 : 10, rng, { dress: i === 7 ? 'rocks' : 'none', sway: n === 1 ? (i === 5 ? -1.6 : i === 9 ? 1.6 : -1.2) : undefined });
  });
  if (n > 1) {
    water(ctx, smooth([...mouth(e[5]!), { x: 34.4, z: -17.6 }, ...mouth(e[6]!).reverse()]), RIVER, rng, { quiet: quietNear(p) });
    water(ctx, smooth([...mouth(e[9]!), { x: 34.4, z: 17.6 }, ...mouth(e[8]!).reverse()]), RIVER, rng, { quiet: quietNear(p) });
  }
  // The streams that carry the ore down to every exit.
  for (const t of p.tracks) {
    const a = t.points[0]!, d = Math.hypot(a.x - c.x, a.z - c.z), en = t.points[t.points.length - 1]!, f = t.points[t.points.length - 2]!, l = Math.hypot(en.x - f.x, en.z - f.z);
    const pts = [{ x: c.x + ((a.x - c.x) * 13) / d, z: c.z + ((a.z - c.z) * 13) / d }, ...t.points, { x: en.x + ((en.x - f.x) * 4.2) / l, z: en.z + ((en.z - f.z) * 4.2) / l }];
    water(ctx, pts, 6.6, rng, { quiet: quietNear(p), marks: false });
    arrowMark(ctx, en.x - ((en.x - f.x) * 6.6) / l, en.z - ((en.z - f.z) * 6.6) / l, Math.atan2(en.z - f.z, en.x - f.x));
  }
  // The pit, step below step.
  const count = 3 + n, top = 16.4, bottom = 5.4, drop = (top - bottom) / count;
  for (let i = 0; i < count; i++) {
    const r = top - drop * i, col = steps[i % steps.length]!;
    const path = (): void => blob(ctx, c.x, c.z, r, mk(s0 + i * 7), 0.035, 16);
    path(); ctx.fillStyle = radial(ctx, c.x, c.z, r - drop - 0.3, r, [[0, col], [0.55, col], [1, rgba(K.woodDark, 0.75)]]); ctx.fill();
    path(); outline(ctx, i === 0 ? 0.44 : 0.28);
  }
  // The way down, and the dark water at the bottom with ore glinting in it.
  keyLine(ctx, smooth([{ x: c.x + 15, z: c.z + 3 }, { x: c.x + 12.4, z: c.z - 3.5 }, { x: c.x + 9.8, z: c.z + 2.4 }, { x: c.x + 7.4, z: c.z - 2 }, { x: c.x + 5.6, z: c.z + 0.6 }]), 0.55, K.woodDark, 0.3);
  fillCircle(ctx, c.x, c.z, bottom, radial(ctx, c.x, c.z, 0.5, bottom, [[0, K.indigoMid], [0.7, K.indigo], [1, '#16263d']]));
  strokeCircle(ctx, c.x, c.z, bottom, K.ink, 0.36);
  for (let i = 0; i < 7; i++) { const a = rng() * TAU, d = between(rng, 0.6, bottom - 1.3), x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d; ctx.beginPath(); ctx.moveTo(x, z - 0.75); ctx.lineTo(x + 0.7, z + 0.5); ctx.lineTo(x - 0.7, z + 0.5); ctx.closePath(); ctx.fillStyle = '#b6e6a4'; ctx.fill(); outline(ctx, 0.14); }
  // The second half: its own small sights.
  if (n === 1) { pine(ctx, 56.5, -14.5, 8, 0.5, rng); pine(ctx, 22.5, 28, 6.5, -0.2, rng); mist(ctx, 39, -22.5, 15, 0, 2); }
  else if (n === 2) { torii(ctx, 30, -25.6, 7, 0); pine(ctx, 58, -13.5, 8, 0.4, rng); pine(ctx, 58.5, 13.5, 7.4, -0.5, rng); terraces(ctx, 33, 27.4, 5.6, 0.2, rng); }
  else {
    // A small pagoda: three roofs one on another.
    box(ctx, 30, -26.4, 9.8, 9.8, 0.2); ctx.fillStyle = K.plaster; ctx.fill(); outline(ctx, 0.3);
    roof(ctx, 30, -26.4, 9, 9, { tiles: 0.8, ridge: false }); roof(ctx, 30, -26.4, 6.2, 6.2, { tiles: 0.8, ridge: false }); roof(ctx, 30, -26.4, 3.6, 3.6, { tiles: 0.8, ridge: false }); fillCircle(ctx, 30, -26.4, 0.7, K.gold);
    cherry(ctx, 58, -13, 8, 0.3, rng); cherry(ctx, 58.4, 13.4, 7.2, -0.6, rng); pine(ctx, 31, 27.6, 6.6, 0.1, rng); rocks(ctx, 39.5, 27.6, 1.8, rng);
  }
  paperGrain(ctx, p, seed, rng);
  // The two places for a worker: more material, and a better Control Module.
  for (const s of p.mineSlots) {
    fillCircle(ctx, s.x, s.z, 10.8, K.paperLight); strokeCircle(ctx, s.x, s.z, 10.8, K.indigo, 0.5); strokeCircle(ctx, s.x, s.z, 9.8, K.vermilion, 0.2);
    if (s.what === 'resource') { materialSeal(ctx, s.material!, s.x, s.z + (s.material === 'ore' ? 0.8 : 0), 13); plusSeal(ctx, s.x, s.z + (s.material === 'ore' ? 1.6 : 0), 5.4, s.material === 'ore' ? K.ink : K.paperLight); }
    else { stackedSquares(ctx, s.x, s.z, s.squares!, 13.4, { fill: UPGRADE_BLUE, stroke: K.paperLight, width: 0.45 }); const k = (13.4 * 0.13 * (s.squares! - 1)) / 2; plusSeal(ctx, s.x + k, s.z + k, 5, K.paperLight); }
  }
}
