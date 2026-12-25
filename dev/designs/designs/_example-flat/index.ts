// A deliberately plain flat design: proves the interface, and shows the least a design must do.
// Folders whose name starts with "_" are not listed in the viewer; open with ?design=_example-flat.

import { bolt, css, fillFace, icon, paintField, plus, ramp, stackedSquares, strokeStub } from '../../lib/flat';
import { edgeSymmetricNoise } from '../../lib/noise';
import type { FlatDesign, Material } from '../../lib/types';

const GREEN: Record<Material, string> = { ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218' };
const sand = ramp([[0.2, '#b98f5e'], [0.5, '#d2ae7c'], [0.8, '#e6cda0']]);

const design: FlatDesign = {
  type: 'flat', id: '_example-flat', name: 'Example (flat)', group: 'other',
  blurb: 'Plain sand with the symbols of today: only there to prove the viewer.',
  variants: { blank: 2 },
  draw(ctx, p, variant, rng) {
    // Ground: the same along every edge of every piece, free inside.
    const seed = Math.floor(rng() * 1e6), n = edgeSymmetricNoise(p, { size: 22, seed });
    fillFace(ctx, p, '#d2ae7c');
    paintField(ctx, p, (x, z) => sand(n(x, z)));
    // Belt holes as quiet dots.
    for (const q of p.ports) if (q.role === 'belt') { ctx.beginPath(); ctx.arc(q.hole.x, q.hole.z, 1.6, 0, Math.PI * 2); ctx.fillStyle = 'rgba(80,50,25,0.35)'; ctx.fill(); }
    if (p.kind === 'blank') {
      if (variant === 1) { ctx.beginPath(); ctx.arc(4, -3, 9, 0, Math.PI * 2); ctx.fillStyle = 'rgba(120,80,45,0.35)'; ctx.fill(); }
      return;
    }
    if (p.mineSlots.length > 0) {
      const c = p.hexCentres[0]!;
      ctx.strokeStyle = '#2a2320'; ctx.lineWidth = 6;
      for (const q of p.ports) if (q.role === 'ore_output' && q.x < 0) { ctx.beginPath(); ctx.moveTo(c.x, c.z); ctx.lineTo(q.x, q.z); ctx.stroke(); }
      for (const q of p.ports) if (q.role === 'ore_output' && q.x >= 0) { ctx.beginPath(); ctx.moveTo(c.x, c.z); ctx.quadraticCurveTo(q.x - q.nx * 25, q.z - q.nz * 25, q.x, q.z); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(c.x, c.z, 15, 0, Math.PI * 2); ctx.fillStyle = '#2a2320'; ctx.fill();
      for (const s of p.mineSlots) {
        if (s.what === 'resource') icon(ctx, s.material!, s.x, s.z, 15, { fill: GREEN[s.material!], stroke: '#fff', width: 0.6 });
        else stackedSquares(ctx, s.x, s.z, s.squares!, 20, { fill: '#1690d2', stroke: '#fff', width: 0.5 });
        plus(ctx, s.x, s.z, 7, '#161616');
      }
      return;
    }
    // Buildings: today's bars, square and symbols.
    for (const s of p.stubs) strokeStub(ctx, s, { color: '#2a2320', out: 0.5, into: 1, arrow: '#f3ead6' });
    const { halfX, halfZ } = p.moduleSquare!;
    ctx.fillStyle = '#f3ead6'; ctx.strokeStyle = '#2a2320'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.rect(-halfX, -halfZ, halfX * 2, halfZ * 2); ctx.fill(); ctx.stroke();
    if (p.recipe) icon(ctx, p.recipe.product, 24, -5, 11, { fill: GREEN[p.recipe.product] });
    for (let i = 0; i < p.power; i++) bolt(ctx, -11, -8 + i * 8, 7, { fill: '#ffd21a', stroke: css([60, 40, 10]), width: 0.35 });
    if (p.kind === 'powerPlant') { bolt(ctx, 23, -2, 13, { fill: '#ffd21a', stroke: css([60, 40, 10]), width: 0.5 }); plus(ctx, 29, -8, 5, '#161616'); }
  },
};
export default design;
