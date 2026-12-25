// Frost Moon: an ice moon at night under an aurora. The ground is snow with light under it, the
// buildings are ice you can see through, the belts are ribbons of light.

import { makeRng } from '../../lib/noise';
import type { SolidDesign } from '../../lib/types';
import { TAU } from '../_shared-D/kit';
import { BELT, FLOAT, SPEED, TOP } from './world';
import { buildPiece, liftOverChannels, seats } from './pieces';
import { parts, runRibbons } from './parts';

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
  blurb: 'An ice moon at night under an aurora: snow with light running beneath it, buildings of ice and glass whose works glow inside them. Belts are ribbons of coloured light that throw their colour on the snow and stay in sight all the way through the buildings; Control Modules are crystals that light the ice under them.',
  variants: { blank: 6, plateFact: 3, sphereFact: 3, tesseractFact: 2, powerPlant: 2 },
  look: {
    toneMapping: 'neutral', exposure: 1.0, background: '#05070f', environment: 0.5,
    sun: { color: '#dfe9ff', intensity: 0.56, az: -40, el: 50 },
    sky: { color: '#a8f0dc', ground: '#6a5a9a', intensity: 0.33 },
    fill: { color: '#b98cff', intensity: 0.42, az: 135, el: 26 },
    table: { paint: table, size: 700, roughness: 0.35, metalness: 0.2 },
  },
  beltSize: BELT, beltSurface: FLOAT, beltSpeed: SPEED,
  build: buildPiece,
  parts,
  moduleSeats: p => seats(p),
  meepleSpot: (p, slot) => { const s = p.mineSlots[slot] ?? p.meeple ?? { x: 0, z: 0 }; return { x: s.x, z: s.z, y: p.mineSlots.length > 0 ? TOP + 0.6 : TOP }; },
  materialSpot: (_p, s) => ({ x: s.material.x, z: s.material.z, y: TOP + 0.9 }),
  beltLift: liftOverChannels,
  update(root, t, what) {
    if (what === 'belt') { runRibbons(t); return; }
    if (what === 'piece') {
      for (const c of root.children) {
        if (c.name === 'turn') c.rotation.y = t * 0.7;
        else if (c.name === 'arcsA') c.visible = Math.sin(t * 9) > -0.2 && Math.floor(t * 2.3) % 2 === 0;
        else if (c.name === 'arcsB') c.visible = Math.sin(t * 11) > -0.2 && Math.floor(t * 2.3) % 2 === 1;
        else {
          const k = c.children[0];
          if (k?.name === 'spin') k.rotation.y = t * 0.6;
          else if (k?.name === 'rings') k.rotation.y = -t * 0.35;
          else if (k?.name === 'cap') { k.rotation.y = t * 0.8; k.position.y += 0; c.position.y = Math.sin(t * 1.3) * 0.7; }
        }
      }
      return;
    }
    if (what === 'material') { const turn = root.getObjectByName('turn'); if (turn) turn.rotation.y = t * 0.8; return; }
    if (what === 'teleporter') { const f = root.getObjectByName('film'); if (f) f.rotation.x = t * 1.4; return; }
    if (what === 'startingPlayer') { const s = root.getObjectByName('star'); if (s) s.rotation.y = t * 0.9; }
  },
};
export default design;
