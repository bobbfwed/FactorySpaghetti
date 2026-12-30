// Positions for the rule "a dropped Mine is placed before the Overstock Supplies pieces from the
// stack under it" (RULES_CHANGES.md #70), from the game that showed the mistake: fixtures/
// mine-before-overstock.json holds its first 188 moves as they were played (the pieces before the Mine).

import { readFileSync } from 'node:fs';
import type { Action } from '../actions';
import type { CardType } from '../config';
import type { GameState, PlayerCount, PlayerId, UnplacedPiece } from '../state';
import { applyAction, createGame, inOneBucket } from '../index';
import { asV071 } from './helpers';

export const REPORTED = JSON.parse(readFileSync(new URL('./fixtures/mine-before-overstock.json', import.meta.url), 'utf8')) as {
  start: { seed: number; playerCount: PlayerCount }; moves: Action[];
};
/** The move that ended the round and handed out the free cards (move 181); the pieces are moves 182 to 187, the Mine 188. */
export const HAND_OUT = 181;
/** The last roll before it: an actions step. */
export const ACTIONS = REPORTED.moves.slice(0, HAND_OUT).map(a => a.type).lastIndexOf('ROLL_DICE') + 1;

export function ok(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
  return r.state;
}

/** The reported game after its first `n` moves (played under rules v0.71, with two amounts of upgrades, #74). */
export function reportedAfter(n: number): GameState {
  return inOneBucket(asV071(() => REPORTED.moves.slice(0, n).reduce(ok, createGame(REPORTED.start.seed, REPORTED.start.playerCount))));
}

const blanks = (stack: 0 | 1 | 2, n: number): UnplacedPiece[] => Array.from({ length: n }, (_, i) => ({ id: `s${stack}-blank-${900 + i}`, type: 'blank' as const }));

/**
 * `s` with stack 1 holding `left` pieces and Mine 2 still on stack 2 (left > 0), or with stack 1 run
 * out and Mine 2 waiting (left 0); `mine: 3` is the same one stack further on: stack 1 empty, Mine 2
 * in play, stack 2 holding `left` pieces, Mine 3 on stack 3 or waiting. No cards in hand.
 */
export function withStack(s: GameState, left: number, mine: 2 | 3 = 2): GameState {
  const upper = blanks(mine === 2 ? 0 : 1, left);
  const next = mine === 2 ? 1 : 2;
  const stacks = s.stacks.map((st, i) => (
    i === next ? { ...st, available: left === 0, pieces: st.pieces }
      : i === next - 1 ? { ...st, available: true, pieces: upper }
        : i < next ? { ...st, available: true, pieces: [] } : { ...st, available: false })) as unknown as GameState['stacks'];
  const waiting = [2, 3].filter(n => n >= mine).map(n => ({ id: `mine-${n}`, type: 'mine' as const }));
  const board: GameState['board'] = mine === 3
    ? [...s.board, { id: 'mine-2', type: 'mine', coord: { q: 20, r: 0 }, rotation: 0, claims: [], input: null, output: { slots: [null], teleporters: [] } }]
    : s.board;
  return {
    ...s, stacks, board, mineCount: mine === 3 ? 2 : 1,
    unplacedMines: left === 0 ? waiting.slice(1) : waiting,
    pendingMineIds: left === 0 ? [`mine-${mine}`] : [],
    players: s.players.map(p => ({ ...p, hand: [] })),
  };
}

/** The free cards handed out with `cards` on top of the deck (in dealing order: players 2, 0 and 1). */
export function handOut(left: number, cards: CardType[], mine: 2 | 3 = 2): GameState {
  const s = withStack(reportedAfter(HAND_OUT - 1), left, mine);
  return ok({ ...s, oreInstead: [], cardDeck: [...cards, ...s.cardDeck] }, REPORTED.moves[HAND_OUT - 1]!);
}

/** Overstock Supplies bought in the actions step, with enough Ore left to buy more. */
export function bought(left: number, mine: 2 | 3 = 2): GameState {
  const s = withStack(reportedAfter(ACTIONS), left, mine);
  const me = s.turnOrder[s.activePlayerIndex]!;
  return ok({
    ...s, pendingFactoryOps: [], cardDeck: ['overstockSupplies', ...s.cardDeck],
    players: s.players.map(p => (p.id === me ? { ...p, inventory: { ore: 6, plate: 6, sphere: 6, tesseract: 0 } } : p)),
  }, { type: 'BUY_CARD' });
}

/**
 * The active player holds a Scouting Drone in `phase`: Mine 2 waits on stack 2 and nothing else is open
 * (`mine` 2), or Mine 3 waits on stack 3 while stack 1 still holds pieces (`mine` 3).
 */
export function droneWaiting(phase: 'placePiece' | 'roll' | 'actions' | 'placeMeeple', mine: 2 | 3 = 2): GameState {
  const s = withStack(reportedAfter(ACTIONS), 0, mine);
  const me = s.turnOrder[s.activePlayerIndex]!;
  const stacks = mine === 2 ? s.stacks : [{ ...s.stacks[0], pieces: blanks(0, 4) }, s.stacks[1], s.stacks[2]] as const;
  return {
    ...s, phase, stacks, pendingFactoryOps: [], cardsPlayedThisTurn: 0, drawnStackIndex: null,
    players: s.players.map(p => (p.id === me ? { ...p, hand: ['scoutingDrone' as const], meepleOnPieceId: null, meepleSlotIndex: null } : p)),
  };
}

export const activeId = (s: GameState): PlayerId => s.turnOrder[s.activePlayerIndex]!;
