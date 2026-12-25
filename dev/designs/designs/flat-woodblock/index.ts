// Floating World: the board as a Japanese woodblock print. Paper-coloured land, rivers wiped from
// deep indigo at the banks to pale in the middle, pines, rice terraces, drifting bands of mist; the
// buildings are seen from straight above, roof by roof, from a simple water mill to a castle of
// many tiers.
//
// Seams: a river crosses the middle of every edge of every piece, square to it and always the same
// width, so the rivers run on from piece to piece however the pieces are turned; what a river does
// inside a piece (a bend to the next edge, a lake, a mill race, a castle moat) is that piece's own.
// The land's colour follows the shared edge noise. Belt sockets are still pools beside the rivers.

import { fillFace, paintField, ramp } from '../../lib/flat';
import { edgeSymmetricNoise } from '../../lib/noise';
import type { FlatDesign, P2, PieceInfo } from '../../lib/types';
import { TAU, beltPorts, blob, rngFrom, type Ctx, type Rng } from '../_shared-B/kit';
import { K, boat, cherry, crane, mist, pine, pool, reeds, rocks, smooth, stillWater, terraces, torii, water } from './ink';
import { drawBuilding, drawMine } from './places';
import { RIVER, mouth, paperGrain, quietNear, riverEnd, riverJoin, riverThrough } from './rivers';

const land = ramp([[0.22, '#dbc48c'], [0.42, '#e9dab4'], [0.58, '#eee3c6'], [0.8, '#d3d4ac']]);

function ground(ctx: Ctx, p: PieceInfo, seed: number): void {
  fillFace(ctx, p, K.paper);
  const n = edgeSymmetricNoise(p, { size: 34, seed, edgeSeed: 2024, band: 11, octaves: 3 });
  paintField(ctx, p, (x, z) => land(n(x, z)), 3);
}

// ── Blanks ──────────────────────────────────────────────────────────────────────────────────────

function blank(ctx: Ctx, p: PieceInfo, variant: number, rng: Rng): void {
  const e = p.edges, dir = (i: number, r: number, turn = 0): P2 => { const a = Math.atan2(e[i]!.nz, e[i]!.nx) + turn; return { x: Math.cos(a) * r, z: Math.sin(a) * r }; };
  switch (variant) {
    case 0: { // a lake where six rivers meet
      for (let i = 0; i < 6; i++) water(ctx, smooth([...mouth(e[i]!), dir(i, 17, 0.12), dir(i, 7, -0.1)]), RIVER, rng, { quiet: quietNear(p) });
      const s = rng() * 1e6;
      stillWater(ctx, () => blob(ctx, 0, 0, 11.4, rngFrom(s), 0.13, 10), 0, 0, 12);
      boat(ctx, 2.5, -1.5, 6.4, 0.5);
      reeds(ctx, dir(0, 13.5, 0.52).x, dir(0, 13.5, 0.52).z, 4.6, 0.3, rng); rocks(ctx, dir(3, 13.4, 0.5).x, dir(3, 13.4, 0.5).z, 1.9, rng);
      crane(ctx, dir(4, 19, 0.5).x, dir(4, 19, 0.5).z, 6.4, 1.2);
      break;
    }
    case 1: { // three bends and a hill of rice terraces
      terraces(ctx, 0, 0.5, 10.5, rng() * TAU, rng);
      riverJoin(ctx, p, e[0]!, e[1]!, 16.5, rng); riverJoin(ctx, p, e[2]!, e[3]!, 16.5, rng); riverJoin(ctx, p, e[4]!, e[5]!, 16.5, rng);
      pine(ctx, dir(1, 15, 0.52).x, dir(1, 15, 0.52).z, 8, 0.4, rng); pine(ctx, dir(5, 14.5, 0.52).x, dir(5, 14.5, 0.52).z, 7, -0.5, rng);
      break;
    }
    case 2: { // a long river, two bends, pines and mist
      riverThrough(ctx, p, e[0]!, e[3]!, rng, 5);
      riverJoin(ctx, p, e[1]!, e[2]!, 21, rng); riverJoin(ctx, p, e[4]!, e[5]!, 21, rng);
      pine(ctx, -9, -11.5, 8.5, 0.2, rng); pine(ctx, 8, 12.5, 8, 2.9, rng); pine(ctx, 13.5, -10.5, 6.5, -0.4, rng);
      mist(ctx, -3, 9.5, 21, 0.06, 3);
      break;
    }
    case 3: { // two sweeping rivers, cherries between
      riverJoin(ctx, p, e[0]!, e[2]!, 8.5, rng, 1.5); riverJoin(ctx, p, e[3]!, e[5]!, 8.5, rng, -1.5);
      riverEnd(ctx, p, e[1]!, 11, rng, { dress: 'reeds' }); riverEnd(ctx, p, e[4]!, 11, rng, { dress: 'reeds' });
      cherry(ctx, dir(1, 4.5, 1.57).x, dir(1, 4.5, 1.57).z, 8.5, 0.3, rng); cherry(ctx, dir(1, -5, 1.57).x, dir(1, -5, 1.57).z, 7.5, -0.4, rng);
      crane(ctx, dir(0, 20.5, -0.52).x, dir(0, 20.5, -0.52).z, 6, 2.4);
      break;
    }
    case 4: { // three rivers meet, three springs, a shrine gate
      for (const i of [0, 2, 4]) water(ctx, smooth([...mouth(e[i]!), dir(i, 14, 0.2), dir(i, 4, 0)]), RIVER, rng, { quiet: quietNear(p) });
      const s = rng() * 1e6;
      stillWater(ctx, () => blob(ctx, 0, 0, 5.6, rngFrom(s), 0.15, 8), 0, 0, 6);
      for (const i of [1, 3, 5]) riverEnd(ctx, p, e[i]!, 10, rng, { dress: i === 3 ? 'reeds' : 'rocks' });
      torii(ctx, dir(1, 17.5, 0.5).x, dir(1, 17.5, 0.5).z, 7.5, 0);
      pine(ctx, dir(3, 17, 0.52).x, dir(3, 17, 0.52).z, 8, 0.7, rng); pine(ctx, dir(5, 17.5, 0.5).x, dir(5, 17.5, 0.5).z, 7.5, -0.3, rng);
      break;
    }
    default: { // the other three bends, a grove and mist
      riverJoin(ctx, p, e[1]!, e[2]!, 17, rng); riverJoin(ctx, p, e[3]!, e[4]!, 17, rng); riverJoin(ctx, p, e[5]!, e[0]!, 17, rng);
      pine(ctx, -4.5, 1, 9.5, -0.2, rng); pine(ctx, 4.5, -2.5, 8.5, 0.35, rng); pine(ctx, 1, 6.5, 7.5, 0.1, rng);
      mist(ctx, 1, -9, 19, -0.05, 2); mist(ctx, -2, 12.5, 15, 0.04, 2);
      crane(ctx, dir(2, 19, 0.52).x, dir(2, 19, 0.52).z, 6, -0.6);
    }
  }
}

