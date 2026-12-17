// A hand of at most LEVERAGE_HAND.limit Leverage cards (RULES_CHANGES.md #62; rules/handLimit.ts).

import { afterEach, describe, expect, it } from 'vitest';
import { applyAction, legalActions } from '../reducer';
import { playersOverHandLimit } from '../rules/handLimit';
import { isListedMove } from '../rules/legalActions';
import type { GameState, Player, PlayerId } from '../state';
import type { Action } from '../actions';
import type { CardType } from '../config';
import { LEVERAGE_HAND } from '../config';
import { activePlayer, expectOk, reachActionsPhase } from './helpers';

const FIVE: CardType[] = ['sinkHole', 'shortSale', 'embezzlement', 'scoutingDrone', 'sinkHole'];

function patchPlayer(state: GameState, id: number, overrides: Partial<Player>): GameState {
  return { ...state, players: state.players.map((p, i) => (i === id ? { ...p, ...overrides } : p)) };
}

/** Actions step, 3 players; the active player holds `hand`, can afford a card, and the deck's top card is `top`. */
function fullHand(hand: CardType[] = FIVE, top: CardType = 'productionIncrease'): { s: GameState; me: PlayerId } {
  let s = reachActionsPhase(7, 3);
  const me = activePlayer(s);
  s = patchPlayer(s, me, { hand, inventory: { ore: 6, plate: 0, sphere: 0, tesseract: 0 } });
  s = { ...s, cardDeck: [top, ...s.cardDeck] };
  return { s, me };
}

const others = (s: GameState, me: PlayerId): PlayerId[] => s.turnOrder.filter(id => id !== me);

describe('hand limit: buying a sixth card', () => {
  it('buying with 5 in hand is allowed; the card enters the hand and only discards are legal', () => {
    const { s, me } = fullHand();
    expect(legalActions(s, me).some(a => a.type === 'BUY_CARD')).toBe(true);
    const after = expectOk(applyAction(s, { type: 'BUY_CARD' }));
    expect(after.players[me]!.hand).toEqual([...FIVE, 'productionIncrease']);
    expect(playersOverHandLimit(after)).toEqual([me]);
    const legal = legalActions(after, me);
    expect(legal.every(a => a.type === 'DISCARD_CARD')).toBe(true);
    // One per distinct card kind, each naming the player.
    expect(legal).toEqual([...new Set([...FIVE, 'productionIncrease'])].map(cardType => ({ type: 'DISCARD_CARD', cardType, by: me })));
    for (const o of others(after, me)) expect(legalActions(after, o)).toEqual([]);
  });

  it('refuses every other move while the discard is due', () => {
    const { s, me } = fullHand();
    const after = expectOk(applyAction(s, { type: 'BUY_CARD' }));
    const tries: Action[] = [
      { type: 'END_ACTIONS' }, { type: 'BUY_CARD' }, { type: 'BUY_BELT' },
      { type: 'PLAY_CARD', cardType: 'embezzlement' }, { type: 'EXCHANGE_MATERIALS', give: 'plate' },
      { type: 'ROLL_DICE', rolls: [1] },
    ];
    for (const a of tries) {
      const r = applyAction(after, a);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('DISCARD_PENDING');
    }
    expect(isListedMove(after, me, { type: 'END_ACTIONS' })).toBe(false);
  });

  it('discarding the new card puts it on top of the discard pile; the game goes on where it was', () => {
    const { s, me } = fullHand();
    const after = expectOk(applyAction(s, { type: 'BUY_CARD' }));
    const done = expectOk(applyAction(after, { type: 'DISCARD_CARD', cardType: 'productionIncrease', by: me }));
    expect(done.players[me]!.hand).toEqual(FIVE);
    expect(done.cardDiscard[done.cardDiscard.length - 1]).toBe('productionIncrease');
    expect(done.cardDiscard.length).toBe(after.cardDiscard.length + 1);
    expect(done.phase).toBe('actions');
    expect(done.activePlayerIndex).toBe(after.activePlayerIndex);
    expect(done.cardsPlayedThisTurn).toBe(after.cardsPlayedThisTurn);
    expect(done.players[me]!.inventory).toEqual(after.players[me]!.inventory);
    expect(done.players[me]!.stats).toEqual(after.players[me]!.stats);
    expect(playersOverHandLimit(done)).toEqual([]);
    expect(legalActions(done, me).some(a => a.type === 'END_ACTIONS')).toBe(true);
  });

  it('discarding an older card keeps the new one', () => {
    const { s, me } = fullHand();
    const after = expectOk(applyAction(s, { type: 'BUY_CARD' }));
    // Without `by`: the active player.
    const done = expectOk(applyAction(after, { type: 'DISCARD_CARD', cardType: 'shortSale' }));
    expect(done.players[me]!.hand).toEqual(['sinkHole', 'embezzlement', 'scoutingDrone', 'sinkHole', 'productionIncrease']);
    expect(done.cardDiscard[done.cardDiscard.length - 1]).toBe('shortSale');
  });

  it('refuses a discard of a card not in the hand, and a discard by a player under the limit', () => {
    const { s, me } = fullHand();
    const after = expectOk(applyAction(s, { type: 'BUY_CARD' }));
    const notHeld = applyAction(after, { type: 'DISCARD_CARD', cardType: 'solarFlare', by: me });
    expect(!notHeld.ok && notHeld.error.code).toBe('CARD_NOT_IN_HAND');
    const other = others(after, me)[0]!;
    const withCard = patchPlayer(after, other, { hand: ['sinkHole'] });
    const notDue = applyAction(withCard, { type: 'DISCARD_CARD', cardType: 'sinkHole', by: other });
    expect(!notDue.ok && notDue.error.code).toBe('NO_DISCARD_DUE');
    // Nobody over the limit at all.
    const none = applyAction(s, { type: 'DISCARD_CARD', cardType: 'sinkHole', by: me });
    expect(!none.ok && none.error.code).toBe('NO_DISCARD_DUE');
  });

  it('a play-on-draw card bought with 5 in hand resolves and causes no discard', () => {
    const { s, me } = fullHand(FIVE, 'mineInspection');
    const after = expectOk(applyAction(s, { type: 'BUY_CARD' }));
    expect(after.players[me]!.hand).toEqual(FIVE);
    expect(playersOverHandLimit(after)).toEqual([]);
    expect(legalActions(after, me).some(a => a.type === 'END_ACTIONS')).toBe(true);
  });

  it('a hand of 7 (an older save) needs two discards, one at a time', () => {
    const { s, me } = fullHand([...FIVE, 'netSurplusSellOff', 'assetForfeiture']);
    expect(legalActions(s, me).every(a => a.type === 'DISCARD_CARD')).toBe(true);
    const once = expectOk(applyAction(s, { type: 'DISCARD_CARD', cardType: 'sinkHole', by: me }));
    expect(once.players[me]!.hand.length).toBe(6);
    expect(legalActions(once, me).every(a => a.type === 'DISCARD_CARD')).toBe(true);
    const twice = expectOk(applyAction(once, { type: 'DISCARD_CARD', cardType: 'sinkHole', by: me }));
    expect(twice.players[me]!.hand).toEqual(['shortSale', 'embezzlement', 'scoutingDrone', 'netSurplusSellOff', 'assetForfeiture']);
    expect(legalActions(twice, me).some(a => a.type === 'END_ACTIONS')).toBe(true);
  });
});

