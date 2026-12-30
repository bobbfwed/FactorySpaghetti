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
//
// The second part of this file does the same one step earlier: from the roll step back to the
// place-a-piece step (UNDO_PLACE_PIECE, #69, switched by GO_BACK_TO_PLACEMENT), with a record of its own
// (`placementUndo`).
//
// The last part takes the meeple back within the meeple step (UNDO_PLACE_MEEPLE, #75, switched by
// GO_BACK_TO_MEEPLE). It needs no record: placing the meeple changes only where the meeple stands.

import type { BoardPiece, GameState, PieceStack, Player, UnplacedPiece } from '../state';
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

/** `state` without its going-back records (the same object when it has none). */
export function withoutGoBack<T extends GameState>(state: T): T {
  if (!('actionsUndo' in state) && !('placementUndo' in state)) return state;
  const rest = { ...state };
  delete (rest as { actionsUndo?: unknown }).actionsUndo;
  delete (rest as { placementUndo?: unknown }).placementUndo;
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

// ── Placing the piece again (#69) ─────────────────────────────────────────────

/**
 * How to take back the turn's placement: the piece itself is the last one on the board, so the record
 * only says where it came from and what else the placement did. A placement changes the stacks and
 * the waiting Mines, which are HIDDEN for the record above; this one may restore them because the
 * only piece it returns is one the player has already seen (they drew it, or it is a Mine), and the
 * pieces under it stay face down: nothing in the roll step shows them, and the restored state is
 * the very one the player placed from.
 */
export interface PlacementUndo {
  /** The stack the piece came from; absent when a dropped Mine was placed. */
  readonly stack?: 0 | 1 | 2;
  /** `drawnStackIndex` before the placement, when it was not null ('absent': an older state without the field). */
  readonly drawn?: 0 | 1 | 2 | 'absent';
  /** It was the stack's last piece, so the next Mine dropped. */
  readonly dropped?: true;
  /** The stacks the placement opened. */
  readonly opened?: ReadonlyArray<0 | 1 | 2>;
  /** Every player's Bonus Tesseracts before, in player order, when the placement changed one (a Mine can lengthen a belt chain). */
  readonly bonuses?: ReadonlyArray<Player['bonusTesseracts']>;
}

const STACKS = [0, 1, 2] as const;

/** The record that takes `after` back to `before` (a PLACE_PIECE or PLACE_MINE from `before` made `after`), or null when it could not be exact. */
export function placementRecord(before: GameState, after: GameState): PlacementUndo | null {
  const placed = after.board[after.board.length - 1];
  if (!placed || after.board.length !== before.board.length + 1) return null;
  const stack = STACKS.find(i => after.stacks[i].pieces.length < before.stacks[i].pieces.length);
  const opened = STACKS.filter(i => after.stacks[i].available && !before.stacks[i].available);
  const drawn = !('drawnStackIndex' in before) ? 'absent' : before.drawnStackIndex;
  const rec: PlacementUndo = {
    ...(stack !== undefined ? { stack } : {}),
    ...(drawn !== null && drawn !== undefined ? { drawn } : {}),
    ...(after.unplacedMines.length < before.unplacedMines.length ? { dropped: true as const } : {}),
    ...(opened.length > 0 ? { opened } : {}),
    ...(after.players.some((p, i) => !same(p.bonusTesseracts, before.players[i]?.bonusTesseracts))
      ? { bonuses: before.players.map(p => p.bonusTesseracts) } : {}),
  };
  // Exact or not at all: whatever else a placement might change one day is caught here. Fields the
  // placement did not touch are the same objects, so this costs little.
  const back = restorePlacement({ ...after, placementUndo: rec }) as unknown as Record<string, unknown>;
  const b = before as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(b), ...Object.keys(back)]);
  for (const key of keys) {
    if (!(key in b) || !(key in back)) return null;
    if (key === 'stacks') {
      if (!STACKS.every(i => sameStack(before.stacks[i], (back.stacks as GameState['stacks'])[i]))) return null;
    } else if (key === 'board') {
      if (!before.board.every((p, i) => p === after.board[i])) return null;
    } else if (!same(b[key], back[key])) return null;
  }
  return rec;
}