// ── The design ──────────────────────────────────────────────────────────────────────────────────

/** A table of dark lacquer, with the faint flecks of gold dust. */
function lacquer(ctx: CanvasRenderingContext2D, px: number): void {
  const g = ctx.createLinearGradient(0, 0, px, px);
  g.addColorStop(0, '#2a1d1a'); g.addColorStop(0.5, '#33221e'); g.addColorStop(1, '#2a1d1a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, px, px);
  const r = rngFrom(77);
  for (let i = 0; i < 900; i++) { ctx.fillStyle = `rgba(214,172,84,${0.08 + r() * 0.22})`; ctx.fillRect(r() * px, r() * px, 1 + r() * 1.6, 1 + r() * 1.6); }
}

const design: FlatDesign = {
  type: 'flat', id: 'flat-woodblock', name: 'Floating World', group: 'other',
  blurb: 'A Japanese woodblock print: paper-coloured land, indigo rivers that run on from piece to piece, pines, rice terraces and drifting mist. The buildings are seen from above, from a water mill with one wheel to a castle of many tiers; the mine is a terraced mountain pit.',
  variants: { blank: 6, plateFact: 2, sphereFact: 2, tesseractFact: 2, powerPlant: 2 },
  look: { core: '#d9cba6', cutLine: 0.28, faceRoughness: 0.9, table: { paint: lacquer, size: 420, roughness: 0.35 }, background: '#1c1412' },
  draw(ctx, p, variant, rng) {
    const seed = Math.floor(rng() * 1e6), r2 = rngFrom(seed + 41);
    ground(ctx, p, seed);
    if (p.kind === 'blank') { blank(ctx, p, variant, r2); for (const q of beltPorts(p)) pool(ctx, q.hole.x, q.hole.z); paperGrain(ctx, p, seed, r2); }
    else if (p.mineSlots.length > 0) drawMine(ctx, p, r2, seed);
    else drawBuilding(ctx, p, variant, r2, seed);
  },
};
export default design;
