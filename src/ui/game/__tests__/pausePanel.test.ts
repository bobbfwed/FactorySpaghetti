// What a paused solo game looks like: the table's lock ("paused": nothing lit or pressable, the
// instruction says so), the text view's "Game paused" panel with Resume, the game menu's "Pause game"
// / "Resume game", and the solo set-up's three timer steppers (the lobby's, in the same order).

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FakeEl } from '../../guide/__tests__/fakeDom';
import { createGame } from '../../../engine/rules/setup';
import type { PlayerId } from '../../../engine/state';
import { PlayController } from '../../../play';
import type { Room } from '../../../session/room';
import { createMemoryHub } from '../../../net/memory';
import { memoryStore } from '../../../session/store';
import { VirtualClock, pump, settled } from '../../../online/__tests__/helpers';
import { AppController, type AppDeps } from '../../../app/controller';
import { lobbyInfo } from '../../../app/lobby';
import { click, installIntroDom, type FakeWorld } from '../../intro/__tests__/introDom';

describe('the 3D table while a solo game is paused', () => {
  it('lockReason is "paused"; the view lights nothing and says "Game paused"', async () => {
    const { lockReasonOf, pausedView, PAUSED_TITLE } = await import('../lockedView');
    const game = createGame(7, 2);
    const me = game.turnOrder[game.activePlayerIndex]! as number;
    const room = { paused: true, seats: [{}, {}] } as unknown as Room;
    const facts = { closed: false, room, mySeat: me, autoplay: false, sending: false };
    expect(lockReasonOf(facts)).toBe('paused');
    expect(lockReasonOf({ ...facts, autoplay: true })).toBe('paused');
    expect(lockReasonOf({ ...facts, closed: true })).toBe('closed');
    expect(lockReasonOf({ ...facts, room: { seats: [{}, {}] } as unknown as Room })).toBeNull();

    const play = new PlayController({ send: (): void => undefined });
    play.update(game, me as PlayerId);
    expect(play.view.targets.length).toBeGreaterThan(0);
    const v = pausedView(play.view);
    expect(v.targets).toEqual([]);
    expect(v.prompts).toEqual([]);
    expect(v.tray.some(t => t.state === 'lit')).toBe(false);
    expect(v.instruction).toBe(PAUSED_TITLE);
    expect(PAUSED_TITLE).toBe('Game paused');
  });
});

let w: FakeWorld;
// The first import loads the guide's and the table's code: slow on a busy machine.
beforeAll(async () => { await import('../../gameView'); await import('../../lobbyView'); }, 60000);
beforeEach(async () => { w = installIntroDom(); (await import('../../intro/introPref')).markIntroSeen(); });
afterEach(() => { w.restore(); });

function device(): { ctrl: AppController; world: { hub: ReturnType<typeof createMemoryHub>; clock: VirtualClock } } {
  const clock = new VirtualClock();
  const hub = createMemoryHub({ scheduler: clock });
  const deps: AppDeps = {
    transport: () => hub.transport(), saves: memoryStore(), identity: memoryStore(),
    location: { search: '', hash: '', base: 'https://example.test/fs/', clearHash: (): void => undefined },
    appVersion: 'test', scheduler: clock, autoplayDelayMs: 0,
    online: { randomSeed: (): number => 99, retries: 4, retryMs: 500, rejoinDelayMs: 200, welcomeTimeoutMs: 5000 },
  };
  const ctrl = new AppController(deps);
  ctrl.setName('Ann');
  return { ctrl, world: { hub, clock } };
}

const labels = (el: FakeEl, sel: string): string[] => el.querySelectorAll(sel).map(e => e.textContent);

describe('the text view of a solo game', () => {
  it('menu "Pause game"; the panel with Resume; the menu then says "Resume game"; Resume plays on', async () => {
    const { gameView } = await import('../../gameView');
    const { ctrl, world } = device();
    await settled(world, ctrl.solo());
    await settled(world, ctrl.configure({ playerCount: 2, botDelayMs: 300 }));
    await pump(world.hub, world.clock, () => ctrl.room!.seats.length === 2 && lobbyInfo(ctrl.room!, 0).canStart);
    expect(await settled(world, ctrl.start())).toBe(true);
    await pump(world.hub, world.clock, () => ctrl.screen === 'game');

    const view = gameView(ctrl);
    view.update();
    const el = view.el as unknown as FakeEl;
    expect(el.querySelector('.pause-veil')).toBeNull();
    click(el.querySelector('.gamebar')!.querySelector('[aria-label="Game menu"]'));
    expect(labels(el, '[data-pause-item]')).toEqual(['Pause game']);
    click(el.querySelector('[data-pause-item="pause"]'));
    await pump(world.hub, world.clock, () => ctrl.paused);
    view.update();
    // The menu closed; the panel is there, with its one large button.
    expect(el.querySelector('.game-menu')).toBeNull();
    const veil = el.querySelector('.pause-veil')!;
    expect(veil.querySelector('h2')!.textContent).toBe('Game paused');
    expect(veil.querySelector('[data-resume]')!.textContent).toBe('Resume');
    expect(veil.querySelector('[data-resume]')!.classList.contains('btn-xl')).toBe(true);
    expect(el.querySelectorAll('.group').length).toBe(0); // nothing offered
    // The menu is still there, now with "Resume game".
    click(el.querySelector('.gamebar')!.querySelector('[aria-label="Game menu"]'));
    expect(labels(el, '[data-pause-item]')).toEqual(['Resume game']);
    expect(labels(el, '.menu-item')).toContain('Download save file (.fsgame)');
    click(el.querySelector('[aria-label="Game menu"]'));

    click(veil.querySelector('[data-resume]'));
    await pump(world.hub, world.clock, () => !ctrl.paused);
    view.update();
    expect(el.querySelector('.pause-veil')).toBeNull();
    ctrl.leave();
  });
});

describe('the solo set-up', () => {
  it('shows the lobby\'s three timer steppers, in the lobby\'s order, all at "No limit"', async () => {
    const { lobbyView } = await import('../../lobbyView');
    const solo = device();
    await settled(solo.world, solo.ctrl.solo());
    await pump(solo.world.hub, solo.world.clock, () => lobbyInfo(solo.ctrl.room!, 0).canStart);
    const sv = lobbyView(solo.ctrl);
    sv.update();
    const steppers = (sv.el as unknown as FakeEl).querySelectorAll('.step2');
    expect(steppers.map(s => s.getAttribute('aria-label'))).toEqual(['Operate timer', 'Round-end timer', 'Time limit for each step']);
    expect(steppers.map(s => s.querySelector('.val')!.textContent)).toEqual(['No limit', 'No limit', 'No limit']);

    // The same three as an online lobby, in the same order.
    const online = device();
    await settled(online.world, online.ctrl.host());
    const lv = lobbyView(online.ctrl);
    lv.update();
    const lobbySteppers = (lv.el as unknown as FakeEl).querySelectorAll('.step2').map(s => s.getAttribute('aria-label'));
    expect(lobbySteppers.slice(0, 3)).toEqual(['Operate timer', 'Round-end timer', 'Time limit for each step']);
    solo.ctrl.leave();
    online.ctrl.leave();
  });
});
