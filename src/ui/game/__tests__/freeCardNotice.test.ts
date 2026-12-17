// The notice of the free Leverage cards of a round end (#63): my own card with its effect, the
// cards played as soon as drawn with whose they were, never another player's hidden card.

import { describe, expect, it } from 'vitest';
import type { GameState } from '../../../engine/state';
import { createGame } from '../../../engine';
import { playingRoom } from '../../../session/__tests__/helpers';
import { freeCardNotice } from '../freeCardNotice';

function roomWith(dealt: NonNullable<GameState['freeCards']>['dealt'], hands: string[][] = [[], [], []]): ReturnType<typeof playingRoom> {
  const g = createGame(3, 3);
  const game: GameState = { ...g, players: g.players.map((p, i) => ({ ...p, hand: hands[i] as GameState['players'][number]['hand'] })), freeCards: { round: 4, dealt } };
  const room = playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }, { kind: 'human', name: 'Cy' }], 0);
  return { ...room, lastEvents: dealt.map(d => ({ kind: 'freeCard' as const, seat: d.player, card: null, playedOnDraw: false, got: d.card !== null, ore: d.ore })) };
}

describe('the free card notice', () => {
  it('names my card with its effect and a card played at once with its player; not the others\' cards', () => {
    const room = roomWith([
      { player: 0, card: 'sinkHole', ore: 0 }, { player: 1, card: 'solarFlare', ore: 0 }, { player: 2, card: 'shortSale', ore: 0 },
    ], [['sinkHole'], [], ['shortSale']]);
    const n = freeCardNotice(room, 0)!;
    expect(n.text).toMatch(/^Your free Leverage card: Sink Hole\. /);
    expect(n.text).toContain("Bea's free card is Solar Flare: every player gets 2 Power Tokens.");
    expect(n.text).not.toContain('Short Sale');
    const bea = freeCardNotice(room, 1)!;
    expect(bea.text).toBe('Your free card is Solar Flare: every player gets 2 Power Tokens.');
  });

  it('says nothing about my card when my hand is now over the limit (the discard prompt shows it)', () => {
    const six = ['sinkHole', 'shortSale', 'embezzlement', 'scoutingDrone', 'netSurplusSellOff', 'changingPriorities'];
    const room = roomWith([{ player: 0, card: 'changingPriorities', ore: 0 }, { player: 1, card: 'sinkHole', ore: 0 }, { player: 2, card: 'sinkHole', ore: 0 }], [six, ['sinkHole'], ['sinkHole']]);
    expect(freeCardNotice(room, 0)).toBeNull();
  });

  it('says how much Ore I took instead of the card (#68); another player\'s Ore is left to the log', () => {
    const room = roomWith([{ player: 0, card: null, ore: 3 }, { player: 1, card: 'solarFlare', ore: 0 }, { player: 2, card: null, ore: 2 }], [[], [], []]);
    const n = freeCardNotice(room, 0)!;
    expect(n.seat).toBe(0);
    expect(n.text).toBe("You took 3 Ore instead of a Leverage card. Bea's free card is Solar Flare: every player gets 2 Power Tokens.");
    expect(freeCardNotice(room, 2)!.text).toBe("You took 2 Ore instead of a Leverage card. Bea's free card is Solar Flare: every player gets 2 Power Tokens.");
    // Bea, whose card was played at once, hears nothing of the others' Ore.
    expect(freeCardNotice(room, 1)!.text).toBe('Your free card is Solar Flare: every player gets 2 Power Tokens.');
  });

  it('nothing on a move that did not hand out cards', () => {
    const room = { ...roomWith([{ player: 0, card: 'sinkHole', ore: 0 }]), lastEvents: [] };
    expect(freeCardNotice(room, 0)).toBeNull();
  });
});
