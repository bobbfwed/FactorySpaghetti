// "Look of the board" without a browser: the host's choice (one radio group, tap and keys), what
// everyone else sees, who gets which in the lobby and the game menu, and asking the table for a look.

import { readFileSync, statSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeEl, installFakeDom } from '../guide/__tests__/fakeDom';
import type { AppController } from '../../app/controller';
import type { Room, RoomSettings } from '../../session/room';
import { defaultSettings, newLobbyRoom } from '../../session/room';
import { THEMES, type ThemeId } from '../../themes';
import { THEME_SETTING_NAME, themeKeyMove, themePicker, themePictureUrl, themeShown } from '../themePicker';
import { resumeTimers, settingsBlock } from '../lobbyView';
import { THEME_RETRY_MS, ThemeKeeper, showTheme, showThemeFirst } from '../tableTheme';

let restore: () => void;
beforeEach(() => { restore = installFakeDom(); });
afterEach(() => { restore(); vi.useRealTimers(); });

const fake = (el: unknown): FakeEl => el as FakeEl;
const fire = (el: FakeEl, type: string, ev: Record<string, unknown> = {}): void =>
  (el as unknown as { _on: Record<string, (e: unknown) => void> })._on[type]!({ currentTarget: el, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...ev });
const cards = (root: FakeEl): FakeEl[] => root.querySelectorAll('[role="radio"][data-theme]');

describe('the host\'s choice', () => {
  it('is one radio group with every look in order: picture, name and line; the chosen one is marked and has a tick', () => {
    const row = fake(themePicker('colony', () => undefined));
    expect(row.getAttribute('role')).toBe('radiogroup');
    expect(row.getAttribute('aria-label')).toBe('Look of the board');
    const all = cards(row);
    expect(all.map(c => c.getAttribute('data-theme'))).toEqual(THEMES.map(t => t.id));
    all.forEach((c, i) => {
      const t = THEMES[i]!, on = t.id === 'colony';
      expect(c.textContent).toContain(t.name);
      expect(c.textContent).toContain(t.blurb);
      expect(c.querySelector('img')!.getAttribute('src')).toBe(themePictureUrl(t.id));
      expect(c.getAttribute('aria-checked')).toBe(String(on));
      expect(c.getAttribute('tabindex')).toBe(on ? '0' : '-1');
      expect(c.querySelector('.theme-tick')!.childNodes.length).toBe(on ? 1 : 0);
    });
  });

  it('a tap chooses; a tap on the chosen one does nothing', () => {
    const picked: ThemeId[] = [];
    const all = cards(fake(themePicker('printed', id => picked.push(id))));
    fire(all[4]!, 'click');
    fire(all[0]!, 'click');
    expect(picked).toEqual(['frost']);
  });

  it('the arrow keys, Home and End move to a look and choose it; other keys are left alone', () => {
    expect([themeKeyMove('ArrowRight', 0, 5), themeKeyMove('ArrowDown', 4, 5), themeKeyMove('ArrowLeft', 0, 5), themeKeyMove('ArrowUp', 3, 5), themeKeyMove('Home', 3, 5), themeKeyMove('End', 0, 5), themeKeyMove('Tab', 1, 5)])
      .toEqual([1, 0, 4, 2, 0, 4, null]);
    const picked: ThemeId[] = [];
    const row = fake(themePicker('printed', id => picked.push(id)));
    const all = cards(row);
    const focused: number[] = [];
    all.forEach((c, i) => { (c as unknown as { focus(): void }).focus = (): number => focused.push(i); });
    const key = (k: string, at: number): { preventDefault: ReturnType<typeof vi.fn> } => {
      const ev = { key: k, target: { closest: (): FakeEl => all[at]! }, preventDefault: vi.fn(), stopPropagation: vi.fn() };
      fire(row, 'keydown', ev);
      return ev;
    };
    expect(key('ArrowRight', 0).preventDefault).toHaveBeenCalled();
    key('End', 1);
    expect(key('Enter', 1).preventDefault).not.toHaveBeenCalled(); // the button's own press
    expect(focused).toEqual([1, 4]);
    expect(picked).toEqual(['survey', 'frost']);
  });

  it('every look has its small picture, at most 20 KB', () => {
    for (const t of THEMES) {
      const url = new URL(`../../../public/themes/thumbs/${t.id}.webp`, import.meta.url);
      expect(statSync(url).size).toBeLessThanOrEqual(20_000);
      expect(readFileSync(url).subarray(8, 12).toString('latin1')).toBe('WEBP');
    }
  });
});

