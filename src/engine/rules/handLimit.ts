// A hand of at most LEVERAGE_HAND.limit Leverage cards (RULES_CHANGES.md #62).
//
// A player who is given a card beyond the limit sees it, then must discard one of their cards (the
// new one included). Being over the limit is worked out from the hands alone; nothing in GameState
// records it. While anyone is over the limit, the only moves in the whole game are their discards
// (DISCARD_CARD, in any order among them); every other move is refused (DISCARD_PENDING). A discard
// changes nothing but the hand and the discard pile: no step ends, no material moves, it is not one
// of the turn's card plays, and the record for going back to the actions stays (goBack.ts).

import type { GameState, Player, PlayerId } from '../state';
import type { Action, DiscardCardAction, RulesError } from '../actions';
import type { CardType } from '../config';
import { LEVERAGE_HAND } from '../config';

type Result = { ok: true; state: GameState } | { ok: false; error: RulesError };

const refuse = (code: string, message: string): Result => ({ ok: false, error: { code, message } });

/** Whether `playerId` holds more Leverage cards than the limit (and must discard). */
export function overHandLimit(state: GameState, playerId: PlayerId): boolean {
  const p = state.players[playerId];
  return !!p && p.hand.length > LEVERAGE_HAND.limit;
}

/** The players who hold more Leverage cards than the limit, in turn order (none once the game is over). */
export function playersOverHandLimit(state: GameState): PlayerId[] {
  if (state.gameOver) return [];
  return state.turnOrder.filter(id => overHandLimit(state, id));
}

/**
 * Who has a move to make first, for code that plays a game one player at a time (simulator, bot
 * games, tests): a player over the hand limit (#62), else the owner of a pending factory decision,
 * else the active player (the round end's pointer). In a round end taken together others may act too.
 */
export function whoseMove(state: GameState): PlayerId | undefined {
  return playersOverHandLimit(state)[0] ?? state.pendingFactoryOps[0]?.ownerId ?? state.turnOrder[state.activePlayerIndex];
}

/** The player a DISCARD_CARD is made by: its `by`, else the active player. */
export function discardActor(state: GameState, action: DiscardCardAction): PlayerId | undefined {
  return action.by ?? state.turnOrder[state.activePlayerIndex];
}

/**
 * The discards `playerId` may make now: one per distinct card kind in their hand, each naming them
 * (`by`), when they are over the limit; otherwise none.
 */
export function discardMoves(state: GameState, playerId: PlayerId): DiscardCardAction[] {
  if (!overHandLimit(state, playerId)) return [];
  const hand = state.players[playerId]!.hand;
  return [...new Set(hand)].map(cardType => ({ type: 'DISCARD_CARD' as const, cardType, by: playerId }));
}

/**
 * The hand limit's part of applyAction, or null when it has nothing to say (nobody over the limit
 * and the move is not a discard): a discard is applied (or refused), any other move is refused
 * while a discard is due.
 */
export function handLimitGate(state: GameState, action: Action): Result | null {
  const due = playersOverHandLimit(state).length > 0;
  if (action.type === 'DISCARD_CARD') return applyDiscardCard(state, action);
  if (!due) return null;
  return refuse('DISCARD_PENDING', 'A player holds too many Leverage cards and must discard first');
}

/** DISCARD_CARD: one copy of the card leaves the actor's hand and goes on top of the discard pile. */
export function applyDiscardCard(state: GameState, action: DiscardCardAction): Result {
  const actor = discardActor(state, action);
  if (actor === undefined || !state.players[actor] || !state.turnOrder.includes(actor)) {
    return refuse('NOT_A_PLAYER', `There is no player ${String(actor)} in this game`);
  }
  if (!overHandLimit(state, actor)) {
    return refuse('NO_DISCARD_DUE', `You may hold ${LEVERAGE_HAND.limit} Leverage cards; there is nothing to discard`);
  }
  const hand = state.players[actor]!.hand;
  // The newest copy goes (cards are added at the end): copies are alike, and the older ones keep their places.
  const at = hand.lastIndexOf(action.cardType);
  if (at < 0) return refuse('CARD_NOT_IN_HAND', `You don't have ${action.cardType} in your hand`);
  const newHand = [...hand.slice(0, at), ...hand.slice(at + 1)];
  const players = state.players.map((p, i) => (i === actor ? { ...p, hand: newHand } : p));
  return {
    ok: true,
    state: {
      ...state,
      players,
      cardDiscard: [...state.cardDiscard, action.cardType],
      // The record for going back to the actions keeps this discard: going back never brings a
      // discarded card back into the hand nor takes it off the discard pile.
      ...(state.actionsUndo ? { actionsUndo: withDiscard(state.actionsUndo, actor, newHand, action.cardType) } : {}),
    },
  };
}

/**
 * The going-back record with a discard written into it: wherever the record holds the actor's player
 * (piece by piece, or the whole list) it gets the new hand, and wherever it holds the discard pile
 * the card is added on top. (END_ACTIONS never changes the discard pile or a hand today, so normally
 * the record holds neither and going back keeps the state's own; this keeps it so if it ever does.)
 */
function withDiscard(rec: NonNullable<GameState['actionsUndo']>, actor: PlayerId, hand: GameState['players'][number]['hand'], card: CardType): NonNullable<GameState['actionsUndo']> {
  const setHand = (list: readonly Player[]): Player[] => list.map(p => (p.id === actor ? { ...p, hand } : p));
  let fields = rec.fields;
  if (Array.isArray(fields.cardDiscard)) fields = { ...fields, cardDiscard: [...(fields.cardDiscard as CardType[]), card] };
  if (Array.isArray(fields.players)) fields = { ...fields, players: setHand(fields.players as Player[]) };
  const players = rec.players.some(p => p.id === actor) ? setHand(rec.players) : rec.players;
  return { ...rec, fields, players };
}
