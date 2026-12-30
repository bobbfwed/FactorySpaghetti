// Tutorial mode while another player still decides about a building activated by my roll (0.2.04).
// My actions cannot be ended then, and a bot is never asked in that state: one with nothing more to
// do fell back on the first move the engine lists. The tip showed that move ("Play Sink Hole on the
// blank tile"), and it went as soon as the others had answered, a few seconds later: a player who
// had just begun to follow it saw the card "stop being an option".

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, createGame, legalActions, playersOverHandLimit } from '../../engine';
import { chooseAction as smartBot } from '../../bots/greedyBot';
import { diceRngFromSeed, rollDice } from '../../session/dice';
import { advise, asTheBotReadsIt, othersDeciding } from '../advise';

const active = (s: GameState): PlayerId => s.turnOrder[s.activePlayerIndex]!;

/** The states of a seeded bot game in which the active player acts while others still decide; each gets a Sink Hole. */
function awaitedStates(seed: number, moves: number): GameState[] {
  const out: GameState[] = [];
  let s = createGame(seed, 3), rng = diceRngFromSeed(seed);
  for (let n = 0; n < moves && !s.gameOver; n++) {
    const me = active(s);
    if (s.phase === 'actions' && othersDeciding(s, me).length > 0 && s.cardsPlayedThisTurn < 2) {
      out.push({ ...s, players: s.players.map((p, i) => (i === me && !p.hand.includes('sinkHole') ? { ...p, hand: [...p.hand, 'sinkHole' as const] } : p)) });
    }
    const who = playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId ?? me;
    let a: Action = smartBot(s, who);
    if (a.type === 'ROLL_DICE') { const [rolls, next] = rollDice(rng, s.mineCount); rng = next; a = { type: 'ROLL_DICE', rolls }; }
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(r.error.code);
    s = r.state;
  }
  return out;
}

describe('the tip while other players decide about their activated buildings', () => {
  const states = [11, 12, 13, 14].flatMap(seed => awaitedStates(seed, 500));

  it('is never a move made up because the actions cannot be ended yet', () => {
    let none = 0, some = 0;
    for (const s of states) {
      const me = active(s);
      const free = { ...asTheBotReadsIt(s, me), pendingFactoryOps: [] };
      const want = smartBot(free, me);
      const tip = advise(s, me);
      if (want.type === 'END_ACTIONS') {
        none++;
        // The card can be played all the same (the engine lists it); only the tip keeps quiet.
        expect(legalActions(s, me).some(a => a.type === 'PLAY_CARD' && a.cardType === 'sinkHole')).toBe(true);
        expect(tip).toBeNull();
      } else {
        some++;
        expect(tip?.action.type).toBe(want.type);
      }
    }
    expect(none).toBeGreaterThan(2);
    expect(some).toBeGreaterThan(2);
  });

  it('says whom my actions wait for, and nobody on another player\'s turn or while my own building waits', () => {
    const s = states[0]!, me = active(s);
    expect(othersDeciding(s, me)).toEqual([...new Set(s.pendingFactoryOps.map(e => e.ownerId))]);
    const other = s.pendingFactoryOps[0]!.ownerId;
    expect(othersDeciding(s, other)).toEqual([]);
    expect(othersDeciding({ ...s, pendingFactoryOps: [...s.pendingFactoryOps, { ...s.pendingFactoryOps[0]!, ownerId: me }] }, me)).toEqual([]);
    expect(othersDeciding({ ...s, pendingFactoryOps: [] }, me)).toEqual([]);
  });
});
