// Trattoria: the game's name taken literally. An Italian kitchen seen from straight above: a
// worktop of small cream tiles dusted with flour, bronze eyelets where belts plug in, ribbons of
// fresh pasta as the built-in conveyors, and a cooking station for every building.
//
// Seams: the worktop is a mosaic of small hexagonal tiles laid so that it has the board's own
// symmetry (a small tile sits on every corner and every edge middle of a piece), so it runs on
// across any edge at any turn; flour and wear follow the shared edge noise.

import { fillFace } from '../../lib/flat';
import { edgeFrame, edgeSymmetricNoise, fbm, hashString, smoothstep } from '../../lib/noise';
import type { FlatDesign, PieceInfo } from '../../lib/types';
import { TAU, at, beltPorts, between, fillCircle, halo, paintVeil, radial, rngFrom, strokeCircle, tone, type Ctx, type Rng } from '../_shared-B/kit';
import { BRASS, basilLeaf, crumbs, farfalla, flour, garlicBulb, garlicClove, metalRing, olive, oliveLeaf, peppercorn, tomato } from './props';
import { drawBuilding, drawMine } from './stations';

// ── The worktop ─────────────────────────────────────────────────────────────────────────────────

const ACROSS = 68.849, PER_SIDE = 4;
/** Small tiles: flat sides up and down, `TILE` across the flats; four of them along a piece's edge. */
export const TILE = ACROSS / (PER_SIDE * Math.sqrt(3)), TILE_SIDE = TILE / Math.sqrt(3), COLUMN = TILE_SIDE * 1.5;
const GROUT = '#c9b999';
const GLAZES = ['#f1e9d7', '#ede3cf', '#f4eee0', '#eadfc9', '#efe6d3', '#f2ead9'] as const;

const cellHash = (a: number, b: number, seed: number): number => hashString(`${a},${b},${seed}`);

function tilePath(ctx: Ctx, x: number, z: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) { const a = (i * TAU) / 6; if (i) ctx.lineTo(x + Math.cos(a) * r, z + Math.sin(a) * r); else ctx.moveTo(x + Math.cos(a) * r, z + Math.sin(a) * r); }
  ctx.closePath();
}

/** Every small tile whose middle is on or near the piece: its place, and a number that is the same on both sides of a seam. */
export function tilesOf(p: PieceInfo, seed: number): { x: number; z: number; key: number; d: number }[] {
  const hx = Math.max(...p.outline.map(q => q.x)) + 9, hz = Math.max(...p.outline.map(q => q.z)) + 9, out = [];
  for (let k = -Math.ceil(hx / COLUMN); k <= Math.ceil(hx / COLUMN); k++) for (let j = -Math.ceil(hz / TILE) - 1; j <= Math.ceil(hz / TILE); j++) {
    const x = k * COLUMN, z = (j + (k & 1 ? 0.5 : 0)) * TILE, f = edgeFrame(p, x, z);
    if (f.d < -TILE_SIDE - 3.6) continue;
    // A tile that the cut runs through is shared with the neighbour: its look depends only on where along the edge it is.
    const key = Math.abs(f.d) < 1.5 ? cellHash(Math.round(Math.abs(f.u) / TILE), 0, 7) : cellHash(k, j, seed);
    out.push({ x, z, key, d: f.d });
  }
  return out;
}

