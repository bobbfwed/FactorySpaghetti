// A second tap on the big button never does what the button has just come to mean (pressGuard.ts):
// played with the real play controller, the real big button (turnBar.ts bigButtonOf) and the click
// listener's own decision (clickCounts), as the table screen puts them together: a move is answered
// after a moment, its animation plays with the button greyed, then the newest state takes over.

import { describe, expect, it } from 'vitest';
import type { Action } from '../../../engine/actions';
import type { GameState, PlayerId } from '../../../engine/state';
import { applyAction, legalActions } from '../../../engine';
import { advise } from '../../../advice';
import { findMoment } from '../../../advice/moments';
import { PlayController } from '../../../play';
import { active, findState, gesturesFor, harness } from '../../../play/__tests__/helpers';
import { BASE_PIECES, inv, roundEndState } from '../../../play/__tests__/roundEndFixtures';
import type { Room } from '../../../session/room';
import { busyView } from '../lockedView';
import { liveDuringLag } from '../roundEndLive';
import { PRESS_WINDOW_MS, STEP_PAUSE_MS, StepWatch, clickCounts, observe, type BigButton, type Control, type Seen } from '../pressGuard';
import { bigButtonOf } from '../turnBar';

const ANSWER = 60, ANIM = 260;

/** The big button of a game screen, on a made-up clock. One finger taps its place; nothing else is pressed. */
class Screen {
  t = 100_000;
  readonly ends: string[] = [];
  private readonly watch = new StepWatch();
  private seen: Seen | undefined;
  private changedAt = -1e9;
  private busyUntil: number | null = null;
  private shown: PlayController | null = null;
  private answers: { at: number; a: Action }[] = [];
  private readonly el = {};

  constructor(private game: GameState, readonly me: PlayerId, readonly c: PlayController, private readonly sent: Action[]) { this.draw(); }

  private get view(): PlayController['view'] { return this.busyUntil !== null ? busyView(this.shown!.view) : this.c.view; }
  get big(): ReturnType<typeof bigButtonOf> { return bigButtonOf(this.view); }
  get greyed(): boolean { return !this.big?.live || this.watch.left(this.t) > 0; }

  private draw(): void {
    const v = this.view, b = bigButtonOf(v);
    this.watch.see(`${this.game.round}|${v.step}|${v.myTurn}`, b, this.t);
    if (b) this.seen = observe(this.seen, b.key, this.t);
  }

  /** What was sent is on its way. */
  private post(): void {
    for (const a of this.sent.splice(0)) { this.ends.push(a.type); this.answers.push({ at: this.t + ANSWER, a: a.type === 'ROLL_DICE' ? { type: 'ROLL_DICE', rolls: Array.from({ length: this.game.mineCount }, () => 1) } : a }); }
  }

  /** Let time pass: answers arrive, animations end. */
  to(t: number): void {
    for (;;) {
      const ans = this.answers[0]?.at ?? Infinity, end = this.busyUntil ?? Infinity, next = Math.min(ans, end);
      if (next > t) break;
      this.t = next;
      if (next === end) { this.busyUntil = null; this.c.update(this.game, this.me); this.post(); this.draw(); continue; }
      const r = applyAction(this.game, this.answers.shift()!.a);
      if (!r.ok) throw new Error(r.error.code);
      this.game = r.state;
      this.shown = new PlayController({ send: (): void => undefined });
      this.shown.update(this.game, this.me);
      this.changedAt = this.t;
      this.busyUntil = this.t + ANIM;
      this.draw();
    }
    this.t = t;
  }

  /** A tap on the big button's place at `t`; whether it went through to a button that can be pressed. */
  tap(t: number, keyboard = false): boolean {
    this.to(t);
    const b = this.big;
    if (!b) return false;
    const control: Control = { el: this.el, name: b.key, keyed: true };
    const ok = clickCounts({
      now: t, control, act: b.key, start: { control, upAt: t }, keyboard, big: !b.confirms, pauseLeft: this.watch.left(t),
      seen: this.seen, strict: true, stateChangedAt: this.changedAt, at: { x: 195, y: 800 }, prev: null,
    });
    if (!ok || !b.live) return false;
    if (b.confirms) this.c.confirm(); else this.c.primary();
    this.post();
    this.draw();
    return true;
  }

