// The round end taken together (RULES_CHANGES.md #61, rules/roundEndTogether.ts): hand-made cases,
// one per behaviour. Every player takes their round-end steps at the same time; a claim waits
// for the earlier players who may still claim; a Tesseract is broken down only in turn; Bonus
// Tesseracts and the victory are settled as if the players had gone one after another.
// The equivalence with one-at-a-time play over many games is in roundEndEquivalence.test.ts.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGame } from '../rules/setup';
import { applyAction, legalActions } from '../reducer';
import { ROUND_END_PROCEDURE, INVENTORY_CAP } from '../config';
import type { Action } from '../actions';
import { sameMove } from '../actions';
import type { BoardPiece, GameState, Material, Player, PlayerId } from '../state';
import { recomputeBonuses, tesseractCount } from '../rules/scoring';
import { fillInputsFromAdjacentMines } from '../rules/flow';
import { roundEndStatus, withRoundEndRecord, togetherActive } from '../rules/roundEndTogether';
import { isListedMove } from '../rules/legalActions';
import { completeSetup, expectOk } from './helpers';

// These tests are about the round end taken together: on for each test, whatever the default.
const DEFAULT = ROUND_END_PROCEDURE.together;
beforeEach(() => { ROUND_END_PROCEDURE.together = true; });
afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });

type Inv = Record<Material, number>;
const inv = (ore = 0, plate = 0, sphere = 0, tesseract = 0): Inv => ({ ore, plate, sphere, tesseract });
const code = (s: GameState, a: Action): string | null => { const r = applyAction(s, a); return r.ok ? null : r.error.code; };
const listed = (s: GameState, a: Action, who: PlayerId): boolean => legalActions(s, who).some(l => sameMove(l, a));
const by = <A extends Action>(a: A, p: PlayerId): A => ({ ...a, by: p });
const holder = (s: GameState, k: keyof Player['bonusTesseracts']): PlayerId | null => s.players.find(p => p.bonusTesseracts[k])?.id ?? null;
const END: Action = { type: 'END_ACTIONS' };

/** A building far from the Mine (nothing flows into it), owned by `owner` with `module`, at column q. */
function building(id: string, type: BoardPiece['type'], owner: PlayerId | null, module: number, q: number, output: (Material | null)[] = [null]): BoardPiece {
  const slots = type === 'sphereFact' ? 2 : type === 'tesseractFact' ? 3 : 1;
  return {
    id, type, coord: { q, r: 0 }, rotation: 0,
    claims: owner === null ? [] : [{ ownerId: owner, controlModule: module }],
    input: { slots: Array.from({ length: slots }, () => null), teleporters: [] },
    output: type === 'powerPlant' ? null : { slots: output, teleporters: [] },
  };
}

/** `credits`: the upgrades of a Mine's upgrade point (the seat's meeple is on it, so it may claim), on top of `freeUpgrades`. */
interface Seat { hand?: number[]; inventory?: Inv; freeUpgrades?: number; credits?: number }

/**
 * A round end of `seats.length` players in round-end order 0, 1, 2…, on Mine 1 plus `pieces`, at its
 * start (the record made as the end of the last turn makes it), bonuses worked out.
 */
function roundEnd(pieces: BoardPiece[], seats: Seat[], record = true): GameState {
  const pc = seats.length as 2 | 3 | 4;
  const g = createGame(1, pc);
  const s: GameState = recomputeBonuses({
    ...g,
    board: [g.board.find(p => p.id === 'mine-1')!, ...pieces],
    turnOrder: seats.map((_, i) => i as PlayerId),
    activePlayerIndex: 0,
    phase: 'roundEnd',
    round: 3,
    players: g.players.map((p, i) => ({
      ...p,
      controlModules: seats[i]!.hand ?? [1, 2, 4, 5, 6, 7, 8],
      inventory: seats[i]!.inventory ?? inv(),
      freeUpgradesRemaining: (seats[i]!.freeUpgrades ?? 1) + (seats[i]!.credits ?? 0),
      freeUpgradePieceId: null,
      freeActionCredits: 0,
      freeClaimUsed: !seats[i]!.credits,
      meepleOnPieceId: seats[i]!.credits ? 'mine-1' : null,
      meepleSlotIndex: seats[i]!.credits ? 1 : null,
    })),
  });
  return record ? withRoundEndRecord(s) : s;
}

/** Applies the moves in order, each must be accepted. */
function play(s: GameState, ...moves: Action[]): GameState {
  return moves.reduce((acc, m) => expectOk(applyAction(acc, m)), s);
}

