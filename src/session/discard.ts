// The default discard over the hand limit (RULES_CHANGES.md #62): what the host does for a seat
// when nobody chooses for it (a bot that fails; later, a time limit that runs out).

import type { Action } from '../engine/actions';
import type { GameState, PlayerId } from '../engine/state';
import { discardMoves } from '../engine';

type Discard = Extract<Action, { type: 'DISCARD_CARD' }>;

/**
 * The discard of the card `seat` received last (the newest card is at the end of the hand), as
 * legalActions lists it; null when `seat` has nothing to discard.
 */
export function defaultDiscard(game: GameState, seat: PlayerId): Discard | null {
  const moves = discardMoves(game, seat);
  const newest = game.players[seat]?.hand.at(-1);
  return moves.find(a => a.cardType === newest) ?? moves[0] ?? null;
}