  /** The time from which the big button shows `key` and could be pressed but for the pause. */
  liveAt(label: RegExp, limit = 5000): number {
    for (const from = this.t; this.t < from + limit; this.to(this.t + 1)) if (this.big?.live && label.test(this.big.key)) return this.t;
    throw new Error(`never live: ${String(label)} (${this.big?.key ?? 'none'})`);
  }
}

class Reached extends Error {}
/** The screen where `a` needs only its last press (Confirm, or the big button): the gestures before it are made. */
function beforeLastPress(state: GameState, me: PlayerId, a: Action, last: 'confirm' | 'primary'): Screen | null {
  const { c, sent } = harness(state, me);
  const real = c[last].bind(c);
  c[last] = (): void => { throw new Reached(); };
  try { gesturesFor(c, a); return null; } catch (e) { if (!(e instanceof Reached)) return null; } finally { c[last] = real; }
  if (sent.length > 0) return null;
  return new Screen(state, me, c, sent);
}

const DONE = /^primary:Done with actions$/;
const FINISH = /^primary:Finish/;

/** A press now, then a second tap at every moment of the pause: none ends the step; the first after it does. */
function secondTapDropped(make: () => Screen, first: RegExp, then: RegExp, sends: string[]): void {
  const probe = make();
  expect(probe.big?.key).toMatch(first);
  const t0 = probe.t;
  expect(probe.tap(t0 + 1000)).toBe(true);
  const live = probe.liveAt(then);
  for (const dt of [0, 40, 100, 200, 400, STEP_PAUSE_MS - 1]) {
    const s = make();
    expect(s.tap(t0 + 1000)).toBe(true);
    expect(s.tap(live + dt), `second tap ${dt} ms after it went live`).toBe(false);
    expect(s.greyed).toBe(true);
    expect(s.ends).toEqual(sends);
  }
  const s = make();
  s.tap(t0 + 1000);
  s.to(live + STEP_PAUSE_MS);
  expect(s.greyed).toBe(false);
  expect(s.tap(live + STEP_PAUSE_MS)).toBe(true);
}