describe('the round end taken together: who may act', () => {
  const seats: Seat[] = [{}, {}, {}];
  const pieces = [building('a', 'plateFact', 0, 3, 50), building('b', 'plateFact', 1, 3, 53), building('c', 'plateFact', 2, 3, 56)];

  it('every player who has not finished has their own moves, each naming them; the pointer is the first player', () => {
    const s = roundEnd(pieces, seats);
    expect(togetherActive(s)).toBe(true);
    expect(s.roundEnd).toEqual({ done: [], base: expect.any(Array) });
    for (const p of [0, 1, 2] as PlayerId[]) {
      const list = legalActions(s, p);
      expect(list.length).toBeGreaterThan(1);
      expect(list.every(a => 'by' in a && (a as { by?: PlayerId }).by === p)).toBe(true);
      for (const a of list) expect(applyAction(s, a).ok, JSON.stringify(a)).toBe(true);
    }
    expect(roundEndStatus(s)!.pointer).toBe(0);
  });

  it('a move without a player is the pointer player\'s (recorded games keep working)', () => {
    const s = roundEnd(pieces, seats);
    const up: Action = { type: 'UPGRADE_BUILDING', pieceId: 'a', oldModule: 3, newModule: 4, freeCredits: 1 };
    const after = play(s, up);
    expect(after.board.find(p => p.id === 'a')!.claims[0]!.controlModule).toBe(4);
    // The same move for player 1 is refused (not their building), and with `by` it is theirs.
    expect(code(s, by({ ...up, pieceId: 'b' }, 1))).toBeNull();
    expect(code(s, { ...up, pieceId: 'b' })).toBe('CLAIM_NOT_FOUND');
    // The host's check: a move without a player is listed for the pointer player only.
    expect(isListedMove(s, 0, up)).toBe(true);
    expect(isListedMove(s, 1, { ...up, pieceId: 'b' })).toBe(false);
    expect(isListedMove(s, 1, by({ ...up, pieceId: 'b' }, 1))).toBe(true);
    expect(isListedMove(s, 0, by(up, 1))).toBe(false);
  });

  it('a player who has finished has no moves and is refused; the others go on', () => {
    const s = play(roundEnd(pieces, seats), by(END, 1));
    expect(s.phase).toBe('roundEnd');
    expect(s.activePlayerIndex).toBe(0);
    expect(s.roundEnd!.done).toEqual([1]);
    expect(legalActions(s, 1)).toEqual([]);
    expect(code(s, by(END, 1))).toBe('ROUND_END_FINISHED');
    expect(code(s, by({ type: 'UPGRADE_BUILDING', pieceId: 'b', oldModule: 3, newModule: 4, freeCredits: 1 }, 1))).toBe('ROUND_END_FINISHED');
    expect(legalActions(s, 0).length).toBeGreaterThan(0);
    expect(legalActions(s, 2).length).toBeGreaterThan(0);
    // The pointer passes player 1 as soon as player 0 finishes.
    const t = play(s, END);
    expect(t.activePlayerIndex).toBe(2);
    expect(t.roundEnd!.done).toEqual([1, 0]);
  });

  it('outside a round end taken together a move may name only the player the engine acts for', () => {
    ROUND_END_PROCEDURE.together = false;
    const s = roundEnd(pieces, seats, false);
    expect(legalActions(s, 1)).toEqual([]);
    expect(legalActions(s, 0).some(a => 'by' in a)).toBe(false);
    expect(code(s, by(END, 1))).toBe('NOT_YOUR_TURN');
    expect(code(s, by(END, 0))).toBeNull();
    expect(roundEndStatus(s)).toBeNull();
  });
});

