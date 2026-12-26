// Regolith Colony: its materials and textures. FOUR materials draw the whole theme, pieces and parts
// alike, so the table needs four draw calls for all that stands still:
//   ground  the regolith (vertex colours over a fine grain);
//   hull    everything else that is lit: paint, foil, glass, solar cells, the players' colour. One
//           picture holds the finishes side by side; a shape picks one with its uv and brings its
//           colour in its vertices;
//   lamp    everything that shines by itself (windows, symbols, ribbons of light) and the numerals;
//   belt    every conveyor: the players' belts in their colour, the base's own in grey.
// No material is made per piece, per belt or per player.

import * as THREE from 'three';
import { traceMaterial } from '../lib/buriedPath';
import { canvasTexture } from '../lib/solid';
import { makeRng } from '../lib/noise';

/** The colony's conveyor: a 9 mm wide trough, the band 1.3 mm up. */
export const BELT = { width: 9, height: 2 };
export const SURFACE = 1.3;
export const SPEED = 15;

/** A place in a picture: one point (a finish), or a rectangle [u0, v0, u1, v1] a shape's own uv (0 to 1) is fitted into. */
export type UV = readonly [number, number];
export type Rect = readonly [number, number, number, number];

/**
 * A lit material whose glow follows the colour in the vertices: the red channel of its emissiveMap
 * says how much of the vertex colour shines by itself, the green channel how much white is added.
 * A class, so a copy of the material (the table may make one) keeps it.
 */
class Glow extends THREE.MeshStandardMaterial {
  override onBeforeCompile(shader: { fragmentShader: string }): void {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
#ifdef USE_EMISSIVEMAP
  vec4 glowTexel = texture2D( emissiveMap, vEmissiveMapUv );
  #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
    totalEmissiveRadiance *= vColor.rgb * glowTexel.r + vec3( glowTexel.g );
  #else
    totalEmissiveRadiance *= vec3( glowTexel.r + glowTexel.g );
  #endif
#endif`);
  }
  override customProgramCacheKey(): string { return 'colony-glow'; }
}

// ── Ground ──────────────────────────────────────────────────────────────────────────────────────

const GRAIN_MM = 30;
/** Fine regolith: specks, pinprick pits and small stones, light enough to be multiplied onto the ground's own colours. */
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
  for (let i = 0; i < 110; i++) {
    const x = r() * w, y = r() * h, q = 0.7 + r() * 1.5;
    g.fillStyle = 'rgba(110,110,114,0.6)'; g.beginPath(); g.ellipse(x + q * 0.5, y + q * 0.5, q * 1.1, q * 0.7, 0.6, 0, 7); g.fill();
    g.fillStyle = 'rgba(250,250,250,0.9)'; g.beginPath(); g.ellipse(x, y, q, q * 0.7, r() * 3, 0, 7); g.fill();
  }
}, { repeat: true });
grain.repeat.setScalar(1 / GRAIN_MM);

/** The regolith. Its uv are millimetres (x, z). */
export const ground = new THREE.MeshStandardMaterial({ name: 'ground', vertexColors: true, roughness: 1, map: grain });

// ── Hull ────────────────────────────────────────────────────────────────────────────────────────
// One picture, 512 x 256: a row of eight plain finishes (64 px each), below it a hull panel and a
// solar panel. Three canvases of that layout: colour, roughness + metalness, glow.

const AW = 512, AH = 256, CELL = 64;
interface FinishSpec { readonly rough: number; readonly metal: number; readonly glow: number }
const FINISHES = {
  /** Painted hull. */
  paint: { rough: 0.55, metal: 0.05, glow: 0 },
  /** Gold insulation foil (give it the foil colour). */
  foil: { rough: 0.36, metal: 1, glow: 0 },
  /** Polished: spheres, plate, glass. */
  gloss: { rough: 0.24, metal: 0.4, glow: 0.1 },
  /** The players' colour: glossy paint that glows a little, so it keeps its colour in a shadow. */
  player: { rough: 0.4, metal: 0.1, glow: 0.32 },
  /** Lit from inside: the Tesseract, reactor bands. */
  core: { rough: 0.3, metal: 0.2, glow: 0.6 },
  /** Dull: stones, pads. */
  rock: { rough: 0.95, metal: 0, glow: 0 },
} as const satisfies Record<string, FinishSpec>;
const NAMES = Object.keys(FINISHES) as (keyof typeof FINISHES)[];