describe('a second tap where the big button has just changed', () => {
  const inActions = (s: GameState, p: PlayerId): boolean => s.phase === 'actions' && active(s) === p && s.pendingFactoryOps.length === 0 && s.overstockPieces.length === 0;

  const m = findMoment('line', 215, 3)!; // a line of 4 of my own belts (seed 202 until the bots planned the round end as one amount, #74)
  const l = advise(m.state, 0)!.line!;
  const line = (): Screen => {
    const { c, sent } = harness(m.state, 0);
    c.choose('bank:placeBelt');
    c.tap({ kind: 'point', pieceId: l.start.pieceId, point: l.start.point });
    c.tap({ kind: 'point', pieceId: l.end.pieceId, point: l.end.point });
    return new Screen(m.state, 0, c, sent);
  };

  it('"Place 4 belts": the belts go down one after another, a second tap does not end the actions', () => {
    secondTapDropped(line, /^primary:Place \d belts$/, DONE, ['PLACE_BELT', 'PLACE_BELT', 'PLACE_BELT', 'PLACE_BELT']);
  });

  it('"Place 1 belt": greyed Done, live Done; a second tap is dropped, one after the pause ends the actions', () => {
    const { state, player } = findState((s, p) => inActions(s, p) && s.round >= 2 && legalActions(s, p).some(a => a.type === 'PLACE_BELT' && beforeLastPress(s, p, a, 'primary') !== null));
    const a = legalActions(state, player).find(x => x.type === 'PLACE_BELT' && beforeLastPress(state, player, x, 'primary') !== null)!;
    secondTapDropped(() => beforeLastPress(state, player, a, 'primary')!, /^primary:/, DONE, ['PLACE_BELT']);
  });

  /** The first state and move of `type` whose last press is Confirm and after which the same step goes on. */
  const confirmed = (type: Action['type'], phase: 'actions' | 'roundEnd', card?: string): (() => Screen) => {
    let move: Action | null = null;
    const { state, player } = findState((s, p) => {
      if (phase === 'actions' ? !inActions(s, p) : s.phase !== 'roundEnd' || !legalActions(s, p).some(a => a.type === 'END_ACTIONS')) return false;
      for (const a of legalActions(s, p)) {
        if (a.type !== type || (card && (a as { cardType?: string }).cardType !== card)) continue;
        const r = applyAction(s, a);
        if (!r.ok || r.state.phase !== phase || r.state.overstockPieces.length > 0 || !legalActions(r.state, p).some(x => x.type === 'END_ACTIONS')) continue;
        if (beforeLastPress(s, p, a, 'confirm')) { move = a; return true; }
      }
      return false;
    }, { maxSteps: 600 });
    return () => beforeLastPress(state, player, move!, 'confirm')!;
  };

  it('Confirm teleporter', () => { secondTapDropped(confirmed('PLACE_TELEPORTER', 'actions'), /^confirm:Confirm teleporter/, DONE, ['PLACE_TELEPORTER']); });
  it('Remove a belt', () => { secondTapDropped(confirmed('REMOVE_BELT', 'actions'), /^confirm:/, DONE, ['REMOVE_BELT']); });
  it("a card's target (Sink Hole)", () => { secondTapDropped(confirmed('PLAY_CARD', 'actions', 'sinkHole'), /^confirm:Play /, DONE, ['PLAY_CARD']); });

  it('a round-end confirmation (an exchange), then Finish', () => {
    // A material pressed in the player's own inventory asks first what it breaks down into.
    const s = roundEndState(BASE_PIECES(), [{ inventory: inv(0, 2) }, {}]);
    const make = (): Screen => {
      const { c, sent } = harness(s, 0);
      c.choose('inv:plate');
      return new Screen(s, 0, c, sent);
    };
    secondTapDropped(make, /^confirm:/, FINISH, ['EXCHANGE_MATERIALS']);
  });

  it('"Roll", then the start of the actions step (also from the keyboard)', () => {
    const { state, player } = findState((s, p) => {
      if (s.phase !== 'roll' || active(s) !== p) return false;
      const r = applyAction(s, { type: 'ROLL_DICE', rolls: Array.from({ length: s.mineCount }, () => 1) });
      return r.ok && r.state.phase === 'actions' && r.state.pendingFactoryOps.length === 0;
    });
    const make = (): Screen => { const { c, sent } = harness(state, player); return new Screen(state, player, c, sent); };
    secondTapDropped(make, /^primary:Roll/, DONE, ['ROLL_DICE']);
    const s = make();
    s.tap(s.t + 1000);
    expect(s.tap(s.liveAt(DONE) + 400, true)).toBe(false);
  });
});

