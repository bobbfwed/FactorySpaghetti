// Games of 2 to 6 players (RULES_CHANGES.md #64): the 5- and 6-player setup follows the same
// procedure as 2 to 4 players. The stacks and the pool of #67; the setup of 3-player games is
// exactly what it was before 5 and 6 players existed (pinned below by hashes taken on main at
// commit f2d94b0), and the 2- and 4-player setups are pinned again with their new stacks.

import { describe, it, expect } from 'vitest';
import { createGame } from '../rules/setup';
import { applyAction, legalActions } from '../index';
import { hexNeighbours, mineSecondaryCoord } from '../rules/pieces';
import {
  MAX_PLAYERS, MIN_PLAYERS, PIECE_COUNTS, PLAYER_COUNTS, STACK_COMPOSITION, STARTING_PIECES_PER_PLAYER, TOTAL_PIECES,
  isPlayerCount, type PlayerCount, type PieceType,
} from '../config';
import type { GameState, HexCoord, PlayerId } from '../state';

function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** The setup claims made with the first legal choice each time; returns the state and who claimed, in order. */
function setupClaims(s: GameState): { state: GameState; claimers: PlayerId[]; phases: string[] } {
  const claimers: PlayerId[] = [];
  const phases: string[] = [];
  while (s.phase === 'setupClaimPF' || s.phase === 'setupClaimPP') {
    const p = s.turnOrder[s.activePlayerIndex]!;
    claimers.push(p);
    phases.push(s.phase);
    const a = legalActions(s, p)[0]!;
    expect(a.type).toBe('SETUP_CLAIM');
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(r.error.code);
    s = r.state;
  }
  return { state: s, claimers, phases };
}

const stackTotal = (pc: PlayerCount, i: 0 | 1 | 2): number => Object.values(STACK_COMPOSITION[pc][i]).reduce((a, b) => a + b, 0);
const key = (c: HexCoord): string => `${c.q},${c.r}`;

