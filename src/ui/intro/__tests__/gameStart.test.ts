// The introduction at the start of a game: the host's switch in both lobbies (and its default in a
// solo set-up), the guests' read-only line, opening once per game start, introDone on skip and on
// the last step, the waiting notice and the host's "Start without waiting" with its question, the
// "game has started" line, and nothing offered (skip button, reminder, tutorial tip) while the game waits.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeEl } from '../../guide/__tests__/fakeDom';
import { createMemoryHub } from '../../../net/memory';
import { memoryStore } from '../../../session/store';
import { VirtualClock, pump, settled } from '../../../online/__tests__/helpers';
import { AppController, type AppDeps } from '../../../app/controller';
import type { Room } from '../../../session/room';
import type { IntroOptions } from '../open';
import { click, installIntroDom, type FakeWorld } from './introDom';
import { asCtrl, fakeCtrl } from './fakeCtrl';

const opened: IntroOptions[] = [];
vi.mock('../open', async (orig) => {
  const real = await orig<typeof import('../open')>();
  return { ...real, openIntro: (o: IntroOptions = {}): void => { opened.push(o); } };
});

let w: FakeWorld;
beforeAll(async () => { await import('../../lobbyView'); await import('../viewer'); }, 60000);
beforeEach(async () => {
  w = installIntroDom();
  opened.length = 0;
  (await import('../gameStart')).resetIntroAtStart();
  (await import('../introPref')).resetIntroSeenCache();
});
afterEach(async () => {
  (await import('../viewer')).hideIntro();
  (await import('../../confirmDialog')).closeConfirm();
  w.restore();
});

describe('the words', () => {
  it('name one, two and three players', async () => {
    const { introWaitText, startNowQuestion, START_ALONE_QUESTION } = await import('../gameStart');
    expect(introWaitText(['Bea'])).toBe('Waiting for Bea to finish the introduction');
    expect(introWaitText(['Bea', 'Cal'])).toBe('Waiting for Bea and Cal to finish the introduction');
    expect(introWaitText(['Bea', 'Cal', 'Dan'])).toBe('Waiting for Bea, Cal, and Dan to finish the introduction');
    expect(startNowQuestion(['Bea', 'Cal'])).toBe('Start the game now? Bea and Cal are still watching the introduction.');
    expect(startNowQuestion(['Bea'])).toBe('Start the game now? Bea is still watching the introduction.');
    expect(startNowQuestion([])).toBe(START_ALONE_QUESTION);
  });
});

// ── Lobbies, with real controllers on an in-memory network ──

interface World { hub: ReturnType<typeof createMemoryHub>; clock: VirtualClock }
function world(): World { const clock = new VirtualClock(); return { clock, hub: createMemoryHub({ scheduler: clock }) }; }
function device(wd: World, name: string): AppController {
  const deps: AppDeps = {
    transport: () => wd.hub.transport(), saves: memoryStore(), identity: memoryStore(),
    location: { search: '', hash: '', base: 'https://example.test/fs/', clearHash: (): void => undefined },
    appVersion: 'test', scheduler: wd.clock, autoplayDelayMs: 0,
    online: { randomSeed: (): number => 99, retries: 4, retryMs: 500, rejoinDelayMs: 200, welcomeTimeoutMs: 5000 },
  };
  const c = new AppController(deps);
  c.setName(name);
  return c;
}

