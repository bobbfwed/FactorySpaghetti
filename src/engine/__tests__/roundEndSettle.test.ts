// The round end starts from a settled board (RULES_CHANGES.md #65): a Leverage card played after
// Done with actions in the round's last turn (here R&D Tax Write-Off, a Teleporter on an output)
// leaves material that has not moved yet; it moves along as the turn ends, before any round-end
// step, in both round-end procedures and with the free Leverage card on or off.

import { afterEach, describe, expect, it } from 'vitest';
import { ROUND_END_CARD, ROUND_END_PROCEDURE } from '../config';
import type { Action } from '../actions';
import type { GameState } from '../state';
import { applyAction } from '../reducer';
import { resolveDirectAdjacency, fillInputsFromAdjacentMines } from '../rules/flow';
import { withoutRoundEndRecord } from '../rules/roundEndTogether';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { playBotGame } from './roundEndHelpers';
import { asV071 } from './helpers';

const PROCEDURE = ROUND_END_PROCEDURE.together;
const CARD = ROUND_END_CARD.enabled;
afterEach(() => { ROUND_END_PROCEDURE.together = PROCEDURE; ROUND_END_CARD.enabled = CARD; });

const canon = (s: GameState): string => JSON.stringify({ board: s.board, players: s.players });
const settled = (s: GameState): boolean => canon(resolveDirectAdjacency(s)) === canon(s) && canon(fillInputsFromAdjacentMines(s)) === canon(s);

/**
 * Seed 207, 2 players, random bots, one round end at a time: in the last turn of round 4 player 1
 * places a Teleporter on a building's output with R&D Tax Write-Off after Done with actions
 * (found by searching games; seed 1288, round 6 until the stacks of RULES_CHANGES.md #67). The state
 * just before that card, and the moves to the end of the turn.
 */
function lastTurnWithCard(): { before: GameState; moves: Action[] } {
  ROUND_END_PROCEDURE.together = false;
  // Found before Ore instead of the free card (#68) and one amount of upgrades (#74): the search game
  // is played without them.
  const ore = ROUND_END_CARD.oreInstead;
  ROUND_END_CARD.oreInstead = 'none';
  let before: GameState | null = null;
  let collecting = false;
  const moves: Action[] = [];
  try {
    asV071(() => playBotGame(207, 2, [randomBot], st => {
      if (!before && st.before.round === 4 && st.before.phase === 'placeMeeple' && st.action.type === 'PLAY_CARD' && st.action.cardType === 'rdTaxWriteOff') {
        before = st.before;
        collecting = true;
      }
      if (!collecting) return;
      moves.push(st.action);
      if (st.action.type === 'END_TURN') collecting = false;
    }, 4000));
  } finally {
    ROUND_END_PROCEDURE.together = PROCEDURE;
    ROUND_END_CARD.oreInstead = ore;
  }
  expect(before).not.toBeNull();
  return { before: before!, moves };
}

function play(s: GameState, moves: readonly Action[]): GameState[] {
  const out = [s];
  for (const a of moves) {
    const r = applyAction(out.at(-1)!, a);
    if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
    out.push(r.state);
  }
  return out;
}

describe('the material moves along as the round\'s last turn ends', () => {
  const { before, moves } = lastTurnWithCard();

  it('the case: 2 players, the card leaves material unmoved, and the player who ends the round is first in the round-end order', () => {
    expect(before.playerCount).toBe(2);
    expect(before.activePlayerIndex).toBe(1);
    expect(moves[0]).toMatchObject({ type: 'PLAY_CARD', cardType: 'rdTaxWriteOff', bufferType: 'output' });
    expect(moves.at(-1)?.type).toBe('END_TURN');
    const states = play(before, moves);
    expect(settled(states[1]!)).toBe(false); // after the card: material waits to move
    expect(states.at(-1)!.turnOrder[0]).toBe(before.turnOrder[1]);
  });

  for (const together of [false, true]) {
    for (const card of [true, false]) {
      it(`the round-end steps start from a settled board (round end ${together ? 'together' : 'one at a time'}, free card ${card ? 'on' : 'off'})`, () => {
        ROUND_END_PROCEDURE.together = together;
        ROUND_END_CARD.enabled = card;
        const states = play(before, moves);
        const start = states.at(-1)!;
        expect(start.phase).toBe('roundEnd');
        expect(settled(start)).toBe(true);
        // Exactly what moving the material along before the round end gives.
        const unmoved = states.at(-2)!;
        expect(settled(unmoved)).toBe(false);
        expect(start.board).toEqual(fillInputsFromAdjacentMines(resolveDirectAdjacency(unmoved)).board);
      });
    }
  }

  it('the same state at the start of the round end in both procedures, with the free card on and off', () => {
    for (const card of [true, false]) {
      ROUND_END_CARD.enabled = card;
      ROUND_END_PROCEDURE.together = false;
      const one = play(before, moves).at(-1)!;
      ROUND_END_PROCEDURE.together = true;
      const all = play(before, moves).at(-1)!;
      expect(JSON.stringify(withoutRoundEndRecord(all))).toBe(JSON.stringify(one));
    }
  });
});
