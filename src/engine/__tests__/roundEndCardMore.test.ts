// More cases of the free Leverage card at the end of a round (RULES_CHANGES.md #63): a free Overstock
// Supplies with nothing left to draw, the board used up by one (the game ends after one more full
// round), and six players with three discards at once and an Overstock Supplies after them.

import { afterEach, describe, expect, it } from 'vitest';
import { applyAction, legalActions } from '../reducer';
import { createGame } from '../rules/setup';
import { playersOverHandLimit, whoseMove } from '../rules/handLimit';
import { piecesExhausted } from '../rules/pieces';
import type { GameState, PlayerCount, PlayerId } from '../state';
import type { CardType } from '../config';
import { ROUND_END_CARD, ROUND_END_PROCEDURE } from '../config';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { diceStream } from '../../sim/tournament';
import { nextIntBelow } from '../rng';
import { expectOk } from './helpers';

const keep = { ...ROUND_END_CARD };
const keepTogether = ROUND_END_PROCEDURE.together;
afterEach(() => { Object.assign(ROUND_END_CARD, keep); ROUND_END_PROCEDURE.together = keepTogether; });

/** Plays a seeded random-bot game until `stop` holds (or the game ends). */
function playUntil(seed: number, pc: PlayerCount, stop: (s: GameState) => boolean, from?: GameState): GameState {
  let s = from ?? createGame(seed, pc);
  let dice = diceStream(seed);
  for (let n = 0; n < 8000 && !s.gameOver && !stop(s); n++) {
    const who = whoseMove(s)!;
    let a = randomBot(s, who);
    if (a.type === 'ROLL_DICE') { const rolls: number[] = []; for (let i = 0; i < s.mineCount; i++) { const [v, d] = nextIntBelow(dice, 6); rolls.push(v + 1); dice = d; } a = { type: 'ROLL_DICE', rolls }; }
    s = expectOk(applyAction(s, a));
  }
  return s;
}

/** A round end (round 3 or later), nobody over the limit, every hand emptied. */
function roundEndOf(pc: PlayerCount, seed = 5): GameState {
  const s = playUntil(seed, pc, x => x.phase === 'roundEnd' && x.round >= 3 && playersOverHandLimit(x).length === 0);
  expect(s.phase).toBe('roundEnd');
  return { ...s, players: s.players.map(p => ({ ...p, hand: [] })) };
}

function finishRoundEnd(s: GameState): GameState {
  let g = s;
  for (let i = 0; i < 10 && g.phase === 'roundEnd' && !g.gameOver; i++) g = expectOk(applyAction(g, { type: 'END_ACTIONS' }));
  return g;
}

const FIVE: CardType[] = ['sinkHole', 'shortSale', 'embezzlement', 'scoutingDrone', 'rdTaxWriteOff'];

