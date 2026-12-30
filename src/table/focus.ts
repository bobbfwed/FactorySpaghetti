// Where on the board a move happens (its focus), for a camera that follows the play (the start
// menu's backdrop). Pure, no Three.js: read from the move's animation steps and the states before and
// after. Steps off the board (piles, players' trays, dice) do not count.

import type { BoardPiece, GameState } from '../engine/state';
import { piecePlacement, type XZ } from './layout';
import type { AnimStep } from './transition';

/** The board pieces a step happens on (none for steps off the board). */
function piecesOf(s: AnimStep, prev: GameState, next: GameState): string[] {
  switch (s.kind) {
    case 'pulse': case 'place': case 'module': case 'teleporter': case 'slide': case 'regroup': case 'consume':
    case 'portalIn': case 'portalOut': case 'leave': case 'remove': case 'unplace': case 'unteleport': case 'unmeeple': case 'appear':
      return [s.pieceId];
    case 'unmodule':
      return s.toPieceId ? [s.pieceId, s.toPieceId] : [s.pieceId];
    case 'belt': case 'unbelt': {
      const b = next.belts.find(x => x.id === s.beltId) ?? prev.belts.find(x => x.id === s.beltId);
      return b ? [b.pieceId] : [];
    }
    case 'meeple': {
      const id = next.players[s.player]?.meepleOnPieceId ?? null;
      return id ? [id] : [];
    }
    case 'flow':
      return s.fromPieceId ? [s.fromPieceId, s.toPieceId] : [s.toPieceId];
    default:
      return [];
  }
}

/**
 * The focus of a move: the middle (centroid) of the board pieces its steps happen on, each piece
 * counted once (the piece placed, the pieces a belt route crosses, the buildings that run, the one
 * claimed or upgraded, the Mine brought in, a Teleporter's building, the meeple's spot). Null when
 * nothing happens on the board.
 */
export function moveFocus(prev: GameState, next: GameState, steps: readonly AnimStep[]): XZ | null {
  const ids = new Set<string>();
  for (const s of steps) for (const id of piecesOf(s, prev, next)) ids.add(id);
  let x = 0, z = 0, n = 0;
  for (const id of ids) {
    const p: BoardPiece | undefined = next.board.find(b => b.id === id) ?? prev.board.find(b => b.id === id);
    if (!p) continue;
    const at = piecePlacement(p);
    x += at.x; z += at.z; n++;
  }
  return n > 0 ? { x: x / n, z: z / n } : null;
}

/** The middle of the last few focuses (the camera's aim). Null for none. */
export function focusCentroid(recent: readonly XZ[]): XZ | null {
  if (recent.length === 0) return null;
  return { x: recent.reduce((s, p) => s + p.x, 0) / recent.length, z: recent.reduce((s, p) => s + p.z, 0) / recent.length };
}
