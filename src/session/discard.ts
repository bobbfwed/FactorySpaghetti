// The discards the host makes over the hand limit (RULES_CHANGES.md #62) when nobody chooses for a
// seat: the card received last (a bot that fails), and a card drawn at random when a person's time
// runs out or their seat is on autopilot.

import type { Action } from '../engine/actions';
import type { GameState, PlayerId } from '../engine/state';
import type { RngState } from '../engine/rng';
import { createRng, nextIntBelow, nextUint32 } from '../engine/rng';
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

// Mixed into the game seed so the discard draws differ from the dice and the engine's shuffles.
const DISCARD_SALT = 0xd15ca4d5;

/**
 * The seeded stream a random discard is drawn from: a stream of its own, derived from the game's
 * seed, the room's move counter at that moment (`seq`) and the seat. It never touches the dice
 * stream (room.diceRng), so the dice of a game stay those its seed gives, whatever was discarded;
 * and the same seed, move counter and seat give the same card on any host, after a save or a host
 * change. Two seats drawing at the same move number draw from different streams.
 */
export function discardRng(seed: number, seq: number, seat: number): RngState {
  const [a] = nextUint32((seed ^ DISCARD_SALT) >>> 0);
  const [b] = nextUint32((a ^ seq) >>> 0);
  const [c] = nextUint32((b ^ Math.imul(seat + 1, 0x9e3779b1)) >>> 0);
  return createRng(c);
}

/**
 * A card of `seat`'s hand drawn at random from discardRng(game seed, `seq`, seat): every card of
 * the hand equally likely, the new one included (two copies of a kind are two chances). The discard
 * (naming the seat); null when `seat` has nothing to discard. The move carries the card, so a replay
 * needs no chance.
 */
export function randomDiscard(game: GameState, seat: PlayerId, seq: number): Discard | null {
  if (discardMoves(game, seat).length === 0) return null;
  const hand = game.players[seat]!.hand;
  const [i] = nextIntBelow(discardRng(game.seed, seq, seat), hand.length);
  return { type: 'DISCARD_CARD', cardType: hand[i]!, by: seat };
}
