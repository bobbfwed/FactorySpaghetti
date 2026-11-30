// A round end taken together (#61): while the picture still plays other players' moves, the local
// player's input stays live; a move of their own still to be shown, or any other phase, catches the
// picture up first as before. And the "your turn" cue fires for everyone once, when it starts.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GameState, PlayerId } from '../../../engine/state';
import { ROUND_END_PROCEDURE } from '../../../engine/config';
import type { LogEntry, Room } from '../../../session/room';
import { playingRoom } from '../../../session/__tests__/helpers';
import { END, by, caseNotFirst, play } from '../../../play/__tests__/roundEndFixtures';
import { liveDuringLag, togetherStarts } from '../roundEndLive';

const SEATS = [{ kind: 'human' as const, name: 'Ann' }, { kind: 'human' as const, name: 'Bea' }, { kind: 'human' as const, name: 'Cy' }];
const DEFAULT = ROUND_END_PROCEDURE.together;
beforeEach(() => { ROUND_END_PROCEDURE.together = true; });
afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });

function room(g: GameState, seq: number, log: LogEntry[] = []): Room {
  return { ...playingRoom(g, SEATS, 0), seq, log };
}

describe('input during the animation of others\' round-end moves', () => {
  // Made in each test (after the toggle is set), not when the file is collected.
  let s0: GameState, s2: GameState, shown: Room;
  beforeEach(() => {
    s0 = caseNotFirst();
    const s1 = play(s0, { type: 'UPGRADE_BUILDING', pieceId: 'a', oldModule: 3, newModule: 4, freeCredits: 1 });
    s2 = play(s1, by(END, 2 as PlayerId));
    shown = room(s0, 10);
  });

  it('stays live while only other players\' moves are still to be shown', () => {
    const newest = room(s2, 12, [{ seq: 11, seat: 0, text: 'Ann upgraded' }, { seq: 12, seat: 2, text: 'Cy finished' }]);
    expect(liveDuringLag(shown, newest, 1)).toBe(true);
  });

  it('a move of my own still to be shown catches the picture up first', () => {
    const newest = room(s2, 12, [{ seq: 11, seat: 1, text: 'Bea upgraded' }, { seq: 12, seat: 2, text: 'Cy finished' }]);
    expect(liveDuringLag(shown, newest, 1)).toBe(false);
    // An older line of mine (already shown) does not count.
    expect(liveDuringLag(shown, room(s2, 12, [{ seq: 9, seat: 1, text: 'x' }, { seq: 12, seat: 0, text: 'y' }]), 1)).toBe(true);
  });

  it('not outside a round end taken together, nor for a watcher, nor without a lag', () => {
    const newest = room(s2, 12, [{ seq: 12, seat: 0, text: 'y' }]);
    expect(liveDuringLag(shown, newest, null)).toBe(false);
    expect(liveDuringLag(shown, room(s0, 10), 1)).toBe(false);
    expect(liveDuringLag(room({ ...s0, phase: 'placeMeeple' }, 10), newest, 1)).toBe(false);
    ROUND_END_PROCEDURE.together = false;
    expect(liveDuringLag(shown, newest, 1)).toBe(false);
  });
});

describe('the cue when a round end taken together starts', () => {
  let s: GameState;
  beforeEach(() => { s = caseNotFirst(); });
  it('fires once, at the start', () => {
    expect(togetherStarts({ ...s, phase: 'placeMeeple' }, s)).toBe(true);
    // The pointer moving on inside the round end is no new start.
    expect(togetherStarts(s, play(s, END))).toBe(false);
  });
  it('not with the toggle off', () => {
    ROUND_END_PROCEDURE.together = false;
    expect(togetherStarts({ ...s, phase: 'placeMeeple' }, s)).toBe(false);
  });
});
