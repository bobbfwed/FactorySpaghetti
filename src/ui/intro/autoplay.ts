// Autoplay: the introduction goes from page to page by itself (viewer.ts has the button). This is only
// the decision when to go on; what a page shows and says is asked of the viewer. Pure: the clock is
// passed in, so the tests drive it with a fake one.
//
// A page is finished when its picture has come to rest and its caption has been read:
//   - the voice is reading it, or will (a notification may be spoken first): when it has ended;
//   - the voice does not read it (off, or its clip late, missing or failed): once the page has been on
//     screen as long as its clip lasts.
// Then PAGE_PAUSE_MS, then the next page. While it is held (the page hidden, a question over the
// introduction) no time counts and nothing goes on; afterwards the pause starts from the beginning.
//
// One timer at most, and none while it is off.

import type { Clock } from '../guide/figures/player';

/** Between the end of a page and the next one (the owner, 2026-12-30). */
export const PAGE_PAUSE_MS = 1500;
/** How often it looks again: not everything it waits for says when it changes. */
export const LOOK_MS = 100;
/** A voice that should be reading is waited for at most this long beyond the caption's own length. */
export const VOICE_LATE_MS = 15_000;
/** Reading time of a caption whose clip has no known length, per character (about the voice's pace). */
const MS_PER_CHAR = 75;

/** How long the caption takes to read: its clip's length, or a guess from its words. */
export function readingTime(caption: string, clipMs: number | undefined): number {
  return clipMs !== undefined && clipMs > 0 ? clipMs : Math.max(2000, caption.length * MS_PER_CHAR);
}

export interface AutoplayOptions {
  readonly clock: Pick<Clock, 'now' | 'later' | 'cancel'>;
  /** The picture is still moving, or its board still loading. */
  readonly moving: () => boolean;
  /** The voice is reading this page's caption, or is about to. */
  readonly reading: () => boolean;
  /** Nothing may go on now, and no reading time counts. */
  readonly held: () => boolean;
  /** Go on: show another page (which calls page()), or switch Autoplay off. */
  readonly next: () => void;
}

export class Autoplay {
  private running = false;
  private timer: unknown = null;
  /** The page's reading time, and how much of it has passed (counted whether or not Autoplay is on). */
  private length = Infinity;
  private seen = 0;
  private lookedAt: number;
  private wasHeld: boolean;
  /** Since when the page has been finished (null: it is not). */
  private restSince: number | null = null;

  constructor(private readonly o: AutoplayOptions) {
    this.lookedAt = o.clock.now();
    this.wasHeld = o.held();
  }

  get on(): boolean { return this.running; }

  /** Switch it on or off; off cancels a waiting step at once. */
  set(on: boolean): void {
    if (on === this.running) return;
    this.running = on;
    this.restSince = null;
    this.look();
  }

  /** A page is shown (also the same one again): its reading starts now. `length`: see readingTime(). */
  page(length: number): void {
    this.length = length;
    this.seen = 0;
    this.lookedAt = this.o.clock.now();
    this.wasHeld = this.o.held();
    this.restSince = null;
    this.look();
  }

  /** Something changed (the picture came to rest, the voice ended, the page was hidden or came back). */
  look(): void {
    if (this.timer !== null) { this.o.clock.cancel(this.timer); this.timer = null; }
    const now = this.o.clock.now();
    if (!this.wasHeld) this.seen += now - this.lookedAt;
    this.lookedAt = now;
    this.wasHeld = this.o.held();
    if (!this.running) return;
    let wait = LOOK_MS;
    if (this.wasHeld || !this.finished()) this.restSince = null;
    else {
      this.restSince ??= now;
      const left = this.restSince + PAGE_PAUSE_MS - now;
      if (left <= 0) {
        // Shows another page (page() starts its count) or switches this off.
        this.restSince = null;
        this.o.next();
        return;
      }
      wait = Math.min(wait, left);
    }
    this.timer = this.o.clock.later(() => { this.timer = null; this.look(); }, wait);
  }

  /** The introduction closed: no timer is left. */
  stop(): void {
    this.set(false);
  }

  private finished(): boolean {
    if (this.o.moving() || this.seen < this.length) return false;
    return !this.o.reading() || this.seen >= this.length + VOICE_LATE_MS;
  }
}
