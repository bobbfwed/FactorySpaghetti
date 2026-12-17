// The discard over the hand limit (#62) in the play controller and the text view: the prompt lists
// the cards legalActions offers, marks the newest "New", takes two steps (a card, then its Discard
// button) and sends exactly the listed move; other players see who is choosing and are offered
// nothing; the text view groups the discards on their own.

import { describe, expect, it } from 'vitest';
import type { CardType } from '../../engine/config';
import type { GameState, Player, PlayerId } from '../../engine/state';
import { applyAction, legalActions } from '../../engine';
import { optionGroups } from '../../app/gameText';
import { playingRoom } from '../../session/__tests__/helpers';
import { PlayController } from '../controller';
import { active, atActions, harness } from './helpers';

const FIVE: CardType[] = ['shortSale', 'sinkHole', 'embezzlement', 'sinkHole', 'netSurplusSellOff'];

function withPlayer(s: GameState, id: number, patch: Partial<Player>): GameState {
  return { ...s, players: s.players.map((p, i) => (i === id ? { ...p, ...patch } : p)) };
}

/** My actions step (2 players); I bought Production Increase as my sixth card. */
function bought(): { s: GameState; me: PlayerId; other: PlayerId } {
  const { state, player } = atActions(3, 2);
  const ready: GameState = {
    ...withPlayer(state, player, { hand: FIVE, inventory: { ore: 6, plate: 0, sphere: 0, tesseract: 0 } }),
    cardDeck: ['productionIncrease', ...state.cardDeck],
  };
  const r = applyAction(ready, { type: 'BUY_CARD' });
  if (!r.ok) throw new Error(r.error.code);
  return { s: r.state, me: player, other: r.state.turnOrder.find(id => id !== player)! };
}

describe('the discard prompt', () => {
  it('lists my cards by kind, marks the newest, and needs a card before its button', () => {
    const { s, me } = bought();
    const { c, sent } = harness(s, me);
    const d = c.view.discard!;
    expect(d.title).toBe('Too many Leverage cards');
    expect(d.text).toBe('You hold 6 Leverage cards and may keep 5. Choose one to discard.');
    expect(d.cards.map(x => x.card)).toEqual(['shortSale', 'sinkHole', 'embezzlement', 'netSurplusSellOff', 'productionIncrease']);
    expect(d.cards.find(x => x.card === 'sinkHole')!.count).toBe(2);
    expect(d.cards.filter(x => x.isNew).map(x => x.card)).toEqual(['productionIncrease']);
    expect(d.cards.every(x => x.text.length > 0 && !x.selected)).toBe(true);
    // The button does nothing before a card is chosen.
    expect(d.confirm.enabled).toBe(false);
    c.choose('discard:confirm');
    expect(sent).toEqual([]);
    expect(c.view.hint).toBe('Tap a card first, then press its Discard button.');

    c.choose('discard:sinkHole');
    expect(c.view.discard!.cards.find(x => x.card === 'sinkHole')!.selected).toBe(true);
    expect(c.view.discard!.confirm).toMatchObject({ enabled: true, label: 'Discard Sink Hole' });
    expect(sent).toEqual([]);
    // Another card replaces the choice.
    c.choose('discard:productionIncrease');
    expect(c.view.discard!.confirm.label).toBe('Discard Production Increase');
    c.choose('discard:confirm');
    expect(sent).toEqual([{ type: 'DISCARD_CARD', cardType: 'productionIncrease', by: me }]);
    expect(legalActions(s, me)).toContainEqual(sent[0]);
  });

  it('cancel does not dismiss it: the choice is put back, the prompt stays', () => {
    const { s, me } = bought();
    const { c } = harness(s, me);
    c.choose('discard:shortSale');
    c.cancel();
    expect(c.view.discard).toBeTruthy();
    expect(c.view.discard!.confirm.enabled).toBe(false);
  });

  it('nothing else is offered meanwhile: no bank, no cards to play, no big button', () => {
    const { s, me } = bought();
    const { c } = harness(s, me);
    expect(c.view.bank.every(b => !b.enabled)).toBe(true);
    expect(c.view.hand.every(h => !h.enabled)).toBe(true);
    expect(c.view.targets).toEqual([]);
    expect(c.view.primary).toBeNull();
  });

  it('the other player reads who is choosing, and is offered nothing', () => {
    const { s, other } = bought();
    const names = (id: PlayerId): string => (id === active(s) ? 'Bhow' : 'Ann');
    const c = new PlayController({ send: (): void => undefined, names });
    c.update(s, other);
    expect(c.view.discard ?? null).toBeNull();
    expect(c.view.instruction).toBe('Bhow is choosing a Leverage card to discard.');
    expect(c.view.targets).toEqual([]);
    expect(c.view.bank.every(b => !b.enabled)).toBe(true);
  });

  it('after the discard the prompt is gone and my actions step is back', () => {
    const { s, me } = bought();
    const { c } = harness(s, me);
    const r = applyAction(s, { type: 'DISCARD_CARD', cardType: 'sinkHole', by: me });
    if (!r.ok) throw new Error(r.error.code);
    c.update(r.state, me);
    expect(c.view.discard ?? null).toBeNull();
    expect(c.view.step).toBe('actions');
    expect(c.view.primary?.enabled).toBe(true);
  });
});

describe('the text view', () => {
  it('groups the discards first, labelled with the card, and offers the other player nothing', () => {
    const { s, me, other } = bought();
    const room = playingRoom(s, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bhow' }], 0);
    const groups = optionGroups(room, me);
    expect(groups.map(g => g.id)).toEqual(['discard']);
    expect(groups[0]!.title).toBe('Discard a Leverage card');
    expect(groups[0]!.options.map(o => o.label)).toContain('Discard Sink Hole');
    expect(optionGroups(room, other)).toEqual([]);
  });
});
