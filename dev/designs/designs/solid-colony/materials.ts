// Regolith Colony: its materials and textures. Made once and shared by every piece and part.

import * as THREE from 'three';
import { canvasTexture } from '../../lib/solid';
import { makeRng } from '../../lib/noise';

/** The colony's conveyor: 9 mm wide trough, the band 1.3 mm up. */
export const BELT = { width: 9, height: 2 };
export const SURFACE = 1.3;
export const SPEED = 15;
/** Across the conveyor, left to right as it runs: wall, rail top, inner wall, band, inner wall, rail top, wall. */
export const TROUGH: readonly (readonly [number, number])[] = [[-4.5, 0], [-4.5, 2], [-3.45, 2], [-3.45, SURFACE], [3.45, SURFACE], [3.45, 2], [4.5, 2], [4.5, 0]];
/** Its length across, in mm, and how much of the band one picture covers. */
const ACROSS = 2 + 1.05 + 0.7 + 6.9 + 0.7 + 1.05 + 2, ALONG = 12;

// ── Ground ──────────────────────────────────────────────────────────────────────────────────────

const GRAIN_MM = 30;
/** Fine regolith: specks and pinprick pits, light enough to be multiplied onto the ground's own colours. */
const grain = canvasTexture(512, 512, (g, w, h) => {
  const r = makeRng(77);
  g.fillStyle = '#e4e4e4'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 26000; i++) {
    const v = 190 + Math.floor(r() * 65), s = r() < 0.9 ? 1 : 2;
    g.fillStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.5})`;
    g.fillRect(r() * w, r() * h, s, s);
  }
  for (let i = 0; i < 520; i++) {
    const x = r() * w, y = r() * h, q = 0.8 + r() * r() * r() * 4.5;
    g.fillStyle = `rgba(150,150,154,${0.2 + r() * 0.25})`; g.beginPath(); g.arc(x, y, q, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1; g.beginPath(); g.arc(x, y, q + 0.6, 0.6, 2.6); g.stroke();
  }
  // Small stones.
  for (let i = 0; i < 110; i++) {
    const x = r() * w, y = r() * h, q = 0.7 + r() * 1.5;
    g.fillStyle = 'rgba(110,110,114,0.6)'; g.beginPath(); g.ellipse(x + q * 0.5, y + q * 0.5, q * 1.1, q * 0.7, 0.6, 0, 7); g.fill();
    g.fillStyle = 'rgba(250,250,250,0.9)'; g.beginPath(); g.ellipse(x, y, q, q * 0.7, r() * 3, 0, 7); g.fill();
  }
}, { repeat: true });
grain.repeat.setScalar(1 / GRAIN_MM);
const grainBump = canvasTexture(512, 512, (g, w, h) => {
  const r = makeRng(77);
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 26000; i++) { const v = 100 + Math.floor(r() * 70), s = r() < 0.9 ? 1 : 2; g.fillStyle = `rgb(${v},${v},${v})`; r(); g.fillRect(r() * w, r() * h, s, s); }
  for (let i = 0; i < 520; i++) {
    const x = r() * w, y = r() * h, q = 0.8 + r() * r() * r() * 4.5;
    r();
    const gr = g.createRadialGradient(x, y, 0, x, y, q + 1.5);
    gr.addColorStop(0, '#303030'); gr.addColorStop(0.7, '#5a5a5a'); gr.addColorStop(0.85, '#b0b0b0'); gr.addColorStop(1, 'rgba(128,128,128,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, q + 1.5, 0, 7); g.fill();
  }
  for (let i = 0; i < 110; i++) { const x = r() * w, y = r() * h, q = 0.7 + r() * 1.5; g.fillStyle = '#e0e0e0'; g.beginPath(); g.ellipse(x, y, q, q * 0.7, r() * 3, 0, 7); g.fill(); }
}, { repeat: true, data: true });
grainBump.repeat.setScalar(1 / GRAIN_MM);

export const regolith = new THREE.MeshStandardMaterial({ name: 'regolith', vertexColors: true, roughness: 1, map: grain, bumpMap: grainBump, bumpScale: 1.1 });

// ── Hulls ───────────────────────────────────────────────────────────────────────────────────────

/** A panel with a seam round it and a few rivets: every face of a box becomes a hull panel. Its corner is plain white. */
const panel = canvasTexture(256, 256, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(70,80,96,0.5)'; g.lineWidth = 3; g.strokeRect(9, 9, w - 18, h - 18);
  g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1.5; g.strokeRect(12.5, 12.5, w - 25, h - 25);
  g.fillStyle = 'rgba(60,70,86,0.5)';
  for (const [x, y] of [[22, 22], [w - 22, 22], [22, h - 22], [w - 22, h - 22], [w / 2, 22], [w / 2, h - 22]] as const) { g.beginPath(); g.arc(x, y, 2.4, 0, 7); g.fill(); }
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(120,128,140,0.14)');
  g.fillStyle = gr; g.fillRect(12, 12, w - 24, h - 24);
}, { repeat: true });

/** White and grey painted hull, every colour through the vertices. */
export const paint = new THREE.MeshStandardMaterial({ name: 'paint', vertexColors: true, roughness: 0.55, metalness: 0.05, map: panel });
/** The same with every face flat: domes of flat panes, rocks. */
export const facets = new THREE.MeshStandardMaterial({ name: 'facets', vertexColors: true, roughness: 0.6, metalness: 0.05, flatShading: true });

const crinkle = canvasTexture(256, 256, (g, w, h) => {
  const r = makeRng(5);
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) {
    const x = r() * w, y = r() * h, v = Math.floor(60 + r() * 150);
    g.fillStyle = `rgba(${v},${v},${v},0.55)`;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 46, y + (r() - 0.5) * 46); g.lineTo(x + (r() - 0.5) * 46, y + (r() - 0.5) * 46); g.fill();
  }
}, { repeat: true, data: true });
/** Gold insulation foil. */
export const foil = new THREE.MeshStandardMaterial({ name: 'foil', color: '#d9a63a', metalness: 1, roughness: 0.34, bumpMap: crinkle, bumpScale: 2.2 });

/** Everything that shines by itself: windows, lamps, symbols, ribbons. Colours through the vertices. */
export const lamp = new THREE.MeshBasicMaterial({ name: 'lamp', vertexColors: true, toneMapped: false, side: THREE.DoubleSide });

const cells = canvasTexture(256, 256, (g, w, h) => {
  g.fillStyle = '#0d1430'; g.fillRect(0, 0, w, h);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) {
    const x = 6 + i * ((w - 8) / 6), y = 6 + j * ((h - 8) / 4), cw = (w - 8) / 6 - 4, ch = (h - 8) / 4 - 4;
    const gr = g.createLinearGradient(x, y, x + cw, y + ch);
    gr.addColorStop(0, '#22346e'); gr.addColorStop(1, '#131d44');
    g.fillStyle = gr; g.fillRect(x, y, cw, ch);
    g.strokeStyle = 'rgba(150,175,230,0.35)'; g.lineWidth = 1;
    for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(x + (cw * k) / 4, y); g.lineTo(x + (cw * k) / 4, y + ch); g.stroke(); }
  }
  g.strokeStyle = '#c9d0dc'; g.lineWidth = 5; g.strokeRect(2.5, 2.5, w - 5, h - 5);
});
/** Solar cells: one panel per face of a box. */
export const solar = new THREE.MeshStandardMaterial({ name: 'solar', map: cells, metalness: 0.55, roughness: 0.22 });

// ── Conveyors ───────────────────────────────────────────────────────────────────────────────────

const PX = 20, BW = Math.round(ALONG * PX), BH = Math.round(ACROSS * PX);
/** Rows of the picture for the parts of the trough, bottom up (v runs from the left wall to the right). */
const rows = (g: CanvasRenderingContext2D, wall: string, top: string, inner: string, band: (y: number, h: number) => void): void => {
  let v = 0;
  const strip = (mm: number, fill: string | null): void => { const y = BH - (v + mm) * PX; if (fill) { g.fillStyle = fill; g.fillRect(0, y, BW, mm * PX + 1); } else band(y, mm * PX); v += mm; };
  strip(2, wall); strip(1.05, top); strip(0.7, inner); strip(6.9, null); strip(0.7, inner); strip(1.05, top); strip(2, wall);
};
const chevron = (g: CanvasRenderingContext2D, y: number, h: number, x: number, len: number, thick: number, color: string): void => {
  g.strokeStyle = color; g.lineWidth = thick; g.lineJoin = 'miter'; g.lineCap = 'butt';
  g.beginPath(); g.moveTo(x - len / 2, y + h * 0.14); g.lineTo(x + len / 2, y + h / 2); g.lineTo(x - len / 2, y + h * 0.86); g.stroke();
};
const ribs = (g: CanvasRenderingContext2D, y: number, h: number, base: string, line: string): void => {
  g.fillStyle = base; g.fillRect(0, y, BW, h + 1);
  g.fillStyle = line;
  for (let x = 0; x < BW; x += 30) g.fillRect(x, y, 5, h + 1);
};

/** A player's belt: dark band and rails; the colour comes from the glow below. */
const beltMap = canvasTexture(BW, BH, g => rows(g, '#17181c', '#1d1f24', '#101114', (y, h) => ribs(g, y, h, '#2a2c32', '#383b43')), { repeat: true });
/** What glows in the owner's colour: the rails all along, a running light on them, and an arrow head on the band. */
const beltGlow = canvasTexture(BW, BH, (g) => {
  rows(g, '#9a9a9a', '#d8d8d8', '#3a3a3a', (y, h) => { g.fillStyle = '#424242'; g.fillRect(0, y, BW, h + 1); g.fillStyle = '#353535'; for (let x = 0; x < BW; x += 30) g.fillRect(x, y, 5, h + 1); chevron(g, y, h, BW * 0.5, 3.6 * PX, 1.15 * PX, '#f2f2f2'); });
  // The running lights, on both rail tops.
  g.fillStyle = '#ffffff';
  for (const mm of [2, 2 + 1.05 + 0.7 + 6.9 + 0.7]) g.fillRect(BW * 0.1, BH - (mm + 1.05) * PX, BW * 0.3, 1.05 * PX);
}, { repeat: true });
/** The building's own conveyors (inputs, outputs, ore tracks): light rails, white arrow heads, no colour. */
const stubMap = canvasTexture(BW, BH, g => rows(g, '#9ba1ab', '#d3d7dd', '#5d636d', (y, h) => { ribs(g, y, h, '#3b3e46', '#494d56'); chevron(g, y, h, BW * 0.5, 3.4 * PX, 1 * PX, '#aab0ba'); }), { repeat: true });
for (const t of [beltMap, beltGlow, stubMap]) t.repeat.set(1 / ALONG, 1 / ACROSS);

const belts = new Map<string, THREE.MeshStandardMaterial>();
/** The conveyor of one player colour. */
export function beltMaterial(color: string): THREE.MeshStandardMaterial {
  let m = belts.get(color);
  if (!m) belts.set(color, m = new THREE.MeshStandardMaterial({ name: 'belt', map: beltMap, emissive: color, emissiveMap: beltGlow, emissiveIntensity: 1.05, roughness: 0.6 }));
  return m;
}
export const stubMaterial = new THREE.MeshStandardMaterial({ name: 'stub', map: stubMap, roughness: 0.6 });

/** Moves every belt's band: call with the time in seconds. */
export function runBelts(t: number): void {
  const x = -((t * SPEED) / ALONG) % 1;
  beltMap.offset.x = x; beltGlow.offset.x = x;
}

const tints = new Map<string, THREE.MeshStandardMaterial>();
/** Glossy paint in a player's colour that glows a little: Control Modules, astronauts, Teleporters. */
export function playerPaint(color: string): THREE.MeshStandardMaterial {
  let m = tints.get(color);
  if (!m) tints.set(color, m = new THREE.MeshStandardMaterial({ name: 'player', color, emissive: color, emissiveIntensity: 0.28, roughness: 0.38, metalness: 0.1 }));
  return m;
}

// The colours used through the vertices.
export const C = {
  white: '#e4e7ea', shell: '#cfd4da', grey: '#a2a9b3', mid: '#7d858f', steel: '#555c66', dark: '#2b2f37', black: '#17191e',
  roof: '#b3b9c2', sign: '#1c2028', glassOff: '#263242',
  safety: '#ff6a2a', warm: '#ffd9a0', light: '#fff6e2', cold: '#d7f1ff', power: '#ffd21f', red: '#ff5a48', upgrade: '#2f97e8',
} as const;
