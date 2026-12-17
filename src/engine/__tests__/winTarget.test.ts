// The rules that depend on the number of players (RULES_CHANGES.md #66): with 5 or 6 players 3
// Tesseracts win the game (4 with 2 to 4 players) and the Belt Weaver Bonus Tesseract is not used.
// The Investor and Factory Empire are used at every count. Checked at the end of a turn, after a move,
// and at the round end in both procedures.

import { afterEach, describe, expect, it } from 'vitest';
import { createGame } from '../rules/setup';
import { applyAction, legalActions } from '../reducer';
import {
  BONUS_KINDS, BONUS_TESSERACTS_NOT_USED, PLAYER_COUNTS, ROUND_END_PROCEDURE, TESSERACTS_TO_WIN, bonusInPlay, tesseractsToWin,
  type PlayerCount,
} from '../config';
import type { Action } from '../actions';
import type { Belt, BoardPiece, GameState, Material, PlayerId } from '../state';
import { postActionChecks, recomputeBonuses, tesseractCount } from '../rules/scoring';
import { longestBeltChain } from '../rules/beltWeaver';
import { withRoundEndRecord } from '../rules/roundEndTogether';
import { expectOk } from './helpers';

const TOGETHER = ROUND_END_PROCEDURE.together;
afterEach(() => { ROUND_END_PROCEDURE.together = TOGETHER; });

const inv = (tesseract = 0, plate = 0): Record<Material, number> => ({ ore: 0, plate, sphere: 0, tesseract });
const END: Action = { type: 'END_ACTIONS' };

/** Drives the setup claims (first legal choice each time): the game's first turn, any player count. */
function afterSetup(seed: number, pc: PlayerCount): GameState {
  let s = createGame(seed, pc);
  while (s.phase === 'setupClaimPF' || s.phase === 'setupClaimPP') {
    s = expectOk(applyAction(s, legalActions(s, s.turnOrder[s.activePlayerIndex]!)[0]!));
  }
  return s;
}

/** The active player's state after placing a piece and rolling all ones (the actions step, nothing pending). */
function actions(pc: PlayerCount, seed = 3): GameState {
  let s = afterSetup(seed, pc);
  s = expectOk(applyAction(s, legalActions(s, s.turnOrder[s.activePlayerIndex]!).find(a => a.type === 'PLACE_PIECE')!));
  return expectOk(applyAction(s, { type: 'ROLL_DICE', rolls: Array.from({ length: s.mineCount }, () => 1) }));
}

const withTess = (s: GameState, who: PlayerId, n: number, plate = 0): GameState =>
  ({ ...s, players: s.players.map(p => (p.id === who ? { ...p, inventory: inv(n, plate) } : p)) });

// ── Belt Weaver fixtures: a straight chain of blanks from a Mine's east exit into a claimed Plate Factory ──

function mk(id: string, type: BoardPiece['type'], q: number, r: number, claims: BoardPiece['claims'] = []): BoardPiece {
  const building = type !== 'blank' && type !== 'mine';
  return {
    id, type, coord: { q, r }, rotation: 0, claims,
    input: building ? { slots: [null], teleporters: [] } : null,
    output: building && type !== 'powerPlant' ? { slots: [null], teleporters: [] } : null,
  };
}

/** Player 0 with a chain of `n` belts (Mine 1 to their Plate Factory), the Investor's and Factory Empire's measures too. */
function bonusBoard(pc: PlayerCount, n: number): GameState {
  const g = createGame(1, pc);
  const blanks = Array.from({ length: n }, (_, i) => mk(`bk${i}`, 'blank', 2 + i, 0));
  const belts: Belt[] = blanks.map(b => ({ id: `belt-${b.id}`, ownerId: 0 as PlayerId, pieceId: b.id, fromPoint: 0, toPoint: 7 }));
  const me = (m: number): BoardPiece['claims'] => [{ ownerId: 0 as PlayerId, controlModule: m }];
  // Six buildings of player 0 far from the chain (Factory Empire), one of them on module 12 (The Investor).
  const empire = Array.from({ length: 6 }, (_, i) => mk(`e${i}`, 'powerPlant', 40 + 2 * i, 20, me(i === 0 ? 12 : 4 + i)));
  return {
    ...g,
    board: [mk('mine-1', 'mine', 0, 0), ...blanks, mk('pf', 'plateFact', 2 + n, 0, me(3)), ...empire],
    belts,
    players: g.players.map(p => ({ ...p, beltsRemaining: 99 })),
  };
}

