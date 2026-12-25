// Rust Frontier: its materials and colours. Everything is flat-shaded and coloured through the
// vertices, so a whole piece is a handful of meshes; only the conveyors carry a picture.

import * as THREE from 'three';
import { canvasTexture } from '../../lib/solid';

/** The frontier's conveyor: a tray of painted iron slats, 9.5 mm wide, on short timber trestles. */
export const BELT = { width: 9.5, height: 2.4 };
export const SURFACE = 2.0;
export const SPEED = 12;
/** Across the conveyor, left to right as it runs: beam, its top, down to the slats, the slats, up, top, beam. The tray hangs 1.5 mm up, on trestles. */
export const TRAY: readonly (readonly [number, number])[] = [[-4.75, 1.5], [-4.75, 2.4], [-3.8, 2.4], [-3.8, SURFACE], [3.8, SURFACE], [3.8, 2.4], [4.75, 2.4], [4.75, 1.5]];
const ACROSS = 0.9 + 0.95 + 0.4 + 7.6 + 0.4 + 0.95 + 0.9, ALONG = 12;

/** Rock, timber, painted iron, dust: one flat-shaded material, every colour through the vertices. */
export const flat = new THREE.MeshStandardMaterial({ name: 'flat', vertexColors: true, flatShading: true, roughness: 0.88, metalness: 0 });
/** What shines by itself: lit windows, lanterns, the symbols. */
export const glow = new THREE.MeshBasicMaterial({ name: 'glow', vertexColors: true, toneMapped: false, side: THREE.DoubleSide });
export const brass = new THREE.MeshStandardMaterial({ name: 'brass', color: '#c99a3c', metalness: 0.85, roughness: 0.36, flatShading: true });

const PX = 20, BW = Math.round(ALONG * PX), BH = Math.round(ACROSS * PX);
function slats(g: CanvasRenderingContext2D, o: { beam: string; top: string; rivet: string; slat: string; slat2: string; gap: string; arrow: string }): void {
  let v = 0;
  const strip = (mm: number): [number, number] => { const y = BH - (v + mm) * PX; v += mm; return [y, mm * PX]; };
  const fill = (r: [number, number], c: string): void => { g.fillStyle = c; g.fillRect(0, r[0], BW, r[1] + 1); };
  const rivets = (r: [number, number]): void => { fill(r, o.top); g.fillStyle = o.rivet; for (let x = 20; x < BW; x += 40) { g.beginPath(); g.arc(x, r[0] + r[1] / 2, 4.2, 0, 7); g.fill(); } };
  fill(strip(0.9), o.beam); rivets(strip(0.95)); fill(strip(0.4), o.gap);
  const band = strip(7.6);
  fill(band, o.gap);
  // Five slats to 12 mm; an arrow head is cut out of every run of five.
  for (let i = 0; i < 5; i++) { g.fillStyle = i % 2 ? o.slat2 : o.slat; g.fillRect(i * 48 + 4, band[0] + 3, 40, band[1] - 6); }
  g.strokeStyle = o.arrow; g.lineWidth = 1.25 * PX; g.lineJoin = 'miter';
  g.beginPath(); g.moveTo(BW * 0.5 - 2.1 * PX, band[0] + band[1] * 0.17); g.lineTo(BW * 0.5 + 2.1 * PX, band[0] + band[1] / 2); g.lineTo(BW * 0.5 - 2.1 * PX, band[0] + band[1] * 0.83); g.stroke();
  fill(strip(0.4), o.gap); rivets(strip(0.95)); fill(strip(0.9), o.beam);
}
/** A player's belt, in greys: the material's colour paints it. Slats light, beams and gaps dark, the arrow head dark. */
const beltMap = canvasTexture(BW, BH, g => slats(g, { beam: '#3d3d3d', top: '#4c4c4c', rivet: '#e8e8e8', slat: '#ffffff', slat2: '#e2e2e2', gap: '#2a2a2a', arrow: '#3a3a3a' }), { repeat: true });
/** The works' own conveyors: bare iron slats, a cream arrow head. */
const stubMap = canvasTexture(BW, BH, g => slats(g, { beam: '#2f2725', top: '#463b37', rivet: '#8d7a6c', slat: '#8a7b72', slat2: '#7c6e66', gap: '#2a2220', arrow: '#f0e2c2' }), { repeat: true });
for (const t of [beltMap, stubMap]) t.repeat.set(1 / ALONG, 1 / ACROSS);

const belts = new Map<string, THREE.MeshStandardMaterial>();
export function beltMaterial(color: string): THREE.MeshStandardMaterial {
  let m = belts.get(color);
  if (!m) belts.set(color, m = new THREE.MeshStandardMaterial({ name: 'belt', map: beltMap, color, emissive: color, emissiveMap: beltMap, emissiveIntensity: 0.22, roughness: 0.6, metalness: 0.15 }));
  return m;
}
export const stubMaterial = new THREE.MeshStandardMaterial({ name: 'stub', map: stubMap, roughness: 0.7, metalness: 0.2 });
export function runBelts(t: number): void { beltMap.offset.x = -((t * SPEED) / ALONG) % 1; }

const paints = new Map<string, THREE.MeshStandardMaterial>();
/** Enamel paint in a player's colour, flat-shaded. */
export function playerPaint(color: string): THREE.MeshStandardMaterial {
  let m = paints.get(color);
  if (!m) paints.set(color, m = new THREE.MeshStandardMaterial({ name: 'player', color, emissive: color, emissiveIntensity: 0.16, roughness: 0.5, metalness: 0.1, flatShading: true }));
  return m;
}

export const C = {
  // Ground and rock.
  dust: '#d6bba2', dustLight: '#e6d0b8', dustDark: '#c09f85', sand: '#eedcc4',
  rock: '#93402c', rockDark: '#722e20', rockMid: '#a95236', rockLight: '#cb7e5a', rockCap: '#db9970', canyon: '#4d211c',
  // Works.
  timber: '#8a5f3c', timberDark: '#63422a', timberLight: '#a9794e', plank: '#b58a5c',
  iron: '#3b302d', ironMid: '#56463f', rust: '#7c4733', roof: '#8c4a37', roofLight: '#a35b43', roofDark: '#6f382b',
  cream: '#ead9b6', creamDark: '#cdb891', brick: '#7a4234', soot: '#2b2321', enamel: '#f4ead0',
  // Lights and symbols.
  lit: '#ffe3a1', fire: '#ffc66a', unlit: '#4a3a34', power: '#ffd21f', upgrade: '#2f97e8', smoke: '#e9dcd2',
} as const;
