// The openings tunnelMaterial (solid.ts) cuts into walls where belts pass, as pictures instead of a
// search along every belt for every pixel: for each piece with openings, a small map of how far each
// place is from each belt's centre line and how high the belt lies there (four belts to a pair of
// layers). All maps are layers of one texture and every vertex of a wall says which layers are its
// own, so the walls of all buildings can be drawn in one call, and a pixel costs two reads.

import * as THREE from 'three';
import type { PieceBelt } from './types';

/** The area a map covers (mm either side of the piece's middle: a Mine is two hexes wide) and its cells. */
const HALF_X = 72, HALF_Z = 43, NX = 88, NZ = 52;
/** Belts to a pair of layers (red, green, blue, alpha). */
const PER = 4;
const POINTS = 40;

export interface TunnelShape { readonly openTop: boolean; readonly round: boolean; readonly below: number; /** Half the clear width, and the height above the belt's underside. */ readonly half: number; readonly height: number; readonly inside: THREE.Color }
export interface TunnelData {
  readonly shape: TunnelShape;
  /** Distance map and height map, turn by turn, for every four belts (half floats, RGBA). */
  readonly maps: readonly Uint16Array<ArrayBuffer>[];
}

export function tunnelMaps(belts: readonly PieceBelt[], half: number): Uint16Array<ArrayBuffer>[] {
  const out: Uint16Array<ArrayBuffer>[] = [], band = half + 4, far = THREE.DataUtils.toHalfFloat(band);
  const sx = (2 * HALF_X) / NX, sz = (2 * HALF_Z) / NZ;
  const near = new Float32Array(NX * NZ);
  belts.forEach((b, k) => {
    if (k % PER === 0) out.push(new Uint16Array(NX * NZ * 4).fill(far), new Uint16Array(NX * NZ * 4));
    const dist = out[out.length - 2]!, high = out[out.length - 1]!, c = k % PER;
    near.fill(band);
    let p: { x: number; y: number; z: number } | null = null;
    for (let i = 0; i < POINTS; i++) {
      // A little past the edge, so nothing is left standing on the seam itself.
      const f = b.at(b.s0 + ((b.s1 - b.s0) * i) / (POINTS - 1)), over = i === 0 ? -1 : i === POINTS - 1 ? 1 : 0;
      const q = { x: f.x + f.tx * over, y: f.y, z: f.z + f.tz * over };
      if (p) {
        const ex = q.x - p.x, ez = q.z - p.z, l2 = ex * ex + ez * ez || 1;
        const i0 = Math.max(0, Math.floor((Math.min(p.x, q.x) - band + HALF_X) / sx)), i1 = Math.min(NX - 1, Math.ceil((Math.max(p.x, q.x) + band + HALF_X) / sx));
        const j0 = Math.max(0, Math.floor((Math.min(p.z, q.z) - band + HALF_Z) / sz)), j1 = Math.min(NZ - 1, Math.ceil((Math.max(p.z, q.z) + band + HALF_Z) / sz));
        for (let j = j0; j <= j1; j++) for (let n = i0; n <= i1; n++) {
          const x = (n + 0.5) * sx - HALF_X - p.x, z = (j + 0.5) * sz - HALF_Z - p.z;
          const t = Math.min(1, Math.max(0, (x * ex + z * ez) / l2)), d = Math.hypot(x - ex * t, z - ez * t), at = j * NX + n;
          if (d >= near[at]!) continue;
          near[at] = d;
          dist[at * 4 + c] = THREE.DataUtils.toHalfFloat(d);
          high[at * 4 + c] = THREE.DataUtils.toHalfFloat(p.y + (q.y - p.y) * t);
        }
      }
      p = q;
    }
  });
  return out;
}

// ── The one texture ─────────────────────────────────────────────────────────────────────────────

let layers = 32;
const texture = make(layers);
const uniform: THREE.IUniform = { value: texture };
const free: number[] = [];
let used = 0;
/** Where maps are, and how many shapes use them (by the maps: materials cut alike for the same belts share theirs). */
const claims = new Map<TunnelData['maps'], { first: number; n: number }>();

