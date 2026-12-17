// A played Leverage card flies from its player to the discard pile, where it then lies; a bought
// card comes from the deck.

import { describe, expect, it } from 'vitest';
import { applyAction, createGame, legalActions } from '../../engine';
import type { GameState } from '../../engine/state';
import { planTransition } from '../transition';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

function actionsStep(): GameState {
  let s = createGame(7, 2);
  for (let i = 0; i < 400 && s.phase !== 'actions'; i++) {
    const p = (playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? s.turnOrder[s.activePlayerIndex]!;
    const a = s.phase === 'roll' ? { type: 'ROLL_DICE' as const, rolls: Array.from({ length: s.mineCount }, () => 3) } : legalActions(s, p)[0]!;
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(r.error.code);
    s = r.state;
  }
  return s;
}

describe('the flight of a played card', () => {
  it('ends on the discard pile', () => {
    const s0 = actionsStep();
    const me = s0.turnOrder[s0.activePlayerIndex]!;
    const s = { ...s0, players: s0.players.map(p => (p.id === me ? { ...p, hand: [...p.hand, 'embezzlement' as const] } : p)) };
    const r = applyAction(s, { type: 'PLAY_CARD', cardType: 'embezzlement' });
    if (!r.ok) throw new Error(r.error.code);
    const plan = planTransition(s, r.state, [{ kind: 'cardPlayed', seat: me, card: 'embezzlement' }]);
    const fly = plan.steps.find(x => x.kind === 'fromPlayer' && x.item === 'card');
    expect(fly).toMatchObject({ kind: 'fromPlayer', player: me, to: { kind: 'discard' }, card: 'embezzlement' });
  });
});
