// Tutorial mode at a round end taken together while the player's claim waits for an earlier player
// (0.2.07): the claim is not listed yet, so the bot that only wants to claim finds nothing to do and
// would finish. That was shown as a tip ("Finish"), and following it gave the claim up.

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, claimWaitsFor, createGame, playersOverHandLimit } from '../../engine';
import { chooseAction as smartBot } from '../../bots/greedyBot';
import { diceRngFromSeed, rollDice } from '../../session/dice';
import { advise } from '../advise';

/** Every (state, player) of a seeded bot game in which that player's claim waits. */
function waiting(seed: number, moves: number): [GameState, PlayerId][] {
  const out: [GameState, PlayerId][] = [];
  let s = createGame(seed, 3), rng = diceRngFromSeed(seed);
  for (let n = 0; n < moves && !s.gameOver; n++) {
    if (s.phase === 'roundEnd') for (const p of s.players) if (claimWaitsFor(s, p.id) !== null) out.push([s, p.id]);
    const who = playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId ?? s.turnOrder[s.activePlayerIndex]!;
    let a: Action = smartBot(s, who);
    if (a.type === 'ROLL_DICE') { const [rolls, next] = rollDice(rng, s.mineCount); rng = next; a = { type: 'ROLL_DICE', rolls }; }
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(r.error.code);
    s = r.state;
  }
  return out;
}

describe('the tip while my claim waits for an earlier player', () => {
  it('is never "Finish"', () => {
    const states = [1, 4, 5].flatMap(seed => waiting(seed, 450));
    let wouldFinish = 0;
    for (const [s, me] of states) {
      if (smartBot(s, me).type === 'END_ACTIONS') { wouldFinish++; expect(advise(s, me)).toBeNull(); }
      else expect(advise(s, me)?.action.type).not.toBe('END_ACTIONS');
    }
    expect(wouldFinish).toBeGreaterThan(2);
  }, 60_000);
});
