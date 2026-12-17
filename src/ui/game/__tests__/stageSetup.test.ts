// The stage shows the setup of the board (src/table/setup.ts) when the game screen opens on a new
// game: it waits for the table, holds still while the introduction holds the game, keeps the moves
// that arrive meanwhile until it has played, and can be skipped. Checked with a fake table.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { applyAction, legalActions } from '../../../engine/reducer';
import { createGame } from '../../../engine/rules/setup';
import type { GameState, PlayerId } from '../../../engine/state';
import type { Action } from '../../../engine/actions';
import { moveEvents } from '../../../session/events';
import { newLobbyRoom, type Room } from '../../../session/room';
import type { Table } from '../../../table/types';
import type { AnimStep } from '../../../table/transition';
import { planSetup } from '../../../table/setup';
import { Stage, forgetShownSetups, type StageHost } from '../stage';
import { defaultFeel, type Feel } from '../feel';
import type { FxLayer } from '../fx';
import type { Sound } from '../sound';
import { playersOverHandLimit } from '../../../engine/rules/handLimit';

/** Rooms of a game from its start, one per accepted move, as the host would send them. */
function rooms(n: number, seed = 3, players: 2 | 3 | 4 = 2): Room[] {
  let g: GameState = createGame(seed, players);
  const base = { ...newLobbyRoom('ABCDE', 'Ann'), phase: 'playing' as const };
  const out: Room[] = [{ ...base, game: g, seq: 0 }];
  for (let seq = 1; seq <= n; seq++) {
    const pending = g.pendingFactoryOps[0];
    const id = (playersOverHandLimit(g)[0] ?? (pending ? pending.ownerId : g.turnOrder[g.activePlayerIndex])) as PlayerId;
    const a: Action = g.phase === 'roll' && !pending && playersOverHandLimit(g).length === 0 ? { type: 'ROLL_DICE', rolls: Array.from({ length: g.mineCount }, () => 4) } : legalActions(g, id)[0]!;
    const res = applyAction(g, a);
    if (!res.ok) throw new Error(res.error.message);
    out.push({ ...base, game: res.state, seq, lastEvents: moveEvents(g, res.state, a, id) });
    g = res.state;
  }
  return out;
}

interface Call { kind: 'setGame' | 'animateTo' | 'finish'; game: GameState | null; steps?: readonly AnimStep[]; scale?: number; from?: GameState; hold?: boolean }

type FakeHost = StageHost & { calls: Call[]; shownSeqs: number[]; drainedCount: number; ready: boolean; feelNow: Feel };

function fakeHost(ready = true): FakeHost {
  const calls: Call[] = [];
  const table = {
    setGame: (game: GameState | null) => { calls.push({ kind: 'setGame', game }); },
    animateTo: (game: GameState, steps: readonly AnimStep[], scale?: number, opts?: { from?: GameState; hold?: boolean }) => {
      calls.push({ kind: 'animateTo', game, steps, ...(scale !== undefined ? { scale } : {}), ...(opts?.from ? { from: opts.from } : {}), ...(opts?.hold ? { hold: true } : {}) });
    },
    finishAnimation: () => { calls.push({ kind: 'finish', game: null }); },
  } as unknown as Table;
  const host: FakeHost = {
    calls, shownSeqs: [], drainedCount: 0, ready, feelNow: defaultFeel(false),
    table: () => (host.ready ? table : null),
    me: () => 0,
    feel: () => host.feelNow,
    sound: { play: () => undefined } as unknown as Sound,
    fx: { flight: () => undefined, clear: () => undefined } as unknown as FxLayer,
    point: () => ({ x: 10, y: 10 }),
    seatPoint: () => ({ x: 100, y: 100 }),
    seatColor: () => '#fff',
    centre: () => ({ x: 50, y: 50 }),
    shown(info) { host.shownSeqs.push(info.room.seq); },
    drained() { host.drainedCount++; },
  };
  return host;
}

const setupMs = (r: Room): number => planSetup(r.game!)!.baseMs;
const held = (r: Room): Room => ({ ...r, introWait: [0] });

