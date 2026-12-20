// A host that slept (a phone that locked) must not act on its copy of the game the moment it wakes.
// Its overdue timers (a step time limit, the bots, the away rules, the lobby hold) would make moves
// before the matchmaking service has said whether this host still owns its room code; if a player
// took over meanwhile, this host's own device would then make those moves again in the real game.
//
// So the host's timers run through this scheduler. A timer that fires SLEPT_LATE_MS or more after it
// was due means the page slept: from then on every timer that comes due is held, in order, until the
// online room says the host is registered again (release), or until WAKE_HOLD_MAX_MS has passed
// (a host with no network, such as a game on one device, never freezes), or until the host session
// ends (dispose: the held timers are dropped, as when the host finds its code taken).

import type { Scheduler } from './scheduler';

/** A timer this much later than due means the page's scripts were stopped (it slept). */
export const SLEPT_LATE_MS = 10_000;
/** Held timers run after this long at most, whether or not the matchmaking service answered. */
export const WAKE_HOLD_MAX_MS = 5_000;

interface Handle { h: unknown }

export class WakeHoldScheduler implements Scheduler {
  private holding = false;
  private bound: unknown = null;
  private queue: Array<{ id: Handle; fn: () => void }> = [];

  constructor(private readonly base: Scheduler) {}

  now(): number { return this.base.now(); }

  setTimeout(fn: () => void, ms: number): unknown {
    const id: Handle = { h: null };
    const due = this.base.now() + Math.max(0, ms);
    id.h = this.base.setTimeout(() => {
      id.h = null;
      if (!this.holding && this.base.now() - due >= SLEPT_LATE_MS) this.hold();
      if (this.holding) { this.queue.push({ id, fn }); return; }
      fn();
    }, ms);
    return id;
  }

  clearTimeout(handle: unknown): void {
    const id = handle as Handle | null;
    if (!id || typeof id !== 'object') return;
    if (id.h !== null) this.base.clearTimeout(id.h);
    id.h = null;
    if (this.queue.length > 0) this.queue = this.queue.filter(q => q.id !== id);
  }

  /** True while timers are held after a sleep. */
  get held(): boolean { return this.holding; }

  /** Run the held timers now (the host is registered again) and stop holding. */
  release(): void {
    if (!this.holding) return;
    this.holding = false;
    if (this.bound !== null) { this.base.clearTimeout(this.bound); this.bound = null; }
    const queue = this.queue;
    this.queue = [];
    for (const q of queue) q.fn();
  }

  /** Drop everything held (the host session ended). */
  dispose(): void {
    this.holding = false;
    if (this.bound !== null) { this.base.clearTimeout(this.bound); this.bound = null; }
    this.queue = [];
  }

  private hold(): void {
    this.holding = true;
    this.bound = this.base.setTimeout(() => { this.bound = null; this.release(); }, WAKE_HOLD_MAX_MS);
  }
}
