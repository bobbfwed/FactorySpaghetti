// The parts of Table.setAutoFrame, Table.reset and the piles' fade (animateTo opts.piles) that can be
// checked without a WebGL renderer (createTable needs one; table tests follow its logic with the
// camera and the pure helpers instead): a framing asked for while the camera is held is done when it
// is let go, gliding to exactly the view a plain framing gives; and the piles' fade over time.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createGame } from '../../engine/rules/setup';
import { CameraRig, TURN_STEP } from '../camera';
import { FrameHold, frameAll, framingTableOf } from '../framing';
import { PILE_LIFT, pileFadeAt, pileLiftScale, startPileFade } from '../pileFade';

afterEach(() => { vi.useRealTimers(); });

describe('FrameHold (Table.setAutoFrame)', () => {
  it('not held: every framing happens at once; letting go does nothing', () => {
    const h = new FrameHold();
    expect(h.ask()).toBe(true);
    expect(h.release({ hasGame: true, touched: false, azimuth: 0, homeAz: 1 })).toEqual({ turn: false, frame: false });
  });

  it('held: framings are remembered and done once on release; a turn to the home view frames too', () => {
    const h = new FrameHold();
    h.hold();
    expect(h.holding).toBe(true);
    expect(h.ask()).toBe(false);
    expect(h.ask()).toBe(false);
    expect(h.release({ hasGame: true, touched: false, azimuth: 0, homeAz: 0 })).toEqual({ turn: false, frame: true });
    expect(h.holding).toBe(false);
    h.hold();
    expect(h.release({ hasGame: true, touched: false, azimuth: 0, homeAz: Math.PI })).toEqual({ turn: true, frame: true });
    h.hold();
    expect(h.release({ hasGame: true, touched: false, azimuth: 0, homeAz: 0 })).toEqual({ turn: false, frame: false });
  });

  it('no game, or a view the player moved: no framing, no turn', () => {
    const h = new FrameHold();
    h.hold();
    h.ask();
    expect(h.release({ hasGame: false, touched: false, azimuth: 0, homeAz: 0 })).toEqual({ turn: false, frame: false });
    h.hold();
    expect(h.release({ hasGame: true, touched: true, azimuth: 0, homeAz: 2 })).toEqual({ turn: false, frame: false });
  });

  it('clear (Table.reset): back to moving by itself, nothing remembered', () => {
    const h = new FrameHold();
    h.hold();
    h.ask();
    h.clear();
    expect(h.holding).toBe(false);
    expect(h.release({ hasGame: true, touched: false, azimuth: 0, homeAz: 0 })).toEqual({ turn: false, frame: false });
  });

  it('the camera, held on the menu\'s view while a new game is shown, glides on release to the same view a plain framing gives', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const game = createGame(4, 3);
    const t = framingTableOf(game, false, null);
    const insets = { top: 80, right: 20, bottom: 200, left: 20 };
    // The view the game gets without any hand-over: framed from its side of the table.
    const plain = new CameraRig();
    plain.setSize(1440, 900);
    plain.setInsets(insets);
    plain.turnTo(2 * TURN_STEP, false);
    frameAll(plain, t, false);
    // The menu's view (pinned on Mine 1), held; the game's screen asks to frame and turn meanwhile.
    const rig = new CameraRig();
    rig.setSize(1440, 900);
    rig.pin({ x: 0, y: 0, z: 0 }, { x: 720, y: 450 }, 0.6);
    const hold = new FrameHold();
    hold.hold();
    rig.setInsets(insets);
    expect(hold.ask()).toBe(false);
    const todo = hold.release({ hasGame: true, touched: false, azimuth: rig.targetAzimuth, homeAz: 2 * TURN_STEP });
    expect(todo).toEqual({ turn: true, frame: true });
    const t0 = performance.now();
    rig.turnTo(2 * TURN_STEP, true, 700);
    frameAll(rig, t, true, 700);
    expect(rig.update(t0 + 350)).toBe(true);
    expect(rig.update(t0 + 700)).toBe(false);
    for (const [x, z] of [[0, 0], [300, -200], [-150, 250]] as const) {
      const a = rig.project(x, 0, z), b = plain.project(x, 0, z);
      expect(a.x).toBeCloseTo(b.x, 3);
      expect(a.y).toBeCloseTo(b.y, 3);
    }
  });
});

describe('the piles going away and growing in (animateTo opts.piles)', () => {
  it('out: from in place to gone over the time; in: back again', () => {
    const out = startPileFade('out', 800, 1000);
    expect(pileFadeAt(out, 1000)).toEqual({ out: 0, done: false });
    expect(pileFadeAt(out, 1400).out).toBeCloseTo(0.5, 9);
    expect(pileFadeAt(out, 1800)).toEqual({ out: 1, done: true });
    expect(pileFadeAt(out, 5000)).toEqual({ out: 1, done: true });
    const back = startPileFade('in', 700, 0);
    expect(pileFadeAt(back, 0).out).toBe(1);
    expect(pileFadeAt(back, 700)).toEqual({ out: 0, done: true });
    expect(pileFadeAt(startPileFade('out', 0, 10), 10)).toEqual({ out: 1, done: true });
  });

  it('a pile in place is untouched; gone, it has risen and shrunk to almost nothing; the way between is smooth', () => {
    expect(pileLiftScale(0)).toEqual({ s: 1, lift: 0 });
    const gone = pileLiftScale(1);
    expect(gone.s).toBeLessThan(0.01);
    expect(gone.lift).toBe(PILE_LIFT);
    let prev = pileLiftScale(0);
    for (let i = 1; i <= 20; i++) {
      const p = pileLiftScale(i / 20);
      expect(p.s).toBeLessThanOrEqual(prev.s);
      expect(p.lift).toBeGreaterThanOrEqual(prev.lift);
      expect(prev.s - p.s).toBeLessThan(0.2);
      prev = p;
    }
  });
});
