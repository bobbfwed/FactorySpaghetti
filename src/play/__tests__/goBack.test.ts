// "Back to actions" in the meeple step (UNDO_END_ACTIONS, RULES_CHANGES.md #59): offered only when
// the engine lists it, sends exactly that move, and drops a meeple spot being chosen.

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, legalActions } from '../../engine';
import { W } from '../words';
import { withoutGoBack } from '../../engine/rules/goBack';
import { atActions, harness } from './helpers';

function apply(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
  return r.state;
}

const BACK: Action = { type: 'UNDO_END_ACTIONS' };

describe('Back to actions (#59)', () => {
  const { state, player } = atActions(3, 2);
  const meeple = apply(state, { type: 'END_ACTIONS' });
  const other = ((player + 1) % 2) as PlayerId;

  it('is offered in my meeple step right after Done with actions, and sends the move', () => {
    expect(legalActions(meeple, player).at(-1)).toEqual(BACK);
    const { c, sent } = harness(meeple, player);
    expect(c.view.step).toBe('meeple');
    expect(c.view.back).toMatchObject({ id: 'back:actions', label: W.backToActions, enabled: true });
    c.choose('back:actions');
    expect(sent).toEqual([BACK]);
  });

  it('drops a meeple spot that was being chosen', () => {
    const { c, sent } = harness(meeple, player);
    const spot = c.view.targets.find(t => t.kind === 'piece' || t.kind === 'mineSlot')!;
    c.tap(spot);
    expect(c.view.selection?.kind).toBe('meeple');
    c.choose('back:actions');
    expect(sent).toEqual([BACK]);
    expect(c.view.selection).toBeNull();
    expect(c.view.meeplePick).toBeNull();
  });

  it('is not offered when the engine does not list it', () => {
    // Another player's screen; the actions step itself; after the meeple is placed; without the record.
    expect(harness(meeple, other).c.view.back ?? null).toBeNull();
    expect(harness(state, player).c.view.back ?? null).toBeNull();
    const place = legalActions(meeple, player).find(a => a.type === 'PLACE_MEEPLE')!;
    expect(harness(apply(meeple, place), player).c.view.back?.id).toBe('back:meeple'); // only the meeple goes back then (#75)
    expect(harness(withoutGoBack(meeple), player).c.view.back ?? null).toBeNull();
    // A tap on its id when it is not offered sends nothing.
    const { c, sent } = harness(state, player);
    c.choose('back:actions');
    expect(sent).toEqual([]);
  });

  it('after going back, the actions step is mine again with Done with actions', () => {
    const back = apply(meeple, BACK);
    const { c } = harness(back, player);
    expect(c.view.step).toBe('actions');
    expect(c.view.primary).toMatchObject({ label: W.actionsDone, enabled: true });
  });
});
