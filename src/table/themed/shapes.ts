// From what a design hands over (ordinary three.js objects) to geometry the table can draw in few
// calls: everything that never moves is put into the thing's own frame and merged per material,
// vertices that are equal are stored once, and what `update` moves is kept apart.

import * as THREE from 'three';
import { tunnelOf } from '../../themes/lib/solid';
import { claimTunnel, markTunnel, type TunnelData } from '../../themes/lib/tunnels';
import { FACE_VIEWER } from '../../themes/lib/types';

/** One geometry of one material. `rel`: its place in the thing (null: worked into the geometry). */
export interface Leaf {
  readonly material: THREE.Material;
  readonly geometry: THREE.BufferGeometry;
  readonly shadow: boolean;
  readonly order: number;
  /** The mesh it was, for a leaf that moves or turns to the viewer: its place is read from it. */
  readonly mesh: THREE.Object3D | null;
  /** The FACE_VIEWER node it hangs on, or null. */
  readonly pivot: THREE.Object3D | null;
}
export interface Flat {
  readonly leaves: readonly Leaf[];
  /** What cannot be drawn together with others (lines, points, sprites, shaders that know nothing of batches). */
  readonly loose: readonly THREE.Object3D[];
  /** Openings used, to be given back with the shape. */
  readonly tunnels: readonly TunnelData[];
}

const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true;
const _i = new THREE.Matrix4();

/** A shader of a design's own that does not take a place per copy. */
const alone = (m: THREE.Material): boolean => (m as THREE.ShaderMaterial).isShaderMaterial === true && !(m as THREE.ShaderMaterial).vertexShader.includes('batching');

/** Splits a design's object. `moves(o)`: `update` moves this mesh. */
export function flatten(root: THREE.Object3D, moves: (o: THREE.Object3D) => boolean = () => false): Flat {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const still = new Map<string, { material: THREE.Material; shadow: boolean; order: number; gs: THREE.BufferGeometry[] }>();
  const leaves: Leaf[] = [], loose: THREE.Object3D[] = [], tunnels: TunnelData[] = [];
  const walk = (o: THREE.Object3D, above: THREE.Object3D | null, shown: boolean): void => {
    const pivot = o.name === FACE_VIEWER ? o : above, seen = shown && (o.visible || moves(o));
    if (!seen) return;
    if (isMesh(o)) {
      const list = Array.isArray(o.material) ? o.material : [o.material];
      if (list.some(alone)) loose.push(o);
      else list.forEach((material, k) => { add(o, material, list.length > 1 ? k : null, pivot); });
    } else if ((o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) loose.push(o);
    for (const c of o.children) walk(c, pivot, seen);
  };
  const add = (o: THREE.Mesh, material: THREE.Material, group: number | null, pivot: THREE.Object3D | null): void => {
    const shadow = o.userData['shadow'] !== false, order = o.renderOrder;
    let g = plain(o.geometry, material.vertexColors, group);
    if (g.getAttribute('position').count === 0) return;
    const im = o as THREE.InstancedMesh;
    if (im.isInstancedMesh) g = join(Array.from({ length: im.count }, (_, i) => { im.getMatrixAt(i, _i); return g.clone().applyMatrix4(_i); }));
    if (pivot || moves(o)) { leaves.push({ material, geometry: weld(g), shadow, order, mesh: o, pivot }); return; }
    g.applyMatrix4(inv.clone().multiply(o.matrixWorld));
    const cut = tunnelOf(material);
    if (cut) { tunnels.push(cut); markTunnel(g, claimTunnel(cut)); }
    const key = `${material.uuid}|${shadow}|${order}|${colorSize(g)}`, l = still.get(key);
    if (l) l.gs.push(g); else still.set(key, { material, shadow, order, gs: [g] });
  };
  walk(root, null, true);
  for (const s of still.values()) leaves.push({ material: s.material, geometry: weld(join(s.gs)), shadow: s.shadow, order: s.order, mesh: null, pivot: null });
  return { leaves, loose, tunnels };
}

/** Triangles without an index, with position, normal, uv and (if the material uses it) colour, as plain floats. */
function plain(g0: THREE.BufferGeometry, colour: boolean, group: number | null): THREE.BufferGeometry {
  const src = g0.index ? g0.toNonIndexed() : g0, pos = src.getAttribute('position');
  let from = 0, to = pos?.count ?? 0;
  if (group !== null) { const r = g0.groups.find(x => x.materialIndex === group); from = r?.start ?? 0; to = r ? Math.min(to, r.start + r.count) : 0; }
  const n = Math.max(0, Math.floor((to - from) / 3) * 3), out = new THREE.BufferGeometry();
  const take = (name: string, size: number, fill: number): void => {
    const a = src.getAttribute(name) as THREE.BufferAttribute | undefined, v = new Float32Array(n * size);
    if (!a) v.fill(fill);
    else if (a.itemSize === size && a.array instanceof Float32Array && !(a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) v.set(a.array.subarray(from * size, (from + n) * size));
    else for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) v[i * size + c] = a.getComponent(from + i, c);
    out.setAttribute(name, new THREE.BufferAttribute(v, size));
  };
  if (!pos) { out.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3)); return out; }
  take('position', 3, 0);
  if (src.hasAttribute('normal')) take('normal', 3, 0); else out.computeVertexNormals();
  take('uv', 2, 0);
  // Four components: how much of what lies behind shows (a glow fading out at its edge).
  if (colour) take('color', (src.getAttribute('color') as THREE.BufferAttribute | undefined)?.itemSize === 4 ? 4 : 3, 1);
  return out;
}

