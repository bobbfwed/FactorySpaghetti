// While the game waits for the introduction: the 3D table offers nothing (lockReason 'intro': no
// lit target, input locked, the instruction line), and the text view shows the waiting line, the
// notice, the host's button, no options and no tip.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FakeEl } from '../../guide/__tests__/fakeDom';
import { createGame } from '../../../engine/rules/setup';
import type { PlayerId } from '../../../engine/state';
import { PlayController } from '../../../play';
import type { Room } from '../../../session/room';
import { INTRO_PENDING_TEXT } from '../../../session/hostSession';
import { createMemoryHub } from '../../../net/memory';
import { memoryStore } from '../../../session/store';
import { VirtualClock, pump, settled } from '../../../online/__tests__/helpers';
import { AppController, type AppDeps } from '../../../app/controller';
import { installIntroDom, type FakeWorld } from './introDom';

describe('the 3D table while the game waits', () => {
  it('lockReason is "intro" (input locked); the view lights nothing and says why', async () => {
    const { lockReasonOf, introWaitView } = await import('../../game/lockedView');
    const game = createGame(7, 2);
    const me = game.turnOrder[game.activePlayerIndex]! as number;
    const room = { introWait: [1], seats: [{}, {}] } as unknown as Room;
    const facts = { closed: false, room, mySeat: me, autoplay: false, sending: false };
    expect(lockReasonOf(facts)).toBe('intro');
    expect(lockReasonOf({ ...facts, room: { seats: [{}, {}] } as unknown as Room })).toBeNull();
    // The connection closed still wins; a visitor is locked too.
    expect(lockReasonOf({ ...facts, closed: true })).toBe('closed');
    expect(lockReasonOf({ ...facts, mySeat: null })).toBe('intro');

    const play = new PlayController({ send: (): void => undefined });
    play.update(game, me as PlayerId);
    expect(play.view.targets.length).toBeGreaterThan(0); // the first claim would be offered
    const v = introWaitView(play.view);
    expect(v.targets).toEqual([]);
    expect(v.prompts).toEqual([]);
    // No big button: the bottom reads "Waiting for the introduction" (turnBar.ts).
    expect(v.primary).toBeNull();
    const { INTRO_WAIT_LABEL } = await import('../../game/lockedView');
    expect(INTRO_WAIT_LABEL).toBe('Waiting for the introduction');
    expect(v.tray.some(t => t.state === 'lit')).toBe(false);
    expect(v.instruction).toBe(INTRO_PENDING_TEXT);
  });
});

describe('the text view while the game waits', () => {
  let w: FakeWorld;
  beforeAll(async () => { await import('../../gameView'); }, 60000);
  beforeEach(async () => { w = installIntroDom(); (await import('../introPref')).markIntroSeen(); });
  afterEach(() => { w.restore(); });

  it('the waiting line, the notice with the host\'s button, no options, no tip', async () => {
    const { gameView } = await import('../../gameView');
    const { setTutorMode } = await import('../../tutorPref');
    const clock = new VirtualClock();
    const hub = createMemoryHub({ scheduler: clock });
    const wd = { hub, clock };
    const device = (name: string): AppController => {
      const deps: AppDeps = {
        transport: () => hub.transport(), saves: memoryStore(), identity: memoryStore(),
        location: { search: '', hash: '', base: 'https://example.test/fs/', clearHash: (): void => undefined },
        appVersion: 'test', scheduler: clock, autoplayDelayMs: 0,
        online: { randomSeed: (): number => 99, retries: 4, retryMs: 500, rejoinDelayMs: 200, welcomeTimeoutMs: 5000 },
      };
      const c = new AppController(deps);
      c.setName(name);
      return c;
    };
    const host = device('Ann');
    await settled(wd, host.host());
    await pump(hub, clock, () => host.screen === 'lobby');
    await settled(wd, host.configure({ playerCount: 2, intro: true }));
    const guest = device('Bea');
    guest.setJoinCode(host.room!.code);
    await settled(wd, guest.join());
    await pump(hub, clock, () => guest.screen === 'lobby' && guest.mySeat !== null);
    await settled(wd, guest.setReady(true));
    await settled(wd, host.setReady(true));
    await pump(hub, clock, () => host.room!.seats.every(s => s.kind !== 'human' || s.ready));
    expect(await settled(wd, host.start())).toBe(true);
    await pump(hub, clock, () => host.screen === 'game' && guest.screen === 'game' && guest.introPending);
    // The host has finished; the guest is still watching.
    host.introDone();
    await pump(hub, clock, () => !host.introWaitingForMe && guest.introWaitingForMe);

    setTutorMode(true);
    const hv = gameView(host);
    hv.update();
    const hel = hv.el as unknown as FakeEl;
    expect(hel.querySelector('[data-intro-pending]')!.textContent).toBe(INTRO_PENDING_TEXT);
    expect(hel.querySelector('[data-intro-wait]')!.textContent).toContain('Waiting for Bea to finish the introduction');
    expect(hel.querySelector('[data-intro-startnow]')!.textContent).toBe('Start without waiting');
    expect(hel.querySelectorAll('.group').length).toBe(0);
    expect(hel.textContent).not.toContain('Tip:');

    // The guest is still on the list with nothing open on this device: the safety net, no options, no tip.
    const gv = gameView(guest);
    gv.update();
    const gel = gv.el as unknown as FakeEl;
    expect(gel.querySelector('[data-intro-wait]')!.dataset.introWait).toBe('me');
    expect(gel.querySelector('[data-intro-startnow]')).toBeNull();
    expect(gel.querySelectorAll('.group').length).toBe(0);
    expect(gel.textContent).not.toContain('Tip:');

    // Once the wait is over, the options come back.
    guest.introDone();
    // Both devices have heard that the wait is over (the mover may be either of them).
    await pump(hub, clock, () => !host.introPending && !guest.introPending);
    const hv2 = gameView(host);
    hv2.update();
    expect((hv2.el as unknown as FakeEl).querySelector('[data-intro-pending]')).toBeNull();
    const g = host.room!.game!;
    const mover = [host, guest].find(c => c.mySeat === g.turnOrder[g.activePlayerIndex])!;
    const mv = gameView(mover);
    mv.update();
    expect((mv.el as unknown as FakeEl).querySelectorAll('.group').length).toBeGreaterThan(0);
    setTutorMode(false);
  });
});
