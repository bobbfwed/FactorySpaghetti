// The free Leverage card at the end of each round (RULES_CHANGES.md #63; rules/cardDeal.ts).

import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { applyAction, legalActions } from '../reducer';
import { createGame } from '../rules/setup';
import { playersOverHandLimit, whoseMove } from '../rules/handLimit';
import type { GameState, PlayerCount, PlayerId } from '../state';
import type { Action } from '../actions';
import type { CardType } from '../config';
import { INVENTORY_CAP, PLAYER_COUNTS, POWER_TOKEN_CAP, ROUND_END_CARD, ROUND_END_PROCEDURE, cardCost } from '../config';
import { oreInsteadAmount } from '../rules/cardDeal';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { diceStream } from '../../sim/tournament';
import { nextIntBelow } from '../rng';
import { expectOk } from './helpers';

const keep = { ...ROUND_END_CARD };
const keepTogether = ROUND_END_PROCEDURE.together;
afterEach(() => { Object.assign(ROUND_END_CARD, keep); ROUND_END_PROCEDURE.together = keepTogether; });

/** Plays a seeded random-bot game until `stop` holds (or the game ends). */
function playUntil(seed: number, pc: PlayerCount, stop: (s: GameState) => boolean): GameState {
  let s = createGame(seed, pc);
  let dice = diceStream(seed);
  for (let n = 0; n < 6000 && !s.gameOver && !stop(s); n++) {
    const who = whoseMove(s)!;
    let a = randomBot(s, who);
    if (a.type === 'ROLL_DICE') { const rolls: number[] = []; for (let i = 0; i < s.mineCount; i++) { const [v, d] = nextIntBelow(dice, 6); rolls.push(v + 1); dice = d; } a = { type: 'ROLL_DICE', rolls }; }
    s = expectOk(applyAction(s, a));
  }
  return s;
}

/** The first round end (round 2 or later) of a 3-player game, the board settled, nobody over the limit. */
function roundEndOf(pc: PlayerCount = 3, seed = 5): GameState {
  const s = playUntil(seed, pc, x => x.phase === 'roundEnd' && x.round >= 3 && playersOverHandLimit(x).length === 0);
  expect(s.phase).toBe('roundEnd');
  return s;
}

/** Finish every player's round-end steps (the pointer's Done, again and again). */
function finishRoundEnd(s: GameState, take?: (p: PlayerId) => 'card' | 'ore'): GameState {
  let g = s;
  for (let i = 0; i < 10 && g.phase === 'roundEnd' && !g.gameOver; i++) {
    const p = g.turnOrder[g.activePlayerIndex]!;
    const t = take?.(p);
    g = expectOk(applyAction(g, { type: 'END_ACTIONS', ...(t ? { take: t } : {}) }));
  }
  return g;
}

const withHands = (s: GameState, hands: Partial<Record<number, CardType[]>>): GameState =>
  ({ ...s, players: s.players.map(p => (hands[p.id] ? { ...p, hand: hands[p.id]! } : p)) });

