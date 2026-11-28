// Test helper: compare two game states while ignoring the one thing a belt's endpoint order
// changes — the stored fromPoint/toPoint and the belt id that spells them.

import type { GameState } from '../state';

function canonicalBelts(s: GameState): GameState {
  const ids = new Map<string, string>();
  const belts = s.belts.map(b => {
    const lo = Math.min(b.fromPoint, b.toPoint), hi = Math.max(b.fromPoint, b.toPoint);
    const id = `belt-p${b.ownerId}-${b.pieceId}-${lo}-${hi}`;
    ids.set(b.id, id);
    return { ...b, id, fromPoint: lo, toPoint: hi };
  });
  const rename = (list: readonly string[]): string[] => list.map(id => ids.get(id) ?? id);
  // The record for going back to the actions (#59) holds the list of belts laid this turn as well.
  const undo = s.actionsUndo;
  const laid = undo?.fields.beltsPlacedThisTurn as readonly string[] | undefined;
  return {
    ...s, belts, beltsPlacedThisTurn: rename(s.beltsPlacedThisTurn),
    ...(undo ? { actionsUndo: { ...undo, fields: { ...undo.fields, ...(laid ? { beltsPlacedThisTurn: rename(laid) } : {}) } } } : {}),
  };
}

/** True when the states are equal once every belt is written lower point first. */
export function sameUpToBeltOrder(a: GameState, b: GameState): boolean {
  return JSON.stringify(canonicalBelts(a)) === JSON.stringify(canonicalBelts(b));
}
