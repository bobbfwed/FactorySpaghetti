// The introduction plays at half the guide's speed: one factor (INTRO_SLOWDOWN) scales every time
// of its 3D steps (moves, rests, gaps, flights) and of its flat pictures (CSS delays and durations),
// on top of the Animation speed setting. Driven with a fake clock on the real introduction.

import { describe, expect, it } from 'vitest';
import { MOTION_SCALE, type Clock, type Motion } from '../../guide/figures/player';
import { buildIntro, type BuiltIntro } from '../build';
import { INTRO } from '../content';
import { PartRunner, boardParts, type PartStage } from '../runner';
import { INTRO_SLOWDOWN, introTimeScale } from '../speed';

const intro: BuiltIntro = buildIntro(INTRO);

class Clk implements Clock {
  t = 0; private n = 0;
  timers: { at: number; fn: () => void; id: number }[] = [];
  frames: { fn: (t: number) => void; id: number }[] = [];
  now(): number { return this.t; }
  frame(fn: (t: number) => void): unknown { const id = ++this.n; this.frames.push({ fn, id }); return id; }
  cancelFrame(h: unknown): void { this.frames = this.frames.filter(f => f.id !== h); }
  later(fn: () => void, ms: number): unknown { const id = ++this.n; this.timers.push({ at: this.t + ms, fn, id }); return id; }
  cancel(h: unknown): void { this.timers = this.timers.filter(x => x.id !== h); }
  /** One millisecond at a time, so the measured times are exact to the millisecond. */
  runUntil(stop: () => boolean, max = 120_000): void {
    while (!stop() && this.t < max) {
      this.t += 1;
      const due = this.timers.filter(x => x.at <= this.t); this.timers = this.timers.filter(x => x.at > this.t);
      for (const x of due) x.fn();
      const fr = this.frames; this.frames = [];
      for (const f of fr) f.fn(this.t);
    }
  }
}

/** Play intro step `index` (a board step) with the runner as the overlay sets it up; when each part came to rest, and the total. */
function playStep(index: number, motion: Motion, slowdown: number): { total: number; rests: { part: number; at: number }[]; scales: number[] } {
  const pic = intro.steps[index]!.picture;
  if (pic.kind !== 'board') throw new Error(`step ${index} is not a board step`);
  const clock = new Clk();
  const rests: { part: number; at: number }[] = [];
  const scales: number[] = [];
  const stage: PartStage = {
    rest: i => { rests.push({ part: i, at: clock.t }); },
    begin: (_i, k) => { scales.push(k); },
    tick: () => undefined,
    running: () => undefined,
  };
  const r = new PartRunner({ stage, clock, motion, slowdown, ...boardParts(intro.boards[pic.board]!) });
  let done = false;
  r.play(pic.first, pic.last, () => { done = true; });
  clock.runUntil(() => done);
  expect(done).toBe(true);
  return { total: clock.t, rests, scales };
}

const stepOf = (caption: string): number => {
  const i = intro.steps.findIndex(s => s.caption.startsWith(caption));
  expect(i).toBeGreaterThan(0);
  return i;
};

describe('the introduction plays at half speed', () => {
  it('its time scale is twice the guide\'s for the same setting (Normal and Fast); without motion it is 0', () => {
    expect(INTRO_SLOWDOWN).toBe(2);
    expect(introTimeScale('normal')).toBe(2 * MOTION_SCALE.normal);
    expect(introTimeScale('fast')).toBe(2 * MOTION_SCALE.fast);
    // Fast in the introduction is the guide's Normal.
    expect(introTimeScale('fast')).toBe(MOTION_SCALE.normal);
    expect(introTimeScale('stills')).toBe(0);
    const runner = (motion: Motion, slowdown?: number): PartRunner => new PartRunner({
      stage: null as unknown as PartStage, clock: new Clk(), motion, ...(slowdown === undefined ? {} : { slowdown }),
      duration: (): number => 1, moves: (): boolean => true, hold: (): null => null,
    });
    expect(runner('normal', INTRO_SLOWDOWN).scale).toBe(2);
    expect(runner('fast', INTRO_SLOWDOWN).scale).toBe(1);
    expect(runner('stills', INTRO_SLOWDOWN).scale).toBe(0);
    // Without a slowdown the runner plays at the guide's speed.
    expect(runner('normal').scale).toBe(1);
  });

  it('a 3D step with moves (running the Plate Factory) takes twice as long, and its moves are drawn at twice the scale', () => {
    const i = stepOf('Running a Plate Factory');
    for (const motion of ['normal', 'fast'] as const) {
      const before = playStep(i, motion, 1);
      const after = playStep(i, motion, INTRO_SLOWDOWN);
      expect(before.total).toBeGreaterThan(300);
      // Frames come every millisecond here: each part may end up to 1 ms late.
      expect(Math.abs(after.total - 2 * before.total)).toBeLessThanOrEqual(4);
      expect(after.scales.length).toBeGreaterThan(0);
      expect(after.scales).toEqual(before.scales.map(k => 2 * k));
    }
  });

  it('the belt-trying steps rest twice as long on each allowed point', () => {
    for (const caption of ['No tight turns', 'A belt end may not face']) {
      const i = stepOf(caption);
      const pic = intro.steps[i]!.picture;
      if (pic.kind !== 'board') throw new Error('not a board step');
      const holds = intro.boards[pic.board]!.holds.slice(pic.first, pic.last + 1);
      expect(holds.every(h => typeof h === 'number' && h > 0)).toBe(true);
      const before = playStep(i, 'normal', 1);
      const after = playStep(i, 'normal', INTRO_SLOWDOWN);
      // Each part is shown when the one before has rested its hold time.
      const gaps = (rs: { part: number; at: number }[]): number[] => rs.slice(1, holds.length).map((r, j) => r.at - rs[j]!.at);
      expect(gaps(before.rests)).toEqual(holds.slice(0, -1));
      expect(gaps(after.rests)).toEqual(holds.slice(0, -1).map(h => 2 * h!));
      expect(after.total).toBe(2 * before.total);
      expect(after.total).toBe(2 * holds.reduce((t: number, h) => t + h!, 0));
    }
  });

  it('a step whose parts only light up (the Mine\'s exits) takes twice as long', () => {
    const i = stepOf('This is the first Mine');
    expect(playStep(i, 'normal', INTRO_SLOWDOWN).total).toBe(2 * playStep(i, 'normal', 1).total);
  });

  it('without motion nothing changes: the last picture at once', () => {
    const i = stepOf('Running a Plate Factory');
    const r = playStep(i, 'stills', INTRO_SLOWDOWN);
    expect(r.total).toBe(0);
    expect(r.scales).toEqual([]);
  });
});