function make(depth: number): THREE.DataArrayTexture {
  const t = new THREE.DataArrayTexture(new Uint16Array(NX * NZ * 4 * depth), NX, NZ, depth);
  t.format = THREE.RGBAFormat;
  t.type = THREE.HalfFloatType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

const room = (n: number): number => {
  // Freed layers are kept in runs of the same length: every piece needs two, four or (six belts) four.
  const i = free.findIndex((f, k) => n === 2 || (free[k + 1] === f + 2 && n === 4));
  if (i >= 0) return free.splice(i, n / 2)[0]!;
  const at = used;
  used += n;
  if (used > layers) {
    const old = texture.image.data as Uint16Array;
    layers = Math.max(used, layers * 2);
    texture.dispose();
    const data = new Uint16Array(NX * NZ * 4 * layers);
    data.set(old);
    texture.image = { data, width: NX, height: NZ, depth: layers };
    sendAll();
  }
  return at;
};

/** Puts a piece's maps in the texture (once, however often it is asked) and says where: first layer, number of pairs. */
export function claimTunnel(d: TunnelData): { first: number; pairs: number } {
  let c = claims.get(d.maps);
  if (!c) {
    claims.set(d.maps, c = { first: room(d.maps.length), n: 0 });
    const size = NX * NZ * 4;
    d.maps.forEach((m, i) => {
      (texture.image.data as Uint16Array).set(m, (c!.first + i) * size);
      if (uploaded) texture.addLayerUpdate(c!.first + i);
    });
    texture.needsUpdate = true;
  }
  c.n++;
  return { first: c.first, pairs: d.maps.length / 2 };
}

/** One shape less uses them: once nobody does, their place is free. */
export function releaseTunnel(d: TunnelData): void {
  const c = claims.get(d.maps);
  if (!c || --c.n > 0) return;
  claims.delete(d.maps);
  for (let i = 0; i < d.maps.length; i += 2) free.push(c.first + i);
  free.sort((a, b) => a - b);
}

/** How many layers hold maps now (for checks). */
export const tunnelLayers = (): number => used - free.length * 2;

/** The texture is on the graphics chip as it is here, but for the layers noted since: only those are sent. Else all of it is. */
let uploaded = false;
texture.onUpdate = (): void => { uploaded = true; };

/** Nothing of it is on the graphics chip (any more): all of it goes there with the next picture, not only what is new. */
function sendAll(): void {
  uploaded = false;
  texture.clearLayerUpdates();
  texture.needsUpdate = true;
}

/** Frees the graphics memory; the maps are sent again when something with openings is drawn. */
export function restTunnels(): void { texture.dispose(); sendAll(); }

/** The graphics context was lost, and the texture with it. */
export const tunnelsLost = sendAll;

/** For checks: the texture itself. */
export const tunnelTexture = (): THREE.DataArrayTexture => texture;

// ── The shader ──────────────────────────────────────────────────────────────────────────────────

/** The attribute each vertex of a wall carries: first layer, pairs of layers. */
export const TUNNEL_ATTRIBUTE = 'aTunnel';

/** Tells every vertex of `g` (in the piece's frame) which openings are cut into it. */
export function markTunnel(g: THREE.BufferGeometry, at: { first: number; pairs: number }): void {
  const n = g.getAttribute('position').count, a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { a[i * 2] = at.first; a[i * 2 + 1] = at.pairs; }
  g.setAttribute(TUNNEL_ATTRIBUTE, new THREE.BufferAttribute(a, 2));
}

const f = (v: number): string => v.toFixed(4);

/** Makes `m` leave out what lies in the openings; `shade`: and show the inside of walls dark. */
export function cutTunnels(m: THREE.Material, s: TunnelShape, shade: boolean): void {
  const before = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey();
  const top = s.openTop ? 'bvec4(true)' : s.round ? 'roofed(d, up)' : `lessThan(up, vec4(${f(s.height)}))`;
  const head = `
varying vec3 vPiece;
flat varying vec2 vTunnel;
uniform highp sampler2DArray uTunnelMap;
bvec4 roofed(vec4 d, vec4 up) {
  // Straight sides, then half a circle as wide as the opening.
  vec4 r = max(up - ${f(Math.max(0, s.height - s.half))}, 0.0);
  return lessThan(d * d + r * r, vec4(${f(s.half * s.half)}));
}
bool inTunnel() {
  int pairs = int(vTunnel.y + 0.5);
  vec2 at = vPiece.xz / vec2(${f(2 * HALF_X)}, ${f(2 * HALF_Z)}) + 0.5;
  for (int i = 0; i < pairs; i++) {
    float layer = vTunnel.x + float(i * 2);
    vec4 d = textureLod(uTunnelMap, vec3(at, layer), 0.0), up = vPiece.y - textureLod(uTunnelMap, vec3(at, layer + 1.0), 0.0);
    bvec4 a = lessThan(d, vec4(${f(s.half)})), b = greaterThan(up, vec4(-${f(s.below)})), c = ${top};
    for (int k = 0; k < 4; k++) if (a[k] && b[k] && c[k]) return true;
  }
  return false;
}
`;
  m.onBeforeCompile = (shader, renderer): void => {
    before(shader, renderer);
    shader.uniforms['uTunnelMap'] = uniform;
    shader.vertexShader = `varying vec3 vPiece;\nattribute vec2 ${TUNNEL_ATTRIBUTE};\nflat varying vec2 vTunnel;\n${shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\nvPiece = position;\nvTunnel = ${TUNNEL_ATTRIBUTE};`)}`;
    let t = head + shader.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (inTunnel()) discard;');
    if (shade) t = t.replace('#include <opaque_fragment>', `if (!gl_FrontFacing) outgoingLight = vec3(${f(s.inside.r)}, ${f(s.inside.g)}, ${f(s.inside.b)});\n#include <opaque_fragment>`);
    shader.fragmentShader = t;
  };
  m.customProgramCacheKey = (): string => `${key}|tunnel${s.openTop}${s.round}${f(s.below)},${f(s.half)},${f(s.height)},${s.inside.getHexString()}${shade}`;
}