describe('claims wait in round-end order', () => {
  // All three have their meeple on an upgrade point (1 + 2 upgrades): each may claim the unclaimed
  // Plate Factory u with module 1 (cost 1) — the first to claim takes it.
  const pieces = [building('u', 'plateFact', null, 0, 60), building('v', 'plateFact', null, 0, 63),
    building('a', 'plateFact', 0, 3, 50), building('b', 'plateFact', 1, 3, 53), building('c', 'plateFact', 2, 3, 56)];
  const seats: Seat[] = [{ credits: 2 }, { credits: 2 }, { credits: 2 }];
  const claim = (p: PlayerId, pieceId = 'u'): Action => by({ type: 'CLAIM_BUILDING', pieceId, controlModule: 1, fromFreeClaim: true }, p);

  it('a later player\'s claim is neither listed nor accepted while an earlier one may still claim', () => {
    const s = roundEnd(pieces, seats);
    expect(listed(s, claim(0), 0)).toBe(true);
    expect(listed(s, claim(1), 1)).toBe(false);
    expect(code(s, claim(1))).toBe('CLAIM_WAITS');
    expect(code(s, claim(2))).toBe('CLAIM_WAITS');
    expect(roundEndStatus(s)!.players.map(p => p.claimWaitsFor)).toEqual([null, 0, 0]);
    // Their other moves are available all the time, including finishing without claiming.
    expect(listed(s, by({ type: 'UPGRADE_BUILDING', pieceId: 'b', oldModule: 3, newModule: 4, freeCredits: 1 }, 1), 1)).toBe(true);
    expect(listed(s, by(END, 1), 1)).toBe(true);
  });

  it('becomes available when the earlier player claims', () => {
    const s = play(roundEnd(pieces, seats), claim(0));
    expect(listed(s, claim(1), 1)).toBe(false); // u is player 0's now
    expect(listed(s, claim(1, 'v'), 1)).toBe(true);
    expect(code(s, claim(2, 'v'))).toBe('CLAIM_WAITS'); // player 1 may still claim
  });

  it('becomes available when the earlier player has spent all their upgrades, not before', () => {
    const spend = (from: number, to: number): Action => by({ type: 'UPGRADE_BUILDING', pieceId: 'a', oldModule: from, newModule: to, freeCredits: to - from } as Action, 0);
    const some = play(roundEnd(pieces, seats), spend(3, 5));
    expect(some.players[0]!.freeUpgradesRemaining).toBe(1);
    expect(listed(some, claim(0), 0)).toBe(true);
    expect(code(some, claim(1))).toBe('CLAIM_WAITS');
    const s = play(some, spend(5, 6));
    expect(s.players[0]!.freeUpgradesRemaining).toBe(0);
    expect(listed(s, claim(1), 1)).toBe(true);
    expect(code(s, claim(1))).toBeNull();
  });

  it('becomes available when the earlier player finishes', () => {
    const s = play(roundEnd(pieces, seats), END);
    expect(s.activePlayerIndex).toBe(1);
    expect(code(s, claim(1))).toBeNull();
    // Player 2 waits for player 1 now, then claims what is left.
    expect(code(s, claim(2))).toBe('CLAIM_WAITS');
    const t = play(s, claim(1));
    expect(code(t, claim(2, 'v'))).toBeNull();
    expect(code(t, claim(2, 'u'))).toBe('ALREADY_CLAIMED');
  });
});

describe('Bonus Tesseracts are settled in turn order', () => {
  // The Investor: highest Control Module in play, at least 10. Player 0 holds it with a 10;
  // player 2 has a 9 and two free upgrades with an 11 in hand.
  const pieces = [building('a', 'plateFact', 0, 10, 50), building('b', 'plateFact', 1, 3, 53), building('c', 'plateFact', 2, 9, 56)];
  const seats = (t0 = 0): Seat[] => [{ inventory: inv(0, 1, 0, t0) }, {}, { hand: [1, 2, 11], freeUpgrades: 2 }];
  const up2: Action = by({ type: 'UPGRADE_BUILDING', pieceId: 'c', oldModule: 9, newModule: 11, freeCredits: 2 } as Action, 2);

  it('a later player\'s upgrade does not take the Investor before the earlier players have finished, and does afterwards', () => {
    let s = roundEnd(pieces, seats());
    expect(holder(s, 'investor')).toBe(0);
    s = play(s, up2);
    expect(holder(s, 'investor')).toBe(0);
    expect(roundEndStatus(s)!.players[2]).toMatchObject({ countsNow: false, changesWaiting: true });
    s = play(s, END); // player 0 finishes: the pointer is on player 1
    expect(holder(s, 'investor')).toBe(0);
    s = play(s, END); // player 1 finishes: the pointer reaches player 2, whose 11 now counts
    expect(s.activePlayerIndex).toBe(2);
    expect(holder(s, 'investor')).toBe(2);
    expect(roundEndStatus(s)!.players[2]).toMatchObject({ countsNow: true, changesWaiting: false });
  });

  it('an earlier player wins with a bonus that a later player has already out-upgraded', () => {
    // Player 0: 3 Tesseracts and the Investor. Player 2 upgrades past them first; player 0's next
    // move still wins, as it would have one at a time (player 2 had not played yet).
    const s = play(roundEnd(pieces, seats(3)), up2);
    expect(s.gameOver).toBe(false);
    const won = play(s, { type: 'EXCHANGE_MATERIALS', give: 'plate' });
    expect(won.gameOver).toBe(true);
    expect(won.winner).toBe(0);
    expect(won.gameOverReason).toBe('tesseracts');
    expect(won.roundEnd).toBeUndefined();
  });

  it('a tie between an earlier and a later player stays with the earlier one, as one at a time', () => {
    // Player 2 reaches 10 as well: on a tie the holder keeps it.
    const tie: Action = by({ type: 'UPGRADE_BUILDING', pieceId: 'c', oldModule: 9, newModule: 10, freeCredits: 1 } as Action, 2);
    let s = roundEnd(pieces, [{}, {}, { hand: [1, 2, 10], freeUpgrades: 1 }]);
    s = play(s, tie, END, END);
    expect(s.activePlayerIndex).toBe(2);
    expect(holder(s, 'investor')).toBe(0);
  });
});

