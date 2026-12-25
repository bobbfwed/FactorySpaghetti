// One-Eyed Tom's Landing: a cartoon in toon shading and ink outlines. Everything on the asteroid
// is cargo Tom threw at it: it lies crooked in its own crater and has been patched into a factory.

import * as THREE from 'three';
import { makeRng } from '../../lib/noise';
import type { SolidDesign } from '../../lib/types';
import { TAU } from '../_shared-D/kit';
import { BELT, C, CLOTH, SPEED, TOP } from './world';
import { buildPiece, liftOverChutes, seats } from './pieces';
import { parts, runCloth } from './parts';

/** The table: the dark side of the asteroid, doodled with craters and a few stars of dust. */
function table(g: CanvasRenderingContext2D, px: number): void {
  const r = makeRng(404);
  g.fillStyle = '#4c4059'; g.fillRect(0, 0, px, px);
  const wrap = (x: number, y: number, s: number, f: (x: number, y: number) => void): void => { for (const dx of [-px, 0, px]) for (const dy of [-px, 0, px]) if (x + dx > -s && x + dx < px + s && y + dy > -s && y + dy < px + s) f(x + dx, y + dy); };
  for (let i = 0; i < 70; i++) { const x = r() * px, y = r() * px, s = 30 + r() * 110, light = r() < 0.5; wrap(x, y, s, (a, b) => { g.fillStyle = light ? 'rgba(120,104,138,0.16)' : 'rgba(40,30,52,0.16)'; g.beginPath(); g.ellipse(a, b, s, s * 0.6, r() * 3, 0, TAU); g.fill(); }); }
  g.lineCap = 'round';
  for (let i = 0; i < 34; i++) {
    const x = r() * px, y = r() * px, s = 7 + r() * r() * 46;
    wrap(x, y, s * 1.5, (a, b) => {
      g.fillStyle = 'rgba(44,33,58,0.5)'; g.beginPath(); g.ellipse(a, b, s, s * 0.94, 0, 0, TAU); g.fill();
      g.strokeStyle = '#2b2233'; g.lineWidth = 1.2 + s * 0.07; g.beginPath(); g.ellipse(a, b, s, s * 0.94, 0, 0, TAU); g.stroke();
      g.strokeStyle = 'rgba(150,134,168,0.75)'; g.lineWidth = 1 + s * 0.06; g.beginPath(); g.arc(a, b, s * 1.16, 0.5, 2.3); g.stroke();
    });
  }
  for (let i = 0; i < 260; i++) { g.fillStyle = i % 4 ? 'rgba(34,26,44,0.55)' : 'rgba(160,146,178,0.6)'; g.beginPath(); g.arc(r() * px, r() * px, 0.8 + r() * 1.8, 0, TAU); g.fill(); }
  for (let i = 0; i < 60; i++) { const x = r() * px, y = r() * px, a = r() * 3; g.strokeStyle = 'rgba(34,26,44,0.5)'; g.lineWidth = 1.4; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x + k * 5 * Math.sin(a), y - k * 5 * Math.cos(a)); g.lineTo(x + k * 5 * Math.sin(a) + Math.cos(a) * (16 - k * 4), y - k * 5 * Math.cos(a) + Math.sin(a) * (16 - k * 4)); g.stroke(); } }
}

const design: SolidDesign = {
  type: 'solid', id: 'solid-wreck', name: "One-Eyed Tom's Landing", group: 'planet',
  blurb: 'A cartoon in ink outlines: every factory is cargo that crash-landed in its own crater (a container, a capsule, a rocket, a satellite) and was patched into working order. Belts are painted sailcloth on plank beds and punch ragged holes straight through the hulls.',
  variants: { blank: 6, plateFact: 3, sphereFact: 3, tesseractFact: 2, powerPlant: 2 },
  look: {
    toneMapping: 'none', exposure: 1, background: '#2f2540', environment: 0,
    sun: { color: '#fff3df', intensity: 1.72, az: -42, el: 52 },
    sky: { color: '#efe6fa', ground: '#c9b79f', intensity: 1.44 },
    fill: { intensity: 0 },
    table: { paint: table, size: 520, roughness: 1 },
  },
  beltSize: BELT, beltSurface: CLOTH, beltSpeed: SPEED,
  build: buildPiece,
  parts,
  moduleSeats: p => seats(p),
  meepleSpot: (p, slot) => { const s = p.mineSlots[slot] ?? p.meeple ?? { x: 0, z: 0 }; return { x: s.x, z: s.z, y: p.mineSlots.length > 0 ? TOP + 0.8 : TOP }; },
  materialSpot: (_p, s) => ({ x: s.material.x, z: s.material.z, y: TOP + CLOTH }),
  beltLift: liftOverChutes,
  update(root, t, what) {
    if (what === 'belt') { runCloth(t); return; }
    if (what === 'piece') {
      for (const c of root.children) {
        if (c.name === 'smoke') {
          const ph = c.position.x * 0.37 + c.position.z * 0.21, s = (c.userData['size'] as number | undefined) ?? (c.userData['size'] = c.scale.x) as number;
          c.scale.set(s * (1 + 0.1 * Math.sin(t * 1.9 + ph)), s * (1 + 0.16 * Math.sin(t * 1.3 + ph + 1)), s * (1 + 0.1 * Math.cos(t * 1.7 + ph)));
          c.rotation.y = Math.sin(t * 0.5 + ph) * 0.5;
        } else if (c.children[0]?.name === 'spin') c.children[0].rotation.y = t * 0.9;
      }
      return;
    }
    if (what === 'material') { const turn = root.getObjectByName('turn'); if (turn) turn.rotation.y = t * 0.8; return; }
    if (what === 'teleporter') { const s = root.getObjectByName('swirl'); if (s) s.rotation.x = -t * 2.2; }
  },
};
export default design;
void THREE; void C;
