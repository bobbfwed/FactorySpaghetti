// The light on what a player may touch (overlay.ts), in one of two treatments:
//   soft  the player's colour laid softly over the table: the printed set, whose plain pieces show it
//         well, and any look that asks for it;
//   rim   for a look with ground of its own colours: a core or band in the player's colour inside a
//         near-white line inside a dark edge. Light next to dark shows on any ground, so what is
//         lit is told from what is not by more than its colour, whichever of the six it is.
// Flat shapes with colours in their corners, one material for each treatment.

import * as THREE from 'three';
import { InstancedPart } from './instancedPart';
import { HEX_RADIUS } from './layout';

type Paint = 'player' | 'light' | 'dark';
/** [radius factor, how solid (0-1), whose colour]. Two rings at one radius make a sharp change. */
export type Ring = readonly [number, number, Paint?];

const LIGHT = new THREE.Color(0xfcfdff), DARK = new THREE.Color(0x05070c);

/** Writes the colours of a shape made below for this player colour. */
export function tint(g: THREE.BufferGeometry, player: THREE.Color): void {
  const paints = g.userData['paints'] as readonly Paint[] | undefined, col = g.getAttribute('color') as THREE.BufferAttribute;
  paints?.forEach((p, i) => { const c = p === 'light' ? LIGHT : p === 'dark' ? DARK : player; col.setXYZ(i, c.r, c.g, c.b); });
  col.needsUpdate = true;
}