describe('player counts', () => {
  it('are 2 to 6', () => {
    expect([MIN_PLAYERS, MAX_PLAYERS]).toEqual([2, 6]);
    expect(PLAYER_COUNTS).toEqual([2, 3, 4, 5, 6]);
    for (const n of PLAYER_COUNTS) expect(isPlayerCount(n)).toBe(true);
    for (const n of [0, 1, 7, 8, 4.5, '4', null, undefined]) expect(isPlayerCount(n)).toBe(false);
  });

  it('createGame refuses any other count with a clear error', () => {
    for (const n of [0, 1, 7, 3.5]) expect(() => createGame(1, n as PlayerCount)).toThrow(/2 to 6 players/);
  });

  it('the pool holds what the largest game needs: 123 pieces (the printed 96 plus 4 Power Plants and 20 blanks, and the 3 Mines)', () => {
    expect(PIECE_COUNTS).toEqual({ mine: 3, plateFact: 19, sphereFact: 13, tesseractFact: 9, powerPlant: 16, blank: 63 });
    expect(Object.values(PIECE_COUNTS).reduce((a, b) => a + b, 0)).toBe(TOTAL_PIECES);
    expect(TOTAL_PIECES).toBe(123);
    // Every player count fits in the pool, type by type, and the 6-player game uses all of it (#67).
    for (const n of PLAYER_COUNTS) {
      for (const t of ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant', 'blank'] as const) {
        const used = STACK_COMPOSITION[n].reduce((a, s) => a + s[t], 0);
        expect(used, `${t} at ${n} players`).toBeLessThanOrEqual(PIECE_COUNTS[t]);
        if (n === MAX_PLAYERS) expect(used, `${t} at ${n} players`).toBe(PIECE_COUNTS[t]);
      }
    }
    // The 6-player game uses the whole pool.
    const g = createGame(1, 6);
    expect(g.board.length + g.unplacedMines.length + g.stacks.reduce((a, s) => a + s.pieces.length, 0)).toBe(TOTAL_PIECES);
  });

  it('stacks: 17 / 27 / 34 / 34 / 40 pieces each for 2 to 6 players (#67)', () => {
    const want: Record<PlayerCount, number> = { 2: 17, 3: 27, 4: 34, 5: 34, 6: 40 };
    for (const n of PLAYER_COUNTS) {
      for (const i of [0, 1, 2] as const) expect(stackTotal(n, i), `${n} players, stack ${i + 1}`).toBe(want[n]);
      const g = createGame(5, n);
      expect(g.stacks[0].pieces).toHaveLength(want[n] - 4 * n);
      expect(g.stacks[1].pieces).toHaveLength(want[n]);
      expect(g.stacks[2].pieces).toHaveLength(want[n]);
    }
    // Plate Factory / Sphere Factory / Tesseract Factory / Power Plant / blank, stacks 1, 2, 3.
    const rows = (n: PlayerCount): string[] => STACK_COMPOSITION[n].map(s => [s.plateFact, s.sphereFact, s.tesseractFact, s.powerPlant, s.blank].join('/'));
    expect(rows(2)).toEqual(['6/3/0/3/5', '4/3/3/3/4', '3/3/3/2/6']);
    expect(rows(3)).toEqual(['8/3/0/4/12', '5/4/3/3/12', '3/3/4/3/14']);
    expect(rows(4)).toEqual(['9/4/0/5/16', '6/5/4/4/15', '4/4/5/3/18']);
    expect(rows(5)).toEqual(['9/4/0/6/15', '6/5/4/5/14', '4/4/5/4/17']);
    expect(rows(6)).toEqual(['9/4/0/7/20', '6/5/4/5/20', '4/4/5/4/23']);
    // Totals per player count: 51, 81, 102, 102, 120.
    expect(PLAYER_COUNTS.map(n => [0, 1, 2].reduce((a, i) => a + stackTotal(n, i as 0 | 1 | 2), 0))).toEqual([51, 81, 102, 102, 120]);
  });

  for (const n of [5, 6] as const) {
    describe(`${n} players`, () => {
      it(`lays 4 × ${n} = ${4 * n} starting pieces around Mine 1: all placed, none overlapping, each touching the cluster`, () => {
        for (const seed of [1, 2, 3, 99, 4242]) {
          const g = createGame(seed, n);
          const mine = g.board[0]!;
          expect(mine.type).toBe('mine');
          const pieces = g.board.slice(1);
          expect(pieces).toHaveLength(4 * n);
          // The right mix: per player 1 Power Plant, 1 Plate Factory, 2 blanks.
          const count = (t: PieceType): number => pieces.filter(p => p.type === t).length;
          for (const [t, k] of Object.entries(STARTING_PIECES_PER_PLAYER) as [PieceType, number][]) expect(count(t)).toBe(k * n);
          // No two pieces on one space (the Mine covers two).
          const taken = new Set([key(mine.coord), key(mineSecondaryCoord(mine.coord, mine.rotation ?? 0))]);
          for (const p of pieces) {
            expect(taken.has(key(p.coord)), `space ${key(p.coord)}`).toBe(false);
            taken.add(key(p.coord));
          }
          // Each piece touches the Mine or a piece laid before it (the clockwise spiral grows outward).
          const laid = new Set([key(mine.coord), key(mineSecondaryCoord(mine.coord, mine.rotation ?? 0))]);
          for (const p of pieces) {
            expect(hexNeighbours(p.coord).some(c => laid.has(key(c))), `piece at ${key(p.coord)}`).toBe(true);
            laid.add(key(p.coord));
          }
          // Ids unique across board, stacks and Mines.
          const ids = [...g.board.map(p => p.id), ...g.unplacedMines.map(m => m.id), ...g.stacks.flatMap(s => s.pieces.map(p => p.id))];
          expect(new Set(ids).size).toBe(ids.length);
        }
      });

      it('turn order is a permutation of every player, and the setup claims go forward then back', () => {
        for (const seed of [1, 7, 31]) {
          const g = createGame(seed, n);
          expect([...g.turnOrder].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i));
          expect(g.players.map(p => p.id)).toEqual(Array.from({ length: n }, (_, i) => i));
          const { state, claimers, phases } = setupClaims(g);
          expect(phases).toEqual([...new Array<string>(n).fill('setupClaimPF'), ...new Array<string>(n).fill('setupClaimPP')]);
          expect(claimers).toEqual([...g.turnOrder, ...[...g.turnOrder].reverse()]);
          // Every player ends with one Plate Factory on Control Module 3 and one Power Plant on 2.
          for (let p = 0; p < n; p++) {
            const mine = state.board.filter(b => b.claims.some(c => c.ownerId === p));
            expect(mine.map(b => [b.type, b.claims.map(c => c.controlModule)]).sort()).toEqual([['plateFact', [3]], ['powerPlant', [2]]]);
            expect(state.players[p]!.controlModules).not.toContain(3);
            expect(state.players[p]!.controlModules).not.toContain(2);
          }
          expect(state.phase).not.toMatch(/^setup/);
          expect(state.round).toBe(1);
        }
      });
    });
  }

  // Hashes of createGame and of the state after the setup claims (first legal choice each time).
  // Board, stacks, piece ids, turn order, Leverage deck and seeded generator are all inside the
  // hashed JSON. The 3-player hashes were taken on main at commit f2d94b0, before 5 and 6 players
  // existed, and still hold: 3-player games are set up exactly as before. The 2- and 4-player hashes
  // were taken again on purpose with the stacks of RULES_CHANGES.md #67 (2026-12-17).
  const PINNED: Record<string, string> = {
    // 3 players: as on f2d94b0.
    'create 1 3': '9bc7791d', 'claims 1 3': '564a760d', 'create 7 3': 'ae49f76b', 'claims 7 3': '4fcb34c5',
    'create 4242 3': '875406a3', 'claims 4242 3': 'cf52b339', 'create 3735928559 3': '1b5b9bb5', 'claims 3735928559 3': '3a67db51',
    // 2 and 4 players: the stacks of #67.
    'create 1 2': 'ff8d0164', 'claims 1 2': 'effa52c4', 'create 1 4': '00e8750d', 'claims 1 4': '67722a73',
    'create 7 2': '62f8458a', 'claims 7 2': 'b16e3244', 'create 7 4': '663433fa', 'claims 7 4': 'baebc330',
    'create 4242 2': 'b9497b52', 'claims 4242 2': '7285482a', 'create 4242 4': '3efd1eba', 'claims 4242 4': 'ed1e6a16',
    'create 3735928559 2': '5e3c4857', 'claims 3735928559 2': '7e348ce3', 'create 3735928559 4': 'ceb258ea', 'claims 3735928559 4': '2c7e0bc8',
  };

  it('2-, 3- and 4-player games are set up as pinned (same seed, same game; 3 players exactly as before 5 and 6 players existed)', () => {
    const got: Record<string, string> = {};
    for (const seed of [1, 7, 4242, 0xdeadbeef]) {
      for (const n of [2, 3, 4] as const) {
        const g = createGame(seed, n);
        got[`create ${seed} ${n}`] = fnv(JSON.stringify(g));
        got[`claims ${seed} ${n}`] = fnv(JSON.stringify(setupClaims(g).state));
      }
    }
    expect(got).toEqual(PINNED);
  });
});