describe('every player gets a free card at the end of the round', () => {
  it('one each, in the new round\'s turn order, from the top of the deck; the next round then starts', () => {
    const base = withHands(roundEndOf(), { 0: [], 1: [], 2: [] });
    const deck: CardType[] = ['sinkHole', 'shortSale', 'embezzlement', ...base.cardDeck];
    const s = finishRoundEnd({ ...base, cardDeck: deck });
    for (let i = 0; i < 3; i++) expect(s.players[base.turnOrder[i]!]!.hand).toEqual([deck[i]]);
    expect(s.cardDeck).toEqual(deck.slice(3));
    expect(s.freeCards).toEqual({ round: base.round, dealt: base.turnOrder.map((player, i) => ({ player, card: deck[i], ore: 0 })) });
    expect(s.turnOrder).toEqual(base.turnOrder);
    expect(['placePiece', 'roll']).toContain(s.phase);
    expect(s.activePlayerIndex).toBe(0);
    expect(s.cardDeal).toBeUndefined();
  });

  it('at every table size: one card each, in turn order', () => {
    for (const pc of PLAYER_COUNTS) {
      const base = roundEndOf(pc, 11);
      const empty = { ...base, players: base.players.map(p => ({ ...p, hand: [] })) };
      const s = finishRoundEnd(empty);
      expect(s.freeCards!.dealt.map(d => d.player), `${pc} players`).toEqual(base.turnOrder);
      expect(s.players.filter(p => p.hand.length === 1).length + s.freeCards!.dealt.filter(d => d.card !== null && s.cardDiscard.includes(d.card) && !s.players[d.player]!.hand.length).length).toBe(pc);
    }
  });

  it('none when the game ends with the round', () => {
    const base = roundEndOf();
    const empty = { ...base, stacks: base.stacks.map(st => ({ ...st, pieces: [] })) as unknown as GameState['stacks'], unplacedMines: [], pendingMineIds: [] };
    const s = finishRoundEnd(empty);
    expect(s.gameOver).toBe(true);
    expect(s.players.map(p => p.hand)).toEqual(empty.players.map(p => p.hand));
    expect(s.freeCards).toEqual(base.freeCards);
  });

  it('reshuffles the discard pile mid-deal; with deck and discard pile empty, nothing', () => {
    const base = withHands(roundEndOf(), { 0: [], 1: [], 2: [] });
    const s = finishRoundEnd({ ...base, cardDeck: ['sinkHole'], cardDiscard: ['shortSale', 'embezzlement', 'changingPriorities'] });
    expect(s.players[base.turnOrder[0]!]!.hand).toEqual(['sinkHole']);
    const dealt = [s.players[base.turnOrder[1]!]!.hand[0], s.players[base.turnOrder[2]!]!.hand[0]];
    expect([...dealt, ...s.cardDeck].sort()).toEqual(['changingPriorities', 'embezzlement', 'shortSale']);
    expect(s.cardDiscard).toEqual([]);
    expect(s.rng).not.toBe(base.rng);

    const none = finishRoundEnd({ ...base, cardDeck: [], cardDiscard: [] });
    expect(none.players.every(p => p.hand.length === 0)).toBe(true);
    expect(none.freeCards!.dealt.every(d => d.card === null && d.ore === 0)).toBe(true);
  });

  it('Mine Inspection and Solar Flare take effect at once, in dealing order, and go to the discard pile', () => {
    const base = withHands(roundEndOf(), { 0: [], 1: [], 2: [] });
    const [a, b, c] = base.turnOrder as PlayerId[];
    const low = { ...base, players: base.players.map(p => ({ ...p, powerTokens: 1, inventory: { ...p.inventory, plate: 0 } })) };
    const s = finishRoundEnd({ ...low, cardDeck: ['solarFlare', 'mineInspection', 'sinkHole', ...base.cardDeck] });
    for (const p of s.players) expect(p.powerTokens).toBe(Math.min(3, POWER_TOKEN_CAP));
    expect(s.players[b!]!.inventory.plate).toBe(Math.min(base.mineCount, INVENTORY_CAP));
    expect(s.players[a!]!.inventory.plate).toBe(0);
    expect(s.players[a!]!.hand).toEqual([]);
    expect(s.players[c!]!.hand).toEqual(['sinkHole']);
    expect(s.cardDiscard.slice(-2)).toEqual(['solarFlare', 'mineInspection']);
    expect(s.cardsPlayedThisTurn).toBe(0);
  });
});

describe('the hand limit after the deal', () => {
  it('a sixth card forces a discard before the next round; several players discard in any order; nothing else is legal', () => {
    const five: CardType[] = ['sinkHole', 'shortSale', 'embezzlement', 'scoutingDrone', 'rdTaxWriteOff'];
    const base = withHands(roundEndOf(), { 0: five, 1: five, 2: [] });
    const s = finishRoundEnd({ ...base, cardDeck: ['changingPriorities', 'changingPriorities', 'changingPriorities', ...base.cardDeck] });
    expect(s.phase).toBe('cardDeal');
    expect(playersOverHandLimit(s).sort()).toEqual([0, 1]);
    expect(legalActions(s, 2)).toEqual([]);
    expect(legalActions(s, 0).every(x => x.type === 'DISCARD_CARD' && x.by === 0)).toBe(true);
    for (const bad of [{ type: 'END_TURN' }, { type: 'BUY_CARD' }, { type: 'END_ACTIONS' }] as Action[]) expect(applyAction(s, bad).ok).toBe(false);
    // Player 1 first, then player 0; the round starts only after the last discard.
    const one = expectOk(applyAction(s, { type: 'DISCARD_CARD', cardType: 'sinkHole', by: 1 }));
    expect(one.phase).toBe('cardDeal');
    const both = expectOk(applyAction(one, { type: 'DISCARD_CARD', cardType: 'changingPriorities', by: 0 }));
    expect(['placePiece', 'roll']).toContain(both.phase);
    expect(both.activePlayerIndex).toBe(0);
    // The other order gives the same game.
    const other = expectOk(applyAction(expectOk(applyAction(s, { type: 'DISCARD_CARD', cardType: 'changingPriorities', by: 0 })), { type: 'DISCARD_CARD', cardType: 'sinkHole', by: 1 }));
    expect(other.players).toEqual(both.players);
    expect(other.phase).toBe(both.phase);
  });
});

