// The tray chooser's decisions that do not need a page: when it is open, what the tray in its usual
// place shows meanwhile, and where the pop starts.

import { describe, expect, it } from 'vitest';
import type { TrayEntry } from '../../../play';
import { chooserOpen, dodge, homeTray, popFrom } from '../moduleChooser';

const tray: TrayEntry[] = [
  { module: 1, state: 'onBoard' },
  { module: 2, state: 'skipped', label: 'Control Module 2: skipped' },
  { module: 4, state: 'inTray' },
  { module: 5, state: 'lit', cost: '1 upgrade', upgradeCost: 1 },
  { module: 6, state: 'lit', cost: '2 upgrades', upgradeCost: 2 },
];

describe('the tray chooser', () => {
  it('is open only when the view asks for it and a module is lit', () => {
    expect(chooserOpen({ trayChooser: true, tray })).toBe(true);
    expect(chooserOpen({ tray })).toBe(false);
    expect(chooserOpen({ trayChooser: false, tray })).toBe(false);
    // While the picture catches up (or a bot plays the seat) nothing is lit: no chooser.
    expect(chooserOpen({ trayChooser: true, tray: tray.map(t => (t.state === 'lit' ? { module: t.module, state: 'inTray' } : t)) })).toBe(false);
  });

  it('the tray in its usual place shows nothing lit while the chooser is open', () => {
    const home = homeTray({ trayChooser: true, tray });
    expect(home.away).toBe(true);
    expect(home.tray.map(t => t.state)).toEqual(['onBoard', 'skipped', 'inTray', 'inTray', 'inTray']);
    expect(home.tray[1]).toEqual(tray[1]);
  });

  it('without the chooser the tray in its usual place is unchanged (setup claims light it there)', () => {
    const home = homeTray({ tray });
    expect(home.away).toBe(false);
    expect(home.tray).toBe(tray);
  });

  it('the pop starts at the tray in its usual place, about its size', () => {
    const dst = { left: 400, top: 300, width: 400, height: 320 };
    expect(popFrom({ left: 300, top: 700, width: 100, height: 80 }, dst)).toEqual({ dx: -250, dy: 280, s: 0.25 });
    expect(popFrom({ left: 0, top: 0, width: 800, height: 100 }, dst)).toEqual({ dx: -200, dy: -410, s: 1 });
    expect(popFrom({ left: 500, top: 300, width: 200, height: 320 }, dst)).toEqual({ dx: 0, dy: 0, s: 0.5 });
    // Nothing to grow from (hidden, or no tray on screen): it scales up in place.
    expect(popFrom(null, dst)).toBeNull();
    expect(popFrom({ left: 0, top: 0, width: 0, height: 0 }, dst)).toBeNull();
  });
});

describe('the chooser keeps clear of the building being claimed or upgraded', () => {
  const box = { left: 500, top: 200, width: 400, height: 300 };
  const desk = { left: 8, top: 8, right: 1432, bottom: 630 };

  it('stays in the middle when the building is clear of it (or unknown)', () => {
    expect(dodge(box, { x: 300, y: 350 }, 40, desk)).toEqual({ dx: 0, dy: 0 });
    expect(dodge(box, { x: 700, y: 560 }, 40, desk)).toEqual({ dx: 0, dy: 0 });
    expect(dodge(box, null, 40, desk)).toEqual({ dx: 0, dy: 0 });
  });

  it('moves sideways by the smallest step that clears the building', () => {
    // Building left of the middle: the chooser goes right of it.
    expect(dodge(box, { x: 560, y: 350 }, 40, desk)).toEqual({ dx: 108, dy: 0 });
    // Building right of the middle: the chooser goes left of it.
    expect(dodge(box, { x: 860, y: 350 }, 40, desk)).toEqual({ dx: -88, dy: 0 });
  });

  it('on a narrow screen it moves up or down instead', () => {
    const phone = { left: 8, top: 8, right: 352, bottom: 732 };
    const pbox = { left: 8, top: 212, width: 344, height: 316 };
    expect(dodge(pbox, { x: 180, y: 250 }, 40, phone)).toEqual({ dx: 0, dy: 86 });
    expect(dodge(pbox, { x: 180, y: 500 }, 40, phone)).toEqual({ dx: 0, dy: -76 });
  });

  it('stays put when no move fits', () => {
    const tight = { left: 8, top: 8, right: 352, bottom: 360 };
    const pbox = { left: 8, top: 30, width: 344, height: 316 };
    expect(dodge(pbox, { x: 180, y: 190 }, 40, tight)).toEqual({ dx: 0, dy: 0 });
  });
});
