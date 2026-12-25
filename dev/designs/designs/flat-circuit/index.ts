// Mainboard: the whole table is one enormous circuit board. Matt black solder mask, copper lanes
// under it that run on across every seam, plated holes as belt sockets, bare gold lanes for inputs,
// outputs and mine exits, and chips of rising size for the buildings.
//
// Seams: every edge of every piece is crossed square by the same eleven lanes (a bus of five in the
// middle, three near each corner), mirror-symmetric about the edge's middle; what they do inside a
// piece is that piece's business. The fine hatch of the copper pour has the board's own symmetry.

import { fillFace, paintField, ramp } from '../../lib/flat';
import { edgeSymmetricNoise } from '../../lib/noise';
import type { FlatDesign, P2, PieceInfo } from '../../lib/types';
import { TAU, edgePoint, line, rngFrom, strokeCircle, type Ctx, type Rng } from '../_shared-B/kit';
import { drawBuilding, drawMine } from './chips';
import { C, chipPart, crystal, pad, smallChip, silkBox } from './parts';
import { busJoin, busThrough, busToVias, corners, drawNet, net, pigtails, sockets } from './routing';

const APOTHEM = 34.4245;
const mask = ramp([[0.2, '#131518'], [0.5, '#1a1c20'], [0.8, '#22252b']]);

// ── The board itself ────────────────────────────────────────────────────────────────────────────

function board(ctx: Ctx, p: PieceInfo, seed: number): void {
  fillFace(ctx, p, C.mask);
  const n = edgeSymmetricNoise(p, { size: 30, seed, edgeSeed: 505, band: 10, octaves: 3 });
  paintField(ctx, p, (x, z) => mask(n(x, z)), 3);
  // The hatched copper pour: three families of fine lines, half a step off every cut.
  const h = APOTHEM / 24, far = 160;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.045)'; ctx.lineWidth = 0.2;
  ctx.beginPath();
  for (let f = 0; f < 3; f++) {
    const a = (f * Math.PI) / 3, nx = Math.cos(a), nz = Math.sin(a);
    for (let k = -110; k < 110; k++) { const d = (k + 0.5) * h; ctx.moveTo(nx * d - nz * far, nz * d + nx * far); ctx.lineTo(nx * d + nz * far, nz * d - nx * far); }
  }
  ctx.stroke();
  ctx.restore();
}

/** An island of copper pour under the mask: a lighter field with its hatch showing. */
function pour(ctx: Ctx, pts: readonly P2[]): void {
  ctx.save();
  line(ctx, pts, true); ctx.fillStyle = 'rgba(150,118,70,0.17)'; ctx.fill(); ctx.clip();
  ctx.strokeStyle = 'rgba(176,140,84,0.3)'; ctx.lineWidth = 0.22; ctx.beginPath();
  for (let k = -40; k <= 40; k += 1.15) { ctx.moveTo(k - 30, -52); ctx.lineTo(k + 30, 52); ctx.moveTo(k + 30, -52); ctx.lineTo(k - 30, 52); }
  ctx.stroke();
  ctx.restore();
  line(ctx, pts, true); ctx.strokeStyle = 'rgba(176,140,84,0.55)'; ctx.lineWidth = 0.26; ctx.lineJoin = 'miter'; ctx.stroke();
}

// ── Blanks: six ways of routing, a few small parts ──────────────────────────────────────────────