function worktop(ctx: Ctx, p: PieceInfo, seed: number): void {
  fillFace(ctx, p, GROUT);
  const r = TILE_SIDE - 0.62;
  ctx.lineJoin = 'round';
  for (const t of tilesOf(p, seed)) {
    const base = GLAZES[t.key % GLAZES.length]!;
    tilePath(ctx, t.x, t.z, r);
    // A glazed tile is a little pillow: light in the middle, falling off into the joint.
    ctx.fillStyle = radial(ctx, t.x, t.z, TILE_SIDE * 0.2, TILE_SIDE, [[0, tone(base, 0.16)], [0.7, base], [1, '#dccfb4']]);
    ctx.fill();
    ctx.strokeStyle = base; ctx.lineWidth = 0.5; ctx.stroke();
    tilePath(ctx, t.x, t.z, r + 0.2);
    ctx.strokeStyle = 'rgba(150,128,92,0.35)'; ctx.lineWidth = 0.14; ctx.stroke();
  }
  // Flour and wear: the same along every edge.
  const n = edgeSymmetricNoise(p, { size: 24, seed, edgeSeed: 911, band: 10 }), grain = fbm(1.3, seed + 5, 2), haze = fbm(7, seed + 9, 3);
  paintVeil(ctx, p, (x, z) => {
    const v = n(x, z), fl = smoothstep(0.55, 0.76, v);
    if (fl > 0) { const g = grain(x, z); return [255, 253, 247, fl * (0.28 + 0.5 * g + 0.25 * haze(x, z))]; }
    const dk = smoothstep(0.46, 0.26, v);
    return dk > 0 ? [128, 96, 52, dk * 0.13] : null;
  }, 5);
}

/** A bronze eyelet let into the worktop: where a belt plugs in. */
function eyelet(ctx: Ctx, x: number, z: number): void {
  halo(ctx, 'rgba(60,38,12,0.55)', 0.9, () => fillCircle(ctx, x, z, 2.75, '#8c6a2c'));
  metalRing(ctx, x, z, 1.25, 2.75, BRASS);
  fillCircle(ctx, x, z, 1.4, radial(ctx, x, z, 0.2, 1.4, [[0, '#6a4c2c'], [0.7, '#3d2914'], [1, '#1f1308']]));
  strokeCircle(ctx, x, z, 2.75, 'rgba(70,46,14,0.8)', 0.18);
  strokeCircle(ctx, x, z, 1.4, 'rgba(60,40,12,0.9)', 0.16);
}

// ── Blanks: a little still life each, quiet enough for belts ────────────────────────────────────

/** A decorated tile of the mosaic at tile place (k, j): ochre and sage, as on old majolica. */
function majolica(ctx: Ctx, x: number, z: number, style: number): void {
  const r = TILE_SIDE - 0.62;
  ctx.save();
  tilePath(ctx, x, z, r); ctx.clip();
  ctx.fillStyle = radial(ctx, x, z, 0, TILE_SIDE, [[0, '#fbf6e6'], [0.75, '#f3ead2'], [1, '#d9c9a4']]); ctx.fillRect(x - 7, z - 7, 14, 14);
  const ochre = '#c9972f', sage = '#7f9072', rust = '#a8563a';
  strokeCircle(ctx, x, z, r * 0.8, sage, 0.3);
  if (style === 0) {
    for (let i = 0; i < 6; i++) at(ctx, x, z, (i * TAU) / 6 + TAU / 12, () => {
      ctx.beginPath(); ctx.moveTo(0.6, 0); ctx.quadraticCurveTo(r * 0.38, -r * 0.24, r * 0.72, 0); ctx.quadraticCurveTo(r * 0.38, r * 0.24, 0.6, 0);
      ctx.fillStyle = ochre; ctx.fill(); ctx.strokeStyle = rust; ctx.lineWidth = 0.14; ctx.stroke();
    });
    fillCircle(ctx, x, z, 0.75, rust);
  } else if (style === 1) {
    for (let i = 0; i < 6; i++) { const a = (i * TAU) / 6; fillCircle(ctx, x + Math.cos(a) * r * 0.5, z + Math.sin(a) * r * 0.5, 0.62, ochre); }
    ctx.beginPath(); for (let i = 0; i < 12; i++) { const a = (i * TAU) / 12, k = i % 2 ? r * 0.2 : r * 0.42; ctx.lineTo(x + Math.cos(a) * k, z + Math.sin(a) * k); } ctx.closePath();
    ctx.fillStyle = sage; ctx.fill();
    fillCircle(ctx, x, z, 0.5, '#fbf6e6');
  } else {
    strokeCircle(ctx, x, z, r * 0.52, ochre, 0.5);
    for (let i = 0; i < 6; i++) at(ctx, x, z, (i * TAU) / 6, () => { ctx.beginPath(); ctx.moveTo(r * 0.52, 0); ctx.lineTo(r * 0.8, 0); ctx.strokeStyle = sage; ctx.lineWidth = 0.3; ctx.stroke(); });
    ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * TAU) / 8, k = i % 2 ? r * 0.12 : r * 0.36; ctx.lineTo(x + Math.cos(a) * k, z + Math.sin(a) * k); } ctx.closePath();
    ctx.fillStyle = rust; ctx.fill();
  }
  ctx.restore();
}

