// Shared helpers for the round-end-together tests (RULES_CHANGES.md #61): seeded bot games that
// act for the pointer player one at a time (as the simulator does), with a hook on every state.

import { createGame } from '../rules/setup';
import { applyAction } from '../reducer';
import { whoseMove } from '../rules/handLimit';
import type { GameState, PlayerId } from '../state';
import type { Action } from '../actions';
import type { BotFn } from '../../bots/botInterface';
import { nextIntBelow } from '../rng';
import { diceStream } from '../../sim/tournament';

export interface Step { readonly before: GameState; readonly actor: PlayerId; readonly action: Action; readonly after: GameState }

/**
 * Plays a seeded game: pending factory decisions by their owners, else the pointer (active)
 * player's bot. `onStep` sees every applied move. The dice come from the seed's dice stream.
 * Returns the final state (the game may be unfinished at `maxActions`).
 */
export function playBotGame(
  seed: number,
  playerCount: 2 | 3 | 4,
  bots: ReadonlyArray<BotFn>,
  onStep: (s: Step) => void = () => {},
  maxActions = 6000,
  start?: GameState,
): GameState {
  let state = start ?? createGame(seed, playerCount);
  let dice = diceStream(seed);
  for (let n = 0; n < maxActions && !state.gameOver; n++) {
    // A discard over the hand limit first (#62), then a pending decision's owner, then the pointer.
    const actor = whoseMove(state);
    if (actor === undefined) break;
    let action = bots[actor % bots.length]!(state, actor);
    if (action.type === 'ROLL_DICE') {
      const rolls: number[] = [];
      for (let i = 0; i < state.mineCount; i++) { const [v, d] = nextIntBelow(dice, 6); rolls.push(v + 1); dice = d; }
      action = { type: 'ROLL_DICE', rolls };
    }
    const r = applyAction(state, action);
    if (!r.ok) throw new Error(`seed ${seed}: player ${actor} ${JSON.stringify(action)} refused: ${r.error.code} ${r.error.message}`);
    onStep({ before: state, actor, action, after: r.state });
    state = r.state;
  }
  return state;
}
