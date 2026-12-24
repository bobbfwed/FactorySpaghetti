// The double-tap guard: a control that just changed under the finger does not take the press.

import { describe, it, expect } from 'vitest';
import { CLICK_AFTER_UP_MS, PRESS_WINDOW_MS, allowPress, clickCounts, observe, startedOnControl, type ClickFacts, type Control } from '../pressGuard';

const loose = { strict: false, stateChangedAt: -1e9 };

describe('press guard', () => {
  it('keeps the record while the key is unchanged and restarts it when the key changes', () => {
    const a = observe(undefined, 'primary:Roll 1 die', 100);
    expect(observe(a, 'primary:Roll 1 die', 900)).toBe(a);
    expect(observe(a, 'primary:Done with actions', 900)).toEqual({ key: 'primary:Done with actions', since: 900, appeared: false });
    expect(a.appeared).toBe(true);
  });

  it('ignores a press on a control whose key changed less than the window ago', () => {
    // Roll pressed at 1000; the button becomes "Done with actions" at 1100; second tap at 1150.
    const seen = observe(observe(undefined, 'primary:Roll', 0), 'primary:Done with actions', 1100);
    expect(allowPress(seen, 'primary:Done with actions', 1150, loose)).toBe(false);
    expect(allowPress(seen, 'primary:Done with actions', 1100 + PRESS_WINDOW_MS, loose)).toBe(true);
  });

  it('allows the same unchanged control twice in quick succession (buying two belts)', () => {
    const seen = observe(undefined, 'bank:buyBelt', 0);
    expect(allowPress(seen, 'bank:buyBelt', 2000, loose)).toBe(true);
    // The belt was bought (state advanced) but the bank is not strict: still allowed.
    expect(allowPress(seen, 'bank:buyBelt', 2100, { strict: false, stateChangedAt: 2080 })).toBe(true);
  });

  it('strict controls also wait out a change of the displayed state', () => {
    const seen = observe(undefined, 'confirm:place', 0);
    expect(allowPress(seen, 'confirm:place', 5000, { strict: true, stateChangedAt: 4900 })).toBe(false);
    expect(allowPress(seen, 'confirm:place', 5000, { strict: true, stateChangedAt: 5000 - PRESS_WINDOW_MS })).toBe(true);
  });

  it('a prompt sliding into the place of the one just answered does not take the second tap', () => {
    const first = observe(undefined, 'op:s0-plateFact-1:run', 0);
    const second = observe(first, 'op:s0-plateFact-4:run', 3000);
    expect(allowPress(second, 'op:s0-plateFact-4:run', 3100, { strict: true, stateChangedAt: 0 })).toBe(false);
  });

  it('a press on a control never observed, or showing another key than observed, is ignored', () => {
    expect(allowPress(undefined, 'x', 1000, loose)).toBe(false);
    expect(allowPress(observe(undefined, 'a', 0), 'b', 1000, loose)).toBe(false);
  });
});

describe('a control that has just appeared (0.1.12: a practised player clicks a menu entry in under 350 ms)', () => {
  // The player taps a building at (300, 400) at 1000; its menu appears at 1050; the entry is at (380, 420).
  const tapBuilding = { x: 300, y: 400, t: 1000 };
  const entry = observe(undefined, 'piece:m|menu:runCollect', 1050);

  it('a new menu entry pressed 100 ms after it appeared, 80 px from the previous press, goes through', () => {
    expect(allowPress(entry, 'piece:m|menu:runCollect', 1150, { ...loose, at: { x: 380, y: 400 }, prev: tapBuilding })).toBe(true);
  });

  it('the same entry pressed at the spot of the previous press (a double tap) is dropped', () => {
    expect(allowPress(entry, 'piece:m|menu:runCollect', 1150, { ...loose, at: { x: 305, y: 410 }, prev: tapBuilding })).toBe(false);
    // ... unless the previous press was longer ago than the window.
    expect(allowPress(entry, 'piece:m|menu:runCollect', 1150, { ...loose, at: { x: 305, y: 410 }, prev: { ...tapBuilding, t: 1150 - PRESS_WINDOW_MS } })).toBe(true);
    // No previous press at all: nothing to be the second tap of.
    expect(allowPress(entry, 'piece:m|menu:runCollect', 1150, { ...loose, at: { x: 305, y: 410 }, prev: null })).toBe(true);
  });

  it('a control changed in place is dropped within the window wherever the previous press was', () => {
    const changed = observe(observe(undefined, 'piece:m|menu:run', 0), 'piece:m|menu:collect', 1050);
    expect(changed.appeared).toBe(false);
    expect(allowPress(changed, 'piece:m|menu:collect', 1150, { ...loose, at: { x: 380, y: 400 }, prev: tapBuilding })).toBe(false);
  });

  it('strict controls are unchanged: a new primary button or prompt answer waits out the window', () => {
    const primary = observe(undefined, 'primary:Finish round-end steps', 1050);
    expect(allowPress(primary, 'primary:Finish round-end steps', 1150, { strict: true, stateChangedAt: -1e9, at: { x: 380, y: 400 }, prev: tapBuilding })).toBe(false);
    expect(allowPress(primary, 'primary:Finish round-end steps', 1050 + PRESS_WINDOW_MS, { strict: true, stateChangedAt: -1e9, at: { x: 380, y: 400 }, prev: tapBuilding })).toBe(true);
  });

  it('without a position (a click from the keyboard) a new control waits out the window as before', () => {
    expect(allowPress(entry, 'piece:m|menu:runCollect', 1150, loose)).toBe(false);
  });
});