function blank(ctx: Ctx, p: PieceInfo, variant: number, rng: Rng): void {
  const turn = rng() * TAU, spot = (r: number, a: number): [number, number] => [Math.cos(turn + a) * r, Math.sin(turn + a) * r];
  switch (variant) {
    case 0: { // flour and a few bows of pasta
      flour(ctx, ...spot(4, 0), 13, rng, 0.9);
      for (const [r, a, s] of [[9, 0.4, 7.2], [10, 2.6, 6.6], [7, 4.5, 7]] as const) farfalla(ctx, ...spot(r, a), s, rng() * TAU);
      break;
    }
    case 1: { // a sprig of basil
      const [x, z] = spot(3, 1);
      at(ctx, x, z, turn, () => {
        ctx.strokeStyle = '#5e8a3a'; ctx.lineWidth = 0.55; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-9, 2); ctx.quadraticCurveTo(-2, -1, 6, 0.5); ctx.stroke();
        basilLeaf(ctx, -4.5, -3.2, 8.5, -2.2); basilLeaf(ctx, -3.2, 4.2, 9, 2.3);
        basilLeaf(ctx, 3.4, -3.8, 9.5, -1.1); basilLeaf(ctx, 4.4, 4.4, 8.6, 1.0);
        basilLeaf(ctx, 10.2, 0.6, 8.2, 0.05);
      });
      crumbs(ctx, ...spot(12, 3.4), 6, 14, rng);
      break;
    }
    case 2: { // garlic and pepper
      garlicBulb(ctx, ...spot(5.5, 0.2), 4.7, turn);
      garlicClove(ctx, ...spot(7.5, 2.3), 5, turn + 0.8); garlicClove(ctx, ...spot(4.5, 3.4), 4.6, turn + 2.9);
      for (let i = 0; i < 9; i++) peppercorn(ctx, ...spot(between(rng, 6, 15), between(rng, 3.6, 6)), between(rng, 0.6, 0.85));
      break;
    }
    case 3: { // little tomatoes on the vine
      const [x, z] = spot(2, 0);
      at(ctx, x, z, turn, () => {
        ctx.strokeStyle = '#4c7a2c'; ctx.lineWidth = 0.7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(-9, -2.5); ctx.quadraticCurveTo(-3, 0.5, 2.5, -0.6); ctx.quadraticCurveTo(6, -1.5, 8.5, 1.5); ctx.stroke();
        tomato(ctx, -5.6, 2.2, 3.5, 0.4); tomato(ctx, 1.4, -4.3, 3.7, 1.2); tomato(ctx, 6.6, 4.3, 3.3, 2.5);
      });
      basilLeaf(ctx, ...spot(12.5, 3.2), 7.5, turn + 2);
      break;
    }
    case 4: { // old decorated tiles let into the worktop
      const picks: (readonly [number, number, number])[] = [[0, 0, 0], [1, 0, 1], [-1, -1, 2], [0, 1, 1], [1, -1, 2], [-1, 0, 1], [0, -1, 2]];
      const n = 3 + Math.floor(rng() * 2), first = Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) { const [k, j, s] = picks[(i * 2 + first) % picks.length]!; majolica(ctx, k * COLUMN, (j + (k & 1 ? 0.5 : 0)) * TILE, i === 0 ? 0 : s); }
      crumbs(ctx, ...spot(9, 1), 8, 16, rng);
      flour(ctx, ...spot(11, 4), 6, rng, 0.6);
      break;
    }
    default: { // olives
      const [x, z] = spot(2.5, 2);
      at(ctx, x, z, turn, () => {
        ctx.strokeStyle = '#6d5a3a'; ctx.lineWidth = 0.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-10, 1.5); ctx.quadraticCurveTo(-1, -2.5, 9, 0.8); ctx.stroke();
        for (const [lx, lz, a] of [[-7.5, -2.6, -2.5], [-5.6, 3.9, 2.2], [-1.2, -4.5, -1.9], [0.6, 3.2, 1.5], [5.2, -3.4, -1.0], [6.6, 3.8, 0.9], [11.3, 1.2, 0.15]] as const) oliveLeaf(ctx, lx, lz, 7.2, a);
        olive(ctx, -2.6, 6.8, 4.4, 0.5); olive(ctx, 3.4, -7.2, 4.2, 2.4, true); olive(ctx, 8.3, 7.2, 4, 1.2);
      });
      // drops of oil
      for (let i = 0; i < 6; i++) { const [ox, oz] = spot(between(rng, 9, 16), between(rng, 3.3, 5)); const r = between(rng, 0.4, 1.1); fillCircle(ctx, ox, oz, r, radial(ctx, ox, oz, 0, r, [[0, 'rgba(236,214,96,0.75)'], [0.7, 'rgba(206,178,60,0.6)'], [1, 'rgba(150,120,30,0.5)']])); }
    }
  }
}

