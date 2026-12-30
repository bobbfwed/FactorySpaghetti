// Autoplay: when it goes on (the pure part, autoplay.ts) and what the overlay does with it: the
// button, the last page, Next and Back, the page hidden, a question over it, a board still loading,
// and nothing left running once it is closed. All with a fake clock.

/* eslint-disable @typescript-eslint/explicit-function-return-type -- small stand-ins */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeEl } from '../../guide/__tests__/fakeDom';
import type { Clock } from '../../guide/figures/player';
import type { FigureCache } from '../../guide/figures/jobs';
import { Autoplay, PAGE_PAUSE_MS, VOICE_LATE_MS, readingTime } from '../autoplay';
import { INTRO } from '../content';
import { click, installIntroDom, type FakeWorld } from './introDom';

class Clk implements Clock {
  t = 0; private n = 0;
  timers: { at: number; fn: () => void; id: number }[] = [];
  frames: { fn: (t: number) => void; id: number }[] = [];
  now(): number { return this.t; }
  frame(fn: (t: number) => void): unknown { const id = ++this.n; this.frames.push({ fn, id }); return id; }
  cancelFrame(h: unknown): void { this.frames = this.frames.filter(f => f.id !== h); }
  later(fn: () => void, ms: number): unknown { const id = ++this.n; this.timers.push({ at: this.t + ms, fn, id }); return id; }
  cancel(h: unknown): void { this.timers = this.timers.filter(x => x.id !== h); }
  advance(ms: number, step = 10): void {
    const end = this.t + ms;
    while (this.t < end) {
      this.t = Math.min(end, this.t + step);
      const due = this.timers.filter(x => x.at <= this.t); this.timers = this.timers.filter(x => x.at > this.t);
      for (const x of due) x.fn();
      const fr = this.frames; this.frames = [];
      for (const f of fr) f.fn(this.t);
    }
  }
}

describe('when Autoplay goes on', () => {
  function rig(length = 5000): { clock: Clk; s: { moving: boolean; reading: boolean; held: boolean }; auto: Autoplay; gone: number[] } {
    const clock = new Clk();
    const s = { moving: false, reading: false, held: false };
    const gone: number[] = [];
    const auto: Autoplay = new Autoplay({
      clock, moving: () => s.moving, reading: () => s.reading, held: () => s.held,
      next: () => { gone.push(clock.t); auto.page(length); },
    });
    auto.page(length);
    return { clock, s, auto, gone };
  }

  it('without the voice: after the reading time and the pause, page after page', () => {
    const { clock, auto, gone } = rig();
    auto.set(true);
    clock.advance(20_000);
    expect(gone).toEqual([5000 + PAGE_PAUSE_MS, 2 * (5000 + PAGE_PAUSE_MS), 3 * (5000 + PAGE_PAUSE_MS)]);
    expect(PAGE_PAUSE_MS).toBe(1500);
  });

  it('waits for the picture and for the voice, whichever ends later; a voice that starts late is waited for', () => {
    const { clock, s, auto, gone } = rig();
    auto.set(true);
    s.moving = true; s.reading = true;
    clock.advance(6000);
    s.moving = false; auto.look();
    clock.advance(4000); // the voice began 5 s late and still reads
    expect(gone).toEqual([]);
    s.reading = false; auto.look();
    clock.advance(PAGE_PAUSE_MS - 10);
    expect(gone).toEqual([]);
    clock.advance(10);
    expect(gone).toEqual([10_000 + PAGE_PAUSE_MS]);
  });

  it('a voice that never ends does not hold a page forever', () => {
    const { clock, s, auto, gone } = rig();
    s.reading = true;
    auto.set(true);
    clock.advance(5000 + VOICE_LATE_MS + PAGE_PAUSE_MS + 200);
    expect(gone).toHaveLength(1);
  });

  it('switched on while the page is finished: goes on after the pause; switched off: the waiting step is canceled and no timer is left', () => {
    const { clock, auto, gone } = rig();
    clock.advance(30_000);
    expect(clock.timers).toHaveLength(0);
    auto.set(true);
    clock.advance(1000);
    auto.set(false);
    expect(clock.timers).toHaveLength(0);
    clock.advance(10_000);
    expect(gone).toEqual([]);
    auto.set(true);
    clock.advance(PAGE_PAUSE_MS);
    expect(gone).toEqual([41_000 + PAGE_PAUSE_MS]);
  });

  it('another page shown during the pause starts its own count: one step for each page', () => {
    const { clock, auto, gone } = rig();
    auto.set(true);
    clock.advance(5000 + PAGE_PAUSE_MS - 20);
    auto.page(5000);
    clock.advance(5000 + PAGE_PAUSE_MS - 10);
    expect(gone).toEqual([]);
    clock.advance(10);
    expect(gone).toHaveLength(1);
    expect(clock.timers).toHaveLength(1);
  });

  it('held: no reading time counts, and afterwards the whole pause comes again; it never races through pages', () => {
    const { clock, s, auto, gone } = rig();
    auto.set(true);
    clock.advance(3000);
    s.held = true; auto.look();
    clock.advance(600_000);
    expect(gone).toEqual([]);
    s.held = false; auto.look();
    clock.advance(2000 + PAGE_PAUSE_MS - 10);
    expect(gone).toEqual([]);
    clock.advance(20);
    expect(gone).toHaveLength(1);
    // Held during the pause: the pause starts over.
    clock.advance(5000 + 1000);
    s.held = true; auto.look();
    clock.advance(60_000);
    s.held = false; auto.look();
    clock.advance(PAGE_PAUSE_MS - 10);
    expect(gone).toHaveLength(1);
    clock.advance(20);
    expect(gone).toHaveLength(2);
  });

  it('a caption without a clip still gets time to be read', () => {
    expect(readingTime('x'.repeat(100), 4000)).toBe(4000);
    expect(readingTime('x'.repeat(100), undefined)).toBeGreaterThan(5000);
    expect(readingTime('Short.', 0)).toBeGreaterThanOrEqual(2000);
  });
});