describe('a press acts only for what it was meant for (0.2.04)', () => {
  const ENTRY = 'piece:b|about';
  const el = (): object => ({});
  const keyed = (name: string, e: object = el()): Control => ({ el: e, name, keyed: true });
  const plain = (name: string, e: object = el()): Control => ({ el: e, name, keyed: false });

  it('one tap on a building: its click, landing on the menu entry that appeared under the finger, is dropped', () => {
    // Finger down on the table at 1000, up at 1250; the menu is drawn at 1255; the click arrives at 1260.
    const entry = observe(undefined, ENTRY, 1255);
    const at = { x: 300, y: 400 };
    // The double-tap guard alone lets it through: no earlier press is near (the fault of 0.2.03).
    expect(allowPress(entry, ENTRY, 1260, { strict: false, stateChangedAt: -1e9, at, prev: null })).toBe(true);
    expect(startedOnControl({ control: null, upAt: 1250 }, keyed(ENTRY), 1260)).toBe(false);
    expect(startedOnControl({ control: null, upAt: 1250 }, plain('x|Close'), 1260)).toBe(false);
  });

  it('a press that began on "Roll" and ends on "Done with actions" is dropped, also on the same element; one that began on the same control counts', () => {
    const big = el();
    expect(startedOnControl({ control: keyed('primary:Roll 1 die', big), upAt: 5000 }, keyed('primary:Done with actions', big), 5005)).toBe(false);
    expect(startedOnControl({ control: keyed('primary:Done with actions'), upAt: 5000 }, keyed('primary:Done with actions'), 5005)).toBe(true);
  });

  it('a control without a key: the same element counts though its words changed under the finger (a countdown on a chip)', () => {
    const chip = el();
    expect(startedOnControl({ control: plain('chip|Bea 0:12', chip), upAt: 5000 }, plain('chip on|Bea 0:11', chip), 5005)).toBe(true);
  });

  it('a control without a key redrawn as another element of the same look counts; a different control does not', () => {
    expect(startedOnControl({ control: plain('round|Close'), upAt: 5000 }, plain('round|Close'), 5005)).toBe(true);
    expect(startedOnControl({ control: plain('round|Close'), upAt: 5000 }, plain('btn|Remove player'), 5005)).toBe(false);
    expect(startedOnControl({ control: plain('round|Close'), upAt: 5000 }, keyed(ENTRY), 5005)).toBe(false);
  });

  it('a click with no finger of its own (a screen reader, long after the last press) counts', () => {
    expect(startedOnControl(null, keyed(ENTRY), 5000)).toBe(true);
    expect(startedOnControl({ control: null, upAt: 5000 - CLICK_AFTER_UP_MS - 1 }, keyed(ENTRY), 5000)).toBe(true);
  });

  it('the decision of the click listener: both rules, a paused button, and a control without a key', () => {
    const at = { x: 10, y: 10 };
    const facts = (c: Control, over: Partial<ClickFacts> = {}): ClickFacts => ({
      now: 5005, control: c, act: c.keyed ? c.name : null, start: { control: c, upAt: 5000 }, keyboard: false, big: false, pauseLeft: 0,
      seen: { key: c.name, since: 0 }, strict: true, stateChangedAt: 0, at, prev: null, ...over,
    });
    const done = keyed('primary:Done with actions');
    expect(clickCounts(facts(done))).toBe(true);
    expect(clickCounts(facts(done, { start: { control: keyed('primary:Roll 1 die'), upAt: 5000 } }))).toBe(false);
    expect(clickCounts(facts(done, { start: { control: null, upAt: 5000 } }))).toBe(false);
    // Waiting: neither a finger nor the keyboard presses it; another control beside it is not held.
    expect(clickCounts(facts(done, { big: true, pauseLeft: 300 }))).toBe(false);
    expect(clickCounts(facts(done, { big: true, pauseLeft: 300, keyboard: true }))).toBe(false);
    expect(clickCounts(facts(keyed('bank:buyBelt'), { pauseLeft: 300 }))).toBe(true);
    // The keyboard has no finger: where the last tap began does not matter.
    expect(clickCounts(facts(done, { keyboard: true, start: { control: null, upAt: 5000 } }))).toBe(true);
    // The older double-tap guard still applies after these.
    expect(clickCounts(facts(done, { stateChangedAt: 4900 }))).toBe(false);
    // Without an action key only where the press began counts.
    expect(clickCounts(facts(plain('x|Close'), { seen: undefined }))).toBe(true);
    expect(clickCounts(facts(plain('x|Close'), { start: { control: null, upAt: 5000 }, seen: undefined }))).toBe(false);
  });
});