describe('the tables', () => {
  it('4 Tesseracts win with 2 to 4 players, 3 with 5 or 6; one helper reads them', () => {
    expect(TESSERACTS_TO_WIN).toEqual({ 2: 4, 3: 4, 4: 4, 5: 3, 6: 3 });
    expect(PLAYER_COUNTS.map(tesseractsToWin)).toEqual([4, 4, 4, 3, 3]);
  });

  it('Belt Weaver is not used with 5 or 6 players; The Investor and Factory Empire always are', () => {
    expect(BONUS_TESSERACTS_NOT_USED).toEqual({ 2: [], 3: [], 4: [], 5: ['beltWeaver'], 6: ['beltWeaver'] });
    for (const n of PLAYER_COUNTS) {
      expect(bonusInPlay(n, 'beltWeaver')).toBe(n <= 4);
      expect(bonusInPlay(n, 'investor')).toBe(true);
      expect(bonusInPlay(n, 'factoryEmpire')).toBe(true);
    }
    expect(BONUS_KINDS).toEqual(['investor', 'beltWeaver', 'factoryEmpire']);
  });
});

describe('the Tesseracts to win', () => {
  for (const pc of [5, 6] as const) {
    it(`${pc} players: 3 Tesseracts win after a move of the active player; 2 do not`, () => {
      const s = actions(pc);
      const me = s.turnOrder[s.activePlayerIndex]!;
      expect(postActionChecks(withTess(s, me, 2)).gameOver).toBe(false);
      const won = postActionChecks(withTess(s, me, 3));
      expect(won).toMatchObject({ gameOver: true, gameOverReason: 'tesseracts', winner: me });
      // Not for another player than the active one.
      const other = s.turnOrder.find(id => id !== me)!;
      expect(postActionChecks(withTess(s, other, 3)).gameOver).toBe(false);
    });

    it(`${pc} players: 3 Tesseracts win at the end of the turn of the player who holds them`, () => {
      let s = actions(pc);
      const me = s.turnOrder[s.activePlayerIndex]!;
      // Done with actions and the meeple placed, with the Tesseracts arriving unseen (as through a Teleporter).
      s = expectOk(applyAction(s, END));
      s = expectOk(applyAction(s, legalActions(s, me).find(a => a.type === 'PLACE_MEEPLE')!));
      expect(s.phase).toBe('placeMeeple');
      const two = expectOk(applyAction(withTess(s, me, 2), { type: 'END_TURN' }));
      expect(two.gameOver).toBe(false);
      const three = expectOk(applyAction(withTess(s, me, 3), { type: 'END_TURN' }));
      expect(three).toMatchObject({ gameOver: true, gameOverReason: 'tesseracts', winner: me });
    });

    it(`${pc} players: 2 Tesseracts and one Bonus Tesseract (The Investor) are 3: a win`, () => {
      const s = actions(pc);
      const me = s.turnOrder[s.activePlayerIndex]!;
      const pf = mk('pf-inv', 'plateFact', 30, 30, [{ ownerId: me, controlModule: 10 }]);
      const won = postActionChecks({ ...withTess(s, me, 2), board: [...s.board, pf] });
      expect(tesseractCount(won, me)).toBe(3);
      expect(won.winner).toBe(me);
    });
  }

  it('4 players still need 4: 3 are not enough, 4 win', () => {
    const s = actions(4);
    const me = s.turnOrder[s.activePlayerIndex]!;
    expect(postActionChecks(withTess(s, me, 3)).gameOver).toBe(false);
    expect(postActionChecks(withTess(s, me, 4))).toMatchObject({ gameOver: true, winner: me });
  });

  // The round end: players in round-end order 0, 1, 2, …; player 1 holds the Tesseracts.
  function roundEnd(pc: PlayerCount, tess: number, together: boolean): GameState {
    const g = createGame(1, pc);
    const order = g.players.map(p => p.id);
    const s: GameState = recomputeBonuses({
      ...g,
      board: [g.board.find(p => p.id === 'mine-1')!],
      turnOrder: order,
      activePlayerIndex: 0,
      phase: 'roundEnd',
      round: 3,
      players: g.players.map(p => ({
        ...p, inventory: inv(p.id === 1 ? tess : 0, 1), controlModules: [1, 2, 4, 5, 6, 7, 8],
        freeUpgradesRemaining: 1, freeUpgradePieceId: null, freeActionCredits: 0, freeClaimUsed: false, meepleOnPieceId: null, meepleSlotIndex: null,
      })),
    });
    return together ? withRoundEndRecord(s) : s;
  }

  for (const together of [true, false]) {
    for (const pc of [5, 6] as const) {
      it(`${pc} players, round end ${together ? 'taken together' : 'one at a time'}: 3 Tesseracts win when their holder's turn comes, 2 do not`, () => {
        ROUND_END_PROCEDURE.together = together;
        // Player 0 finishes: the turn (the pointer) passes to player 1, who holds the Tesseracts.
        const won = expectOk(applyAction(roundEnd(pc, 3, together), END));
        expect(won).toMatchObject({ gameOver: true, gameOverReason: 'tesseracts', winner: 1 });
        // With 2, nothing, also after a move of their own.
        let s = expectOk(applyAction(roundEnd(pc, 2, together), END));
        expect(s.gameOver).toBe(false);
        expect(s.turnOrder[s.activePlayerIndex]).toBe(1);
        s = expectOk(applyAction(s, { type: 'EXCHANGE_MATERIALS', give: 'plate' }));
        expect(s.gameOver).toBe(false);
      });
    }

    it(`4 players, round end ${together ? 'taken together' : 'one at a time'}: 3 Tesseracts do not win, 4 do`, () => {
      ROUND_END_PROCEDURE.together = together;
      let s = expectOk(applyAction(roundEnd(4, 3, together), END));
      expect(s.gameOver).toBe(false);
      s = expectOk(applyAction(s, { type: 'EXCHANGE_MATERIALS', give: 'plate' }));
      expect(s.gameOver).toBe(false);
      expect(expectOk(applyAction(roundEnd(4, 4, together), END))).toMatchObject({ gameOver: true, winner: 1 });
    });
  }

  it('5 players, round end taken together: a later player with 3 Tesseracts wins when the pointer reaches them', () => {
    ROUND_END_PROCEDURE.together = true;
    let s = roundEnd(5, 3, true);
    // Player 1 finishes first, in parallel: nothing yet.
    s = expectOk(applyAction(s, { ...END, by: 1 as PlayerId }));
    expect(s.gameOver).toBe(false);
    // Player 0 finishes: the pointer reaches player 1, who wins.
    s = expectOk(applyAction(s, END));
    expect(s).toMatchObject({ gameOver: true, winner: 1 });
  });
});