describe('who sees what', () => {
  const room = (patch: Partial<RoomSettings>): Room => newLobbyRoom('ABCDE', 'Ann', { ...defaultSettings(), ...patch });
  const stub = (setTheme = vi.fn(async () => true)): { ctrl: AppController; setTheme: typeof setTheme } =>
    ({ ctrl: { state: { solo: false }, setTheme, configure: async () => true, setBotSpeed: async () => true } as unknown as AppController, setTheme });

  it('in the lobby the host chooses among all, and the choice goes to the room', () => {
    const { ctrl, setTheme } = stub();
    const el = fake(settingsBlock(ctrl, room({ theme: 'survey' }), true));
    expect(cards(el)).toHaveLength(THEMES.length);
    expect(el.querySelector('[data-theme-shown]')).toBeNull();
    fire(cards(el)[2]!, 'click');
    expect(setTheme.mock.calls).toEqual([['mainboard']]);
  });

  it('everyone else sees the chosen look with its picture, and nothing to press', () => {
    const el = fake(settingsBlock(stub().ctrl, room({ theme: 'survey' }), false));
    expect(cards(el)).toHaveLength(0);
    expect(el.querySelectorAll('button')).toHaveLength(0);
    const shown = el.querySelector('[data-theme-shown]')!;
    expect(shown.getAttribute('data-theme-shown')).toBe('survey');
    expect(shown.textContent).toContain(THEME_SETTING_NAME);
    expect(shown.textContent).toContain('Orbital Survey');
    expect(shown.querySelector('img')!.getAttribute('src')).toBe(themePictureUrl('survey'));
  });

  it('a room without the setting, or with a look of a newer version, shows the 3D-printed one', () => {
    for (const theme of [undefined, 'volcano']) {
      expect(fake(themeShown({ ...defaultSettings(), theme: theme as unknown as ThemeId })).getAttribute('data-theme-shown')).toBe('printed');
    }
  });

  it('a saved game before it continues: the host may choose, the others see it', () => {
    const st = { ...defaultSettings(), theme: 'frost' as const };
    expect(cards(fake(resumeTimers(stub().ctrl, st, true, true)))).toHaveLength(THEMES.length);
    const guest = fake(resumeTimers(stub().ctrl, st, false, false));
    expect(cards(guest)).toHaveLength(0);
    expect(guest.querySelector('[data-theme-shown]')!.getAttribute('data-theme-shown')).toBe('frost');
  });
});

describe('asking the table for a look', () => {
  it('a table without themes, or a look that cannot be loaded, never stops the screen', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await showTheme({}, 'frost');
    await showTheme({ setTheme: () => Promise.reject(new Error('offline')) }, 'frost');
    await showThemeFirst({ setTheme: () => Promise.reject(new Error('offline')) }, 'frost');
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('waits for a look until it is shown, but not for ever, and never for the 3D-printed one', async () => {
    vi.useFakeTimers();
    const never = { setTheme: vi.fn(() => new Promise<boolean>(() => undefined)) };
    await showThemeFirst(never, 'printed');
    expect(never.setTheme).toHaveBeenCalledWith('printed');
    let done = false;
    void showThemeFirst(never, 'colony', 5000).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(4999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);

    let shown = (): void => undefined;
    done = false;
    void showThemeFirst({ setTheme: () => new Promise<boolean>(r => { shown = (): void => r(true); }) }, 'colony', 5000).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toBe(false);
    shown();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a look that could not be loaded', () => {
  const setup = (): { net: EventTarget; keeper: ThemeKeeper; changes: boolean[]; table: { setTheme: ReturnType<typeof vi.fn<(id: ThemeId) => Promise<boolean>>> }; online(): void } => {
    const net = new EventTarget(), changes: boolean[] = [];
    const keeper: ThemeKeeper = new ThemeKeeper(() => { changes.push(keeper.failed); }, net);
    return { net, keeper, changes, table: { setTheme: vi.fn<(id: ThemeId) => Promise<boolean>>(() => Promise.resolve(false)) }, online: (): void => { net.dispatchEvent(new Event('online')); } };
  };
  const settle = (ms = 0): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

  it('is asked for again when the device comes online, and told once it shows', async () => {
    vi.useFakeTimers();
    const { keeper, table, changes, online } = setup();
    await keeper.ask(table, 'colony');
    await keeper.ask(table, 'colony'); // every room that arrives asks: once is enough
    expect([table.setTheme.mock.calls.length, keeper.failed, changes]).toEqual([1, true, [true]]);
    table.setTheme.mockResolvedValue(true);
    online();
    await settle();
    expect([table.setTheme.mock.calls.length, keeper.failed, changes]).toEqual([2, false, [true, false]]);
    online();
    await settle(1e6);
    expect(table.setTheme).toHaveBeenCalledTimes(2);
    keeper.dispose();
  });

  it('is asked for at a slowing pace, then no more, and again when somebody taps it', async () => {
    vi.useFakeTimers();
    const { keeper, table } = setup();
    await keeper.ask(table, 'colony');
    let n = 1;
    for (const ms of THEME_RETRY_MS) {
      await settle(ms - 1);
      expect(table.setTheme).toHaveBeenCalledTimes(n);
      await settle(1);
      expect(table.setTheme).toHaveBeenCalledTimes(++n);
    }
    await settle(1e7);
    expect(table.setTheme).toHaveBeenCalledTimes(n);
    keeper.again();
    await settle();
    expect(table.setTheme).toHaveBeenCalledTimes(n + 1);
    keeper.dispose();
    await settle(1e7);
    expect([table.setTheme.mock.calls.length, vi.getTimerCount()]).toEqual([n + 1, 0]);
  });

  it('another look chosen meanwhile is the one that counts', async () => {
    vi.useFakeTimers();
    const { keeper, table } = setup();
    let late = (_ok: boolean): void => undefined;
    table.setTheme.mockImplementation(id => (id === 'colony' ? new Promise(ok => { late = ok; }) : Promise.resolve(true)));
    void keeper.ask(table, 'colony');
    await keeper.ask(table, 'frost');
    late(false);
    await settle(1e6);
    expect([keeper.failed, table.setTheme.mock.calls.map(c => c[0])]).toEqual([false, ['colony', 'frost']]);
    keeper.dispose();
  });

  it('a tap on the chosen look tries it again only when it failed', () => {
    const pick = vi.fn(), again = vi.fn();
    fire(cards(fake(themePicker('survey', pick)))[1]!, 'click');
    fire(cards(fake(themePicker('survey', pick, again)))[1]!, 'click');
    expect([pick.mock.calls.length, again.mock.calls.length]).toEqual([0, 1]);
  });
});