/** Components of a shape's colours: 3, or 4 with see-through edges; 0 without colours. Shapes that differ in it cannot share a geometry. */
export const colorSize = (g: THREE.BufferGeometry): number => (g.getAttribute('color') as THREE.BufferAttribute | undefined)?.itemSize ?? 0;

function join(gs: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (gs.length === 1) return gs[0]!;
  const out = new THREE.BufferGeometry(), n = gs.reduce((a, g) => a + g.getAttribute('position').count, 0);
  for (const name of Object.keys(gs[0]!.attributes)) {
    const size = gs[0]!.getAttribute(name).itemSize, v = new Float32Array(n * size);
    let at = 0;
    for (const g of gs) { const a = g.getAttribute(name).array as Float32Array; v.set(a, at); at += a.length; }
    out.setAttribute(name, new THREE.BufferAttribute(v, size));
  }
  return out;
}

/** The same triangles with every distinct vertex stored once. */
export function weld(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const names = Object.keys(g.attributes), n = g.getAttribute('position').count;
  const bits = names.map((k) => { const a = g.getAttribute(k).array as Float32Array; return new Uint32Array(a.buffer, a.byteOffset, a.length); }), sizes = names.map(k => g.getAttribute(k).itemSize);
  let cap = 16;
  while (cap < n * 2) cap *= 2;
  const table = new Int32Array(cap).fill(-1), first = new Uint32Array(n), index = new Uint32Array(n);
  let m = 0;
  for (let i = 0; i < n; i++) {
    let h = 2166136261;
    for (let a = 0; a < bits.length; a++) { const b = bits[a]!, s = sizes[a]!; for (let c = 0; c < s; c++) h = Math.imul(h ^ b[i * s + c]!, 16777619); }
    h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13;
    let at = h & (cap - 1), hit = -1;
    for (; table[at] !== -1; at = (at + 1) & (cap - 1)) {
      const j = first[table[at]!]!;
      let same = true;
      for (let a = 0; same && a < bits.length; a++) { const b = bits[a]!, s = sizes[a]!; for (let c = 0; c < s; c++) if (b[i * s + c] !== b[j * s + c]) { same = false; break; } }
      if (same) { hit = table[at]!; break; }
    }
    if (hit < 0) { hit = m; table[at] = m; first[m++] = i; }
    index[i] = hit;
  }
  const out = new THREE.BufferGeometry();
  names.forEach((k, a) => {
    const s = sizes[a]!, src = g.getAttribute(k).array as Float32Array, v = new Float32Array(m * s);
    for (let i = 0; i < m; i++) for (let c = 0; c < s; c++) v[i * s + c] = src[first[i]! * s + c]!;
    out.setAttribute(k, new THREE.BufferAttribute(v, s));
  });
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

const keys = new WeakMap<THREE.Material, string>();
const SKIP = new Set(['uuid', 'name', 'version', 'userData', 'id', '_listeners']);
/**
 * Two materials with the same key look the same and are drawn as one (a design may make its
 * tunnelMaterials piece by piece). A material with shader changes of its own counts as equal to
 * another only when their customProgramCacheKey agrees.
 */
export function materialKey(m: THREE.Material): string {
  const hit = keys.get(m);
  if (hit !== undefined) return hit;
  let key = m.uuid;
  if (!(m as THREE.ShaderMaterial).isShaderMaterial) {
    const value = (v: unknown): string => {
      if (v === null || typeof v !== 'object') return String(v);
      const o = v as { isTexture?: boolean; uuid?: string; isColor?: boolean; toArray?: () => number[] };
      if (o.isTexture) return o.uuid!;
      if (o.toArray) return o.toArray().join(',');
      return JSON.stringify(v);
    };
    const own = m as unknown as Record<string, unknown>;
    key = `${m.type}|${m.customProgramCacheKey()}|${Object.keys(own).filter(k => !SKIP.has(k) && typeof own[k] !== 'function').sort().map(k => `${k}=${value(own[k])}`).join(';')}`;
  }
  keys.set(m, key);
  return key;
}

/** Not lying level: a piece on its way over from face down to face up. */
export const tilted = (m: THREE.Matrix4): boolean => m.elements[5]! < 0.999 * Math.hypot(m.elements[4]!, m.elements[5]!, m.elements[6]!);
