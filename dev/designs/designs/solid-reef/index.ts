// Deep Reef: a sea floor of rippled sand under moving light. Buildings have grown on outcrops of
// rock (a clam that presses plates, a garden of pearl-making anemones, a palace of coral, a vent
// that breathes light); belts are ribbon eels that swim through arched swim-throughs in the rock;
// Control Modules are pearls that settle into open clams.

import * as THREE from 'three';
import { makeRng } from '../../lib/noise';
import type { SolidDesign } from '../../lib/types';
import { GROOVE, TOP } from './ground';
import { animate } from './life';
import { SPEED, parts, runBelts } from './parts';
import { BELT, buildPiece, perchOf, seatsOf } from './pieces';

/** Light through the waves: a net of bright lines, thrown down by two lamps that drift against each other. */
const lights: THREE.SpotLight[] = [];
let snow: THREE.Points | null = null;
function caustics(seed: number): THREE.CanvasTexture {
  const px = 2048, cell = 21, c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d')!, rng = makeRng(seed), n = Math.ceil(px / cell) + 2;
  g.fillStyle = '#3d4a4c'; g.fillRect(0, 0, px, px);
  // A net of light: the outline of every cell of a jittered grid, soft and bright where lines meet.
  const pt = Array.from({ length: n * n }, (_, i) => ({ x: ((i % n) - 0.5 + (rng() - 0.5) * 0.9) * cell, y: (Math.floor(i / n) - 0.5 + (rng() - 0.5) * 0.9) * cell }));
  g.lineJoin = 'round'; g.lineCap = 'round';
  for (const [w, a, blur] of [[9, 0.24, 7], [2.6, 0.7, 0.9]] as const) {
    g.strokeStyle = `rgba(235,255,250,${a})`; g.lineWidth = w; g.filter = blur ? `blur(${blur}px)` : 'none';
    g.beginPath();
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const p = pt[j * n + i]!, q = pt[j * n + i + 1]!, r = pt[(j + 1) * n + i]!, m = (a0: { x: number; y: number }, b0: { x: number; y: number }): [number, number] => [(a0.x + b0.x) / 2 + (rng() - 0.5) * cell * 0.5, (a0.y + b0.y) / 2 + (rng() - 0.5) * cell * 0.5];
      const [ax, ay] = m(p, q), [bx, by] = m(p, r);
      g.moveTo(p.x, p.y); g.quadraticCurveTo(ax, ay, q.x, q.y); g.moveTo(p.x, p.y); g.quadraticCurveTo(bx, by, r.x, r.y);
    }
    g.stroke();
  }
  g.filter = 'none';
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function scenery(scene: THREE.Scene): void {
  lights.length = 0;
  for (const [i, seed] of [3].entries()) {
    const l = new THREE.SpotLight('#e2fffb', 2.3, 0, 0.5, 0.25, 0);
    l.position.set(i ? 90 : -70, 1500, i ? -60 : 80);
    l.target.position.set(0, 0, 0);
    l.map = caustics(seed);
    // The picture is only thrown as far as the lamp's (unused) shadow camera sees.
    l.shadow.camera.near = 50; l.shadow.camera.far = 4000;
    l.shadow.camera.updateProjectionMatrix();
    scene.add(l, l.target);
    lights.push(l);
  }
  // Motes drifting in the water.
  const n = 420, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const r = (k: number): number => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); }; pos.set([(r(1) - 0.5) * 1100, 8 + r(2) * 90, (r(3) - 0.5) * 900], i * 3); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  snow = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#e8fbff', size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.5, depthWrite: false }));
  scene.add(snow);
}

let last = -1;
const design: SolidDesign = {
  type: 'solid', id: 'solid-reef', name: 'Deep Reef', group: 'other',
  blurb: 'A sea floor of rippled sand under moving light: buildings grown on rock (a clam press, a pearl garden, a coral palace, a glowing vent), ribbon eels for belts that swim through arches in the rock, and pearls in open clams for Control Modules.',
  variants: { blank: 5, plateFact: 2, sphereFact: 2, tesseractFact: 2, powerPlant: 2 },
  look: {
    table: { color: '#0a4558', roughness: 0.96 }, background: '#052c3a', toneMapping: 'neutral', exposure: 1, environment: 0.3,
    sun: { color: '#fff6e4', intensity: 1.1, az: -32, el: 62 }, sky: { color: '#c2f0f2', ground: '#4c8c8e', intensity: 0.48 }, fill: { color: '#9fe8ff', intensity: 0.15, az: 127, el: 31 },
    scenery,
  },
  beltSize: BELT, beltSurface: 2.3, beltSpeed: SPEED,
  build: buildPiece,
  parts,
  moduleSeats: p => seatsOf(p),
  meepleSpot(p, slot) {
    const s = p.mineSlots[slot];
    if (s) return { x: s.x, z: s.z, y: TOP + 0.1 };
    return perchOf(p) ?? { x: 0, z: 0, y: TOP };
  },
  materialSpot: (_p, s) => ({ x: s.material.x, z: s.material.z, y: TOP - GROOVE + 0.1 }),
  teleporterY: TOP - GROOVE + 0.1,
  update(root, t, what) {
    if (what === 'belt') runBelts(t); else animate(root, t);
    if (t !== last) {
      last = t;
      lights.forEach((l, i) => { const a = t * (i ? -0.11 : 0.14) + i * 2; l.position.set(Math.cos(a) * 120 + (i ? 60 : -60), 1500, Math.sin(a) * 120); l.target.position.set(Math.sin(a * 0.7) * 30, 0, Math.cos(a * 0.6) * 30); l.target.updateMatrixWorld(); });
      if (snow) snow.position.set(Math.sin(t * 0.07) * 14, Math.sin(t * 0.11) * 3, Math.cos(t * 0.05) * 14);
    }
  },
};
export default design;
