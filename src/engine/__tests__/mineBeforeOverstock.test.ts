// A Mine that has dropped is placed before any Overstock Supplies piece from the stack it lay on, by
// the player placing those pieces (RULES_CHANGES.md #70), in the actions step and between the rounds.

import { describe, expect, it } from 'vitest';
import type { Action } from '../actions';
import type { GameState } from '../state';
import { applyAction, coveredByWaitingMine, createGame, legalActions, mineBeforeOverstock, whoseMove } from '../index';
import { nextIntBelow } from '../rng';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { diceStream } from '../../sim/tournament';
import { HAND_OUT, REPORTED, activeId, bought, droneWaiting, handOut, ok, reportedAfter } from './mineFirstGames';
import { freeAdjacentCoord } from './helpers';

const PLACEMENTS = new Set<Action['type']>(['PLACE_PIECE', 'PLACE_MINE', 'PLACE_OVERSTOCK_PIECE']);
const placements = (s: GameState): Action[] => legalActions(s, activeId(s)).filter(a => PLACEMENTS.has(a.type));
/** The one kind of placement listed now. */
function kind(s: GameState): Action['type'] | null {
  const kinds = [...new Set(placements(s).map(a => a.type))];
  expect(kinds.length).toBeLessThanOrEqual(1);
  return kinds[0] ?? null;
}
const place = (s: GameState): GameState => ok(s, placements(s)[0]!);
const code = (s: GameState, a: Action): string => { const r = applyAction(s, a); return r.ok ? 'ok' : r.error.code; };
/** Places what is listed until no Overstock piece of this player is left; returns the kinds and the end. */
function placeAll(s0: GameState): { kinds: string[]; end: GameState } {
  let s = s0;
  const who = activeId(s0);
  const kinds: string[] = [];
  while (s.overstockPieces.length > 0 && activeId(s) === who && (s.phase === 'actions' || s.phase === 'cardDeal')) {
    kinds.push(kind(s) === 'PLACE_MINE' ? 'mine' : s.overstockPieces[0]!.id.slice(0, 2));
    s = place(s);
  }
  return { kinds, end: s };
}

describe('the reported game', () => {
  it('after the hand-out the first of the two players must place Mine 2 before the pieces', () => {
    const s = reportedAfter(HAND_OUT);
    expect(s.phase).toBe('cardDeal');
    expect(s.pendingMineIds).toEqual(['mine-2']);
    expect(s.overstockPieces.every(p => p.id.startsWith('s1-'))).toBe(true);
    expect(activeId(s)).toBe(2);
    expect(mineBeforeOverstock(s)).toBe(true);
    expect(legalActions(s, 2).every(a => a.type === 'PLACE_MINE')).toBe(true);
    // The move played then is refused, and changes nothing.
    expect(REPORTED.moves[HAND_OUT]!.type).toBe('PLACE_OVERSTOCK_PIECE');
    expect(code(s, REPORTED.moves[HAND_OUT]!)).toBe('PENDING_MINE');

    const mined = ok(s, REPORTED.moves[187]!); // the Mine where it was placed in the end
    expect(mined).toMatchObject({ phase: 'cardDeal', mineCount: 2, pendingMineIds: [], activePlayerIndex: s.activePlayerIndex });
    expect(mined.overstockPieces).toEqual(s.overstockPieces);
    expect(mined.placementUndo).toBeUndefined();
    // Then the pieces where they were placed: three of the first player's, three of the second's.
    let g = mined;
    for (const m of REPORTED.moves.slice(HAND_OUT, 187)) g = ok(g, m);
    // The next turn starts with an ordinary place-a-piece step, and the roll has two dice.
    expect(g).toMatchObject({ phase: 'placePiece', activePlayerIndex: 0, pendingMineIds: [], mineCount: 2 });
    expect(kind(g)).toBe('PLACE_PIECE');
    g = place(g);
    expect(code(g, { type: 'ROLL_DICE', rolls: [3] })).toBe('WRONG_DICE_COUNT');
    expect(code(g, { type: 'ROLL_DICE', rolls: [3, 4] })).toBe('ok');
  });
});

