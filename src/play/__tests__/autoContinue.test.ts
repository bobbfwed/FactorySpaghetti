// The countdowns that press the big button by themselves (owner's request for 0.2.02): the play
// controller marks the roll step and the end of the turn (PlayView.autoStep) only while that button
// is the thing to press; the countdown runs 20 s for the roll and 10 s for the end of the turn,
// presses the button at zero (once), stops for the step on "Wait", stops while anything holds it
// back and restarts from the full time after. A fake clock: no real waiting.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Action } from '../../engine/actions';
import type { CardType } from '../../engine/config';
import type { GameState, Player, PlayerId, TurnPhase } from '../../engine/state';
import { applyAction, legalActions } from '../../engine';
import { AUTO_CONTINUE, AutoContinue, autoContinueHeld, type AutoFacts } from '../autoContinue';
import type { AutoStep } from '../types';
import { W } from '../words';
import { active, findState, gesturesFor, harness } from './helpers';

function patchPlayer(s: GameState, p: PlayerId, patch: Partial<Player>): GameState {
  return { ...s, players: s.players.map((x, i) => (i === p ? { ...x, ...patch } : x)) };
}
function apply(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.state;
}
/** The active player's own turn in `phase`, nothing pending, holding `hand`. */
function at(phase: TurnPhase, hand: CardType[], extra: (s: GameState, p: PlayerId) => boolean = () => true): { s: GameState; p: PlayerId } {
  const { state, player } = findState((s, p) => s.phase === phase && active(s) === p && s.pendingFactoryOps.length === 0
    && s.pendingMineIds.length === 0 && s.overstockPieces.length === 0 && s.round >= 3 && extra(s, p), { players: [3] });
  return { s: patchPlayer({ ...state, cardsPlayedThisTurn: 0 }, player, { hand, inventory: { ore: 3, plate: 2, sphere: 1, tesseract: 0 } }), p: player };
}
const canMeeple = (s: GameState, p: PlayerId): boolean => legalActions(s, p).some(a => a.type === 'PLACE_MEEPLE');

describe('the play controller marks the steps whose button may be pressed by itself', () => {
  it('the roll step with nothing picked up; not while a Leverage card is being played; back after it is put away', () => {
    const { s, p } = at('roll', ['embezzlement']);
    const { c } = harness(s, p);
    expect(c.view.primary).toMatchObject({ label: W.rollLabel(s.mineCount), enabled: true });
    expect(c.view.autoStep).toMatchObject({ step: 'roll' });
    const key = c.view.autoStep!.key;
    c.choose('card:embezzlement');
    expect(c.view.autoStep ?? null).toBeNull();
    c.cancel();
    expect(c.view.autoStep).toEqual({ step: 'roll', key });
  });

  it('the roll step while a Production Increase is spent: not marked until Done', () => {
    const { s, p } = at('roll', ['productionIncrease'], (st, pl) => st.board.some(b => b.claims.some(x => x.ownerId === pl && x.controlModule < 12)));
    const { c, sent } = harness(s, p);
    gesturesFor(c, { type: 'PLAY_CARD', cardType: 'productionIncrease' });
    const s1 = apply(s, sent[0]!);
    c.update(s1, p);
    expect(c.view.instruction).toBe(W.piInstruction(4));
    expect(c.view.autoStep ?? null).toBeNull();
    c.choose('pi:done');
    expect(c.view.autoStep).toMatchObject({ step: 'roll' });
  });

  it('the end of the turn once the meeple is down (a card still playable), not while the meeple is being placed', () => {
    const { s, p } = at('placeMeeple', ['embezzlement'], canMeeple);
    const { c } = harness(s, p);
    expect(c.view.autoStep ?? null).toBeNull();
    const meeple = legalActions(s, p).find(a => a.type === 'PLACE_MEEPLE')!;
    gesturesFor(c, meeple);
    c.update(apply(s, meeple), p);
    expect(c.view.primary).toMatchObject({ label: W.endTurn, enabled: true });
    expect(c.view.autoStep).toMatchObject({ step: 'endTurn' });
    // A Leverage card opened: not marked; put away: marked again.
    c.choose('card:embezzlement');
    expect(c.view.autoStep ?? null).toBeNull();
    c.cancel();
    expect(c.view.autoStep).toMatchObject({ step: 'endTurn' });
  });

  it('"Back to actions" leaves the step (no mark in the actions step)', () => {
    const { s, p } = at('actions', ['embezzlement'], (st, pl) => legalActions(st, pl).some(a => a.type === 'END_ACTIONS'));
    const done = apply(s, legalActions(s, p).find(a => a.type === 'END_ACTIONS')!);
    const back = legalActions(done, p).find(a => a.type === 'UNDO_END_ACTIONS');
    if (!back) return; // nothing to go back to in this position
    const { c } = harness(apply(done, back), p);
    expect(c.view.step).toBe('actions');
    expect(c.view.autoStep ?? null).toBeNull();
  });

  it('not on another player\'s turn, nor in the actions step', () => {
    const { s, p } = at('roll', []);
    const other = s.turnOrder.find(x => x !== p)!;
    expect(harness(s, other).c.view.autoStep ?? null).toBeNull();
    const { s: a, p: q } = at('actions', []);
    expect(harness(a, q).c.view.autoStep ?? null).toBeNull();
  });

  it('a different key for each turn', () => {
    const { s, p } = at('roll', []);
    const k1 = harness(s, p).c.view.autoStep!.key;
    const k2 = harness({ ...s, round: s.round + 1 }, p).c.view.autoStep!.key;
    expect(k1).not.toBe(k2);
  });
});

