// Pausing a solo game from the game menu (and by itself when the page is hidden), and a solo game's
// time limits (off until switched on in the set-up), through the app controller over the in-memory
// hub with a virtual clock. No DOM.

import { describe, expect, it } from 'vitest';
import type { Transport } from '../../net/conn';
import type { MemoryHub } from '../../net/memory';
import { createMemoryHub } from '../../net/memory';
import type { SaveStore } from '../../session/store';
import { memoryStore } from '../../session/store';
import { VirtualClock, pump, settled } from '../../online/__tests__/helpers';
import type { AppDeps } from '../controller';
import { AppController } from '../controller';
import { lobbyInfo } from '../lobby';
import { optionGroups } from '../gameText';
import { activeSeat, isPaused } from '../../session/room';
import { packLink, toSave } from '../../session/save';

interface World { hub: MemoryHub; clock: VirtualClock }
interface Device { ctrl: AppController; saves: SaveStore; copied: string[] }

const HOUR = 60 * 60_000;
let seed = 21;

function world(): World {
  const clock = new VirtualClock();
  return { clock, hub: createMemoryHub({ scheduler: clock, maxMessageBytes: 16_299, chunkBytes: 15 * 1024 }) };
}

function device(w: World, name: string, saves: SaveStore = memoryStore(), hash = ''): Device {
  const copied: string[] = [];
  const location = { search: '', hash, base: 'https://example.test/fs/', clearHash(): void { location.hash = ''; } };
  const deps: AppDeps = {
    transport: (): Transport => w.hub.transport(),
    saves, identity: memoryStore(), location, appVersion: 'test', scheduler: w.clock, autoplayDelayMs: 0,
    online: { randomSeed: (): number => seed++, retries: 4, retryMs: 500, rejoinDelayMs: 200, welcomeTimeoutMs: 5000 },
    clipboard: async (text: string): Promise<void> => { copied.push(text); },
  };
  const ctrl = new AppController(deps);
  ctrl.setName(name);
  return { ctrl, saves, copied };
}

const until = (w: World, cond: () => boolean, limitMs?: number): Promise<void> => pump(w.hub, w.clock, cond, limitMs);
const run = <T>(w: World, p: Promise<T>): Promise<T> => settled(w, p);

/** Let a long stretch of virtual time pass (pump gives up early when nothing is left to happen: fine). */
async function wait(w: World, ms: number): Promise<void> {
  const t = w.clock.now();
  try { await until(w, () => w.clock.now() >= t + ms, ms + 60_000); } catch (e) { expect(String(e)).toMatch(/nothing left to happen/); }
}

/** A solo game of Ann and `bots` bots, started; bots at a fixed pace, so moves take virtual time. */
async function soloGame(w: World, players: 2 | 3 = 2, saves?: SaveStore): Promise<Device> {
  const a = device(w, 'Ann', saves);
  await run(w, a.ctrl.solo());
  await run(w, a.ctrl.configure({ playerCount: players, botDelayMs: 300 }));
  await until(w, () => a.ctrl.room!.seats.length === players && lobbyInfo(a.ctrl.room!, 0).canStart);
  expect(await run(w, a.ctrl.start())).toBe(true);
  await until(w, () => a.ctrl.screen === 'game');
  return a;
}

/** Ann hosts a 2-player game and Bea joins (a hosted game with another person). */
async function hostedGame(w: World): Promise<[Device, Device]> {
  const a = device(w, 'Ann');
  const b = device(w, 'Bea');
  await run(w, a.ctrl.host());
  await run(w, a.ctrl.configure({ playerCount: 2, botDelayMs: 0 }));
  await run(w, b.ctrl.join(a.ctrl.state.online!.code));
  await run(w, a.ctrl.setReady(true));
  await run(w, b.ctrl.setReady(true));
  expect(await run(w, a.ctrl.start())).toBe(true);
  await until(w, () => a.ctrl.screen === 'game' && b.ctrl.screen === 'game');
  return [a, b];
}

