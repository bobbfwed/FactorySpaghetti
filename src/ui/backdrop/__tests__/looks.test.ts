// The looks behind the start menu in turn (looks.ts), with a fake clock: the order, how long each
// stays, the look chosen in the lobby, a look that cannot be loaded, standing still while the page is
// hidden, and when they do not take turns at all. And the soft change itself (dissolve.ts).

import { describe, expect, it } from 'vitest';
import { NEW_GAME_THEME, THEMES, type ThemeId } from '../../../themes';
import { LOOK_ORDER, LookTurn, lookAfter } from '../looks';
import { Dissolve } from '../dissolve';

const STAY = 22_000;

class Clock {
  t = 0;
  private seq = 0;
  readonly timers = new Map<number, { at: number; fn: () => void }>();
  now(): number { return this.t; }
  setTimeout(fn: () => void, ms: number): unknown { const id = ++this.seq; this.timers.set(id, { at: this.t + ms, fn }); return id; }
  clearTimeout(id: unknown): void { this.timers.delete(id as number); }
  /** Move on, letting promises settle after every timer. */
  async advance(ms: number): Promise<void> {
    await tick();
    const end = this.t + ms;
    for (;;) {
      const next = [...this.timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      this.timers.delete(next[0]);
      this.t = next[1].at;
      next[1].fn();
      await tick();
    }
    this.t = end;
    await tick();
  }
}
const tick = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

interface Rig { clock: Clock; turn: LookTurn; asked: [ThemeId, boolean, number][]; next: ThemeId[]; bad: Set<ThemeId>; slow: Map<ThemeId, () => void>; may: { now: boolean }; opened: { n: number } }
function rig(hold: ThemeId[] = []): Rig {
  const clock = new Clock();
  const r = { clock, asked: [] as Rig['asked'], next: [] as ThemeId[], bad: new Set<ThemeId>(), slow: new Map<ThemeId, () => void>(), may: { now: true }, opened: { n: 0 } };
  const turn = new LookTurn({
    clock,
    show: async (id, inTurn): Promise<boolean> => {
      r.asked.push([id, inTurn, clock.t]);
      if (hold.includes(id)) await new Promise<void>(res => { r.slow.set(id, res); });
      return !r.bad.has(id);
    },
    next: (id): void => { r.next.push(id); },
    mayTurn: (): boolean => r.may.now,
    opened: (): void => { r.opened.n++; },
  }, () => STAY);
  return { ...r, turn };
}
const ids = (r: Rig): ThemeId[] => r.asked.map(a => a[0]);

describe('the looks behind the menu in turn', () => {
  it('every look once, first the look of new games', () => {
    expect(LOOK_ORDER).toEqual(['colony', 'survey', 'frost', 'mainboard', 'printed']);
    expect(LOOK_ORDER[0]).toBe(NEW_GAME_THEME);
    expect([...LOOK_ORDER].sort()).toEqual(THEMES.map(t => t.id).sort());
    expect(lookAfter('printed')).toBe(NEW_GAME_THEME);
  });

  it('each stays 22 seconds from when it is shown, then the next is asked for, round and round; its code is fetched ahead', async () => {
    const r = rig(['survey']);
    r.turn.open();
    await tick();
    expect([ids(r), r.turn.shown, r.opened.n, r.next]).toEqual([['colony'], 'colony', 1, ['survey']]);
    await r.clock.advance(STAY - 1);
    expect(ids(r)).toEqual(['colony']);
    await r.clock.advance(1);
    expect(r.asked.at(-1)).toEqual(['survey', true, STAY]);
    // It takes five seconds to get ready: Colony stays that much longer, and Survey has its full time.
    await r.clock.advance(5000);
    expect([r.turn.shown, r.turn.busy]).toEqual(['colony', true]);
    r.slow.get('survey')!();
    await tick();
    expect([r.turn.shown, r.turn.busy]).toEqual(['survey', false]);
    await r.clock.advance(STAY - 1);
    expect(ids(r)).toEqual(['colony', 'survey']);
    await r.clock.advance(1 + 3 * STAY);
    expect(ids(r)).toEqual(['colony', 'survey', 'frost', 'mainboard', 'printed', 'colony']);
    expect(r.opened.n).toBe(1);
  });

  it('opening the menu again begins again with the first', async () => {
    const r = rig();
    r.turn.open();
    await r.clock.advance(STAY * 2 + 10);
    expect(r.turn.shown).toBe('frost');
    r.turn.close();
    await r.clock.advance(STAY * 3);
    expect(ids(r)).toEqual(['colony', 'survey', 'frost']);
    r.turn.open();
    await tick();
    expect(r.turn.shown).toBe('colony');
  });

  it('a look that cannot be loaded is left out at once; back at the look shown, that one simply stays', async () => {
    const r = rig();
    r.bad.add('survey').add('frost');
    r.turn.open();
    await r.clock.advance(STAY);
    expect(ids(r)).toEqual(['colony', 'survey', 'frost', 'mainboard']);
    expect(r.turn.shown).toBe('mainboard');
    // Only the printed pieces can be had (offline): they stay, and the others are tried again later.
    const o = rig();
    for (const id of LOOK_ORDER) if (id !== 'printed') o.bad.add(id);
    o.turn.open();
    await tick();
    expect(ids(o)).toEqual(['colony', 'survey', 'frost', 'mainboard', 'printed']);
    expect([o.turn.shown, o.opened.n]).toEqual(['printed', 1]);
    await o.clock.advance(STAY - 1);
    expect(o.asked).toHaveLength(5);
    await o.clock.advance(1);
    expect(ids(o).slice(5)).toEqual(['colony', 'survey', 'frost', 'mainboard']);
    expect(o.turn.shown).toBe('printed');
  });

  it('nothing at all can be shown: the board opens as the table has it', async () => {
    const r = rig();
    for (const id of LOOK_ORDER) r.bad.add(id);
    r.turn.open();
    await tick();
    expect([r.asked.length, r.turn.shown, r.opened.n]).toEqual([5, null, 1]);
  });

  it('the time stands still while the page is hidden or covered', async () => {
    const r = rig();
    r.turn.open();
    await r.clock.advance(15_000);
    r.turn.pause(true);
    await r.clock.advance(600_000);
    expect(ids(r)).toEqual(['colony']);
    r.turn.pause(false);
    await r.clock.advance(6999);
    expect(ids(r)).toEqual(['colony']);
    await r.clock.advance(1);
    expect(ids(r)).toEqual(['colony', 'survey']);
    // Hidden from the start: its full time begins when the page shows.
    const h = rig();
    h.turn.pause(true);
    h.turn.open();
    await h.clock.advance(100_000);
    h.turn.pause(false);
    await h.clock.advance(STAY - 1);
    expect(ids(h)).toEqual(['colony']);
  });

  it('not in turn with reduced motion, Animation Off or data saving: the first stays, and nothing is fetched', async () => {
    const r = rig();
    r.may.now = false;
    r.turn.open();
    await r.clock.advance(STAY * 10);
    expect([ids(r), r.next]).toEqual([['colony'], []]);
  });

  it('the look chosen in the lobby shows at once and stays; back on the menu they go on in turn from there', async () => {
    const r = rig();
    r.turn.open();
    await r.clock.advance(5000);
    r.turn.hold('colony'); // the look of a new room: shown already
    await r.clock.advance(STAY * 3);
    expect(ids(r)).toEqual(['colony']);
    r.turn.hold('mainboard');
    expect(r.asked.at(-1)).toEqual(['mainboard', false, r.clock.t]);
    await r.clock.advance(STAY * 3);
    expect(ids(r)).toEqual(['colony', 'mainboard']);
    r.turn.hold(null);
    await r.clock.advance(STAY - 1);
    expect(r.asked).toHaveLength(2);
    await r.clock.advance(1);
    expect(r.asked.at(-1)![0]).toBe('printed');
  });

  it('chosen while another look is on its way: only the chosen one counts; one that cannot be loaded is not replaced', async () => {
    const r = rig(['survey', 'frost']);
    r.turn.open();
    await r.clock.advance(STAY);
    r.turn.hold('frost');
    r.slow.get('survey')!();
    await tick();
    expect([r.turn.shown, r.turn.busy]).toEqual(['colony', true]);
    r.slow.get('frost')!();
    await tick();
    expect(r.turn.shown).toBe('frost');
    r.bad.add('mainboard');
    r.turn.hold('mainboard');
    await tick();
    expect([ids(r).at(-1), r.turn.shown]).toEqual(['mainboard', 'frost']);
  });

  it('a lobby opened first (a resumed game): its look, not the first of the turn', async () => {
    const r = rig();
    r.turn.hold('printed');
    r.turn.open();
    await tick();
    expect([ids(r), r.opened.n]).toEqual([['printed'], 1]);
  });
});

describe('one look fading into the next', () => {
  function table(): { d: Dissolve; log: string[]; frame(): void; ready(ok?: boolean): Promise<void>; faded(): void } {
    const log: string[] = [];
    const frames = new Set<() => void>();
    let ready: (ok: boolean) => void = () => undefined, faded: () => void = () => undefined;
    const frame = (): void => { log.push('frame'); for (const fn of [...frames]) fn(); };
    const d = new Dissolve({
      show: (id): Promise<boolean> => { log.push(`ask ${id}`); return new Promise(res => { ready = res; }); },
      onFrame: (fn): (() => void) => { frames.add(fn); return (): void => { frames.delete(fn); }; },
      renderNow: frame,
      whenDrawn: (fn): (() => void) => { const f = (): void => { frames.delete(f); fn(); }; frames.add(f); return (): void => { frames.delete(f); }; },
      picture: {
        copy: (): void => { log.push('copy'); }, cover: (): void => { log.push('cover'); }, drop: (): void => { log.push('drop'); },
        fade: (ms, done): (() => void) => { log.push(`fade ${ms}`); faded = done; return (): void => { faded = (): void => undefined; }; },
      },
    });
    return { d, log, frame, ready: async (ok = true): Promise<void> => { ready(ok); await tick(); }, faded: (): void => faded() };
  }

  it('the picture on the screen covers the table at the change, and fades once the new look is drawn', async () => {
    const t = table();
    const done = t.d.change('colony', () => 1200);
    await tick();
    t.frame();
    await t.ready();
    expect(await done).toBe(true);
    expect(t.d.fading).toBe(true);
    t.frame();
    expect(t.log).toEqual(['frame', 'copy', 'ask colony', 'frame', 'copy', 'cover', 'frame', 'fade 1200']);
    t.faded();
    expect(t.log.at(-1)).toBe('drop');
    expect(t.d.fading).toBe(false);
  });

  it('out of sight: no picture, no extra frame; a look that failed changes nothing', async () => {
    const t = table();
    void t.d.change('survey', () => 0);
    await tick();
    await t.ready();
    expect(t.log).toEqual(['ask survey', 'drop']);
    const u = table();
    const done = u.d.change('colony', () => 1200);
    await tick();
    await u.ready(false);
    expect(await done).toBe(false);
    expect(u.log).not.toContain('cover');
    expect(u.d.fading).toBe(false);
  });

  it('a change asked for while one still fades waits for its end; of several only the last is made', async () => {
    const t = table();
    void t.d.change('colony', () => 1200);
    await tick();
    await t.ready();
    t.frame();
    const a = t.d.change('frost', () => 1200), b = t.d.change('printed', () => 1200);
    await tick();
    expect(t.log.filter(l => l.startsWith('ask'))).toEqual(['ask colony']);
    t.faded();
    await tick();
    expect(await a).toBe(false);
    expect(t.log.filter(l => l.startsWith('ask'))).toEqual(['ask colony', 'ask printed']);
    await t.ready();
    expect(await b).toBe(true);
  });

  it('the board goes out of sight in the middle of a fade: the old picture is gone at once', async () => {
    const t = table();
    void t.d.change('colony', () => 1200);
    await tick();
    await t.ready();
    t.frame();
    t.d.drop();
    expect([t.log.at(-1), t.d.fading]).toEqual(['drop', false]);
  });
});
