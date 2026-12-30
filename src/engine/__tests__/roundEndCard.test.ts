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
import { handOutComing, oreChoiceFor, oreInsteadAmount } from '../rules/cardDeal';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { diceStream } from '../../sim/tournament';
import { nextIntBelow } from '../rng';
import { asV071, expectOk } from './helpers';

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

  it('a stack running out drops the next Mine, which goes before the pieces from under it (#70)', () => {
    const base = withHands(roundEndOf(), { 0: [], 1: [], 2: [] });
    const st0 = { ...base.stacks[0], pieces: base.stacks[0].pieces.slice(0, 1) };
    expect(base.stacks[1].available).toBe(false); // the second stack is still under its Mine
    const s = finishRoundEnd({ ...base, stacks: [st0, base.stacks[1], base.stacks[2]], cardDeck: ['overstockSupplies', 'sinkHole', 'sinkHole', ...base.cardDeck] });
    expect(s.phase).toBe('cardDeal');
    expect(s.pendingMineIds.length).toBe(1);
    expect(s.overstockPieces.length).toBe(3);
    let g = s;
    const p = g.turnOrder[g.activePlayerIndex]!;
    const placed: string[] = [];
    for (let i = 0; i < 4; i++) { const a = legalActions(g, p)[0]!; placed.push(a.type); g = expectOk(applyAction(g, a)); }
    expect(placed).toEqual(['PLACE_OVERSTOCK_PIECE', 'PLACE_MINE', 'PLACE_OVERSTOCK_PIECE', 'PLACE_OVERSTOCK_PIECE']);
    expect(g.phase).toBe('placePiece');
    expect(g.pendingMineIds.length).toBe(0);
    expect(legalActions(g, g.turnOrder[0]!).some(x => x.type === 'PLACE_MINE')).toBe(false);
  });
});

