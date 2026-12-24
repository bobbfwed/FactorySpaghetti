// When the table offers nothing: why input is locked, and the view with nothing lit or pressable
// (tableGameView.ts). Pure, so the tests check it without the 3D table.

import type { PlayView } from '../../play';
import type { Room } from '../../session/room';
import { introPending, isPaused } from '../../session/room';
import { INTRO_PENDING_TEXT } from '../../session/hostSession';

/** The heading of the panel while a solo game is paused (pausePanel.ts), and the instruction line then. */
export const PAUSED_TITLE = 'Game paused';

export type LockReason = 'closed' | 'intro' | 'paused' | 'sending' | 'bot' | null;

export interface LockFacts {
  /** The host closed this device's connection. */
  readonly closed: boolean;
  readonly room: Room | null;
  readonly mySeat: number | null;
  /** "Autoplay my seat" is on. */
  readonly autoplay: boolean;
  /** A move of this device is in flight. */
  readonly sending: boolean;
}

/**
 * Why input is locked now: the host closed the connection, the game waits for the introduction,
 * a solo game is paused, a bot (autoplay or the host's stand-in) plays my seat, or a move is in flight. Null: unlocked.
 */
export function lockReasonOf(f: LockFacts): LockReason {
  // The game shown is no longer live, and nothing can be sent.
  if (f.closed) return 'closed';
  // The game waits until everyone has finished the introduction: no claim target is lit or
  // confirmable, also when the setup animation is not shown (speed Off, a guest who joins later).
  if (introPending(f.room)) return 'intro';
  // A solo game paused by its player (Room.paused): nothing moves until Resume (pausePanel.ts).
  if (isPaused(f.room)) return 'paused';
  if (f.mySeat === null) return null;
  if (f.autoplay || f.room?.seats[f.mySeat]?.autopilot) return 'bot';
  if (f.sending) return 'sending';
  return null;
}

/** Nothing lit, nothing to press (the view still describes the state shown). */
export function busyView(v: PlayView): PlayView {
  return {
    ...v,
    primary: v.primary ? { label: v.primary.label, enabled: false, ...(v.primary.ends ? { ends: true as const } : {}) } : null,
    targets: [], ghost: null, confirmBar: null, selection: null, menu: null, choices: null, prompts: [], discard: null, hint: null, route: null, beltStart: null, hoverRoute: null, meeplePick: null,
    tray: v.tray.map(t => (t.state === 'lit' ? { module: t.module, state: 'inTray' as const } : t)),
    bank: v.bank.map(({ reason: _r, ...b }) => ({ ...b, enabled: false })),
    inventory: v.inventory.map(({ reason: _r, ...b }) => ({ ...b, enabled: false })),
    hand: v.hand.map(({ reason: _r, ...c }) => ({ ...c, enabled: false })),
  };
}

/** The big button and the turn bar while the game waits for the introduction (instead of "Your turn"). */
export const INTRO_WAIT_LABEL = 'Waiting for the introduction';

/**
 * While the game waits for the introduction: nothing offered, the instruction line says why, and
 * no primary button (the bottom shows INTRO_WAIT_LABEL, turnBar.ts).
 */
export function introWaitView(v: PlayView): PlayView {
  return { ...busyView(v), primary: null, instruction: INTRO_PENDING_TEXT, notes: [] };
}

/** While a solo game is paused: nothing offered, and the instruction line says so (the panel has Resume). */
export function pausedView(v: PlayView): PlayView {
  return { ...busyView(v), instruction: PAUSED_TITLE, notes: [] };
}