describe('the host\'s switch', () => {
  it('online: off to begin with; the host turns it on; a guest sees only the line', async () => {
    const { lobbyView, INTRO_SWITCH_NOTE } = await import('../../lobbyView');
    const wd = world();
    const host = device(wd, 'Ann');
    await settled(wd, host.host());
    await pump(wd.hub, wd.clock, () => host.screen === 'lobby');
    const hv = lobbyView(host);
    hv.update();
    const sw = (hv.el as unknown as FakeEl).querySelector('[data-intro-switch]')!;
    expect(sw.textContent).toBe('Start with the introduction');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect((hv.el as unknown as FakeEl).textContent).toContain(INTRO_SWITCH_NOTE);
    click(sw);
    await pump(wd.hub, wd.clock, () => host.room!.settings.intro === true);
    // (A fresh view: the stand-in document cannot morph attributes.)
    const hv2 = lobbyView(host);
    hv2.update();
    expect((hv2.el as unknown as FakeEl).querySelector('[data-intro-switch]')!.getAttribute('aria-checked')).toBe('true');

    const guest = device(wd, 'Bea');
    guest.setJoinCode(host.room!.code);
    await settled(wd, guest.join());
    await pump(wd.hub, wd.clock, () => guest.screen === 'lobby' && guest.room?.settings.intro === true);
    const gv = lobbyView(guest);
    gv.update();
    const gel = gv.el as unknown as FakeEl;
    expect(gel.querySelector('[data-intro-switch]')).toBeNull();
    expect(gel.textContent).toContain('The game starts with the introduction');
  });

  it('solo: on by default on a device that has never seen the introduction, off once it has', async () => {
    const { lobbyView } = await import('../../lobbyView');
    const pref = await import('../introPref');
    const wd = world();
    const a = device(wd, 'Ann');
    await settled(wd, a.solo());
    const first = lobbyView(a);
    first.update();
    // The chosen value shows at once, before the setting comes back from the host; the solo note.
    const fsw = (first.el as unknown as FakeEl).querySelector('[data-intro-switch]')!;
    expect(fsw.getAttribute('aria-checked')).toBe('true');
    expect((first.el as unknown as FakeEl).textContent).toContain('The introduction (about 9 minutes) plays before the first move.');
    expect((first.el as unknown as FakeEl).textContent).not.toContain('Every player watches');
    await pump(wd.hub, wd.clock, () => a.room!.settings.intro === true);
    expect(a.room!.settings.intro).toBe(true);
    const v = lobbyView(a);
    v.update();
    expect((v.el as unknown as FakeEl).querySelector('[data-intro-switch]')!.getAttribute('aria-checked')).toBe('true');

    pref.markIntroSeen();
    const wd2 = world();
    const b = device(wd2, 'Bea');
    await settled(wd2, b.solo());
    lobbyView(b).update();
    await pump(wd2.hub, wd2.clock, () => true);
    expect(b.room!.settings.intro).toBe(false);
  });
});

// ── The game start, with a stand-in controller ──

