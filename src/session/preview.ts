// What the active player is considering before they confirm: a board piece (or the dropped Mine)
// at a space and turned some way, their meeple on a building or a Mine spot, or the belts they are
// planning (Lay a belt). Every other player's table shows it, as if watching across a real table.
//
// A preview is NOT game state: it is never in the room, a save, a save link or the move journal,
// never changes the move number, and losing one does no harm. The host passes it on only from
// the active player, only while they are placing a piece, a Mine or their meeple (or, for belts,
// in their actions step), and only for the current move number; anything else is dropped without
// a word.

import type { GameState } from '../engine/state';
import { mineBeforeOverstock } from '../engine/rules/pieces';

export type Preview =
  // The board piece (or pending Mine) about to be placed, considered at space (q, r), turned rot
  // (0..5). Which piece it is follows from the game state, so it is not sent.
  | { k: 'piece'; q: number; r: number; rot: number }
  // The meeple considered on a building (slot null) or on a Mine spot (slot 0 or 1).
  | { k: 'meeple'; pieceId: string; slot: 0 | 1 | null }
  // Belts being planned. Board pieces are named by their place in the board list of the game state
  // of the same move number (a preview of another move number is never shown). `s`: the start
  // point chosen, [piece, point]; `r`: the route shown, [piece, from point, to point] one belt
  // after another, in order from its start; `plan`: 1 when that route is planned and waits for
  // Place (absent: the player only looks at it, the pointer over an end point). The route is sent
  // rather than its two end points because a planned route can be older than the state (planned
  // on an earlier move or turn, partly laid since), so it cannot be worked out again from the state.
  | { k: 'belt'; s?: [number, number]; r?: number[]; plan?: 1 };

/** A preview message larger than this (as JSON) is refused before anything else is read. */
export const PREVIEW_MAX_BYTES = 300;
/** The same for a message carrying a belt preview (a route of up to BELT_PREVIEW_MAX_SEGS belts). */
export const PREVIEW_BELT_MAX_BYTES = 1024;
/** Longest route a belt preview carries (a longer one is sent without its route). */
export const BELT_PREVIEW_MAX_SEGS = 64;
/** Bounds of a belt preview's numbers: board pieces (by place in the board list) and connection points (a Mine has 24). */
// Safe: the whole game has far fewer pieces than 256 (stacks plus Mines, about 100 for 4 players),
// and an index beyond the board of the preview's state is simply not drawn (beltPreview.ts).
const MAX_BOARD_INDEX = 255;
const MAX_POINT = 23;

/** The size limit for a preview message (`peek`), read from its preview's kind only. */
export function previewMaxBytes(msg: Record<string, unknown>): number {
  const p = msg.p;
  return typeof p === 'object' && p !== null && (p as { k?: unknown }).k === 'belt' ? PREVIEW_BELT_MAX_BYTES : PREVIEW_MAX_BYTES;
}
/**
 * At most one preview leaves a device, and one is passed on per player, this often (ms). A preview
 * is sent only when it changes (another space, turn, slot or route), so a finger holding still or
 * lifted sends nothing. 160 ms (it was 80, battery 2026-12-20): the watching tables glide a preview
 * to its new place over 320 ms (table/preview.ts), so they see the same movement with half the
 * messages while a finger sweeps across the board.
 */
export const PREVIEW_INTERVAL_MS = 160;
/** Furthest a previewed space may be from the centre of the table (in either coordinate). */
const MAX_COORD = 64;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;
const onlyKeys = (o: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(o).every(k => keys.includes(k));

/** A preview from another browser, checked strictly: known fields only, in bounds; else null. */
export function normalizePreview(raw: unknown): Preview | null {
  if (!isObj(raw)) return null;
  if (raw.k === 'piece') {
    if (!onlyKeys(raw, ['k', 'q', 'r', 'rot'])) return null;
    if (!isInt(raw.q, -MAX_COORD, MAX_COORD) || !isInt(raw.r, -MAX_COORD, MAX_COORD) || !isInt(raw.rot, 0, 5)) return null;
    return { k: 'piece', q: raw.q, r: raw.r, rot: raw.rot };
  }
  if (raw.k === 'meeple') {
    if (!onlyKeys(raw, ['k', 'pieceId', 'slot'])) return null;
    if (typeof raw.pieceId !== 'string' || raw.pieceId.length === 0 || raw.pieceId.length > 64) return null;
    if (raw.slot !== null && raw.slot !== 0 && raw.slot !== 1) return null;
    return { k: 'meeple', pieceId: raw.pieceId, slot: raw.slot };
  }
  if (raw.k === 'belt') {
    if (!onlyKeys(raw, ['k', 's', 'r', 'plan'])) return null;
    const out: Extract<Preview, { k: 'belt' }> = { k: 'belt' };
    if (raw.s !== undefined) {
      const s = raw.s;
      if (!Array.isArray(s) || s.length !== 2 || !isInt(s[0], 0, MAX_BOARD_INDEX) || !isInt(s[1], 0, MAX_POINT)) return null;
      out.s = [s[0], s[1]];
    }
    if (raw.r !== undefined) {
      const r = raw.r;
      if (!Array.isArray(r) || r.length === 0 || r.length % 3 !== 0 || r.length > 3 * BELT_PREVIEW_MAX_SEGS) return null;
      for (let i = 0; i < r.length; i++) if (!isInt(r[i], 0, i % 3 === 0 ? MAX_BOARD_INDEX : MAX_POINT)) return null;
      out.r = (r as number[]).slice();
    }
    if (raw.plan !== undefined) {
      if (raw.plan !== 1 || !out.r) return null;
      out.plan = 1;
    }
    return out.s || out.r ? out : null;
  }
  return null;
}

/**
 * True when `seat` may show a preview in `game` now: the active player, placing a piece, a Mine or
 * their meeple; the dropped Mine that goes before their Overstock Supplies pieces; a belt preview
 * (kind 'belt') in their actions step, where belts are laid. With no kind (a preview taken away), any of these.
 */
export function mayPreview(game: GameState, seat: number, kind: Preview['k'] | null = null): boolean {
  if (game.gameOver || game.pendingFactoryOps.length > 0) return false;
  if (game.turnOrder[game.activePlayerIndex] !== seat) return false;
  const placing = game.phase === 'placePiece' || game.phase === 'placeMeeple';
  // The dropped Mine placed before the Overstock Supplies pieces from under it (#70); those pieces
  // themselves have no preview (the message does not say which piece it is).
  const mine = (game.phase === 'actions' || game.phase === 'cardDeal') && mineBeforeOverstock(game);
  if (kind === 'belt') return game.phase === 'actions';
  if (kind === 'piece') return placing || mine;
  if (kind !== null) return placing;
  return placing || mine || game.phase === 'actions';
}

/** The size of a message as JSON (for the limit above); Infinity when it cannot be written. */
export function jsonSize(x: unknown): number {
  try {
    return JSON.stringify(x)?.length ?? Infinity;
  } catch {
    return Infinity;
  }
}