describe('hand limit: several players over the limit', () => {
  it('both must discard, in any order, each with `by`; others wait', () => {
    const { s, me } = fullHand([...FIVE, 'netSurplusSellOff']);
    const other = others(s, me)[0]!;
    const third = others(s, me)[1]!;
    const both = patchPlayer(s, other, { hand: [...FIVE, 'assetForfeiture'] });
    expect(playersOverHandLimit(both).sort()).toEqual([me, other].sort());
    expect(legalActions(both, third)).toEqual([]);
    expect(legalActions(both, other).every(a => a.type === 'DISCARD_CARD' && a.by === other)).toBe(true);

    // The other player first, then me.
    const a1 = expectOk(applyAction(both, { type: 'DISCARD_CARD', cardType: 'assetForfeiture', by: other }));
    expect(playersOverHandLimit(a1)).toEqual([me]);
    expect(legalActions(a1, other)).toEqual([]);
    const a2 = expectOk(applyAction(a1, { type: 'DISCARD_CARD', cardType: 'netSurplusSellOff', by: me }));
    expect(playersOverHandLimit(a2)).toEqual([]);

    // Me first, then the other player: the same end state.
    const b1 = expectOk(applyAction(both, { type: 'DISCARD_CARD', cardType: 'netSurplusSellOff', by: me }));
    const b2 = expectOk(applyAction(b1, { type: 'DISCARD_CARD', cardType: 'assetForfeiture', by: other }));
    expect(b2.players).toEqual(a2.players);
    expect([...b2.cardDiscard].sort()).toEqual([...a2.cardDiscard].sort());
  });

  it('a pending factory decision waits for the discard', () => {
    const { s, me } = fullHand([...FIVE, 'netSurplusSellOff']);
    const other = others(s, me)[0]!;
    const piece = s.board.find(p => p.claims.some(c => c.ownerId === other) && p.type !== 'powerPlant');
    const pending = { ...s, pendingFactoryOps: piece ? [{ pieceId: piece.id, ownerId: other }] : [] };
    expect(legalActions(pending, other)).toEqual([]);
    if (piece) {
      const r = applyAction(pending, { type: 'SKIP_FACTORY_ROLL', pieceId: piece.id, ownerId: other });
      expect(!r.ok && r.error.code).toBe('DISCARD_PENDING');
    }
  });
});

describe('hand limit: config', () => {
  const was = LEVERAGE_HAND.limit;
  afterEach(() => { LEVERAGE_HAND.limit = was; });

  it('reads the limit from LEVERAGE_HAND at call time', () => {
    const { s, me } = fullHand(['sinkHole', 'shortSale']);
    expect(playersOverHandLimit(s)).toEqual([]);
    LEVERAGE_HAND.limit = 1;
    expect(playersOverHandLimit(s)).toEqual([me]);
    expect(legalActions(s, me).every(a => a.type === 'DISCARD_CARD')).toBe(true);
    const once = expectOk(applyAction(s, { type: 'DISCARD_CARD', cardType: 'sinkHole', by: me }));
    expect(once.players[me]!.hand).toEqual(['shortSale']);
    expect(playersOverHandLimit(once)).toEqual([]);
  });

  it('the limit is 5', () => {
    expect(was).toBe(5);
  });
});
