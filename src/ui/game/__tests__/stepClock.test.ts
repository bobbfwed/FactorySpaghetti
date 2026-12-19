// The countdown of the time limit for each step: in the turn line, for the player whose step it is
// and for everyone else, and on that player's seat; nothing when no such limit runs.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGame } from '../../../engine';
import { playingRoom } from '../../../session/__tests__/helpers';
import type { Room } from '../../../session/room';
import { activeSeat } from '../../../session/room';
import { installFakeDom, type FakeEl } from '../../guide/__tests__/fakeDom';
import type { Ctx } from '../context';
import { initialUi } from '../context';
import { STEP_CLOCK_WORDS, stepClock } from '../stepClock';
import { seatChips } from '../seats';

let undo: () => void = () => undefined;
beforeAll(() => { undo = installFakeDom(); });
afterAll(() => undo());

const game = createGame(5, 4);
const active = activeSeat(game)!;
const NAMES = ['Ann', 'Bea', 'Cal', 'Dee'];

function ctxFor(me: number, phone: boolean, deadline: Room['stepDeadline'] | null): Ctx {
  const base = playingRoom(game, NAMES.map(name => ({ kind: 'human' as const, name })), 0);
  const room: Room = deadline ? { ...base, stepDeadline: deadline } : base;
  return {
    ctrl: { msLeft: (d: number | null) => (d === null ? null : 72_000) }, room, game, me, view: {}, play: {}, feel: {}, busy: false,
    skip: () => undefined, upcomingOrder: null, ui: initialUi(), phone, landscape: false, redraw: () => undefined, camera: {},
  } as unknown as Ctx;
}
const text = (c: unknown): string | null => (c ? (c as FakeEl).textContent : null);

describe('the countdown of the time limit for each step', () => {
  const d = { seat: active, at: 5_000_000 };
  const other = (active + 1) % 4;

  it('in my own turn line: on a computer and on a phone', () => {
    expect(text(stepClock(ctxFor(active, false, d)))).toBe(`${STEP_CLOCK_WORDS.mine.prefix}1:12${STEP_CLOCK_WORDS.mine.suffix}`);
    expect(text(stepClock(ctxFor(active, false, d)))).toBe('No move for 1:12 and the game moves for you');
    expect(text(stepClock(ctxFor(active, true, d)))).toBe('The game moves for you in 1:12');
  });

  it('for everyone else, in the turn line and on the player\'s seat', () => {
    expect(text(stepClock(ctxFor(other, false, d)))).toBe('The game moves for them in 1:12');
    const chips = seatChips(ctxFor(other, true, d)) as unknown as FakeEl;
    const lines = chips.querySelectorAll('.st.mq').map(e => e.textContent);
    expect(lines.some(t => t.includes('their turn') && t.includes('1:12'))).toBe(true);
    expect(lines.filter(t => t.includes('1:12'))).toHaveLength(1);
  });

  it('nothing when no such limit runs, or it is not the shown player\'s', () => {
    expect(stepClock(ctxFor(active, false, null))).toBeNull();
    expect(stepClock(ctxFor(active, false, { seat: other, at: 5_000_000 }))).toBeNull();
    const chips = seatChips(ctxFor(other, true, null)) as unknown as FakeEl;
    expect(chips.querySelectorAll('.st.mq').map(e => e.textContent).some(t => t.includes('1:12'))).toBe(false);
  });
});
