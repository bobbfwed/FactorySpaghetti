// A round end taken together (RULES_CHANGES.md #61): every player takes their round-end steps at
// the same time, so other players' moves arrive and animate while the local player is choosing,
// and the player's own moves animate while they choose the next thing. Normally input waits until
// the picture has caught up with the newest state (a tap only catches it up). At a round end taken
// together it never waits (release 0.1.12, the owner's report "animations must not stop me"):
//
//   From the moment the newest state is a round end taken together until it ends, input is live on
//   the newest state whenever the local player has a seat in the game, however far the picture
//   lags: other players' moves, the player's own moves and the last moves of the turn before the
//   round end animate in the background. The panels, menus, lit targets and counters describe the
//   newest state (tableGameView.ts context); the 3D picture catches up by itself.
//
// Pieces do not move at a round end (no piece is placed or removed), so a tap lands where the
// piece is drawn; what may lag on screen (a Control Module not swapped yet, a buffer) is only
// picture: every choice comes from the newest state. A choice the newest state makes impossible is
// put back by the play controller with its reason.
//
// The same in my own actions step (0.2.04) while the picture shows only other players' answers about
// the buildings my roll activated. On a busy roll these arrive one after another just as I start,
// and each one took the card or tool I was using out of my hand for a second or two (nothing lit,
// the hand grey, a press swallowed). An answer moves no piece either. The roll itself and my own
// moves are still shown first.

import { togetherActive } from '../../engine';
import type { Room } from '../../session/room';
import type { PlayerId } from '../../engine/state';

/** Input stays live (on the newest state) although the picture lags (see above). */
export function liveDuringLag(shown: Room | null, newest: Room | null, me: number | null): boolean {
  if (me === null || !newest?.game) return false;
  const b = newest.game;
  if (onlyAnswersToMyRoll(shown, newest, me)) return true;
  if (!togetherActive(b) || !b.turnOrder.includes(me as PlayerId)) return false;
  // Another game on screen (a new game or a resumed one): catch up first.
  if (shown?.game && shown.game.seed !== b.seed) return false;
  return true;
}

/**
 * My actions step, and all the picture still has to show (the move into the room on screen, which may
 * be playing, and every one after it) is other players' answers about the activated buildings.
 */
function onlyAnswersToMyRoll(shown: Room | null, newest: Room, me: number): boolean {
  const a = shown?.game, b = newest.game;
  if (!shown || !a || !b || a.seed !== b.seed || a.gameOver || b.gameOver) return false;
  if (a.phase !== 'actions' || b.phase !== 'actions' || b.turnOrder[b.activePlayerIndex] !== me) return false;
  if (a.round !== b.round || a.activePlayerIndex !== b.activePlayerIndex) return false;
  // One broadcast may carry the roll together with the first answers.
  if (shown.lastEvents.some(e => e.kind === 'roll') || newest.lastEvents.some(e => e.kind === 'roll')) return false;
  // In a turn's actions step only the owners of activated buildings move besides the player.
  for (let seq = shown.seq; seq <= newest.seq; seq++) {
    const lines = newest.log.filter(e => e.seq === seq);
    if (lines.length === 0 || lines.some(e => e.seat === null || e.seat === me)) return false;
  }
  return true;
}

/** The moves after the one on screen up to the newest include one of `me`'s own (a log line of their seat). */
export function ownMoveSince(shown: Room | null, newest: Room | null, me: number | null): boolean {
  if (me === null || !shown || !newest) return false;
  return newest.log.some(e => e.seq > shown.seq && e.seq <= newest.seq && e.seat === me);
}

/** A round end taken together begins between these two states: every player may act at once. */
export function togetherStarts(before: Room['game'], after: Room['game']): boolean {
  return !!before && !!after && !togetherActive(before) && togetherActive(after) && !after.gameOver;
}