describe('"Pause game" is offered only in a solo game under way', () => {
  it('not in the solo set-up; in the game; not once the game is over', async () => {
    const w = world();
    const a = device(w, 'Ann');
    await run(w, a.ctrl.solo());
    await until(w, () => lobbyInfo(a.ctrl.room!, 0).canStart);
    expect(a.ctrl.screen).toBe('lobby');
    expect(a.ctrl.canPause).toBe(false);
    a.ctrl.pause();
    a.ctrl.pageHidden();
    await until(w, () => w.hub.inFlight === 0);
    expect(isPaused(a.ctrl.room)).toBe(false);

    await run(w, a.ctrl.configure({ playerCount: 2, botDelayMs: 0 }));
    await until(w, () => a.ctrl.room!.seats.length === 2 && lobbyInfo(a.ctrl.room!, 0).canStart);
    expect(await run(w, a.ctrl.start())).toBe(true);
    await until(w, () => a.ctrl.screen === 'game');
    expect(a.ctrl.canPause).toBe(true);
    expect(a.ctrl.paused).toBe(false);

    // Played to the end: nothing to pause any more.
    a.ctrl.toggleAutoplay();
    await until(w, () => a.ctrl.room?.phase === 'finished');
    expect(a.ctrl.room!.seq).toBeGreaterThan(50);
    expect(a.ctrl.canPause).toBe(false);
    a.ctrl.pageHidden();
    await until(w, () => w.hub.inFlight === 0);
    expect(a.ctrl.paused).toBe(false);
    a.ctrl.leave();
  }, 60_000);

  it('never in a hosted game with other people: no entry, and leaving the tab changes nothing', async () => {
    const w = world();
    const [a, b] = await hostedGame(w);
    expect(a.ctrl.canPause).toBe(false);
    expect(b.ctrl.canPause).toBe(false);
    const before = a.ctrl.state.online!.hostSession!.room;
    a.ctrl.pageHidden();
    b.ctrl.pageHidden();
    a.ctrl.pause();
    await until(w, () => w.hub.inFlight === 0);
    expect(a.ctrl.state.online!.hostSession!.room).toBe(before); // the host's room did not change at all
    expect(isPaused(a.ctrl.room)).toBe(false);
    expect(a.ctrl.paused).toBe(false);
    a.ctrl.leave();
    b.ctrl.leave();
  }, 60_000);
});

