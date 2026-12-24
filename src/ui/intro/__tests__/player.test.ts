// The introduction's controls as plain functions, the part runner with a fake clock, and the
// device preference "seen".

import { describe, expect, it } from 'vitest';
import { clampStep, navKey, navLabels } from '../nav';
import { PartRunner, STILL_PART_MS, type PartStage } from '../runner';
import { INTRO_SEEN_KEY, loadIntroSeen, saveIntroSeen } from '../introPref';
import type { Clock } from '../../guide/figures/player';

describe('labels and keys', () => {
  it('Next, then Done or Start playing on the last step; Close, or Skip introduction at a game start', () => {
    expect(navLabels(0, 30, false)).toMatchObject({ next: 'Next', close: 'Close', backDisabled: true, position: '1 of 30' });
    expect(navLabels(3, 30, false)).toMatchObject({ next: 'Next', backDisabled: false, position: '4 of 30' });
    expect(navLabels(29, 30, false).next).toBe('Done');
    expect(navLabels(29, 30, true)).toMatchObject({ next: 'Start playing', close: 'Skip introduction' });
    expect(navLabels(14, 30, false).progress).toBeCloseTo(0.5);
  });

  it('Right, Space and Enter: next; Left: back; Escape: skip; others nothing', () => {
    expect(['ArrowRight', ' ', 'Enter'].map(navKey)).toEqual(['next', 'next', 'next']);
    expect(navKey('ArrowLeft')).toBe('back');
    expect(navKey('Escape')).toBe('skip');
    expect(navKey('a')).toBeNull();
  });

  it('a step asked for from outside is kept inside the introduction', () => {
    expect(clampStep(undefined, 30)).toBe(0);
    expect(clampStep(-4, 30)).toBe(0);
    expect(clampStep(7.6, 30)).toBe(7);
    expect(clampStep(99, 30)).toBe(29);
  });
});

class Clk implements Clock {
  t = 0; private n = 0;
  timers: { at: number; fn: () => void; id: number }[] = [];
  frames: { fn: (t: number) => void; id: number }[] = [];
  now(): number { return this.t; }
  frame(fn: (t: number) => void): unknown { const id = ++this.n; this.frames.push({ fn, id }); return id; }
  cancelFrame(h: unknown): void { this.frames = this.frames.filter(f => f.id !== h); }
  later(fn: () => void, ms: number): unknown { const id = ++this.n; this.timers.push({ at: this.t + ms, fn, id }); return id; }
  cancel(h: unknown): void { this.timers = this.timers.filter(x => x.id !== h); }
  advance(ms: number): void {
    const end = this.t + ms;
    while (this.t < end) {
      this.t = Math.min(end, this.t + 16);
      const due = this.timers.filter(x => x.at <= this.t); this.timers = this.timers.filter(x => x.at > this.t);
      for (const x of due) x.fn();
      const fr = this.frames; this.frames = [];
      for (const f of fr) f.fn(this.t);
    }
  }
}

function stage(): PartStage & { log: string[]; held: boolean } {
  const s = {
    log: [] as string[], held: false,
    rest: (i: number): void => { s.log.push(`rest ${i}`); },
    begin: (i: number, k: number): void => { s.log.push(`begin ${i} ${k}`); },
    tick: (): void => undefined,
    running: (on: boolean): void => { s.held = on; s.log.push(on ? 'hold' : 'free'); },
  };
  return s;
}

