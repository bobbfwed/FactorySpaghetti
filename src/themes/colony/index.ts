// Regolith Colony: a near-future lunar base on asteroid A535b88R. See pieces.ts (the board pieces),
// parts.ts (belts, Control Modules and the other loose parts) and materials.ts.

import type { SolidDesign } from '../lib/types';
import { TOP } from '../shared-colony/kit';
import { BELT, SPEED, SURFACE, runBelts } from './materials';
import { parts } from './parts';
import { MEEPLE, buildPiece } from './pieces';
import { FIELD, teleporterSpot } from './plan';
import { panelTop } from '../lib/solarField';
import { seats } from './seats';

/** The table: the dark plain the base stands on, under a black sky. */
function paintTable(g: CanvasRenderingContext2D, px: number): void {
  let a = 4242;
  const r = (): number => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
  g.fillStyle = '#17181b'; g.fillRect(0, 0, px, px);
  for (let i = 0; i < 14000; i++) { const v = 22 + Math.floor(r() * 22); g.fillStyle = `rgba(${v},${v},${v + 3},0.6)`; g.fillRect(r() * px, r() * px, 2, 2); }
  for (let i = 0; i < 60; i++) {
    const x = r() * px, y = r() * px, q = 3 + r() * r() * 16;
    for (const [dx, dy] of [[0, 0], [px, 0], [-px, 0], [0, px], [0, -px]] as const) {
      g.fillStyle = 'rgba(14,15,17,0.7)'; g.beginPath(); g.arc(x + dx, y + dy, q, 0, 7); g.fill();
      g.strokeStyle = 'rgba(44,45,50,0.8)'; g.lineWidth = 1.2; g.beginPath(); g.arc(x + dx, y + dy, q, 3.6, 6.3); g.stroke();
    }
  }
}

const design: SolidDesign = {
  type: 'solid', id: 'solid-colony', name: 'Regolith Colony', group: 'planet',
  blurb: 'A near-future lunar base: cratered gray regolith, white and gold-foil hulls, domes, and fields of solar panels for Power Plants, in hard sunlight. Belts are conveyors in their owner\'s color; where a building stands they run under the ground, their path showing faintly through it. A claimed building wears its owner\'s color on the band round its walls.',
  variants: { blank: 5, plateFact: 2, sphereFact: 2, tesseractFact: 2, powerPlant: 2 },
  look: {
    toneMapping: 'neutral', exposure: 1.02, background: '#050609', environment: 0.5,
    table: { paint: paintTable, size: 520, roughness: 1 },
    sun: { color: '#fff5e6', intensity: 4, az: -58, el: 25 },
    sky: { color: '#b9cbee', ground: '#34363d', intensity: 0.34 },
    fill: { color: '#9db6e6', intensity: 0.38, az: 105, el: 30 },
  },
  beltSize: BELT, beltSurface: SURFACE, beltSpeed: SPEED,
  build: buildPiece,
  parts,
  moduleSeats: seats,
  meepleSpot: (p, slot) => {
    const s = p.mineSlots[slot];
    return s ? { x: s.x, z: s.z, y: TOP + 0.75 } : { ...MEEPLE, y: TOP };
  },
  materialSpot: (p, s) => ({ x: s.material.x, z: s.material.z, y: TOP + SURFACE, ...(p.kind === 'powerPlant' ? { beside: panelTop(TOP, FIELD) } : {}) }),
  underground: true,
  teleporterY: TOP, teleporterSpot,
  // The conveyors run: one texture offset for all of them.
  tick: runBelts,
  // The nested cube turns: on the Tesseract Factories, and the Tesseract itself.
  update(root, t, what) {
    if (what !== 'piece' && what !== 'material') return;
    const spin = root.getObjectByName('spin');
    if (spin) spin.rotation.y = t * 0.5;
  },
};
export default design;
