// The turn bar's round badge: "End of round N" during the round-end turns of round N (when the
// engine already counts round N + 1), "Round N" otherwise.

import { describe, it, expect } from 'vitest';
import { roundBadge } from '../turnBar';
import { findState } from '../../../session/__tests__/helpers';
import type { GameState } from '../../../engine/state';
import { ROUND_END_PROCEDURE } from '../../../engine/config';
import { playRandom } from '../../../play/__tests__/helpers';
import { roundLines } from '../../../session/describe';
import { shownRound } from '../../../session/rounds';
import { turnQueue } from '../../../play/queue';

describe('the turn bar round badge', () => {
  it('names the round that has just ended during the round-end turns', () => {
    const g = findState(2, s => s.phase === 'roundEnd' && s.round >= 3);
    const b = roundBadge(g);
    expect(`${b.prefix}${b.num}`).toBe(`End of round ${g.round - 1}`);
  });

  it('at the first round end taken together: "End of round 1", the same round as the log line (#61)', () => {
    const was = ROUND_END_PROCEDURE.together;
    ROUND_END_PROCEDURE.together = true;
    try {
      // The move into the first round end: the engine already counts round 2.
      let prev: GameState | null = null;
      let pair: [GameState, GameState] | null = null;
      playRandom(4, 3, 3000, (s) => {
        if (!pair && prev && prev !== s && prev.phase !== 'roundEnd' && s.phase === 'roundEnd') pair = [prev, s];
        prev = s;
      });
      expect(pair).not.toBeNull();
      const [before, after] = pair!;
      expect(after.round).toBe(2);
      const b = roundBadge(after);
      expect(`${b.prefix}${b.num}`).toBe('End of round 1');
      const line = roundLines(before, after).find(l => l.startsWith('End of round'));
      expect(line).toMatch(/^End of round 1:/);
      // The text view's header and the queue read the same shown round; the queue's last line names the next round.
      expect(shownRound(after)).toEqual({ round: 1, roundEnd: true });
      const marks = turnQueue(after, p => `P${p}`).items.filter(i => i.kind === 'mark').map(i => (i as { text: string }).text);
      expect(marks.at(-1)).toMatch(/^Round 2: /);
    } finally { ROUND_END_PROCEDURE.together = was; }
  });

  it('shows the round being played otherwise', () => {
    const g = findState(2, s => s.phase === 'roll' && s.round >= 3);
    const b = roundBadge(g);
    expect(`${b.prefix}${b.num}`).toBe(`Round ${g.round}`);
  });
});