const PANEL_PX = [0, CELL, 192, 192] as const, SOLAR_PX = [192, CELL, 320, 192] as const;
const rectOf = ([x, y, w, h]: readonly [number, number, number, number], inset = 3): Rect => [(x + inset) / AW, 1 - (y + h - inset) / AH, (x + w - inset) / AW, 1 - (y + inset) / AH];

/** The plain finishes: every corner of a shape gets this uv. */
export const FINISH = Object.fromEntries(NAMES.map((k, i) => [k, [(i + 0.5) * CELL / AW, 1 - (0.5 * CELL) / AH] as const])) as unknown as Readonly<Record<keyof typeof FINISHES, UV>>;
/** A hull panel with a seam round it and rivets: fit a face's own uv into it. */
export const PANEL: Rect = rectOf(PANEL_PX);
/** Solar cells: fit a face's own uv into it. */
export const SOLAR: Rect = rectOf(SOLAR_PX);

const hullMap = canvasTexture(AW, AH, (g) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, AW, AH);
  // The panel.
  const [px, py, pw, ph] = PANEL_PX;
  g.strokeStyle = 'rgba(70,80,96,0.5)'; g.lineWidth = 3; g.strokeRect(px + 9, py + 9, pw - 18, ph - 18);
  g.fillStyle = 'rgba(60,70,86,0.5)';
  for (const [x, y] of [[22, 22], [pw - 22, 22], [22, ph - 22], [pw - 22, ph - 22], [pw / 2, 22], [pw / 2, ph - 22]] as const) { g.beginPath(); g.arc(px + x, py + y, 2.4, 0, 7); g.fill(); }
  const shade = g.createLinearGradient(0, py, 0, py + ph);
  shade.addColorStop(0, 'rgba(255,255,255,0)'); shade.addColorStop(1, 'rgba(120,128,140,0.14)');
  g.fillStyle = shade; g.fillRect(px + 12, py + 12, pw - 24, ph - 24);
  // The solar panel: six by four cells in a light frame.
  const [sx, sy, sw, sh] = SOLAR_PX;
  g.fillStyle = '#c9d0dc'; g.fillRect(sx, sy, sw, sh);
  g.fillStyle = '#0d1430'; g.fillRect(sx + 6, sy + 6, sw - 12, sh - 12);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) {
    const cw = (sw - 16) / 6 - 4, ch = (sh - 16) / 4 - 4, x = sx + 10 + i * ((sw - 16) / 6), y = sy + 10 + j * ((sh - 16) / 4);
    const gr = g.createLinearGradient(x, y, x + cw, y + ch);
    gr.addColorStop(0, '#27408a'); gr.addColorStop(1, '#16235a');
    g.fillStyle = gr; g.fillRect(x, y, cw, ch);
    g.strokeStyle = 'rgba(150,175,230,0.35)'; g.lineWidth = 1;
    for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(x + (cw * k) / 4, y); g.lineTo(x + (cw * k) / 4, y + ch); g.stroke(); }
  }
});
hullMap.wrapS = hullMap.wrapT = THREE.ClampToEdgeWrapping;

/** A canvas of numbers, not colours: read as it is, and never smoothed into its neighbours. */
function values(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const t = canvasTexture(w, h, g => paint(g), { data: true });
  t.generateMipmaps = false;
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.anisotropy = 1;
  return t;
}
const level = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 255);
/** Green: roughness, blue: metalness (what a standard material reads). */
const hullSurface = values(AW, AH, (g) => {
  const put = (x: number, y: number, w: number, h: number, s: { rough: number; metal: number }): void => { g.fillStyle = `rgb(0,${level(s.rough)},${level(s.metal)})`; g.fillRect(x, y, w, h); };
  put(0, 0, AW, AH, FINISHES.paint);
  NAMES.forEach((k, i) => put(i * CELL, 0, CELL, CELL, FINISHES[k]));
  // Solar cells: not so mirror-like that a wing turns white where it catches the sky.
  put(...SOLAR_PX, { rough: 0.5, metal: 0.12 });
});
/** Red: how much of its own colour a finish gives off. */
const hullGlow = values(AW, AH, (g) => {
  g.fillStyle = '#000000'; g.fillRect(0, 0, AW, AH);
  NAMES.forEach((k, i) => { g.fillStyle = `rgb(${level(FINISHES[k].glow)},0,0)`; g.fillRect(i * CELL, 0, CELL, CELL); });
});