// ── The design ──────────────────────────────────────────────────────────────────────────────────

/** A red check tablecloth under the board, quiet enough not to fight the pieces. */
function tablecloth(ctx: CanvasRenderingContext2D, px: number): void {
  const n = 16, s = px / n;
  ctx.fillStyle = '#e6dccb'; ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = 'rgba(150,62,48,0.25)';
  for (let i = 0; i < n; i += 2) { ctx.fillRect(i * s, 0, s, px); ctx.fillRect(0, i * s, px, s); }
  // The weave.
  ctx.globalAlpha = 0.07;
  for (let i = 0; i < px; i += 4) { ctx.fillStyle = i % 8 ? '#000' : '#fff'; ctx.fillRect(i, 0, 1, px); ctx.fillRect(0, i, px, 1); }
  ctx.globalAlpha = 1;
}

const design: FlatDesign = {
  type: 'flat', id: 'flat-trattoria', name: 'Trattoria', group: 'other',
  blurb: 'An Italian kitchen from above: a flour-dusted tiled worktop, ribbons of fresh pasta as conveyors, and a cooking station for every building, from the dough board to the many-layered lasagne machine.',
  variants: { blank: 6, plateFact: 2, sphereFact: 2, tesseractFact: 2, powerPlant: 2 },
  look: { core: '#d8c9ae', cutLine: 0.3, faceRoughness: 0.55, table: { paint: tablecloth, size: 320, roughness: 0.95 }, background: '#3a1f19' },
  draw(ctx, p, variant, rng) {
    const seed = Math.floor(rng() * 1e6), r2 = rngFrom(seed + 17);
    worktop(ctx, p, seed);
    if (p.kind === 'blank') blank(ctx, p, variant, r2);
    else if (p.mineSlots.length > 0) drawMine(ctx, p, r2);
    else drawBuilding(ctx, p, variant, r2);
    for (const q of beltPorts(p)) eyelet(ctx, q.hole.x, q.hole.z);
  },
};
export default design;
