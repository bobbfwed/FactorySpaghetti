import type { CardType, GameState, PlayerId } from '../engine/state';
import type { Action } from '../engine/actions';
import { legalActions } from '../engine/reducer';

// A bot is a pure function: given the current game state and whose turn it is,
// return the next action. For the roll phase, the function generates dice values.
export type BotFn = ((state: GameState, playerId: PlayerId) => Action) & {
  /**
   * The bot's own worth of each Leverage card to `playerId` in `state` (the valuation its card
   * decisions use), for the simulator's per-card statistics; absent for bots without one.
   */
  cardWorth?: (state: GameState, playerId: PlayerId) => (card: CardType) => number;
};

/**
 * Whether a bot may make this listed move. A bot never goes back to its actions after Done with
 * actions (UNDO_END_ACTIONS, RULES_CHANGES.md #59) nor takes the piece it placed back
 * (UNDO_PLACE_PIECE, #69) or its meeple back (UNDO_PLACE_MEEPLE, #75): it has no use for any of
 * them, and it would loop with the move before.
 */
export function botMay(a: Action): boolean {
  return a.type !== 'UNDO_END_ACTIONS' && a.type !== 'UNDO_PLACE_PIECE' && a.type !== 'UNDO_PLACE_MEEPLE';
}

/** The moves a bot chooses from: the engine's legal moves for `me`, without those a bot never makes (botMay). */
export function botMoves(state: GameState, me: PlayerId): Action[] {
  return legalActions(state, me).filter(botMay);
}