/** Everything lit that is not ground: colour through the vertices, finish through the uv. */
export const hull: THREE.MeshStandardMaterial = new Glow({
  name: 'hull', vertexColors: true, map: hullMap, roughness: 1, metalness: 1, roughnessMap: hullSurface, metalnessMap: hullSurface,
  emissive: '#ffffff', emissiveMap: hullGlow,
});

// ── Lamp ────────────────────────────────────────────────────────────────────────────────────────
// One picture, 1024 x 512, of 8 x 4 squares: the first is plain white (lamps, windows, symbols,
// ribbons take it), the next eighteen hold the numerals 1 to 18 of the Control Modules.

const GW = 1024, GH = 512, GLYPH = 128;
const glyphs = canvasTexture(GW, GH, (g) => {
  g.clearRect(0, 0, GW, GH);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, GLYPH, GLYPH);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let n = 1; n <= 18; n++) {
    const x = (n % 8) * GLYPH + GLYPH / 2, y = Math.floor(n / 8) * GLYPH + GLYPH / 2, text = String(n), bar = n === 6 || n === 9;
    g.font = `800 ${(text.length > 1 ? 0.74 : 0.92) * GLYPH}px "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
    g.fillText(text, x, y + (bar ? -0.06 : 0.03) * GLYPH);
    if (bar) g.fillRect(x - 0.2 * GLYPH, y + 0.34 * GLYPH, 0.4 * GLYPH, 0.09 * GLYPH);
  }
});
glyphs.wrapS = glyphs.wrapT = THREE.ClampToEdgeWrapping;

/** The uv every plain lit shape takes. */
export const LIT: UV = [(GLYPH / 2) / GW, 1 - (GLYPH / 2) / GH];
/** Where the numeral n (1 to 18) is: fit a square's own uv into it. */
export const numeralRect = (n: number): Rect => {
  const x = (n % 8) * GLYPH, y = Math.floor(n / 8) * GLYPH;
  return [(x + 1) / GW, 1 - (y + GLYPH - 1) / GH, (x + GLYPH - 1) / GW, 1 - (y + 1) / GH];
};

/** Everything that shines by itself, in the colour of its vertices. Never shaded, never tone-mapped: a symbol keeps the game's exact colour. */
export const lamp = new THREE.MeshBasicMaterial({ name: 'lamp', vertexColors: true, map: glyphs, alphaTest: 0.45, toneMapped: false, side: THREE.DoubleSide });

// ── Conveyors ───────────────────────────────────────────────────────────────────────────────────
// One picture for every conveyor, 12 mm of it along (it repeats and runs), and across it, bottom
// up: a plain row (feet, couplings: the vertex colour as it is), a row that only shines (lamps),
// then the trough unrolled: wall, lip, band, lip, wall. The vertex colour is the owner's.

/** Millimetres of conveyor one picture covers. */
export const ALONG = 12;
const BW = 256, BH = 256, PLAIN_PX = 16, LAMP_PX = 16;
/** The trough unrolled, in mm: outer wall, the lip down to the band, the band, lip, wall. */
export const UNROLLED = { wall: 2, lip: 1.3, band: 6.8 };
const ACROSS = 2 * (UNROLLED.wall + UNROLLED.lip) + UNROLLED.band;
const rowV = (px: number): number => px / BH;
/** v of a place across the unrolled trough, `mm` from its left foot. */
export const troughV = (mm: number): number => rowV(PLAIN_PX + LAMP_PX + (mm / ACROSS) * (BH - PLAIN_PX - LAMP_PX));
/** v of the plain row and of the row that only shines. */
export const BELT_PLAIN = rowV(PLAIN_PX / 2), BELT_LAMP = rowV(PLAIN_PX + LAMP_PX / 2);

/** Paints the rows of the conveyor picture: canvas y runs down, v up. */
function beltRows(g: CanvasRenderingContext2D, plain: string, lampRow: string, wall: string, lip: string, band: (y: number, h: number) => void): void {
  const y = (v: number): number => BH * (1 - v);
  const row = (v0: number, v1: number, fill: string): void => { g.fillStyle = fill; g.fillRect(0, y(v1), BW, y(v0) - y(v1) + 1); };
  row(0, rowV(PLAIN_PX), plain);
  row(rowV(PLAIN_PX), rowV(PLAIN_PX + LAMP_PX), lampRow);
  const { wall: w, lip: l, band: b } = UNROLLED;
  row(troughV(0), troughV(w), wall); row(troughV(w), troughV(w + l), lip);
  band(y(troughV(w + l + b)), y(troughV(w + l)) - y(troughV(w + l + b)));
  row(troughV(w + l + b), troughV(w + 2 * l + b), lip); row(troughV(w + 2 * l + b), troughV(ACROSS), wall);
}
/** A broad arrow head pointing the way the belt runs (to the right of the picture). */
function arrow(g: CanvasRenderingContext2D, y: number, h: number, fill: string): void {
  const x = BW * 0.5, l = BW * 0.3, t = BW * 0.15, a = y + h * 0.1, m = y + h / 2, e = y + h * 0.9;
  g.fillStyle = fill;
  g.beginPath(); g.moveTo(x - l / 2, a); g.lineTo(x - l / 2 + t, a); g.lineTo(x + l / 2, m); g.lineTo(x - l / 2 + t, e); g.lineTo(x - l / 2, e); g.lineTo(x + l / 2 - t, m); g.closePath(); g.fill();
}

const beltMap = canvasTexture(BW, BH, (g) => {
  beltRows(g, '#ffffff', '#000000', '#8c8c8c', '#ffffff', (y, h) => {
    g.fillStyle = '#d9d9d9'; g.fillRect(0, y, BW, h + 1);
    // Cross ribs, hardly darker: the band is one colour at a glance.
    g.fillStyle = '#c4c4c4';
    for (let x = 0; x < BW; x += BW / 4) g.fillRect(x, y, BW / 32, h + 1);
    arrow(g, y, h, '#ffffff');
  });
});
/** Red: glow in the owner's colour. Green: white light on top of it (the arrow heads). */
const beltGlow = canvasTexture(BW, BH, (g) => {
  beltRows(g, '#000000', '#ff0000', '#330000', '#b80000', (y, h) => {
    g.fillStyle = '#4d0000'; g.fillRect(0, y, BW, h + 1);
    arrow(g, y, h, '#807000');
  });
}, { data: true });
for (const t of [beltMap, beltGlow]) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; }

/** Every conveyor. uv.x: millimetres along the chain / ALONG; uv.y: see troughV, BELT_PLAIN, BELT_LAMP. */
export const belt: THREE.MeshStandardMaterial = new Glow({ name: 'belt', vertexColors: true, map: beltMap, emissive: '#ffffff', emissiveMap: beltGlow, roughness: 0.6, metalness: 0 });

/** Moves the band of every conveyor: call with the time in seconds. Any time looks right. */
export function runBelts(t: number): void {
  const x = -(((t * SPEED) / ALONG) % 1);
  beltMap.offset.x = x; beltGlow.offset.x = x;
}

/** What is seen through the ground: the path of a belt under it, and material on its way there. The one see-through material. */
export const buried = new THREE.MeshLambertMaterial({ name: 'buried', vertexColors: true, transparent: true, depthWrite: false });
/** The same behind what stands on it: the path under a building, a mere trace. */
export const trace = traceMaterial();

// ── Colours ─────────────────────────────────────────────────────────────────────────────────────

export const C = {
  white: '#e4e7ea', shell: '#cfd4da', grey: '#a2a9b3', mid: '#7d858f', steel: '#555c66', dark: '#2b2f37', black: '#17191e',
  roof: '#b3b9c2', sign: '#1c2028', glassOff: '#263242', pad: '#a9a7a2',
  foil: '#d9a63a', cells: '#ffffff',
  /** The trim line on hulls: a pale yellow no player has, and paler than the power yellow. */
  trim: '#e9dc9c',
  warm: '#ffedc4', light: '#fff8ea', cold: '#d7f1ff', post: '#9dabb6', power: '#ffd21f', upgrade: '#2f97e8',
  /** The base's own conveyors: inputs, outputs, ore tracks. */
  conveyor: '#6d7580',
} as const;