describe('the Tesseract victory is settled in turn order', () => {
  const pieces = [building('a', 'plateFact', 0, 3, 50), building('b', 'plateFact', 1, 3, 53), building('c', 'plateFact', 2, 3, 56)];

  it('a later player with 4 Tesseracts wins only when the pointer reaches them', () => {
    let s = roundEnd(pieces, [{ inventory: inv(0, 1) }, { inventory: inv(0, 1) }, { inventory: inv(0, 1, 0, 4) }]);
    s = play(s, by({ type: 'EXCHANGE_MATERIALS', give: 'plate' }, 2));
    expect(s.gameOver).toBe(false);
    s = play(s, { type: 'EXCHANGE_MATERIALS', give: 'plate' }, END);
    expect(s.gameOver).toBe(false);
    expect(s.activePlayerIndex).toBe(1);
    s = play(s, END);
    expect(s.gameOver).toBe(true);
    expect(s.winner).toBe(2);
  });

  it('a player who finished early wins when the pointer reaches them', () => {
    let s = roundEnd(pieces, [{}, { inventory: inv(0, 0, 0, 4) }, {}]);
    s = play(s, by(END, 1));
    expect(s.gameOver).toBe(false);
    s = play(s, END);
    expect(s.gameOver).toBe(true);
    expect(s.winner).toBe(1);
  });

  it('the first player is not checked before their first move, as one at a time (only after a move of their own)', () => {
    // Player 0 starts the round end with 4 Tesseracts. Another player's move does not end the game;
    // a move of player 0's own does.
    const s = play(roundEnd(pieces, [{ inventory: inv(0, 1, 0, 4) }, {}, {}]), by(END, 2));
    expect(s.gameOver).toBe(false);
    const own = play(s, { type: 'EXCHANGE_MATERIALS', give: 'plate' });
    expect(own.winner).toBe(0);
    // Finishing straight away passes the turn without the check, as one at a time.
    const passed = play(s, END);
    expect(passed.gameOver).toBe(false);
    expect(passed.activePlayerIndex).toBe(1);
    ROUND_END_PROCEDURE.together = false;
    const oneAtATime = play(roundEnd(pieces, [{ inventory: inv(0, 1, 0, 4) }, {}, {}], false), END);
    expect(oneAtATime.gameOver).toBe(false);
  });

  it('a Tesseract is broken down only by the pointer player, so a waiting count never falls', () => {
    const s = roundEnd(pieces, [{}, { inventory: inv(0, 0, 0, 2) }, {}]);
    const x: Action = by({ type: 'EXCHANGE_MATERIALS', give: 'tesseract' }, 1);
    expect(listed(s, x, 1)).toBe(false);
    expect(code(s, x)).toBe('TESSERACT_WAITS');
    expect(roundEndStatus(s)!.players[1]!.tesseractWaits).toBe(true);
    // Only a player who holds a Tesseract is shown as waiting with one.
    expect(roundEndStatus(s)!.players[2]!.tesseractWaits).toBe(false);
    const t = play(s, END);
    expect(listed(t, x, 1)).toBe(true);
    expect(code(t, x)).toBeNull();
  });

  it('a finished player\'s own flow is made when the pointer passes them, as their Done does one at a time', () => {
    // Player 1 is at the Plate cap with a Plate stuck in the output of a building carrying their
    // output teleporter. They break a Plate down (room again) and finish while player 0 is still
    // playing: the Plate drains to them only when the pointer passes them.
    const tf: BoardPiece = { ...building('t', 'plateFact', 1, 3, 53, ['plate']), output: { slots: ['plate'], teleporters: [1] } };
    const pieces = [building('a', 'plateFact', 0, 3, 50), tf, building('c', 'plateFact', 2, 3, 56)];
    const seats: Seat[] = [{}, { inventory: inv(0, INVENTORY_CAP) }, {}];
    let s = roundEnd(pieces, seats);
    expect(s.board.find(p => p.id === 't')!.output!.slots).toEqual(['plate']);
    s = play(s, by({ type: 'EXCHANGE_MATERIALS', give: 'plate' }, 1), by(END, 1));
    expect(s.board.find(p => p.id === 't')!.output!.slots).toEqual(['plate']);
    s = play(s, END);
    expect(s.activePlayerIndex).toBe(2);
    expect(s.board.find(p => p.id === 't')!.output!.slots).toEqual([null]);
    expect(s.players[1]!.inventory.plate).toBe(INVENTORY_CAP);
    ROUND_END_PROCEDURE.together = false;
    const seq = play(roundEnd(pieces, seats, false), END, { type: 'EXCHANGE_MATERIALS', give: 'plate' }, END);
    expect(seq.board).toEqual(s.board);
    expect(seq.players.map(p => p.inventory)).toEqual(s.players.map(p => p.inventory));
  });
});
describe('the board: each player\'s moves touch only their own part', () => {
  it('at the start the parts of the players after the first are settled; the first player\'s waits for their own Done, as one at a time', () => {
    // Each of players 0 and 1 has a Plate in the output of a building with their own output teleporter
    // and room in their inventory (as after a card lowered it): the flow would drain it.
    const out = (id: string, owner: PlayerId, q: number): BoardPiece =>
      ({ ...building(id, 'plateFact', owner, 3, q, ['plate']), output: { slots: ['plate'], teleporters: [owner] } });
    const pieces = [out('a', 0, 50), out('b', 1, 53), building('c', 'plateFact', 2, 3, 56)];
    const seats: Seat[] = [{}, {}, {}];
    const s = roundEnd(pieces, seats);
    expect(s.players[0]!.inventory.plate).toBe(0);
    expect(s.players[1]!.inventory.plate).toBe(1);
    // One at a time: player 0's Done drains both; player 1 acts only after it.
    ROUND_END_PROCEDURE.together = false;
    const seq = play(roundEnd(pieces, seats, false), END);
    expect(seq.players.map(p => p.inventory.plate)).toEqual([1, 1, 0]);
    ROUND_END_PROCEDURE.together = true;
    const tog = play(s, END);
    expect(tog.players.map(p => p.inventory.plate)).toEqual([1, 1, 0]);
    expect(tog.board).toEqual(seq.board);
  });

  it('running the meeple building refills only the operator\'s own inputs from the Mine', () => {
    // A real start position in which Mine 1 feeds buildings of two players directly: the operator's
    // Plate Factory runs; another player's Mine-fed input is empty (as if they had just run it in
    // parallel): only the operator's input is refilled. One at a time the whole board is refilled.
    let found: { s: GameState; op: BoardPiece; other: BoardPiece } | null = null;
    for (let seed = 1; seed <= 60 && !found; seed++) {
      const g = completeSetup(seed, 3);
      const emptied: GameState = { ...g, board: g.board.map(p => (p.input ? { ...p, input: { ...p.input, slots: p.input.slots.map(() => null) } } : p)) };
      const filled = fillInputsFromAdjacentMines(emptied);
      const fed = filled.board.filter((p, i) => JSON.stringify(p.input) !== JSON.stringify(emptied.board[i]!.input));
      const op = fed.find(p => p.type === 'plateFact' && p.claims[0]!.ownerId === g.turnOrder[0]);
      const other = fed.find(p => p.claims[0]!.ownerId !== g.turnOrder[0]);
      if (op && other) {
        const me = op.claims[0]!.ownerId;
        const s: GameState = {
          ...filled,
          board: filled.board.map(p => (p.id === other.id ? emptied.board.find(e => e.id === p.id)! : p)),
          phase: 'roundEnd', activePlayerIndex: 0,
          players: filled.players.map(p => (p.id === me ? { ...p, meepleOnPieceId: op.id, meepleSlotIndex: null, powerTokens: 5 } : p)),
        };
        found = { s, op, other };
      }
    }
    expect(found).not.toBeNull();
    const { s, op, other } = found!;
    const run: Action = { type: 'OPERATE_BUILDING', pieceId: op.id };
    const inputOf = (st: GameState, id: string): unknown => st.board.find(p => p.id === id)!.input!.slots;
    const withRecord: GameState = { ...s, roundEnd: { done: [], base: s.players.map(() => ({ investor: 0, empire: 0, chain: 0 })) } };
    const tog = play(withRecord, run);
    expect(inputOf(tog, op.id)).toEqual(['ore']);
    expect(inputOf(tog, other.id)).toEqual(inputOf(s, other.id));
    ROUND_END_PROCEDURE.together = false;
    const seq = play(s, run);
    expect(inputOf(seq, op.id)).toEqual(['ore']);
    expect(inputOf(seq, other.id)).not.toEqual(inputOf(s, other.id));
  });
  it('the last finish settles the whole board, drops the record and ends the round as one at a time', () => {
    const pieces = [building('a', 'plateFact', 0, 3, 50), building('b', 'plateFact', 1, 3, 53)];
    const seats: Seat[] = [{}, {}];
    const s = play(roundEnd(pieces, seats), by(END, 1), END);
    ROUND_END_PROCEDURE.together = false;
    const seq = play(roundEnd(pieces, seats, false), END, END);
    expect(s.phase).toBe('placePiece');
    expect(s.roundEnd).toBeUndefined();
    expect(s).toEqual(seq);
  });

  it('the last finish ends the game on points when the pieces have run out, as one at a time', () => {
    const pieces = [building('a', 'plateFact', 0, 3, 50), building('b', 'plateFact', 1, 3, 53)];
    const seats: Seat[] = [{ inventory: inv(2) }, { inventory: inv(5) }];
    const empty = (st: GameState): GameState => ({ ...st, stacks: st.stacks.map(k => ({ ...k, pieces: [] })) as unknown as GameState['stacks'], unplacedMines: [], pendingMineIds: [] });
    const s = play(empty(roundEnd(pieces, seats)), by(END, 1), END);
    ROUND_END_PROCEDURE.together = false;
    const seq = play(empty(roundEnd(pieces, seats, false)), END, END);
    expect(s.gameOver).toBe(true);
    expect(s.gameOverReason).toBe('boardExhausted');
    expect(s.winner).toBe(1);
    expect(s).toEqual(seq);
  });
});

