// The setup of the board with a real host and client (in-memory transport) and the host's setting
// "Start with the introduction": at Start the stage holds the picture before the setup; when the
// introduction is done the setup plays, then the first moves (the bots') follow in order.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createGame } from '../../../engine';
import type { GameState } from '../../../engine/state';
import { activeSeat, introPending, type Room } from '../../../session/room';
import type { BotSpeed } from '../../../session/pacing';
import { newLobby, settle } from '../../../session/__tests__/helpers';
import type { Table } from '../../../table/types';
import type { AnimStep } from '../../../table/transition';
import { planSetup } from '../../../table/setup';
import { Stage, forgetShownSetups, type StageHost } from '../stage';
import { defaultFeel } from '../feel';
import type { FxLayer } from '../fx';
import type { Sound } from '../sound';

/** A seed whose 2-player game opens with the bot's claim (seat 1), so moves come at once. */
function botFirstSeed(): number {
  for (let s = 1; s < 2000; s++) if (activeSeat(createGame(s, 2)) === 1) return s;
  throw new Error('no such seed');
}

interface Call { kind: 'setGame' | 'animateTo'; game: GameState | null; hold?: boolean }

function fakeHost(): StageHost & { calls: Call[] } {
  const calls: Call[] = [];
  const table = {
    setGame: (game: GameState | null) => { calls.push({ kind: 'setGame', game }); },
    animateTo: (game: GameState, _steps: readonly AnimStep[], _scale?: number, opts?: { hold?: boolean }) => {
      calls.push({ kind: 'animateTo', game, ...(opts?.hold ? { hold: true } : {}) });
    },
    finishAnimation: () => undefined,
  } as unknown as Table;
  return {
    calls,
    table: () => table,
    me: () => 0,
    feel: () => defaultFeel(false),
    sound: { play: () => undefined } as unknown as Sound,
    fx: { flight: () => undefined, clear: () => undefined } as unknown as FxLayer,
    point: () => ({ x: 10, y: 10 }),
    seatPoint: () => ({ x: 100, y: 100 }),
    seatColor: () => '#fff',
    centre: () => ({ x: 50, y: 50 }),
    shown: () => undefined,
    drained: () => undefined,
  };
}

describe('Stage with a real host and client: the introduction, then the setup, then the first moves', () => {
  // The stage's own timers on a fake clock that also runs with real time, so the sessions' message
  // delivery (setTimeout 0) still happens; the host's clock is the sessions' ManualScheduler.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'], shouldAdvanceTime: true, advanceTimeDelta: 5 }); forgetShownSetups(); });
  afterEach(() => { vi.useRealTimers(); });

  for (const botSpeed of ['normal', 'instant'] as const satisfies readonly BotSpeed[]) {
    it(`bots at ${botSpeed === 'instant' ? '"Instant"' : 'paced (Normal)'} speed`, async () => {
      const seed = botFirstSeed();
      const { host, sched, me } = await newLobby({ settings: { playerCount: 2, intro: true, botSpeed }, randomSeed: () => seed });
      expect(await me.setSeat(1, 'bot', 'medium')).toEqual({ ok: true });
      await me.setReady(true);
      expect(await me.start()).toEqual({ ok: true });
      await settle();

      const fake = fakeHost();
      const stage = new Stage(fake, { setup: true });
      const feed = (): void => { if (me.room?.game) stage.receive(me.room); };
      const off = me.subscribe(feed);
      feed();

      // Held: the picture before the setup, still; nothing to do; no move made.
      const start = me.room!;
      expect(introPending(start)).toBe(true);
      expect(start.seq).toBe(0);
      expect(fake.calls).toEqual([{ kind: 'animateTo', game: start.game, hold: true }]);
      expect(stage.setupState).toBe('held');
      await sched.advance(60_000);
      expect(host.room.seq).toBe(0);
      expect(stage.setupState).toBe('held');
      stage.skip();
      expect(stage.setupState).toBe('held');
      expect(stage.drained).toBe(false);

      // The introduction is done: the setup plays; the bot moves meanwhile and waits behind it.
      expect(await me.introDone()).toEqual({ ok: true });
      await settle();
      if (botSpeed === 'instant') await sched.flushDue(); else await sched.advance(5000);
      await settle();
      expect(introPending(me.room)).toBe(false);
      expect(host.room.seq).toBeGreaterThan(0);
      expect(stage.setupState).toBe('playing');
      const setup = fake.calls.filter(c => c.kind === 'animateTo' && !c.hold);
      expect(setup).toHaveLength(1);
      expect(JSON.stringify(setup[0]!.game)).toBe(JSON.stringify(start.game));
      expect(stage.room!.seq).toBe(0);
      expect(stage.newest!.seq).toBe(me.room!.seq);

      // The setup ends, then the bot's moves play, and the picture catches up.
      vi.advanceTimersByTime(planSetup(start.game!)!.baseMs + 10);
      expect(stage.settingUp).toBe(false);
      vi.advanceTimersByTime(5000);
      expect(stage.drained).toBe(true);
      expect(stage.room!.seq).toBe(me.room!.seq);
      const afterSetup = fake.calls.slice(fake.calls.indexOf(setup[0]!) + 1);
      expect(afterSetup.length).toBeGreaterThan(0);
      expect(fake.calls.at(-1)!.game!.board.some(p => p.claims.length > 0)).toBe(true);
      const shownRoom: Room = stage.room!;
      expect(shownRoom.game!.phase).toMatch(/^setup/);

      off();
      stage.dispose();
      me.dispose();
      host.dispose();
    });
  }
});