function blank(ctx: Ctx, p: PieceInfo, variant: number, rng: Rng): void {
  const n = net(), e = p.edges;
  let decor: () => void = () => {};
  // Islands of hatched copper pour in the open ground, and a lane linking the two sockets either side of every corner.
  const pours: P2[][] = [], hex = (r: number, turn = 0): P2[] => Array.from({ length: 6 }, (_, i) => ({ x: Math.cos(turn + (i * TAU) / 6) * r, z: Math.sin(turn + (i * TAU) / 6) * r }));
  const flank = (turn: number): void => { for (const s of [-1, 1]) pours.push([[-11.5, 4.8], [11.5, 4.8], [6.6, 13.2], [-6.6, 13.2]].map(([x, z]) => ({ x: x! * Math.cos(turn) - s * z! * Math.sin(turn), z: x! * Math.sin(turn) + s * z! * Math.cos(turn) }))); };
  switch (variant) {
    case 0:
      pours.push(hex(13.4));
      busJoin(n, e[0]!, e[1]!, 10); busJoin(n, e[2]!, e[3]!, 10); busJoin(n, e[4]!, e[5]!, 10);
      decor = () => {
        silkBox(ctx, 0, 0, 12, 7.4, 0.8);
        crystal(ctx, 0, 0, 0, 8.2);
        chipPart(ctx, -9.2, 3.2, Math.PI / 2, 3.1); chipPart(ctx, 9.2, -3.2, Math.PI / 2, 3.1);
        pad(ctx, -9.5, -8.5, 0.9);
      };
      n.lines.push([{ x: -4.1, z: 0 }, { x: -9.2, z: 0 }, { x: -9.2, z: 1.6 }], [{ x: 4.1, z: 0 }, { x: 9.2, z: 0 }, { x: 9.2, z: -1.6 }], [{ x: -9.2, z: 4.8 }, { x: -9.2, z: 8.2 }], [{ x: 9.2, z: -4.8 }, { x: 9.2, z: -8.2 }]);
      n.vias.push({ x: -9.2, z: 8.2 }, { x: 9.2, z: -8.2 });
      break;
    case 1:
      flank(0);
      busThrough(n, e[0]!, e[3]!); busJoin(n, e[1]!, e[2]!, 10); busJoin(n, e[4]!, e[5]!, 10);
      decor = () => {
        for (let i = 0; i < 4; i++) pad(ctx, -6 + i * 4, -9.6, 1.05);
        silkBox(ctx, 0, -9.6, 17.6, 4.6, 1);
        chipPart(ctx, -5, 9.4, 0, 3.1, 'res'); chipPart(ctx, 0.2, 9.4, 0, 3.1, 'res'); chipPart(ctx, 5.4, 9.4, 0, 3.1, 'res');
      };
      for (let i = 0; i < 4; i++) { n.lines.push([{ x: -6 + i * 4, z: -9.6 }, { x: -6 + i * 4, z: -5.4 + (i % 2) * 0.9 }]); n.vias.push({ x: -6 + i * 4, z: -5.4 + (i % 2) * 0.9 }); }
      break;
    case 2:
      busJoin(n, e[0]!, e[2]!, 14); busJoin(n, e[3]!, e[5]!, 14); busToVias(n, e[1]!, 15.5); busToVias(n, e[4]!, 15.5);
      decor = () => { smallChip(ctx, 0, 0, Math.PI / 3, 7.4, 5.2, 4); chipPart(ctx, -5.6, 5.6, Math.PI / 3 + Math.PI / 2, 2.8); };
      break;
    case 3: {
      pours.push(hex(12.4, TAU / 12));
      for (let i = 0; i < 6; i++) busToVias(n, e[i]!, 19.5, 1.5);
      decor = () => {
        ctx.save(); ctx.strokeStyle = C.silk; ctx.lineWidth = 0.26; ctx.beginPath();
        for (let i = 0; i < 6; i++) { const a = (i * TAU) / 6 + TAU / 12; ctx.lineTo(Math.cos(a) * 8.4, Math.sin(a) * 8.4); }
        ctx.closePath(); ctx.stroke(); ctx.restore();
        pad(ctx, 0, 0, 1.5); strokeCircle(ctx, 0, 0, 4.2, C.silk, 0.22);
      };
      break;
    }
    case 4:
      pours.push(hex(13.4));
      busJoin(n, e[1]!, e[2]!, 10); busJoin(n, e[3]!, e[4]!, 10); busJoin(n, e[5]!, e[0]!, 10);
      decor = () => {
        for (let i = 0; i < 3; i++) { const a = (i * TAU) / 3 + TAU / 12; pad(ctx, Math.cos(a) * 7, Math.sin(a) * 7, 1.15); }
        strokeCircle(ctx, 0, 0, 10.6, C.silk, 0.24);
        chipPart(ctx, 0, 0, TAU / 12, 3.2);
      };
      for (let i = 0; i < 3; i++) { const a = (i * TAU) / 3 + TAU / 12; n.lines.push([{ x: Math.cos(a) * 7, z: Math.sin(a) * 7 }, { x: Math.cos(a) * 13.4, z: Math.sin(a) * 13.4 }]); n.vias.push({ x: Math.cos(a) * 13.4, z: Math.sin(a) * 13.4 }); }
      break;
    default:
      flank(Math.PI / 3);
      busThrough(n, e[1]!, e[4]!); busJoin(n, e[2]!, e[3]!, 10); busJoin(n, e[5]!, e[0]!, 10);
      decor = () => {
        for (let i = 0; i < 4; i++) { const k = (i - 1.5) * 2.5; chipPart(ctx, -7.6 + k * 0.5, 4.4 + k * 0.866, -Math.PI / 6, 2.9, 'res'); }
        silkBox(ctx, 9, -5.2, 5, 5, 0.6); pad(ctx, 9, -5.2, 1.2, false);
      };
  }
  corners(n, p, i => variant === 3 ? i % 2 === 0 : !(variant === 2 && i % 3 === 1));
  pigtails(n, p);
  for (let i = 0; i < 6; i++) n.lines.push([edgePoint(e[i]!, 9.14, 9.55), edgePoint(e[i]!, 9.14, 10.7), edgePoint(e[(i + 1) % 6]!, -9.14, 10.7), edgePoint(e[(i + 1) % 6]!, -9.14, 9.55)]);
  for (const q of pours) pour(ctx, q);
  drawNet(ctx, n);
  decor();
  void rng;
}