describe('a free Overstock Supplies and the last pieces', () => {
  /** Two pieces left in stack 1, the other stacks empty and every Mine in play; the first two players draw Overstock Supplies. */
  function lastPieces(): { s: GameState; first: PlayerId; second: PlayerId } {
    const base = roundEndOf(3);
    const st = base.stacks;
    const s0: GameState = {
      ...base,
      stacks: [{ ...st[0], pieces: st[0].pieces.slice(0, 2), available: true }, { ...st[1], pieces: [] }, { ...st[2], pieces: [] }],
      unplacedMines: [], pendingMineIds: [],
      cardDeck: ['overstockSupplies', 'overstockSupplies', 'sinkHole', ...base.cardDeck],
    };
    expect(piecesExhausted(s0)).toBe(false);
    const [first, second] = s0.turnOrder as PlayerId[];
    return { s: finishRoundEnd(s0), first: first!, second: second! };
  }

  it('the first places the last two pieces; the second has nothing to place: the next round starts', () => {
    const { s, first } = lastPieces();
    expect(s.phase).toBe('cardDeal');
    expect(s.turnOrder[s.activePlayerIndex]).toBe(first);
    expect(s.overstockPieces.length).toBe(2);
    let g = s;
    for (let i = 0; i < 2; i++) g = expectOk(applyAction(g, legalActions(g, first)[0]!));
    // The second Overstock Supplies finds every stack empty: nothing to place, the round begins.
    expect(g.cardDeal).toBeUndefined();
    expect(g.overstockPieces).toEqual([]);
    expect(g.gameOver).toBe(false);
    expect(g.phase).toBe('roll'); // nothing to place: the first turn starts at the roll
    expect(g.activePlayerIndex).toBe(0);
    expect(g.freeCards!.dealt.slice(0, 2).map(d => d.card)).toEqual(['overstockSupplies', 'overstockSupplies']);
  });

  it('the board used up by the free pieces: one more full round is played, and the game ends at its end', () => {
    const { s, first } = lastPieces();
    let g = s;
    for (let i = 0; i < 2; i++) g = expectOk(applyAction(g, legalActions(g, first)[0]!));
    expect(piecesExhausted(g)).toBe(true);
    const round = g.round;
    // Every player takes a turn of that round; the game ends with its round end.
    const turns = new Set<PlayerId>();
    const end = playUntil(9, g.playerCount, x => { if (x.round === round && x.phase === 'roll') turns.add(x.turnOrder[x.activePlayerIndex]!); return false; }, g);
    expect(end.gameOver).toBe(true);
    expect(end.gameOverReason).toBe('boardExhausted');
    expect(turns.size).toBe(g.playerCount);
    expect(end.round).toBe(round + 1);
    // No free card is handed out at the end of that last round.
    expect(end.freeCards!.round).toBe(round);
  });
});

describe('six players: three discards at once, then a free Overstock Supplies', () => {
  function sixDeal(): { s: GameState; order: PlayerId[] } {
    const base = roundEndOf(6, 11);
    const order = base.turnOrder as PlayerId[];
    const hands = new Map<PlayerId, CardType[]>([[order[0]!, FIVE], [order[1]!, FIVE], [order[2]!, FIVE]]);
    const s0: GameState = {
      ...base,
      players: base.players.map(p => ({ ...p, hand: hands.get(p.id) ?? [] })),
      cardDeck: ['changingPriorities', 'netSurplusSellOff', 'personalJetPack', 'overstockSupplies', 'sinkHole', 'sinkHole', ...base.cardDeck],
    };
    return { s: finishRoundEnd(s0), order };
  }

  it('the discards in any order, then the Overstock pieces, then the next round; the same game whatever the order', () => {
    const { s, order } = sixDeal();
    expect(s.phase).toBe('cardDeal');
    expect([...playersOverHandLimit(s)].sort()).toEqual([order[0], order[1], order[2]].sort());
    expect(s.cardDeal).toEqual({ overstock: [order[3]] });
    expect(s.overstockPieces).toEqual([]); // drawn only after the discards
    // Nobody else may move meanwhile; the Overstock player neither.
    for (const p of order.slice(3)) expect(legalActions(s, p)).toEqual([]);

    const discards: Record<number, CardType> = { [order[0]!]: 'changingPriorities', [order[1]!]: 'sinkHole', [order[2]!]: 'personalJetPack' };
    const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    const finals: string[] = [];
    for (const perm of perms) {
      let g = s;
      perm.forEach((k, i) => {
        const p = order[k]!;
        g = expectOk(applyAction(g, { type: 'DISCARD_CARD', cardType: discards[p]!, by: p }));
        if (i < 2) expect(g.overstockPieces).toEqual([]);
      });
      expect(g.phase).toBe('cardDeal');
      expect(g.turnOrder[g.activePlayerIndex]).toBe(order[3]);
      expect(g.overstockPieces.length).toBe(3);
      for (let i = 0; i < 3; i++) g = expectOk(applyAction(g, legalActions(g, order[3]!)[0]!));
      expect(['placePiece', 'roll']).toContain(g.phase);
      expect(g.activePlayerIndex).toBe(0);
      expect(g.cardDeal).toBeUndefined();
      for (const p of order.slice(0, 3)) expect(g.players[p]!.hand.length).toBe(5);
      // The discard pile differs only in the order of the three discards.
      finals.push(JSON.stringify({ ...g, cardDiscard: [...g.cardDiscard].sort() }));
    }
    expect(new Set(finals).size).toBe(1);
  });
});