describe('a free Overstock Supplies', () => {
  it('its player places 3 pieces before the next round; two players go in turn order; discards first', () => {
    const five: CardType[] = ['sinkHole', 'shortSale', 'embezzlement', 'scoutingDrone', 'rdTaxWriteOff'];
    const base = roundEndOf();
    const [a, b, c] = base.turnOrder as PlayerId[];
    const start = withHands(base, { [a!]: [], [b!]: five, [c!]: [] });
    const s = finishRoundEnd({ ...start, cardDeck: ['overstockSupplies', 'changingPriorities', 'overstockSupplies', ...base.cardDeck] });
    // b is over the limit: the discard first, nothing drawn yet.
    expect(s.phase).toBe('cardDeal');
    expect(s.overstockPieces).toEqual([]);
    expect(s.cardDeal).toEqual({ overstock: [a, c] });
    expect(legalActions(s, a!)).toEqual([]);
    let g = expectOk(applyAction(s, { type: 'DISCARD_CARD', cardType: 'sinkHole', by: b! }));
    // Then a's pieces, by a, as the active player.
    expect(g.phase).toBe('cardDeal');
    expect(g.turnOrder[g.activePlayerIndex]).toBe(a);
    expect(g.overstockPieces.length).toBe(3);
    expect(legalActions(g, c!)).toEqual([]);
    expect(legalActions(g, a!).every(x => x.type === 'PLACE_OVERSTOCK_PIECE')).toBe(true);
    for (let i = 0; i < 3; i++) g = expectOk(applyAction(g, legalActions(g, a!)[0]!));
    // Then c's.
    expect(g.turnOrder[g.activePlayerIndex]).toBe(c);
    expect(g.overstockPieces.length).toBe(3);
    for (let i = 0; i < 3; i++) g = expectOk(applyAction(g, legalActions(g, c!)[0]!));
    expect(['placePiece', 'roll']).toContain(g.phase);
    expect(g.activePlayerIndex).toBe(0);
    expect(g.board.length).toBe(base.board.length + 6);
    expect(g.cardDeal).toBeUndefined();
  });

  it('a stack running out drops the next Mine, which waits for the next place-a-piece step', () => {
    const base = withHands(roundEndOf(), { 0: [], 1: [], 2: [] });
    const st0 = { ...base.stacks[0], pieces: base.stacks[0].pieces.slice(0, 1) };
    expect(base.stacks[1].available).toBe(false); // the second stack is still under its Mine
    const s = finishRoundEnd({ ...base, stacks: [st0, base.stacks[1], base.stacks[2]], cardDeck: ['overstockSupplies', 'sinkHole', 'sinkHole', ...base.cardDeck] });
    expect(s.phase).toBe('cardDeal');
    expect(s.pendingMineIds.length).toBe(1);
    expect(s.overstockPieces.length).toBe(3);
    let g = s;
    const p = g.turnOrder[g.activePlayerIndex]!;
    for (let i = 0; i < 3; i++) g = expectOk(applyAction(g, legalActions(g, p)[0]!));
    expect(g.phase).toBe('placePiece');
    expect(g.pendingMineIds.length).toBe(1);
    expect(legalActions(g, g.turnOrder[0]!).every(x => x.type === 'PLACE_MINE')).toBe(true);
  });
});

describe('the rule switched off, both procedures, determinism', () => {
  it('enabled: false plays exactly as before the rule (a seeded game pinned against the engine before it)', () => {
    ROUND_END_CARD.enabled = false;
    // Random Bots, 3 players, seed 31: the hash of the final state with the engine of commit f8e386e.
    const s = playUntil(31, 3, () => false);
    expect(s.gameOver).toBe(true);
    expect(s.freeCards).toBeUndefined();
    expect(createHash('sha256').update(JSON.stringify(s)).digest('hex').slice(0, 16)).toBe('7a89eaecde926225');
  });

  it('both round-end procedures hand out the same cards', () => {
    const base = roundEndOf();
    const deck: CardType[] = ['solarFlare', 'overstockSupplies', 'sinkHole', ...base.cardDeck];
    ROUND_END_PROCEDURE.together = true;
    const together = finishRoundEnd({ ...base, cardDeck: deck });
    ROUND_END_PROCEDURE.together = false;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
    const { roundEnd: _r, ...plain } = base;
    const oneByOne = finishRoundEnd({ ...plain, cardDeck: deck });
    expect(oneByOne).toEqual(together);
  });

  it('the same seed and moves give the same state', () => {
    expect(playUntil(77, 4, s => s.round >= 6)).toEqual(playUntil(77, 4, s => s.round >= 6));
  });
});

