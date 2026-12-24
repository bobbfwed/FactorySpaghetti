// No board piece is ever lost or doubled: after every move, the pieces on the board, in the stacks,
// waiting to be placed (Overstock Supplies, a dropped Mine), the Mines not in play yet and the pieces
// Sink Hole removed are exactly the pieces of the setup, each once. Also a second Overstock Supplies
// bought while pieces of the first still wait (RULES_CHANGES.md #71).

import { describe, expect, it } from 'vitest';
import type { Action } from '../actions';
import type { CardType, PlayerCount } from '../config';
import type { GameState, PlayerId } from '../state';
import { applyAction, createGame, legalActions, whoseMove } from '../index';
import { nextIntBelow } from '../rng';
import { botById } from '../../bots/registry';
import type { BotFn } from '../../bots/botInterface';
import { diceStream } from '../../sim/tournament';
import { activeId, bought, ok } from './mineFirstGames';

const ids = (s: GameState): string[] => [
  ...s.board.map(p => p.id), ...s.stacks.flatMap(st => st.pieces.map(p => p.id)), ...s.overstockPieces.map(p => p.id),
  ...s.unplacedMines.map(p => p.id), ...s.pendingMineIds,
];

/** Plays a whole game and checks the pieces after every move; returns the most pieces that waited at once. */
function playChecked(start: GameState, bots: readonly BotFn[], seed: number): number {
  const all = ids(start).sort().join();
  const sunk: string[] = [];
  let s = start;
  let dice = diceStream(seed);
  let most = 0;
  let n = 0;
  for (; n < 12_000 && !s.gameOver; n++) {
    const who = whoseMove(s)!;
    let a: Action = bots[who]!(s, who);
    if (a.type === 'ROLL_DICE') {
      const rolls: number[] = [];
      for (let i = 0; i < s.mineCount; i++) { const [v, d] = nextIntBelow(dice, 6); rolls.push(v + 1); dice = d; }
      a = { type: 'ROLL_DICE', rolls };
    }
    s = ok(s, a);
    if (a.type === 'PLAY_CARD' && a.cardType === 'sinkHole') sunk.push(a.pieceId!);
    const now = [...ids(s), ...sunk].sort().join();
    if (now !== all) throw new Error(`seed ${seed}, move ${n + 1} (${a.type}): the pieces do not add up`);
    most = Math.max(most, s.overstockPieces.length);
  }
  expect(s.gameOver).toBe(true);
  return most;
}

const random = botById('random').fn;
/** Random, but in the actions step it buys Leverage cards for as long as it can (also with pieces waiting). */
const buyer: BotFn = (s, me) => legalActions(s, me).find(a => a.type === 'BUY_CARD') ?? random(s, me);

describe('every piece of the setup is somewhere, once, after every move', () => {
  for (const pc of [2, 3, 4, 5, 6] as const satisfies readonly PlayerCount[]) {
    it(`${pc} players: random games and a game of the level bots`, () => {
      for (const seed of [21, 22, 23, 24]) playChecked(createGame(seed, pc), Array.from({ length: pc }, () => random), seed);
      const levels = ['greedy', 'medium', 'easy'].map(id => botById(id).fn);
      playChecked(createGame(25, pc), Array.from({ length: pc }, (_, i) => levels[i % 3]!), 25);
    }, 180_000);

    it(`${pc} players who buy many Leverage cards, with many Overstock Supplies in the deck`, () => {
      let most = 0;
      for (const seed of [31, 32, 33, 34]) {
        const g = createGame(seed, pc);
        const cardDeck = g.cardDeck.map((c, i): CardType => (i % 2 === 0 ? 'overstockSupplies' : c));
        const rich = { ...g, cardDeck, players: g.players.map(p => ({ ...p, inventory: { ore: 6, plate: 6, sphere: 6, tesseract: 0 } })) };
        most = Math.max(most, playChecked(rich, Array.from({ length: pc }, () => buyer), seed));
      }
      expect(most).toBeGreaterThan(6); // it did happen: several cards' pieces waiting at once
    }, 180_000);
  }
});

