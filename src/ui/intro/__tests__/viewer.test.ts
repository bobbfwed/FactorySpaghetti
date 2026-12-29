// The introduction overlay: open, Next, Back, Close / Skip, the last step, the keyboard, the phone's
// Back button and the "seen" preference, with a fake document, no 3D (the side panels and the flat
// pictures are still built) and a fake clock.

/* eslint-disable @typescript-eslint/explicit-function-return-type -- small stand-ins */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FakeEl } from '../../guide/__tests__/fakeDom';
import type { Clock } from '../../guide/figures/player';
import { INTRO } from '../content';
import { click, installIntroDom, type FakeWorld } from './introDom';

let w: FakeWorld;

class FakeClock implements Clock {
  t = 0;
  private timers: { at: number; fn: () => void; id: number }[] = [];
  private frames: { fn: (t: number) => void; id: number }[] = [];
  private n = 0;
  now(): number { return this.t; }
  frame(fn: (t: number) => void): unknown { const id = ++this.n; this.frames.push({ fn, id }); return id; }
  cancelFrame(h: unknown): void { this.frames = this.frames.filter(f => f.id !== h); }
  later(fn: () => void, ms: number): unknown { const id = ++this.n; this.timers.push({ at: this.t + ms, fn, id }); return id; }
  cancel(h: unknown): void { this.timers = this.timers.filter(x => x.id !== h); }
  /** Move time on, running frames every 16 ms and due timers. */
  advance(ms: number): void {
    const end = this.t + ms;
    while (this.t < end) {
      this.t = Math.min(end, this.t + 16);
      const due = this.timers.filter(x => x.at <= this.t);
      this.timers = this.timers.filter(x => x.at > this.t);
      for (const x of due) x.fn();
      const fr = this.frames;
      this.frames = [];
      for (const f of fr) f.fn(this.t);
    }
  }
}

// The first import loads the guide's and the table's code: slow on a busy machine.
beforeAll(async () => { await import('../viewer'); }, 60000);
beforeEach(() => { w = installIntroDom(); });
afterEach(async () => {
  const v = await import('../viewer');
  v.hideIntro();
  w.restore();
});

async function open(opts: Parameters<typeof import('../viewer').showIntro>[1] = {}, motion: 'stills' | 'normal' | 'fast' = 'stills', clock = new FakeClock()): Promise<{ view: import('../viewer').IntroView; root: FakeEl; clock: FakeClock }> {
  const { showIntro } = await import('../viewer');
  const host = w.body;
  const view = showIntro(host as unknown as HTMLElement, opts, { motion, cache: null, clock });
  return { view, root: view.root as unknown as FakeEl, clock };
}
const q = (root: FakeEl, sel: string): FakeEl => root.querySelector(sel)!;
const text = (root: FakeEl, sel: string): string => q(root, sel).textContent;

