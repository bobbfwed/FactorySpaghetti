// How long the introduction takes with Autoplay: the real overlay, played from the first page to the
// last with a fake clock (every page: its clip or its animation, whichever is longer, then the pause),
// against the number the start menu and the lobby show (introTime.ts).

/* eslint-disable @typescript-eslint/explicit-function-return-type -- small stand-ins */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Clock } from '../../guide/figures/player';
import { PAGE_PAUSE_MS } from '../autoplay';
import { INTRO_MINUTES, INTRO_TIME_TEXT } from '../introTime';
import { installIntroDom, type FakeWorld } from './introDom';

class Clk implements Clock {
  t = 0; private n = 0;
  timers: { at: number; fn: () => void; id: number }[] = [];
  frames: { fn: (t: number) => void; id: number }[] = [];
  now(): number { return this.t; }
  frame(fn: (t: number) => void): unknown { const id = ++this.n; this.frames.push({ fn, id }); return id; }
  cancelFrame(h: unknown): void { this.frames = this.frames.filter(f => f.id !== h); }
  later(fn: () => void, ms: number): unknown { const id = ++this.n; this.timers.push({ at: this.t + ms, fn, id }); return id; }
  cancel(h: unknown): void { this.timers = this.timers.filter(x => x.id !== h); }
  tick(): void {
    this.t += 16;
    const due = this.timers.filter(x => x.at <= this.t); this.timers = this.timers.filter(x => x.at > this.t);
    for (const x of due) x.fn();
    const fr = this.frames; this.frames = [];
    for (const f of fr) f.fn(this.t);
  }
}

let w: FakeWorld;
beforeAll(async () => { await import('../viewer'); }, 60000);
beforeEach(() => { w = installIntroDom(); });
afterEach(async () => { (await import('../viewer')).hideIntro(); w.restore(); });

/** Play the introduction of a game of `players` through; how long each page was shown. */
async function playThrough(players: number | null): Promise<number[]> {
  const { showIntro } = await import('../viewer');
  const { FigureCache } = await import('../../guide/figures/jobs');
  const drawn = { alive: true, ratio: 1, use: (): void => undefined, show: (): void => undefined, animate: (): void => undefined, draw: (): boolean => false, where: () => null, module: () => null };
  const cache = new FigureCache(() => Promise.resolve({ render: () => Promise.resolve(null), stage: () => Promise.resolve(drawn as never), dispose: () => undefined }), { setTimer: () => 1, clearTimer: () => undefined });
  const clock = new Clk();
  const view = showIntro(w.body as unknown as HTMLElement, { players }, { motion: 'normal', cache, clock });
  const loading = view.root.querySelector<HTMLElement>('.in-loading')!;
  view.setAutoplay(true);
  const times: number[] = [];
  let step = 0, since = 0;
  while (view.autoplay && clock.t < 30 * 60_000) {
    // Boards are there at once: their loading takes no time here.
    if (!loading.hidden) await new Promise(res => { setTimeout(res, 0); });
    clock.tick();
    if (view.step !== step) { expect(view.step).toBe(step + 1); times.push(clock.t - since); step = view.step; since = clock.t; }
  }
  times.push(clock.t - since);
  expect(times).toHaveLength(view.count);
  view.close(null);
  view.finishNow();
  return times;
}

describe('how long the introduction takes with Autoplay', () => {
  it('outside a game it rounds to the minutes the buttons say; in a game it is about as long', async () => {
    const totals: number[] = [];
    for (const players of [null, 4, 6]) {
      const times = await playThrough(players);
      for (const t of times) expect(t).toBeGreaterThan(PAGE_PAUSE_MS + 1000);
      totals.push(times.reduce((a, b) => a + b, 0));
    }
    const said = totals.map(ms => `${Math.floor(ms / 60_000)}:${String(Math.round((ms % 60_000) / 1000)).padStart(2, '0')}`).join(', ');
    if (process.env.INTRO_TIMES === '1') process.stdout.write(`Autoplay (no game, up to 4 players, 5 or 6): ${said}\n`);
    expect(Math.round(totals[0]! / 60_000), said).toBe(INTRO_MINUTES);
    for (const t of totals) expect(Math.abs(t / 60_000 - INTRO_MINUTES), said).toBeLessThan(1);
    expect(INTRO_TIME_TEXT).toBe(`about ${INTRO_MINUTES} minutes`);
  }, 120_000);
});
