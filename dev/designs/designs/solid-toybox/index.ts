// Toy Box: a child's playroom. Painted wooden blocks on an oat felt mat, belts that are little slat
// conveyors running under arch blocks, number blocks for Control Modules. 3D, digital only.
// Open with /dev/designs.html?design=solid-toybox.

import type * as THREE from 'three';
import type { SolidDesign } from '../../lib/types';
import { blank } from './ground';
import { BELT, animate, building, seats } from './buildings';
import { SLOT_Y, animateMine, mine } from './mine';
import { SPEED, animatePart, parts, runBelts } from './parts';
import { TOP } from './kit';

/** Set to true to have every piece's triangle count written to the console. */
const DEBUG = false as boolean;

/** The floor of the playroom: oiled boards. */
function floor(g: CanvasRenderingContext2D, px: number): void {
  let seed = 7;
  const r = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  g.fillStyle = '#3a2c25'; g.fillRect(0, 0, px, px);
  const rows = 8, h = px / rows;
  for (let j = 0; j < rows; j++) {
    let x = -r() * px * 0.4;
    while (x < px) {
      const w = px * (0.28 + r() * 0.3), t = 0.9 + r() * 0.2;
      g.fillStyle = `rgb(${Math.round(74 * t)},${Math.round(56 * t)},${Math.round(47 * t)})`;
      g.fillRect(x, j * h, w - 1.5, h - 1.5);
      g.strokeStyle = 'rgba(30,18,10,0.22)'; g.lineWidth = 1;
      for (let k = 0; k < 7; k++) { const y = j * h + r() * h; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + w * 0.3, y + (r() - 0.5) * 6, x + w * 0.6, y + (r() - 0.5) * 6, x + w, y); g.stroke(); }
      x += w;
    }
  }
}

const design: SolidDesign = {
  type: 'solid', id: 'solid-toybox', name: 'Toy Box', group: 'other',
  blurb: 'A playroom floor: buildings stacked from painted wooden blocks on a felt mat, belts that are toy slat conveyors running under arch blocks in their own colour, number blocks dropped into sockets, a peg-doll worker and a glowing cube within a cube for a Tesseract.',
  variants: { blank: 6, plateFact: 2, sphereFact: 2, tesseractFact: 2, powerPlant: 2 },
  look: {
    background: '#2b211a', toneMapping: 'neutral', exposure: 1.02, environment: 0.5,
    table: { paint: floor, size: 520, roughness: 0.7 },
    sun: { color: '#fff3e2', intensity: 2.05, az: -34, el: 58 }, sky: { color: '#fff6ea', ground: '#8f7a66', intensity: 1.3 }, fill: { color: '#e9efff', intensity: 0.5, az: 130, el: 34 },
  },
  beltSize: BELT, beltSurface: 1.55, beltSpeed: SPEED,

  build(p, variant, rng, belts, filled) {
    const o = p.kind === 'blank' ? blank(p, variant, rng, belts) : p.mineSlots.length > 0 ? mine(p, rng) : building(p, variant, rng, belts, filled);
    if (DEBUG) { let n = 0, m = 0; o.traverse(c => { const g = (c as THREE.Mesh).geometry as THREE.BufferGeometry | undefined; if (g) { m++; n += (g.index ? g.index.count : g.getAttribute('position').count) / 3; } }); console.warn(`TRI ${p.kind} v${variant} belts ${belts.length} filled ${filled}: ${Math.round(n)} triangles, ${m} meshes`); }
    return o;
  },
  parts,
  moduleSeats: seats,
  meepleSpot: (p, slot) => {
    const s = p.mineSlots[slot];
    if (s) return { x: s.x, z: s.z, y: SLOT_Y };
    return p.kind === 'tesseractFact' ? { x: 15.2, z: -13.6, y: TOP + 11.5 } : { x: 0, z: 22.6, y: TOP };
  },
  materialSpot: (_p, s) => ({ x: s.material.x, z: s.material.z, y: TOP + 0.55 }),
  teleporterY: TOP + 0.5,
  update(root, t, what) {
    if (what === 'belt') runBelts(t);
    else if (what === 'piece') { animate(root, t); animateMine(root, t); }
    else animatePart(root, t, what);
  },
};
export default design;