describe('the simulator variant: Ore instead of the free card', () => {
  it('is offered only when switched on, with the round-end Done', () => {
    const base = roundEndOf();
    const p = base.turnOrder[base.activePlayerIndex]!;
    expect(legalActions(base, p).some(x => x.type === 'END_ACTIONS' && x.take === 'ore')).toBe(false);
    expect(applyAction(base, { type: 'END_ACTIONS', take: 'ore' }).ok).toBe(false);
    ROUND_END_CARD.oreInstead = 'one';
    expect(legalActions(base, p).some(x => x.type === 'END_ACTIONS' && x.take === 'ore')).toBe(true);
  });

  it("'one' gives 1 Ore, 'perMine' 1 per Mine, up to the limit; the card stays on the deck for the next player", () => {
    const base = withHands(roundEndOf(), { 0: [], 1: [], 2: [] });
    const [a, b] = base.turnOrder as PlayerId[];
    const deck: CardType[] = ['sinkHole', 'shortSale', 'embezzlement', ...base.cardDeck];
    const zero = { ...base, cardDeck: deck, players: base.players.map(p => ({ ...p, inventory: { ...p.inventory, ore: 0 } })) };
    for (const mode of ['one', 'perMine'] as const) {
      ROUND_END_CARD.oreInstead = mode;
      const s = finishRoundEnd(zero, p => (p === a ? 'ore' : 'card'));
      expect(s.players[a!]!.inventory.ore).toBe(mode === 'one' ? 1 : base.mineCount);
      expect(s.players[a!]!.hand).toEqual([]);
      expect(s.players[b!]!.hand).toEqual(['sinkHole']); // the top card went to the next player
      expect(s.freeCards!.dealt[0]).toEqual({ player: a, card: null, ore: mode === 'one' ? 1 : base.mineCount });
      expect(s.oreInstead).toBeUndefined();
    }
    ROUND_END_CARD.oreInstead = 'perMine';
    const full = { ...zero, players: zero.players.map(p => ({ ...p, inventory: { ...p.inventory, ore: INVENTORY_CAP } })) };
    const capped = finishRoundEnd(full, p => (p === a ? 'ore' : 'card'));
    expect(capped.players[a!]!.inventory.ore).toBe(INVENTORY_CAP);
    expect(capped.freeCards!.dealt[0]!.ore).toBe(0);
  });

  it("'minesPlusOne' gives 1 Ore plus 1 per Mine (2, 3, 4: the price of a card), up to the limit, like the other values", () => {
    ROUND_END_CARD.oreInstead = 'minesPlusOne';
    expect([1, 2, 3].map(mineCount => oreInsteadAmount({ mineCount }))).toEqual([2, 3, 4]);
    expect([1, 2, 3].map(mineCount => oreInsteadAmount({ mineCount }))).toEqual([1, 2, 3].map(cardCost));
    const base = withHands(roundEndOf(), { 0: [], 1: [], 2: [] });
    const a = base.turnOrder[0]!;
    const p = base.turnOrder[base.activePlayerIndex]!;
    // Offered with the round-end Done, as for 'one' and 'perMine'.
    expect(legalActions(base, p).some(x => x.type === 'END_ACTIONS' && x.take === 'ore')).toBe(true);
    for (const have of [0, INVENTORY_CAP - 1, INVENTORY_CAP]) {
      const s = { ...base, players: base.players.map(x => ({ ...x, inventory: { ...x.inventory, ore: have } })) };
      const done = finishRoundEnd(s, q => (q === a ? 'ore' : 'card'));
      const got = Math.min(INVENTORY_CAP, have + base.mineCount + 1) - have;
      expect(done.players[a]!.inventory.ore).toBe(have + got);
      expect(done.freeCards!.dealt[0]).toEqual({ player: a, card: null, ore: got });
    }
  });

  it('the choice is the same in both round-end procedures', () => {
    ROUND_END_CARD.oreInstead = 'one';
    const base = roundEndOf();
    const a = base.turnOrder[0]!;
    ROUND_END_PROCEDURE.together = true;
    const together = finishRoundEnd(base, p => (p === a ? 'ore' : 'card'));
    ROUND_END_PROCEDURE.together = false;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
    const { roundEnd: _r, ...plain } = base;
    const oneByOne = finishRoundEnd(plain, p => (p === a ? 'ore' : 'card'));
    expect(oneByOne).toEqual(together);
  });
});