describe('a second Overstock Supplies while pieces wait', () => {
  /** Another one bought at once. */
  const again = (s: GameState): GameState => ok({ ...s, cardDeck: ['overstockSupplies', ...s.cardDeck] }, { type: 'BUY_CARD' });
  /** Places everything listed; what went down, in order. */
  function placeAll(s0: GameState): { placed: string[]; end: GameState } {
    let s = s0;
    const placed: string[] = [];
    while (s.overstockPieces.length > 0) {
      const r = applyAction(s, { type: 'END_ACTIONS' });
      expect(r.ok ? 'ok' : r.error.code).toBe('OVERSTOCK_PENDING');
      const a = legalActions(s, activeId(s)).find(x => x.type === 'PLACE_MINE' || x.type === 'PLACE_OVERSTOCK_PIECE')!;
      s = ok(s, a);
      placed.push(s.board.at(-1)!.id);
    }
    return { placed, end: s };
  }

  it('the new pieces wait behind the old ones, all are placed, and then the actions may end', () => {
    const first = bought(20);
    const s = again(ok(first, legalActions(first, activeId(first)).find(a => a.type === 'PLACE_OVERSTOCK_PIECE')!));
    expect(s.overstockPieces.map(p => p.id)).toEqual([...first.overstockPieces.slice(1).map(p => p.id), ...first.stacks[0].pieces.slice(0, 3).map(p => p.id)]);
    const { placed, end } = placeAll(s);
    expect(placed).toEqual(s.overstockPieces.map(p => p.id));
    expect(applyAction(end, { type: 'END_ACTIONS' }).ok).toBe(true);
  });

  it('across the joined list: the pieces of the stack that ran out, the Mine, the pieces from under it', () => {
    const kinds = (s: GameState): string[] => placeAll(s).placed.map(id => (id.startsWith('mine') ? id : id.slice(0, 2)));
    expect(kinds(again(bought(4)))).toEqual(['s0', 's0', 's0', 's0', 'mine-2', 's1', 's1']); // the second draw drops it
    expect(kinds(again(bought(1)))).toEqual(['s0', 'mine-2', 's1', 's1', 's1', 's1', 's1']); // the first draw did
    expect(kinds(again(bought(0)))).toEqual(['mine-2', 's1', 's1', 's1', 's1', 's1', 's1']); // it was waiting already
  });

  it('two Mines in one list: each before its own pieces', () => {
    const s = bought(1);
    const two: GameState = { ...s, stacks: [s.stacks[0], { ...s.stacks[1], pieces: s.stacks[1].pieces.slice(0, 1) }, s.stacks[2]] };
    const kinds = placeAll(again(two)).placed.map(id => (id.startsWith('mine') ? id : id.slice(0, 2)));
    expect(kinds).toEqual(['s0', 'mine-2', 's1', 's1', 's1', 'mine-3', 's2', 's2']);
  });

  it('the stacks run out: what is left is added, a further card adds nothing, and nothing is lost', () => {
    const base = bought(5, 3);
    const s: GameState = { ...base, stacks: [base.stacks[0], { ...base.stacks[1], pieces: base.stacks[1].pieces.slice(0, 1) }, { ...base.stacks[2], pieces: [] }], unplacedMines: [], mineCount: 3 };
    const more = again(s);
    expect(more.overstockPieces).toHaveLength(4);
    expect(again(more).overstockPieces).toEqual(more.overstockPieces);
    expect(placeAll(again(more)).placed).toHaveLength(4);
  });

  it('other cards and a Mine bought while pieces wait leave them as they are', () => {
    const s0 = bought(20);
    const me: PlayerId = activeId(s0);
    const s: GameState = { ...s0, cardsPlayedThisTurn: 0, players: s0.players.map(p => (p.id === me ? { ...p, hand: ['scoutingDrone', 'sinkHole'] as CardType[] } : p)) };
    const all = ids(s).sort();
    const next = (pred: (a: Action) => boolean): GameState => ok(s, legalActions(s, me).find(pred)!);
    const mineCard = ok({ ...s, cardDeck: ['mineInspection', ...s.cardDeck] }, { type: 'BUY_CARD' });
    const flare = ok({ ...s, cardDeck: ['solarFlare', ...s.cardDeck] }, { type: 'BUY_CARD' });
    const drone = next(a => a.type === 'PLAY_CARD' && a.cardType === 'scoutingDrone');
    const mine = next(a => a.type === 'BUY_MINE');
    for (const g of [mineCard, flare, drone, mine]) {
      expect(g.overstockPieces).toEqual(s.overstockPieces);
      expect(ids(g).sort()).toEqual(all);
    }
    const hole = legalActions(s, me).find(a => a.type === 'PLAY_CARD' && a.cardType === 'sinkHole') as Extract<Action, { type: 'PLAY_CARD' }>;
    const sunk = ok(s, hole);
    expect(sunk.overstockPieces).toEqual(s.overstockPieces);
    expect([...ids(sunk), hole.pieceId!].sort()).toEqual(all);
  });
});
