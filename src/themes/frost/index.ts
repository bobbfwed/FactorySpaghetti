// Frost Moon: an ice moon at night under an aurora. The ground is snow, the buildings are faceted
// ice with a light of their own kind in them, the belts are ribbons of light.
//
// Built for a phone: five shared materials in all (world.ts), no see-through glass and no shader
// that cuts tunnels, a near and a far detail for every piece and part, and motion only through
// `tick` (the ribbons' arrows) and one turning heart in each Tesseract Factory.

import { makeRng } from '../lib/noise';
import type { SolidDesign } from '../lib/types';
import { TAU } from '../shared-frost/kit';
import { BELT, FLOAT, SPEED, TOP, runRibbons } from './world';
import { buildPiece, seats } from './pieces';
import { parts } from './parts';
import { FIELD, teleporterSpot } from './plan';
import { panelTop } from '../lib/solarField';

/** The table: black ice with the aurora lying in it. */
function table(g: CanvasRenderingContext2D, px: number): void {
  const r = makeRng(9);
  g.fillStyle = '#070b18'; g.fillRect(0, 0, px, px);
  g.globalCompositeOperation = 'lighter';
  const wrap = (x: number, y: number, s: number, f: (x: number, y: number) => void): void => { for (const dx of [-px, 0, px]) for (const dy of [-px, 0, px]) if (x + dx > -s && x + dx < px + s && y + dy > -s && y + dy < px + s) f(x + dx, y + dy); };
  for (let i = 0; i < 26; i++) {
    const x = r() * px, y = r() * px, s = 120 + r() * 260, col = (['40,200,150', '40,150,210', '120,80,210', '30,170,170'] as const)[i % 4]!, a = r() * 3;
    wrap(x, y, s, (cx, cy) => {
      g.save(); g.translate(cx, cy); g.rotate(a); g.scale(1, 0.32);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, s);
      gr.addColorStop(0, `rgba(${col},0.16)`); gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, s, 0, TAU); g.fill();
      g.restore();
    });
  }
  g.globalCompositeOperation = 'source-over';
  // Cracks in the ice, a little frost.
  g.lineCap = 'round';
  for (let i = 0; i < 40; i++) {
    let x = r() * px, y = r() * px, a = r() * TAU;
    g.strokeStyle = 'rgba(150,190,230,0.13)'; g.lineWidth = 1 + r() * 1.5;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 7; k++) { a += (r() - 0.5) * 1.0; x += Math.cos(a) * 34; y += Math.sin(a) * 34; g.lineTo(x, y); }
    g.stroke();
  }
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(210,230,255,${0.1 + r() * 0.3})`; g.beginPath(); g.arc(r() * px, r() * px, 0.6 + r() * 1.2, 0, TAU); g.fill(); }
}

const design: SolidDesign = {
  type: 'solid', id: 'solid-ice', name: 'Frost Moon', group: 'planet',
  blurb: 'An ice moon at night under an aurora: calm dark snow, buildings cut from faceted ice under caps of snow, each kind with its own plan and its own light (lamp-light, pearl, a green heart, gold); a Power Plant is a field of dark glass panels with lines of gold light. Belts are ribbons of colored light that throw their color on the snow and run under the snow where a building stands; Control Modules are crystals that lock into sockets. A claimed building is edged in its owner\'s light.',
  variants: { blank: 6, plateFact: 3, sphereFact: 3, tesseractFact: 2, powerPlant: 2 },
  look: {
    toneMapping: 'neutral', exposure: 1.0, background: '#05070f', environment: 0.5,
    sun: { color: '#dfe9ff', intensity: 0.95, az: -40, el: 46 },
    sky: { color: '#8fe8d0', ground: '#5a4a8a', intensity: 0.24 },
    fill: { color: '#b07cff', intensity: 0.55, az: 135, el: 24 },
    table: { paint: table, size: 700, roughness: 0.35, metalness: 0.2 },
  },
  beltSize: BELT, beltSurface: FLOAT, beltSpeed: SPEED,
  build: buildPiece,
  parts,
  moduleSeats: p => seats(p),
  meepleSpot: (p, slot) => { const s = p.mineSlots[slot] ?? p.meeple ?? { x: 0, z: 0 }; return { x: s.x, z: s.z, y: p.mineSlots.length > 0 ? TOP + 0.8 : TOP }; },
  materialSpot: (p, s) => ({ x: s.material.x, z: s.material.z, y: TOP + 0.9, ...(p.kind === 'powerPlant' ? { beside: panelTop(TOP, FIELD) } : {}) }),
  underground: true, teleporterSpot,
  /** Once a frame: the arrows run along every ribbon (one texture offset). */
  tick: runRibbons,
  update(root, t, what) {
    // The ribbons again, for a renderer that does not call tick yet: setting the offset twice costs nothing.
    if (what === 'belt') { runRibbons(t); return; }
    if (what === 'piece') { if (root.name !== 'tesseractFact') return; const spin = root.getObjectByName('spin'); if (spin) spin.rotation.y = t * 0.6; return; }
    if (what === 'startingPlayer') { const s = root.getObjectByName('star'); if (s) s.rotation.y = t * 0.9; }
  },
};
export default design;
