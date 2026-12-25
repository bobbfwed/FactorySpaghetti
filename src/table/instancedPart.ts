// One mesh drawn many times, each copy with its own place and (if wanted) colour.

import * as THREE from 'three';

const _m = new THREE.Matrix4();

/** One InstancedMesh that grows as needed; fill it with begin() / push() / end(). */
export class InstancedPart {
  mesh: THREE.InstancedMesh;
  private n = 0;
  private cap: number;

  constructor(
    private readonly parent: THREE.Object3D,
    private geometry: THREE.BufferGeometry,
    readonly material: THREE.Material,
    private readonly opts: { cast?: boolean; receive?: boolean; colors?: boolean; order?: number } = {},
    capacity = 16,
  ) {
    this.cap = capacity;
    this.mesh = this.make(capacity);
  }

  private make(cap: number): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(this.geometry, this.material, cap);
    m.castShadow = !!this.opts.cast;
    m.receiveShadow = !!this.opts.receive;
    m.frustumCulled = false;
    if (this.opts.order !== undefined) m.renderOrder = this.opts.order;
    if (this.opts.colors) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    m.count = 0;
    this.parent.add(m);
    return m;
  }

  begin(): void { this.n = 0; }

  /** Swap the shared geometry (level of detail); instances are kept. */
  setGeometry(g: THREE.BufferGeometry): void {
    this.geometry = g;
    this.mesh.geometry = g;
  }

  push(matrix: THREE.Matrix4, color?: THREE.Color): void {
    if (this.n >= this.cap) this.grow();
    this.mesh.setMatrixAt(this.n, matrix);
    if (color && this.mesh.instanceColor) this.mesh.setColorAt(this.n, color);
    this.n++;
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  get count(): number { return this.n; }

  private grow(): void {
    const old = this.mesh;
    this.cap *= 2;
    this.mesh = this.make(this.cap);
    for (let i = 0; i < this.n; i++) {
      old.getMatrixAt(i, _m);
      this.mesh.setMatrixAt(i, _m);
      if (old.instanceColor && this.mesh.instanceColor) {
        const c = new THREE.Color();
        old.getColorAt(i, c);
        this.mesh.setColorAt(i, c);
      }
    }
    this.parent.remove(old);
    old.dispose();
  }

  dispose(): void {
    this.parent.remove(this.mesh);
    this.mesh.dispose();
  }
}

