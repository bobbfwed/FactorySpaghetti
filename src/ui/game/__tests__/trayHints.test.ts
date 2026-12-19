// The Control Module tray's hints on a phone (trayHints.ts), the pure part: which lit module to
// bring into view, where to scroll, which ends glow, and that the scroll happens once per new set.

import { describe, expect, it } from 'vitest';
import { TRAY_HINT, autoScroll, distance, fullyInView, nearestOut, scrollTarget, setKey, sideOf, trayHintLabel, trayHintPlan, type Port, type Span } from '../trayHints';

// The sideways row: 18 cells of 44 px with 5 px gaps after 7 px of padding, module 18 first (as
// the tray is laid out), about five in view (a box 250 px wide, 64 px tall).
const CELL = 44, GAP = 5, PAD = 7;
function cell(module: number): Span {
  const i = 18 - module;
  const start = PAD + i * (CELL + GAP);
  return { key: String(module), start, end: start + CELL, lo: 12, hi: 12 + CELL };
}
const ROW_LEN = PAD * 2 + 18 * CELL + 17 * GAP;
function row(pos: number, size = 250): Port {
  return { pos, size, max: ROW_LEN - size, cross: 64 };
}

describe('in view, sides and distance', () => {
  it('a module wholly inside the box is in view; one cut by a pixel or more is not', () => {
    const p = row(0);
    expect(fullyInView(cell(18), p)).toBe(true);
    expect(fullyInView(cell(14), p)).toBe(true); // 7 + 4 × 49 = 203 .. 247
    expect(fullyInView(cell(13), p)).toBe(false); // 252 .. 296
    expect(fullyInView({ ...cell(14), end: 251 }, p)).toBe(true); // a pixel's rounding is forgiven
    expect(fullyInView({ ...cell(14), end: 252 }, p)).toBe(false);
  });

  it('sides: beyond the right end, beyond the left end, partly cut at either end', () => {
    const p = row(300);
    expect(sideOf(cell(3), p)).toBe('after');
    expect(sideOf(cell(18), p)).toBe('before');
    // Module 12 lies at 301 .. 345: cut by a pixel at the left end.
    expect(sideOf({ ...cell(12), start: 298 }, p)).toBe('before');
    expect(sideOf(cell(10), p)).toBeNull(); // 399 .. 443, in view
    expect(distance(cell(10), p)).toBe(0);
    expect(distance(cell(18), p)).toBe(300 - 7);
  });
});

describe('the nearest lit module', () => {
  it('to the right only', () => {
    expect(nearestOut([cell(3)], row(0))?.key).toBe('3');
  });

  it('to the left only', () => {
    expect(nearestOut([cell(17)], row(ROW_LEN - 250))?.key).toBe('17');
  });

  it('several, on both sides: the one the box is closest to', () => {
    // In view: 301 .. 551 (modules 12 to 8). Module 15 is 147 px away (before), module 4 186 px (after).
    const p = row(301);
    expect(nearestOut([cell(15), cell(4)], p)?.key).toBe('15');
    expect(nearestOut([cell(17), cell(5)], p)?.key).toBe('5');
  });

  it('none when one is already in view, or none is lit', () => {
    expect(nearestOut([cell(16), cell(3)], row(0))).toBeNull();
    expect(nearestOut([], row(0))).toBeNull();
  });
});

describe('where to scroll', () => {
  it('brings a module from the right fully in, with a little of its neighbour beyond it', () => {
    const p = row(0);
    const s = cell(10); // 399 .. 443
    const t = scrollTarget(s, [s], p);
    expect(t).toBe(443 + TRAY_HINT.peekPx - 250);
    expect(fullyInView(s, { ...p, pos: t })).toBe(true);
  });

  it('from the left the same way', () => {
    const p = row(500);
    const s = cell(14); // 203 .. 247
    expect(scrollTarget(s, [s], p)).toBe(203 - TRAY_HINT.peekPx);
  });

  it('clear of the arrow when another lit module lies further that way', () => {
    const p = row(0);
    const s = cell(10), far = cell(3);
    const t = scrollTarget(s, [s, far], p);
    expect(t).toBe(443 + TRAY_HINT.buttonDepthPx - 250);
    // The arrow at the right end then lies beyond module 10, which stays tappable.
    expect(trayHintPlan([s, far], { ...p, pos: t }).after?.button).toBe(true);
  });

  it('is kept within the scroll range: the last and the first modules', () => {
    const p = row(0);
    expect(scrollTarget(cell(1), [cell(1)], p)).toBe(p.max);
    expect(scrollTarget(cell(18), [cell(18)], row(400))).toBe(0);
    expect(scrollTarget(cell(18), [cell(18)], { ...row(400), max: -5 })).toBe(0);
  });

  it('never cuts the far end of a module longer than the box allows', () => {
    const p: Port = { pos: 0, size: 60, max: 1000, cross: 64 };
    const s: Span = { key: 'a', start: 200, end: 244, lo: 0, hi: 44 };
    const t = scrollTarget(s, [s], p);
    expect(t).toBeLessThanOrEqual(200);
    expect(fullyInView(s, { ...p, pos: t })).toBe(true);
  });

  it('a module in view: the scroll position stays', () => {
    expect(scrollTarget(cell(16), [cell(16)], row(0))).toBe(0);
  });
});

