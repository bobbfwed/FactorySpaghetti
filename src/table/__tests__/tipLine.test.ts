// Tutorial mode's suggested line of belts (tipLine.ts): an outline in the Tip's colour, never a chain
// in a player's colour; which way it points; where it starts and ends; and that it comes to rest.

import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Belt, BoardPiece, GameState } from '../../engine/state';
import { applyAction } from '../../engine';
import { advise } from '../../advice';
import { findMoment } from '../../advice/moments';
import { BELT_THICKNESS, TILE_TOP, pointWorld } from '../layout';
import { LIFT_LEVEL } from '../beltLift';
import { modulePlace } from '../modulePlace';
import { MODEL_NAMES, type ModelLib } from '../models';
import { PreviewLayer } from '../preview';
import type { TableScene } from '../scene';
import { TIP_COLOR, tipBelts, tipLineGeometry } from '../tipLine';

const lib: ModelLib = new Map(MODEL_NAMES.map(n => [n, []]));
const base = new THREE.BufferGeometry();
base.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
const sceneOf = (game: GameState | null): TableScene => ({ game, hidePileTop: false, hideMineId: null }) as unknown as TableScene;

const m = findMoment('line', 202, 3)!;
const line = advise(m.state, 0)!.line!;
const segments = line.belts.map(b => ({ pieceId: b.pieceId, from: b.from, to: b.to }));

const T: BoardPiece = { id: 'T', type: 'blank', coord: { q: 0, r: 0 }, rotation: 0, claims: [], input: null, output: null };
const topOf = (g: THREE.BufferGeometry): number => {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  let y = -Infinity;
  for (let i = 0; i < p.count; i++) y = Math.max(y, p.getY(i));
  return y;
};

describe("the tip's suggested line of belts", () => {
  it('has one start and one end, points the way the belts will once laid, and joins up between', () => {
    const belts = tipBelts(m.state, segments);
    expect(belts).toHaveLength(segments.length);
    expect(belts.filter(b => b.starts)).toHaveLength(1);
    expect(belts.filter(b => b.ends)).toHaveLength(1);
    const at = (id: string, p: number): { x: number; z: number } => pointWorld(m.state.board.find(b => b.id === id)!, p);
    // From the start each belt's head meets the next one's tail, up to the end.
    let cur = belts.find(b => b.starts)!;
    const seen = [cur];
    while (!cur.ends) {
      const h = at(cur.pieceId, cur.head);
      const next = belts.find(b => b !== cur && Math.hypot(at(b.pieceId, b.tail).x - h.x, at(b.pieceId, b.tail).z - h.z) < 10.5);
      expect(next).toBeDefined();
      cur = next!;
      seen.push(cur);
      expect(seen.length).toBeLessThanOrEqual(belts.length);
    }
    expect(seen).toHaveLength(belts.length);
  });

  it('is drawn in the Tip\'s light blue only: no belt chain and no player colour; gone when it is taken away', () => {
    const layer = new PreviewLayer(lib, base);
    const visible = (): THREE.Mesh[] => layer.root.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.visible);
    layer.setTipLine(segments);
    layer.update(0, 0, sceneOf(m.state));
    expect(layer.tipShown).toBe(true);
    const shown = visible();
    expect(shown.length).toBeGreaterThan(0);
    for (const o of shown) {
      const mat = o.material as THREE.ShaderMaterial;
      expect(mat.name).toBe('tip-line');
      expect((mat.uniforms.uBlue!.value as THREE.Color).getHex(THREE.LinearSRGBColorSpace)).toBe(TIP_COLOR);
      expect(o.geometry.getAttribute('color')).toBeUndefined();
    }
    layer.setTipLine(null);
    layer.update(1, 0, sceneOf(m.state));
    expect(layer.tipShown).toBe(false);
    expect(visible()).toHaveLength(0);
    layer.dispose();
  });

  it('lies over a belt already laid on the tile, as the belt will', () => {
    const laid: Belt = { id: 'a', ownerId: 0, pieceId: 'T', fromPoint: 0, toPoint: 6 };
    const seg = [{ pieceId: 'T', from: 3, to: 9 }];
    const flat = topOf(tipLineGeometry({ board: [T], belts: [] } as unknown as GameState, seg)!);
    const over = topOf(tipLineGeometry({ board: [T], belts: [laid] } as unknown as GameState, seg)!);
    expect(flat).toBeGreaterThan(TILE_TOP + BELT_THICKNESS);
    expect(over - flat).toBeGreaterThan(LIFT_LEVEL * 0.8);
  });

  it('nothing for a line that no longer fits the board', () => {
    expect(tipLineGeometry(m.state, [{ pieceId: 'gone', from: 0, to: 1 }])).toBeNull();
    expect(tipLineGeometry(null, segments)).toBeNull();
  });

  it('moves no Control Module: they move aside only for belts that are laid', () => {
    const before = m.state.board.map(p => modulePlace(m.state, p));
    const layer = new PreviewLayer(lib, base);
    layer.setTipLine(segments);
    layer.update(0, 0, sceneOf(m.state));
    expect(m.state.board.map(p => modulePlace(m.state, p))).toEqual(before);
    // (Laying the first belt is another state; the suggestion never is.)
    expect(applyAction(m.state, advise(m.state, 0)!.action).ok).toBe(true);
    layer.dispose();
  });

  it('the game screen draws it apart from the player\'s own route, still with animation off or reduced motion; the table lets it rest with the portals', () => {
    const view = readFileSync(new URL('../../ui/game/tableGameView.ts', import.meta.url), 'utf8');
    expect(view).toContain('const ownRoute = v.route ?? v.hoverRoute ?? null;');
    expect(view).toContain("const still = feelState.speed === 'off' || prefersReducedMotion();\n    const lk".replace(/\n/g, view.includes('\r\n') ? '\r\n' : '\n'));
    expect(view).toContain('table.setTipLine(tip, still)');
    const table = readFileSync(new URL('../table.ts', import.meta.url), 'utf8');
    expect(table).toMatch(/portals: previews\.tipShown \? 1 : 0,[^}]*swirl: !tipStill,[^}]*awake: portalAwake\(/);
  });
});
