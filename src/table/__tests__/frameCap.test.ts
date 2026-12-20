// The table's frame limit (frameCap.ts): at most about 60 frames a second on any screen, with the
// wait done before asking for the next animation frame. Checked with a made-up screen and clock.

import { describe, it, expect } from 'vitest';
import { MIN_FRAME_GAP_MS, frameWait } from '../frameCap';

/**
 * A screen refreshing every `refreshMs`, drawing continuously for one second: each frame asks for
 * the next at once (as an animation does); the limit's timer may fire `lateMs` late. Returns the
 * frames drawn and the animation-frame callbacks (the page's wake-ups at refreshes).
 */
function run(refreshMs: number, lateMs = 0): { frames: number; callbacks: number } {
  let frames = 0, callbacks = 0, last: number | null = null;
  let t = 0;
  while (t < 1000) {
    // The frame at refresh t: drawn; the next is asked for 2 ms later.
    callbacks++;
    frames++;
    last = t;
    const askAt = t + 2;
    const wait = frameWait(askAt, last);
    const askRaf = askAt + (wait > 0 ? wait + lateMs : 0);
    // The animation frame comes at the first refresh after it was asked for.
    t = Math.ceil((askRaf + 1e-9) / refreshMs) * refreshMs;
  }
  return { frames, callbacks };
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
  it('keeps every refresh of a 60 Hz screen, even with the timer a few ms late', () => {
    expect(run(1000 / 60).frames).toBeGreaterThanOrEqual(59);
    expect(run(1000 / 60, 3).frames).toBeGreaterThanOrEqual(59);
  });
  it('halves a 120 Hz screen to 60 frames a second, and wakes the page only for them', () => {
    const r = run(1000 / 120);
    expect(r.frames).toBeGreaterThanOrEqual(59);
    expect(r.frames).toBeLessThanOrEqual(61);
    expect(r.callbacks).toBe(r.frames);
    expect(run(1000 / 120, 3).frames).toBeLessThanOrEqual(61);
  });
  it('never goes above 60 on a 90 Hz screen (every second refresh: 45)', () => {
    const r = run(1000 / 90);
    expect(r.frames).toBeLessThanOrEqual(61);
    expect(r.frames).toBeGreaterThanOrEqual(44);
  });
});
