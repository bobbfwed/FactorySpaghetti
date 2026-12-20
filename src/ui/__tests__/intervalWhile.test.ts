// Timers that run only while they have something to do (battery, 2026-12-20): intervalWhile.ts, and
// the "Ten seconds left" watcher built on it, which used to tick twice a second for the page's
// whole life, also on the start menu. Checked with a made-up clock.

import { describe, expect, it } from 'vitest';
import { intervalWhile, type IntervalTimers } from '../intervalWhile';
import { createTenSecondsWatch } from '../voice/watch';
import type { AppController } from '../../app/controller';
import type { Room } from '../../session/room';

/** A made-up clock: intervals by id, run by advance(). */
function fakeTimers(): IntervalTimers & { advance(ms: number): void; readonly live: number } {
  let now = 0, next = 1;
  const all = new Map<number, { fn: () => void; ms: number; due: number }>();
  return {
    setInterval(fn, ms): number { const id = next++; all.set(id, { fn, ms, due: now + ms }); return id; },
    clearInterval(h): void { all.delete(h as number); },
    advance(ms): void {
      const end = now + ms;
      for (;;) {
        let first: [number, { fn: () => void; ms: number; due: number }] | null = null;
        for (const e of all) if (e[1].due <= end && (!first || e[1].due < first[1].due)) first = e;
        if (!first) break;
        now = first[1].due;
        first[1].due += first[1].ms;
        first[1].fn();
      }
      now = end;
    },
    get live(): number { return all.size; },
  };
}

function changes(): { subscribe(fn: () => void): () => void; emit(): void; readonly listeners: number } {
  const fns = new Set<() => void>();
  return {
    subscribe: (fn) => { fns.add(fn); return () => { fns.delete(fn); }; },
    emit: (): void => { for (const f of [...fns]) f(); },
    get listeners(): number { return fns.size; },
  };
}

describe('a timer that runs only while it has something to do', () => {
  it('starts when wanted, ticks, stops at the next change or tick that finds nothing to do', () => {
    const t = fakeTimers(), c = changes();
    let wanted = false, ticks = 0, stops = 0;
    const w = intervalWhile({ subscribe: c.subscribe, wanted: () => wanted, tick: () => { ticks++; }, ms: 500, timers: t, stopped: () => { stops++; } });
    expect(w.running).toBe(false);
    t.advance(5000);
    expect(ticks).toBe(0);
    wanted = true;
    c.emit();
    expect(w.running).toBe(true);
    t.advance(2000);
    expect(ticks).toBe(4);
    // Nothing to do any more: the next tick stops it without ticking.
    wanted = false;
    t.advance(500);
    expect(ticks).toBe(4);
    expect(w.running).toBe(false);
    expect(t.live).toBe(0);
    expect(stops).toBe(1);
    // Wanted again, then a change that ends it.
    wanted = true;
    c.emit();
    wanted = false;
    c.emit();
    expect(t.live).toBe(0);
    expect(stops).toBe(2);
  });
  it('can tick at once when it starts; never two timers; dispose stops and stops listening', () => {
    const t = fakeTimers(), c = changes();
    let ticks = 0;
    const w = intervalWhile({ subscribe: c.subscribe, wanted: () => true, tick: () => { ticks++; }, ms: 1000, timers: t, tickOnStart: true });
    expect(ticks).toBe(1);
    c.emit(); c.emit();
    expect(t.live).toBe(1);
    w.dispose();
    expect(t.live).toBe(0);
    expect(c.listeners).toBe(0);
  });
  it('a failing wanted() counts as nothing to do', () => {
    const t = fakeTimers(), c = changes();
    const w = intervalWhile({ subscribe: c.subscribe, wanted: () => { throw new Error('x'); }, tick: () => undefined, ms: 1000, timers: t });
    expect(w.running).toBe(false);
  });
});

describe('the "Ten seconds left" watcher has no timer unless a time limit runs against this player', () => {
  const room = {
    phase: 'playing', hold: false, opDeadline: null, roundEndDeadline: null,
    seats: [{ index: 0, kind: 'human', autopilot: false }, { index: 1, kind: 'human', autopilot: false }],
    game: { gameOver: false, phase: 'actions', turnOrder: [0, 1], activePlayerIndex: 0, round: 1 },
  } as unknown as Room;

  function fakeCtrl(): { ctrl: AppController; set(p: { screen?: string; room?: Room | null }): void } {
    const c = changes();
    let screen = 'menu';
    let r: Room | null = null;
    const ctrl = {
      get screen() { return screen; },
      get room() { return r; },
      get state() { return { autoplay: false, connection: 'online' }; },
      get mySeat() { return 0; },
      msLeft: () => 60_000,
      subscribe: c.subscribe,
    } as unknown as AppController;
    return { ctrl, set: (p): void => { if (p.screen !== undefined) screen = p.screen; if (p.room !== undefined) r = p.room; c.emit(); } };
  }

  it('none on the start menu, in a game without limits or on another player\'s clock; one while my limit runs', () => {
    const t = fakeTimers();
    const f = fakeCtrl();
    const stop = createTenSecondsWatch(f.ctrl, t);
    expect(t.live).toBe(0);
    f.set({ screen: 'game', room });
    expect(t.live).toBe(0);
    f.set({ room: { ...room, stepDeadline: { seat: 1, at: 90_000 } } as Room });
    expect(t.live).toBe(0);
    f.set({ room: { ...room, stepDeadline: { seat: 0, at: 90_000 } } as Room });
    expect(t.live).toBe(1);
    t.advance(3000);
    expect(t.live).toBe(1);
    // My step is done: the limit goes, and so does the timer.
    f.set({ room });
    expect(t.live).toBe(0);
    // Back to the menu with a limit still in the last room: nothing.
    f.set({ room: { ...room, stepDeadline: { seat: 0, at: 90_000 } } as Room });
    f.set({ screen: 'menu' });
    expect(t.live).toBe(0);
    stop();
  });
});
