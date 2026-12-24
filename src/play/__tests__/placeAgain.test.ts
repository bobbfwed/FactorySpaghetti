// "Move the piece" in the roll step (UNDO_PLACE_PIECE, RULES_CHANGES.md #69): offered only when the
// engine lists it, sends exactly that move, starts with the piece where it was, and the countdown of
// the roll stops and starts again from the full time.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, legalActions } from '../../engine';
import { withoutGoBack } from '../../engine/rules/goBack';
import { AUTO_CONTINUE, AutoContinue, type AutoFacts } from '../autoContinue';
import { W } from '../words';
import { active, findState, gesturesFor, harness } from './helpers';

type Placement = Extract<Action, { type: 'PLACE_PIECE' | 'PLACE_MINE' }>;
const BACK: Action = { type: 'UNDO_PLACE_PIECE' };
function apply(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
  return r.state;
}
const listed = (s: GameState, p: PlayerId, type: Placement['type']): Placement[] => legalActions(s, p).filter((a): a is Placement => a.type === type);

/** A placing step whose piece (or Mine) goes down turned some way, and the state after it. */
function placed(type: Placement['type']): { before: GameState; after: GameState; p: PlayerId; a: Placement } {
  const { state, player } = findState((s, p) => s.phase === 'placePiece' && active(s) === p && listed(s, p, type).some(a => a.rotation === 2), { players: [3] });
  const a = listed(state, player, type).find(x => x.rotation === 2)!;
  return { before: state, after: apply(state, a), p: player, a };
}

describe('Move the piece (#69)', () => {
  for (const [type, label] of [['PLACE_PIECE', W.movePiece], ['PLACE_MINE', W.moveMine]] as const) {
    it(`${type}: "${label}" sends the move; the piece is then in hand where it was, ready to turn or move`, () => {
      const { before, after, p, a } = placed(type);
      const { c, sent } = harness(after, p);
      expect(c.view.step).toBe('roll');
      expect(c.view.primary).toMatchObject({ label: W.rollLabel(after.mineCount), enabled: true });
      expect(c.view.back).toMatchObject({ id: 'back:place', label, enabled: true });
      c.choose('back:place');
      expect(sent).toEqual([BACK]);
      c.update(apply(after, BACK), p);
      expect(c.view.step).toBe('place');
      expect(c.view.back ?? null).toBeNull();
      expect(c.view.ghost).toMatchObject({ q: a.coord.q, r: a.coord.r, rotation: 2, valid: true });
      expect(c.view.confirmBar).toMatchObject({ confirm: true, cancel: true });
      // Turned and confirmed: placed there, turned the new way.
      c.rotate(1);
      const turned = c.view.ghost!.rotation;
      c.confirm();
      expect(sent[1]).toMatchObject({ type, coord: a.coord, rotation: turned });
      // Or moved to another space.
      const other = listed(before, p, type).find(x => x.coord.q !== a.coord.q || x.coord.r !== a.coord.r)!;
      const again = harness(after, p);
      again.c.choose('back:place');
      again.c.update(before, p);
      gesturesFor(again.c, other);
      expect(again.sent[1]).toEqual(other);
    });
  }

  it('putting the piece down (cancel) goes on with the normal start of the step; the next time is not affected', () => {
    const { before, after, p } = placed('PLACE_PIECE');
    const { c } = harness(after, p);
    c.choose('back:place');
    c.update(before, p);
    c.cancel();
    expect(c.view.ghost).toBeNull();
    expect(c.view.targets.some(t => t.kind === 'cell' || t.kind === 'stack')).toBe(true);
    c.update(after, p);
    c.update(before, p);
    expect(c.view.ghost).toBeNull();
  });

  it('is not offered when the engine does not list it', () => {
    const { before, after, p } = placed('PLACE_PIECE');
    const other = after.turnOrder.find(x => x !== p)!;
    expect(harness(after, other).c.view.back ?? null).toBeNull();
    expect(harness(before, p).c.view.back ?? null).toBeNull();
    const { c, sent } = harness(withoutGoBack(after), p);
    expect(c.view.back ?? null).toBeNull();
    c.choose('back:place');
    expect(sent).toEqual([]);
  });
});

describe('the countdown of the roll', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
  afterEach(() => { vi.useRealTimers(); });

  it('stops on going back and starts again from the full time once the piece is placed again', () => {
    const { before, after, p, a } = placed('PLACE_PIECE');
    const { c } = harness(after, p);
    let pressed = 0;
    const auto = new AutoContinue({ facts: (): AutoFacts => ({ step: c.view.autoStep ?? null, held: false }), press: (): void => { pressed++; }, changed: (): void => undefined });
    c.subscribe(() => auto.sync());
    auto.sync();
    vi.advanceTimersByTime(AUTO_CONTINUE.rollMs - 3000);
    expect(auto.view).toMatchObject({ step: 'roll', seconds: 3 });
    c.choose('back:place');
    c.update(before, p);
    expect(auto.view).toBeNull();
    vi.advanceTimersByTime(60_000);
    expect(pressed).toBe(0);
    c.update(apply(before, a), p);
    expect(auto.view).toMatchObject({ step: 'roll', seconds: AUTO_CONTINUE.rollMs / 1000 });
    vi.advanceTimersByTime(AUTO_CONTINUE.rollMs);
    expect(pressed).toBe(1);
    auto.dispose();
  });
});