describe('the part runner', () => {
  const opts = (st: PartStage, clock: Clock, motion: 'stills' | 'fast' | 'normal'): ConstructorParameters<typeof PartRunner>[0] => ({
    stage: st, clock, motion,
    duration: (): number => 500,
    moves: (i: number): boolean => i !== 1,
    hold: (i: number): number | null => (i === 1 ? 300 : null),
  });

  it('plays each part in turn (a still part rests for its hold time) and rests on the last', () => {
    const clock = new Clk(); const st = stage(); let done = 0;
    const r = new PartRunner(opts(st, clock, 'normal'));
    r.play(0, 2, () => { done++; });
    expect(r.playing).toBe(true);
    clock.advance(400);
    expect(st.log).toEqual(['hold', 'begin 0 1']);
    clock.advance(200);
    expect(st.log.slice(2)).toEqual(['rest 0', 'rest 1']);
    clock.advance(2000);
    expect(st.log.slice(-3)).toEqual(['rest 2', 'rest 2', 'free']);
    expect(done).toBe(1);
    expect(r.playing).toBe(false);
    expect(st.held).toBe(false);
  });

  it('Fast halves the times; stopping leaves no timer or frame and lets the renderer go', () => {
    const clock = new Clk(); const st = stage();
    const r = new PartRunner(opts(st, clock, 'fast'));
    r.play(0, 0);
    expect(st.log).toContain('begin 0 0.5');
    r.stop();
    expect(clock.timers.length + clock.frames.length).toBe(0);
    expect(st.held).toBe(false);
  });

  it('a part with moves and a hold time stays that long before the next begins', () => {
    const clock = new Clk(); const st = stage();
    const r = new PartRunner({ ...opts(st, clock, 'normal'), moves: (): boolean => true, hold: (i): number | null => (i === 0 ? 1000 : null) });
    r.play(0, 1);
    clock.advance(1400);
    expect(st.log.slice(-1)).toEqual(['rest 0']);
    clock.advance(200);
    expect(st.log.slice(-1)).toEqual(['begin 1 1']);
    r.stop();
  });

  it('a part with a cue waits until the caption has been read that far, then starts; what came before is shown meanwhile', () => {
    const clock = new Clk(); const st = stage(); let heard: number | null = null;
    const r = new PartRunner({
      ...opts(st, clock, 'normal'), moves: (): boolean => true, cue: (i): number | null => [1000, null, 3000][i] ?? null,
      reading: (): number | null => (heard === null ? null : clock.t - heard), pace: (i): number => (i === 2 ? 0.5 : 1),
    });
    r.play(0, 2);
    expect(st.log).toEqual(['hold', 'rest -1']);
    clock.advance(5000); // the voice has not started: it keeps waiting
    expect(st.log).toHaveLength(2);
    heard = clock.t;
    clock.advance(950);
    expect(st.log).toHaveLength(2);
    clock.advance(200);
    expect(st.log.slice(2)).toEqual(['begin 0 1']);
    clock.advance(1750); // part 1 follows by itself; part 2 waits for its words
    expect(st.log.slice(3)).toEqual(['rest 0', 'begin 1 1', 'rest 1']);
    clock.advance(200);
    expect(st.log.slice(-1)).toEqual(['begin 2 0.5']);
    r.stop();
    expect(clock.timers.length + clock.frames.length).toBe(0);
  });

  it('without motion it shows the last part at once', () => {
    const clock = new Clk(); const st = stage(); let done = 0;
    new PartRunner(opts(st, clock, 'stills')).play(0, 2, () => { done++; });
    expect(st.log).toEqual(['rest 2']);
    expect(done).toBe(1);
    expect(STILL_PART_MS).toBeGreaterThan(0);
  });
});

describe('the "seen" preference', () => {
  it('is stored on the device under fs.intro.seen; nothing stored means not seen; failing storage is no error', () => {
    const m = new Map<string, string>();
    const kv = { getItem: (k: string): string | null => m.get(k) ?? null, setItem: (k: string, v: string): void => { m.set(k, v); } };
    expect(INTRO_SEEN_KEY).toBe('fs.intro.seen');
    expect(loadIntroSeen(kv)).toBe(false);
    saveIntroSeen(kv);
    expect(loadIntroSeen(kv)).toBe(true);
    const broken = { getItem: (): string => { throw new Error('no'); }, setItem: (): void => { throw new Error('no'); } };
    expect(loadIntroSeen(broken)).toBe(false);
    expect(() => saveIntroSeen(broken)).not.toThrow();
    expect(loadIntroSeen(null)).toBe(false);
  });
});