describe('what the pause never holds back', () => {
  const b = (key: string, over: Partial<BigButton> = {}): BigButton => ({ key, live: true, ends: false, standing: false, confirms: false, ...over });
  const done = b('primary:Done with actions', { ends: true, standing: true });

  it('Done that was the last live button: greyed for an animation and back (a move made without the big button)', () => {
    const w = new StepWatch();
    w.see('a', done, 0);
    w.see('a', { ...done, live: false }, 3000);
    w.see('a', done, 3300);
    expect(w.left(3300)).toBe(0);
    w.see('a', done, 3400);
    expect(w.left(3400)).toBe(0);
  });

  it('"Place N belts" and the confirmations, whatever was there before', () => {
    const w = new StepWatch();
    w.see('a', done, 0);
    w.see('a', b('primary:Place 2 belts'), 100);
    expect(w.left(100)).toBe(0);
    w.see('a', b('confirm:Confirm teleporter:', { confirms: true }), 200);
    expect(w.left(200)).toBe(0);
    // A confirmation at the start of a step neither.
    w.see('b', b('confirm:Confirm placement:', { confirms: true }), 5000);
    expect(w.left(5000)).toBe(0);
  });

  it('Roll waits at the start of its step only; "Back to actions" starts the step, and its pause, again', () => {
    const w = new StepWatch(), roll = b('primary:Roll 1 die', { standing: true });
    w.see('roll', roll, 0);
    expect(w.left(0)).toBe(STEP_PAUSE_MS);
    w.see('roll', b('confirm:Play Short Sale:', { confirms: true }), 5000);
    w.see('roll', roll, 6000);
    expect(w.left(6000)).toBe(0);
    w.see('actions', done, 8000);
    w.see('meeple', b('primary:Place your meeple', { live: false }), 9000);
    expect(w.left(9000)).toBe(0);
    w.see('actions', done, 10_000);
    expect(w.left(10_000)).toBe(STEP_PAUSE_MS);
    expect(w.left(10_000 + STEP_PAUSE_MS)).toBe(0);
  });

  it('"Place N belts" planned while "Done" still waits for the other players\' answers (never live yet in this step)', () => {
    const w = new StepWatch();
    w.see('a', { ...done, live: false }, 0);
    w.see('a', b('primary:Place 2 belts'), 4000);
    expect(w.left(4000)).toBe(0);
    // "Done" live later, where "Place" was: the pause.
    w.see('a', done, 6000);
    expect(w.left(6000)).toBe(STEP_PAUSE_MS);
  });

  it('Finish at a round end another player\'s move began: only the short wait of any new control; after my own End turn the full one', () => {
    const w = new StepWatch(), end = b('primary:End turn', { ends: true, standing: true }), finish = b('primary:Finish round-end steps', { ends: true, standing: true });
    w.see('meeple', end, 0);
    w.see('waiting', null, 3000);
    w.see('roundEnd', finish, 9000);
    expect(w.left(9000)).toBe(PRESS_WINDOW_MS);
    expect(w.left(9000 + PRESS_WINDOW_MS)).toBe(0);
    w.see('meeple', end, 20_000);
    w.see('meeple', { ...end, live: false }, 21_000);
    w.see('roundEnd', finish, 21_100);
    expect(w.left(21_100)).toBe(STEP_PAUSE_MS);
  });
});

describe('a round end taken together: the other players\' moves never hold back my Finish', () => {
  it('a press at any moment counts while they move every 0.3 to 1 s, once the start of the round end is past', () => {
    // Two others exchange materials again and again; the button's meaning and the step stay the same.
    let g = roundEndState(BASE_PIECES(), [{ inventory: inv(2, 2) }, { inventory: inv(0, 6, 6) }, { inventory: inv(0, 6, 6) }]);
    const { c } = harness(g, 0);
    const watch = new StepWatch();
    let seen: Seen | undefined, t = 0, moves = 0;
    const draw = (): void => { const v = c.view, k = bigButtonOf(v)!; watch.see(`${g.round}|${v.step}|${v.myTurn}`, k, t); seen = observe(seen, k.key, t); };
    const press = (): boolean => {
      const key = bigButtonOf(c.view)!.key, control: Control = { el: g, name: key, keyed: true };
      // (The screen does not count a move shown during a round end taken together as a change of its own state: roundEndLive.ts.)
      const changedAt = liveDuringLag({ game: g } as Room, { game: g } as Room, 0) ? -1e9 : t;
      return clickCounts({ now: t, control, act: key, start: { control, upAt: t }, keyboard: false, big: true, pauseLeft: watch.left(t), seen, strict: true, stateChangedAt: changedAt, at: { x: 1, y: 1 }, prev: null });
    };
    watch.see('0|waiting|false', null, -1);
    draw();
    expect(press()).toBe(false);
    t = PRESS_WINDOW_MS;
    for (const wait of [300, 650, 1000, 300, 420, 800, 300, 300, 510, 940]) {
      const by = (1 + (moves % 2)) as PlayerId;
      const a = legalActions(g, by).find(x => x.type === 'EXCHANGE_MATERIALS')!;
      const r = applyAction(g, a);
      if (!r.ok) throw new Error(r.error.code);
      g = r.state;
      moves++;
      c.update(g, 0);
      draw();
      for (let d = 0; d < wait; d += 50) { t += 50; expect(press(), `${d + 50} ms after move ${moves}`).toBe(true); }
    }
    expect(moves).toBe(10);
  });
});