const sameStack = (a: PieceStack, b: PieceStack): boolean => a.available === b.available
  && a.pieces.length === b.pieces.length && a.pieces.every((p, i) => p === b.pieces[i] || same(p, b.pieces[i]));

/** Why taking the piece back is refused now, or null when it is allowed (the active player's roll step, right after their placement). */
export function placementBackError(state: GameState, enabled: boolean): RulesError | null {
  if (!enabled) return { code: 'GO_BACK_OFF', message: 'Taking the placed piece back is switched off' };
  if (state.phase !== 'roll') return { code: 'WRONG_PHASE', message: `Expected roll phase, got ${state.phase}` };
  if (!state.placementUndo) return { code: 'NO_GO_BACK', message: 'There is no placement to go back from' };
  return null;
}

/**
 * The state from before the turn's placement: `state` with the last piece of the board back where
 * its record says, and without the record. The record is trusted, as restoreActions trusts its own.
 */
export function restorePlacement(state: GameState): GameState {
  const rec = state.placementUndo!;
  const { id, type } = state.board[state.board.length - 1]!;
  const piece: UnplacedPiece = { id, type };
  const stackBefore = (i: 0 | 1 | 2): PieceStack => {
    const s = state.stacks[i];
    const opened = rec.opened?.includes(i) ?? false;
    if (!opened && rec.stack !== i) return s;
    return { ...s, ...(opened ? { available: false } : {}), pieces: rec.stack === i ? [piece, ...s.pieces] : s.pieces };
  };
  // A Mine that dropped goes back on top of its stack; a dropped Mine that was placed waits again.
  const pending = rec.dropped ? state.pendingMineIds.slice(0, -1) : state.pendingMineIds;
  const mine = rec.dropped ? state.pendingMineIds[state.pendingMineIds.length - 1] : undefined;
  const out: GameState = {
    ...withoutGoBack(state),
    phase: 'placePiece',
    board: state.board.slice(0, -1),
    stacks: [stackBefore(0), stackBefore(1), stackBefore(2)],
    unplacedMines: mine === undefined ? state.unplacedMines : [{ id: mine, type: 'mine' }, ...state.unplacedMines],
    pendingMineIds: rec.stack === undefined ? [id, ...pending] : pending,
    mineCount: rec.stack === undefined ? state.mineCount - 1 : state.mineCount,
    players: rec.bonuses ? state.players.map((p, i) => ({ ...p, bonusTesseracts: rec.bonuses![i] ?? p.bonusTesseracts })) : state.players,
  };
  if (rec.drawn === 'absent') delete (out as { drawnStackIndex?: unknown }).drawnStackIndex;
  else (out as { drawnStackIndex?: 0 | 1 | 2 | null }).drawnStackIndex = rec.drawn ?? null;
  return out;
}

// ── Placing the meeple again (#75) ────────────────────────────────────────────

/** Why taking the meeple back is refused now, or null when it is allowed (the active player's meeple step, the meeple down). */
export function meepleBackError(state: GameState, enabled: boolean): RulesError | null {
  if (!enabled) return { code: 'GO_BACK_OFF', message: 'Taking the placed meeple back is switched off' };
  if (state.phase !== 'placeMeeple') return { code: 'WRONG_PHASE', message: `Expected placeMeeple phase, got ${state.phase}` };
  const activeId = state.turnOrder[state.activePlayerIndex];
  const me = activeId === undefined ? undefined : state.players[activeId];
  if (!me) return { code: 'INTERNAL', message: 'No active player' };
  if (me.meepleOnPieceId === null) return { code: 'NO_GO_BACK', message: 'Your meeple is not placed yet' };
  return null;
}

/** `state` with the active player's meeple back in their supply: the meeple step as before it was placed. */
export function takeMeepleBack(state: GameState): GameState {
  const activeId = state.turnOrder[state.activePlayerIndex];
  return {
    ...withoutGoBack(state),
    players: state.players.map(p => (p.id === activeId ? { ...p, meepleOnPieceId: null, meepleSlotIndex: null } : p)),
  };
}