describe('Autoplay in the introduction', () => {
  let w: FakeWorld;
  let doc: { hidden?: boolean; addEventListener: unknown };
  let visibility: (() => void)[] = [];
  const confirm = vi.hoisted(() => ({ open: false }));
  vi.mock('../../confirmDialog', async orig => ({ ...await orig<typeof import('../../confirmDialog')>(), confirmOpen: (): boolean => confirm.open }));

  beforeAll(async () => { await import('../viewer'); }, 60000);
  beforeEach(() => {
    w = installIntroDom();
    confirm.open = false;
    visibility = [];
    doc = document as unknown as typeof doc;
    Object.assign(doc, {
      addEventListener: (t: string, fn: () => void): void => { if (t === 'visibilitychange') visibility.push(fn); },
      removeEventListener: (_t: string, fn: () => void): void => { visibility = visibility.filter(x => x !== fn); },
    });
  });
  afterEach(async () => {
    (await import('../viewer')).hideIntro();
    vi.restoreAllMocks();
    w.restore();
  });

  const hide = (on: boolean): void => { doc.hidden = on; for (const fn of visibility) fn(); };
  async function open(opts: Parameters<typeof import('../viewer').showIntro>[1] = {}, motion: 'stills' | 'normal' = 'stills', cache: FigureCache | null = null): Promise<{ view: import('../viewer').IntroView; btn: FakeEl; clock: Clk }> {
    const { showIntro } = await import('../viewer');
    const clock = new Clk();
    const view = showIntro(w.body as unknown as HTMLElement, opts, { motion, cache, clock });
    return { view, clock, btn: (view.root as unknown as FakeEl).querySelector('[data-intro="autoplay"]')! };
  }
  const last = INTRO.flatMap(s => s.steps).length - 1;

  it('off when it opens (nothing goes on, no timer); the button switches it on and off and says so', async () => {
    const { isIntroAutoplaying } = await import('../open');
    const { view, btn, clock } = await open();
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(btn.textContent).toBe('Autoplay');
    expect(btn.getAttribute('aria-label')).toContain('Autoplay');
    clock.advance(120_000);
    expect(view.step).toBe(0);
    expect(clock.timers).toHaveLength(0);
    click(btn);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(btn.classList.contains('on')).toBe(true);
    expect(isIntroAutoplaying()).toBe(true);
    clock.advance(PAGE_PAUSE_MS + 20);
    expect(view.step).toBe(1);
    click(btn);
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(isIntroAutoplaying()).toBe(false);
    clock.advance(120_000);
    expect(view.step).toBe(1);
  });

  it('Next, Back, Play again and keys leave it on, and each page shown gets its own time', async () => {
    const { view, btn, clock } = await open();
    click(btn);
    clock.advance(3000);
    view.next();
    w.key('ArrowRight');
    expect(view.step).toBe(2);
    view.back();
    view.again();
    expect(view.autoplay).toBe(true);
    expect(view.step).toBe(1);
    clock.advance(3000);
    expect(view.step).toBe(1);
    expect(clock.timers).toHaveLength(1);
    clock.advance(20_000);
    expect(view.step).toBeGreaterThan(1);
  });

  it('waits for the voice when a notification is spoken first', async () => {
    const { pageVoice } = await import('../../voice/voice');
    let speaks = true;
    vi.spyOn(pageVoice(), 'expects').mockImplementation(() => speaks);
    const { view, btn, clock } = await open({ step: 1 });
    click(btn);
    clock.advance(15_000);
    expect(view.step).toBe(1);
    speaks = false;
    clock.advance(PAGE_PAUSE_MS + 200);
    expect(view.step).toBe(2);
  });

  it('on the last page it switches itself off; the introduction stays open', async () => {
    const { isIntroOpen, isIntroAutoplaying } = await import('../open');
    const closes: string[] = [];
    const { view, btn, clock } = await open({ step: last - 1, atGameStart: true, onClose: how => closes.push(how) });
    click(btn);
    clock.advance(120_000);
    expect(view.step).toBe(last);
    expect(view.autoplay).toBe(false);
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(isIntroAutoplaying()).toBe(false);
    expect(isIntroOpen()).toBe(true);
    expect(closes).toEqual([]);
    expect(clock.timers).toHaveLength(0);
    // Pressed again there: off again by itself.
    click(btn);
    clock.advance(5000);
    expect(view.autoplay).toBe(false);
    expect(view.step).toBe(last);
  });

  it('is held while the page is hidden and while a question is open, and then goes on one page at a time', async () => {
    const { view, btn, clock } = await open();
    click(btn);
    clock.advance(1000);
    hide(true);
    clock.advance(600_000);
    expect(view.step).toBe(0);
    hide(false);
    clock.advance(PAGE_PAUSE_MS);
    expect(view.step).toBe(0);
    clock.advance(20_000);
    const at = view.step;
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThanOrEqual(3);
    confirm.open = true;
    clock.advance(600_000);
    expect(view.step).toBe(at);
    confirm.open = false;
    clock.advance(PAGE_PAUSE_MS - 100);
    expect(view.step).toBe(at);
  });

  it('is held while a 3D board is still loading', async () => {
    let ready: (v: unknown) => void = () => undefined;
    const cache = { view: () => new Promise(res => { ready = res; }), hold: () => undefined, unhold: () => undefined, get: () => Promise.resolve(null) } as unknown as FigureCache;
    const { view, btn, clock } = await open({ step: 1 }, 'stills', cache);
    click(btn);
    clock.advance(300_000);
    expect(view.step).toBe(1);
    ready(null);
    await new Promise(res => { setTimeout(res, 0); });
    clock.advance(PAGE_PAUSE_MS + 200);
    expect(view.step).toBe(2);
  });

  it('closed: no timer is left, the page may sleep again, and it is off when opened again', async () => {
    const { isIntroAutoplaying, onIntroAutoplay } = await import('../open');
    const seen: boolean[] = [];
    const off = onIntroAutoplay(() => seen.push(isIntroAutoplaying()));
    const a = await open({ step: 3 });
    click(a.btn);
    a.clock.advance(1000);
    click((a.view.root as unknown as FakeEl).querySelector('[data-intro="close"]'));
    expect(a.view.autoplay).toBe(false);
    a.clock.advance(1000); // the fallback of giving back the history entry
    expect(a.clock.timers).toHaveLength(0);
    expect(a.clock.frames).toHaveLength(0);
    expect(visibility).toHaveLength(0);
    expect(seen).toEqual([true, false]);
    off();
    const b = await open();
    expect(b.view.autoplay).toBe(false);
  });
});