describe('a player who reads a page for long', () => {
  /** The guide's cache with a renderer whose views die when it is let go; quiet spells end when `quiet` is called. */
  async function reading(): Promise<{ view: import('../viewer').IntroView; clock: FakeClock; quiet: () => void; draws: number[]; kill: () => void; views: () => number; cache: import('../../guide/figures/jobs').FigureCache }> {
    const { showIntro } = await import('../viewer');
    const { FigureCache } = await import('../../guide/figures/jobs');
    let timer: (() => void) | null = null, views = 0;
    const draws: number[] = [];
    let current: { alive: boolean } | null = null;
    const cache = new FigureCache(() => Promise.resolve({
      render: () => Promise.resolve(null),
      stage: () => {
        if (current?.alive) return Promise.resolve(current as never);
        views++;
        const v = { alive: true, ratio: 1, use: (): void => undefined, show: (): void => undefined, animate: (): void => undefined, draw: (now: number): boolean => { draws.push(now); return false; }, where: () => null, module: () => null };
        current = v;
        return Promise.resolve(v);
      },
      dispose: () => { if (current) current.alive = false; },
    }), { setTimer: (fn) => { timer = fn; return 1; }, clearTimer: () => { timer = null; } });
    const clock = new FakeClock();
    const view = showIntro(w.body as unknown as HTMLElement, { step: 2 }, { motion: 'normal', cache, clock });
    await settle();
    return { view, clock, draws, cache, quiet: () => { timer?.(); }, kill: () => { current!.alive = false; }, views: () => views };
  }
  const settle = (): Promise<void> => new Promise(res => { setTimeout(res, 0); });

  it('keeps the boards: a quiet spell lets nothing go while the introduction is open', async () => {
    const r = await reading();
    r.clock.advance(60000);
    r.quiet();
    await settle();
    expect(r.views()).toBe(1);
    r.view.next();
    expect(r.view.animating).toBe(true);
  });

  it('a board lost meanwhile is made again before the next step begins to play, so nothing of its move is missed', async () => {
    const r = await reading();
    r.clock.advance(60000);
    r.kill();
    r.draws.length = 0;
    r.view.next();
    r.clock.advance(500); // the board is still being made: the step's time stands still
    expect(r.view.animating).toBe(false);
    await settle();
    expect(r.views()).toBe(2);
    expect(r.view.animating).toBe(true);
    expect(Math.min(...r.draws)).toBe(0);
  });
});

/** The page whose caption begins with these words. */
const pageOf = (words: string): number => INTRO.flatMap(s => s.steps).findIndex(s => s.caption.startsWith(words));

