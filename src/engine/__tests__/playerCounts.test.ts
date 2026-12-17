// Games of 2 to 6 players (RULES_CHANGES.md #64): the 5- and 6-player setup follows the same
// procedure as 2 to 4 players, and the setup of 2-, 3- and 4-player games is exactly what it was
// before 5 and 6 players existed (pinned below by hashes taken on main at commit f2d94b0).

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

  it('the pool holds what the largest game needs: 129 pieces', () => {
    expect(PIECE_COUNTS).toEqual({ mine: 3, plateFact: 25, sphereFact: 17, tesseractFact: 12, powerPlant: 16, blank: 56 });
    expect(Object.values(PIECE_COUNTS).reduce((a, b) => a + b, 0)).toBe(TOTAL_PIECES);
    expect(TOTAL_PIECES).toBe(129);
    // Every player count fits in the pool, type by type.
    for (const n of PLAYER_COUNTS) {
      for (const t of ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant', 'blank'] as const) {
        expect(STACK_COMPOSITION[n].reduce((a, s) => a + s[t], 0), `${t} at ${n} players`).toBeLessThanOrEqual(PIECE_COUNTS[t]);
      }
    }
    // The 6-player game uses the whole pool.
    const g = createGame(1, 6);
    expect(g.board.length + g.unplacedMines.length + g.stacks.reduce((a, s) => a + s.pieces.length, 0)).toBe(TOTAL_PIECES);
  });

  it('stacks: 21 / 27 / 32 / 37 / 42 pieces each for 2 to 6 players', () => {
    const want: Record<PlayerCount, number> = { 2: 21, 3: 27, 4: 32, 5: 37, 6: 42 };
    for (const n of PLAYER_COUNTS) {
      for (const i of [0, 1, 2] as const) expect(stackTotal(n, i), `${n} players, stack ${i + 1}`).toBe(want[n]);
      const g = createGame(5, n);
      expect(g.stacks[0].pieces).toHaveLength(want[n] - 4 * n);
      expect(g.stacks[1].pieces).toHaveLength(want[n]);
      expect(g.stacks[2].pieces).toHaveLength(want[n]);
    }
    expect(STACK_COMPOSITION[5]).toEqual([
      { plateFact: 11, sphereFact: 5, tesseractFact: 0, powerPlant: 6, blank: 15 },
      { plateFact: 7, sphereFact: 6, tesseractFact: 4, powerPlant: 5, blank: 15 },
      { plateFact: 4, sphereFact: 5, tesseractFact: 6, powerPlant: 4, blank: 18 },
    ]);
    expect(STACK_COMPOSITION[6]).toEqual([
      { plateFact: 12, sphereFact: 6, tesseractFact: 0, powerPlant: 7, blank: 17 },
      { plateFact: 8, sphereFact: 6, tesseractFact: 5, powerPlant: 5, blank: 18 },
      { plateFact: 5, sphereFact: 5, tesseractFact: 7, powerPlant: 4, blank: 21 },
    ]);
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

  // Hashes of createGame and of the state after the setup claims (first legal choice each time),
  // taken on main at commit f2d94b0, before 5 and 6 players existed. Board, stacks, piece ids,
  // turn order, Leverage deck and seeded generator are all inside the hashed JSON.
  const PINNED: Record<string, string> = {
    'create 1 2': 'dceff397', 'claims 1 2': 'aa7acbe3', 'create 1 3': '9bc7791d', 'claims 1 3': '564a760d',
    'create 1 4': 'fd7900b8', 'claims 1 4': '9e06679e', 'create 7 2': '1278640a', 'claims 7 2': '5128df34',
    'create 7 3': 'ae49f76b', 'claims 7 3': '4fcb34c5', 'create 7 4': '9331eb31', 'claims 7 4': '4d21ec75',
    'create 4242 2': 'c2438ddb', 'claims 4242 2': '2ab806c9', 'create 4242 3': '875406a3', 'claims 4242 3': 'cf52b339',
    'create 4242 4': '7adef105', 'claims 4242 4': '06ef7e43', 'create 3735928559 2': 'f9e70edd', 'claims 3735928559 2': '8da52613',
    'create 3735928559 3': '1b5b9bb5', 'claims 3735928559 3': '3a67db51', 'create 3735928559 4': 'c6ca797a', 'claims 3735928559 4': '8095eecc',
  };

  it('2-, 3- and 4-player games are set up exactly as before (same seed, same game)', () => {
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
