// Taking the meeple back (UNDO_PLACE_MEEPLE, RULES_CHANGES.md #75) on the table: it lifts off its spot
// and shrinks away, with the sound of a piece; at the end of a round the meeples go home with no show.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Action } from '../../engine/actions';
import { applyAction, legalActions } from '../../engine';
import type { GameState } from '../../engine/state';
import { moveEvents } from '../../session/events';
import { active, findState } from '../../play/__tests__/helpers';
import { Animator } from '../animator';
import { moveFocus } from '../focus';
import { boardBounds, piecePlacement, sideLayout } from '../layout';
import { planTransition, soundOf } from '../transition';

const BACK: Action = { type: 'UNDO_PLACE_MEEPLE' };
function ok(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
  return r.state;
}

describe('the meeple leaves its spot', () => {
  for (const slot of [undefined, 1] as const) {
    it(slot === undefined ? 'from a building' : 'from a Mine point', () => {
      const pick = (s: GameState): Extract<Action, { type: 'PLACE_MEEPLE' }> | undefined =>
        legalActions(s, active(s)).find((a): a is Extract<Action, { type: 'PLACE_MEEPLE' }> => a.type === 'PLACE_MEEPLE' && a.slotIndex === slot);
      const { state, player } = findState((s, p) => s.phase === 'placeMeeple' && active(s) === p && pick(s) !== undefined, { players: [3] });
      const a = pick(state)!;
      const prev = ok(state, a), next = ok(prev, BACK);
      const plan = planTransition(prev, next, moveEvents(prev, next, BACK, player));
      expect(plan.steps.map(s => s.kind)).toEqual(['unmeeple']);
      expect(soundOf(plan.steps[0]!)).toBe('place');
      const at = piecePlacement(prev.board.find(b => b.id === a.pieceId)!);
      expect(moveFocus(prev, next, plan.steps)).toEqual({ x: at.x, z: at.z });

      const an = new Animator(new THREE.Group(), () => new THREE.Color());
      an.start(prev, next, plan.steps, 1, 0, sideLayout(boardBounds(next.board), next.mineCount));
      expect(an.leaving().meeples).toEqual([expect.objectContaining({ player, slot: slot ?? null, y: 0, s: 1 })]);
      an.update(plan.baseMs * 0.6);
      const mid = an.leaving().meeples[0]!;
      expect(mid.y).toBeGreaterThan(10);
      expect(mid.s).toBeLessThan(1);
      an.update(plan.baseMs + 1);
      expect(an.leaving().meeples).toEqual([]);
      an.dispose();
      // Placed again: it drops in as the first time.
      const again = ok(next, a);
      expect(planTransition(next, again, moveEvents(next, again, a, player)).steps.map(s => s.kind)).toEqual(['meeple']);
    });
  }
});