describe('a paused solo game', () => {
  it('stops the bots and refuses the player\'s moves; Resume plays on', async () => {
    const w = world();
    const a = await soloGame(w, 3);
    a.ctrl.pause();
    await until(w, () => a.ctrl.paused);
    expect(a.ctrl.canPause).toBe(false);
    expect(a.ctrl.wantsScreenOn).toBe(false);
    const seq = a.ctrl.room!.seq;
    // Nothing is offered, and a move sent anyway is refused.
    expect(optionGroups(a.ctrl.room!, 0)).toEqual([]);
    const g = a.ctrl.room!.game!;
    if (activeSeat(g) === 0) {
      expect(await run(w, a.ctrl.act({ type: 'ROLL_DICE', rolls: [] }))).toBe(false);
      expect(a.ctrl.state.moveError?.code).toBe('PAUSED');
    }
    // A long time later: no move was made by anyone.
    await wait(w, 6 * HOUR);
    expect(a.ctrl.room!.seq).toBe(seq);
    expect(a.ctrl.paused).toBe(true);

    a.ctrl.resume();
    await until(w, () => !a.ctrl.paused);
    expect(a.ctrl.wantsScreenOn).toBe(true);
    // The game goes on: the player (on autoplay here) and the bots move again.
    a.ctrl.toggleAutoplay();
    await until(w, () => a.ctrl.room!.seq > seq + 5);
    a.ctrl.leave();
  }, 60_000);

  it('pauses by itself when the page is hidden, and stays paused when the player comes back', async () => {
    const w = world();
    const a = await soloGame(w);
    a.ctrl.pageHidden();
    await until(w, () => a.ctrl.paused);
    const seq = a.ctrl.room!.seq;
    await wait(w, HOUR);
    // Back on the page: still paused, nothing happened meanwhile.
    expect(a.ctrl.paused).toBe(true);
    expect(a.ctrl.room!.seq).toBe(seq);
    a.ctrl.pageHidden(); // hidden again: nothing changes
    expect(a.ctrl.paused).toBe(true);
    a.ctrl.resume();
    await until(w, () => !a.ctrl.paused);
    a.ctrl.leave();
  }, 60_000);

  it('"Autoplay my seat": pausing stops it like everything else, and it carries on after Resume', async () => {
    const w = world();
    const a = await soloGame(w);
    a.ctrl.toggleAutoplay();
    await until(w, () => a.ctrl.room!.seq >= 10);
    a.ctrl.pause();
    await until(w, () => a.ctrl.paused && w.hub.inFlight === 0 && !a.ctrl.state.online!.client.pending);
    const seq = a.ctrl.room!.seq;
    await wait(w, 2 * HOUR);
    expect(a.ctrl.room!.seq).toBe(seq);
    expect(a.ctrl.state.autoplay).toBe(true);
    a.ctrl.resume();
    await until(w, () => a.ctrl.room!.seq >= seq + 10);
    a.ctrl.leave();
  }, 60_000);

  it('saved while paused (link and device): it loads, waits for "Continue game", and plays on', async () => {
    const w = world();
    const saves = memoryStore();
    const a = await soloGame(w, 2, saves);
    a.ctrl.toggleAutoplay();
    await until(w, () => a.ctrl.room!.seq >= 12);
    a.ctrl.toggleAutoplay();
    a.ctrl.pause();
    await until(w, () => a.ctrl.paused && w.hub.inFlight === 0 && !a.ctrl.state.online!.client.pending);
    await a.ctrl.copySaveLink();
    const link = a.copied[a.copied.length - 1]!;
    expect(link).toContain('#save=');
    const seq = a.ctrl.room!.seq;
    a.ctrl.leave();

    // From the link on a fresh device.
    const b = device(w, 'Ann');
    await b.ctrl.loadSaveText(link, 'link');
    expect(b.ctrl.screen).toBe('resume-setup');
    await run(w, b.ctrl.hostResume());
    expect(b.ctrl.state.solo).toBe(true);
    expect(b.ctrl.screen).toBe('lobby'); // a loaded game waits for "Continue game"
    expect(b.ctrl.room!.hold).toBe(true);
    expect(isPaused(b.ctrl.room)).toBe(false);
    expect(await run(w, b.ctrl.continueGame())).toBe(true);
    await until(w, () => b.ctrl.screen === 'game');
    expect(b.ctrl.paused).toBe(false);
    expect(b.ctrl.canPause).toBe(true);
    b.ctrl.toggleAutoplay();
    await until(w, () => b.ctrl.room!.seq > seq + 5);
    b.ctrl.leave();

    // From this device's own save.
    const c = device(w, 'Ann', saves);
    const listed = c.ctrl.state.saves.find(s => s.code === a.ctrl.state.saves[0]?.code) ?? c.ctrl.state.saves[0]!;
    c.ctrl.resumeStored(listed.key);
    await run(w, c.ctrl.hostResume());
    expect(c.ctrl.room!.hold).toBe(true);
    expect(isPaused(c.ctrl.room)).toBe(false);
    expect(await run(w, c.ctrl.continueGame())).toBe(true);
    await until(w, () => c.ctrl.screen === 'game' && !c.ctrl.paused);
    c.ctrl.leave();
  }, 60_000);
});