describe('the countdown (fake clock)', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
  afterEach(() => { vi.useRealTimers(); });

  /** A countdown on facts the test sets. */
  function rig(start: AutoFacts): { a: AutoContinue; facts: { now: AutoFacts }; pressed: AutoStep[]; changes: () => number } {
    const facts = { now: start };
    const pressed: AutoStep[] = [];
    let n = 0;
    const a = new AutoContinue({ facts: (): AutoFacts => facts.now, press: (s): void => { pressed.push(s); }, changed: (): void => { n++; } });
    a.sync();
    return { a, facts, pressed, changes: () => n };
  }
  const roll = (key = 'r1', held = false): AutoFacts => ({ step: { step: 'roll', key }, held });
  const endTurn = (key = 'e1', held = false): AutoFacts => ({ step: { step: 'endTurn', key }, held });

  it('the times are 20 s for the roll and 10 s for the end of the turn', () => {
    expect(AUTO_CONTINUE).toEqual({ rollMs: 20_000, endTurnMs: 10_000 });
  });

  it('the roll: starts at 20, counts down each second, presses at zero, once', () => {
    const { a, pressed, changes } = rig(roll());
    expect(a.view).toEqual({ step: 'roll', seconds: 20, total: 20, waited: false });
    vi.advanceTimersByTime(1000);
    expect(a.view?.seconds).toBe(19);
    expect(changes()).toBeGreaterThanOrEqual(1);
    vi.advanceTimersByTime(18_500);
    expect(a.view?.seconds).toBe(1);
    expect(pressed).toEqual([]);
    vi.advanceTimersByTime(500);
    expect(pressed).toEqual(['roll']);
    // The step is still there (the roll has not arrived yet): never pressed a second time.
    a.sync();
    vi.advanceTimersByTime(60_000);
    expect(pressed).toEqual(['roll']);
    expect(a.view?.seconds).toBeNull();
  });

  it('the end of the turn: starts at 10 and presses at zero', () => {
    const { a, pressed } = rig(endTurn());
    expect(a.view).toMatchObject({ step: 'endTurn', seconds: 10, total: 10 });
    vi.advanceTimersByTime(9_999);
    expect(pressed).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(pressed).toEqual(['endTurn']);
  });

  it('"Wait" stops it for that step only; the next step counts down again', () => {
    const { a, facts, pressed } = rig(roll('r1'));
    vi.advanceTimersByTime(5_000);
    a.wait();
    expect(a.view).toMatchObject({ seconds: null, waited: true });
    vi.advanceTimersByTime(60_000);
    a.sync();
    vi.advanceTimersByTime(60_000);
    expect(pressed).toEqual([]);
    // Something picked up and put away within the same step: still waiting.
    facts.now = { step: null, held: false };
    a.sync();
    facts.now = roll('r1');
    a.sync();
    vi.advanceTimersByTime(60_000);
    expect(pressed).toEqual([]);
    // The end of the turn: a new countdown, 10 s.
    facts.now = endTurn('e1');
    a.sync();
    expect(a.view).toMatchObject({ step: 'endTurn', seconds: 10, waited: false });
    vi.advanceTimersByTime(10_000);
    expect(pressed).toEqual(['endTurn']);
    // The next turn's roll counts down again.
    facts.now = roll('r2');
    a.sync();
    expect(a.view?.seconds).toBe(20);
    vi.advanceTimersByTime(20_000);
    expect(pressed).toEqual(['endTurn', 'roll']);
  });

  it('starting something stops it; backing out restarts it from the full time', () => {
    const { a, facts, pressed } = rig(roll());
    vi.advanceTimersByTime(15_000);
    expect(a.view?.seconds).toBe(5);
    // A Leverage card opened (the step is not marked while it is).
    facts.now = { step: null, held: false };
    a.sync();
    expect(a.view).toBeNull();
    vi.advanceTimersByTime(30_000);
    expect(pressed).toEqual([]);
    facts.now = roll();
    a.sync();
    expect(a.view?.seconds).toBe(20);
    // A panel open (held): stopped; closed: the full time again.
    vi.advanceTimersByTime(12_000);
    facts.now = roll('r1', true);
    a.sync();
    expect(a.view?.seconds).toBeNull();
    vi.advanceTimersByTime(30_000);
    expect(pressed).toEqual([]);
    facts.now = roll('r1', false);
    a.sync();
    expect(a.view?.seconds).toBe(20);
    vi.advanceTimersByTime(19_999);
    expect(pressed).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(pressed).toEqual(['roll']);
  });

  it('held at the moment it would press (the page hidden without a redraw): no press, and the full time once nothing holds it', () => {
    const { a, facts, pressed } = rig(endTurn());
    vi.advanceTimersByTime(9_000);
    facts.now = endTurn('e1', true); // not synced: only seen when it would press
    vi.advanceTimersByTime(1_000);
    expect(pressed).toEqual([]);
    expect(a.view?.seconds).toBeNull();
    facts.now = endTurn('e1', false);
    a.sync();
    expect(a.view?.seconds).toBe(10);
    vi.advanceTimersByTime(10_000);
    expect(pressed).toEqual(['endTurn']);
  });

  it('nothing runs while held from the start, and nothing after dispose', () => {
    const { a, pressed } = rig(roll('r1', true));
    expect(a.view).toMatchObject({ step: 'roll', seconds: null, waited: false });
    vi.advanceTimersByTime(60_000);
    expect(pressed).toEqual([]);
    const b = rig(roll('r9'));
    b.a.dispose();
    vi.advanceTimersByTime(60_000);
    expect(b.pressed).toEqual([]);
  });

  it('a held game holds it (the one place a pause is checked)', () => {
    expect(autoContinueHeld({ hold: true })).toBe(true);
    expect(autoContinueHeld({ hold: false })).toBe(false);
    expect(autoContinueHeld({ hold: false, paused: true })).toBe(true);
  });
});

describe('the countdown presses the real button', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('the roll step: ROLL_DICE is sent after 20 s; the end of the turn: END_TURN after 10 s', () => {
    const { s, p } = at('roll', ['embezzlement']);
    const { c, sent } = harness(s, p);
    const a = new AutoContinue({ facts: (): AutoFacts => ({ step: c.view.autoStep ?? null, held: false }), press: (): void => c.primary(), changed: (): void => undefined });
    a.sync();
    vi.advanceTimersByTime(19_999);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([{ type: 'ROLL_DICE', rolls: [] }]);

    const m = at('placeMeeple', ['embezzlement'], canMeeple);
    const h2 = harness(m.s, m.p);
    const meeple = legalActions(m.s, m.p).find(x => x.type === 'PLACE_MEEPLE')!;
    gesturesFor(h2.c, meeple);
    h2.c.update(apply(m.s, meeple), m.p);
    const b = new AutoContinue({ facts: (): AutoFacts => ({ step: h2.c.view.autoStep ?? null, held: false }), press: (): void => h2.c.primary(), changed: (): void => undefined });
    b.sync();
    vi.advanceTimersByTime(10_000);
    expect(h2.sent).toEqual([meeple, { type: 'END_TURN' }]);
  });
});
