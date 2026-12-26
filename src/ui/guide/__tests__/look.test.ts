// The look of the board in the guide's pictures: whose it is on each screen, that pictures are kept for
// each look and let go again, and that one in which another look stands in is not remembered.

/* eslint-disable @typescript-eslint/explicit-function-return-type -- small stand-ins */
import { describe, expect, it, vi } from 'vitest';
import type { AppController } from '../../../app/controller';
import { NEW_GAME_THEME, type ThemeId } from '../../../themes';
import { INTRO_LOOK } from '../../intro/look';
import { FigureCache, LOOKS_KEPT, type FigureJob, type FigureRenderer, type Rendered } from '../figures/jobs';
import { lookOnScreen } from '../look';
import { guideLook, onGuideLook, setGuideLook } from '../open';

type Ctrl = Parameters<typeof lookOnScreen>[0];
const ctrl = (screen: AppController['screen'], o: { room?: string; replay?: string; resume?: string } = {}): Ctrl => ({
  screen,
  room: o.room ? { settings: { theme: o.room } } : null,
  state: { replay: { theme: o.replay }, resume: o.resume ? { save: { room: { settings: { theme: o.resume } } } } : null },
} as unknown as Ctrl);
const stored = (id: string | null): { get(): string | null } => ({ get: () => id });

describe('whose look the guide has', () => {
  it('the room\'s in a game and in the lobby, whatever was chosen last on this device', () => {
    expect(lookOnScreen(ctrl('game', { room: 'frost' }), stored('survey'))).toBe('frost');
    expect(lookOnScreen(ctrl('lobby', { room: 'survey' }), stored('frost'))).toBe('survey');
  });
  it('the replay\'s, also when it says none (the 3D-printed one, as the table shows it)', () => {
    expect(lookOnScreen(ctrl('replay', { replay: 'frost' }), stored('survey'))).toBe('frost');
    expect(lookOnScreen(ctrl('replay'), stored('survey'))).toBe('printed');
  });
  it('the saved game\'s that is about to go on', () => {
    expect(lookOnScreen(ctrl('resume-setup', { resume: 'survey' }), stored('frost'))).toBe('survey');
  });
  it('on the start menu the one a new game would start with', () => {
    expect(lookOnScreen(ctrl('menu'), stored('frost'))).toBe('frost');
    expect(lookOnScreen(ctrl('menu'), stored(null))).toBe(NEW_GAME_THEME);
    expect(lookOnScreen(ctrl('menu'), stored('mainboard'))).toBe(NEW_GAME_THEME);
  });
  it('an open guide is told once when it changes; the introduction has its own', () => {
    setGuideLook('colony');
    const told = vi.fn(), off = onGuideLook(told);
    setGuideLook('frost'); setGuideLook('frost');
    expect(told).toHaveBeenCalledTimes(1);
    expect(guideLook()).toBe('frost');
    off();
    setGuideLook('survey');
    expect(told).toHaveBeenCalledTimes(1);
    expect(INTRO_LOOK).toBe('colony');
  });
});