describe('Belt Weaver with 5 or 6 players', () => {
  it('a chain of 12 belts: nobody holds Belt Weaver with 5 or 6 players, player 0 holds it with 2 to 4', () => {
    for (const pc of PLAYER_COUNTS) {
      const s = recomputeBonuses(bonusBoard(pc, 12));
      expect(longestBeltChain(s, 0), `${pc} players`).toBe(12);
      expect(s.players.some(p => p.bonusTesseracts.beltWeaver), `${pc} players`).toBe(pc <= 4);
      // The Investor and Factory Empire at every count.
      expect(s.players[0]!.bonusTesseracts.investor, `${pc} players`).toBe(true);
      expect(s.players[0]!.bonusTesseracts.factoryEmpire, `${pc} players`).toBe(true);
      expect(tesseractCount(s, 0), `${pc} players`).toBe(pc <= 4 ? 3 : 2);
    }
  });

  it('however long the chain: 30 belts with 6 players give no Bonus Tesseract', () => {
    const s = recomputeBonuses(bonusBoard(6, 30));
    expect(longestBeltChain(s, 0)).toBe(30);
    expect(s.players.every(p => !p.bonusTesseracts.beltWeaver)).toBe(true);
  });

  it('a state loaded with somebody holding it (which no released version made): nobody holds it after the next check, and it never counts', () => {
    const base = bonusBoard(5, 12);
    const loaded: GameState = { ...base, players: base.players.map(p => (p.id === 0 ? { ...p, bonusTesseracts: { investor: false, beltWeaver: true, factoryEmpire: false } } : p)) };
    expect(tesseractCount(loaded, 0)).toBe(0);
    expect(recomputeBonuses(loaded).players[0]!.bonusTesseracts.beltWeaver).toBe(false);
  });

  it('so with 5 or 6 players every win needs at least one Tesseract made: the two Bonus Tesseracts in use are 2 of 3', () => {
    const s = recomputeBonuses(bonusBoard(5, 12));
    expect(BONUS_KINDS.filter(k => bonusInPlay(5, k))).toHaveLength(2);
    expect(tesseractCount(s, 0)).toBe(2);
    expect(tesseractCount(s, 0)).toBeLessThan(tesseractsToWin(5));
  });
});
