// The bots and the hand of at most LEVERAGE_HAND.limit Leverage cards (RULES_CHANGES.md #62).
// Shared by every bot that values its cards: which card to discard, and what buying one more card
// is worth when the hand is full.

import type { Action } from '../engine/actions';
import type { GameState, PlayerId } from '../engine/state';
import type { CardType } from '../engine/config';
import { LEVERAGE_HAND, PLAY_ON_DRAW_CARDS } from '../engine/config';
import { discardMoves } from '../engine/rules/handLimit';
import { oreChoiceFor } from '../engine/rules/cardDeal';
import { cardsABuyMayBring } from './styles/analysis';

type Discard = Extract<Action, { type: 'DISCARD_CARD' }>;

/**
 * The discard `me` makes when over the limit: the card worth least by `worth`; between cards worth
 * the same, the one received last (the newest, nearest the end of the hand). Null when no discard
 * is due.
 */
export function leastWorthDiscard(state: GameState, me: PlayerId, worth: (card: CardType) => number): Discard | null {
  const moves = discardMoves(state, me);
  if (moves.length === 0) return null;
  const hand = state.players[me]!.hand;
  let best: Discard | null = null;
  let bestWorth = Infinity;
  let bestAt = -1;
  for (const a of moves) {
    const w = worth(a.cardType);
    const at = hand.lastIndexOf(a.cardType);
    if (w < bestWorth || (w === bestWorth && at > bestAt)) { best = a; bestWorth = w; bestAt = at; }
  }
  return best;
}

/**
 * Ore instead of the free card (ROUND_END_CARD.oreInstead, #68): what `me` takes with the round-end
 * Done. 'auto': the Ore when the expected gain of a card drawn now (over the cards a draw may bring,
 * with a full hand only what it adds over the card then discarded) is below the Ore's worth
 * (`oreWorth` per Ore, up to the inventory limit); else the card.
 */
export function roundEndTake(
  state: GameState, me: PlayerId, mode: 'auto' | 'card' | 'ore', worth: (card: CardType) => number, oreWorth: number,
): 'card' | 'ore' {
  if (mode !== 'auto') return mode;
  const pool = cardsABuyMayBring(state, me);
  const card = pool.length === 0 ? 0 : pool.reduce((s, c) => s + cardGain(state, me, c, worth), 0) / pool.length;
  const ore = oreChoiceFor(state, me) * oreWorth;
  return ore > card ? 'ore' : 'card';
}

/**
 * `action` with the bot's choice when it is the round-end Done and the engine lists the Ore for `me`
 * (not with the choice switched off, nor while `me` holds the most Ore allowed).
 */
export function withRoundEndTake(
  state: GameState, me: PlayerId, action: Action, mode: 'auto' | 'card' | 'ore' | undefined, worth: () => (card: CardType) => number, oreWorth: () => number,
): Action {
  if (action.type !== 'END_ACTIONS' || state.phase !== 'roundEnd' || oreChoiceFor(state, me) === 0) return action;
  return roundEndTake(state, me, mode ?? 'auto', worth(), oreWorth()) === 'ore' ? { ...action, take: 'ore' } : action;
}

/**
 * What one more card of kind `card` adds for `me`: its whole worth while the hand has room (or for
 * a card played as soon as it is drawn); with a full hand only what it adds over the card that
 * would be discarded, the least worth of the hand and the new card (never below 0).
 */
export function cardGain(state: GameState, me: PlayerId, card: CardType, worth: (card: CardType) => number): number {
  const w = worth(card);
  const hand = state.players[me]?.hand ?? [];
  if (PLAY_ON_DRAW_CARDS.has(card) || hand.length < LEVERAGE_HAND.limit) return w;
  const least = Math.min(...hand.map(worth));
  return Math.max(0, w - least);
}
