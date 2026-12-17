// The discards the host makes over the hand limit (RULES_CHANGES.md #62) when nobody chooses for a
// seat: the card received last (a bot that fails), and a card drawn at random when a person's time
// runs out or their seat is on autopilot.

import type { Action } from '../engine/actions';
import type { GameState, PlayerId } from '../engine/state';
import type { RngState } from '../engine/rng';
import { nextIntBelow } from '../engine/rng';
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

/**
 * A card of `seat`'s hand drawn at random from the seeded stream `rng` (the room's dice stream):
 * every card of the hand equally likely, the new one included (two copies of a kind are two
 * chances). The discard (naming the seat) and the stream after the draw; null when `seat` has
 * nothing to discard. The move carries the card, so a replay needs no chance.
 */
export function randomDiscard(game: GameState, seat: PlayerId, rng: RngState): { action: Discard; rng: RngState } | null {
  if (discardMoves(game, seat).length === 0) return null;
  const hand = game.players[seat]!.hand;
  const [i, next] = nextIntBelow(rng, hand.length);
  return { action: { type: 'DISCARD_CARD', cardType: hand[i]!, by: seat }, rng: next };
}