for (const mine of [2, 3] as const) {
  const [upper, under] = mine === 2 ? ['s0', 's1'] : ['s1', 's2'];
  describe(`Mine ${mine}`, () => {
    for (const [where, make] of [
      ['a free Overstock Supplies between the rounds', (left: number): GameState => handOut(left, ['overstockSupplies', 'sinkHole', 'sinkHole'], mine)],
      ['Overstock Supplies bought in the actions step', (left: number): GameState => bought(left, mine)],
    ] as const) {
      it(`${where}: a waiting Mine first, then the three pieces`, () => {
        const s = make(0);
        const { kinds, end } = placeAll(s);
        expect(kinds).toEqual(['mine', under, under, under]);
        expect(end.mineCount).toBe(mine);
        expect(end.pendingMineIds).toEqual([]);
        expect(end.phase).toBe(s.phase === 'actions' ? 'actions' : 'placePiece');
      });

      it(`${where}: the draw empties the stack: its pieces, the Mine that dropped, the pieces under it`, () => {
        expect(placeAll(make(1)).kinds).toEqual([upper, 'mine', under, under]);
        expect(placeAll(make(2)).kinds).toEqual([upper, upper, 'mine', under]);
      });

      it(`${where}: the pieces empty the stack exactly: the Mine waits`, () => {
        const s = make(3);
        const { kinds, end } = placeAll(s);
        expect(kinds).toEqual([upper, upper, upper]);
        expect(end.pendingMineIds).toEqual([`mine-${mine}`]);
        expect(end.mineCount).toBe(mine - 1);
      });

      it(`${where}: more pieces than three on the stack: no Mine is involved`, () => {
        const { kinds, end } = placeAll(make(4));
        expect(kinds).toEqual([upper, upper, upper]);
        expect(end.pendingMineIds).toEqual([]);
      });
    }

    it('the pieces of the first player empty the stack exactly: the next player with Overstock Supplies places the Mine', () => {
      const first = placeAll(handOut(3, ['overstockSupplies', 'sinkHole', 'overstockSupplies'], mine));
      expect(first.kinds).toEqual([upper, upper, upper]);
      expect(first.end.phase).toBe('cardDeal');
      expect(activeId(first.end)).toBe(1);
      expect(placeAll(first.end).kinds).toEqual(['mine', under, under, under]);
    });

    it('two free Overstock Supplies: the first places the waiting Mine, the second only pieces', () => {
      const first = placeAll(handOut(0, ['overstockSupplies', 'overstockSupplies', 'sinkHole'], mine));
      expect(first.kinds).toEqual(['mine', under, under, under]);
      expect(activeId(first.end)).toBe(0);
      const second = placeAll(first.end);
      expect(second.kinds).toEqual([under, under, under]);
      expect(second.end.phase).toBe('placePiece');
      expect(kind(second.end)).toBe('PLACE_PIECE');
    });
  });
}

describe('in the actions step', () => {
  it('nothing else about the step changes, and Done with actions waits for the Mine and the pieces', () => {
    const s = bought(0);
    expect(legalActions(s, activeId(s)).some(a => a.type === 'END_ACTIONS')).toBe(false);
    expect(code(s, { type: 'END_ACTIONS' })).toBe('OVERSTOCK_PENDING');
    const mine = placements(s)[0]!;
    const after = ok(s, mine);
    // Only what the Mine itself changes is different.
    const changed = (Object.keys(after) as Array<keyof GameState>).filter(k => JSON.stringify(after[k]) !== JSON.stringify(s[k]));
    expect(changed.sort()).toEqual(['board', 'mineCount', 'pendingMineIds']);
    expect([after.mineCount, after.pendingMineIds]).toEqual([2, []]);
    // Taking a piece back (#69) belongs to the place-a-piece step only.
    expect(code(after, { type: 'UNDO_PLACE_PIECE' })).not.toBe('ok');
    const { end } = placeAll(after);
    expect(legalActions(end, activeId(end)).some(a => a.type === 'END_ACTIONS' || a.type === 'BUY_MINE')).toBe(true);
    expect(code(end, { type: 'END_ACTIONS' })).toBe('ok');
  });

  it('a waiting Mine that no Overstock piece lies under is still placed only in the place-a-piece step', () => {
    const s = place(bought(3)); // Mine 2 has dropped; two pieces of stack 1 are left to place
    expect(s.pendingMineIds).toEqual(['mine-2']);
    const mine: Action = { type: 'PLACE_MINE', coord: { q: 30, r: 0 }, rotation: 0 };
    expect(code(s, mine)).toBe('WRONG_PHASE');
    expect(code(placeAll(s).end, mine)).toBe('WRONG_PHASE');
  });

  it('a bought Mine is not affected', () => {
    const s = bought(4);
    const buy = legalActions(s, activeId(s)).find(a => a.type === 'BUY_MINE')!;
    const after = ok(s, buy);
    expect(after.mineCount).toBe(2);
    expect(kind(after)).toBe('PLACE_OVERSTOCK_PIECE');
  });
});

