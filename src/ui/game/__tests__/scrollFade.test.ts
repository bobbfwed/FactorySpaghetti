// The phone's bar never shows a line cut in half without a sign (scrollFade.ts): a scrolling part
// with more below what it shows is marked for its fade (and unmarked once scrolled to the end), and
// the bar at rest stops at the bottom of a whole line.

import { describe, expect, it } from 'vitest';
import { moreBelow, syncFade, wholeLines } from '../scrollFade';

describe('more below what a scrolling part shows', () => {
  it('holds more: marked; scrolled to the end, or all of it shown: not', () => {
    expect(moreBelow({ scrollHeight: 200, clientHeight: 100, scrollTop: 0 })).toBe(true);
    expect(moreBelow({ scrollHeight: 200, clientHeight: 100, scrollTop: 50 })).toBe(true);
    expect(moreBelow({ scrollHeight: 200, clientHeight: 100, scrollTop: 100 })).toBe(false);
    expect(moreBelow({ scrollHeight: 100, clientHeight: 100, scrollTop: 0 })).toBe(false);
    // A pixel or two of rounding is not "more".
    expect(moreBelow({ scrollHeight: 102, clientHeight: 100, scrollTop: 0 })).toBe(false);
  });

  it('the mark is set and taken away on the element', () => {
    const el = { scrollHeight: 200, clientHeight: 100, scrollTop: 0, dataset: {} as Record<string, string> };
    syncFade(el as unknown as HTMLElement);
    expect(el.dataset.more).toBe('below');
    el.scrollTop = 100;
    syncFade(el as unknown as HTMLElement);
    expect(el.dataset.more).toBeUndefined();
  });
});

describe('the bar at rest stops at the bottom of a whole line', () => {
  // A countdown chip ending at 40, then lines of 20 px ending at 62, 82, 102, 122.
  const bottoms = [40, 62, 82, 102, 122];

  it('the room ends inside a line: the height of the lines above it', () => {
    expect(wholeLines(bottoms, 95)).toBe(82);
    expect(wholeLines(bottoms, 70)).toBe(62);
  });

  it('the room ends exactly on a line\'s bottom (or within half a pixel): kept', () => {
    expect(wholeLines(bottoms, 102)).toBe(102);
    expect(wholeLines(bottoms, 101.6)).toBe(102);
  });

  it('only the countdown fits: the countdown; not even that: the room as it is', () => {
    expect(wholeLines(bottoms, 50)).toBe(40);
    expect(wholeLines(bottoms, 30)).toBe(30);
    expect(wholeLines([], 30)).toBe(30);
  });

  it('a line ending between two pixels: rounded down, so no pixel of the next line\'s box shows', () => {
    expect(wholeLines([46.5, 66.5, 86.8], 68)).toBe(66);
  });

  it('lines in any order (several text pieces side by side)', () => {
    expect(wholeLines([82, 40, 122, 62, 102], 110)).toBe(102);
  });
});
