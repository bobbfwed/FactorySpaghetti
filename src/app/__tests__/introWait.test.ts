// The app controller's side of the introduction before the first move: the host's lobby setting
// (also in a solo game), whether the room is held, who is still watching, and the two messages.
// The interface for it (the lobby switch, the overlay, the waiting notice) is built on these names.

import { describe, expect, it } from 'vitest';
import type { Transport } from '../../net/conn';
import type { MemoryHub } from '../../net/memory';
import { createMemoryHub } from '../../net/memory';
import { memoryStore } from '../../session/store';
import { createGame } from '../../engine';
import { activeSeat } from '../../session/room';
import { VirtualClock, pump, settled } from '../../online/__tests__/helpers';
import type { AppDeps } from '../controller';
import { AppController } from '../controller';
import { optionGroups } from '../gameText';
import { lobbyInfo } from '../lobby';

interface World { hub: MemoryHub; clock: VirtualClock }

function world(): World {
  const clock = new VirtualClock();
  return { clock, hub: createMemoryHub({ scheduler: clock, maxMessageBytes: 16_299, chunkBytes: 15 * 1024 }) };
}

/** The first seed whose game of `playerCount` opens with a claim by one of `seats`. */
function seedOpenedBy(seats: readonly number[], playerCount: 2 | 3 | 4): number {
  for (let s = 1; s < 2000; s++) {
    const first = activeSeat(createGame(s, playerCount));
    if (first !== null && seats.includes(first)) return s;
  }
  throw new Error('no such seed');
}

function device(w: World, name: string, seed = 1): AppController {
  const deps: AppDeps = {
    transport: (): Transport => w.hub.transport(),
    saves: memoryStore(),
    identity: memoryStore(),
    location: { search: '', hash: '', base: 'https://example.test/fs/', clearHash(): void { /* none */ } },
    appVersion: 'test',
    scheduler: w.clock,
    autoplayDelayMs: 0,
    online: { randomSeed: (): number => seed, retries: 4, retryMs: 500, rejoinDelayMs: 200, welcomeTimeoutMs: 5000 },
  };
  const ctrl = new AppController(deps);
  ctrl.setName(name);
  return ctrl;
}

const until = (w: World, cond: () => boolean): Promise<void> => pump(w.hub, w.clock, cond);
const run = <T>(w: World, p: Promise<T>): Promise<T> => settled(w, p);

describe('the introduction, as the app controller offers it', () => {
  it('in a solo game: the host switches it on in the setup, the bots wait for the person, then play', async () => {
    const w = world();
    const a = device(w, 'Ann', seedOpenedBy([1, 2, 3], 4));
    await run(w, a.solo());
    await until(w, () => lobbyInfo(a.room!, 0).canStart);
    expect(a.room!.settings.intro).toBe(false);
    expect(a.introPending).toBe(false);
    expect(a.introWaitingForMe).toBe(false);
    expect(a.introWaitingNames).toEqual([]);
    a.introDone(); // safe when nothing waits
    a.introSkipAll();

    a.setIntroAtStart(true);
    await until(w, () => a.room!.settings.intro === true);
    // The solo setup keeps its table full of bots and its player ready.
    await until(w, () => lobbyInfo(a.room!, 0).canStart);
    expect(a.room!.seats.map(s => s.kind)).toEqual(['human', 'bot', 'bot', 'bot']);
    expect(await run(w, a.start())).toBe(true);
    await until(w, () => a.screen === 'game');

    expect(a.introPending).toBe(true);
    expect(a.introWaitingForMe).toBe(true);
    expect(a.introWaitingNames).toEqual(['Ann']);
    expect(a.room!.seq).toBe(0);
    expect(optionGroups(a.room!, 0)).toEqual([]); // nothing to choose while the game waits
    expect(await run(w, a.roll())).toBe(false);
    expect(a.state.moveError).toEqual({ code: 'INTRO_PENDING', message: 'The game starts when everyone has finished the introduction.' });

    a.introDone();
    await until(w, () => !a.introPending);
    expect(a.introWaitingForMe).toBe(false);
    expect(a.introWaitingNames).toEqual([]);
    await until(w, () => a.room!.seq > 0); // the bot that opens the game moves
    a.leave();
  }, 30_000);

  it('online: everyone sees who is still watching; only the host can switch it or start for everyone', async () => {
    const w = world();
    const a = device(w, 'Ann', seedOpenedBy([0, 1], 2));
    const b = device(w, 'Bea');
    await run(w, a.host());
    await run(w, a.configure({ playerCount: 2, factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, botDelayMs: 0 }));
    await run(w, b.join(a.state.online!.code));
    await until(w, () => a.room!.seats[1]!.connected);

    // A guest cannot switch it.
    b.setIntroAtStart(true);
    await until(w, () => b.state.error !== null);
    expect(b.state.error).toMatch(/Only the host/);
    expect(a.room!.settings.intro).toBe(false);

    a.setIntroAtStart(true);
    await until(w, () => b.room?.settings.intro === true);
    await run(w, a.setReady(true));
    await run(w, b.setReady(true));
    expect(await run(w, a.start())).toBe(true);
    await until(w, () => a.screen === 'game' && b.screen === 'game' && b.introPending);

    expect(a.introWaitingNames).toEqual(['Ann', 'Bea']);
    expect(b.introWaitingNames).toEqual(['Ann', 'Bea']);
    expect(a.introWaitingForMe && b.introWaitingForMe).toBe(true);

    // Ann has finished: Bea still watches.
    a.introDone();
    await until(w, () => b.introWaitingNames.length === 1);
    expect(b.introWaitingNames).toEqual(['Bea']);
    expect(a.introWaitingForMe).toBe(false);
    expect(b.introWaitingForMe).toBe(true);
    expect(a.introPending && b.introPending).toBe(true);

    // A guest's "start for everyone" does nothing; the host's starts the game.
    b.introSkipAll();
    for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
    expect(b.introPending).toBe(true);
    a.introSkipAll();
    await until(w, () => !a.introPending && !b.introPending);
    expect(b.room!.log.some(e => e.text === 'Everyone is ready. The game begins.')).toBe(true);
    expect(optionGroups(a.room!, a.mySeat).length + optionGroups(b.room!, b.mySeat).length).toBeGreaterThan(0);
  }, 30_000);
});