describe('Stage: the setup of the board', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); forgetShownSetups(); });
  afterEach(() => { vi.useRealTimers(); });

  it('a fresh game plays the setup from the table before it, then opens the game', () => {
    const [r0] = rooms(0);
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    stage.receive(r0!);
    expect(host.calls).toHaveLength(1);
    const c = host.calls[0]!;
    expect(c.kind).toBe('animateTo');
    expect(c.game).toBe(r0!.game);
    expect(c.from?.board.map(p => p.id)).toEqual(['mine-1']);
    expect(c.hold).toBeUndefined();
    expect(c.scale).toBe(1);
    expect(c.steps?.some(s => s.kind === 'setAside')).toBe(true);
    expect(stage.settingUp).toBe(true);
    expect(stage.drained).toBe(false);
    expect(stage.room).toBe(r0);
    vi.advanceTimersByTime(setupMs(r0!) - 10);
    expect(stage.drained).toBe(false);
    vi.advanceTimersByTime(20);
    expect(stage.settingUp).toBe(false);
    expect(stage.drained).toBe(true);
    expect(host.drainedCount).toBeGreaterThan(0);
    expect(host.calls.at(-1)).toMatchObject({ kind: 'setGame', game: r0!.game });
    expect(stage.room?.seq).toBe(0);
  });

  it('without the setup option (or for a resumed game, or past the setup claims) the first room snaps as before', () => {
    const rs = rooms(5);
    for (const [room, opts] of [[rs[0]!, {}], [{ ...rs[0]!, hold: true }, { setup: true }], [rs[5]!, { setup: true }]] as const) {
      forgetShownSetups();
      const host = fakeHost();
      const stage = new Stage(host, opts);
      stage.receive(room);
      expect(host.calls.map(c => c.kind)).toEqual(['setGame']);
      expect(stage.drained).toBe(true);
      expect(stage.settingUp).toBe(false);
    }
    expect(rs[5]!.game!.phase).not.toMatch(/^setup/);
  });

  it('speed Off shows the starting position at once; turning it off during the setup ends it', () => {
    const [r0] = rooms(0);
    const host = fakeHost();
    host.feelNow = { ...host.feelNow, speed: 'off' };
    const stage = new Stage(host, { setup: true });
    stage.receive(r0!);
    expect(host.calls.map(c => c.kind)).toEqual(['setGame']);

    forgetShownSetups();
    const host2 = fakeHost();
    const stage2 = new Stage(host2, { setup: true });
    stage2.receive(r0!);
    stage2.setSpeed('off');
    expect(stage2.settingUp).toBe(false);
    expect(stage2.drained).toBe(true);
    expect(host2.calls.at(-1)).toMatchObject({ kind: 'setGame', game: r0!.game });
  });

  it('Fast plays it in half the time', () => {
    const [r0] = rooms(0);
    const host = fakeHost();
    host.feelNow = { ...host.feelNow, speed: 'fast' };
    const stage = new Stage(host, { setup: true });
    stage.receive(r0!);
    expect(host.calls[0]!.scale).toBe(0.5);
    vi.advanceTimersByTime(setupMs(r0!) * 0.5 + 5);
    expect(stage.drained).toBe(true);
  });

  it('waits for the table, then plays', () => {
    const [r0] = rooms(0);
    const host = fakeHost(false);
    const stage = new Stage(host, { setup: true });
    stage.receive(r0!);
    expect(host.calls).toHaveLength(0);
    expect(stage.setupState).toBe('wait');
    expect(stage.drained).toBe(false);
    expect(host.shownSeqs).toEqual([0]);
    host.ready = true;
    stage.tableReady();
    expect(host.calls.map(c => c.kind)).toEqual(['animateTo']);
    expect(stage.setupState).toBe('playing');
  });

  it('a skip shows the starting position at once', () => {
    const [r0] = rooms(0);
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    stage.receive(r0!);
    vi.advanceTimersByTime(1000);
    stage.skip();
    expect(stage.settingUp).toBe(false);
    expect(stage.drained).toBe(true);
    expect(host.calls.at(-1)).toMatchObject({ kind: 'setGame', game: r0!.game });
    expect(stage.stats.skips).toBe(1);
  });

  it('moves that arrive during the setup wait and play after it; the setup is neither dropped nor squeezed', () => {
    const rs = rooms(10);
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    stage.receive(rs[0]!);
    const ms = setupMs(rs[0]!);
    for (const r of rs.slice(1)) { vi.advanceTimersByTime(50); stage.receive(r); }
    expect(stage.newest?.seq).toBe(10);
    expect(stage.room?.seq).toBe(0);
    expect(host.calls.map(c => c.kind)).toEqual(['animateTo']);
    // Still playing at its full length although ten moves wait (more than the lag cap could take).
    vi.advanceTimersByTime(ms - 500 - 10);
    expect(stage.settingUp).toBe(true);
    vi.advanceTimersByTime(20);
    expect(stage.settingUp).toBe(false);
    // The moves play now, in order.
    expect(host.calls.slice(1).some(c => c.kind === 'animateTo')).toBe(true);
    vi.advanceTimersByTime(4000);
    expect(stage.drained).toBe(true);
    expect(stage.room?.seq).toBe(10);
    expect([...host.shownSeqs].sort((a, b) => a - b)).toEqual(host.shownSeqs);
  });

  it('a skip during the setup with moves waiting goes straight to the newest', () => {
    const rs = rooms(4);
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    stage.receive(rs[0]!);
    for (const r of rs.slice(1)) stage.receive(r);
    stage.skip();
    expect(stage.drained).toBe(true);
    expect(stage.room?.seq).toBe(4);
    expect(host.calls.at(-1)).toMatchObject({ kind: 'setGame', game: rs[4]!.game });
  });

  it('claims already made when the first room arrives drop in after the pieces', () => {
    const rs = rooms(2);
    expect(rs[2]!.game!.phase).toMatch(/^setup/);
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    stage.receive(rs[2]!);
    const steps = host.calls[0]!.steps!;
    expect(steps.filter(s => s.kind === 'module')).toHaveLength(2);
    expect(host.calls[0]!.game).toBe(rs[2]!.game);
  });

  it('the introduction holds the picture before the setup still, then the setup plays', () => {
    const [r0] = rooms(0);
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    stage.receive(held(r0!));
    expect(host.calls).toHaveLength(1);
    expect(host.calls[0]).toMatchObject({ kind: 'animateTo', hold: true, game: r0!.game });
    expect(stage.setupState).toBe('held');
    vi.advanceTimersByTime(60_000);
    expect(stage.setupState).toBe('held');
    expect(stage.drained).toBe(false);
    // A skip (a tap, Escape, the page hidden) does not open the game while it is held.
    stage.skip();
    expect(stage.setupState).toBe('held');
    // The same room again (someone finished the introduction): still held, nothing redrawn.
    stage.receive({ ...held(r0!), introWait: [1] });
    expect(host.calls).toHaveLength(1);
    // Everyone finished: the setup plays.
    stage.receive(r0!);
    expect(host.calls).toHaveLength(2);
    expect(host.calls[1]!.hold).toBeUndefined();
    expect(stage.setupState).toBe('playing');
    vi.advanceTimersByTime(setupMs(r0!) + 5);
    expect(stage.drained).toBe(true);
  });

  it('released together with the first moves: the setup still plays first, then the moves', () => {
    const rs = rooms(3);
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    stage.receive(held(rs[0]!));
    // Bots move at once: the room that ends the hold already carries moves.
    stage.receive(rs[1]!);
    stage.receive(rs[2]!);
    expect(host.calls.map(c => c.kind)).toEqual(['animateTo', 'animateTo']);
    expect(host.calls[1]!.game).toBe(rs[0]!.game);
    expect(stage.setupState).toBe('playing');
    vi.advanceTimersByTime(setupMs(rs[0]!) + 5);
    expect(stage.settingUp).toBe(false);
    vi.advanceTimersByTime(3000);
    expect(stage.drained).toBe(true);
    expect(stage.room?.seq).toBe(2);
  });

  it('waiting for the introduction while the table loads: a skip (tap, Escape, hidden page) and speed Off release nothing', () => {
    const [r0] = rooms(0);
    const host = fakeHost(false);
    const stage = new Stage(host, { setup: true });
    stage.receive(held(r0!));
    expect(stage.setupState).toBe('wait');
    stage.skip();
    stage.skip();
    expect(stage.setupState).toBe('wait');
    expect(stage.drained).toBe(false);
    expect(host.calls).toHaveLength(0);
    expect(stage.stats.skips).toBe(0);
    // The table comes: the picture before the setup, still.
    host.ready = true;
    stage.tableReady();
    expect(host.calls.map(c => [c.kind, c.hold])).toEqual([['animateTo', true]]);
    expect(stage.setupState).toBe('held');
    // The introduction ends: the setup plays.
    stage.receive(r0!);
    expect(stage.setupState).toBe('playing');
    expect(host.calls[1]).toMatchObject({ kind: 'animateTo', game: r0!.game });
    expect(host.calls[1]!.hold).toBeUndefined();
    vi.advanceTimersByTime(setupMs(r0!) + 5);
    expect(stage.drained).toBe(true);
  });

  it('speed Off while the introduction holds the game (table loading): the picture before the setup, then the starting position at once', () => {
    const [r0] = rooms(0);
    const host = fakeHost(false);
    const stage = new Stage(host, { setup: true });
    stage.receive(held(r0!));
    stage.setSpeed('off');
    expect(stage.setupState).toBe('wait');
    expect(stage.drained).toBe(false);
    host.ready = true;
    stage.tableReady();
    expect(stage.setupState).toBe('held');
    expect(host.calls.map(c => c.kind)).toEqual(['animateTo']);
    stage.receive(r0!);
    expect(stage.settingUp).toBe(false);
    expect(stage.drained).toBe(true);
    expect(host.calls.slice(1).map(c => c.kind)).toEqual(['setGame']);
    expect(host.calls.at(-1)!.game).toBe(r0!.game);
  });

  it('speed Off before the first room, with the introduction pending: still held first', () => {
    const [r0] = rooms(0);
    const host = fakeHost();
    host.feelNow = { ...host.feelNow, speed: 'off' };
    const stage = new Stage(host, { setup: true });
    stage.receive(held(r0!));
    expect(stage.setupState).toBe('held');
    stage.receive(r0!);
    expect(stage.drained).toBe(true);
    expect(host.calls.map(c => c.kind)).toEqual(['animateTo', 'setGame']);
  });

  it('a page hidden at the moment the introduction ends: the starting position at once', () => {
    const [r0] = rooms(0);
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    stage.receive(held(r0!));
    expect(stage.setupState).toBe('held');
    vi.stubGlobal('document', { hidden: true });
    try {
      stage.skip(); // the page hidden: nothing while held
      expect(stage.setupState).toBe('held');
      stage.receive(r0!);
      expect(stage.settingUp).toBe(false);
      expect(stage.drained).toBe(true);
      expect(host.calls.at(-1)).toMatchObject({ kind: 'setGame', game: r0!.game });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('disposed during the setup: nothing more happens', () => {
    const [r0, r1] = rooms(1);
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    stage.receive(r0!);
    stage.dispose();
    const n = host.calls.length;
    stage.receive(r1!);
    vi.advanceTimersByTime(20_000);
    expect(host.calls).toHaveLength(n);
    expect(host.drainedCount).toBe(0);
  });

  it('another game arriving during the setup ends it at once and is shown at once', () => {
    const [r0] = rooms(0);
    const [other] = rooms(0, 99);
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    stage.receive(r0!);
    expect(stage.setupState).toBe('playing');
    stage.receive(other!);
    expect(stage.settingUp).toBe(false);
    expect(stage.drained).toBe(true);
    expect(host.calls.at(-1)).toMatchObject({ kind: 'setGame', game: other!.game });
  });

  it('another game arriving while the introduction holds also ends the hold', () => {
    const [r0] = rooms(0);
    const [other] = rooms(0, 99);
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    stage.receive(held(r0!));
    stage.receive(other!);
    expect(stage.settingUp).toBe(false);
    expect(host.calls.at(-1)).toMatchObject({ kind: 'setGame', game: other!.game });
  });

  it('a reconnect during the setup ends it; the room after it snaps', () => {
    const rs = rooms(2);
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    stage.receive(rs[0]!);
    stage.markResync();
    stage.receive(rs[2]!);
    expect(stage.settingUp).toBe(false);
    expect(stage.drained).toBe(true);
    expect(host.calls.at(-1)).toMatchObject({ kind: 'setGame', game: rs[2]!.game });
  });

  it('a new stage (the game screen opened again) during the hold, or while the table loaded, still plays the setup later', () => {
    const [r0] = rooms(0);
    const a = new Stage(fakeHost(), { setup: true });
    a.receive(held(r0!));
    expect(a.setupState).toBe('held');
    a.dispose();
    const c = new Stage(fakeHost(false), { setup: true });
    c.receive(r0!);
    expect(c.setupState).toBe('wait');
    c.dispose();
    const host = fakeHost();
    const b = new Stage(host, { setup: true });
    b.receive(held(r0!));
    expect(b.setupState).toBe('held');
    b.receive(r0!);
    expect(b.setupState).toBe('playing');
    expect(host.calls.map(x => [x.kind, x.hold])).toEqual([['animateTo', true], ['animateTo', undefined]]);
  });

  it('shown once per visit: the game screen opened again on the same game does not play it again', () => {
    const [r0] = rooms(0);
    const a = new Stage(fakeHost(), { setup: true });
    a.receive(r0!);
    a.dispose();
    const host = fakeHost();
    const b = new Stage(host, { setup: true });
    b.receive(r0!);
    expect(host.calls.map(c => c.kind)).toEqual(['setGame']);
  });
});
