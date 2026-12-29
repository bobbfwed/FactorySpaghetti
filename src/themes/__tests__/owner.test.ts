// Whose a building is shows on the building itself in the two 3D looks (Regolith Colony, Frost Moon):
// a part of it takes the owner's colour, in every kind, near and far; an unclaimed building has no
// player's colour on it. The pieces are built here as the table builds them. (Their pictures, which
// these tests cannot judge, are taken with tools/designs/shoot.mjs, view `owners`.)

import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PLAYER_COLORS } from '../../session/playerColors';
import { pieceRng } from '../lib/face';
import { pieceInfo } from '../lib/pieceInfo';
import type { Detail, PieceKind, SolidDesign } from '../lib/types';

const BUILDINGS: readonly PieceKind[] = ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant'];
const DETAILS: readonly Detail[] = ['near', 'far'];

/** The themes paint their pictures on canvases when they are loaded: here a canvas, and the paths drawn on it, that take any call. */
function fakeDocument(): void {
  const any: object = new Proxy(function (): void { /* a context's method */ }, { get: (_t, k): unknown => (k === Symbol.toPrimitive ? (): number => 0 : any), apply: (): object => any, construct: (): object => any, set: (): boolean => true });
  const g = globalThis as { document?: unknown; Path2D?: unknown; DOMMatrix?: unknown };
  g.document ??= { createElement: (): object => ({ width: 0, height: 0, getContext: (): object => any }) };
  g.Path2D ??= any;
  g.DOMMatrix ??= any;
}

const designs: Record<string, SolidDesign> = {};
beforeAll(async () => {
  fakeDocument();
  designs['Regolith Colony'] = (await import('../colony/index')).default;
  designs['Frost Moon'] = (await import('../frost/index')).default;
});

/** How much of a piece is drawn in a colour: the area of its triangles whose three corners have it (mm2). */
function areaIn(root: THREE.Object3D, hex: string): number {
  const want = new THREE.Color(hex), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let area = 0;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const pos = m.geometry.getAttribute('position'), col = m.geometry.getAttribute('color'), index = m.geometry.index, n = index ? index.count : pos.count;
    if (!col) return;
    const is = (i: number): boolean => Math.abs(col.getX(i) - want.r) < 2e-3 && Math.abs(col.getY(i) - want.g) < 2e-3 && Math.abs(col.getZ(i) - want.b) < 2e-3;
    for (let t = 0; t + 2 < n; t += 3) {
      const [i, j, k] = [0, 1, 2].map(d => (index ? index.getX(t + d) : t + d)) as [number, number, number];
      if (!is(i) || !is(j) || !is(k)) continue;
      a.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(pos, j).applyMatrix4(m.matrixWorld); c.fromBufferAttribute(pos, k).applyMatrix4(m.matrixWorld);
      area += b.sub(a).cross(c.sub(a)).length() / 2;
    }
  });
  return area;
}
function triangles(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3; });
  return n;
}

describe.each(['Regolith Colony', 'Frost Moon'])('whose a building is, in %s', (name) => {
  const build = (kind: PieceKind, filled: number, detail: Detail, owner?: string | null, variant = 0): THREE.Object3D => designs[name]!.build(pieceInfo(kind), variant, pieceRng(kind, variant), [], filled, detail, owner);

  it('an unclaimed building has no player\'s colour on it', () => {
    for (const kind of BUILDINGS) for (const detail of DETAILS) for (const owner of [undefined, null]) {
      const piece = build(kind, 0, detail, owner);
      for (const c of PLAYER_COLORS) expect(areaIn(piece, c.hex), `${kind} ${detail}: ${c.name}`).toBe(0);
    }
  });

  it('a claimed building shows its owner\'s colour, plainly, near and far, and no other player\'s', () => {
    for (const kind of BUILDINGS) for (const detail of DETAILS) for (const c of PLAYER_COLORS) {
      const piece = build(kind, 1, detail, c.hex);
      // A band 1.4 mm high round a building 20 mm across is about 90 mm2.
      expect(areaIn(piece, c.hex), `${kind} ${detail}: ${c.name}`).toBeGreaterThan(80);
      for (const other of PLAYER_COLORS) if (other !== c) expect(areaIn(piece, other.hex), `${kind} ${detail} of ${c.name}: ${other.name}`).toBe(0);
    }
  });

  it('the far building shows no less than half as much of it as the near one', () => {
    for (const kind of BUILDINGS) {
      const hex = PLAYER_COLORS[1].hex, near = areaIn(build(kind, 2, 'near', hex), hex), far = areaIn(build(kind, 2, 'far', hex), hex);
      expect(far / near, kind).toBeGreaterThan(0.5);
    }
  });

  it('a building stays within what a piece may cost: about 1,500 triangles far (a Tesseract Factory 2,500), 8,000 near', () => {
    for (const kind of BUILDINGS) for (let v = 0; v < (designs[name]!.variants[kind] ?? 1); v++) {
      const hex = PLAYER_COLORS[0].hex;
      expect(triangles(build(kind, 3, 'far', hex, v)), `${kind} ${v} far`).toBeLessThanOrEqual(kind === 'tesseractFact' ? 2500 : 1600);
      expect(triangles(build(kind, 3, 'near', hex, v)), `${kind} ${v} near`).toBeLessThanOrEqual(8000);
    }
  });
});
