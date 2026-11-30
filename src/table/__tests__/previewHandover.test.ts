// A preview handing over to the real placement (the "phantom piece" bug): when the new state shows
// the piece a player was previewing, the piece travels from where the preview was drawn to its
// place, once, and no preview travels back to the pile. The messages "preview gone" and "new room"
// reach a watcher in either order (clientSession.setRoom emits the cleared preview first, and the
// game screen's redraw runs before the room reaches the table), and the last preview received may
// differ from the placement (a throttled turn or move that never arrived).

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, legalActions } from '../../engine';
import { revealedStack } from '../../engine/rules/pieces';
import { active, findState } from '../../play/__tests__/helpers';
import { PreviewLayer, placedBetween } from '../preview';
import { MODEL_NAMES, type ModelLib } from '../models';
import { boardBounds, sideLayout } from '../layout';
import type { TableScene } from '../scene';
import type { Preview } from '../types';

const lib: ModelLib = new Map(MODEL_NAMES.map(n => [n, []]));

/** The parts of TableScene the preview layer reads, for a game shown now. */
function sceneFor(game: GameState): TableScene {
  const s = {
    game,
    side: sideLayout(boardBounds(game.board), game.mineCount),
    hidePileTop: false,
    hideMineId: null as string | null,
    revealed(): { index: number; type: string; id: string; n: number } | null {
      const g = s.game;
      const i = revealedStack(g);
      const top = i === null ? undefined : g.stacks[i].pieces[0];
      if (i === null || !top || top.type === 'mine') return null;
      return { index: i, type: top.type, id: top.id, n: g.stacks[i].pieces.length };
    },
    revealedPoseNow(): { x: number; y: number; z: number; angle: number } | null {
      const r = s.revealed();
      if (!r) return null;
      const at = s.side.stacks[r.index]!;
      return { x: at.x, y: 40, z: at.z, angle: 0 };
    },
  };
  return s as unknown as TableScene;
}

function apply(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.state;
}

const color = (): THREE.Color => new THREE.Color(0x2f6fd6);

/** A watcher's table: `seat` places a piece from the open pile. */
function piecePlacement(): { prev: GameState; seat: PlayerId; places: Extract<Action, { type: 'PLACE_PIECE' }>[] } {
  const { state, player } = findState((s, p) => s.phase === 'placePiece' && active(s) === p && s.pendingMineIds.length === 0
    && revealedStack(s) !== null && legalActions(s, p).filter(a => a.type === 'PLACE_PIECE').length >= 2);
  const places = legalActions(state, player).filter((a): a is Extract<Action, { type: 'PLACE_PIECE' }> => a.type === 'PLACE_PIECE');
  return { prev: state, seat: player, places };
}

const previewOf = (g: GameState, a: { coord: { q: number; r: number }; rotation?: number }): Preview => {
  const i = revealedStack(g)!;
  return { k: 'piece', pieceType: g.stacks[i].pieces[0]!.type, q: a.coord.q, r: a.coord.r, rotation: a.rotation ?? 0 };
};

describe('another player\'s belts being planned', () => {
  const route = { start: { pieceId: 'a', point: 3 }, segments: [{ pieceId: 'a', from: 3, to: 8 }, { pieceId: 'b', from: 2, to: 7 }], planned: true };

  it('belts laid leave the route at once (the real belts take their place); the rest stays until the preview goes', () => {
    const layer = new PreviewLayer(lib, new THREE.BufferGeometry());
    layer.setRoutePreview(1, route, color());
    layer.setRoutePreview(2, { ...route, planned: false }, color());
    layer.consumeBelts([{ pieceId: 'a', fromPoint: 8, toPoint: 3 }]); // laid the other way round: the same belt
    expect(layer.routePreviews()).toEqual([
      { playerId: 1, start: null, segments: 1, planned: true },
      { playerId: 2, start: null, segments: 1, planned: false },
    ]);
    layer.consumeBelts([{ pieceId: 'b', fromPoint: 2, toPoint: 7 }]);
    expect(layer.routePreviews()).toEqual([]);
  });

  it('null, or nothing to show, removes it at once', () => {
    const layer = new PreviewLayer(lib, new THREE.BufferGeometry());
    layer.setRoutePreview(1, route, color());
    layer.setRoutePreview(3, { start: { pieceId: 'c', point: 0 }, segments: [], planned: false }, color());
    expect(layer.routePreviews().map(r => r.playerId)).toEqual([1, 3]);
    layer.setRoutePreview(1, null, color());
    layer.setRoutePreview(3, { start: null, segments: [], planned: false }, color());
    expect(layer.routePreviews()).toEqual([]);
  });
});

