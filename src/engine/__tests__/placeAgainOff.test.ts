// Placing the piece again (#69) with its config toggle switched OFF (GO_BACK_TO_PLACEMENT = false): a
// placement makes no record, going back is never listed and the engine refuses it. The toggle is a
// config constant, so this file mocks the config module (on, the default, is in placeAgain.test.ts).

import { describe, expect, it, vi } from 'vitest';

vi.mock('../config', async importOriginal => {
  const real = await importOriginal<typeof import('../config')>();
  return { ...real, GO_BACK_TO_PLACEMENT: false };
});

import { applyAction, legalActions } from '../reducer';
import { createGame } from '../rules/setup';
import type { GameState } from '../state';

describe('placing the piece again, switched off', () => {
  it('a placement makes no record, nothing lists going back, and the engine refuses it', () => {
    let s: GameState = createGame(42, 2);
    while (s.phase !== 'roll') {
      const r = applyAction(s, legalActions(s, s.turnOrder[s.activePlayerIndex]!)[0]!);
      if (!r.ok) throw new Error(r.error.code);
      s = r.state;
    }
    expect('placementUndo' in s).toBe(false);
    expect(legalActions(s, s.turnOrder[s.activePlayerIndex]!)).not.toContainEqual({ type: 'UNDO_PLACE_PIECE' });
    const r = applyAction(s, { type: 'UNDO_PLACE_PIECE' });
    expect(r.ok ? null : r.error.code).toBe('GO_BACK_OFF');
  });
});
