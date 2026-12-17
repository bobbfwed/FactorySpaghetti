// The free Leverage card at the end of each round (RULES_CHANGES.md #63; config ROUND_END_CARD).
//
// After every player has finished the round-end steps, the round is settled and the game has not
// ended (postRoundChecks), each player in the new round's turn order takes the top card of the deck,
// all at once (startNextRound). An empty deck is first refilled from the discard pile with the seeded
// generator, as for a purchase (withDrawableDeck); with both empty the player gets nothing. A card
// that is not played as soon as it is drawn goes into the hand; Mine Inspection and Solar Flare take
// effect at once, in dealing order, and go to the discard pile; a free Overstock Supplies goes to the
// discard pile and its pieces are drawn and placed after the deal (below). None of these counts
// toward anybody's 2 plays.
//
// What can still be open afterwards, in this order: discards for the hand limit (rules/handLimit.ts:
// every player over it, at the same time), then each free Overstock Supplies, one player at a time in
// turn order (drawn and placed with the usual machinery: resolvePlayOnDraw, overstockPieces,
// PLACE_OVERSTOCK_PIECE, with that player as the active player). Meanwhile the phase is `cardDeal`.
// When nothing is open the next round starts (phase placePiece, its first player); when nothing was
// open at all this happens inside the move that finished the round end. The game-ending check is
// not repeated after the hand-out (pieces a free Overstock Supplies places may use the board up: the
// next round is then played in full and the game ends at its end).
//
// Ore instead of the free card (RULES_CHANGES.md #68, ROUND_END_CARD.oreInstead): a player who chose
// Ore with their round-end Done (GameState.oreInstead) takes no card but 1 Ore plus 1 per Mine in
// play (the price of a card; the rule) — or, as simulator variants, 1 Ore or 1 Ore per Mine in
// play — up to the limit; the top card stays for the next player. The choice is listed only for a
// player it would give something (a hand-out is coming, and they are below the limit on Ore held:
// oreChoiceFor).

import type { FreeCard, GameState, PlayerId } from '../state';
import { INVENTORY_CAP, PLAY_ON_DRAW_CARDS, ROUND_END_CARD } from '../config';
import { cardsLeftToDraw, resolvePlayOnDraw, withDrawableDeck } from './cards';
import { playersOverHandLimit } from './handLimit';
import { piecesExhausted, skipEmptyPlacePiece } from './pieces';

/** True when the round-end Done may carry the choice of Ore instead of the free card (#68; off in the simulator variant 'none'). */
export function oreChoiceOffered(): boolean {
  return ROUND_END_CARD.enabled && ROUND_END_CARD.oreInstead !== 'none';
}

/** The Ore a player who chose it receives now, before the limit: 1 plus 1 per Mine in play (or a simulator variant's 1, or 1 per Mine). */
export function oreInsteadAmount(state: Pick<GameState, 'mineCount'>): number {
  switch (ROUND_END_CARD.oreInstead) {
    case 'perMine': return state.mineCount;
    case 'minesPlusOne': return state.mineCount + 1;
    default: return 1;
  }
}

/**
 * Whether the free cards (or Ore) are handed out after this round end: the rule is on, the game is
 * not over, and the board pieces have not run out (then the game ends with this round, on points,
 * as postRoundChecks finds; no round-end move changes that). A win during the round end can still
 * end the game first.
 */
export function handOutComing(state: Pick<GameState, 'gameOver' | 'stacks' | 'pendingMineIds' | 'overstockPieces'>): boolean {
  return ROUND_END_CARD.enabled && !state.gameOver && !piecesExhausted(state);
}

/** Whether finishing now leads to a free Leverage card: a hand-out is coming and a card can be drawn (deck or discard pile not both empty). */
export function freeCardComing(state: GameState): boolean {
  return handOutComing(state) && cardsLeftToDraw(state) > 0;
}

/**
 * The Ore `player` would receive by taking Ore instead of the free card now, up to the limit on Ore
 * held; 0 when the choice is not theirs to make: switched off, no hand-out after this round end (the
 * pieces have run out: the game ends with it), or they already hold the most Ore allowed (it would
 * give nothing). The round-end Done carries `take: 'ore'` only when this is above 0.
 */