/** `sides` corners on each ring, joined ring to ring. `at`: corner `i` of a ring with radius factor `f`, and its height. */
function rings(sides: number, list: readonly Ring[], at: (f: number, i: number, r: number) => readonly [number, number, number]): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], idx: number[] = [], paints: Paint[] = [];
  list.forEach(([f, a, paint], r) => {
    for (let i = 0; i < sides; i++) { pos.push(...at(f, i, r)); col.push(1, 1, 1, a); paints.push(paint ?? 'player'); }
  });
  for (let r = 0; r < list.length - 1; r++) {
    if (list[r]![0] === list[r + 1]![0]) continue;
    for (let i = 0; i < sides; i++) {
      const a = r * sides + i, b = r * sides + ((i + 1) % sides), c = (r + 1) * sides + i, d = (r + 1) * sides + ((i + 1) % sides);
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  if (list.some(x => x[2])) g.userData['paints'] = paints;
  return g;
}

/** Flat ring geometry with soft alpha; `sides` 6 = pointy-top hex. */
export function softRing(sides: number, list: readonly Ring[], radius: number): THREE.BufferGeometry {
  const offset = sides === 6 ? -Math.PI / 6 : 0;
  return rings(sides, list, (f, i) => { const a = offset + (i / sides) * Math.PI * 2; return [Math.cos(a) * radius * f, 0, Math.sin(a) * radius * f]; });
}

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
/** A frame for a card (unit square, scaled per instance); `depth`: the factor across its depth where it is another one. */
function softRect(list: readonly Ring[], depth: readonly number[]): THREE.BufferGeometry {
  return rings(4, list, (f, i, r) => [CORNERS[i]![0] * f, 0, CORNERS[i]![1] * (depth[r] ?? f)]);
}

/**
 * Glowing wall around a pile: an open pointy-top hexagonal tube of unit height (scaled per pile),
 * brightest at the table and fading upwards, so the whole pile reads as outlined from any angle.
 */
function hexWall(radius: number, list: readonly Ring[]): THREE.BufferGeometry {
  return rings(6, list, (y, i) => { const a = -Math.PI / 6 + (i / 6) * Math.PI * 2; return [Math.cos(a) * radius, y, Math.sin(a) * radius]; });
}

interface Shapes { readonly hex: readonly Ring[]; readonly spot: readonly Ring[]; readonly dot: readonly Ring[]; readonly rect: readonly Ring[]; readonly rectDepth: readonly number[]; readonly band: readonly Ring[]; readonly wall: readonly Ring[] }

const SOFT: Shapes = {
  // Hex: faint fill, bright band at the edge, soft fade outside.
  hex: [[0, 0.07], [0.8, 0.1], [0.91, 0.5], [0.97, 0.5], [1.08, 0]],
  spot: [[0, 0.35], [0.55, 0.45], [0.75, 0.75], [1, 0]],
  dot: [[0, 0.35], [0.55, 0.45], [0.75, 0.75], [1, 0]],
  // Fill, bright edge just outside the card, fade.
  rect: [[0, 0.22], [0.5, 0.22], [0.53, 1], [0.58, 0]], rectDepth: [0, 0.5, 0.53, 0.56],
  // A pile to choose: a bright band on the table around it, a glowing wall up its sides, and the usual glow on top.
  band: [[0.98, 0], [1.05, 0.95], [1.2, 0.95], [1.42, 0]],
  wall: [[0, 0.62], [0.6, 0.3], [1, 0.16]],
};
const RIM: Shapes = {
  hex: [[0, 0.1, 'player'], [0.78, 0.16, 'player'], [0.83, 0.9, 'player'], [0.92, 1, 'player'], [0.92, 1, 'light'], [0.972, 1, 'light'], [0.972, 0.75, 'dark'], [1.03, 0, 'dark']],
  // Round something that must stay readable (a sign, a Mine's point): a ring, its middle nearly clear.
  spot: [[0, 0.12, 'player'], [0.5, 0.2, 'player'], [0.6, 0.9, 'player'], [0.76, 1, 'player'], [0.76, 1, 'light'], [0.89, 1, 'light'], [0.89, 0.8, 'dark'], [1.02, 0, 'dark']],
  // A connection point: filled, so that it is told from the ring of an empty socket.
  dot: [[0, 1, 'player'], [0.55, 1, 'player'], [0.55, 1, 'light'], [0.84, 1, 'light'], [0.84, 0.85, 'dark'], [1.12, 0, 'dark']],
  rect: [[0, 0.16, 'player'], [0.47, 0.2, 'player'], [0.5, 1, 'player'], [0.545, 1, 'player'], [0.545, 1, 'light'], [0.57, 1, 'light'], [0.57, 0.75, 'dark'], [0.6, 0, 'dark']], rectDepth: [],
  band: [[0.98, 0, 'player'], [1.03, 1, 'player'], [1.18, 1, 'player'], [1.18, 1, 'light'], [1.25, 1, 'light'], [1.25, 0.75, 'dark'], [1.34, 0, 'dark']],
  wall: [[0, 0.62, 'player'], [0.6, 0.3, 'player'], [1, 0.16, 'player']],
};

/** Everything that lights up, in one treatment: fill between begin() and end(). */
export class GlowParts {
  readonly hex: InstancedPart;
  readonly spot: InstancedPart;
  readonly dot: InstancedPart;
  readonly rect: InstancedPart;
  readonly band: InstancedPart;
  readonly wall: InstancedPart;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly geometries: readonly THREE.BufferGeometry[];
  private color = '';

  constructor(root: THREE.Object3D, readonly rim: boolean) {
    this.material = new THREE.MeshBasicMaterial({
      color: 0xffffff, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -4, side: THREE.DoubleSide,
    });
    const s = rim ? RIM : SOFT, geometries: THREE.BufferGeometry[] = [];
    const part = (g: THREE.BufferGeometry, order: number, capacity: number): InstancedPart => { geometries.push(g); return new InstancedPart(root, g, this.material, { order }, capacity); };
    this.hex = part(softRing(6, s.hex, HEX_RADIUS), 5, 32);
    this.spot = part(softRing(28, s.spot, 1), 6, 32);
    this.dot = part(softRing(20, s.dot, 1), 6, 32);
    this.rect = part(softRect(s.rect, s.rectDepth), 5, 4);
    this.band = part(softRing(6, s.band, HEX_RADIUS), 5, 3);
    this.wall = part(hexWall(HEX_RADIUS + 1.6, s.wall), 7, 3);
    this.geometries = geometries;
  }

  private get parts(): readonly InstancedPart[] { return [this.hex, this.spot, this.dot, this.rect, this.band, this.wall]; }

  begin(color: string): void {
    if (color !== this.color) {
      this.color = color;
      if (this.rim) { const c = new THREE.Color(color); for (const g of this.geometries) tint(g, c); }
      else this.material.color.set(color);
    }
    for (const p of this.parts) p.begin();
  }
  end(): void { for (const p of this.parts) p.end(); }

  dispose(): void {
    for (const p of this.parts) p.dispose();
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
  }
}
