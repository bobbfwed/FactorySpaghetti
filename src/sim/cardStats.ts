// Leverage card statistics for the simulator (the free card at the round end, RULES_CHANGES.md #63,
// and the hand of at most 5 cards, #62): per player of each game, and per card kind, read from the
// states before and after each move (nothing here changes the game).
//
// Per player: free cards received, free cards taken as Ore (simulator variant) and the Ore received
// that way, discards for the hand limit, round-end Overstock Supplies resolved, cards played, cards
// bought, hand size at the end. Per card kind and player: received as the free card, bought, played
// (from the hand, or as soon as drawn), discarded, left in hand at the end, and the sum and number of
// the worths the player's bot gave the card (its `cardWorth`) at the moments it chose a discard, and
// at every hand-out of the free cards for each card it then held (discards are rare, so this second
// average is the one that shows which cards a bot values least).

import type { Action } from '../engine/actions';
import type { CardType, GameState, PlayerId } from '../engine/state';
import { CARD_COUNTS, PLAY_ON_DRAW_CARDS } from '../engine/config';
import { nextCardDrawn } from '../engine/rules/cards';
import type { BotFn } from '../bots/botInterface';

export const CARD_KINDS = Object.keys(CARD_COUNTS) as CardType[];

export interface CardCounts {
  received: number; bought: number; played: number; discarded: number; leftInHand: number;
  /** Sum and number of the worths given at discard moments. */
  discardWorthSum: number; discardWorthN: number;
  /** Sum and number of the worths given to the cards held, at each hand-out of the free cards. */
  heldWorthSum: number; heldWorthN: number;
}

/** One game's card facts, per seat. */
export interface CardRecord {
  readonly freeCards: number[];
  readonly oreTaken: number[];
  readonly oreReceived: number[];
  readonly discards: number[];
  readonly freeOverstock: number[];
  readonly cardsPlayed: number[];
  readonly cardsBought: number[];
  readonly handAtEnd: number[];
  /** Per card kind, per seat. */
  readonly byCard: Record<CardType, CardCounts[]>;
}

const zero = (): CardCounts => ({
  received: 0, bought: 0, played: 0, discarded: 0, leftInHand: 0, discardWorthSum: 0, discardWorthN: 0, heldWorthSum: 0, heldWorthN: 0,
});

export function newCardRecord(seats: number): CardRecord {
  const per = (): number[] => Array.from({ length: seats }, () => 0);
  return {
    freeCards: per(), oreTaken: per(), oreReceived: per(), discards: per(), freeOverstock: per(), cardsPlayed: per(), cardsBought: per(), handAtEnd: per(),
    byCard: Object.fromEntries(CARD_KINDS.map(k => [k, Array.from({ length: seats }, zero)])) as Record<CardType, CardCounts[]>,
  };
}

/**
 * Before a move: when it is a discard, the worth the mover's bot gives every card of its hand
 * (bots without a valuation give none).
 */
export function noteDiscardWorths(rec: CardRecord, state: GameState, action: Action, who: PlayerId, bot: BotFn | undefined): void {
  if (action.type !== 'DISCARD_CARD' || !bot?.cardWorth) return;
  const seat = action.by ?? who;
  const worth = bot.cardWorth(state, seat);
  for (const c of new Set(state.players[seat]?.hand ?? [])) {
    const k = rec.byCard[c]![seat]!;
    k.discardWorthSum += worth(c);
    k.discardWorthN++;
  }
}

/**
 * After a move that handed out the free cards (#63): the worth each seat's bot gives every card it
 * now holds, one valuation per card (bots without a valuation give none).
 */
export function noteHeldWorths(rec: CardRecord, before: GameState, after: GameState, bots: ReadonlyArray<BotFn | undefined>): void {
  const deal = after.freeCards;
  if (!deal || deal.round === before.freeCards?.round) return;
  for (const p of after.players) {
    const bot = bots[p.id];
    if (!bot?.cardWorth || p.hand.length === 0) continue;
    const worth = bot.cardWorth(after, p.id);
    for (const c of p.hand) {
      const k = rec.byCard[c]![p.id]!;
      k.heldWorthSum += worth(c);
      k.heldWorthN++;
    }
  }
}

/** After a move: what it did with cards. */
export function noteCardMove(rec: CardRecord, before: GameState, action: Action, after: GameState, who: PlayerId): void {
  if (action.type === 'BUY_CARD') {
    const c = nextCardDrawn(before);
    if (c) {
      rec.cardsBought[who]!++;
      rec.byCard[c]![who]!.bought++;
      if (PLAY_ON_DRAW_CARDS.has(c)) { rec.byCard[c]![who]!.played++; rec.cardsPlayed[who]!++; }
    }
  } else if (action.type === 'PLAY_CARD') {
    rec.byCard[action.cardType]![who]!.played++;
    rec.cardsPlayed[who]!++;
  } else if (action.type === 'DISCARD_CARD') {
    const seat = action.by ?? who;
    rec.discards[seat]!++;
    rec.byCard[action.cardType]![seat]!.discarded++;
  }
  const deal = after.freeCards;
  if (deal && deal.round !== before.freeCards?.round) {
    for (const d of deal.dealt) {
      if (d.card === null) {
        if (d.ore > 0 || before.oreInstead?.includes(d.player)) { rec.oreTaken[d.player]!++; rec.oreReceived[d.player]! += d.ore; }
        continue;
      }
      rec.freeCards[d.player]!++;
      rec.byCard[d.card]![d.player]!.received++;
      if (PLAY_ON_DRAW_CARDS.has(d.card)) { rec.byCard[d.card]![d.player]!.played++; rec.cardsPlayed[d.player]!++; }
      if (d.card === 'overstockSupplies') rec.freeOverstock[d.player]!++;
    }
  }
}

