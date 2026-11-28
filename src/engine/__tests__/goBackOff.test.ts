// Going back to the actions (#59) with its config toggle switched OFF (GO_BACK_AFTER_ACTIONS =
// false): END_ACTIONS makes no record, going back is never listed and the engine refuses it. The
// toggle is a config constant, so this file mocks the config module (on, the default, is covered in
// goBack.test.ts).

import { describe, it, expect, vi } from 'vitest';

vi.mock('../config', async importOriginal => {
  const real = await importOriginal<typeof import('../config')>();
  return { ...real, GO_BACK_AFTER_ACTIONS: false };
});

import { applyAction, legalActions } from '../reducer';
import { GO_BACK_AFTER_ACTIONS } from '../config';
import { activePlayer, expectOk, reachActionsPhase } from './helpers';

describe('going back to the actions, switched off', () => {
  it('the mock is in effect', () => {
    expect(GO_BACK_AFTER_ACTIONS).toBe(false);
  });

  it('Done with actions makes no record, nothing lists going back, and the engine refuses it', () => {
    const s = reachActionsPhase(42, 2);
    const me = activePlayer(s);
    const after = expectOk(applyAction(s, { type: 'END_ACTIONS' }));
    expect(after.phase).toBe('placeMeeple');
    expect(after.actionsUndo).toBeUndefined();
    expect(legalActions(after, me).some(a => a.type === 'UNDO_END_ACTIONS')).toBe(false);
    const r = applyAction(after, { type: 'UNDO_END_ACTIONS' });
    expect(r.ok ? null : r.error.code).toBe('GO_BACK_OFF');
  });
});
