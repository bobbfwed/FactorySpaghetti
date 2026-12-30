// A Mine that has dropped, in words: when the stack before it runs out a Mine drops and waits to be
// placed. One sentence, the same in the log, in the notice on the table and in the record of
// Leverage cards played, so nobody misses it.

import type { GameState } from '../engine/state';
import { openStacks, stackOfPiece } from '../engine/rules/pieces';

/** "Mine 2" for mine-2 (the number printed on it); "A Mine" for an unknown id. */
export function mineLabel(id: string | undefined): string {
  const n = id === undefined ? undefined : /^mine-(\d)$/.exec(id)?.[1];
  return n ? `Mine ${n}` : 'A Mine';
}

/** The Mine that goes before the next Overstock Supplies piece (#70), in words: the first one waiting. */
export function waitingMineLabel(game: Pick<GameState, 'pendingMineIds'>): string {
  return mineLabel(game.pendingMineIds[0]);
}

/**
 * What to say when the move from `before` to `after` dropped a Mine: "Mine 2 has dropped. It is
 * placed in the next place-a-piece step, or before Overstock Supplies pieces from its stack."
 * (whichever comes first, RULES_CHANGES.md #70), or more exactly when that is known. Null when no
 * Mine dropped.
 */
export function mineDropText(before: GameState, after: GameState): string | null {
  // Only a Mine that lay on its stack before: one taken back to place it again (#69) has not dropped now.
  const ids = after.pendingMineIds.filter(id => before.unplacedMines.some(m => m.id === id));
  if (ids.length === 0) return null;
  if (ids.length > 1) return `${ids.map(mineLabel).join(' and ')} have dropped. They are placed next.`;
  const id = ids[0]!;
  const under = Number(/(\d+)$/.exec(id)?.[1] ?? '0') - 1;
  const when = after.overstockPieces.some(p => stackOfPiece(p.id) === under)
    ? 'before the Overstock Supplies pieces from the stack under it'
    // Another free Overstock Supplies follows between the rounds, and it draws from under this Mine.
    : after.phase === 'cardDeal' && (after.cardDeal?.overstock.length ?? 0) > 0 && openStacks(after)[0] === under
      ? 'before the next Overstock Supplies pieces'
      // A Scouting Drone played before the turn's piece: the Mine takes that piece's place now.
      : after.phase === 'placePiece' ? 'now, instead of a board piece' : 'in the next place-a-piece step, or before Overstock Supplies pieces from its stack';
  return `${mineLabel(id)} has dropped. It is placed ${when}.`;
}