/** At the end of the game: the hands. */
export function noteEnd(rec: CardRecord, state: GameState): void {
  for (const p of state.players) {
    rec.handAtEnd[p.id] = p.hand.length;
    for (const c of p.hand) rec.byCard[c]![p.id]!.leftInHand++;
  }
}

// ── Summary ───────────────────────────────────────────────────────────────────

export interface CardSummaryRow extends CardCounts {
  readonly card: CardType;
  /** Average worth at discard moments, or null when never valued then. */
  readonly avgDiscardWorth: number | null;
  /** Average worth while held (at the hand-outs of the free cards), or null when never held then. */
  readonly avgHeldWorth: number | null;
}

export interface CardSummary {
  readonly id: string;
  readonly playerCount: number;
  /** Player-games summed. */
  readonly players: number;
  readonly perPlayer: {
    freeCards: number; oreTaken: number; oreReceived: number; discards: number; freeOverstock: number;
    cardsPlayed: number; cardsBought: number; handAtEnd: number;
  };
  /** Sorted from least to most valued while held (never held then: by the worth at discard moments; never valued last). */
  readonly cards: CardSummaryRow[];
}

/** Records with their seats' bot ids, summed per bot id and player count. */
export function cardSummary(records: ReadonlyArray<{ playerCount: number; seats: readonly string[]; cards?: CardRecord }>): CardSummary[] {
  const groups = new Map<string, { id: string; playerCount: number; players: number; totals: Record<string, number>; byCard: Record<CardType, CardCounts> }>();
  for (const r of records) {
    if (!r.cards) continue;
    r.seats.forEach((id, seat) => {
      const key = `${r.playerCount}:${id}`;
      let g = groups.get(key);
      if (!g) {
        g = { id, playerCount: r.playerCount, players: 0, totals: {}, byCard: Object.fromEntries(CARD_KINDS.map(k => [k, zero()])) as Record<CardType, CardCounts> };
        groups.set(key, g);
      }
      g.players++;
      const c = r.cards!;
      for (const f of ['freeCards', 'oreTaken', 'oreReceived', 'discards', 'freeOverstock', 'cardsPlayed', 'cardsBought', 'handAtEnd'] as const) {
        g.totals[f] = (g.totals[f] ?? 0) + (c[f][seat] ?? 0);
      }
      for (const k of CARD_KINDS) {
        const from = c.byCard[k]?.[seat];
        if (!from) continue;
        const to = g.byCard[k];
        for (const f of Object.keys(to) as Array<keyof CardCounts>) to[f] += from[f];
      }
    });
  }
  return [...groups.values()].sort((a, b) => a.playerCount - b.playerCount || a.id.localeCompare(b.id)).map(g => {
    const avg = (f: string): number => (g.totals[f] ?? 0) / Math.max(1, g.players);
    const rows: CardSummaryRow[] = CARD_KINDS.map(card => {
      const k = g.byCard[card];
      return {
        card, ...k,
        avgDiscardWorth: k.discardWorthN > 0 ? k.discardWorthSum / k.discardWorthN : null,
        avgHeldWorth: k.heldWorthN > 0 ? k.heldWorthSum / k.heldWorthN : null,
      };
    });
    const key = (r: CardSummaryRow): number => r.avgHeldWorth ?? r.avgDiscardWorth ?? Infinity;
    rows.sort((a, b) => key(a) - key(b) || a.card.localeCompare(b.card));
    return {
      id: g.id, playerCount: g.playerCount, players: g.players,
      perPlayer: {
        freeCards: avg('freeCards'), oreTaken: avg('oreTaken'), oreReceived: avg('oreReceived'), discards: avg('discards'),
        freeOverstock: avg('freeOverstock'), cardsPlayed: avg('cardsPlayed'), cardsBought: avg('cardsBought'), handAtEnd: avg('handAtEnd'),
      },
      cards: rows,
    };
  });
}

/** The printed tables: per player count and bot, the per-player averages, then one row per card kind. */
export function formatCardReport(sum: readonly CardSummary[], label: (id: string) => string = id => id): string {
  const out: string[] = [];
  const pad = (s: string | number, n: number): string => String(s).padStart(n);
  for (const pc of [...new Set(sum.map(s => s.playerCount))]) {
    out.push(`\nLeverage cards, ${pc} players (per player and game: free cards, Ore instead (Ore received), discards, free Overstock, played, bought, hand at the end)`);
    for (const s of sum.filter(x => x.playerCount === pc)) {
      const p = s.perPlayer;
      out.push(`  ${label(s.id).padEnd(22)} free ${p.freeCards.toFixed(2)}  ore ${p.oreTaken.toFixed(2)} (${p.oreReceived.toFixed(2)})  discards ${p.discards.toFixed(2)}  overstock ${p.freeOverstock.toFixed(2)}  played ${p.cardsPlayed.toFixed(2)}  bought ${p.cardsBought.toFixed(2)}  hand ${p.handAtEnd.toFixed(2)}`);
      out.push(`    ${'card'.padEnd(22)}${pad('free', 6)}${pad('bought', 8)}${pad('played', 8)}${pad('discard', 9)}${pad('in hand', 9)}${pad('worth held', 12)}${pad('worth at discard', 18)}`);
      for (const r of s.cards) {
        const avg = (x: number | null): string => (x === null ? '-' : x.toFixed(2));
        out.push(`    ${r.card.padEnd(22)}${pad(r.received, 6)}${pad(r.bought, 8)}${pad(r.played, 8)}${pad(r.discarded, 9)}${pad(r.leftInHand, 9)}${pad(avg(r.avgHeldWorth), 12)}${pad(avg(r.avgDiscardWorth), 18)}`);
      }
    }
  }
  return out.join('\n');
}