describe('the introduction overlay', () => {
  it('opens as a dialog labelled Introduction, on the first step, with Next, a disabled Back and Close', async () => {
    const { isIntroOpen } = await import('../open');
    const { root, view } = await open();
    expect(isIntroOpen()).toBe(true);
    expect(root.getAttribute('role')).toBe('dialog');
    expect(root.getAttribute('aria-label')).toBe('Introduction');
    expect(view.step).toBe(0);
    expect(text(root, '[data-intro="next"]')).toBe('Next');
    expect((q(root, '[data-intro="back"]') as unknown as { disabled: boolean }).disabled).toBe(true);
    expect(text(root, '[data-intro="close"]')).toBe('Close');
    expect(text(root, '.in-pos')).toBe(`1 of ${view.count}`);
    expect(text(root, '.in-caption')).toContain('Tesseracts');
    // The goal's flat picture: the four materials.
    expect(root.querySelectorAll('.in-goalitem')).toHaveLength(4);
  });

  it('Next and Back move through the steps; Back shows the previous step at rest', async () => {
    const { root, view } = await open();
    click(q(root, '[data-intro="next"]'));
    expect(view.step).toBe(1);
    expect(text(root, '.in-title')).toBe('The Mine');
    expect(root.querySelector('.in-pic')).not.toBeNull();
    click(q(root, '[data-intro="next"]'));
    click(q(root, '[data-intro="back"]'));
    expect(view.step).toBe(1);
    expect(view.animating).toBe(false);
    click(q(root, '[data-intro="back"]'));
    click(q(root, '[data-intro="back"]'));
    expect(view.step).toBe(0);
  });

  it('a board step with a side panel shows the game\'s own Power Tokens and roll even without 3D', async () => {
    const { root, view } = await open({ step: 5 });
    expect(view.step).toBe(5);
    await Promise.resolve();
    expect(root.querySelector('.g-phold')).not.toBeNull();
    expect(root.querySelector('.in-nopic')!.hidden).toBe(false);
  });

  it('the last step reads Done, at a game start Start playing; both finish the introduction', async () => {
    const { introSeen, resetIntroSeenCache } = await import('../introPref');
    resetIntroSeenCache();
    const closes: string[] = [];
    const a = await open({ step: 999, onClose: how => closes.push(how) });
    expect(a.view.step).toBe(a.view.count - 1);
    expect(text(a.root, '[data-intro="next"]')).toBe('Done');
    expect(introSeen()).toBe(false);
    click(q(a.root, '[data-intro="next"]'));
    expect(closes).toEqual(['finished']);
    expect(introSeen()).toBe(true);
    expect(w.storage.get('fs.intro.seen')).toBe('1');
    expect(a.root.parentNode).toBeNull();

    const b = await open({ step: 999, atGameStart: true, onClose: how => closes.push(how) });
    expect(text(b.root, '[data-intro="next"]')).toBe('Start playing');
    expect(text(b.root, '[data-intro="close"]')).toBe('Skip introduction');
    click(q(b.root, '[data-intro="next"]'));
    expect(closes).toEqual(['finished', 'finished']);
  });

  it('Close skips: it reports "skipped", remembers the introduction as seen, and gives back its history entry', async () => {
    const { introSeen, resetIntroSeenCache } = await import('../introPref');
    const { isIntroOpen } = await import('../open');
    resetIntroSeenCache();
    w.storage.clear();
    const closes: string[] = [];
    const { root } = await open({ onClose: how => closes.push(how) });
    expect(w.history.length).toBe(2);
    click(q(root, '[data-intro="close"]'));
    expect(closes).toEqual(['skipped']);
    expect(isIntroOpen()).toBe(false);
    expect(introSeen()).toBe(true);
    expect(w.history.length).toBe(1);
  });

  it('keys: Right, Space and Enter go on, Left goes back, Escape skips without a question', async () => {
    const closes: string[] = [];
    const { view } = await open({ onClose: how => closes.push(how) });
    expect(w.key('ArrowRight')).toBe(true);
    expect(view.step).toBe(1);
    w.key(' ');
    w.key('Enter');
    expect(view.step).toBe(3);
    w.key('ArrowLeft');
    expect(view.step).toBe(2);
    // Enter on a focused button presses that button instead.
    const btn = { closest: (s: string): unknown => (s === 'button' ? {} : null) };
    expect(w.key('Enter', btn)).toBe(false);
    expect(view.step).toBe(2);
    w.key('Escape');
    expect(closes).toEqual(['skipped']);
  });

  it('the phone\'s Back button closes it as skipped', async () => {
    const closes: string[] = [];
    await open({ onClose: how => closes.push(how) });
    w.pop();
    expect(closes).toEqual(['skipped']);
  });

  it('closeIntro / hideIntro closes it quietly: not counted as seen, nothing reported', async () => {
    const { introSeen, resetIntroSeenCache } = await import('../introPref');
    const { hideIntro } = await import('../viewer');
    resetIntroSeenCache();
    w.storage.clear();
    const closes: string[] = [];
    const { root } = await open({ onClose: how => closes.push(how) });
    hideIntro();
    expect(closes).toEqual([]);
    expect(introSeen()).toBe(false);
    expect(root.parentNode).toBeNull();
  });

  it('with motion, a step plays once; Next during the animation goes straight on; Play again repeats it', async () => {
    const { root, view, clock } = await open({ step: pageOf('Materials are also') }, 'normal');
    expect(text(root, '.in-title')).toBe('Material values');
    expect(view.animating).toBe(true);
    expect(q(root, '[data-intro="again"]').hidden).toBe(true);
    click(q(root, '[data-intro="next"]'));
    expect(view.step).toBe(pageOf('A Plate is worth'));
    expect(view.animating).toBe(true);
    clock.advance(5000);
    expect(view.animating).toBe(false);
    expect(q(root, '[data-intro="again"]').hidden).toBe(false);
    click(q(root, '[data-intro="again"]'));
    expect(view.step).toBe(pageOf('A Plate is worth'));
    expect(view.animating).toBe(true);
  });

  it('a flat step plays at half the guide\'s speed: its CSS time scale is doubled, and it settles twice as late', async () => {
    const { flatDuration } = await import('../flat');
    const { INTRO_SLOWDOWN } = await import('../speed');
    for (const [motion, k] of [['normal', 2], ['fast', 1]] as const) {
      const { root, view, clock } = await open({ step: pageOf('A Sphere is worth') }, motion);
      expect(text(root, '.in-caption')).toMatch(/^A Sphere is worth/);
      const el = q(root, '.in-flat');
      expect((el as unknown as HTMLElement).style.getPropertyValue('--k')).toBe(String(k));
      // The guide's time for this setting, before the slowdown.
      const guideMs = flatDuration(el as unknown as HTMLElement, k / INTRO_SLOWDOWN);
      expect(guideMs).toBeGreaterThan(500);
      // Quick: the whole equation is there within three seconds at Normal speed (the owner, 2026-12-29).
      expect(INTRO_SLOWDOWN * guideMs).toBeLessThanOrEqual(k * 1500);
      while (view.animating && clock.t < 60_000) clock.advance(1);
      expect(clock.t).toBe(INTRO_SLOWDOWN * guideMs);
      expect(el.className).toContain('is-still');
      // Play again: the same (slowed) time again.
      click(q(root, '[data-intro="again"]'));
      const t0 = clock.t;
      while (view.animating && clock.t < 60_000) clock.advance(1);
      expect(clock.t - t0).toBe(INTRO_SLOWDOWN * guideMs);
      const { hideIntro } = await import('../viewer');
      hideIntro();
    }
  });

  it('without motion every step shows its finished picture and offers no Play again', async () => {
    const { root, view } = await open({ step: pageOf('A Plate is worth') });
    expect(view.animating).toBe(false);
    expect(q(root, '[data-intro="again"]').hidden).toBe(true);
    expect(q(root, '.in-flat').className).toContain('is-still');
  });

  it('the dice bars are computed: one bar per total, the likeliest marked', async () => {
    const { root } = await open({ step: pageOf('With two Mines') });
    const bars = root.querySelectorAll('.in-bar');
    expect(bars).toHaveLength(12);
    expect(root.querySelectorAll('.in-bar.top').map(b => b.dataset.total)).toEqual(['7']);
    expect(root.querySelector('.in-bar[data-total="1"]')!.className).toContain('never');
  });
});

