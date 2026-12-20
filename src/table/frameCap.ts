// The table's frame limit: at most about 60 pictures a second on every screen. A phone with a
// 120 Hz screen would otherwise redraw the board 120 times a second while a finger drags or a
// piece flies, twice the work for nothing a player can see. The whole frame waits, not only the
// drawing: the next animation frame is asked for only once the gap has passed (a timer bridges the
// wait), so the page is not woken at every refresh just to skip it.
//
// The gap is a little under 1/60 s, so a 60 Hz screen keeps every refresh even when the timer fires
// a few milliseconds late. A 120 Hz screen gets every second refresh (60 a second), a 90 Hz screen
// every second refresh too (45 a second: the even step at or under 60), a 144 Hz screen every
// second (72 a second). Everything on the table moves by the clock, so fewer frames never slow it.

/** The shortest time from one frame's start to the next (ms), measured on the animation-frame clock. */
export const MIN_FRAME_GAP_MS = 12.5;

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