describe('at the game start', () => {
  it('opens the introduction once (not again on a redraw), as at a game start; skipping or finishing reports introDone', async () => {
    const { syncIntroAtStart } = await import('../gameStart');
    const c = fakeCtrl();
    syncIntroAtStart(asCtrl(c));
    syncIntroAtStart(asCtrl(c));
    syncIntroAtStart(asCtrl(c));
    expect(opened).toHaveLength(1);
    expect(opened[0]!.atGameStart).toBe(true);
    opened[0]!.onClose?.('skipped');
    opened[0]!.onClose?.('finished');
    expect(c.done).toBe(2);
  });

  it('when it cannot be opened: introDone is sent, a notice says so, and it is not opened again by itself', async () => {
    const { syncIntroAtStart, introOpenedFor, INTRO_FAILED_TEXT } = await import('../gameStart');
    const c = fakeCtrl();
    syncIntroAtStart(asCtrl(c));
    expect(introOpenedFor()).toBe('ABCDE:7');
    opened[0]!.onFailed?.(new Error('chunk gone'));
    expect(c.done).toBe(1);
    expect(c.notices).toEqual([INTRO_FAILED_TEXT]);
    expect(introOpenedFor()).toBeNull();
    syncIntroAtStart(asCtrl(c));
    expect(opened).toHaveLength(1);
  });

  it('opens nothing for a player not on the list (finished already, a reload, a visitor) or outside the game screen', async () => {
    const { syncIntroAtStart } = await import('../gameStart');
    syncIntroAtStart(asCtrl(fakeCtrl({ wait: [1, 2] })));
    const c = fakeCtrl();
    c.screen = 'lobby';
    syncIntroAtStart(asCtrl(c));
    const v = fakeCtrl();
    v.mySeat = null;
    syncIntroAtStart(asCtrl(v));
    expect(opened).toHaveLength(0);
  });

  it('the overlay\'s status: the host may start without waiting; once the wait ends, the game has started', async () => {
    const { syncIntroAtStart } = await import('../gameStart');
    const c = fakeCtrl();
    syncIntroAtStart(asCtrl(c));
    expect(opened[0]!.status!()).toEqual({ started: false, waitingFor: ['Bea', 'Cal'], canStartNow: true });
    const g = fakeCtrl({ me: 1 });
    (await import('../gameStart')).resetIntroAtStart();
    syncIntroAtStart(asCtrl(g));
    expect(opened[1]!.status!().canStartNow).toBe(false);
    // A host alone on the list (a solo game, or everyone else done) gets no Start without waiting.
    const alone = fakeCtrl({ wait: [0] });
    (await import('../gameStart')).resetIntroAtStart();
    syncIntroAtStart(asCtrl(alone));
    expect(opened[2]!.status!()).toEqual({ started: false, waitingFor: [], canStartNow: false });
    delete (g.room as { introWait?: number[] }).introWait;
    expect(opened[1]!.status!()).toMatchObject({ started: true, canStartNow: false });
  });

  it('the overlay at a game start: Skip introduction, the host\'s Start without waiting, then the "game has started" line and Close', async () => {
    const { showIntro, refreshIntroView } = await import('../viewer');
    const { INTRO_STARTED_TEXT } = await import('../gameStart');
    let started = false;
    let pressed = 0;
    const view = showIntro(w.body as unknown as HTMLElement, {
      atGameStart: true,
      status: () => ({ started, waitingFor: ['Bea'], canStartNow: !started }),
      onStartNow: () => { pressed++; },
    }, { motion: 'stills', cache: null });
    const root = view.root as unknown as FakeEl;
    expect(root.querySelector('[data-intro="close"]')!.textContent).toBe('Skip introduction');
    const note = root.querySelector('[data-intro-note]')!;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain('Still watching: Bea.');
    click(root.querySelector('[data-intro-startnow="overlay"]'));
    expect(pressed).toBe(1);
    started = true;
    refreshIntroView();
    expect(note.textContent).toBe(INTRO_STARTED_TEXT);
    expect(root.querySelector('[data-intro="close"]')!.textContent).toBe('Close');
    expect(view.root.parentNode).not.toBeNull();
  });

  it('the waiting notice names who is still watching; the host gets Start without waiting, which asks first', async () => {
    const { introWaitNotice } = await import('../gameStart');
    // Still on the list myself, with nothing open or loading: the safety net (gameStartLive.test.ts).
    expect((introWaitNotice(asCtrl(fakeCtrl())) as unknown as FakeEl).dataset.introWait).toBe('me');
    const c = fakeCtrl({ wait: [1, 2] });
    const el = introWaitNotice(asCtrl(c)) as unknown as FakeEl;
    expect(el.textContent).toContain('Waiting for Bea and Cal to finish the introduction');
    click(el.querySelector('[data-intro-startnow]'));
    const ok = w.body.querySelector('[data-confirm-ok]');
    expect(w.body.querySelector('.confirm-text')!.textContent).toBe('Start the game now? Bea and Cal are still watching the introduction.');
    expect(c.skipped).toBe(0);
    click(ok);
    expect(c.skipped).toBe(1);
    // A guest sees the notice without the button; one name reads in the singular.
    const g = fakeCtrl({ wait: [2], me: 1 });
    const gel = introWaitNotice(asCtrl(g)) as unknown as FakeEl;
    expect(gel.textContent).toContain('Waiting for Cal to finish the introduction');
    expect(gel.querySelector('[data-intro-startnow]')).toBeNull();
    // After a host hand-over the new host has the button.
    g.room = { ...g.room, hostSeat: 1 };
    expect((introWaitNotice(asCtrl(g)) as unknown as FakeEl).querySelector('[data-intro-startnow]')).not.toBeNull();
    // Nothing once the wait has ended.
    const over = fakeCtrl({ wait: [2], me: 1 });
    delete (over.room as { introWait?: number[] }).introWait;
    expect(introWaitNotice(asCtrl(over))).toBeNull();
  });
});

describe('while the game waits nothing is offered', () => {
  it('no turn reminder, no Skip button on the table, no tutorial tip', async () => {
    const { waitingForMe } = await import('../../reminder/waiting');
    const { createGame } = await import('../../../engine/rules/setup');
    const game = createGame(7, 2);
    const room = { phase: 'playing', hold: false, introWait: [0], game, seats: [{ kind: 'human', connected: true }, { kind: 'human', connected: true }] } as unknown as Room;
    const facts = { screen: 'game' as const, solo: false, replay: false, resume: false, autoplay: false, connection: 'online' as const, room, mySeat: game.turnOrder[game.activePlayerIndex]! as number };
    expect(waitingForMe(facts)).toBe(false);
    const open = { ...room } as Room;
    delete open.introWait;
    expect(waitingForMe({ ...facts, room: open })).toBe(true);

    const { skipButton } = await import('../../game/feedback');
    expect(skipButton({ busy: true, room } as never)).toBeNull();
    expect(skipButton({ busy: true, room: open } as never)).not.toBeNull();

    const { tutorNow } = await import('../../game/tutor');
    const { setTutorMode } = await import('../../tutorPref');
    setTutorMode(true);
    const ctx = { me: facts.mySeat, game, room: { ...room, seats: [{ name: 'Ann' }, { name: 'Bea' }] }, busy: false, ctrl: { state: { autoplay: false } }, view: {} };
    expect(tutorNow(ctx as never, {} as never).advice).toBeNull();
    setTutorMode(false);
  });
});
