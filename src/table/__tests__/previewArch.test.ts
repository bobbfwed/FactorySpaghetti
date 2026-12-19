// A belt being planned is the newest on its piece: drawn arching over the belts already laid there
// (beltLift.ts), for the player planning it and for the others watching. Reads public/models/belt.glb.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import type { Belt, BoardPiece, GameState } from '../../engine/state';
import { parseGlb } from '../glb';
import { PreviewLayer } from '../preview';
import { MODEL_NAMES, type ModelLib } from '../models';
import { BELT_THICKNESS, TILE_TOP } from '../layout';
import { LIFT_LEVEL } from '../beltLift';
import type { TableScene } from '../scene';

const lib: ModelLib = new Map(MODEL_NAMES.map(n => [n, []]));
const part = parseGlb(new Uint8Array(readFileSync(join(__dirname, '..', '..', '..', 'public', 'models', 'belt.glb'))))[0]!;
const beltBase = new THREE.BufferGeometry();
beltBase.setAttribute('position', new THREE.BufferAttribute(part.positions, 3));

const T: BoardPiece = { id: 'T', type: 'blank', coord: { q: 0, r: 0 }, rotation: 0, claims: [], input: null, output: null };
const laid: Belt = { id: 'a', ownerId: 0, pieceId: 'T', fromPoint: 0, toPoint: 6 };

function sceneWith(belts: Belt[]): TableScene {
  const game = { board: [T], belts } as unknown as GameState;
  return { game, hidePileTop: false, hideMineId: null } as unknown as TableScene;
}

/** The highest point of everything the layer draws. */
function top(layer: PreviewLayer): number {
  let y = -Infinity;
  layer.root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    const p = o.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (p) for (let i = 0; i < p.count; i++) y = Math.max(y, p.getY(i));
  });
  return y;
}

describe('a planned belt over belts already laid', () => {
  const segment = { pieceId: 'T', from: 3, to: 9 };

  it("the player's own route arches over the belt laid on the tile", () => {
    const flat = new PreviewLayer(lib, beltBase);
    flat.setRoute([{ ...segment, tier: 'own' }], '#2f6fd6');
    flat.update(0, 0, sceneWith([]));
    expect(top(flat)).toBeCloseTo(TILE_TOP + BELT_THICKNESS, 2);
    const over = new PreviewLayer(lib, beltBase);
    over.setRoute([{ ...segment, tier: 'buy' }], '#2f6fd6');
    over.update(0, 0, sceneWith([laid]));
    expect(top(over)).toBeCloseTo(TILE_TOP + BELT_THICKNESS + LIFT_LEVEL, 2);
  });

  it("another player's planned route arches too, and settles when the belt under it goes", () => {
    const layer = new PreviewLayer(lib, beltBase);
    layer.setRoutePreview(1, { start: null, segments: [segment], planned: true }, new THREE.Color(0xd63a2f));
    layer.update(0, 0, sceneWith([laid]));
    expect(top(layer)).toBeCloseTo(TILE_TOP + BELT_THICKNESS + LIFT_LEVEL, 2);
    layer.update(1, 0, sceneWith([]));
    expect(top(layer)).toBeCloseTo(TILE_TOP + BELT_THICKNESS, 2);
  });
});