describe('a previewed piece hands over to its placement', () => {
  it('the cleared preview arrives first: no return to the pile, and the piece starts where the preview is', () => {
    const { prev, seat, places } = piecePlacement();
    const a = places[0]!;
    const next = apply(prev, a);
    const placedId = next.board.find(p => !prev.board.some(q => q.id === p.id))!.id;
    const layer = new PreviewLayer(lib, new THREE.BufferGeometry());
    const scene = sceneFor(prev);
    layer.setPreview(seat, previewOf(prev, a), 0, scene, color);
    layer.update(1000, 0, scene);
    // "Preview gone" while the old state is still shown: the piece is still on its pile, so it heads back.
    layer.setPreview(seat, null, 1000, scene, color);
    expect(layer.inspect()).toEqual([{ playerId: seat, kind: 'piece', pieceId: placedId, target: null, leaving: 'pile' }]);
    // A frame later the new room arrives (the table hands over before it shows the new state).
    const from = layer.handOver([placedId], 1016, scene);
    expect(from.get(placedId)).toBeDefined();
    // The piece starts close to where the preview was drawn (it had barely begun to leave), not on the pile.
    const pile = scene.revealedPoseNow(0)!;
    expect(Math.hypot(from.get(placedId)!.x - pile.x, from.get(placedId)!.z - pile.z)).toBeGreaterThan(20);
    expect(layer.inspect()).toEqual([]);
  });

  it('the new room arrives first: the placement takes the preview, and the late "preview gone" does nothing', () => {
    const { prev, seat, places } = piecePlacement();
    const a = places[0]!;
    const next = apply(prev, a);
    const placedId = next.board.find(p => !prev.board.some(q => q.id === p.id))!.id;
    const layer = new PreviewLayer(lib, new THREE.BufferGeometry());
    const scene = sceneFor(prev);
    layer.setPreview(seat, previewOf(prev, a), 0, scene, color);
    layer.update(1000, 0, scene);
    const from = layer.handOver([placedId], 1000, scene);
    expect(from.get(placedId)).toMatchObject({ y: expect.any(Number) });
    (scene as { game: GameState }).game = next;
    layer.setPreview(seat, null, 1016, scene, color);
    expect(layer.inspect()).toEqual([]);
  });

  it('the piece placed elsewhere than the last preview received (both orders): still handed over, never back to the pile', () => {
    const { prev, seat, places } = piecePlacement();
    const shownAt = places[0]!;
    const placed = places.find(p => p.coord.q !== shownAt.coord.q || p.coord.r !== shownAt.coord.r)!;
    const next = apply(prev, placed);
    const placedId = next.board.find(p => !prev.board.some(q => q.id === p.id))!.id;
    for (const order of ['gone first', 'room first'] as const) {
      const layer = new PreviewLayer(lib, new THREE.BufferGeometry());
      const scene = sceneFor(prev);
      layer.setPreview(seat, previewOf(prev, shownAt), 0, scene, color);
      layer.update(1000, 0, scene);
      if (order === 'gone first') layer.setPreview(seat, null, 1000, scene, color);
      const from = layer.handOver([placedId], 1010, scene);
      expect(from.has(placedId), order).toBe(true);
      (scene as { game: GameState }).game = next;
      if (order === 'room first') layer.setPreview(seat, null, 1020, scene, color);
      expect(layer.inspect(), order).toEqual([]);
    }
  });

  it('"preview gone" once the new state is shown (no hand-over happened): removed at once, not sent back to the new pile top', () => {
    const { prev, seat, places } = piecePlacement();
    const next = apply(prev, places[0]!);
    const layer = new PreviewLayer(lib, new THREE.BufferGeometry());
    const scene = sceneFor(prev);
    layer.setPreview(seat, previewOf(prev, places[0]!), 0, scene, color);
    (scene as { game: GameState }).game = next;
    layer.setPreview(seat, null, 1000, scene, color);
    expect(layer.inspect()).toEqual([]);
  });

  it('the new state shown at once (setGame: animation off, hidden tab, resync, Skip), in either order: nothing stays or flies back, the pile is not hidden', () => {
    const { prev, seat, places } = piecePlacement();
    const next = apply(prev, places[0]!);
    expect(placedBetween(prev, next)).toEqual(next.board.filter(p => !prev.board.some(q => q.id === p.id)).map(p => p.id));
    expect(placedBetween(null, next)).toEqual([]);
    for (const order of ['gone first', 'room first'] as const) {
      // What table.setGame does: hand over the pieces placed in between, then show the new state.
      const layer = new PreviewLayer(lib, new THREE.BufferGeometry());
      const scene = sceneFor(prev);
      layer.setPreview(seat, previewOf(prev, places[0]!), 0, scene, color);
      layer.update(1000, 0, scene);
      if (order === 'gone first') layer.setPreview(seat, null, 1000, scene, color);
      layer.handOver(placedBetween(prev, next), 1010, scene);
      (scene as { game: GameState }).game = next;
      if (order === 'room first') layer.setPreview(seat, null, 1020, scene, color);
      layer.update(1030, 0, scene);
      expect(layer.inspect(), order).toEqual([]);
      expect(scene.hidePileTop, order).toBe(false);
    }
    // Even without the hand-over, the next frame ends a preview whose piece is now on the board.
    const layer = new PreviewLayer(lib, new THREE.BufferGeometry());
    const scene = sceneFor(prev);
    layer.setPreview(seat, previewOf(prev, places[0]!), 0, scene, color);
    layer.setPreview(seat, null, 1000, scene, color);
    expect(layer.inspect()[0]?.leaving).toBe('pile');
    (scene as { game: GameState }).game = next;
    layer.update(1010, 0, scene);
    expect(layer.inspect()).toEqual([]);
    expect(scene.hidePileTop).toBe(false);
  });

  it('a choice taken back (the piece still on its pile): the preview does return to the pile', () => {
    const { prev, seat, places } = piecePlacement();
    const layer = new PreviewLayer(lib, new THREE.BufferGeometry());
    const scene = sceneFor(prev);
    layer.setPreview(seat, previewOf(prev, places[0]!), 0, scene, color);
    layer.setPreview(seat, null, 1000, scene, color);
    expect(layer.inspect()[0]?.leaving).toBe('pile');
  });

  it('a dropped Mine: handed over in either order, never back onto its pile once placed', () => {
    const { state: prev, player: seat } = findState((s, p) => s.phase === 'placePiece' && s.pendingMineIds.length > 0 && active(s) === p);
    const a = legalActions(prev, seat).find((x): x is Extract<Action, { type: 'PLACE_MINE' }> => x.type === 'PLACE_MINE')!;
    const next = apply(prev, a);
    const mineId = prev.pendingMineIds[0]!;
    const preview: Preview = { k: 'piece', pieceType: 'mine', q: a.coord.q, r: a.coord.r, rotation: a.rotation ?? 0 };
    for (const order of ['gone first', 'room first'] as const) {
      const layer = new PreviewLayer(lib, new THREE.BufferGeometry());
      const scene = sceneFor(prev);
      layer.setPreview(seat, preview, 0, scene, color);
      layer.update(1000, 0, scene);
      if (order === 'gone first') {
        layer.setPreview(seat, null, 1000, scene, color);
        expect(layer.inspect()[0]?.leaving).toBe('mine');
      }
      expect(layer.handOver([mineId], 1010, scene).has(mineId), order).toBe(true);
      (scene as { game: GameState }).game = next;
      if (order === 'room first') layer.setPreview(seat, null, 1020, scene, color);
      expect(layer.inspect(), order).toEqual([]);
    }
  });

  it('a meeple preview is consumed by its placement even while it was already lifting away', () => {
    const { state, player } = findState((s, p) => s.phase === 'placeMeeple' && active(s) === p && legalActions(s, p).some(a => a.type === 'PLACE_MEEPLE'));
    const m = legalActions(state, player).find((x): x is Extract<Action, { type: 'PLACE_MEEPLE' }> => x.type === 'PLACE_MEEPLE')!;
    const layer = new PreviewLayer(lib, new THREE.BufferGeometry());
    const scene = sceneFor(state);
    layer.setPreview(player, { k: 'meeple', pieceId: m.pieceId, slot: m.slotIndex === undefined ? null : (m.slotIndex as 0 | 1) }, 0, scene, color);
    layer.setPreview(player, null, 1000, scene, color);
    expect(layer.inspect()[0]?.leaving).toBe('away');
    layer.consume({ kind: 'meeple', playerId: player });
    expect(layer.inspect()).toEqual([]);
  });
});
