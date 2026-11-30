// When the game screen sends this player's preview and shows the other players' (tableGameView.ts
// syncOwnPreview / syncOtherPreviews), as small pure decisions.

import type { Room } from '../../session/room';
import type { Preview as WirePreview } from '../../session/preview';

/**
 * My preview message now: the key to remember once the session has taken `wire`, or null when
 * there is nothing to send. Nothing leaves while the picture catches up (`busy`) or while a move
 * is in flight (`pending`: the session would drop it); the latest goes once that is over. `last`
 * is the key of the last one taken ('' for none, and after a new move number, so that what I am
 * still considering is sent again for it).
 */
export function ownWireStep(last: string, wire: WirePreview | null, s: { busy: boolean; pending: boolean }): { key: string } | null {
  if (s.busy || s.pending) return null;
  const key = wire ? JSON.stringify(wire) : '';
  return key === last ? null : { key };
}

/**
 * The room changed without a new move number, in a way after which a preview the session took
 * may not have left (the game put on hold or continued): send mine again.
 */
export function resendAfter(prev: Room | null, next: Room): boolean {
  return !!prev && prev.seq === next.seq && !!prev.hold !== !!next.hold;
}

/** What the play controller is told is under the mouse or pen: the last target reported, but nothing while the picture catches up or input is locked. */
export function hoverFor<T>(last: T | null, s: { drained: boolean; locked: boolean }): T | null {
  return s.drained && !s.locked ? last : null;
}

/** Another player's preview to show now: only for the move number on screen, and never while the picture catches up. */
export function liveOther(e: { p: WirePreview; seq: number } | undefined, s: { busy: boolean; shownSeq: number }): WirePreview | null {
  return e && !s.busy && e.seq === s.shownSeq ? e.p : null;
}
