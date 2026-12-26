// Frost Moon: the five materials everything is made of, the baked snow, and the fittings every
// piece shares (studs, channels, signs, sockets, the openings belts go into).
//
// Performance: no material is made per piece, per belt or per player. Colour is painted corner by
// corner, light of its own and roughness ride in `uv` (see ICE), symbols and numbers come from one
// sheet. A piece is at most four meshes; a blank does not depend on its belts.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { beltCrossings, canvasTexture, within, type Crossing } from '../lib/solid';
import { clamp, edgeSymmetricNoise, makeRng, smoothstep } from '../lib/noise';
import { pieceInfo } from '../lib/pieceInfo';
import type { Detail, P2, PieceBelt, PieceInfo, Port } from '../lib/types';
import { Atlas, TAU, blend, lathe, matrixOf, pathBolt, pathMaterial, pathPlus, pathSquares, reversed, type At } from '../shared-frost/kit';
import { SLOT, slotCorners } from '../lib/underground';
import { TOP, ngon, ways } from './plan';

export type { Detail };
export { TOP, ngon };
export const BELT = { width: 7.2, height: 1.3 } as const;
/** Goods float this far above a ribbon's underside. */
export const FLOAT = 1.4;
export const SPEED = 12;

export const C = {
  snow: '#7b83a1', snowShade: '#5c6088', clear: '#414d74', side: '#333d62',
  navy: '#18213a', navyLight: '#2c3a5e', collar: '#33426b', steel: '#8fa0b8', frost: '#f1f6fc', silver: '#d5dde8', plaque: '#c6d4ec',
  light: '#e9fbff', dim: '#7f95ab', vein: '#b8f4ff', gold: '#ffd95a', goldDim: '#8d8660',
  iceBase: '#3a56a4', iceTop: '#9dc0f1', iceBaseLit: '#4a6fc2', iceTopLit: '#c4e2ff', cap: '#e2eaf7',
  oreBase: '#2f8a4d', oreTop: '#a9ef9b',
  ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218', bolt: '#f8dc3a', upgrade: '#3aa0e6',
  /** The ribbons of inputs and outputs, and of the ways out of a Mine: dark glass, no player's colour. */
  channel: '#46547f', track: '#35605a', hole: '#141f47',
} as const;

// ── Materials: these five, and no others ────────────────────────────────────────────────────────

/**
 * A standard material with a small change to its shader. A copy of it (a see-through ghost of a
 * piece, say) keeps the change: without it a copy of the ribbons would come out black.
 */
function shaded<T extends THREE.Material>(m: T, key: string, change: (shader: THREE.WebGLProgramParametersWithUniforms) => void): T {
  m.onBeforeCompile = (shader): void => change(shader);
  m.customProgramCacheKey = (): string => key;
  const plain = (Object.getPrototypeOf(m) as { clone(this: T): T }).clone;
  (m as { clone(): THREE.Material }).clone = function (this: T): T { return shaded(plain.call(this), key, change); };
  return m;
}

/**
 * Ice, and everything else that is lit by the scene: painted corner by corner. `uv.x` is the light
 * of its own (0 none, 0.2 ice, more at a building's foot, 0.7 a crystal that glows), `uv.y` is added to the roughness (0 ice,
 * 0.5 cloth and snow).
 */
export const ICE = shaded(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0, envMapIntensity: 1.35 }), 'frost-ice', (shader) => {
  shader.vertexShader = `varying vec2 vFrost;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFrost = uv;')}`;
  shader.fragmentShader = `varying vec2 vFrost;\n${shader.fragmentShader
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + vFrost.y, 0.04, 1.0);')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vFrost.x;')
    // A soft glint where the ice is seen edge on, only on what glows (ice and crystals, not cloth or dark glass).
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ float frostRim = 1.0 - abs( dot( normal, geometryViewDir ) ); totalEmissiveRadiance += vec3( 0.5, 0.74, 1.0 ) * ( frostRim * frostRim * frostRim ) * min( vFrost.x, 0.5 ) * 1.5; }')}`;
});
ICE.name = 'ice';

