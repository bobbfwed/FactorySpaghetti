// The Hard Bot (id 'greedy') is the Smart Bot of 2026-11-28 under a new name: it must play
// move for move as it did before the Medium and Easy Bots were built on the same procedure
// (docs/SMART_BOT_LOG.md, "Hard, Medium and Easy"). Each fixed game below is played with the
// runner's seeded dice and every move is hashed; the expected hashes were taken from the bot
// before that change (commit 1e70cf0). A change to the shared procedure that alters any Hard Bot
// move fails here.
// Updated once on purpose since (2026-11-28): the bot no longer puts its meeple on a lower Mine's
// upgrade point while a higher one's is free (mineUpgradePoint.test.ts); in these games 21 decisions
// changed, every one of them that choice and nothing else (the previous hashes: 0ddab13aee052612,
// 36c45f59a1826412, 7b5f06e0ec7cc1c9, 3d3d255591e78792, 7c8bdb4c5689239d, 633a6e42b96c63b5).

import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROUND_END_CARD } from '../../engine/config';
import type { BotFn } from '../botInterface';
import { botById } from '../registry';
import { createGame } from '../../engine/rules/setup';
import { applyAction } from '../../engine/reducer';
import { diceStream } from '../../sim/tournament';
import { nextIntBelow } from '../../engine/rng';
import type { PlayerCount } from '../../sim/tournament';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

/** Plays one game and returns the sha256 of every move (dice included), with how it ended. */
function gameFingerprint(seed: number, seats: readonly string[], maxActions = 12_000): { hash: string; actions: number; over: boolean } {
  const fns: BotFn[] = seats.map(id => botById(id).fn);
  let s = createGame(seed, seats.length as PlayerCount);
  let dice = diceStream(seed);
  const h = createHash('sha256');
  let n = 0;
  while (!s.gameOver && n < maxActions) {
    const who = ((playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? s.turnOrder[s.activePlayerIndex])!;
    let a;
    if (s.phase === 'roll' && s.pendingFactoryOps.length === 0) {
      const rolls: number[] = [];
      for (let i = 0; i < s.mineCount; i++) { const [v, next] = nextIntBelow(dice, 6); dice = next; rolls.push(v + 1); }
      a = { type: 'ROLL_DICE' as const, rolls };
    } else a = fns[who]!(s, who);
    // A round-end move names its player (`by`, RULES_CHANGES.md #61) when the round end is taken
    // together; here that is always the player the runner acts for, so the hash leaves it out.
    h.update(JSON.stringify({ ...a, by: undefined }));
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`refused ${r.error.code}: ${JSON.stringify(a)}`);
    s = r.state;
    n++;
  }
  return { hash: h.digest('hex').slice(0, 16), actions: n, over: s.gameOver };
}

const GAMES: ReadonlyArray<{ seed: number; seats: string[]; hash: string }> = [
  { seed: 11, seats: ['greedy', 'bonusHunter'], hash: 'f4310a21a145a524' },
  { seed: 12, seats: ['planner', 'greedy', 'teleporter'], hash: 'c9eee6732d1a2789' },
  { seed: 13, seats: ['cardShark', 'hoarder', 'mineRusher', 'greedy'], hash: 'dcc3ec580e7975bc' },
  { seed: 14, seats: ['greedy', 'greedy', 'greedy', 'greedy'], hash: '5af2a0b69f79f7fb' },
  { seed: 15, seats: ['greedy', 'greedy'], hash: '28e77d6fe9ecaa81' },
  { seed: 16, seats: ['greedy', 'greedy', 'greedy'], hash: 'a1db2dacf015119d' },
];

describe('the Hard Bot plays exactly as the Smart Bot did before the levels', () => {
  // Under the rules the hashes were taken with: no free Leverage card at the round end (#63).
  const was = ROUND_END_CARD.enabled;
  beforeAll(() => { ROUND_END_CARD.enabled = false; });
  afterAll(() => { ROUND_END_CARD.enabled = was; });
  for (const g of GAMES) {
    it(`seed ${g.seed} [${g.seats.join(', ')}]`, () => {
      const f = gameFingerprint(g.seed, g.seats);
      expect(f.over).toBe(true);
      expect(f.hash).toBe(g.hash);
    }, 120_000);
  }
});
