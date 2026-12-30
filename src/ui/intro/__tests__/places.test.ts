// Where the introduction is offered: the start menu (more prominent until seen), the online lobby
// and the solo set-up ("Watch the introduction": this device only, nothing is sent), and the guide.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeEl } from '../../guide/__tests__/fakeDom';
import { createMemoryHub } from '../../../net/memory';
import { memoryStore } from '../../../session/store';
import { VirtualClock, pump, settled } from '../../../online/__tests__/helpers';
import { AppController, type AppDeps } from '../../../app/controller';
import { click, installIntroDom, type FakeWorld } from './introDom';

const opened: unknown[] = [];
vi.mock('../open', async (orig) => {
  const real = await orig<typeof import('../open')>();
  return { ...real, openIntro: (o?: unknown): void => { opened.push(o ?? {}); } };
});

let w: FakeWorld;
// The first import loads the guide's and the table's code: slow on a busy machine.
beforeAll(async () => { await import('../../lobbyView'); }, 60000);
beforeEach(() => { w = installIntroDom(); opened.length = 0; });
afterEach(() => { w.restore(); });

function device(): { ctrl: AppController; hub: ReturnType<typeof createMemoryHub>; clock: VirtualClock } {
  const clock = new VirtualClock();
  const hub = createMemoryHub({ scheduler: clock });
  const deps: AppDeps = {
    transport: () => hub.transport(),
    saves: memoryStore(),
    identity: memoryStore(),
    location: { search: '', hash: '', base: 'https://example.test/fs/', clearHash: (): void => undefined },
    appVersion: 'test',
    scheduler: clock,
    autoplayDelayMs: 0,
    online: { randomSeed: (): number => 99, retries: 4, retryMs: 500, rejoinDelayMs: 200, welcomeTimeoutMs: 5000 },
  };
  const ctrl = new AppController(deps);
  ctrl.setName('Ann');
  return { ctrl, hub, clock };
}

describe('the start menu', () => {
  it('has "Introduction for new players" next to the guide, more prominent until this device has seen it', async () => {
    const pref = await import('../introPref');
    pref.resetIntroSeenCache();
    const { menuView } = await import('../../menuView');
    const { ctrl } = device();
    const view = menuView(ctrl, '0.1.13');
    const el = view.el as unknown as FakeEl;
    const btn = el.querySelector('[data-intro-open="menu"]')!;
    expect(btn.textContent).toContain('Introduction for new players');
    expect(btn.textContent).toContain('start here · about 9 minutes');
    // Placed just before the guide's button.
    const guide = el.querySelector('[data-guide="1"]')!;
    const kids = btn.parentNode!.children;
    expect(kids.indexOf(guide) - kids.indexOf(btn)).toBe(1);
    expect(btn.classList.contains('first')).toBe(true);
    click(btn);
    expect(opened).toHaveLength(1);
    pref.markIntroSeen();
    expect(btn.classList.contains('first')).toBe(false);
    expect(btn.textContent).toContain('the basics · about 9 minutes');
    view.unmounted?.();
  });
});

describe('the lobby', () => {
  it('online and solo both offer "Watch the introduction"; pressing it opens it on this device and sends nothing', async () => {
    const { lobbyView } = await import('../../lobbyView');
    const { ctrl, hub, clock } = device();
    await settled({ hub, clock }, ctrl.host());
    await pump(hub, clock, () => ctrl.screen === 'lobby');
    const online = lobbyView(ctrl);
    online.update();
    const seq = ctrl.room!.seq;
    const btn = (online.el as unknown as FakeEl).querySelector('[data-intro-open="lobby"]')!;
    expect(btn.textContent).toBe('Watch the introduction');
    expect(btn.parentNode!.textContent).toContain('A tour of the game (about 9 minutes), on this device only.');
    click(btn);
    expect(opened).toHaveLength(1);
    expect(ctrl.room!.seq).toBe(seq);
    expect(ctrl.screen).toBe('lobby');

    const solo = device();
    await settled({ hub: solo.hub, clock: solo.clock }, solo.ctrl.solo());
    const sv = lobbyView(solo.ctrl);
    sv.update();
    const sbtn = (sv.el as unknown as FakeEl).querySelector('[data-intro-open="solo"]')!;
    expect(sbtn.textContent).toBe('Watch the introduction');
    click(sbtn);
    expect(opened).toHaveLength(2);
  });
});

describe('the guide', () => {
  it('its first topic and "Starting a game" carry a button that opens the introduction', async () => {
    const { renderPage } = await import('../../guide/render');
    const { GUIDE } = await import('../../guide/content');
    const find = (n: unknown): boolean => {
      if (!n || typeof n !== 'object') return false;
      const v = n as { attrs?: Record<string, string> | null; children?: unknown[] };
      if (v.attrs?.['data-nav'] === 'intro') return true;
      return (v.children ?? []).some(find);
    };
    const first = GUIDE.sections[0]!.topics[0]!;
    expect(find(renderPage(GUIDE, first))).toBe(true);
    expect(find(renderPage(GUIDE, 'starting'))).toBe(true);
  });
});
