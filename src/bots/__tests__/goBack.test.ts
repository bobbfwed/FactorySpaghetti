// Bots never go back to the actions (UNDO_END_ACTIONS, RULES_CHANGES.md #59): a bot choosing from
// the raw move list could bounce between Done with actions and going back forever. Every kind of
// bot, the simulator-only ones included, plays seeded games here: the move is listed to it at
// every meeple step right after Done with actions, it never picks it, and every game ends well
// within the action limit.

import { describe, expect, it } from 'vitest';
import type { BotFn } from '../botInterface';
import { BOT_TYPES, SIM_ONLY_BOTS } from '../registry';
import { applyAction, createGame, legalActions } from '../../engine';
import type { PlayerId } from '../../engine/state';
import { nextIntBelow, createRng } from '../../engine/rng';

const ALL = [...BOT_TYPES, ...SIM_ONLY_BOTS];
const LIMIT = 12_000;

/** Plays one game with `bot` in every seat; returns the moves made and how often going back was listed. */
function play(bot: BotFn, seed: number, pc: 2 | 3 | 4): { moves: number; offered: number; over: boolean } {
  let s = createGame(seed, pc);
  let dice = createRng(seed);
  let moves = 0, offered = 0;
  while (!s.gameOver && moves < LIMIT) {
    const me = (s.pendingFactoryOps[0]?.ownerId ?? s.turnOrder[s.activePlayerIndex]) as PlayerId;
    if (legalActions(s, me).some(a => a.type === 'UNDO_END_ACTIONS')) offered++;
    let a = bot(s, me);
    expect(a.type, `seed ${seed}, move ${moves}`).not.toBe('UNDO_END_ACTIONS');
    if (a.type === 'ROLL_DICE') {
      const rolls: number[] = [];
      for (let i = 0; i < s.mineCount; i++) { const [v, next] = nextIntBelow(dice, 6); rolls.push(v + 1); dice = next; }
      a = { type: 'ROLL_DICE', rolls };
    }
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
    s = r.state;
    moves++;
  }
  return { moves, offered, over: s.gameOver };
}

describe('no bot ever goes back to the actions', () => {
  for (const bot of ALL) {
    it(`${bot.label} (${bot.id})`, () => {
      for (const [seed, pc] of [[31, 2], [32, 3]] as const) {
        const g = play(bot.fn, seed, pc);
        expect(g.offered, `seed ${seed}: going back was listed`).toBeGreaterThan(5);
        expect(g.over, `seed ${seed}: the game ended within ${LIMIT} moves (made ${g.moves})`).toBe(true);
      }
    }, 240_000);
  }
});
