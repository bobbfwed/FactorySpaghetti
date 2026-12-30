// Placing the meeple again (#75) with its config toggle switched OFF (GO_BACK_TO_MEEPLE = false): it is
// never listed and the engine refuses it. The toggle is a config constant, so this file mocks the
// config module (on, the default, is in moveMeeple.test.ts).

import { describe, expect, it, vi } from 'vitest';

vi.mock('../config', async importOriginal => {
  const real = await importOriginal<typeof import('../config')>();
  return { ...real, GO_BACK_TO_MEEPLE: false };
});

import { applyAction, legalActions } from '../reducer';
import { createGame } from '../rules/setup';
import type { Action } from '../actions';
import type { GameState } from '../state';

describe('placing the meeple again, switched off', () => {
  it('with the meeple down only ending the turn is listed, and the engine refuses taking it back', () => {
    let s: GameState = createGame(42, 2);
    const go = (a: Action): void => {
      const r = applyAction(s, a);
      if (!r.ok) throw new Error(r.error.code);
      s = r.state;
    };
    const moves = (): Action[] => legalActions(s, s.turnOrder[s.activePlayerIndex]!);
    const step = (): GameState['phase'] => s.phase;
    while (step() !== 'roll') go(moves()[0]!);
    go({ type: 'ROLL_DICE', rolls: [6] });
    while (step() === 'actions') go(moves().find(a => a.type === 'END_ACTIONS') ?? moves()[0]!);
    go(moves().find(a => a.type === 'PLACE_MEEPLE')!);
    expect(moves()).toEqual([{ type: 'END_TURN' }]);
    const r = applyAction(s, { type: 'UNDO_PLACE_MEEPLE' });
    expect(r.ok ? null : r.error.code).toBe('GO_BACK_OFF');
  });
});