export function oreChoiceFor(state: GameState, player: PlayerId): number {
  if (!oreChoiceOffered() || !handOutComing(state)) return 0;
  const have = state.players[player]?.inventory.ore;
  if (have === undefined) return 0;
  return Math.max(0, Math.min(INVENTORY_CAP, have + oreInsteadAmount(state)) - have);
}

/**
 * The next round, after the round end has been settled and checked (`state` as endRound and
 * postRoundChecks leave it: phase placePiece, its first player): the free cards are handed out (when
 * the rule is on and the game goes on), then whatever is open is played out (settleCardDeal).
 * With the rule off, or the game over: exactly as before the rule.
 */
export function startNextRound(state: GameState): GameState {
  if (state.gameOver || !ROUND_END_CARD.enabled) return skipEmptyPlacePiece(withoutOreChoices(state));
  return settleCardDeal(dealFreeCards(state));
}

function withoutOreChoices(state: GameState): GameState {
  if (state.oreInstead === undefined) return state;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
  const { oreInstead: _o, ...rest } = state;
  return rest;
}

/** Every player, in turn order, takes their free card (or Ore). Leaves the Overstock Supplies drawn to be resolved (cardDeal.overstock). */
export function dealFreeCards(state: GameState): GameState {
  const chose = new Set(oreChoiceOffered() ? state.oreInstead ?? [] : []);
  let s = withoutOreChoices(state);
  const dealt: FreeCard[] = [];
  const overstock: PlayerId[] = [];
  for (const p of state.turnOrder) {
    if (chose.has(p)) {
      const got = oreChoiceFor(s, p);
      s = withPlayer(s, p, pl => ({ ...pl, inventory: { ...pl.inventory, ore: pl.inventory.ore + got } }));
      dealt.push({ player: p, card: null, ore: got });
      continue;
    }
    if (cardsLeftToDraw(s) === 0) { dealt.push({ player: p, card: null, ore: 0 }); continue; }
    s = withDrawableDeck(s);
    const card = s.cardDeck[0]!;
    s = { ...s, cardDeck: s.cardDeck.slice(1) };
    dealt.push({ player: p, card, ore: 0 });
    if (!PLAY_ON_DRAW_CARDS.has(card)) {
      s = withPlayer(s, p, pl => ({ ...pl, hand: [...pl.hand, card] }));
      continue;
    }
    // Played as soon as it is drawn: onto the discard pile, counted as played (as when bought).
    s = withPlayer({ ...s, cardDiscard: [...s.cardDiscard, card] }, p, pl => ({ ...pl, stats: { ...pl.stats, cardsPlayed: pl.stats.cardsPlayed + 1 } }));
    if (card === 'overstockSupplies') { overstock.push(p); continue; }
    const r = resolvePlayOnDraw(s, card, p);
    if (r.ok) s = r.state;
  }
  return { ...s, freeCards: { round: state.round, dealt }, cardDeal: { overstock } };
}

/**
 * Plays out what is open after the hand-out, as far as it goes without a decision: waits (phase
 * cardDeal) while a discard is due or Overstock pieces wait to be placed; otherwise draws the next
 * queued Overstock Supplies for its player; when nothing is left, starts the next round.
 */
export function settleCardDeal(state: GameState): GameState {
  let s = state;
  for (;;) {
    if (playersOverHandLimit(s).length > 0 || s.overstockPieces.length > 0) return { ...s, phase: 'cardDeal' };
    const queue = s.cardDeal?.overstock ?? [];
    const next = queue[0];
    if (next === undefined) break;
    const pointed: GameState = { ...s, activePlayerIndex: s.turnOrder.indexOf(next), cardDeal: { overstock: queue.slice(1) } };
    const r = resolvePlayOnDraw(pointed, 'overstockSupplies', next);
    s = r.ok ? r.state : pointed;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
  const { cardDeal: _d, ...rest } = s;
  return skipEmptyPlacePiece({ ...rest, phase: 'placePiece', activePlayerIndex: 0, drawnStackIndex: null });
}

function withPlayer(s: GameState, id: PlayerId, fn: (p: GameState['players'][number]) => GameState['players'][number]): GameState {
  return { ...s, players: s.players.map(p => (p.id === id ? fn(p) : p)) };
}