describe('the rule switched off, both procedures, determinism', () => {
  it('enabled: false plays exactly as before the rule (a seeded game pinned against the engine before it)', () => {
    ROUND_END_CARD.enabled = false;
    // Random Bots, 3 players, seed 31: the hash of the final state with the engine of commit f8e386e
    // (which had two amounts of round-end upgrades, #74).
    const s = asV071(() => playUntil(31, 3, () => false));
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

/** The Ore choice `p` has with their round-end Done (the engine's list). */
const oreListed = (s: GameState, p: PlayerId): boolean => legalActions(s, p).some(x => x.type === 'END_ACTIONS' && x.take === 'ore');

/** The first round end with at least `mines` Mines in play and nobody over the hand limit. */
function roundEndWithMines(mines: number, pc: PlayerCount = 3): GameState {
  for (let seed = 1; seed < 60; seed++) {
    const s = playUntil(seed, pc, x => x.phase === 'roundEnd' && x.mineCount >= mines && playersOverHandLimit(x).length === 0);
    if (!s.gameOver && s.phase === 'roundEnd' && s.mineCount === mines) return s;
  }
  throw new Error(`no round end with ${mines} Mines`);
}

describe('Ore instead of the free card (#68)', () => {
  const withOre = (s: GameState, ore: number): GameState => ({ ...s, players: s.players.map(x => ({ ...x, inventory: { ...x.inventory, ore } })) });

  it('is the rule as shipped: 1 Ore plus 1 per Mine in play (2, 3, 4: the price of a card), listed with the round-end Done', () => {
    expect(ROUND_END_CARD).toEqual({ enabled: true, oreInstead: 'minesPlusOne' });
    expect([1, 2, 3].map(mineCount => oreInsteadAmount({ mineCount }))).toEqual([2, 3, 4]);
    expect([1, 2, 3].map(mineCount => oreInsteadAmount({ mineCount }))).toEqual([1, 2, 3].map(cardCost));
    const base = withOre(roundEndOf(), 0);
    const p = base.turnOrder[base.activePlayerIndex]!;
    expect(oreListed(base, p)).toBe(true);
    expect(oreChoiceFor(base, p)).toBe(base.mineCount + 1);
    // Exactly two Done moves: the plain one (the card) and the one with Ore.
    // (Taken together, each names its player: `by`.)
    expect(legalActions(base, p).filter(x => x.type === 'END_ACTIONS').map(x => (x.type === 'END_ACTIONS' ? x.take ?? 'card' : null))).toEqual(['card', 'ore']);
  });

  it('gives 2, 3 and 4 Ore with 1, 2 and 3 Mines in play at the hand-out; the top card stays for the next player', () => {
    for (const mines of [1, 2, 3]) {
      const found = mines === 1 ? roundEndOf() : roundEndWithMines(mines);
      expect(found.mineCount).toBe(mines);
      const base = withOre(withHands(found, { 0: [], 1: [], 2: [] }), 0);
      const [a, b] = base.turnOrder as PlayerId[];
      const deck: CardType[] = ['sinkHole', 'shortSale', 'embezzlement', ...base.cardDeck];
      const s = finishRoundEnd({ ...base, cardDeck: deck }, p => (p === a ? 'ore' : 'card'));
      expect(s.players[a!]!.inventory.ore, `${mines} Mines`).toBe(mines + 1);
      expect(s.freeCards!.dealt[0]).toEqual({ player: a, card: null, ore: mines + 1 });
      expect(s.players[a!]!.hand).toEqual([]);
      expect(s.players[b!]!.hand).toEqual(['sinkHole']); // the top card went to the next player
      expect(s.oreInstead).toBeUndefined();
    }
  });

  it('is capped by the limit on Ore held, and not offered (and refused) to a player who holds the most Ore allowed', () => {
    const base = withHands(roundEndOf(), { 0: [], 1: [], 2: [] });
    const a = base.turnOrder[0]!;
    for (const have of [0, INVENTORY_CAP - 2, INVENTORY_CAP - 1]) {
      const s = withOre(base, have);
      expect(oreListed(s, a)).toBe(true);
      const got = Math.min(INVENTORY_CAP, have + base.mineCount + 1) - have;
      expect(oreChoiceFor(s, a)).toBe(got);
      const done = finishRoundEnd(s, q => (q === a ? 'ore' : 'card'));
      expect(done.players[a]!.inventory.ore).toBe(have + got);
      expect(done.freeCards!.dealt[0]).toEqual({ player: a, card: null, ore: got });
    }
    const full = withOre(base, INVENTORY_CAP);
    expect(oreChoiceFor(full, a)).toBe(0);
    expect(oreListed(full, a)).toBe(false);
    const refused = applyAction(full, { type: 'END_ACTIONS', take: 'ore' });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.code).toBe('NO_ORE_CHOICE');
    // Their plain Done (the card) is still there.
    expect(legalActions(full, a).some(x => x.type === 'END_ACTIONS' && x.take === undefined)).toBe(true);
  });

  it('a player who takes Ore draws nothing: no discard with a full hand, no play-on-draw card, the deck as it was for the others', () => {
    const five: CardType[] = ['sinkHole', 'shortSale', 'embezzlement', 'scoutingDrone', 'rdTaxWriteOff'];
    const found = roundEndOf();
    const [a, b, c] = found.turnOrder as PlayerId[];
    const base = withOre(withHands(found, { [a!]: five, [b!]: [], [c!]: [] }), 0);
    const deck: CardType[] = ['overstockSupplies', 'changingPriorities', 'sinkHole', ...base.cardDeck];
    const plain = finishRoundEnd({ ...base, cardDeck: deck.slice(1) });
    const s = finishRoundEnd({ ...base, cardDeck: deck }, p => (p === a ? 'ore' : 'card'));
    // a kept their five cards and discarded nothing; the Overstock Supplies on top went to b.
    expect(s.players[a!]!.hand).toEqual(five);
    expect(s.players[a!]!.stats).toEqual(base.players[a!]!.stats);
    expect(playersOverHandLimit(s)).toEqual([]);
    expect(s.phase).toBe('cardDeal');
    expect(s.turnOrder[s.activePlayerIndex]).toBe(b);
    expect(s.overstockPieces.length).toBe(3);
    expect(s.players[c!]!.hand).toEqual(['changingPriorities']);
    expect(s.cardDeck).toEqual(deck.slice(2)); // two cards drawn for three players
    expect(s.cardDiscard).toEqual([...base.cardDiscard, 'overstockSupplies']);
    // Without the choice a would have drawn the top card instead (and been over the limit).
    expect(plain.phase).toBe('cardDeal');
    expect(playersOverHandLimit(plain)).toEqual([a]);
  });

  it('nobody gets a card or Ore when the game ends at that round end', () => {
    const base = withOre(roundEndOf(), 0);
    const a = base.turnOrder[0]!;
    const empty = { ...base, stacks: base.stacks.map(st => ({ ...st, pieces: [] })) as unknown as GameState['stacks'], unplacedMines: [], pendingMineIds: [] };
    // With pieces left the choice is listed; with the board run out (the game ends with this round)
    // it is neither listed nor accepted, for anyone.
    expect(oreListed(base, a)).toBe(true);
    expect(handOutComing(base)).toBe(true);
    expect(handOutComing(empty)).toBe(false);
    for (const p of empty.turnOrder) {
      expect(oreChoiceFor(empty, p)).toBe(0);
      expect(oreListed(empty, p)).toBe(false);
    }
    const refused = applyAction(empty, { type: 'END_ACTIONS', take: 'ore' });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.code).toBe('NO_ORE_CHOICE');
    const s = finishRoundEnd(empty);
    expect(s.gameOver).toBe(true);
    expect(s.gameOverReason).toBe('boardExhausted');
    expect(s.players.map(p => p.inventory.ore)).toEqual(empty.players.map(p => p.inventory.ore));
    expect(s.players.map(p => p.hand)).toEqual(empty.players.map(p => p.hand));
    expect(s.freeCards).toEqual(base.freeCards);
    expect(s.oreInstead).toBeUndefined();
  });

  it('the choice is the same in both round-end procedures', () => {
    const base = withOre(roundEndOf(), 1);
    const a = base.turnOrder[0]!;
    const c = base.turnOrder[2]!;
    const take = (p: PlayerId): 'card' | 'ore' => (p === a || p === c ? 'ore' : 'card');
    ROUND_END_PROCEDURE.together = true;
    const together = finishRoundEnd(base, take);
    ROUND_END_PROCEDURE.together = false;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
    const { roundEnd: _r, ...plain } = base;
    const oneByOne = finishRoundEnd(plain, take);
    expect(oneByOne).toEqual(together);
    expect(together.freeCards!.dealt.filter(d => d.ore > 0).map(d => d.player)).toEqual([a, c]);
    // Taken together, a later player may choose first: the hand-out is still in turn order.
    ROUND_END_PROCEDURE.together = true;
    const withRecord = expectOk(applyAction(base, { type: 'END_ACTIONS', by: c, take: 'ore' }));
    expect(withRecord.oreInstead).toEqual([c]);
    expect(finishRoundEnd(withRecord, take)).toEqual(together);
  });

  it("is off with the simulator variant 'none' (the free card only, as first released in 0.2.0)", () => {
    ROUND_END_CARD.oreInstead = 'none';
    const base = withOre(roundEndOf(), 0);
    const p = base.turnOrder[base.activePlayerIndex]!;
    expect(oreListed(base, p)).toBe(false);
    expect(oreChoiceFor(base, p)).toBe(0);
    expect(applyAction(base, { type: 'END_ACTIONS', take: 'ore' }).ok).toBe(false);
  });

  it("simulator variants: 'one' gives 1 Ore, 'perMine' 1 per Mine", () => {
    const base = withOre(withHands(roundEndOf(), { 0: [], 1: [], 2: [] }), 0);
    const a = base.turnOrder[0]!;
    for (const mode of ['one', 'perMine'] as const) {
      ROUND_END_CARD.oreInstead = mode;
      const s = finishRoundEnd(base, p => (p === a ? 'ore' : 'card'));
      expect(s.players[a]!.inventory.ore).toBe(mode === 'one' ? 1 : base.mineCount);
      expect(s.freeCards!.dealt[0]).toEqual({ player: a, card: null, ore: mode === 'one' ? 1 : base.mineCount });
    }
  });
});
