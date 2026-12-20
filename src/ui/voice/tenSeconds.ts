// "Ten seconds left": said once for a time limit that runs against the player on this device (the
// time limit for each step, an operate question put to them, their round-end steps, a card to
// discard over the hand limit), when its remaining time first falls to 10 seconds. Only for a limit
// whose full length is at least 30 seconds, never for the short countdowns on the big button (they
// are not deadlines of the room), never for another player's clock, and never while the game is
// paused or held.
//
// A deadline's full length is the remaining time when it was first seen: a limit the host restarts
// after a move has a new deadline, and so a new length. A deadline first seen with 7 seconds or less
// left (the page was hidden, a late join) is never spoken. Pure: the times are passed in.

export const TEN_SECONDS = {
  /** Said when the remaining time first falls to this. */
  atMs: 10_000,
  /** Only for a limit at least this long. */
  minFullMs: 30_000,
  /** The full length is measured on the page, a moment after the host started the limit: this much slack. */
  slackMs: 1_500,
  /** Seen first, or first seen under 10 s, at this or less: never said. */
  lateMs: 7_000,
} as const;

/** One deadline as the watcher keeps it. */
export interface DeadlineSeen {
  /** The deadline (host clock ms): a new value is a new limit. */
  readonly at: number;
  /** The remaining time when it was first seen. */
  readonly firstLeft: number;
  /** Said already, or settled that it will not be. */
  readonly done: boolean;
}

/**
 * Look at one running limit: `prev` is what was kept for it (null when none), `at` its deadline,
 * `leftMs` its remaining time now, `live` false while the game is paused or held. Returns what to
 * keep and whether to say the line now.
 */
export function checkTenSeconds(prev: DeadlineSeen | null, at: number, leftMs: number, live: boolean): { seen: DeadlineSeen; say: boolean } {
  let seen: DeadlineSeen = prev && prev.at === at ? prev : { at, firstLeft: leftMs, done: false };
  // A limit too short, or first seen too late: settled at once.
  if (!seen.done && (seen.firstLeft + TEN_SECONDS.slackMs < TEN_SECONDS.minFullMs || seen.firstLeft <= TEN_SECONDS.lateMs)) {
    seen = { ...seen, done: true };
  }
  if (seen.done || !live || leftMs > TEN_SECONDS.atMs) return { seen, say: false };
  // The time fell to 10 s; seen only at 7 s or less (the page slept through it): too late to say.
  seen = { ...seen, done: true };
  return { seen, say: leftMs > TEN_SECONDS.lateMs };
}

/** The limits that can run against a player, each watched on its own. */
export type LimitKind = 'step' | 'operate' | 'roundEnd' | 'discard';

/** The running limits against this player now: their deadlines (host clock ms). */
export type RunningLimits = Partial<Record<LimitKind, number>>;

/** The watcher's memory: one entry per limit kind. */
export type TenSecondsMemory = Partial<Record<LimitKind, DeadlineSeen>>;

/** Look at every running limit; a limit that stopped running is forgotten. */
export function checkAll(memory: TenSecondsMemory, limits: RunningLimits, left: (at: number) => number, live: boolean): { memory: TenSecondsMemory; say: boolean } {
  const next: TenSecondsMemory = {};
  let say = false;
  for (const k of Object.keys(limits) as LimitKind[]) {
    const at = limits[k];
    if (at === undefined) continue;
    const r = checkTenSeconds(memory[k] ?? null, at, left(at), live);
    next[k] = r.seen;
    if (r.say) say = true;
  }
  return { memory: next, say };
}
