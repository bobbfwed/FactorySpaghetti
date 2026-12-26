// The path of a belt that runs under the ground (underground.ts), as it is drawn on the ground: a
// see-through band in the owner's colour with dashed edges, the way maps show a tunnel, and arrow
// heads that stand still. Weaker than a belt that lies on the ground, and calm where several cross.

import * as THREE from 'three';
import type { Detail, PieceBelt } from './types';

export interface BuriedLook {
  /** Half the band's width: the belt's own. */
  readonly half: number;
  /** How solid the band, its dashes and its arrow heads are, 0 to 1. */
  readonly fill: number; readonly edge: number; readonly arrow: number;
  /** The colour of the dashes: moved this far from the owner's towards white. */
  readonly edgeLight?: number;
  /** The colours multiplied by how solid they are (for a material that adds light). */
  readonly premultiplied?: boolean;
}

const DASH = 3.4, GAP = 2.4, EDGE = 0.9, ARROWS = 13;
const WHITE = new THREE.Color('#ffffff');

/** How much sooner a planned path begins (mm): no slot is cut for it, so its belt goes out of sight sooner. */
const SOONER = 3.4;

/** The path between the slots, lying at height `y`, with four colour components. */
export function buriedPath(b: PieceBelt, y: number, look: BuriedLook, detail?: Detail): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], own = new THREE.Color(b.color), more = b.planned ? SOONER : 0, from = b.buried!.from - more, to = b.buried!.to + more, far = detail === 'far', h = look.half;
  /** A strip from s0 to s1 between two distances from the middle line. */
  const strip = (s0: number, s1: number, w0: number, w1: number, up: number, c: THREE.Color, a: number, step: number): void => {
    const n = Math.max(1, Math.ceil((s1 - s0) / step)), k = look.premultiplied ? a : 1;
    const at = (s: number, w: number): readonly [number, number, number] => { const f = b.at(s); return [f.x - f.tz * w, y + up, f.z + f.tx * w]; };
    for (let i = 0; i < n; i++) {
      const p = s0 + ((s1 - s0) * i) / n, q = s0 + ((s1 - s0) * (i + 1)) / n, A = at(p, w0), B = at(p, w1), C = at(q, w1), D = at(q, w0);
      pos.push(...A, ...B, ...C, ...A, ...C, ...D);
      for (let j = 0; j < 6; j++) col.push(c.r * k, c.g * k, c.b * k, a);
    }
  };
  strip(from, to, -h, h, 0, own, look.fill, far ? 5 : 2);
  const line = own.clone().lerp(WHITE, look.edgeLight ?? 0.1), n = Math.max(1, Math.round((to - from + GAP) / (DASH + GAP))), pitch = (to - from + GAP) / n;
  for (let i = 0; i < n; i++) for (const side of [-1, 1]) {
    const w = side * h, i0 = from + i * pitch;
    strip(i0, i0 + pitch - GAP, Math.min(w, w - side * EDGE), Math.max(w, w - side * EDGE), 0.012, line, look.edge, far ? 9 : 1.7);
  }
  // The arrow heads, evenly from slot to slot.
  const m = Math.max(1, Math.round((to - from) / ARROWS)), light = own.clone().lerp(WHITE, 0.7), k = look.premultiplied ? look.arrow : 1;
  for (let i = 0; i < m; i++) {
    const s = from + ((to - from) * (i + 0.5)) / m, f = b.at(s), a = h * 0.52, t = 1.5;
    const p = (u: number, w: number): readonly [number, number, number] => [f.x + f.tx * u - f.tz * w, y + 0.02, f.z + f.tz * u + f.tx * w];
    for (const side of [-1, 1]) {
      // One arm: its tip on the middle line, its end back and out.
      const tip = p(1.5, 0), tipIn = p(1.5 - t, 0), end = p(1.5 - a, side * a), endIn = p(1.5 - a - t, side * a);
      const quad = side > 0 ? [tipIn, endIn, end, tipIn, end, tip] : [tipIn, end, endIn, tipIn, tip, end];
      for (const v of quad) { pos.push(...v); col.push(light.r * k, light.g * k, light.b * k, look.arrow); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}

/**
 * The material that shows a buried path behind what stands on the ground, under a building: a mere
 * trace. It is drawn among the solid things (blended by its own hand, not `transparent`), after the
 * pieces and before what stands on them (ABOVE_TRACE), so that it never lies over a number.
 */
export const traceMaterial = (): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({
  name: 'trace', vertexColors: true, depthWrite: false, depthFunc: THREE.GreaterDepth, toneMapped: false,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
});
export const TRACE_ORDER = 1, ABOVE_TRACE = 2;
/** Everything in it is drawn after the traces. */
export function aboveTrace<T extends THREE.Object3D>(o: T): T { o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.renderOrder = ABOVE_TRACE; }); return o; }

/** A mesh of it, which throws no shadow. */
export function buriedMesh(g: THREE.BufferGeometry, m: THREE.Material, order = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(g, m);
  mesh.name = m.name;
  mesh.renderOrder = order;
  mesh.userData['shadow'] = false;
  return mesh;
}

/** A flat shape as material seen through the ground: `shape` lies at y = 0, facing up. */
export function buriedShape(shape: THREE.BufferGeometry, color: THREE.ColorRepresentation, alpha: number, up: number, premultiplied = false): THREE.BufferGeometry {
  const g = (shape.index ? shape.toNonIndexed() : shape).translate(0, up, 0), n = g.getAttribute('position').count, c = new THREE.Color(color), k = premultiplied ? alpha : 1, a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set([c.r * k, c.g * k, c.b * k, alpha], i * 4);
  return g.setAttribute('color', new THREE.BufferAttribute(a, 4));
}
