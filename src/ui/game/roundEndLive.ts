// A round end taken together (RULES_CHANGES.md #61): every player takes their round-end steps at
// the same time, so other players' moves arrive and animate while the local player is choosing.
// Normally input waits until the picture has caught up with the newest state (a tap only catches
// it up). Here the rule is relaxed for this one case:
//
//   While the picture lags, the local player's input stays live (on the newest state) when the
//   picture and the newest state are both in the same round end taken together and none of the
//   moves still to be shown is the local player's own (no log line of their seat after the move
//   on screen). Otherwise (outside it, or a move of their own still to be shown) a tap catches the
//   picture up first, as everywhere else.
//
// The other players' moves change only their own buildings and materials, so what the local player
// is acting on is not what is animating; a choice the newest state makes impossible is put back by
// the play controller with its reason.

import { togetherActive } from '../../engine';
import type { Room } from '../../session/room';
import type { PlayerId } from '../../engine/state';

/** Input stays live although the picture lags (see above). */
export function liveDuringLag(shown: Room | null, newest: Room | null, me: number | null): boolean {
  if (me === null || !shown?.game || !newest?.game || shown.seq === newest.seq) return false;
  const a = shown.game, b = newest.game;
  if (!togetherActive(a) || !togetherActive(b) || a.round !== b.round || a.seed !== b.seed) return false;
  if (!a.turnOrder.includes(me as PlayerId)) return false;
  return !newest.log.some(e => e.seq > shown.seq && e.seq <= newest.seq && e.seat === me);
}

/** A round end taken together begins between these two states: every player may act at once. */
export function togetherStarts(before: Room['game'], after: Room['game']): boolean {
  return !!before && !!after && !togetherActive(before) && togetherActive(after) && !after.gameOver;
}