describe('a solo game\'s time limits', () => {
  it('chosen in the set-up: used in the game, kept through a player count and a save', async () => {
    const w = world();
    const saves = memoryStore();
    const a = device(w, 'Ann', saves);
    await run(w, a.ctrl.solo());
    await until(w, () => lobbyInfo(a.ctrl.room!, 0).canStart);
    expect(a.ctrl.room!.settings).toMatchObject({ factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, stepTimeoutMs: 0 });
    await run(w, a.ctrl.configure({ factoryOpTimeoutMs: 8_000 }));
    await run(w, a.ctrl.configure({ roundEndTimeoutMs: 30_000 }));
    await run(w, a.ctrl.configure({ stepTimeoutMs: 60_000 }));
    await run(w, a.ctrl.configure({ playerCount: 2, botDelayMs: 0 }));
    await until(w, () => a.ctrl.room!.seats.length === 2 && lobbyInfo(a.ctrl.room!, 0).canStart);
    const chosen = { factoryOpTimeoutMs: 8_000, roundEndTimeoutMs: 30_000, stepTimeoutMs: 60_000 };
    expect(a.ctrl.room!.settings).toMatchObject(chosen);
    expect(await run(w, a.ctrl.start())).toBe(true);
    await until(w, () => a.ctrl.screen === 'game');
    // The round-end limit runs on Ann's round-end turn (seen on any room of the game).
    let roundEnd = false;
    const off = a.ctrl.subscribe(() => {
      const r = a.ctrl.room;
      const d = r?.roundEndDeadlines?.[0] ?? (r?.game && activeSeat(r.game) === 0 ? r.roundEndDeadline : null);
      if (d !== null && d !== undefined) roundEnd = true;
    });
    a.ctrl.toggleAutoplay();
    await until(w, () => roundEnd);
    off();
    a.ctrl.toggleAutoplay();
    await until(w, () => w.hub.inFlight === 0 && !a.ctrl.state.online!.client.pending);
    a.ctrl.leave();

    const b = device(w, 'Ann', saves);
    b.ctrl.resumeStored(b.ctrl.state.saves[0]!.key);
    await run(w, b.ctrl.hostResume());
    expect(b.ctrl.room!.settings).toMatchObject(chosen);
    b.ctrl.leave();
  }, 60_000);

  it('a solo game saved by 0.2.01 keeps the limits it was saved with', async () => {
    const w = world();
    const a = await soloGame(w);
    a.ctrl.toggleAutoplay();
    await until(w, () => a.ctrl.room!.seq >= 8);
    a.ctrl.toggleAutoplay();
    await until(w, () => w.hub.inFlight === 0 && !a.ctrl.state.online!.client.pending);
    // As 0.2.01 saved it: no pause, and the operate and round-end timers a solo game then had.
    const room = { ...a.ctrl.room!, settings: { ...a.ctrl.room!.settings, factoryOpTimeoutMs: 16_000, roundEndTimeoutMs: 40_000, stepTimeoutMs: 0 } };
    const link = `https://example.test/fs/#save=${await packLink(toSave(room, { savedAt: w.clock.now(), app: '0.2.1' }, { forLink: true }))}`;
    a.ctrl.leave();

    const b = device(w, 'Ann');
    await b.ctrl.loadSaveText(link, 'link');
    await run(w, b.ctrl.hostResume());
    expect(b.ctrl.state.solo).toBe(true);
    expect(b.ctrl.room!.settings).toMatchObject({ factoryOpTimeoutMs: 16_000, roundEndTimeoutMs: 40_000, stepTimeoutMs: 0 });
    expect(await run(w, b.ctrl.continueGame())).toBe(true);
    await until(w, () => b.ctrl.screen === 'game');
    expect(b.ctrl.room!.settings).toMatchObject({ factoryOpTimeoutMs: 16_000, roundEndTimeoutMs: 40_000, stepTimeoutMs: 0 });
    expect(b.ctrl.canPause).toBe(true);
    b.ctrl.leave();
  }, 60_000);
});
