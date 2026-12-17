// The simulator's Leverage card statistics (#62, #63) and the free-card variant switches.

import { afterEach, describe, expect, it } from 'vitest';
import { LEVERAGE_HAND, ROUND_END_CARD } from '../../engine/config';
import { BOT_TYPES } from '../../bots/registry';
import { makeSmartBot } from '../../bots/smart/smartBot';
import { SMART_STYLE } from '../../bots/smart/config';
import type { BotFn } from '../../bots/botInterface';
import { playGame } from '../tournament';
import { CARD_KINDS, cardSummary, formatCardReport } from '../cardStats';

const keep = { ...ROUND_END_CARD };
const keepLimit = LEVERAGE_HAND.limit;
afterEach(() => { Object.assign(ROUND_END_CARD, keep); LEVERAGE_HAND.limit = keepLimit; });

const entrants = new Map<string, BotFn>([
  ...BOT_TYPES.map(b => [b.id, b.fn] as [string, BotFn]),
  ['greedy-ore', makeSmartBot({ ...SMART_STYLE, roundEndTake: 'ore' })],
  ['greedy-card', makeSmartBot({ ...SMART_STYLE, roundEndTake: 'card' })],
]);

describe('per player and per card', () => {
  it('free cards, plays, discards and hands add up, and the table sorts the cards from least valued', () => {
    const r = playGame({ seed: 7, playerCount: 4, seats: ['greedy', 'greedy', 'medium', 'easy'] }, entrants);
    expect(r.ending === 'tesseracts' || r.ending === 'boardExhausted').toBe(true);
    const c = r.cards!;
    expect(c.freeCards.every(n => n > 0)).toBe(true);
    for (let seat = 0; seat < 4; seat++) {
      expect(CARD_KINDS.reduce((s, k) => s + c.byCard[k][seat]!.received, 0)).toBe(c.freeCards[seat]);
      expect(CARD_KINDS.reduce((s, k) => s + c.byCard[k][seat]!.discarded, 0)).toBe(c.discards[seat]);
      expect(CARD_KINDS.reduce((s, k) => s + c.byCard[k][seat]!.leftInHand, 0)).toBe(c.handAtEnd[seat]);
      expect(c.handAtEnd[seat]).toBeLessThanOrEqual(LEVERAGE_HAND.limit);
    }
    const sum = cardSummary([r]);
    expect(sum.map(s => s.id).sort()).toEqual(['easy', 'greedy', 'medium']);
    for (const s of sum) {
      // Sorted by the worth while held (the hand-outs give many valuations), then at discards.
      const valued = s.cards.filter(x => x.avgHeldWorth !== null).map(x => x.avgHeldWorth!);
      expect(valued.length).toBeGreaterThan(0);
      expect(valued).toEqual([...valued].sort((a, b) => a - b));
      expect(s.cards.slice(0, valued.length).every(x => x.avgHeldWorth !== null)).toBe(true);
    }
    // One valuation per card held at each hand-out.
    for (let seat = 0; seat < 4; seat++) {
      expect(CARD_KINDS.reduce((n, k) => n + c.byCard[k][seat]!.heldWorthN, 0)).toBeGreaterThan(0);
    }
    expect(formatCardReport(sum)).toContain('worth at discard');
    expect(formatCardReport(sum)).toContain('worth held');
  });

  it('the rule off: no free cards at all', () => {
    ROUND_END_CARD.enabled = false;
    const r = playGame({ seed: 7, playerCount: 3, seats: ['greedy', 'greedy', 'greedy'] }, entrants);
    expect(r.cards!.freeCards).toEqual([0, 0, 0]);
  });
});

describe('the Ore-instead variant and the bots\' switch', () => {
  it("'ore' always takes the Ore, 'card' always the card; Ore is counted", () => {
    ROUND_END_CARD.oreInstead = 'perMine';
    const r = playGame({ seed: 9, playerCount: 3, seats: ['greedy-ore', 'greedy-card', 'greedy'] }, entrants);
    expect(r.error).toBeUndefined();
    const c = r.cards!;
    expect(c.freeCards[0]).toBe(0);
    expect(c.oreTaken[0]).toBeGreaterThan(0);
    expect(c.oreReceived[0]).toBeGreaterThan(0);
    expect(c.oreTaken[1]).toBe(0);
    expect(c.freeCards[1]).toBeGreaterThan(0);
  });

  it('the variant scripts switch the config when imported', async () => {
    // (Outside src/: loaded by path, as `npm run sim -- --import` does.)
    const script = (name: string): Promise<unknown> => import(/* @vite-ignore */ `../../../docs/bot-study/scripts/${name}.ts`);
    await script('variant-no-free-card');
    expect(ROUND_END_CARD.enabled).toBe(false);
    ROUND_END_CARD.enabled = true;
    await script('variant-ore-instead-one');
    expect(ROUND_END_CARD.oreInstead).toBe('one');
    await script('variant-ore-instead-per-mine');
    expect(ROUND_END_CARD.oreInstead).toBe('perMine');
  });
});
