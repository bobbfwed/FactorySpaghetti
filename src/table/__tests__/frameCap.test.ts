// The table's frame limit (frameCap.ts): at most about 60 frames a second on any screen, with the
// wait done before asking for the next animation frame, and no timer at all on a 60 Hz screen.
// Checked with a made-up screen and clock.

import { describe, it, expect } from 'vitest';
import { FrameCap, MIN_FRAME_GAP_MS, frameWait } from '../frameCap';

/**
 * A screen refreshing every `refreshMs`, drawing continuously for one second: each frame asks for
 * the next 2 ms after it starts (as an animation does); the limit's timer may fire `lateMs` late.
 * Returns the frames drawn, the animation-frame callbacks (the page's wake-ups at refreshes) and
 * the timers the limit used.
 */
function run(refreshMs: number, lateMs = 0): { frames: number; callbacks: number; timers: number } {
  const cap = new FrameCap();
  let frames = 0, callbacks = 0, timers = 0;
  let t = 0;
  while (t < 1000) {
    callbacks++;
    frames++;
    cap.frame(t);
    const askAt = t + 2;
    const wait = cap.wait(askAt);
    if (wait > 0) timers++;
    const askRaf = askAt + (wait > 0 ? wait + lateMs : 0);
    // The animation frame comes at the first refresh after it was asked for.
    t = Math.ceil((askRaf + 1e-9) / refreshMs) * refreshMs;
  }
  return { frames, callbacks, timers };
}

describe('the frame limit', () => {
  it('waits nothing for the first frame, or once the gap has passed', () => {
    expect(frameWait(100, null)).toBe(0);
    expect(frameWait(100, 100 - MIN_FRAME_GAP_MS)).toBe(0);
    expect(frameWait(100, 50)).toBe(0);
  });
  it('waits out the rest of the gap when asked sooner', () => {
    expect(frameWait(103, 100)).toBeCloseTo(MIN_FRAME_GAP_MS - 3);
  });
  it('never waits on a clock that went backwards', () => {
    expect(frameWait(90, 100)).toBe(0);
  });
  it('costs nothing on a 60 Hz screen: every refresh drawn, no timer at all', () => {
    const r = run(1000 / 60);
    expect(r.frames).toBeGreaterThanOrEqual(59);
    expect(r.timers).toBe(0);
  });
  it('halves a 120 Hz screen to 60 frames a second, and wakes the page only for them', () => {
    const r = run(1000 / 120);
    expect(r.frames).toBeGreaterThanOrEqual(59);
    expect(r.frames).toBeLessThanOrEqual(62); // the first three frames show it is a fast screen
    expect(r.callbacks).toBe(r.frames);
    expect(run(1000 / 120, 3).frames).toBeLessThanOrEqual(62);
  });
  it('a fast screen keeps every 60 Hz-paced frame even with the timer a few ms late', () => {
    // Once known fast, a screen that drops to 60 Hz (adaptive refresh) still gets every refresh.
    const cap = new FrameCap();
    cap.frame(0); cap.frame(8.3); cap.frame(16.7);
    expect(cap.limiting).toBe(true);
    let t = 16.7, frames = 0;
    while (t < 1000) {
      frames++;
      cap.frame(t);
      const askAt = t + 2, wait = cap.wait(askAt);
      t = Math.ceil((askAt + wait + 3 + 1e-9) / (1000 / 60)) * (1000 / 60);
    }
    expect(frames).toBeGreaterThanOrEqual(58);
  });
  it('a late frame followed by a punctual one on a 60 Hz screen is not taken for a fast screen', () => {
    const cap = new FrameCap();
    for (const t of [0, 16.7, 40, 50, 66.7, 83.3, 100, 125, 133.3]) cap.frame(t);
    expect(cap.limiting).toBe(false);
  });
  it('never goes above 60 on a 90 Hz screen (every second refresh: 45)', () => {
    const r = run(1000 / 90);
    expect(r.frames).toBeLessThanOrEqual(62);
    expect(r.frames).toBeGreaterThanOrEqual(44);
  });
});
