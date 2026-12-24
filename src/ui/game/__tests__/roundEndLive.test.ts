// A round end taken together (#61): while the picture still plays moves (other players', the
// player's own, the last turn's), the local player's input stays live on the newest state (0.1.12);
// in any other phase a tap catches the picture up first as before. And the "your turn" cue fires
// for everyone once, when it starts.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GameState, PlayerId } from '../../../engine/state';
import { ROUND_END_PROCEDURE } from '../../../engine/config';
import type { LogEntry, Room } from '../../../session/room';
import { playingRoom } from '../../../session/__tests__/helpers';
import { END, by, caseNotFirst, play } from '../../../play/__tests__/roundEndFixtures';
import { liveDuringLag, ownMoveSince, togetherStarts } from '../roundEndLive';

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

  it('stays live while other players\' moves are still to be shown', () => {
    const newest = room(s2, 12, [{ seq: 11, seat: 0, text: 'Ann upgraded' }, { seq: 12, seat: 2, text: 'Cy finished' }]);
    expect(liveDuringLag(shown, newest, 1)).toBe(true);
  });

  it('stays live although a move of my own is still to be shown (0.1.12: my animation never makes me wait)', () => {
    const newest = room(s2, 12, [{ seq: 11, seat: 1, text: 'Bea upgraded' }, { seq: 12, seat: 2, text: 'Cy finished' }]);
    expect(ownMoveSince(shown, newest, 1)).toBe(true);
    expect(liveDuringLag(shown, newest, 1)).toBe(true);
  });

  it('live from the very start of the round end, while the last turn still animates', () => {
    const lastTurn = room({ ...s0, phase: 'placeMeeple', round: s0.round - 1 }, 9);
    expect(liveDuringLag(lastTurn, room(s0, 10), 1)).toBe(true);
  });

  it('a finished player is live too (nothing to do, nothing held up)', () => {
    const done = play(s0, by(END, 1 as PlayerId));
    expect(liveDuringLag(shown, room(done, 11), 1)).toBe(true);
  });

  it('not outside a round end taken together, nor for a watcher, nor for another game', () => {
    const newest = room(s2, 12, [{ seq: 12, seat: 0, text: 'y' }]);
    expect(liveDuringLag(shown, newest, null)).toBe(false);
    expect(liveDuringLag(shown, room({ ...s2, phase: 'actions' }, 12), 1)).toBe(false);
    expect(liveDuringLag(room({ ...s0, seed: s0.seed + 1 }, 10), newest, 1)).toBe(false);
    ROUND_END_PROCEDURE.together = false;
    expect(liveDuringLag(shown, newest, 1)).toBe(false);
  });
});

describe('input during the animation of others\' answers about the buildings my roll activated', () => {
  const g0 = (): GameState => ({ ...caseNotFirst(), phase: 'actions' });
  const me = (g: GameState): number => g.turnOrder[g.activePlayerIndex]!;
  const setup = (): { g: GameState; mine: number; a: number; b: number; line: (seq: number, seat: number | null) => LogEntry; rolled: Room } => {
    const g = g0(), mine = me(g), [a, b] = g.turnOrder.filter(p => p !== mine) as number[];
    const line = (seq: number, seat: number | null): LogEntry => ({ seq, seat, text: 'x' });
    const rolled: Room = { ...room(g, 10, [line(10, mine)]), lastEvents: [{ kind: 'roll', seat: mine, dice: [5, 1, 1] } as unknown as Room['lastEvents'][number]] };
    return { g, mine, a: a!, b: b!, line, rolled };
  };

  it('stays live while an answer plays and another waits', () => {
    const { g, mine, a, b, line } = setup();
    const first = room(g, 11, [line(10, mine), line(11, a)]);
    expect(liveDuringLag(first, first, mine)).toBe(true);
    expect(liveDuringLag(first, room(g, 12, [line(10, mine), line(11, a), line(12, b)]), mine)).toBe(true);
    // Not for the others: it is my turn.
    expect(liveDuringLag(first, first, a)).toBe(false);
  });

  it('not while the roll itself is still shown, alone or with the first answer in the same broadcast', () => {
    const { g, mine, a, line, rolled } = setup();
    expect(liveDuringLag(rolled, rolled, mine)).toBe(false);
    expect(liveDuringLag(rolled, room(g, 11, [line(10, mine), line(11, a)]), mine)).toBe(false);
    const both: Room = { ...room(g, 11, [line(10, mine), line(11, a)]), lastEvents: rolled.lastEvents };
    expect(liveDuringLag(both, both, mine)).toBe(false);
  });

  it('not with a move of my own among them, in another step or turn, or with a gap in the log', () => {
    const { g, mine, a, line } = setup();
    const first = room(g, 11, [line(11, a)]);
    expect(liveDuringLag(first, room(g, 12, [line(11, a), line(12, mine)]), mine)).toBe(false);
    expect(liveDuringLag(first, room({ ...g, phase: 'placeMeeple' }, 12, [line(11, a), line(12, a)]), mine)).toBe(false);
    expect(liveDuringLag(room({ ...g, round: g.round - 1 }, 11), room(g, 12, [line(11, a), line(12, a)]), mine)).toBe(false);
    expect(liveDuringLag(first, room(g, 13, [line(11, a), line(13, a)]), mine)).toBe(false);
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
