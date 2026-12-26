// Draws one object many times. A design hands over ordinary three.js objects; each different one
// (a "proto") is kept off the scene and every mesh in it becomes one instanced mesh, so forty equal
// tiles or modules cost one draw call per material. `update` animates the proto and all copies
// follow. What cannot be instanced (see-through, shader-material and non-mesh objects) is copied.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tunnelDepth, tunnelOf } from './solid';
import { claimTunnel, markTunnel } from './tunnels';
import { FACE_VIEWER, type Animated } from './types';

/** Where a copy goes, asked again for every new camera angle (az, radians) and moment (t, seconds). */
export type PlaceAt = (az: number, t: number, out: THREE.Matrix4) => THREE.Matrix4;

interface Leaf {
  readonly mesh: THREE.Object3D;
  /** The nearest FACE_VIEWER node above it, or null. */
  readonly pivot: THREE.Object3D | null;
  /** For an instanced mesh in the design: its own copies. */
  readonly own: THREE.InstancedMesh | null;
  readonly drawn: THREE.InstancedMesh | readonly THREE.Object3D[];
}

const _p = new THREE.Matrix4(), _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _i = new THREE.Matrix4(), _inv = new THREE.Matrix4();
const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true;
const materials = (m: THREE.Mesh): THREE.Material[] => (Array.isArray(m.material) ? m.material : [m.material]);
/** Drawn copy by copy: sorted by depth, or with a shader that may not know about instances. */
const copied = (m: THREE.Mesh): boolean => materials(m).some(x => x.transparent || (x as THREE.ShaderMaterial).isShaderMaterial) || Object.prototype.hasOwnProperty.call(m, 'onBeforeRender');

/** Meshes with a tunnelMaterial: their place is worked into the geometry, which is then in the piece's frame, and their shadow gets the same opening. */
function bakeTunnels(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), found: THREE.Mesh[] = [];
  root.traverse(o => { if (isMesh(o) && materials(o).some(m => tunnelOf(m))) found.push(o); });
  for (const o of found) {
    const rel = inv.clone().multiply(o.matrixWorld);
    let g: THREE.BufferGeometry;
    if ((o as THREE.InstancedMesh).isInstancedMesh) {
      const im = o as THREE.InstancedMesh, src = im.geometry.index ? im.geometry.toNonIndexed() : im.geometry;
      g = mergeGeometries(Array.from({ length: im.count }, (_, i) => { im.getMatrixAt(i, _i); return src.clone().applyMatrix4(rel.clone().multiply(_i)); }))!;
    } else g = o.geometry.clone().applyMatrix4(rel);
    const plain = new THREE.Mesh(g, o.material);
    plain.name = o.name; plain.userData = o.userData; plain.renderOrder = o.renderOrder;
    const first = materials(o).find(m => tunnelOf(m))!, depth = tunnelDepth(first);
    markTunnel(g, claimTunnel(tunnelOf(first)!));
    if (depth) plain.customDepthMaterial = depth;
    o.removeFromParent();
    root.add(plain);
  }
}

export class Proto {
  private leaves: Leaf[] = [];
  private readonly places: PlaceAt[] = [];
  constructor(readonly root: THREE.Object3D, readonly what: Animated | 'fixed', readonly shadows: { cast: boolean; receive: boolean }) { bakeTunnels(root); }

  add(at: PlaceAt): void { this.places.push(at); }

  /** Make what is drawn, once every place is known. */
  mount(scene: THREE.Object3D): void {
    const n = this.places.length, found: { o: THREE.Object3D; pivot: THREE.Object3D | null }[] = [];
    const walk = (o: THREE.Object3D, pivot: THREE.Object3D | null): void => {
      const p = o.name === FACE_VIEWER ? o : pivot;
      if (isMesh(o) || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite || (o as THREE.Light).isLight) found.push({ o, pivot: p });
      for (const c of o.children) walk(c, p);
    };
    walk(this.root, null);
    for (const { o, pivot } of found) {
      if (isMesh(o) && !copied(o)) {
        const own = (o as THREE.InstancedMesh).isInstancedMesh ? o as THREE.InstancedMesh : null, k = own ? own.count : 1;
        const im = new THREE.InstancedMesh(o.geometry, o.material, n * k);
        im.frustumCulled = false;
        im.castShadow = this.shadows.cast && o.userData['shadow'] !== false;
        im.receiveShadow = this.shadows.receive;
        im.renderOrder = o.renderOrder;
        if (o.customDepthMaterial) im.customDepthMaterial = o.customDepthMaterial;
        if (own?.instanceColor) { const c = new THREE.Color(); for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { own.getColorAt(j, c); im.setColorAt(i * k + j, c); } }
        scene.add(im);
        this.leaves.push({ mesh: o, pivot, own, drawn: im });
      } else {
        const list = Array.from({ length: n }, () => {
          const c = o.clone(false);
          c.matrixAutoUpdate = false;
          c.castShadow = false;
          c.receiveShadow = false;
          scene.add(c);
          return c;
        });
        this.leaves.push({ mesh: o, pivot, own: null, drawn: list });
      }
    }
  }

  /** Put every copy in its place. */
  fill(az: number, t: number): void {
    this.root.updateMatrixWorld(true);
    _inv.copy(this.root.matrixWorld).invert();
    const at = this.places.map(f => f(az, t, new THREE.Matrix4()));
    for (const l of this.leaves) {
      const rel = _inv.clone().multiply(l.mesh.matrixWorld);
      const shown = visible(l.mesh, this.root);
      // Below a pivot: root to pivot, a turn towards the viewer, pivot to mesh.
      const pre = l.pivot ? _inv.clone().multiply(l.pivot.matrixWorld) : null;
      const post = pre ? pre.clone().invert().multiply(rel) : rel;
      at.forEach((place, i) => {
        _p.copy(place);
        if (pre) _p.multiply(pre).multiply(_r.makeRotationY(az - Math.atan2(place.elements[8]!, place.elements[10]!)));
        _p.multiply(post);
        if (l.own) { for (let j = 0; j < l.own.count; j++) { l.own.getMatrixAt(j, _i); (l.drawn as THREE.InstancedMesh).setMatrixAt(i * l.own.count + j, _m.multiplyMatrices(_p, _i)); } }
        else if (Array.isArray(l.drawn)) { const c = l.drawn[i] as THREE.Object3D; c.matrix.copy(_p); c.visible = shown; } else (l.drawn as THREE.InstancedMesh).setMatrixAt(i, _p);
      });
      if (!Array.isArray(l.drawn)) { const im = l.drawn as THREE.InstancedMesh; im.instanceMatrix.needsUpdate = true; im.visible = shown; }
    }
  }
}

function visible(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) { if (!p.visible) return false; if (p === root) break; }
  return true;
}
