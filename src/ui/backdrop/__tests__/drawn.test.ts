// Waiting for the start menu's board to be on the screen before it fades in (drawn.ts whenDrawn), and
// the classes on <html> that start the fade (showBoardClasses), with a fake page: frames run by hand,
// a class list, a WebGL context that is either missing or a fake fence.

import { describe, it, expect } from 'vitest';
import { WARM_GAP_MS, WARM_MAX_FRAMES, WARM_STEADY, showBoardClasses, whenDrawn, type DrawnPage } from '../drawn';

class FakePage implements DrawnPage {
  private seq = 0;
  frames = new Map<number, (now: number) => void>();
  cancelled: number[] = [];
  set = new Set<string>();
  log: string[] = [];
  glNow: WebGL2RenderingContext | null = null;
  classes = {
    add: (...c: string[]): void => { for (const x of c) { this.set.add(x); this.log.push(`+${x}`); } },
    remove: (...c: string[]): void => { for (const x of c) { if (this.set.delete(x)) this.log.push(`-${x}`); } },
    contains: (c: string): boolean => this.set.has(c),
  };
  raf(fn: (now: number) => void): number { const id = ++this.seq; this.frames.set(id, fn); return id; }
  cancelRaf(id: number): void { this.cancelled.push(id); this.frames.delete(id); }
  gl(): WebGL2RenderingContext | null { return this.glNow; }
  /** Run the frames asked for so far, at time `now`. */
  frame(now: number): void { const f = [...this.frames]; this.frames.clear(); for (const [, fn] of f) fn(now); }
}

/** The table's frame listeners (Table.onFrame). */
function fakeTable(): { onFrame: (fn: () => void) => () => void; draw: () => void; listeners: Set<() => void> } {
  const listeners = new Set<() => void>();
  return {
    listeners,
    onFrame: (fn) => { listeners.add(fn); return (): void => { listeners.delete(fn); }; },
    draw: (): void => { for (const fn of [...listeners]) fn(); },
  };
}

describe('whenDrawn', () => {
  it('without WebGL 2: after the table draws, bd-warm goes on, and the callback comes once, after steady frames', () => {
    const page = new FakePage();
    const t = fakeTable();
    let calls = 0;
    whenDrawn(t.onFrame, page, () => { calls++; });
    // Nothing before the table has drawn a frame.
    page.frame(1000);
    expect(page.frames.size).toBe(0);
    expect(page.set.has('bd-warm')).toBe(false);
    t.draw();
    expect(t.listeners.size).toBe(0);
    // The frame after the draw: finished (no fence to ask); the warm-up starts.
    page.frame(1016);
    expect(page.set.has('bd-warm')).toBe(true);
    expect(calls).toBe(0);
    let now = 1032;
    for (let i = 0; i < WARM_STEADY; i++) { page.frame(now); now += 16; }
    expect(calls).toBe(0);
    page.frame(now);
    expect(calls).toBe(1);
    // The frame loop has stopped; a later draw changes nothing.
    expect(page.frames.size).toBe(0);
    t.draw();
    page.frame(now + 16);
    expect(calls).toBe(1);
  });

  it('frames that do not come steadily: the warm-up waits, at most WARM_MAX_FRAMES frames', () => {
    const page = new FakePage();
    const t = fakeTable();
    let calls = 0;
    whenDrawn(t.onFrame, page, () => { calls++; });
    t.draw();
    page.frame(1000);
    let now = 1000;
    for (let i = 0; i < WARM_MAX_FRAMES - 1; i++) { now += WARM_GAP_MS + 30; page.frame(now); }
    expect(calls).toBe(0);
    now += WARM_GAP_MS + 30;
    page.frame(now);
    expect(calls).toBe(1);
    expect(page.frames.size).toBe(0);
  });

  it('cancelling takes bd-warm away and stops the frame loop; the callback never comes', () => {
    const page = new FakePage();
    const t = fakeTable();
    let calls = 0;
    const cancel = whenDrawn(t.onFrame, page, () => { calls++; });
    t.draw();
    page.frame(1000);
    page.frame(1016);
    expect(page.set.has('bd-warm')).toBe(true);
    const pending = [...page.frames.keys()];
    expect(pending).toHaveLength(1);
    cancel();
    expect(page.set.has('bd-warm')).toBe(false);
    expect(page.cancelled).toEqual(pending);
    expect(page.frames.size).toBe(0);
    for (let k = 0; k < 20; k++) page.frame(1032 + 16 * k);
    expect(calls).toBe(0);
  });

  it('cancelled before the table draws: no frame listener is left behind', () => {
    const page = new FakePage();
    const t = fakeTable();
    const cancel = whenDrawn(t.onFrame, page, () => undefined);
    expect(t.listeners.size).toBe(1);
    cancel();
    expect(t.listeners.size).toBe(0);
    expect(page.log).toEqual([]);
  });

  it('with WebGL 2: waits for the GPU fence, then deletes it', () => {
    const page = new FakePage();
    const t = fakeTable();
    let status = 0;
    const deleted: unknown[] = [];
    const fence = { fence: 1 };
    page.glNow = {
      SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, UNSIGNALED: 3, SIGNALED: 4,
      fenceSync: () => fence,
      flush: () => undefined,
      getSyncParameter: () => status,
      deleteSync: (f: unknown) => { deleted.push(f); },
    } as unknown as WebGL2RenderingContext;
    status = 3;
    let calls = 0;
    whenDrawn(t.onFrame, page, () => { calls++; });
    t.draw();
    // The graphics card is still at work: frame after frame, no warm-up yet.
    for (let k = 0; k < 5; k++) page.frame(1000 + 16 * k);
    expect(page.set.has('bd-warm')).toBe(false);
    expect(deleted).toEqual([]);
    status = 4;
    page.frame(1100);
    expect(deleted).toEqual([fence]);
    expect(page.set.has('bd-warm')).toBe(true);
    for (let k = 1; k <= WARM_STEADY + 1; k++) page.frame(1100 + 16 * k);
    expect(calls).toBe(1);
  });
});

describe('showBoardClasses', () => {
  it('after the warm-up: bd-on replaces bd-warm, without working the style out again', () => {
    const page = new FakePage();
    page.classes.add('bd-warm');
    page.log = [];
    let flushes = 0;
    showBoardClasses(page.classes, true, () => { flushes++; });
    expect(flushes).toBe(0);
    expect([...page.set]).toEqual(['bd-on']);
  });

  it('without the warm-up (the safety limit ran out): bd-warm first and the style worked out, then bd-on', () => {
    const page = new FakePage();
    showBoardClasses(page.classes, true, () => { page.log.push('flush'); });
    expect(page.log).toEqual(['+bd-warm', 'flush', '+bd-on', '-bd-warm']);
    expect([...page.set]).toEqual(['bd-on']);
  });

  it('off: both classes go, at once', () => {
    const page = new FakePage();
    page.classes.add('bd-on', 'bd-warm');
    let flushes = 0;
    showBoardClasses(page.classes, false, () => { flushes++; });
    expect(flushes).toBe(0);
    expect(page.set.size).toBe(0);
  });
});
