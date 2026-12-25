// Rust Frontier: a low-poly canyon world of red mesas, timber and riveted iron. See pieces.ts (the
// board pieces), parts.ts (belts, Control Modules and the other loose parts) and materials.ts.

import type * as THREE from 'three';
import type { SolidDesign } from '../../lib/types';
import { TOP } from '../_shared-C/kit';
import { BELT, SPEED, SURFACE, runBelts } from './materials';
import { parts } from './parts';
import { MEEPLE, buildPiece, seats } from './pieces';

/** The table: the canyon floor at dusk, in bands of strata. */
function paintTable(g: CanvasRenderingContext2D, px: number): void {
  let a = 977;
  const r = (): number => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
  g.fillStyle = '#3a2220'; g.fillRect(0, 0, px, px);
  for (let i = 0; i < 26; i++) {
    const y = r() * px, h = 14 + r() * 60;
    g.fillStyle = i % 3 === 0 ? 'rgba(86,46,38,0.55)' : i % 3 === 1 ? 'rgba(40,22,22,0.5)' : 'rgba(64,34,30,0.5)';
    g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= px; x += px / 8) g.lineTo(x, y + Math.sin((x / px) * Math.PI * 2 * (1 + (i % 3))) * 16);
    g.lineTo(px, y + h); g.lineTo(0, y + h); g.fill();
  }
  for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${90 + r() * 40},${50 + r() * 20},${40 + r() * 16},0.35)`; g.fillRect(r() * px, r() * px, 2, 2); }
}

function animate(root: THREE.Object3D, t: number): void {
  root.traverse((o) => {
    if (o.name === 'smoke') {
      o.children.forEach((c, i) => {
        const k = (t * 0.2 + i / o.children.length) % 1, s = (0.4 + k * 0.75) * Math.min(1, (1 - k) * 4);
        c.position.set(k * 1.6 + Math.sin(k * 5 + i) * 0.4, k * 5.5, k * 0.6);
        c.scale.setScalar(Math.max(0.001, s));
        c.rotation.y = k * 2 + i;
      });
    } else if (o.name === 'spin') o.rotation.y = t * 0.45;
    else if (o.name === 'spinIn') o.rotation.set(t * 0.8, t * 1.1, 0);
    else if (o.name === 'mill') o.rotation.z = -t * 1.1;
  });
}

const design: SolidDesign = {
  type: 'solid', id: 'solid-redrock', name: 'Rust Frontier', group: 'planet',
  blurb: 'A low-poly canyon world in evening light: dusty ground, terraced red mesas, timber and riveted iron. Every works stands on stilts so the belts, trays of painted iron slats on trestles, run openly underneath; a mesa in a belt\'s way is cut through by a canyon.',
  variants: { blank: 5, plateFact: 2, sphereFact: 2, tesseractFact: 2, powerPlant: 2 },
  look: {
    toneMapping: 'neutral', exposure: 1, background: '#22121a', environment: 0.3,
    table: { paint: paintTable, size: 640, roughness: 1 },
    sun: { color: '#ffe4c4', intensity: 2.8, az: -32, el: 44 },
    sky: { color: '#cdbcf0', ground: '#9a5238', intensity: 1.0 },
    fill: { color: '#a48fe0', intensity: 0.5, az: 138, el: 32 },
  },
  beltSize: BELT, beltSurface: SURFACE, beltSpeed: SPEED,
  build: buildPiece,
  parts,
  moduleSeats: seats,
  meepleSpot: (p, slot) => {
    const s = p.mineSlots[slot];
    return s ? { x: s.x, z: s.z, y: TOP + 1.05 } : { ...MEEPLE, y: TOP };
  },
  materialSpot: (_p, s) => ({ x: s.material.x, z: s.material.z, y: TOP + SURFACE }),
  teleporterY: TOP,
  update(root, t, what) {
    if (what === 'belt') runBelts(t);
    else if (what === 'piece' || what === 'material') animate(root, t);
  },
};
export default design;
