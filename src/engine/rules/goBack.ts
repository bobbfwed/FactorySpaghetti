// Going back from the meeple step to the actions step (UNDO_END_ACTIONS; a digital-game
// allowance, RULES_CHANGES.md #59, switched by GO_BACK_AFTER_ACTIONS in config.ts).
//
// When END_ACTIONS leads to the meeple step, the state it makes carries a small record of what the
// move changed (`actionsUndo`): the old value of each top-level field it changed and, for the board
// and the players, only the pieces and players that changed. UNDO_END_ACTIONS puts those back and
// returns exactly the state from before END_ACTIONS. Every other move drops the record (reducer.ts),
// so there is one step back only, and none once the meeple is placed.
//
// Going back must never undo anything random or take back hidden information that was shown: when
// END_ACTIONS changes any of the fields listed in HIDDEN (the seeded generator, a stack, the deck,
// a hand, ...), no record is made and going back is not offered. (END_ACTIONS changes none of them
// today: it moves material along belts and between touching buildings, empties output Teleporters
// into their owners' materials, and recomputes the Bonus Tesseracts.)

import type { BoardPiece, GameState, Player } from '../state';
import type { RulesError } from '../actions';

/** What END_ACTIONS changed, to put it back (plain JSON, as the whole state). */
export interface ActionsUndo {
  /** The value before END_ACTIONS of each top-level field it changed, other than `board` and `players` when those changed piece by piece. */
  readonly fields: Readonly<Record<string, unknown>>;
  /** Top-level fields END_ACTIONS added that were absent before (removed again on going back). */
  readonly added?: readonly string[];
  /** Each board piece END_ACTIONS changed, as it was before (matched by id). */
  readonly pieces: readonly BoardPiece[];
  /** Each player END_ACTIONS changed, as they were before (matched by id). */
  readonly players: readonly Player[];
}

/** Fields that hold chance or hidden information: a change to any of them means no going back. */
export const HIDDEN: readonly string[] = [
  'seed', 'rng', 'stacks', 'unplacedMines', 'pendingMineIds', 'cardDeck', 'cardDiscard', 'overstockPieces',
  'drawnStackIndex', 'lastRoll', 'gameOver', 'winner', 'tiedWinners', 'gameOverReason',
];

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Same ids in the same order: the list changed only item by item. */
const sameIds = (a: ReadonlyArray<{ id: unknown }>, b: ReadonlyArray<{ id: unknown }>): boolean =>
  a.length === b.length && a.every((x, i) => x.id === b[i]!.id);

/**
 * The record that takes `after` back to `before` (END_ACTIONS from `before` made `after`), or null
 * when the move changed anything that must not be taken back (HIDDEN, a player's hand).
 */
export function goBackRecord(before: GameState, after: GameState): ActionsUndo | null {
  const b = withoutGoBack(before) as unknown as Record<string, unknown>;
  const a = withoutGoBack(after) as unknown as Record<string, unknown>;
  const fields: Record<string, unknown> = {};
  const added: string[] = [];
  let pieces: BoardPiece[] = [];
  let players: Player[] = [];
  for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (!(key in b)) { if (a[key] !== undefined) added.push(key); continue; }
    if (same(b[key], a[key])) continue;
    if (HIDDEN.includes(key)) return null;
    if (key === 'board' && sameIds(before.board, after.board)) {
      pieces = before.board.filter((p, i) => !same(p, after.board[i]));
    } else if (key === 'players' && sameIds(before.players, after.players)) {
      players = before.players.filter((p, i) => !same(p, after.players[i]));
    } else {
      fields[key] = b[key];
    }
  }
  if (added.some(k => HIDDEN.includes(k))) return null;
  // A hand is hidden information (a drawn card): never taken back.
  const hands = (s: GameState): string => JSON.stringify(s.players.map(p => p.hand));
  if (hands(before) !== hands(after)) return null;
  return { fields, ...(added.length > 0 ? { added } : {}), pieces, players };
}

/** `state` without its going-back record (the same object when it has none). */
export function withoutGoBack<T extends GameState>(state: T): T {
  if (!('actionsUndo' in state)) return state;
  const rest = { ...state };
  delete (rest as { actionsUndo?: unknown }).actionsUndo;
  return rest;
}

/** Why going back is refused now, or null when it is allowed (the active player's own meeple step, right after Done with actions). */
export function goBackError(state: GameState, enabled: boolean): RulesError | null {
  if (!enabled) return { code: 'GO_BACK_OFF', message: 'Going back to the actions is switched off' };
  if (state.phase !== 'placeMeeple') return { code: 'WRONG_PHASE', message: `Expected placeMeeple phase, got ${state.phase}` };
  if (!state.actionsUndo) return { code: 'NO_GO_BACK', message: 'There is no Done with actions to go back from' };
  const activeId = state.turnOrder[state.activePlayerIndex];
  const me = activeId === undefined ? undefined : state.players[activeId];
  if (!me) return { code: 'INTERNAL', message: 'No active player' };
  if (me.meepleOnPieceId !== null) return { code: 'MEEPLE_ALREADY_PLACED', message: 'Your meeple is already placed this turn' };
  return null;
}

/**
 * The state from before END_ACTIONS: `state` with its record put back, and without the record.
 * The record is trusted as it is: only a record this engine made (in this browser, or in a replay
 * of a journal this browser checked) may be put back. A client must never apply UNDO_END_ACTIONS
 * on its own from the record in a host's room broadcast (session/save.ts goBackChecked checks
 * only its shape, for the interface's list of moves); the host applies it and sends the result.
 */
export function restoreActions(state: GameState): GameState {
  const rec = state.actionsUndo!;
  const out = { ...withoutGoBack(state) } as unknown as Record<string, unknown>;
  for (const key of rec.added ?? []) delete out[key];
  for (const [key, value] of Object.entries(rec.fields)) out[key] = value;
  const s = out as unknown as GameState;
  const pieces = new Map(rec.pieces.map(p => [p.id, p]));
  const players = new Map(rec.players.map(p => [p.id, p]));
  return {
    ...s,
    board: pieces.size === 0 ? s.board : s.board.map(p => pieces.get(p.id) ?? p),
    players: players.size === 0 ? s.players : s.players.map(p => players.get(p.id) ?? p),
  };
}