// ── The design ──────────────────────────────────────────────────────────────────────────────────

/** A grey bench mat under the board, ruled in centimetres. */
function mat(ctx: CanvasRenderingContext2D, px: number): void {
  ctx.fillStyle = '#4a5156'; ctx.fillRect(0, 0, px, px);
  const n = 20, s = px / n;
  ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1;
  ctx.beginPath(); for (let i = 0; i < n; i++) { ctx.moveTo(i * s + 0.5, 0); ctx.lineTo(i * s + 0.5, px); ctx.moveTo(0, i * s + 0.5); ctx.lineTo(px, i * s + 0.5); } ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.lineWidth = 2;
  ctx.beginPath(); for (let i = 0; i < n; i += 5) { ctx.moveTo(i * s + 1, 0); ctx.lineTo(i * s + 1, px); ctx.moveTo(0, i * s + 1); ctx.lineTo(px, i * s + 1); } ctx.stroke();
}

const design: FlatDesign = {
  type: 'flat', id: 'flat-circuit', name: 'Mainboard', group: 'other',
  blurb: 'One enormous circuit board: black solder mask, copper lanes that run on from piece to piece, plated holes for the belts and gold lanes for inputs and outputs. The buildings are chips, from a plain one to a monstrous processor with heat pipes.',
  variants: { blank: 6, plateFact: 2, sphereFact: 2, tesseractFact: 2, powerPlant: 2 },
  look: { core: '#b9b184', cutLine: 0.5, faceRoughness: 0.5, table: { paint: mat, size: 200, roughness: 0.9 }, background: '#22262a' },
  draw(ctx, p, variant, rng) {
    const seed = Math.floor(rng() * 1e6), r2 = rngFrom(seed + 29);
    board(ctx, p, seed);
    if (p.kind === 'blank') blank(ctx, p, variant, r2);
    else if (p.mineSlots.length > 0) drawMine(ctx, p, r2);
    else drawBuilding(ctx, p, variant, r2);
    sockets(ctx, p);
  },
};
export default design;
