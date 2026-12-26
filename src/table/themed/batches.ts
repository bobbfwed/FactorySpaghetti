// Draws any number of different shapes in one call per material (THREE.BatchedMesh): all pieces,
// belts and parts of a theme share one large geometry for each material. This looks after the room in
// those geometries: places of shapes that are gone are used again, and more room is made in time.

import * as THREE from 'three';
import { TUNNEL_ATTRIBUTE } from '../../themes/lib/tunnels';
import { tunnelDepth } from '../../themes/lib/solid';
import { colorSize, materialKey, type Leaf } from './shapes';

interface Hole { readonly geo: number; readonly verts: number; readonly index: number }

export class Batch {
  mesh: THREE.BatchedMesh;
  /** Places of geometries that are gone. */
  private holes: Hole[] = [];
  private readonly sizes = new Map<number, { verts: number; index: number }>();
  private capV: number;
  private capI: number;
  private usedV = 0;
  private usedI = 0;
  private count = 0;

  constructor(material: THREE.Material, shadow: boolean, order: number, first: THREE.BufferGeometry) {
    this.capV = Math.max(4096, first.getAttribute('position').count * 4);
    this.capI = Math.max(8192, first.index!.count * 4);
    this.mesh = new THREE.BatchedMesh(64, this.capV, this.capI, material);
    this.mesh.frustumCulled = false; // each copy is checked by itself
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = order;
    this.mesh.name = material.name;
    const depth = shadow && first.hasAttribute(TUNNEL_ATTRIBUTE) ? tunnelDepth(material) : null;
    if (depth) this.mesh.customDepthMaterial = depth;
  }

  add(g: THREE.BufferGeometry): number {
    const verts = g.getAttribute('position').count, index = g.index!.count;
    let best = -1;
    this.holes.forEach((h, i) => { if (h.verts >= verts && h.index >= index && h.verts <= verts * 1.6 + 64 && (best < 0 || h.verts < this.holes[best]!.verts)) best = i; });
    if (best >= 0) {
      const h = this.holes.splice(best, 1)[0]!;
      this.mesh.setGeometryAt(h.geo, g);
      this.sizes.set(h.geo, { verts: h.verts, index: h.index });
      return h.geo;
    }
    if (this.usedV + verts > this.capV || this.usedI + index > this.capI) this.makeRoom(verts, index);
    const geo = this.mesh.addGeometry(g);
    this.sizes.set(geo, { verts, index });
    this.usedV += verts; this.usedI += index;
    return geo;
  }

  private makeRoom(verts: number, index: number): void {
    // Close the holes first when they are worth it.
    const lost = this.holes.reduce((a, h) => a + h.verts, 0), lostI = this.holes.reduce((a, h) => a + h.index, 0);
    if (lost > this.capV * 0.25) {
      for (const h of this.holes) this.mesh.deleteGeometry(h.geo);
      this.holes = [];
      this.mesh.optimize();
      this.usedV -= lost; this.usedI -= lostI;
      if (this.usedV + verts <= this.capV * 0.8 && this.usedI + index <= this.capI * 0.8) return;
    }
    this.reserve(Math.ceil((this.usedV + verts) * 1.5), Math.ceil((this.usedI + index) * 1.5));
  }

  /** Room for this many vertices and indices in all. */
  reserve(verts: number, index: number): void {
    if (verts <= this.capV && index <= this.capI) return;
    this.capV = Math.max(this.capV, verts); this.capI = Math.max(this.capI, index);
    this.mesh.setGeometrySize(this.capV, this.capI);
  }

  remove(geo: number): void {
    const s = this.sizes.get(geo);
    if (!s) return;
    this.sizes.delete(geo);
    this.holes.push({ geo, ...s });
  }

  instance(geo: number): number {
    if (this.count >= this.mesh.maxInstanceCount) this.mesh.setInstanceCount(this.mesh.maxInstanceCount * 2);
    this.count++;
    return this.mesh.addInstance(geo);
  }
  release(id: number): void { this.count--; this.mesh.deleteInstance(id); }

  get vertices(): number { return this.usedV; }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.dispose(); }
}

export class Batches {
  readonly root = new THREE.Group();
  private readonly by = new Map<string, Batch>();
  /** Every material something is drawn with, to free its graphics memory with the theme (equal ones that are drawn with another are not kept). */
  readonly materials = new Set<THREE.Material>();

  of(leaf: Leaf): Batch {
    const key = `${materialKey(leaf.material)}|${leaf.shadow}|${leaf.order}|${colorSize(leaf.geometry)}`;
    let b = this.by.get(key);
    if (!b) {
      b = new Batch(leaf.material, leaf.shadow, leaf.order, leaf.geometry);
      this.materials.add(leaf.material);
      this.by.set(key, b);
      this.root.add(b.mesh);
    }
    return b;
  }

  get size(): number { return this.by.size; }
  list(): { name: string; vertices: number }[] { return [...this.by.values()].map(b => ({ name: b.mesh.name, vertices: b.vertices })); }

  dispose(): void {
    for (const b of this.by.values()) b.dispose();
    this.by.clear();
    for (const m of this.materials) freeMaterial(m);
    this.materials.clear();
  }
}

/** Frees the graphics memory of a material and its textures. A design keeps them: they are sent again when next drawn. */
export function freeMaterial(m: THREE.Material): void {
  for (const v of Object.values(m)) if (v && typeof v === 'object' && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose();
  m.dispose();
}
