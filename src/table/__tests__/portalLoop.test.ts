// When the Teleporters' portals are redrawn by themselves (a few frames a second): only while the
// table can be seen. The game guide covers the whole table when it is open over a game or a
// replay, so the portals rest until it closes (the guide says when it opens and closes).

import { describe, it, expect } from 'vitest';
import { PORTAL_AWAKE_MS, PORTAL_EASE_MS, portalAdvance, portalAwake, portalRate, portalsRun } from '../portal';
import { isGuideOpen, onGuideOpen, setGuideOpen } from '../../ui/guide/open';

const base = { portals: 2, visible: true, swirl: true, disposed: false, contextLost: false, covered: false, awake: true };

describe('the portals\' slow redraw', () => {
  it('runs with a Teleporter on a visible table', () => {
    expect(portalsRun(base)).toBe(true);
  });
  it('rests while the guide (or anything else covering the whole table) is over it', () => {
    expect(portalsRun({ ...base, covered: true })).toBe(false);
  });
  it('rests as before: no Teleporter, page hidden, setting off, table gone, context lost', () => {
    for (const k of [{ portals: 0 }, { visible: false }, { swirl: false }, { disposed: true }, { contextLost: true }]) {
      expect(portalsRun({ ...base, ...k })).toBe(false);
    }
  });
  it('rests once nothing has happened on the table and nobody has touched the page for a while', () => {
    expect(portalsRun({ ...base, awake: false })).toBe(false);
  });
});

describe('the portals come to rest when nobody looks after the table (battery)', () => {
  const END = PORTAL_AWAKE_MS + PORTAL_EASE_MS;
  it('turn at full speed for PORTAL_AWAKE_MS after a change or touch, slow down, then stop', () => {
    expect(portalRate(0)).toBe(1);
    expect(portalRate(PORTAL_AWAKE_MS)).toBe(1);
    expect(portalRate(PORTAL_AWAKE_MS + PORTAL_EASE_MS / 2)).toBeCloseTo(0.5);
    expect(portalRate(END)).toBe(0);
    expect(portalRate(END + 60_000)).toBe(0);
    expect(portalAwake(END - 1)).toBe(true);
    expect(portalAwake(END)).toBe(false);
  });
  it('move their clock by real time while awake, whatever the frame rate', () => {
    // Fifteen frames a second or sixty: the same swirl time after one second.
    let a = 0, b = 0;
    for (let t = 0; t < 1000; t += 1000 / 15) a += portalAdvance(t, Math.min(1000, t + 1000 / 15), 0);
    for (let t = 0; t < 1000; t += 1000 / 60) b += portalAdvance(t, Math.min(1000, t + 1000 / 60), 0);
    expect(a).toBeCloseTo(1000, 6);
    expect(b).toBeCloseTo(1000, 6);
  });
  it('slow smoothly and then stand still: the slowing adds half the easing time, rest adds nothing', () => {
    expect(portalAdvance(PORTAL_AWAKE_MS, END, 0)).toBeCloseTo(PORTAL_EASE_MS / 2);
    expect(portalAdvance(END, END + 10_000, 0)).toBe(0);
    // In steps it adds up to the same.
    let sum = 0;
    for (let t = PORTAL_AWAKE_MS; t < END; t += 100) sum += portalAdvance(t, t + 100, 0);
    expect(sum).toBeCloseTo(PORTAL_EASE_MS / 2);
  });
  it('turn again from where they stopped after a new touch, at full speed at once', () => {
    const touch = END + 30_000;
    expect(portalAdvance(touch, touch + 500, touch)).toBeCloseTo(500);
    // A touch between two frames: the table banks the time up to the touch with the old activity
    // (at rest: nothing), then counts on from the touch.
    expect(portalAdvance(touch - 200, touch, 0) + portalAdvance(touch, touch + 300, touch)).toBeCloseTo(300);
  });
  it('never move backwards', () => {
    expect(portalAdvance(500, 400, 0)).toBe(0);
  });
});

describe('the guide says when it opens and closes', () => {
  it('tells every watcher once per change, and stops telling one that left', () => {
    const seen: boolean[] = [];
    const off = onGuideOpen(on => seen.push(on));
    expect(isGuideOpen()).toBe(false);
    setGuideOpen(true);
    setGuideOpen(true); // no change: nothing told
    expect(isGuideOpen()).toBe(true);
    setGuideOpen(false);
    off();
    setGuideOpen(true);
    expect(seen).toEqual([true, false]);
    setGuideOpen(false);
  });
});