describe('closing and opening again quickly', () => {
  it('opened again while the last one still waits for its history entry: a new overlay opens, and the late popstate does not close it', async () => {
    const { showIntro } = await import('../viewer');
    const { isIntroOpen } = await import('../open');
    w.history.late = true;
    const clock = new FakeClock();
    const closes: string[] = [];
    const a = await open({ onClose: how => closes.push(how) }, 'stills', clock);
    click(q(a.root, '[data-intro="close"]'));
    // Still waiting for the popstate of its history.back().
    expect(a.view.closingNow).toBe(true);
    const b = showIntro(w.body as unknown as HTMLElement, { step: 4 }, { motion: 'stills', cache: null, clock });
    expect(b).not.toBe(a.view);
    expect(a.root.parentNode).toBeNull();
    expect(closes).toEqual(['skipped']);
    expect(b.step).toBe(4);
    expect(isIntroOpen()).toBe(true);
    // The old overlay's popstate arrives late: it is not the phone's Back button for the new one.
    w.pop();
    expect(isIntroOpen()).toBe(true);
    expect((b.root as unknown as FakeEl).parentNode).not.toBeNull();
    w.history.late = false;
  });

  it('a popstate owed by a closed overlay is claimed once, by whichever listener asks first', async () => {
    const { owePop, claimIntroPop } = await import('../open');
    const e = {};
    expect(claimIntroPop({})).toBe(false);
    owePop();
    expect(claimIntroPop(e)).toBe(true);
    expect(claimIntroPop(e)).toBe(true); // the guide asking about the same event
    expect(claimIntroPop({})).toBe(false);
  });

  it('a late popstate after the 400 ms fallback is swallowed, not taken as Back', async () => {
    const { isIntroOpen, claimIntroPop } = await import('../open');
    w.history.late = true;
    const clock = new FakeClock();
    const a = await open({}, 'stills', clock);
    click(q(a.root, '[data-intro="close"]'));
    clock.advance(450);
    expect(isIntroOpen()).toBe(false);
    expect(a.root.parentNode).toBeNull();
    // The guide's listener would ask about this event: it belongs to the introduction.
    expect(claimIntroPop({})).toBe(true);
    w.history.late = false;
  });
});