describe('the pictures of each look', () => {
  const ore: FigureJob = { t: 'model', model: 'ore', w: 10, h: 10 }, plate: FigureJob = { ...ore, model: 'plate' };
  const setup = (draw: (job: FigureJob, look: ThemeId) => Rendered | null): { cache: FigureCache; drawn: string[]; gone: string[] } => {
    const drawn: string[] = [], gone: string[] = [];
    const r: FigureRenderer = { render: (job, look) => { drawn.push(`${look}/${(job as { model: string }).model}`); return Promise.resolve(draw(job, look)); }, dispose: () => undefined };
    return { drawn, gone, cache: new FigureCache(() => Promise.resolve(r), { setTimer: () => 0, clearTimer: () => undefined, revoke: (u) => { gone.push(u); } }) };
  };
  const plain = (job: FigureJob, look: ThemeId): Rendered => ({ url: `${look}/${(job as { model: string }).model}`, marks: [], look });

  it('are drawn once for each look', async () => {
    const { cache, drawn } = setup(plain);
    await cache.get(ore, 'colony'); await cache.get(ore, 'frost'); await cache.get(ore, 'colony');
    expect(drawn).toEqual(['colony/ore', 'frost/ore']);
    expect(await cache.get(ore, 'frost')).toMatchObject({ url: 'frost/ore' });
  });

  it('those of the look not asked for the longest are let go, never the 3D-printed one\'s (the panel "To place" keeps their addresses)', async () => {
    expect(LOOKS_KEPT).toBe(2);
    const { cache, gone, drawn } = setup(plain);
    await cache.get(ore);
    await cache.get(ore, 'colony'); await cache.get(plate, 'colony');
    await cache.get(ore, 'survey');
    await cache.get(ore, 'frost');
    await Promise.resolve();
    expect(gone).toEqual(['colony/ore', 'colony/plate']);
    await cache.get(ore, 'colony');
    expect(drawn.filter(d => d === 'colony/ore')).toHaveLength(2);
    await cache.get(ore);
    expect(drawn.filter(d => d === 'printed/ore')).toHaveLength(1);
  });

  it('a picture in which another look stands in is shown until the guide closes, then asked for again', async () => {
    let offline = true;
    const { cache, gone, drawn } = setup((job, look) => (offline ? { ...plain(job, 'colony') } : plain(job, look)));
    expect(await cache.get(ore, 'survey')).toMatchObject({ look: 'colony' });
    await cache.get(ore, 'survey');
    expect(drawn).toHaveLength(1);
    offline = false;
    cache.closed();
    expect(gone).toEqual(['colony/ore']);
    expect(await cache.get(ore, 'survey')).toMatchObject({ url: 'survey/ore' });
  });

  /** A renderer that finishes a picture only when told to; `made`: how many renderers there were. */
  const slow = (): { cache: FigureCache; drawn: string[]; gone: string[]; finish: (() => void)[]; made: { n: number; disposed: number } } => {
    const drawn: string[] = [], gone: string[] = [], finish: (() => void)[] = [], made = { n: 0, disposed: 0 };
    const make = (): Promise<FigureRenderer> => {
      made.n++;
      return Promise.resolve({
        render: (job) => { const name = (job as { model: string }).model; drawn.push(name); return new Promise<Rendered>(res => { finish.push(() => { res({ url: name, marks: [] }); }); }); },
        dispose: () => { made.disposed++; },
      });
    };
    return { drawn, gone, finish, made, cache: new FigureCache(make, { setTimer: () => 0, clearTimer: () => undefined, revoke: (u) => { gone.push(u); } }) };
  };
  const settle = (): Promise<void> => new Promise(res => { setTimeout(res, 0); });

  it('those still waiting when the guide closes are not drawn, make no renderer, and are asked for again by the next visit', async () => {
    const { cache, drawn, gone, finish, made } = slow();
    const first = cache.get(ore, 'colony'), second = cache.get(plate, 'colony');
    await settle();
    expect(drawn).toEqual(['ore']);
    cache.closed();
    // Opened again before the old picture is done: a new wish, not the one given up.
    const again = cache.get(plate, 'colony');
    finish[0]!();
    expect(await first).toBeNull();
    expect(await second).toBeNull();
    await settle();
    expect(gone).toEqual(['ore']);
    expect(drawn).toEqual(['ore', 'plate']);
    expect(made).toEqual({ n: 2, disposed: 1 });
    finish[1]!();
    expect(await again).toMatchObject({ url: 'plate' });
  });

  it('closing with pictures waiting makes no second renderer', async () => {
    const { cache, finish, made } = slow();
    void cache.get(ore, 'colony'); void cache.get(plate, 'colony');
    await settle();
    cache.closed();
    finish[0]!();
    await settle();
    expect(made).toEqual({ n: 1, disposed: 1 });
  });

  it('the game screen\'s own picture ("To place") is drawn even if the guide closes meanwhile', async () => {
    const { cache, drawn, finish } = slow();
    void cache.get(ore, 'colony');
    const own = cache.get(plate);
    await settle();
    cache.closed();
    finish[0]!();
    await settle();
    expect(drawn).toEqual(['ore', 'plate']);
    finish[1]!();
    expect(await own).toMatchObject({ url: 'plate' });
  });

  it('a picture that could not be drawn (the graphics context was lost) is asked for again after the guide closed', async () => {
    let lost = true;
    const { cache, drawn } = setup((job, look) => (lost ? null : plain(job, look)));
    expect(await cache.get(ore, 'colony')).toBeNull();
    expect(await cache.get(ore, 'colony')).toBeNull();
    expect(drawn).toHaveLength(1);
    lost = false;
    cache.closed();
    expect(await cache.get(ore, 'colony')).toMatchObject({ url: 'colony/ore' });
  });

  it('the next picture is drawn as soon as the one before is off the renderer, not when it is packed', async () => {
    const order: string[] = [];
    let pack: () => void = () => undefined;
    const r: FigureRenderer = {
      render: async (job, _look, drawn) => {
        const name = (job as { model: string }).model;
        order.push(`draw ${name}`);
        drawn?.();
        if (name === 'ore') await new Promise<void>(res => { pack = res; });
        order.push(`done ${name}`);
        return { url: name, marks: [] };
      },
      dispose: () => undefined,
    };
    const cache = new FigureCache(() => Promise.resolve(r), { setTimer: () => 0, clearTimer: () => undefined });
    const first = cache.get(ore, 'colony');
    await cache.get(plate, 'colony');
    expect(order).toEqual(['draw ore', 'draw plate', 'done plate']);
    pack();
    expect(await first).toMatchObject({ url: 'ore' });
  });
});
