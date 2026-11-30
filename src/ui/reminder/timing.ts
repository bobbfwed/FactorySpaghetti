// The turn reminder's clock, as a pure model with the time passed in (testable without timers).
// Browsers slow timers in background tabs, so nothing here counts ticks: it compares time stamps,
// and the page checks again whenever it gets the chance (a timer, the tab becoming visible).

/** Time without input, while the game waits for this player, before the reminder flashes and sounds. */
export const REMINDER_MS = 45_000;
/** The note under the "Turn reminder" switch in the game menus. */
export const REMINDER_NOTE = `Flash and chime after ${REMINDER_MS / 1000} s without input`;

export type ReminderClock =
  | { readonly waiting: false }
  | {
    readonly waiting: true;
    /** When the game began waiting for this player. */
    readonly since: number;
    /** The player's last input while waited for (equal to `since` before any). */
    readonly lastInput: number;
    /** The next reminder is due REMINDER_MS after this: the start, the last input or the last reminder. */
    readonly anchor: number;
    /** Reminders given since the game began waiting (or since the last input). */
    readonly fired: number;
    /** A reminder was given and the player has not reacted yet (the tab title says "Your turn"). */
    readonly showing: boolean;
  };

export const IDLE: ReminderClock = { waiting: false };

/**
 * The game waits (or not) for this player, and the reminder is on (or not). Starting to wait starts
 * the time; staying in the same state changes nothing (a new move by someone else that leaves the
 * player waited for does not restart it); stopping, or the switch turned off, ends everything.
 */
export function setWaiting(c: ReminderClock, waiting: boolean, now: number): ReminderClock {
  if (!waiting) return c.waiting ? IDLE : c;
  if (c.waiting) return c;
  return { waiting: true, since: now, lastInput: now, anchor: now, fired: 0, showing: false };
}

/** A tap, click, drag, zoom or key press: the time starts again and a shown reminder ends. */
export function noteInput(c: ReminderClock, now: number): ReminderClock {
  if (!c.waiting) return c;
  return { ...c, lastInput: now, anchor: now, fired: 0, showing: false };
}

/** When the next reminder is due, or null while not waiting. */
export function dueAt(c: ReminderClock, period = REMINDER_MS): number | null {
  return c.waiting ? c.anchor + period : null;
}

/**
 * Look at the clock. Due: one reminder (`fire`), and the next is due REMINDER_MS from now. A check
 * that comes late (a hidden tab whose timers were held back for minutes) still gives just one
 * reminder, not one for every 45 seconds missed. The period is REMINDER_MS except on the dev page.
 */
export function check(c: ReminderClock, now: number, period = REMINDER_MS): { clock: ReminderClock; fire: boolean } {
  if (!c.waiting || now < c.anchor + period) return { clock: c, fire: false };
  return { clock: { ...c, anchor: now, fired: c.fired + 1, showing: true }, fire: true };
}
