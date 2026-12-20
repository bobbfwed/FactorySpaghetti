// The table's frame limit: at most about 60 pictures a second on every screen. A phone with a
// 120 Hz screen would otherwise redraw the board 120 times a second while a finger drags or a
// piece flies, twice the work for nothing a player can see. The whole frame waits, not only the
// drawing: on such a screen the next animation frame is asked for only once the gap has passed (a
// timer bridges the wait), so the page is not woken at every refresh just to skip it.
//
// The rule: the limit starts only when two frames in a row come less than FAST_GAP_MS apart (a
// screen faster than about 105 Hz); until then no timer is used at all, so a screen of 60 Hz, or
// 90 Hz (left alone at 90), costs nothing. While it limits, every PROBE_EVERY-th frame is asked for
// without waiting, to look at the screen again: a gap of SLOW_GAP_MS or more without a wait (the
// screen went back to 60 Hz, as adaptive phone screens do, or the table rested) ends the limit,
// and the screen is measured again from there.
//
// The gap waited out is a little under 1/60 s, so the frame still lands on the next refresh when the
// timer fires a few milliseconds late. A 120 Hz screen gets every second refresh (about 60 a
// second), a 144 Hz screen every second one too (72 a second). Everything on the table moves by the
// clock, so fewer frames never slow it.

/** The shortest time from one frame's start to the next (ms), measured on the animation-frame clock. */
export const MIN_FRAME_GAP_MS = 12.5;
/** Frames closer together than this (ms), twice in a row, show a screen faster than about 105 Hz. */
export const FAST_GAP_MS = 9.5;
/** A gap of at least this (ms) on a frame asked for without waiting ends the limit. */
export const SLOW_GAP_MS = 15;
/** While limiting, every this many frames one is asked for without waiting (to look again). */
export const PROBE_EVERY = 30;

/**
 * How long to wait before asking for the next animation frame (ms; 0: ask now). `now` and
 * `lastFrameAt` are on the same clock (performance.now() and the animation-frame timestamps are).
 */
export function frameWait(now: number, lastFrameAt: number | null, gap = MIN_FRAME_GAP_MS): number {
  if (lastFrameAt === null) return 0;
  const since = now - lastFrameAt;
  // A clock that went backwards (a test, a restored page): never wait on it.
  if (since < 0 || since >= gap) return 0;
  return gap - since;
}

/** The limit's memory: when the last frame started, and whether the screen proved faster than the limit. */
export class FrameCap {
  private last: number | null = null;
  private fast = false;
  /** Short frame gaps (under FAST_GAP_MS) in a row. */
  private short = 0;
  /** The next frame was asked for after a wait of the limit (its gap says nothing about the screen). */
  private waited = false;
  /** Frames since the limit last looked at the screen without waiting. */
  private sinceProbe = 0;

  constructor(private readonly gap = MIN_FRAME_GAP_MS) {}

  /** The limit is on: the screen proved faster than about 105 Hz and has not been seen slower since. */
  get limiting(): boolean { return this.fast; }

  /** A frame starts, at this animation-frame timestamp. */
  frame(stamp: number): void {
    if (this.last !== null && !this.waited) {
      const dt = stamp - this.last;
      if (dt >= SLOW_GAP_MS) { this.fast = false; this.short = 0; } else {
        // Twice in a row: once can be a late frame followed by a punctual one.
        this.short = dt > 0 && dt < FAST_GAP_MS ? this.short + 1 : 0;
        if (this.short >= 2) this.fast = true;
      }
    }
    this.waited = false;
    this.last = stamp;
  }

  /** How long to wait (ms) before asking for the next animation frame, asked at `now`. */
  wait(now: number): number {
    if (!this.fast) return 0;
    if (++this.sinceProbe >= PROBE_EVERY) { this.sinceProbe = 0; return 0; }
    const w = frameWait(now, this.last, this.gap);
    this.waited = w > 0;
    return w;
  }
}
