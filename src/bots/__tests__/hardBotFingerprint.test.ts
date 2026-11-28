// The Hard Bot (id 'greedy') is the Smart Bot of 2026-11-28 under a new name: it must play
// move for move as it did before the Medium and Easy Bots were built on the same procedure
// (docs/SMART_BOT_LOG.md, "Hard, Medium and Easy"). Each fixed game below is played with the
// runner's seeded dice and every move is hashed; the expected hashes were taken from the bot
// before that change (commit 1e70cf0). A change to the shared procedure that alters any Hard Bot
// move fails here.

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { BotFn } from '../botInterface';
import { botById } from '../registry';
import { createGame } from '../../engine/rules/setup';
import { applyAction } from '../../engine/reducer';
import { diceStream } from '../../sim/tournament';
import { nextIntBelow } from '../../engine/rng';
import type { PlayerCount } from '../../sim/tournament';

/** Plays one game and returns the sha256 of every move (dice included), with how it ended. */
function gameFingerprint(seed: number, seats: readonly string[], maxActions = 12_000): { hash: string; actions: number; over: boolean } {
  const fns: BotFn[] = seats.map(id => botById(id).fn);
  let s = createGame(seed, seats.length as PlayerCount);
  let dice = diceStream(seed);
  const h = createHash('sha256');
  let n = 0;
  while (!s.gameOver && n < maxActions) {
    const who = (s.pendingFactoryOps[0]?.ownerId ?? s.turnOrder[s.activePlayerIndex])!;
    let a;
    if (s.phase === 'roll' && s.pendingFactoryOps.length === 0) {
      const rolls: number[] = [];
      for (let i = 0; i < s.mineCount; i++) { const [v, next] = nextIntBelow(dice, 6); dice = next; rolls.push(v + 1); }
      a = { type: 'ROLL_DICE' as const, rolls };
    } else a = fns[who]!(s, who);
    h.update(JSON.stringify(a));
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`refused ${r.error.code}: ${JSON.stringify(a)}`);
    s = r.state;
    n++;
  }
  return { hash: h.digest('hex').slice(0, 16), actions: n, over: s.gameOver };
}

const GAMES: ReadonlyArray<{ seed: number; seats: string[]; hash: string }> = [
  { seed: 11, seats: ['greedy', 'bonusHunter'], hash: '0ddab13aee052612' },
  { seed: 12, seats: ['planner', 'greedy', 'teleporter'], hash: '36c45f59a1826412' },
  { seed: 13, seats: ['cardShark', 'hoarder', 'mineRusher', 'greedy'], hash: '7b5f06e0ec7cc1c9' },
  { seed: 14, seats: ['greedy', 'greedy', 'greedy', 'greedy'], hash: '3d3d255591e78792' },
  { seed: 15, seats: ['greedy', 'greedy'], hash: '7c8bdb4c5689239d' },
  { seed: 16, seats: ['greedy', 'greedy', 'greedy'], hash: '633a6e42b96c63b5' },
];

describe('the Hard Bot plays exactly as the Smart Bot did before the levels', () => {
  for (const g of GAMES) {
    it(`seed ${g.seed} [${g.seats.join(', ')}]`, () => {
      const f = gameFingerprint(g.seed, g.seats);
      expect(f.over).toBe(true);
      expect(f.hash).toBe(g.hash);
    }, 120_000);
  }
});
