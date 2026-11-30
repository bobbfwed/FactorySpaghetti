// The turn reminder's clock: time stamps, not ticks, so it holds up in a hidden tab.

import { describe, it, expect } from 'vitest';
import type { ReminderClock } from '../timing';
import { IDLE, REMINDER_MS, check, dueAt, noteInput, setWaiting } from '../timing';

const S = 1_000; // a second

/** Run the checks a page would make at these times; the times a reminder fired. */
function firesAt(c: ReminderClock, times: number[]): { clock: ReminderClock; fired: number[] } {
  const fired: number[] = [];
  for (const t of times) {
    const r = check(c, t);
    c = r.clock;
    if (r.fire) fired.push(t);
  }
  return { clock: c, fired };
}

describe('turn reminder timing', () => {
  it('waits 45 seconds', () => {
    expect(REMINDER_MS).toBe(45_000);
  });

  it('gives the first reminder 45 s after the game began waiting, not before', () => {
    const c = setWaiting(IDLE, true, 10 * S);
    expect(dueAt(c)).toBe(55 * S);
    expect(check(c, 54.9 * S).fire).toBe(false);
    const r = check(c, 55 * S);
    expect(r.fire).toBe(true);
    expect(r.clock).toMatchObject({ waiting: true, since: 10 * S, fired: 1, showing: true });
  });

  it('repeats every 45 s while nothing happens', () => {
    const c = setWaiting(IDLE, true, 0);
    const { fired, clock } = firesAt(c, [44 * S, 45 * S, 60 * S, 89 * S, 90 * S, 134 * S, 135 * S]);
    expect(fired).toEqual([45 * S, 90 * S, 135 * S]);
    expect(clock).toMatchObject({ fired: 3 });
  });

  it('starts the time again on every input, and an input ends a shown reminder', () => {
    let c = setWaiting(IDLE, true, 0);
    c = noteInput(c, 30 * S);
    expect(check(c, 45 * S).fire).toBe(false);
    expect(dueAt(c)).toBe(75 * S);
    c = check(c, 75 * S).clock;
    expect(c).toMatchObject({ showing: true, fired: 1 });
    c = noteInput(c, 80 * S);
    expect(c).toMatchObject({ showing: false, fired: 0, lastInput: 80 * S });
    expect(dueAt(c)).toBe(125 * S);
  });

  it('a change that leaves the player waited for does not restart the time', () => {
    const c = setWaiting(IDLE, true, 0);
    expect(setWaiting(c, true, 30 * S)).toBe(c);
  });

  it('stops when the game no longer waits for the player', () => {
    let c = setWaiting(IDLE, true, 0);
    c = check(c, 45 * S).clock;
    c = setWaiting(c, false, 50 * S);
    expect(c).toEqual(IDLE);
    expect(dueAt(c)).toBeNull();
    expect(check(c, 500 * S).fire).toBe(false);
    // Input while not waited for changes nothing.
    expect(noteInput(c, 60 * S)).toBe(c);
    // Waiting again starts afresh.
    c = setWaiting(c, true, 100 * S);
    expect(dueAt(c)).toBe(145 * S);
  });

  it('a late check after a hidden tab gives one reminder, then counts 45 s from then', () => {
    const c = setWaiting(IDLE, true, 0);
    // The tab was hidden and its timers held back: the first check comes after five minutes.
    const r = check(c, 300 * S);
    expect(r.fire).toBe(true);
    expect(r.clock).toMatchObject({ fired: 1 });
    expect(check(r.clock, 301 * S).fire).toBe(false);
    expect(dueAt(r.clock)).toBe(345 * S);
  });

  it('turning the switch off is the same as not waiting (the page passes waiting && on)', () => {
    let c = setWaiting(IDLE, true, 0);
    c = check(c, 45 * S).clock;
    const pageWaits = (waiting: boolean, on: boolean): boolean => waiting && on;
    c = setWaiting(c, pageWaits(true, false), 46 * S);
    expect(c).toEqual(IDLE);
    expect(check(c, 200 * S).fire).toBe(false);
  });

  it('can run with a shorter period (the dev page)', () => {
    const c = setWaiting(IDLE, true, 0);
    expect(dueAt(c, 3 * S)).toBe(3 * S);
    expect(check(c, 3 * S, 3 * S).fire).toBe(true);
  });
});
