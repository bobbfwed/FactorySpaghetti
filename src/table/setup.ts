// The setup of the board, shown on the table when a new game opens: the starting pieces lift off
// stack 1 onto a set-aside pile beside the board, then go one by one round the first Mine in the
// order the rule places them (RULES.md, setup S5; the engine's createGame), each turning to its
// rotation. Pure and DOM-free: the picture before the setup, rebuilt from the state alone (no
// seed needed), and the animation steps (transition.ts) that lead from it to the starting position.
// Nothing here decides anything about the rules: the engine has already done the setup.

import { STARTING_PIECES_PER_PLAYER } from '../engine/config';
import type { BoardPiece, GameState, UnplacedPiece } from '../engine/state';
import { DUR, type AnimStep, type TransitionPlan } from './transition';

/** Times of the setup at Normal speed (ms). */
export const SETUP_TIMES = {
  /** Between the starts of two pieces lifted off stack 1 onto the set-aside pile. */
  liftGap: 120,
  /** The set-aside pile is complete: a short rest before the pieces go round the Mine. */
  pause: 300,
  /** One piece travelling from the pile to its space. */
  placeDur: 440,
  /**
   * Between the starts of two pieces placed, by number of players (they overlap a little). Five and
   * six players lay 20 and 24 pieces: shorter gaps keep the whole setup within about a second of the
   * 4-player one (about 7.7 and 8.0 s against 7.3 s, set-aside moves included).
   */
  placeGap: { 2: 360, 3: 340, 4: 315, 5: 245, 6: 195 } as Readonly<Record<number, number>>,
  /** Between two Control Modules of setup claims already made when the game was first shown. */
  moduleGap: 120,
} as const;

/** The two setup-claim steps (S7): the only ones in which the setup is shown. */
export function isSetupPhase(game: Pick<GameState, 'phase'>): boolean {
  return game.phase === 'setupClaimPF' || game.phase === 'setupClaimPP';
}

/** How many starting pieces the setup places (S5): per player, one of each STARTING_PIECES_PER_PLAYER. */
export function startingPieceCount(playerCount: number): number {
  const each = Object.values(STARTING_PIECES_PER_PLAYER).reduce<number>((s, n) => s + (n ?? 0), 0);
  return each * playerCount;
}

/**
 * The starting pieces in the order the rule placed them (the engine keeps them in that order right
 * after Mine 1), or null when the board is not the one the setup leaves (more pieces, another first
 * piece): then there is no setup to show.
 */
export function startingPieces(game: Pick<GameState, 'board' | 'playerCount'>): readonly BoardPiece[] | null {
  const n = startingPieceCount(game.playerCount);
  if (n === 0 || game.board[0]?.id !== 'mine-1' || game.board.length !== 1 + n) return null;
  const pieces = game.board.slice(1);
  return pieces.some(p => p.type === 'mine') ? null : pieces;
}

/**
 * The table before the setup, from a game in a setup-claim step: Mine 1 alone on the board and the
 * starting pieces back on top of stack 1 (face down, without Control Modules), the first piece
 * placed lowest of them, so that lifting them off one by one puts it on top of the set-aside pile.
 * Control Modules of claims already made go back to their players. Null when `game` is not at the
 * setup (another step, or a board the setup does not leave).
 */
export function beforeSetup(game: GameState): GameState | null {
  if (!isSetupPhase(game)) return null;
  const start = startingPieces(game);
  const mine = game.board[0];
  if (!start || !mine) return null;
  const back: UnplacedPiece[] = [...start].reverse().map(p => ({ id: p.id, type: p.type }));
  const returned = (id: number): number[] => start.flatMap(p => p.claims.filter(c => c.ownerId === id).map(c => c.controlModule));
  const [s0, s1, s2] = game.stacks;
  return {
    ...game,
    board: [{ ...mine, claims: [] }],
    stacks: [{ ...s0, pieces: [...back, ...s0.pieces] }, s1, s2],
    players: game.players.map(p => ({ ...p, controlModules: [...p.controlModules, ...returned(p.id)].sort((a, b) => a - b) })),
    phase: 'setupClaimPF',
    activePlayerIndex: 0,
  };
}

/**
 * The table cleared down to Mine 1 alone, as the setup starts from (the start menu's game making
 * way for a new one): every other piece, belt, Control Module, Teleporter, material and meeple
 * gone; the piles stay. Null when Mine 1 is not on the board.
 */
export function mineOnly(game: GameState): GameState | null {
  const mine = game.board.find(p => p.id === 'mine-1');
  if (!mine) return null;
  const empty = (b: BoardPiece['output']): BoardPiece['output'] => (b ? { slots: b.slots.map(() => null), teleporters: [] } : null);
  return {
    ...game,
    board: [{ ...mine, claims: [], input: empty(mine.input), output: empty(mine.output) }],
    belts: [],
    players: game.players.map(p => ({ ...p, meepleOnPieceId: null, meepleSlotIndex: null })),
    pendingFactoryOps: [],
  };
}

/**
 * The animation of the setup, from the picture before it (beforeSetup) to `game`, at Normal speed:
 *   1. the starting pieces lift off stack 1, one after another, onto the set-aside pile (the last
 *      piece placed first, so the pile's top piece is always the next to go);
 *   2. a short rest;
 *   3. from the top of the pile, each piece goes to its space in the order the rule placed them
 *      (clockwise round the Mine), turning to its rotation;
 *   4. the Control Modules of setup claims already made (bots can claim before the first picture
 *      reaches a screen) drop onto their buildings, in the order they were claimed.
 * Null when `game` is not at the setup (see beforeSetup).
 */
export function planSetup(game: GameState): TransitionPlan | null {
  if (!isSetupPhase(game)) return null;
  const start = startingPieces(game);
  if (!start) return null;
  const n = start.length;
  const T = SETUP_TIMES;
  const steps: AnimStep[] = [];
  for (let k = 0; k < n; k++) {
    steps.push({ kind: 'setAside', pieceId: start[n - 1 - k]!.id, stack: 0, slot: k, at: k * T.liftGap, dur: DUR.setAside });
  }
  const gap = T.placeGap[game.playerCount] ?? T.placeGap[4]!;
  const placeAt = (n - 1) * T.liftGap + DUR.setAside + T.pause;
  start.forEach((p, i) => {
    steps.push({ kind: 'place', pieceId: p.id, stack: 0, aside: n - 1 - i, at: placeAt + i * gap, dur: T.placeDur });
  });
  let end = placeAt + (n - 1) * gap + T.placeDur;
  // Claims already made: the Plate Factories in turn order (module 3), then the Power Plants in
  // reverse turn order (module 2), as the setup claims are made (S7).
  const seat = (id: number): number => game.turnOrder.indexOf(id as GameState['turnOrder'][number]);
  const claims = start.flatMap(p => p.claims.map((c, index) => ({ pieceId: p.id, index, owner: c.ownerId as number, module: c.controlModule })));
  claims.sort((a, b) => (b.module - a.module) || (a.module === 2 ? seat(b.owner) - seat(a.owner) : seat(a.owner) - seat(b.owner)));
  const modulesAt = end - DUR.overlap;
  claims.forEach((c, j) => {
    const at = modulesAt + j * T.moduleGap;
    steps.push({ kind: 'module', pieceId: c.pieceId, index: c.index, owner: c.owner, upgrade: false, at, dur: DUR.module });
    end = Math.max(end, at + DUR.module);
  });
  return { steps, baseMs: Math.round(end), roll: null };
}
