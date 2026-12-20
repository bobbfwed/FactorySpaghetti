// "Ten seconds left": once per deadline when the remaining time first falls to 10 s; only for a
// limit of at least 30 s; never when first seen at 7 s or less; never while the game is paused or
// held; a new deadline is a new limit; and only for the limits that run against this player.

import { describe, expect, it } from 'vitest';
import { checkAll, checkTenSeconds, type DeadlineSeen } from '../tenSeconds';
import { gameLive, limitsAgainst } from '../watch';
import type { Room } from '../../../session/room';

/** Feed one deadline the remaining times in order; the times at which the line is said. */
function run(at: number, lefts: number[], live: (i: number) => boolean = () => true): number[] {
  let seen: DeadlineSeen | null = null;
  const said: number[] = [];
  lefts.forEach((left, i) => {
    const r = checkTenSeconds(seen, at, left, live(i));
    seen = r.seen;
    if (r.say) said.push(left);
  });
  return said;
}

const countdown = (from: number, to: number, step = 500): number[] => {
  const out: number[] = [];
  for (let t = from; t >= to; t -= step) out.push(t);
  return out;
};

describe('ten seconds left', () => {
  it('says it once, when the remaining time of a 90 s limit first falls to 10 s', () => {
    expect(run(1000, countdown(90_000, 0))).toEqual([10_000]);
  });

  it('says it for a limit of exactly 30 s (and one seen a moment after it started)', () => {
    expect(run(1, countdown(30_000, 0))).toEqual([10_000]);
    expect(run(2, countdown(29_200, 0))).toEqual([9_700]);
  });

  it('never for a limit shorter than 30 s (an operate question of 16 s, a follow-up of 20 s)', () => {
    expect(run(1, countdown(16_000, 0))).toEqual([]);
    expect(run(2, countdown(20_000, 0))).toEqual([]);
  });

  it('never when the deadline is first seen with 7 s or less left (a late join, a hidden page)', () => {
    expect(run(1, countdown(7_000, 0))).toEqual([]);
    expect(run(2, [6_500, 6_000])).toEqual([]);
  });

  it('not when the time is only seen again at 7 s or less (the page slept through 10 s)', () => {
    expect(run(1, [60_000, 40_000, 12_000, 6_000, 5_000])).toEqual([]);
    expect(run(2, [60_000, 12_000, 9_000, 5_000])).toEqual([9_000]);
  });

  it('never while the game is paused or held', () => {
    expect(run(1, countdown(60_000, 0), () => false)).toEqual([]);
    // Held around the 10 s mark, live again later: said once it is live, while still above 7 s.
    const lefts = countdown(60_000, 0);
    const i10 = lefts.indexOf(10_000);
    expect(run(2, lefts, i => i < i10 || i > i10 + 1)).toEqual([9_000]);
  });

  it('treats a new deadline as a new limit (the host restarted it after a move)', () => {
    const memory0 = {};
    let r = checkAll(memory0, { step: 100 }, () => 9_500, true);
    // first seen at 9.5 s: settled, never said
    expect(r.say).toBe(false);
    r = checkAll(r.memory, { step: 200 }, () => 60_000, true);
    expect(r.say).toBe(false);
    r = checkAll(r.memory, { step: 200 }, () => 10_000, true);
    expect(r.say).toBe(true);
    r = checkAll(r.memory, { step: 200 }, () => 9_500, true);
    expect(r.say).toBe(false);
  });

  it('forgets a limit that stopped running', () => {
    let r = checkAll({}, { roundEnd: 5 }, () => 40_000, true);
    expect(r.memory.roundEnd).toBeDefined();
    r = checkAll(r.memory, {}, () => 0, true);
    expect(r.memory).toEqual({});
  });
});

describe('the limits that run against this player', () => {
  const base = {
    phase: 'playing', hold: false, opDeadline: null, roundEndDeadline: null,
    seats: [
      { index: 0, kind: 'human', autopilot: false },
      { index: 1, kind: 'human', autopilot: false },
      { index: 2, kind: 'bot', autopilot: false },
    ],
    game: { gameOver: false, phase: 'actions', turnOrder: [0, 1, 2], activePlayerIndex: 0, round: 1 },
  } as unknown as Room;

  it('the time limit for each step runs only for its own seat', () => {
    const room = { ...base, stepDeadline: { seat: 0, at: 5000 } } as Room;
    expect(limitsAgainst(room, 0)).toEqual({ step: 5000 });
    expect(limitsAgainst(room, 1)).toEqual({});
    expect(limitsAgainst(room, null)).toEqual({});
  });

  it('a card to discard is this player\'s own clock', () => {
    const room = { ...base, discardDeadlines: [null, 9000, null] } as Room;
    expect(limitsAgainst(room, 1)).toEqual({ discard: 9000 });
    expect(limitsAgainst(room, 0)).toEqual({});
  });

  it('none for a seat a bot plays, or a game that is over', () => {
    const room = { ...base, stepDeadline: { seat: 2, at: 5000 } } as Room;
    expect(limitsAgainst(room, 2)).toEqual({});
    const over = { ...base, stepDeadline: { seat: 0, at: 5000 }, game: { ...base.game!, gameOver: true } } as Room;
    expect(limitsAgainst(over, 0)).toEqual({});
  });

  it('the game is not live while held, paused or waiting for the introduction', () => {
    expect(gameLive(base)).toBe(true);
    expect(gameLive({ ...base, hold: true })).toBe(false);
    expect(gameLive({ ...base, paused: true })).toBe(false);
    expect(gameLive({ ...base, introWait: [0] })).toBe(false);
  });
});
