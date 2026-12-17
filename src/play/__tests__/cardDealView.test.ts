// Between the rounds (phase cardDeal, RULES_CHANGES.md #63) the interface waits for the right
// players: the turn bar says "End of round" and names whoever is choosing a card to discard or
// placing free Overstock pieces (never the next round's first player's turn), the turn order lists
// them as busy, the seat plates say so, and Leverage cards in hand give the reason that cards are
// played only in one's own turn.

import { describe, expect, it } from 'vitest';
import type { CardType } from '../../engine/config';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, legalActions, playersOverHandLimit } from '../../engine';
import { findState, playingRoom } from '../../session/__tests__/helpers';
import { cardDealFacts } from '../roundEnd';
import { CARD_DEAL_DISCARD, CARD_DEAL_OVERSTOCK, turnQueue } from '../queue';
import { W } from '../words';
import { cardDealWait } from '../../ui/game/turnBar';
import { cardDealState } from '../../ui/game/seats';
import { harness } from './helpers';

const FIVE: CardType[] = ['sinkHole', 'shortSale', 'embezzlement', 'scoutingDrone', 'rdTaxWriteOff'];
const NAMES = ['Ann', 'Bea', 'Cy'];

function ok(r: ReturnType<typeof applyAction>): GameState {
  if (!r.ok) throw new Error(r.error.code);
  return r.state;
}

/**
 * A 3-player round end: the first in the new order (a) gets Overstock Supplies, the second (b) holds
 * five cards and gets a sixth, the third (c) a Sink Hole. Returns the cardDeal state with b's
 * discard due, and the players.
 */
function dealWithDiscardAndOverstock(): { s: GameState; a: PlayerId; b: PlayerId; c: PlayerId } {
  const base = findState(3, x => x.phase === 'roundEnd' && x.round >= 3 && playersOverHandLimit(x).length === 0);
  const [a, b, c] = base.turnOrder as PlayerId[];
  let g: GameState = {
    ...base,
    players: base.players.map(p => ({ ...p, hand: p.id === b ? FIVE : p.id === a ? ['solarFlare'] : [] })),
    cardDeck: ['overstockSupplies', 'changingPriorities', 'sinkHole', ...base.cardDeck],
  };
  for (let i = 0; i < 10 && g.phase === 'roundEnd'; i++) g = ok(applyAction(g, { type: 'END_ACTIONS' }));
  expect(g.phase).toBe('cardDeal');
  return { s: g, a: a!, b: b!, c: c! };
}

const room = (g: GameState): ReturnType<typeof playingRoom> =>
  playingRoom(g, NAMES.map(name => ({ kind: 'human' as const, name })), 0);

describe('between the rounds', () => {
  const { s, a, b, c } = dealWithDiscardAndOverstock();
  const afterDiscard = ok(applyAction(s, { type: 'DISCARD_CARD', cardType: 'sinkHole', by: b }));

  it('while a discard is due: the table waits for the player discarding, not for the next round\'s first player', () => {
    expect(cardDealFacts(s)).toEqual({ discarding: [b], placing: null, queued: [a] });
    const r = room(s);
    expect(cardDealWait({ game: s, room: r, me: c })).toEqual({ seat: b, mine: false, text: W.waitingDiscard([NAMES[b]!]) });
    expect(cardDealWait({ game: s, room: r, me: c })!.text).toBe(`${NAMES[b]} is choosing a Leverage card to discard.`);
    expect(cardDealWait({ game: s, room: r, me: b })).toEqual({ seat: b, mine: true, text: W.discardPick });
    expect(cardDealState({ game: s }, b)).toBe('discarding');
    expect(cardDealState({ game: s }, a)).toBe('idle');

    const q = turnQueue(s, p => NAMES[p]!);
    expect(q.items[0]).toEqual({ kind: 'mark', text: 'End of round', status: 'active', role: 'roundEnd' });
    const chips = q.items.filter(i => i.kind === 'turn');
    expect(chips.find(i => i.seat === b)).toMatchObject({ status: 'busy', step: CARD_DEAL_DISCARD });
    expect(chips.find(i => i.seat === a)).toMatchObject({ status: 'later' }); // their Overstock Supplies comes after
    expect(chips.find(i => i.seat === c)).toMatchObject({ status: 'done' });
    expect(q.items.at(-1)).toMatchObject({ kind: 'mark', role: 'next', text: `Round ${s.round}: ${NAMES[s.turnOrder[0]!]} starts` });
    expect(q.next).toBeNull();
  });

  it('while the free Overstock pieces are placed: the table waits for their player', () => {
    expect(cardDealFacts(afterDiscard)).toEqual({ discarding: [], placing: a, queued: [] });
    const r = room(afterDiscard);
    expect(cardDealWait({ game: afterDiscard, room: r, me: c })!.text).toBe(`${NAMES[a]} drew Overstock Supplies and is placing 3 pieces.`);
    expect(cardDealWait({ game: afterDiscard, room: r, me: a })).toEqual({ seat: a, mine: true, text: W.freeOverstockMine });
    expect(cardDealState({ game: afterDiscard }, a)).toBe('placing');
    const chips = turnQueue(afterDiscard, p => NAMES[p]!).items.filter(i => i.kind === 'turn');
    expect(chips.find(i => i.seat === a)).toMatchObject({ status: 'busy', step: CARD_DEAL_OVERSTOCK });
  });

  it('the cards in hand say that they are played only in one\'s own turn, for the player placing pieces too', () => {
    expect(legalActions(afterDiscard, a).every(x => x.type === 'PLACE_OVERSTOCK_PIECE')).toBe(true);
    for (const [state, seat] of [[afterDiscard, a], [afterDiscard, c], [s, a]] as const) {
      const hand = harness(state, seat).c.view.hand;
      for (const card of hand) expect(card).toMatchObject({ enabled: false, reason: W.cardOwnTurnOnly });
    }
    expect(harness(afterDiscard, a).c.view.hand.length).toBeGreaterThan(0);
  });

  it('nothing of it outside the step', () => {
    const next = { ...afterDiscard, phase: 'placePiece' as const, overstockPieces: [] };
    expect(cardDealFacts(next)).toBeNull();
    expect(cardDealWait({ game: next, room: room(next), me: a })).toBeNull();
    expect(cardDealState({ game: next }, a)).toBeNull();
  });
});