describe('the glows at the ends', () => {
  it('to the right only: one glow at the right end, across from the module, with its arrow', () => {
    const plan = trayHintPlan([cell(3), cell(2)], row(0));
    expect(plan.before).toBeNull();
    expect(plan.after?.count).toBe(2);
    expect(plan.after?.nearest.key).toBe('3');
    expect(plan.after?.along).toBe(34); // the middle of the cells (12 .. 56)
    expect(plan.after?.button).toBe(true);
  });

  it('to the left only', () => {
    const plan = trayHintPlan([cell(17)], row(ROW_LEN - 250));
    expect(plan.before?.count).toBe(1);
    expect(plan.after).toBeNull();
  });

  it('on both sides', () => {
    const plan = trayHintPlan([cell(17), cell(2)], row(301));
    expect(plan.before?.nearest.key).toBe('17');
    expect(plan.after?.nearest.key).toBe('2');
  });

  it('a module cut off at an end counts as beyond it', () => {
    // Module 13 at 252 .. 296 in a box showing 0 .. 270.
    const plan = trayHintPlan([cell(13)], row(0, 270));
    expect(plan.after?.nearest.key).toBe('13');
  });

  it('none when every lit module is in view, and none for modules merely beyond the ends (only lit ones are given)', () => {
    const plan = trayHintPlan([cell(16), cell(15)], row(0));
    expect(plan.before).toBeNull();
    expect(plan.after).toBeNull();
    expect(trayHintPlan([], row(300))).toEqual({ before: null, after: null });
  });

  it('no arrow where it would lie on a lit module in full view (the glow stays)', () => {
    // Module 14 (203 .. 247) in full view right at the right end of 0 .. 250; module 3 beyond.
    const plan = trayHintPlan([cell(14), cell(3)], row(0));
    expect(plan.after?.count).toBe(1);
    expect(plan.after?.button).toBe(false);
    // Further in, the arrow is clear of it.
    expect(trayHintPlan([cell(16), cell(3)], row(0)).after?.button).toBe(true);
  });

  it('the arrow keeps away from the ends of a short edge', () => {
    const p = row(0);
    const high: Span = { ...cell(3), lo: -30, hi: 4 };
    expect(trayHintPlan([high], p).after?.along).toBe(TRAY_HINT.endPadPx);
    expect(trayHintPlan([high], { ...p, cross: 30 }).after?.along).toBe(15);
  });

  it('the labels say which way', () => {
    expect(trayHintLabel('x', 'after', 1)).toBe('Show the Control Module you can choose to the right');
    expect(trayHintLabel('x', 'before', 2)).toBe('Show the nearest of 2 Control Modules you can choose to the left');
    expect(trayHintLabel('y', 'before', 1)).toBe('Show the Control Module you can choose above');
    expect(trayHintLabel('y', 'after', 3)).toBe('Show the nearest of 3 Control Modules you can choose below');
  });
});

describe('up and down (the bar\'s tab body)', () => {
  // The upright tray: three columns, rows from 18-16 down to 3-1, in a body 400 px tall that
  // scrolls; the tray starts 30 px down the body.
  function upright(module: number): Span {
    const i = 18 - module;
    const r = Math.floor(i / 3), c = i % 3;
    const top = 30 + 7 + r * (CELL + GAP);
    const left = 7 + c * (CELL + GAP);
    return { key: String(module), start: top, end: top + CELL, lo: left, hi: left + CELL };
  }
  const body = (pos: number): Port => ({ pos, size: 400, max: 900, cross: 356 });

  it('scrolled down past the tray: the glow at the top, across from the module', () => {
    const plan = trayHintPlan([upright(2)], body(400));
    expect(plan.before?.nearest.key).toBe('2');
    expect(plan.before?.along).toBe(7 + 49 + 22); // the middle column
    expect(plan.after).toBeNull();
    expect(trayHintLabel('y', 'before', 1)).toMatch(/above$/);
  });

  it('a short body: the glow at the bottom, and the scroll brings the module up', () => {
    const p: Port = { pos: 0, size: 120, max: 900, cross: 356 };
    const s = upright(3);
    expect(trayHintPlan([s], p).after?.nearest.key).toBe('3');
    const t = scrollTarget(s, [s], p);
    expect(fullyInView(s, { ...p, pos: t })).toBe(true);
  });

  it('in view: nothing', () => {
    expect(trayHintPlan([upright(3)], body(0))).toEqual({ before: null, after: null });
    expect(autoScroll([upright(3)], body(0), '').target).toBeNull();
  });
});

describe('once per change of the lit set', () => {
  it('a new set scrolls; the same set again never does, wherever the player scrolled', () => {
    const items = [cell(3)];
    const first = autoScroll(items, row(0), '');
    expect(first.target).toBe(scrollTarget(cell(3), items, row(0)));
    expect(first.handled).toBe('3');
    // The player scrolls back to the start: the same set does not pull the row again.
    const again = autoScroll(items, row(0), first.handled);
    expect(again.target).toBeNull();
    expect(again.handled).toBe('3');
  });

  it('a different set scrolls again; the order of the modules does not matter', () => {
    expect(autoScroll([cell(2)], row(0), '3').target).not.toBeNull();
    expect(setKey([cell(2), cell(10)])).toBe(setKey([cell(10), cell(2)]));
    expect(autoScroll([cell(10), cell(2)], row(0), setKey([cell(2), cell(10)])).target).toBeNull();
  });

  it('a new set with a module in view: nothing moves, and the set counts as handled', () => {
    const r = autoScroll([cell(16), cell(3)], row(0), '');
    expect(r.target).toBeNull();
    expect(r.handled).toBe(setKey([cell(16), cell(3)]));
  });

  it('no lit module clears the set, so the same set later is new again', () => {
    const cleared = autoScroll([], row(0), '3');
    expect(cleared).toEqual({ target: null, handled: '' });
    expect(autoScroll([cell(3)], row(0), cleared.handled).target).not.toBeNull();
  });

  it('already where it would go: no scroll', () => {
    const t = scrollTarget(cell(1), [cell(1)], row(0));
    expect(autoScroll([cell(1)], row(t), '').target).toBeNull();
  });
});