describe('a round-end state without the record (an older save, a hand-made state)', () => {
  const pieces = [building('a', 'plateFact', 0, 10, 50), building('b', 'plateFact', 1, 3, 53), building('c', 'plateFact', 2, 9, 56)];
  const seats: Seat[] = [{}, {}, { hand: [1, 2, 11], freeUpgrades: 2 }];

  it('counts the players before the pointer as finished and takes the base measures from the board', () => {
    const s = { ...roundEnd(pieces, seats, false), activePlayerIndex: 1 };
    expect(s.roundEnd).toBeUndefined();
    expect(legalActions(s, 0)).toEqual([]);
    expect(code(s, by(END, 0))).toBe('ROUND_END_FINISHED');
    expect(legalActions(s, 1).length).toBeGreaterThan(0);
    expect(legalActions(s, 2).length).toBeGreaterThan(0);
    const t = play(s, by({ type: 'UPGRADE_BUILDING', pieceId: 'c', oldModule: 9, newModule: 11, freeCredits: 2 } as Action, 2));
    expect(t.roundEnd).toEqual({ done: [0], base: expect.any(Array) });
    expect(t.roundEnd!.base[2]).toEqual({ investor: 9, empire: 1, chain: 0 });
    expect(holder(t, 'investor')).toBe(0);
    const u = play(t, END);
    expect(holder(u, 'investor')).toBe(2);
  });

  it('a recorded one-at-a-time round end without players named replays the same', () => {
    ROUND_END_PROCEDURE.together = false;
    const moves: Action[] = [END, by({ type: 'UPGRADE_BUILDING', pieceId: 'b', oldModule: 3, newModule: 4, freeCredits: 1 } as Action, 1), END, END]
      .map(m => ({ ...m, by: undefined }) as unknown as Action);
    const seq = play(roundEnd(pieces, seats, false), ...moves);
    ROUND_END_PROCEDURE.together = true;
    const tog = play(roundEnd(pieces, seats, false), ...moves);
    expect(tog).toEqual(seq);
    expect(tesseractCount(tog, 0)).toBe(tesseractCount(seq, 0));
  });
});
