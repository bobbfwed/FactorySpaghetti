// "Move meeple" beside End turn (UNDO_PLACE_MEEPLE, RULES_CHANGES.md #75): after Confirm the meeple is
// down and the turn waits for End turn or its countdown, never ending by itself at once; taking the
// meeple back lights every spot again with none chosen, and no countdown runs until it is placed again.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Action, PlaceMeepleAction } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, legalActions } from '../../engine';
import { AUTO_CONTINUE, AutoContinue, type AutoFacts } from '../autoContinue';
import { W } from '../words';
import { active, findState, gesturesFor, harness, isLit } from './helpers';

const BACK: Action = { type: 'UNDO_PLACE_MEEPLE' };
function apply(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
  return r.state;
}
const places = (s: GameState, p: PlayerId): PlaceMeepleAction[] => legalActions(s, p).filter((a): a is PlaceMeepleAction => a.type === 'PLACE_MEEPLE');
const hand = (s: GameState, p: PlayerId, cards: GameState['players'][number]['hand']): GameState =>
  ({ ...s, cardsPlayedThisTurn: 0, players: s.players.map(x => (x.id === p ? { ...x, hand: cards } : x)) });

const FOUND = findState((s, p) => s.phase === 'placeMeeple' && active(s) === p && places(s, p).length >= 3, { players: [3] });
const P = FOUND.player;
/** My meeple step with no card to play: ending the turn is all there is once the meeple is down. */
const START = hand(FOUND.state, P, []);
const [ONE, TWO] = places(START, P) as [PlaceMeepleAction, PlaceMeepleAction];

describe('Move meeple (#75)', () => {
  for (const cards of [[], ['embezzlement']] as const) {
    it(`Confirm places the meeple and the turn then waits, ${cards.length ? 'with' : 'without'} a card to play`, () => {
      const s = hand(START, P, [...cards]);
      const { c, sent } = harness(s, P);
      gesturesFor(c, ONE);
      expect(sent).toEqual([ONE]);
      c.update(apply(s, ONE), P);
      expect(sent).toEqual([ONE]); // nothing more is sent
      expect(c.view.primary).toMatchObject({ label: W.endTurn, enabled: true, ends: true });
      expect(c.view.autoStep).toMatchObject({ step: 'endTurn' });
      expect(c.view.back).toMatchObject({ id: 'back:meeple', label: 'Move meeple', enabled: true });
      c.primary();
      expect(sent).toEqual([ONE, { type: 'END_TURN' }]);
    });
  }

  it('takes the meeple back: every spot lit, none chosen, no countdown, no End turn; as often as I like', () => {
    const { c, sent } = harness(apply(START, ONE), P);
    let s = apply(START, ONE);
    for (const spot of [TWO, ONE]) {
      c.choose('back:meeple');
      expect(sent.at(-1)).toEqual(BACK);
      s = apply(s, BACK);
      c.update(s, P);
      expect(c.view.step).toBe('meeple');
      expect(c.view.back ?? null).toBeNull();
      expect(c.view.meeplePick).toBeNull();
      expect(c.view.confirmBar).toBeNull();
      expect(c.view.autoStep ?? null).toBeNull();
      expect(c.view.primary).toMatchObject({ label: W.meepleChoose, enabled: false });
      for (const a of places(START, P)) {
        expect(isLit(c.view, a.slotIndex === undefined ? { kind: 'piece', pieceId: a.pieceId } : { kind: 'mineSlot', pieceId: a.pieceId, slot: a.slotIndex })).toBe(true);
      }
      // A tap only chooses the spot; it is placed when I confirm.
      const n = sent.length;
      c.tap(spot.slotIndex === undefined ? { kind: 'piece', pieceId: spot.pieceId } : { kind: 'mineSlot', pieceId: spot.pieceId, slot: spot.slotIndex });
      expect(sent).toHaveLength(n);
      c.confirm();
      expect(sent.at(-1)).toEqual(spot);
      s = apply(s, spot);
      c.update(s, P);
      expect(c.view.back).toMatchObject({ id: 'back:meeple' });
    }
  });

  it('is not offered to another player, nor before the meeple is down', () => {
    const down = apply(START, ONE);
    const other = down.turnOrder.find(x => x !== P)!;
    expect(harness(down, other).c.view.back ?? null).toBeNull();
    expect(harness(START, P).c.view.back?.id).not.toBe('back:meeple');
    const { c, sent } = harness(START, P);
    c.choose('back:meeple');
    expect(sent).toEqual([]);
  });
});

describe('the countdown of End turn', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
  afterEach(() => { vi.useRealTimers(); });

  it('stops when the meeple is taken back and starts again from the full time once it is placed again', () => {
    const down = apply(START, ONE);
    const { c } = harness(down, P);
    let pressed = 0;
    const auto = new AutoContinue({ facts: (): AutoFacts => ({ step: c.view.autoStep ?? null, held: false }), press: (): void => { pressed++; }, changed: (): void => undefined });
    c.subscribe(() => auto.sync());
    auto.sync();
    vi.advanceTimersByTime(AUTO_CONTINUE.endTurnMs - 2000);
    expect(auto.view).toMatchObject({ step: 'endTurn', seconds: 2 });
    c.choose('back:meeple');
    const back = apply(down, BACK);
    c.update(back, P);
    expect(auto.view).toBeNull();
    vi.advanceTimersByTime(120_000);
    expect(pressed).toBe(0);
    c.update(apply(back, TWO), P);
    expect(auto.view).toMatchObject({ step: 'endTurn', seconds: AUTO_CONTINUE.endTurnMs / 1000 });
    vi.advanceTimersByTime(AUTO_CONTINUE.endTurnMs);
    expect(pressed).toBe(1);
    auto.dispose();
  });
});