type Ctx = CanvasRenderingContext2D;
const INKY = '#14203c';
function lit(g: Ctx, path: Path2D, fill: string, line = 0.075): void {
  g.lineJoin = 'round';
  g.strokeStyle = INKY; g.lineWidth = line * 2; g.stroke(path);
  g.fillStyle = fill; g.fill(path);
}
const withPlus = (m: 'ore' | 'plate' | 'sphere'): ((g: Ctx) => void) => (g): void => {
  lit(g, pathMaterial(m, 1.75), C[m]);
  g.fillStyle = m === 'ore' ? INKY : '#f2fff4'; g.fill(pathPlus(0.8, 0.2, 0, m === 'ore' ? 0.2 : 0));
};
const squares = (n: number): ((g: Ctx) => void) => (g): void => {
  for (const q of pathSquares(n, 1.6)) lit(g, q, C.upgrade, 0.06);
  const off = (1.6 * 0.13 * (n - 1)) / 2;
  g.fillStyle = '#f4fbff'; g.fill(pathPlus(0.74, 0.19, off, off));
};
/** A numeral as printed on the Control Modules: 6 and 9 underlined. White, to be tinted. */
const figure = (n: number): ((g: Ctx) => void) => (g): void => {
  const text = String(n), bar = n === 6 || n === 9, m = g.getTransform(), s = m.a;
  g.save();
  g.setTransform(1, 0, 0, 1, m.e, m.f);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `800 ${(text.length > 1 ? 1.24 : 1.52) * s}px "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
  g.fillText(text, 0, (bar ? -0.1 : 0.04) * s);
  if (bar) g.fillRect(-0.36 * s, 0.64 * s, 0.72 * s, 0.17 * s);
  g.restore();
};
const hexPath = (g: Ctx, r: number): void => { g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; if (i) g.lineTo(Math.cos(a) * r, Math.sin(a) * r); else g.moveTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); };
const NUMBERS = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`n${i + 1}`, figure(i + 1)])) as Record<`n${number}`, (g: Ctx) => void>;
/** Every symbol and number, and a white square for plain light, on one sheet. */
export const SIGNS = new Atlas({
  white: (g): void => { g.fillStyle = '#fff'; g.fillRect(-1.05, -1.05, 2.1, 2.1); },
  ore: (g): void => lit(g, pathMaterial('ore', 1.8), C.ore),
  plate: (g): void => lit(g, pathMaterial('plate', 1.8), C.plate),
  sphere: (g): void => lit(g, pathMaterial('sphere', 1.7), C.sphere),
  tesseract: (g): void => lit(g, pathMaterial('tesseract', 1.9), C.tesseract),
  bolt: (g): void => lit(g, pathBolt(1.8), C.bolt, 0.07),
  boltPlus: (g): void => { lit(g, pathBolt(1.7, -0.25, 0), C.bolt, 0.07); g.fillStyle = INKY; g.fill(pathPlus(0.62, 0.17, 0.55, -0.38)); },
  orePlus: withPlus('ore'), platePlus: withPlus('plate'), spherePlus: withPlus('sphere'),
  sq2: squares(2), sq3: squares(3), sq4: squares(4),
  /** Where a ribbon may begin: a stud of dark glass with a ring of light in it. */
  stud: (g): void => { hexPath(g, 0.98); g.fillStyle = '#263256'; g.fill(); g.strokeStyle = '#8fa4d2'; g.lineWidth = 0.14; g.beginPath(); g.arc(0, 0, 0.6, 0, TAU); g.stroke(); g.fillStyle = '#8fa4d2'; g.beginPath(); g.arc(0, 0, 0.17, 0, TAU); g.fill(); },
  ...NUMBERS,
});
export type Sign = Parameters<typeof SIGNS.quad>[0];
/** Everything that gives light, the symbols and the numbers: the sheet, tinted corner by corner, not lit by the scene. */
export const LIGHT = new THREE.MeshBasicMaterial({ map: SIGNS.texture, vertexColors: true, alphaTest: 0.4, toneMapped: false });
LIGHT.name = 'light';
const WHITE = ((): readonly [number, number] => { const uv = SIGNS.quad('white', 1).getAttribute('uv'); let u = 0, v = 0; for (let i = 0; i < uv.count; i++) { u += uv.getX(i) / uv.count; v += uv.getY(i) / uv.count; } return [u, v]; })();

/**
 * Light thrown on the snow and the shine of glass. The one see-through material. Its colours carry
 * an alpha: 0 adds the colour to what lies behind (pools of light, glass), more lays it over what
 * lies behind (a belt's light on the snow, so that two belts' lights never add up to white). The
 * colour is given already multiplied by its alpha. It writes no depth and hardly needs sorting.
 */
export const HALO = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthWrite: false, toneMapped: false });
HALO.name = 'halo';

/** The ribbons' arrow heads: one every so many millimetres. */
export const PERIOD = 11;
/** The ribbons' pattern: the lower quarter is plain (their sides), the rest two bright edges and an arrow head. */
const marks = canvasTexture(256, 128, (g, w, h) => {
  // The canvas's lowest quarter (v under 0.25) stays black.
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  const hh = h * 0.75;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, hh * 0.13); g.fillRect(0, hh * 0.87, w, hh * 0.13);
  g.strokeStyle = '#fff'; g.lineWidth = 17; g.lineJoin = 'miter';
  g.beginPath(); g.moveTo(70, hh * 0.22); g.lineTo(128, hh / 2); g.lineTo(70, hh * 0.78); g.stroke();
});
marks.wrapS = THREE.RepeatWrapping;
marks.repeat.set(1 / PERIOD, 1);
/** Belts: the owner's colour painted on the corners, the pattern bright over it. One material for every player. */
export const RIBBON = shaded(new THREE.MeshBasicMaterial({ map: marks, vertexColors: true, toneMapped: false }), 'frost-ribbon', (shader) => {
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <map_fragment>', 'float frostMark = texture2D( map, vMapUv ).r;')
    .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix( diffuseColor.rgb, vec3( 1.0 ), frostMark * 0.86 );');
});
RIBBON.name = 'ribbon';
/** v of the pattern for a place across the ribbon's top (0 to 1), and for its plain sides. */
export const ribbonV = (across: number): number => 0.27 + 0.71 * across;
export const RIBBON_PLAIN = 0.1;
/** Once a frame: the arrows run along the ribbons. */
export function runRibbons(t: number): void { marks.offset.x = -((t * SPEED) / PERIOD) % 1; }

// ── The snow: one picture for every hexagon ─────────────────────────────────────────────────────

const SNOW_MM = 80, APOTHEM = 34.4245, RADIUS = 39.75;
/** Night snow in the shape of one hexagon, the same along every edge and mirrored about each edge's middle, so any two pieces meet without a line. */
const snow = canvasTexture(1024, 1024, (g, w) => {
  const info = pieceInfo('blank'), blot = edgeSymmetricNoise(info, { size: 30, seed: 41, edgeSeed: 6001, octaves: 3, band: 9 });
  const F = 256, small = document.createElement('canvas');
  small.width = small.height = F;
  const sg = small.getContext('2d')!, img = sg.createImageData(F, F), d = img.data;
  const rgb = (hex: string): [number, number, number] => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  const sn = rgb(C.snow), sh = rgb(C.snowShade), cl = rgb(C.clear), out = new THREE.Color();
  for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) {
    let x = ((i + 0.5) / F - 0.5) * SNOW_MM, z = ((j + 0.5) / F - 0.5) * SNOW_MM;
    // Past the edge: what the next piece shows there, which is this one mirrored.
    for (let pass = 0; pass < 2; pass++) for (let k = 0; k < 6; k++) { const nx = Math.cos((k * TAU) / 6), nz = Math.sin((k * TAU) / 6), over = x * nx + z * nz - APOTHEM; if (over > 0) { x -= 2 * over * nx; z -= 2 * over * nz; } }
    const v = blot(x, z), a = smoothstep(0.52, 0.4, v) * 0.46, b = smoothstep(0.62, 0.72, v) * 0.3;
    out.setRGB((sn[0] + (sh[0] - sn[0]) * a) * (1 - b) + cl[0] * b, (sn[1] + (sh[1] - sn[1]) * a) * (1 - b) + cl[1] * b, (sn[2] + (sh[2] - sn[2]) * a) * (1 - b) + cl[2] * b).convertLinearToSRGB();
    const o = (j * F + i) * 4;
    d[o] = out.r * 255; d[o + 1] = out.g * 255; d[o + 2] = out.b * 255; d[o + 3] = 255;
  }
  sg.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(small, 0, 0, w, w);
  // Soft drifts, hair cracks in the ice, glitter: all of it small, none of it near enough to an edge to be missed there.
  const r = makeRng(12), px = w / SNOW_MM;
  for (let i = 0; i < 110; i++) { const x = r() * w, y = r() * w, s = (1.5 + r() * 4) * px; g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(40,46,90,0.07)'; g.beginPath(); g.ellipse(x, y, s, s * 0.6, r() * 3, 0, TAU); g.fill(); }
  g.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    let x = r() * w, y = r() * w, a = r() * TAU;
    g.strokeStyle = 'rgba(52,62,108,0.5)'; g.lineWidth = 0.14 * px;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5; k++) { a += (r() - 0.5) * 1.2; x += Math.cos(a) * 1.6 * px; y += Math.sin(a) * 1.6 * px; g.lineTo(x, y); }
    g.stroke();
  }
  for (let i = 0; i < 1100; i++) { g.fillStyle = r() < 0.75 ? 'rgba(255,255,255,0.8)' : 'rgba(70,82,130,0.5)'; g.beginPath(); g.arc(r() * w, r() * w, (0.07 + r() * 0.12) * px, 0, TAU); g.fill(); }
});
snow.flipY = false;
/** The ground of every piece. */
export const GROUND = new THREE.MeshStandardMaterial({ map: snow, vertexColors: true, roughness: 0.55, metalness: 0 });
GROUND.name = 'ground';

const grounds = new Map<string, THREE.BufferGeometry>();
/** The flat snow of a piece with its side down to the table; `turn` (0 to 5) turns the picture, for variety; `open`: the belt points whose slots are cut out of it (lib/underground.ts). Kept: do not change it. */
export function snowOf(p: PieceInfo, turn: number, open: readonly Port[] = []): THREE.BufferGeometry {
  const key = `${p.kind}|${turn % 6}|${open.map(q => q.pos).join()}`, hit = grounds.get(key);
  if (hit) return hit;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [];
  const ca = Math.cos((turn * TAU) / 6), sa = Math.sin((turn * TAU) / 6);
  const foot = new THREE.Color(C.side), top = new THREE.Color(C.snow);
  type V = readonly [number, number, number];
  const put = (v: V, hex: number, n: V): void => {
    const m = p.hexCentres[hex]!, dx = v[0] - m.x, dz = v[2] - m.z;
    pos.push(...v); nor.push(...n);
    uv.push(0.5 + (dx * ca - dz * sa) / SNOW_MM, 0.5 + (dx * sa + dz * ca) / SNOW_MM);
    // Only the foot of the side is dark: its top is the snow itself, so no line shows between two pieces.
    if (v[1] > 0.01) col.push(1, 1, 1); else col.push(foot.r / top.r, foot.g / top.g, foot.b / top.b);
  };
  /** A triangle, wound so that it faces along n. */
  const tri = (a: V, b: V, c: V, hex: number, n: V): void => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const facing = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] > 0;
    for (const q of facing ? [a, b, c] : [a, c, b]) put(q, hex, n);
  };
  p.hexCentres.forEach((m, hex) => {
    const corner = (i: number): V => { const a = (Math.PI / 3) * i - Math.PI / 6; return [m.x + RADIUS * Math.cos(a), TOP, m.z + RADIUS * Math.sin(a)]; };
    if (open.length > 0) {
      const rim = Array.from({ length: 6 }, (_, i) => corner(i)).map(c => new THREE.Vector2(c[0], c[2])), cuts = open.map(q => slotCorners(q).map(c => new THREE.Vector2(c.x, c.z)));
      const all = [rim, ...cuts].flat().map((v): V => [v.x, TOP, v.y]);
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(rim, cuts) as [number, number, number][]) tri(all[i]!, all[j]!, all[k]!, hex, [0, 1, 0]);
    } else for (const [i, j, k] of [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5]] as const) tri(corner(i), corner(j), corner(k), hex, [0, 1, 0]);
  });
  for (const e of p.edges) {
    const n: V = [e.nx, 0, e.nz], a0: V = [e.a.x, 0, e.a.z], a1: V = [e.a.x, TOP, e.a.z], b0: V = [e.b.x, 0, e.b.z], b1: V = [e.b.x, TOP, e.b.z];
    tri(a0, a1, b1, e.hex, n); tri(a0, b1, b0, e.hex, n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  grounds.set(key, g);
  return g;
}

// ── Collecting shapes ───────────────────────────────────────────────────────────────────────────

type G = THREE.BufferGeometry;
const flat = (g: G, at?: At): G => { const out = g.index ? g.toNonIndexed() : g.clone(); if (at) out.applyMatrix4(matrixOf(at)); return out; };
function fill(g: G, name: 'color' | 'uv', v: readonly number[]): G {
  const n = g.getAttribute('position').count, k = v.length, a = new Float32Array(n * k);
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) a[i * k + j] = v[j]!;
  return g.setAttribute(name, new THREE.BufferAttribute(a, k));
}
const _c = new THREE.Color();
const rgb = (c: THREE.ColorRepresentation): [number, number, number] => { _c.set(c); return [_c.r, _c.g, _c.b]; };

/** Give a shape one colour and, if wanted, one place on its material's sheet. */
export function tinted(g: G, color: THREE.ColorRepresentation, uv?: readonly [number, number]): G { fill(g, 'color', rgb(color)); if (uv) fill(g, 'uv', uv); return g; }

export interface Skin { /** Light of its own: 0 none, 0.2 ice, 0.7 a glowing crystal. */ glow?: number; /** Added roughness: 0 polished, 0.5 cloth. */ rough?: number; /** Keep the shape's own (round) shading instead of facets. */ smooth?: boolean }
const NO_SHADOW = new Set<THREE.Material>([LIGHT, HALO, RIBBON]);

/** Collects shapes for the five materials and gives back one mesh for each that was used. */
export class Bag {
  private readonly by = new Map<THREE.Material, G[]>();
  private push(m: THREE.Material, g: G): this { const l = this.by.get(m); if (l) l.push(g); else this.by.set(m, [g]); return this; }
  /** Something solid in one colour. */
  solid(g0: G, at: At | undefined, color: THREE.ColorRepresentation, o: Skin = {}): this {
    const g = flat(g0, at);
    if (!o.smooth || !g.hasAttribute('normal')) g.computeVertexNormals();
    fill(g, 'color', rgb(color)); fill(g, 'uv', [o.glow ?? 0, o.rough ?? 0.15]);
    return this.push(ICE, g);
  }
  /** Ice painted by iced(). */
  ice(g0: G, at?: At): this { return this.push(ICE, at ? g0.applyMatrix4(matrixOf(at)) : g0); }
  /** Something that gives light, in one colour. */
  glow(g0: G, at: At | undefined, color: THREE.ColorRepresentation): this {
    const g = flat(g0, at);
    if (!g.hasAttribute('normal')) g.computeVertexNormals();
    fill(g, 'color', rgb(color)); fill(g, 'uv', WHITE);
    return this.push(LIGHT, g);
  }
  /** A symbol or number lying face up, its top at -z; `w` mm across. */
  sign(what: Sign, w: number, at: At, tint: THREE.ColorRepresentation = '#ffffff', h = w): this {
    const g = SIGNS.quad(what, w, h).toNonIndexed().applyMatrix4(matrixOf(at));
    fill(g, 'color', rgb(tint));
    return this.push(LIGHT, g);
  }
  /** Light added to what is behind: the shape brings its own colours. */
  halo(g: G): this {
    if (!g.hasAttribute('normal')) g.computeVertexNormals();
    if (!g.hasAttribute('uv')) fill(g, 'uv', [0, 0]);
    const c = g.getAttribute('color');
    if (c.itemSize === 3) { const a = new Float32Array(c.count * 4); for (let i = 0; i < c.count; i++) a.set([c.getX(i), c.getY(i), c.getZ(i), 0], i * 4); g.setAttribute('color', new THREE.BufferAttribute(a, 4)); }
    return this.push(HALO, g);
  }
  ribbon(g: G): this { if (!g.hasAttribute('normal')) g.computeVertexNormals(); return this.push(RIBBON, g); }
  /** One mesh for each material used, into `into` (or a new group). */
  build(name = '', into: THREE.Group = new THREE.Group()): THREE.Group {
    if (name) into.name = name;
    for (const [m, gs] of this.by) into.add(meshOf(this.merged(m, gs), m));
    return into;
  }
  /** The merged geometry for each material, to be kept and shown again. */
  geometries(): [THREE.Material, G][] { return [...this.by].map(([m, gs]) => [m, this.merged(m, gs)]); }
  private merged(_m: THREE.Material, gs: G[]): G {
    for (const g of gs) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    const g = gs.length === 1 ? gs[0]! : mergeGeometries(gs, false);
    if (!g) throw new Error('Frost Moon: shapes do not fit together');
    return g;
  }
}
export function meshOf(g: G, m: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(g, m);
  mesh.name = m.name;
  if (NO_SHADOW.has(m)) mesh.userData['shadow'] = false;
  return mesh;
}

// ── Ice ─────────────────────────────────────────────────────────────────────────────────────────

const hash = (a: number, b: number, c: number, seed: number): number => {
  let h = Math.imul(Math.round(a * 31), 374761393) ^ Math.imul(Math.round(b * 31), 668265263) ^ Math.imul(Math.round(c * 31), 2147483647) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export interface IceOptions { y0?: number; y1?: number; lit?: boolean; cap?: boolean | string; seed?: number; base?: string; top?: string; /** Light of its own at the top (default 0.18) and at the foot (default 0.3 more). */ glow?: number; foot?: number }
/**
 * Paint a shape as ice: deep and glowing at its foot, pale towards its top, every facet a little
 * lighter or darker than its neighbours, snow lying on whatever faces up, and the slanting edge
 * between a wall and its roof bright where the snow catches the light. Gives it facets.
 */
export function iced(g0: G, o: IceOptions = {}): G {
  const g = g0.index ? g0.toNonIndexed() : g0, p = g.getAttribute('position'), a = new Float32Array(p.count * 3), uv = new Float32Array(p.count * 2);
  g.computeBoundingBox();
  const y0 = o.y0 ?? g.boundingBox!.min.y, y1 = o.y1 ?? g.boundingBox!.max.y, seed = o.seed ?? 1, glow = o.glow ?? 0.18, foot = o.foot ?? glow + 0.3;
  const base = new THREE.Color(o.base ?? (o.lit ? C.iceBaseLit : C.iceBase)), top = new THREE.Color(o.top ?? (o.lit ? C.iceTopLit : C.iceTop)), cap = new THREE.Color(typeof o.cap === 'string' ? o.cap : C.cap), edge = cap.clone().lerp(new THREE.Color('#ffffff'), 0.55), c = new THREE.Color();
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    for (let j = 0; j < 3; j++) v[j]!.fromBufferAttribute(p, i + j);
    n.copy(e1.subVectors(v[1]!, v[0]!)).cross(e2.subVectors(v[2]!, v[0]!)).normalize();
    const cx = (v[0]!.x + v[1]!.x + v[2]!.x) / 3, cy = (v[0]!.y + v[1]!.y + v[2]!.y) / 3, cz = (v[0]!.z + v[1]!.z + v[2]!.z) / 3;
    const snow = o.cap !== false && n.y > 0.8, lip = o.cap !== false && !snow && n.y > 0.2;
    if (snow) c.copy(cap).multiplyScalar(0.93 + 0.07 * hash(n.x, cy, n.z, seed));
    else if (lip) c.copy(edge);
    // Two facets in one plane still differ: each has its own place.
    else c.copy(base).lerp(top, smoothstep(y0, y1, cy)).multiplyScalar(0.8 + 0.2 * hash(n.x, n.y, n.z, seed) + 0.2 * hash(cx, cy, cz, seed + 5));
    for (let j = 0; j < 3; j++) {
      a.set([c.r, c.g, c.b], (i + j) * 3);
      if (snow) uv.set([0.1, 0.45], (i + j) * 2);
      else if (lip) uv.set([0.34, 0.05], (i + j) * 2);
      else uv.set([foot + (glow - foot) * smoothstep(y0, y0 + (y1 - y0) * 0.6, v[j]!.y), 0], (i + j) * 2);
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/**
 * A building's body: its plan (in the xz plane) raised from y = 0 to h. The walls stand exactly on
 * the plan (what is laid on a wall lies on it) and are broken into four facets each, so the ice
 * has steps of value within one wall; the top edge is a bevel, the roof lies `bevel` further in.
 */
export function block(poly: readonly P2[], h: number, bevel = 0, seed = 1): G {
  const n = poly.length, cx = poly.reduce((s, q) => s + q.x, 0) / n, cz = poly.reduce((s, q) => s + q.z, 0) / n, pos: number[] = [], h1 = h - bevel;
  type V = readonly [number, number, number];
  const tri = (a: V, b: V, c: V, nx: number, ny: number, nz: number): void => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const facing = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz > 0;
    pos.push(...(facing ? [...a, ...b, ...c] : [...a, ...c, ...b]));
  };
  const inset = (q: P2): P2 => { const d = Math.hypot(q.x - cx, q.z - cz) || 1; return { x: q.x - ((q.x - cx) / d) * bevel * 1.2, z: q.z - ((q.z - cz) / d) * bevel * 1.2 }; };
  const roof = poly.map(inset);
  for (let i = 0; i < n; i++) {
    const a = poly[i]!, b = poly[(i + 1) % n]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    let nx = (b.z - a.z) / l, nz = -(b.x - a.x) / l;
    if (nx * ((a.x + b.x) / 2 - cx) + nz * ((a.z + b.z) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
    const parts = l > 15 ? 2 : 1;
    for (let k = 0; k < parts; k++) {
      const at = (u: number, y: number): V => { const t = (k + u) / parts; return [a.x + (b.x - a.x) * t, y, a.z + (b.z - a.z) * t]; };
      const A = at(0, 0), B = at(1, 0), Cc = at(1, h1), D = at(0, h1), P = at(0.3 + 0.4 * hash(i, k, 1, seed), h1 * (0.32 + 0.36 * hash(i, k, 2, seed)));
      tri(A, B, P, nx, 0, nz); tri(B, Cc, P, nx, 0, nz); tri(Cc, D, P, nx, 0, nz); tri(D, A, P, nx, 0, nz);
    }
    if (bevel > 0) {
      const ra = roof[i]!, rb = roof[(i + 1) % n]!, A: V = [a.x, h1, a.z], B: V = [b.x, h1, b.z], Cc: V = [rb.x, h, rb.z], D: V = [ra.x, h, ra.z];
      tri(A, B, Cc, nx, 1, nz); tri(A, Cc, D, nx, 1, nz);
    }
  }
  for (let i = 1; i + 1 < n; i++) tri([roof[0]!.x, h, roof[0]!.z], [roof[i]!.x, h, roof[i]!.z], [roof[i + 1]!.x, h, roof[i + 1]!.z], 0, 1, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}
/** A crystal: six sides and a point, standing on y = 0 (far: four sides). */
export const shard = (r: number, h: number, far = false): G => (far ? lathe([[r * 0.9, 0], [r * 0.86, h * 0.55], [0.001, h]], 4) : lathe([[r * 0.82, 0], [r, h * 0.22], [r * 0.78, h * 0.7], [0.001, h]], 6));
/** A crystal of ice: dark at its foot, bright at its tip. */
export function spire(bag: Bag, r: number, h: number, at: At | undefined, o: IceOptions & { far?: boolean } = {}): void {
  const glow = o.glow ?? 0.2;
  bag.ice(iced(shard(r, h, o.far), { cap: false, top: o.lit ? '#e8f6ff' : '#b9d6f7', seed: Math.round(r * 37 + h * 11), foot: glow * 0.7, ...o, glow: glow + 0.14 }), at);
}
/** Inside one hexagon about (cx, 0), `margin` mm from its edge. */
export const inHex = (q: P2, margin = 0, cx = 0): boolean => { const x = Math.abs(q.x - cx), z = Math.abs(q.z); return x < 34.42 - margin && x * 0.5 + z * 0.8660254 < 34.42 - margin; };
/** How far outside a shape a point is (negative: inside). */
export function outside(poly: readonly P2[], q: P2): number {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!, l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2, t = clamp(((q.x - a.x) * (b.x - a.x) + (q.z - a.z) * (b.z - a.z)) / l2);
    d = Math.min(d, Math.hypot(q.x - a.x - (b.x - a.x) * t, q.z - a.z - (b.z - a.z) * t));
  }
  return within(poly, q) ? -d : d;
}

// ── Light on the snow ───────────────────────────────────────────────────────────────────────────

/** A pool of light on the snow, dying away to nothing at `r`. */
export function pool(bag: Bag, x: number, z: number, r: number, color: THREE.ColorRepresentation, power: number, far = false, y = TOP + 0.04): void {
  const n = far ? 10 : 18, c = new THREE.Color(color).multiplyScalar(power), pos: number[] = [], col: number[] = [];
  const rings: [number, number][] = far ? [[0, 1], [1, 0]] : [[0, 1], [0.5, 0.55], [1, 0]];
  for (let k = 1; k < rings.length; k++) {
    const [r0, f0] = rings[k - 1]!, [r1, f1] = rings[k]!;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU;
      const P = (rr: number, a: number): [number, number, number] => [x + Math.cos(a) * rr * r, y, z + Math.sin(a) * rr * r];
      const quad: [[number, number, number], number][] = [[P(r0, a0), f0], [P(r1, a1), f1], [P(r1, a0), f1], [P(r0, a0), f0], [P(r0, a1), f0], [P(r1, a1), f1]];
      for (const [q, f] of r0 === 0 ? quad.slice(0, 3) : quad) { pos.push(...q); col.push(c.r * f, c.g * f, c.b * f); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  bag.halo(g);
}

// ── Where belts are ─────────────────────────────────────────────────────────────────────────────

const wayPoints = new Map<string, readonly number[]>();
/** Distance to the nearest input or output. */
export function stubDistance(p: PieceInfo, x: number, z: number): number {
  // Asked very often: the ways' points are worked out once for a kind.
  let pts = wayPoints.get(p.kind);
  if (!pts) wayPoints.set(p.kind, pts = ways(p).flatMap(w => Array.from({ length: Math.ceil(w.length) + 1 }, (_, i) => w.at(i))).flatMap(f => [f.x, f.z]));
  let d = Infinity;
  for (let i = 0; i < pts.length; i += 2) { const dx = pts[i]! - x, dz = pts[i + 1]! - z, q = dx * dx + dz * dz; if (q < d) d = q; }
  return Math.sqrt(d);
}
/** The slot a ribbon goes down into: a dark cut in the ice with a low bank of frost at its sides and over its inner end. */
export function slot(bag: Bag, q: Port): void {
  const [a, b, c, d] = slotCorners(q) as [P2, P2, P2, P2];
  const face = (p: P2, r: P2, top: number, color: string): void => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([p.x, 0.01, p.z, p.x, top, p.z, r.x, top, r.z, p.x, 0.01, p.z, r.x, top, r.z, r.x, 0.01, r.z], 3));
    bag.glow(g, undefined, color);
  };
  const floor = new THREE.BufferGeometry();
  floor.setAttribute('position', new THREE.Float32BufferAttribute([a, d, c, a, c, b].flatMap(v => [v.x, 0.01, v.z]), 3));
  bag.glow(floor, undefined, '#0b1230');
  face(a, d, TOP, '#1c2a5c'); face(c, b, TOP, '#1c2a5c'); face(d, c, TOP, '#070c22');
  const yaw = Math.atan2(q.nx, q.nz), at = (e: number, u: number): At => ({ x: q.x - q.nx * e + q.nz * u, y: TOP - 0.1, z: q.z - q.nz * e - q.nx * u, yaw }), long = SLOT.lip - SLOT.flat;
  const bank = (w: number, h: number, l: number, p: At): void => { bag.ice(iced(new THREE.CylinderGeometry(0.5, 0.75, 1, 4, 1).rotateY(Math.PI / 4).scale(w, h, l).translate(0, h / 2, 0), { y0: -1, y1: 1.6, cap: false, foot: 0.2 }), p); };
  for (const u of [-1, 1]) bank(0.9, 0.55, long, at(SLOT.flat + long / 2, u * (SLOT.half + 0.3)));
  bank(SLOT.half * 2 + 1, 0.9, 1.5, at(SLOT.lip + 0.5, 0));
}

/** Where a ribbon may begin: a stud of dark glass in the snow with a ring of light in it. */
export function stud(bag: Bag, port: Port, far: boolean): void {
  const x = port.hole.x + port.nx * 1.2, z = port.hole.z + port.nz * 1.2, yaw = Math.atan2(port.nx, port.nz);
  if (!far) bag.solid(new THREE.CylinderGeometry(2.45, 2.8, 0.42, 6, 1, true).translate(0, 0.21, 0), { x, y: TOP - 0.02, z, yaw }, C.collar);
  bag.sign('stud', 5.0, { x, y: TOP + (far ? 0.06 : 0.42), z, yaw: yaw + Math.PI / 6 });
}

/** Half the width of a ribbon, and how high its top is over its underside. */
const HW = BELT.width / 2 - 0.6, OVER = 0.9;
/** Half the width of a lane with its light on the snow. */
export const LANE = HW + 1.2;
/** How far a ribbon's light reaches over the snow beside it, and how much of the snow it covers at the ribbon's edge. */
const SPILL = 2.4, SPILL_ALPHA = 0.5;
export interface StripOptions {
  /** The stretch of the path it covers (default: all of it). */
  s0?: number; s1?: number;
  far?: boolean;
  /** Millimetres of chain before s0 of the path, so the arrow heads run on (default: the belt's own chain); `fit`: how much the pattern is stretched. */
  start?: number; fit?: number;
  /** Raised (or lowered) by so much: strips that brush each other lie one over the other, never in one plane. */
  up?: number;
  /** Where a side (-1 left, 1 right of the travel) has no bright edge, because another strip joins there. */
  open?: (s: number, side: -1 | 1) => boolean;
  /** How strong its light on the snow is at s, 0 to 1. */
  spill?: (s: number) => number;
}
/**
 * A ribbon along a path: a band with bright edges and arrow heads, its dark sides, its colour on the
 * snow beside it. Belts, inputs, outputs and the ways out of a Mine are all this one shape, so that they
 * go on into each other at the tiles' edges; only the colour is another.
 */
export function strip(bag: Bag, b: PieceBelt, color: THREE.ColorRepresentation, o: StripOptions = {}): void {
  const far = o.far ?? false, a = o.s0 ?? b.s0, e = o.s1 ?? b.s1, over = OVER + (o.up ?? 0), start = o.start ?? b.chainStart, fit = o.fit ?? 1;
  const n = Math.max(1, Math.ceil((e - a) / (far ? Math.max(3.6, (e - a) / 14) : o.open ? 1 : 1.8))), top: number[] = [], uv: number[] = [], side: number[] = [];
  type V = [number, number, number];
  // With an open side: the edge is a strip of its own, which takes the band's plain colour there.
  const lanes: readonly (readonly [number, number])[] = !far && o.open ? [[-HW, 0], [-0.68 * HW, 0.16], [0.68 * HW, 0.84], [HW, 1]] : [[-HW, 0], [HW, 1]];
  const ring = (s: number): { at: (w: number, h: number) => V; u: number; v: (across: number) => number; open: readonly [boolean, boolean] } => {
    const f = b.at(s), k = 1 / Math.hypot(1, f.slope), open = [!far && !!o.open?.(s, -1), !far && !!o.open?.(s, 1)] as const;
    return {
      open,
      at: (w, h) => [f.x - f.tz * w - f.tx * h * f.slope * k, f.y + h * k, f.z + f.tx * w - f.tz * h * f.slope * k],
      u: (start + s - b.s0) * fit, v: q => ribbonV(q === 0 && open[0] ? 0.16 : q === 1 && open[1] ? 0.84 : q),
    };
  };
  let r0 = ring(a);
  for (let i = 1; i <= n; i++) {
    const r1 = ring(a + ((e - a) * i) / n);
    for (let l = 1; l < lanes.length; l++) {
      const [w0, q0] = lanes[l - 1]!, [w1, q1] = lanes[l]!, A = r0.at(w0, over), Cc = r1.at(w1, over);
      top.push(...A, ...r0.at(w1, over), ...Cc, ...A, ...Cc, ...r1.at(w0, over));
      uv.push(r0.u, r0.v(q0), r0.u, r0.v(q1), r1.u, r1.v(q1), r0.u, r0.v(q0), r1.u, r1.v(q1), r1.u, r1.v(q0));
    }
    if (!far) {
      if (!r0.open[0] || !r1.open[0]) { const A0 = r0.at(-HW, 0.4), D = r1.at(-HW, over); side.push(...A0, ...r0.at(-HW, over), ...D, ...A0, ...D, ...r1.at(-HW, 0.4)); }
      if (!r0.open[1] || !r1.open[1]) { const B = r0.at(HW, over), C0 = r1.at(HW, 0.4); side.push(...B, ...r0.at(HW, 0.4), ...C0, ...B, ...C0, ...r1.at(HW, over)); }
    }
    r0 = r1;
  }
  const geo = (pos: number[]): G => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g; };
  const band = geo(top);
  band.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  bag.ribbon(tinted(band, color));
  if (side.length) bag.ribbon(tinted(geo(side), blend(color, '#05070f', 0.45), [0, RIBBON_PLAIN]));

  if (!o.spill) return;
  // Its colour on the snow beside it, laid over the snow (two ribbons' lights never add up to white).
  const c = blend(color, '#ffffff', 0.15), across: [number, number][] = far ? [[HW - 0.4, 1], [HW + SPILL, 0]] : [[HW - 0.4, 1], [HW + 0.9, 0.5], [HW + SPILL, 0]];
  const long = b.s1 - b.s0, m = Math.max(1, Math.ceil(long / (far ? Math.max(5, long / 14) : 2.6))), pos: number[] = [], col: number[] = [], y = TOP + 0.1;
  let f0 = b.at(b.s0), k0 = o.spill(b.s0);
  for (let i = 1; i <= m; i++) {
    const s = b.s0 + (long * i) / m, f1 = b.at(s), k1 = o.spill(s);
    if (k0 > 0 || k1 > 0) for (const sg of [-1, 1]) for (let k = 1; k < across.length; k++) {
      const [w0, p0] = across[k - 1]!, [w1, p1] = across[k]!;
      const P = (f: typeof f0, w: number): V => [f.x - f.tz * w * sg, y, f.z + f.tx * w * sg];
      const A = P(f0, w0), B = P(f0, w1), Cc = P(f1, w1), D = P(f1, w0), aA = p0 * k0, aB = p1 * k0, aC = p1 * k1, aD = p0 * k1;
      const quad: [V, number][] = sg > 0 ? [[A, aA], [B, aB], [Cc, aC], [A, aA], [Cc, aC], [D, aD]] : [[A, aA], [Cc, aC], [B, aB], [A, aA], [D, aD], [Cc, aC]];
      // The colour already multiplied by how much of the snow it covers.
      for (const [q, f] of quad) { const al = f * SPILL_ALPHA; pos.push(...q); col.push(c.r * al, c.g * al, c.b * al, al); }
    }
    f0 = f1; k0 = k1;
  }
  if (pos.length === 0) return;
  const g = geo(pos);
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  bag.halo(g);
}

// ── Walls and the openings in them ──────────────────────────────────────────────────────────────

const OPEN = { half: 3.9, top: 5.4, bar: 0.55 } as const;
/**
 * A building's door, where an input goes in or the output comes out: a dark opening under a round arch
 * of light, laid on the wall and bent round its corners. No shader: the ribbon simply runs into the wall
 * behind it. `foot` is the building's plan, `c` where the line crosses it.
 */
export function opening(bag: Bag, foot: readonly P2[], c: Crossing, frame: THREE.ColorRepresentation, far: boolean): void {
  const n = foot.length, cx = foot.reduce((s, q) => s + q.x, 0) / n, cz = foot.reduce((s, q) => s + q.z, 0) / n;
  const side = (i: number): { a: P2; dx: number; dz: number; l: number; nx: number; nz: number } => {
    const a = foot[((i % n) + n) % n]!, b = foot[(((i + 1) % n) + n) % n]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1, dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
    let nx = dz, nz = -dx;
    if (nx * ((a.x + b.x) / 2 - cx) + nz * ((a.z + b.z) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
    return { a, dx, dz, l, nx, nz };
  };
  const s0 = side(c.side), along0 = (c.x - s0.a.x) * s0.dx + (c.z - s0.a.z) * s0.dz;
  // A slanting belt needs a wider opening.
  const wider = 1 / Math.max(0.64, Math.abs(s0.nx * c.tx + s0.nz * c.tz)), w = OPEN.half * wider, W = w + OPEN.bar;
  const top = Math.max(TOP + OPEN.top, c.y + 4.6), r0 = OPEN.half;
  // Places along the wall, measured from the crossing: the arch's own, and every corner of the wall it passes.
  const ts = new Set<number>(far ? [-W, -w, 0, w, W] : [-W, -w, -w * 0.72, -w * 0.38, 0, w * 0.38, w * 0.72, w, W]);
  let acc = -along0;
  for (let i = c.side; acc > -W && i > c.side - n; i--) { if (acc < 0) ts.add(acc); acc -= side(i - 1).l; }
  acc = s0.l - along0;
  for (let i = c.side; acc < W && i < c.side + n; i++) { ts.add(acc); acc += side(i + 1).l; }
  const list = [...ts].filter(t => t >= -W - 1e-6 && t <= W + 1e-6).sort((a, b) => a - b);
  /** The wall at distance t from the crossing: which side, and how far along it. */
  const at = (t: number): { i: number; u: number } => {
    let i = c.side, u = along0 + t;
    for (let k = 0; k < n && u < 0; k++) { i--; u += side(i).l; }
    for (let k = 0; k < n && u > side(i).l; k++) { u -= side(i).l; i++; }
    return { i, u };
  };
  const inner = (t: number): number => top - r0 + r0 * Math.sqrt(Math.max(0, 1 - (t / w) ** 2));
  const outer = (t: number): number => top - r0 + (r0 + OPEN.bar) * Math.sqrt(Math.max(0, 1 - (t / W) ** 2));
  const hole: number[] = [], lightP: number[] = [], low = TOP - 0.2;
  for (let k = 1; k < list.length; k++) {
    const t0 = list[k - 1]!, t1 = list[k]!;
    if (t1 - t0 < 1e-4) continue;
    const m = at((t0 + t1) / 2), s = side(m.i), u0 = m.u - (t1 - t0) / 2, u1 = m.u + (t1 - t0) / 2, out = 0.14;
    const P = (u: number, y: number): [number, number, number] => [s.a.x + s.dx * u + s.nx * out, y, s.a.z + s.dz * u + s.nz * out];
    // Facing outwards whichever way the plan runs.
    const fwd = -s.dz * s.nx + s.dx * s.nz > 0;
    const quad = (into: number[], ya0: number, ya1: number, yb0: number, yb1: number): void => {
      const A = P(u0, ya0), B = P(u1, ya1), Cc = P(u1, yb1), D = P(u0, yb0);
      into.push(...(fwd ? [...A, ...B, ...Cc, ...A, ...Cc, ...D] : [...A, ...Cc, ...B, ...A, ...D, ...Cc]));
    };
    // Between the arch's legs the dark opening with the arch over it; beside them the legs themselves.
    if (Math.abs((t0 + t1) / 2) < w) { quad(hole, low, low, inner(t0), inner(t1)); quad(lightP, inner(t0), inner(t1), outer(t0), outer(t1)); }
    else quad(lightP, low, low, outer(t0), outer(t1));
  }
  const geo = (pos: number[]): G => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g; };
  if (hole.length) bag.glow(geo(hole), undefined, C.hole);
  if (lightP.length) bag.glow(geo(lightP), undefined, frame);
}
/** Where a way in or out goes through the wall: an opening. `path`: from the tile's edge inwards (plan.ts). */
export function doorway(bag: Bag, input: boolean, path: PieceBelt, foot: readonly P2[], far: boolean): void {
  const c = beltCrossings(foot, path)[0];
  if (c) opening(bag, foot, c, input ? C.light : '#d9ffe0', far);
}
/** An input or output: a ribbon like a belt's, of the building's own glass, from the tile's edge (or from `edge` mm in, out of the portal of a Teleporter) to its wall. */
export function channel(bag: Bag, input: boolean, path: PieceBelt, foot: readonly P2[], far: boolean, edge = 0): void {
  const wall = beltCrossings(foot, path)[0]?.s ?? path.s1, L = path.length, near = (s: number): number => (edge > 0 ? clamp((s - edge) / 2) : 1);
  // The arrow heads are counted from the edge, as a belt's are from edge to edge; the light on the snow dies away before the wall.
  if (input) strip(bag, path, C.channel, { far, start: 0, s0: edge, spill: s => near(s) * clamp((wall - s) / 5) });
  else strip(bag, reversed(path), C.channel, { far, start: -L, s1: L - edge, spill: s => near(L - s) * clamp((wall - (L - s)) / 5) });
}

/** A strip of light round a building's wall, from y0 up to y1. */
export function band(bag: Bag, foot: readonly P2[], y0: number, y1: number, color: THREE.ColorRepresentation, out = 0.07): void {
  const n = foot.length, cx = foot.reduce((s, q) => s + q.x, 0) / n, cz = foot.reduce((s, q) => s + q.z, 0) / n, pos: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = foot[i]!, b = foot[(i + 1) % n]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    let nx = (b.z - a.z) / l, nz = -(b.x - a.x) / l;
    const fwd = nx * ((a.x + b.x) / 2 - cx) + nz * ((a.z + b.z) / 2 - cz) > 0;
    if (!fwd) { nx = -nx; nz = -nz; }
    const A = [a.x + nx * out, y0, a.z + nz * out], B = [b.x + nx * out, y0, b.z + nz * out], Cc = [b.x + nx * out, y1, b.z + nz * out], D = [a.x + nx * out, y1, a.z + nz * out];
    pos.push(...(fwd ? [...A, ...Cc, ...B, ...A, ...D, ...Cc] : [...A, ...B, ...Cc, ...A, ...Cc, ...D]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  bag.glow(g, undefined, color);
}
/** A line of light lying on a roof along the edges of a shape, `inset` mm in. */
export function rim(bag: Bag, poly: readonly P2[], y: number, color: THREE.ColorRepresentation, w = 0.5, inset = 0.8): void {
  const n = poly.length, cx = poly.reduce((s, q) => s + q.x, 0) / n, cz = poly.reduce((s, q) => s + q.z, 0) / n, pos: number[] = [];
  const pull = (q: P2, by: number): [number, number, number] => { const d = Math.hypot(q.x - cx, q.z - cz) || 1; return [q.x - ((q.x - cx) / d) * by, y, q.z - ((q.z - cz) / d) * by]; };
  for (let i = 0; i < n; i++) {
    const a = poly[i]!, b = poly[(i + 1) % n]!, A = pull(a, inset), B = pull(b, inset), Cc = pull(b, inset + w), D = pull(a, inset + w);
    const up = (B[2] - A[2]) * (D[0] - A[0]) - (B[0] - A[0]) * (D[2] - A[2]) > 0;
    pos.push(...(up ? [...A, ...B, ...Cc, ...A, ...Cc, ...D] : [...A, ...Cc, ...B, ...A, ...D, ...Cc]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  bag.glow(g, undefined, color);
}
/** A sign: a tablet of frosted ice lying in the snow, the symbol let into it in light. */
export function sign(bag: Bag, what: Sign, x: number, y: number, z: number, size: number, yaw = 0): void {
  const r = size * 0.74, turn = ((x * 7 + z * 13) % 10) / 40;
  bag.solid(new THREE.CylinderGeometry(r * 0.9, r, 0.9, 6).translate(0, 0.45, 0), { x, y: y - 0.1, z, yaw: yaw + turn }, C.plaque, { rough: 0.3, glow: 0.12 });
  bag.sign(what, size * 0.98, { x, y: y + 0.86, z, yaw });
}

/** A socket for a Control Module: a collar of dark glass, a ring of light, brighter once a crystal stands in it. */
export function socket(bag: Bag, x: number, y: number, z: number, taken: boolean, scale = 1): void {
  bag.solid(new THREE.CylinderGeometry(4.5 * scale, 4.9 * scale, 1.1, 6).translate(0, 0.55, 0), { x, y: y - 0.7, z }, C.collar);
  bag.glow(new THREE.RingGeometry(3.3 * scale, 4.1 * scale, 6).rotateX(-Math.PI / 2), { x, y: y + 0.44, z, yaw: Math.PI / 6 }, taken ? '#ffffff' : '#a9cbe8');
}

export { smoothstep };