describe('Scouting Drone while a dropped Mine waits', () => {
  type Drone = Extract<Action, { type: 'PLAY_CARD' }>;
  const drones = (s: GameState): Drone[] => legalActions(s, activeId(s)).filter((a): a is Drone => a.type === 'PLAY_CARD' && a.cardType === 'scoutingDrone');

  for (const phase of ['placePiece', 'roll', 'actions', 'placeMeeple'] as const) {
    it(`${phase}: nothing from under the Mine, another open stack stays available, and all of it once the Mine is placed`, () => {
      const covered = droneWaiting(phase);
      expect(coveredByWaitingMine(covered, 1)).toBe(true);
      expect(drones(covered)).toEqual([]);
      const onto = freeAdjacentCoord(covered);
      const fromUnder: Action = { type: 'PLAY_CARD', cardType: 'scoutingDrone', stackIndex: 1, pieceIndex: 0, coord: onto, rotation: 0 };
      expect(code(covered, fromUnder)).toBe('PENDING_MINE');
      expect(covered.players[activeId(covered)]!.hand).toEqual(['scoutingDrone']);

      // Mine 3 waits on stack 3; stack 1 still holds pieces.
      const other = droneWaiting(phase, 3);
      expect(new Set(drones(other).map(a => a.stackIndex))).toEqual(new Set([0]));
      expect(code(other, { ...fromUnder, stackIndex: 2 })).toBe('PENDING_MINE');
      const taken = ok(other, drones(other)[0]!);
      expect(taken.board.at(-1)!.id.startsWith('s0-')).toBe(true);
      expect(taken.pendingMineIds).toEqual(['mine-3']);
      expect(taken.players[activeId(taken)]!.hand).toEqual([]);

      const placed: GameState = { ...covered, pendingMineIds: [], mineCount: 2, board: [...covered.board, { id: 'mine-2', type: 'mine', coord: { q: 20, r: 0 }, rotation: 0, claims: [], input: null, output: { slots: [null], teleporters: [] } }] };
      expect(new Set(drones(placed).map(a => a.stackIndex))).toEqual(new Set([1]));
      expect(code(placed, fromUnder)).toBe('ok');
    });
  }

  it('in play: the last piece of stack 1 placed, the Drone waits; the Mine placed in the next step, it can be played again', () => {
    let at = 1;
    while (reportedAfter(at + 1).pendingMineIds.length === 0) at++;
    const holding = (s: GameState): GameState => ({ ...s, cardsPlayedThisTurn: 0, players: s.players.map(p => ({ ...p, hand: ['scoutingDrone' as const] })) });
    const before = holding(reportedAfter(at));
    const dropped = ok(before, REPORTED.moves[at]!);
    expect(dropped.phase).toBe('roll');
    // Going back is still offered: the pieces under the Mine were never shown.
    expect(legalActions(dropped, activeId(dropped)).map(a => a.type)).toEqual(['UNDO_PLACE_PIECE']);
    const next: GameState = { ...dropped, phase: 'placePiece', drawnStackIndex: null };
    expect(drones(next)).toEqual([]);
    const mined = ok(next, placements(next)[0]!);
    expect(mined.phase).toBe('roll');
    expect(new Set(drones(mined).map(a => a.stackIndex))).toEqual(new Set([1]));
  });

  it('with Overstock Supplies pieces waiting: the Mine, then the Drone or the pieces', () => {
    const s0 = bought(0);
    const s: GameState = { ...s0, cardsPlayedThisTurn: 0, players: s0.players.map(p => ({ ...p, hand: ['scoutingDrone' as const] })) };
    expect(drones(s)).toEqual([]);
    expect(drones(place(s)).length).toBeGreaterThan(0);
  });
});

it('whole games of random moves: never a piece before the Mine it lies under, and every game ends', () => {
  let before = 0;
  for (const [seed, players] of [[1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 2], [7, 3], [8, 2], [9, 2], [10, 3]] as const) {
    let s = createGame(seed, players);
    let dice = diceStream(seed);
    for (let n = 0; n < 12_000 && !s.gameOver; n++) {
      const who = whoseMove(s)!;
      let a = randomBot(s, who);
      if (a.type === 'ROLL_DICE') {
        const rolls: number[] = [];
        for (let i = 0; i < s.mineCount; i++) { const [v, d] = nextIntBelow(dice, 6); rolls.push(v + 1); dice = d; }
        a = { type: 'ROLL_DICE', rolls };
      }
      if (a.type === 'PLACE_OVERSTOCK_PIECE') expect(s.pendingMineIds).not.toContain(`mine-${Number(s.overstockPieces[0]!.id[1]) + 1}`);
      if (a.type === 'PLAY_CARD' && a.cardType === 'scoutingDrone') expect(coveredByWaitingMine(s, a.stackIndex!)).toBe(false);
      if (a.type === 'PLACE_MINE' && s.phase !== 'placePiece') before++;
      s = ok(s, a);
    }
    expect(s.gameOver).toBe(true);
  }
  expect(before).toBeGreaterThan(0);
}, 120_000);

it('both Mines waiting: the pieces under Mine 3 wait for both, in order', () => {
  const s0 = handOut(0, ['overstockSupplies', 'sinkHole', 'sinkHole']);
  const s: GameState = {
    ...s0, unplacedMines: [], pendingMineIds: ['mine-2', 'mine-3'],
    stacks: [s0.stacks[0], { ...s0.stacks[1], pieces: [] }, { ...s0.stacks[2], available: true, pieces: s0.stacks[2].pieces.slice(3) }],
    overstockPieces: s0.stacks[2].pieces.slice(0, 3),
  };
  const { kinds, end } = placeAll(s);
  expect(kinds).toEqual(['mine', 'mine', 's2', 's2', 's2']);
  expect(end.mineCount).toBe(3);
  expect(end.board.filter(p => p.type === 'mine').map(p => p.id)).toEqual(['mine-1', 'mine-2', 'mine-3']);
});
