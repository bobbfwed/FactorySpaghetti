// Taking the piece just placed back (UNDO_PLACE_PIECE, RULES_CHANGES.md #69) on the table: the piece (or
// the dropped Mine) travels from its space back to its pile, drawn once all the way.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Action } from '../../engine/actions';
import { applyAction, legalActions } from '../../engine';
import type { GameState } from '../../engine/state';
import { moveEvents } from '../../session/events';
import { findState } from '../../play/__tests__/helpers';
import { Animator } from '../animator';
import { PENDING_MINE_LIFT, boardBounds, minePileAt, piecePlacement, revealedPose, sideLayout } from '../layout';
import { planTransition } from '../transition';

const BACK: Action = { type: 'UNDO_PLACE_PIECE' };
function ok(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
  return r.state;
}

describe('the piece goes back to its pile the way it came', () => {
  for (const type of ['PLACE_PIECE', 'PLACE_MINE'] as const) {
    it(type, () => {
      const { state: before, player } = findState((s, p) => s.phase === 'placePiece' && s.turnOrder[s.activePlayerIndex] === p && legalActions(s, p).some(a => a.type === type), { players: [3] });
      const prev = ok(before, legalActions(before, player).find(a => a.type === type)!);
      const next = ok(prev, BACK);
      const piece = prev.board.at(-1)!;
      const plan = planTransition(prev, next, moveEvents(prev, next, BACK, player));
      expect(plan.steps.map(s => s.kind)).toEqual(['unplace']);

      const side = sideLayout(boardBounds(next.board), next.mineCount);
      const a = new Animator(new THREE.Group(), () => new THREE.Color());
      a.start(prev, next, plan.steps, 1, 0, side);
      const at = piecePlacement(piece);
      expect(a.leaving().pieces).toHaveLength(1);
      const from = a.leaving().pieces[0]!.at!;
      for (const [is, want] of [[from.x, at.x], [from.y, 0], [from.z, at.z], [from.yaw, at.yaw]] as const) expect(is).toBeCloseTo(want, 6);
      expect(a.returning(piece.id)).toBe(true); // not drawn on the pile meanwhile
      a.update(plan.baseMs - 0.001);
      const m = minePileAt(side, next, piece.id);
      const stack = next.stacks.findIndex(s => s.pieces[0]?.id === piece.id);
      const to = type === 'PLACE_MINE' ? { ...m, y: m.y + PENDING_MINE_LIFT } : revealedPose(side, stack, next.stacks[stack]!.pieces.length);
      const end = a.leaving().pieces[0]!.at!;
      expect(end.x).toBeCloseTo(to.x, 1);
      expect(end.y).toBeCloseTo(to.y, 1);
      expect(end.z).toBeCloseTo(to.z, 1);
      a.update(plan.baseMs + 1);
      expect(a.leaving().pieces).toEqual([]);
      expect(a.returning(piece.id)).toBe(false);
      a.dispose();
    });
  }
});
