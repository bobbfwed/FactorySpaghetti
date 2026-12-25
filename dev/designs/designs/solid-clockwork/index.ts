// Clockwork: the board as the inside of a great brass-and-walnut clock. Tiles are figured walnut
// with brass inlay; buildings are open movements whose wheels really mesh and turn once a Control
// Module (a little enamel dial) is dropped into one of their rings; belts are enamelled link chains
// that run under the frames, between the pillars.

import type { SolidDesign } from '../../lib/types';
import { BED, BELT, STUB, TOP, buildPiece, perchOf, seatsOf } from './buildings';
import { animate } from './mats';
import { SPEED, parts, runBelts } from './parts';

const design: SolidDesign = {
  type: 'solid', id: 'solid-clockwork', name: 'Clockwork', group: 'other',
  blurb: 'The inside of a great brass-and-walnut clock: open movements with wheels that mesh and turn, enamel dials for Control Modules, and link chains for belts that run under the frames between the pillars.',
  variants: { blank: 5, plateFact: 2, sphereFact: 2, tesseractFact: 2, powerPlant: 2 },
  look: {
    table: { color: '#15120f', roughness: 0.85 }, background: '#0c0a09', toneMapping: 'neutral', exposure: 1, environment: 0.8,
    sun: { color: '#fff1d6', intensity: 2.1, az: -38, el: 56 }, sky: { color: '#fff3e0', ground: '#3a2a1c', intensity: 0.5 }, fill: { color: '#cfe0ff', intensity: 0.3, az: 127, el: 31 },
  },
  beltSize: BELT, beltSurface: BED, beltSpeed: SPEED,
  build: buildPiece,
  parts,
  moduleSeats: p => seatsOf(p),
  meepleSpot(p, slot) {
    const s = p.mineSlots[slot];
    if (s) return { x: s.x, z: s.z, y: TOP };
    return perchOf(p) ?? { x: 0, z: 0, y: TOP };
  },
  materialSpot: (_p, s) => ({ x: s.material.x, z: s.material.z, y: TOP + STUB }),
  teleporterY: TOP + STUB,
  update(root, t, what) {
    if (what === 'belt') runBelts(t); else animate(root, t);
  },
};
export default design;
