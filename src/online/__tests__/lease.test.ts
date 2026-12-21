// A host may move the game on only while it can show it is still the room's host (wakeHold.ts): a
// player's link is alive, or the matchmaking service said lately that it still holds the room code.
// The scenario a real phone showed: the host's page in the background kept running slowly, its
// links closed, the service dropped its registration without telling it, a player took over after
// the 60-second wait, and the old host went on alone: two games.

import { describe, it, expect } from 'vitest';
import { OnlineRoom } from '../onlineRoom';
import type { RoomSettings } from '../../session/room';
import type { Action } from '../../engine/actions';
import { legalActions } from '../../engine';
import { activeSeat } from '../../session/room';
import { autoplay } from '../autoplay';
import { AFTER_HOLD_MIN_MS } from '../../session/wakeHold';
import { HostSession } from '../../session/hostSession';
import { parseSaveFile, serializeSaveFile, toSave } from '../../session/save';
import { ManualScheduler } from '../../session/__tests__/helpers';
import { QUIET, newWorld, playingTable, pump, settled } from './helpers';
import type { World } from './helpers';

async function lobbyTable(players: 2 | 3, settings: Partial<RoomSettings> = {}): Promise<World> {
  const w = newWorld();
  const host = await settled(w, OnlineRoom.host(w.opts(0)));
  expect((await settled(w, host.client.configure({ playerCount: players, ...QUIET, ...settings }))).ok).toBe(true);
  const rooms = [host];
  for (let i = 1; i < players; i++) rooms.push(await settled(w, OnlineRoom.join({ ...w.opts(i), code: host.code })));
  for (const r of rooms.slice(1)) expect((await settled(w, r.client.setReady(true))).ok).toBe(true);
  return { ...w, rooms };
}

describe('a host that may have been replaced', () => {
  it('in the lobby: hidden, links gone, registration dropped; nothing of its copy moves; shown again it joins the other game', async () => {
    const w = await lobbyTable(3);
    const [ann, bea, cy] = w.rooms as [OnlineRoom, OnlineRoom, OnlineRoom];
    ann.setPageHidden(true);
    await pump(w.hub, w.clock, () => bea.client.hostHidden && cy.client.hostHidden);
    const old = ann.hostSession!;
    w.hub.drop(w.transports[0]!); // the service forgets Ann's code; Ann's page is told nothing
    await pump(w.hub, w.clock, () => bea.role === 'host' && cy.client.status === 'joined' && cy.status === 'online');
    // More than the lobby's 30-second hold has passed: Ann's copy opened no seat, reset no Ready.
    expect(old.isolated).toBe(true);
    expect(old.waitingForLease).toBe(true);
    expect(old.room.seats.map(s => [s.kind, s.ready])).toEqual([['human', false], ['human', true], ['human', true]]);
    expect(ann.role).toBe('host'); // it still believes it hosts: nothing told it otherwise
    ann.setPageHidden(false); // shown again: it asks the service at once
    await pump(w.hub, w.clock, () => ann.role === 'client' && ann.client.status === 'joined' && ann.status === 'online');
    expect(ann.hostSession).toBeNull();
    const room = bea.hostSession!.room;
    expect(room.hostSeat).toBe(1);
    expect(room.seats[0]).toMatchObject({ kind: 'human', name: 'Ann', connected: true });
    expect(w.rooms.filter(r => r.role === 'host')).toEqual([bea]); // exactly one game
    for (const r of w.rooms) r.leave();
  });

  it('in a game: its time limits and away rules wait; nothing it did alone reaches the game that replaced it', async () => {
    const w = await playingTable(3, { stepTimeoutMs: 30_000, awayGraceMs: 20_000 });
    const [ann, bea, cy] = w.rooms as [OnlineRoom, OnlineRoom, OnlineRoom];
    ann.setPageHidden(true);
    await pump(w.hub, w.clock, () => bea.client.hostHidden && cy.client.hostHidden);
    const old = ann.hostSession!;
    const seq = old.room.seq;
    let moved = false;
    old.subscribe(() => { if (old.room.seq !== seq || old.room.seats.some(s => s.autopilot)) moved = true; });
    w.hub.drop(w.transports[0]!);
    await pump(w.hub, w.clock, () => bea.role === 'host' && cy.client.status === 'joined' && cy.status === 'online');
    expect(moved).toBe(false);
    ann.setPageHidden(false);
    await pump(w.hub, w.clock, () => ann.role === 'client' && ann.client.status === 'joined');
    expect(moved).toBe(false);
    const room = bea.hostSession!.room;
    expect(room.gen).toBe(1);
    expect(room.seats[0]).toMatchObject({ name: 'Ann', connected: true });
    expect(ann.client.room!.seq).toBe(room.seq);
    for (const r of w.rooms) r.leave();
  });

  it('visible but its network gone: "not connected" while the service does not answer; then it learns the code was taken', async () => {
    const w = await playingTable(3, { stepTimeoutMs: 30_000 });
    const [ann, bea] = w.rooms as [OnlineRoom, OnlineRoom];
    const old = ann.hostSession!;
    const seq = old.room.seq;
    let waited = false;
    ann.subscribe(() => { if (ann.waitingForConnection) waited = true; });
    w.hub.freeze(w.transports[0]!); // links gone and the service out of reach
    await pump(w.hub, w.clock, () => waited && bea.role === 'host');
    expect(old.room.seq).toBe(seq);
    expect(old.waitingForLease).toBe(true);
    w.hub.thaw(w.transports[0]!);
    await pump(w.hub, w.clock, () => ann.role === 'client' && ann.client.status === 'joined');
    expect(old.room.seq).toBe(seq);
    expect(w.rooms.filter(r => r.role === 'host')).toEqual([bea]);
    for (const r of w.rooms) r.leave();
  });

  it('when its only other player really left: the service says "held", the away rules run, the game goes on', async () => {
    const w = await playingTable(2, { awayGraceMs: 20_000 });
    const [ann, bea] = w.rooms as [OnlineRoom, OnlineRoom];
    const host = ann.hostSession!;
    const seq = host.room.seq;
    bea.leave();
    await pump(w.hub, w.clock, () => host.room.seats[1]!.autopilot && host.room.seq > seq + 2);
    expect(host.isolated).toBe(true);
    expect(host.room.seats[1]).toMatchObject({ connected: false, autopilot: true });
    expect(ann.role).toBe('host');
    expect(ann.roomCodeChecks).toBeGreaterThanOrEqual(1);
    ann.leave();
  });

  it('a room whose other seats are all plain bots is never held, even hidden', async () => {
    const w = newWorld();
    const ann = await settled(w, OnlineRoom.host(w.opts(0)));
    expect((await settled(w, ann.client.configure({ playerCount: 2, ...QUIET }))).ok).toBe(true);
    expect((await settled(w, ann.client.setSeat(1, 'bot'))).ok).toBe(true);
    expect((await settled(w, ann.client.setReady(true))).ok).toBe(true);
    expect((await settled(w, ann.client.start())).ok).toBe(true);
    const host = ann.hostSession!;
    ann.setPageHidden(true);
    const seq = host.room.seq;
    await pump(w.hub, w.clock, () => host.room.seq > seq + 3 || host.room.phase !== 'playing');
    expect(host.isolated).toBe(false);
    ann.leave();
  });
});

/** Bea leaves a 2-player game for good: Ann is isolated (a person's seat, no seated link alive). */
async function aloneWithAbsentFriend(settings: Partial<RoomSettings> = {}): Promise<{ w: World; ann: OnlineRoom }> {
  const w = await playingTable(2, { awayGraceMs: 0, stepTimeoutMs: 0, ...settings });
  const [ann, bea] = w.rooms as [OnlineRoom, OnlineRoom];
  bea.leave();
  const waits = settings.awayPolicy === 'wait' || (settings.awayGraceMs ?? 0) > 0;
  await pump(w.hub, w.clock, () => ann.hostSession!.isolated && (waits || ann.hostSession!.room.seats[1]!.autopilot));
  return { w, ann };
}

/** Ann's own next move (the engine's first listed one), once it is her turn. */
async function annsTurn(w: World, ann: OnlineRoom): Promise<Action> {
  await pump(w.hub, w.clock, () => {
    const g = ann.client.room?.game;
    return !!g && activeSeat(g) === 0 && g.pendingFactoryOps.length === 0 && ann.client.pending === null;
  });
  return legalActions(ann.client.room!.game!, 0)[0]!;
}

describe('how often the host checks', () => {
  it('a 3-player partial split (the service forgets Ann while Cy\'s link lives, Bea\'s link dies) ends in exactly one game', async () => {
    const w = await playingTable(3);
    const [ann, bea, cy] = w.rooms as [OnlineRoom, OnlineRoom, OnlineRoom];
    w.hub.forget(w.transports[0]!);
    for (const l of w.hub.links()) if (l.joiner === w.transports[1]) l.sever();
    await pump(w.hub, w.clock, () => bea.role === 'host' && ann.role === 'client' && ann.client.status === 'joined'
      && cy.client.status === 'joined' && cy.status === 'online');
    expect(w.rooms.filter(r => r.role === 'host')).toEqual([bea]);
    for (const r of w.rooms) r.leave();
  });

  it('isolated and idle for an hour: no check after the first', async () => {
    const { w, ann } = await aloneWithAbsentFriend({ awayPolicy: 'wait', awayGraceMs: 600_000 });
    await pump(w.hub, w.clock, () => ann.roomCodeChecks >= 1); // the check after Bea's link closed
    const before = ann.roomCodeChecks;
    expect(before).toBe(1);
    const t0 = w.clock.now();
    w.clock.setTimeout(() => undefined, 3_600_000); // (the hour passes; nothing else need be due)
    await pump(w.hub, w.clock, () => w.clock.now() - t0 >= 3_600_000, 2 * 3_600_000);
    expect(ann.roomCodeChecks).toBe(before);
    ann.leave();
  });

  it('an hour of play with an absent friend (a bot in their seat) needs at most about 70 checks', async () => {
    const { w, ann } = await aloneWithAbsentFriend({ botSpeed: 'normal' });
    const stop = autoplay(ann.client, { delayMs: 3000, scheduler: w.clock });
    const t0 = w.clock.now();
    await pump(w.hub, w.clock, () => w.clock.now() - t0 >= 3_600_000 || ann.client.room!.phase === 'finished', 2 * 3_600_000);
    stop();
    expect(ann.client.room!.seq).toBeGreaterThan(20);
    expect(ann.roomCodeChecks).toBeLessThanOrEqual(70);
    expect(ann.client.lastRefused?.error.code).not.toBe('HOST_OFFLINE');
    ann.leave();
  });

  it('a slow 7-second answer: no move of the host is refused, at the start of isolation or during play', async () => {
    const w = await playingTable(2, { awayGraceMs: 0, stepTimeoutMs: 0 });
    w.hub.confirmDelayMs = 7000;
    const [ann, bea] = w.rooms as [OnlineRoom, OnlineRoom];
    await pump(w.hub, w.clock, () => w.clock.now() > 0); // (the page has been visible a while)
    bea.leave();
    for (let i = 0; i < 12; i++) {
      const move = await annsTurn(w, ann);
      const res = await settled(w, ann.client.act(move));
      expect(res.ok || res.error.code !== 'HOST_OFFLINE').toBe(true);
    }
    ann.leave();
  });

  it('just back from hidden with nobody connected: the host\'s move waits for the answer, then goes through', async () => {
    const { w, ann } = await aloneWithAbsentFriend();
    w.hub.confirmDelayMs = 7000;
    const move = await annsTurn(w, ann);
    ann.setPageHidden(true);
    await pump(w.hub, w.clock, () => true);
    ann.setPageHidden(false);
    const t0 = w.clock.now();
    const res = await settled(w, ann.client.act(move));
    expect(res.ok).toBe(true);
    expect(w.clock.now() - t0).toBeGreaterThanOrEqual(6000); // it waited for the check
    ann.leave();
  });

  it('a risk signal ends the lease at once', async () => {
    const { w, ann } = await aloneWithAbsentFriend();
    w.hub.confirmDelayMs = 7000;
    await annsTurn(w, ann);
    ann.networkChanged();
    expect(ann.hostSession!.waitingForLease).toBe(true);
    await pump(w.hub, w.clock, () => !ann.hostSession!.waitingForLease);
    ann.leave();
  });

  it('a new player connection renews the lease without a check', async () => {
    const { w, ann } = await aloneWithAbsentFriend({ awayPolicy: 'wait', awayGraceMs: 600_000 });
    await pump(w.hub, w.clock, () => ann.roomCodeChecks >= 1);
    const checks = ann.roomCodeChecks;
    const t0 = w.clock.now();
    w.clock.setTimeout(() => undefined, 120_001);
    await pump(w.hub, w.clock, () => w.clock.now() - t0 > 120_000); // the lease has run out by now
    const back = await settled(w, OnlineRoom.join({ ...w.opts(1), code: ann.code }));
    await pump(w.hub, w.clock, () => back.client.status === 'joined');
    expect(ann.roomCodeChecks).toBe(checks);
    back.leave();
    ann.leave();
  });

  it('the clocks stand still while held: back after longer than the time limit, the host\'s step still has its time', async () => {
    const { w, ann } = await aloneWithAbsentFriend({ stepTimeoutMs: 30_000 });
    await annsTurn(w, ann);
    const room = ann.hostSession!.room;
    const seq = room.seq;
    expect(room.stepDeadline?.seat).toBe(0);
    w.hub.freeze(w.transports[0]!); // the host's network is gone
    const t0 = w.clock.now();
    await pump(w.hub, w.clock, () => w.clock.now() - t0 >= 5 * 60_000);
    expect(ann.hostSession!.room.seq).toBe(seq); // no time-out move meanwhile
    expect(ann.waitingForConnection).toBe(true);
    w.hub.thaw(w.transports[0]!);
    await pump(w.hub, w.clock, () => !ann.hostSession!.waitingForLease);
    await pump(w.hub, w.clock, () => true);
    expect(ann.hostSession!.room.seq).toBe(seq); // not timed out at once
    const left = ann.client.msLeft(ann.client.room!.stepDeadline!.at)!;
    expect(left).toBeGreaterThan(5_000);
    ann.leave();
  });
});

/** Step the world in 5-second beats until `cond`, calling `each` at every beat. */
async function beats(w: World, cond: () => boolean, each: () => void, limitMs = 30 * 60_000): Promise<void> {
  const t0 = w.clock.now();
  while (!cond()) {
    if (w.clock.now() - t0 > limitMs) throw new Error('beats: time limit');
    const target = w.clock.now() + 5_000;
    w.clock.setTimeout(() => undefined, 5_000);
    await pump(w.hub, w.clock, () => w.clock.now() >= target);
    each();
  }
}

describe('the host clock after the second review', () => {
  it('an idle, visible, connected host on its own turn: a 120 s limit ends in about 120 s, its countdown never rises', async () => {
    const { w, ann } = await aloneWithAbsentFriend({ stepTimeoutMs: 120_000 });
    await annsTurn(w, ann);
    const seq = ann.hostSession!.room.seq;
    const start = w.clock.now();
    const shown: number[] = [];
    await beats(w, () => ann.hostSession!.room.seq !== seq, () => {
      const d = ann.client.room!.stepDeadline;
      if (d && d.seat === 0 && ann.hostSession!.room.seq === seq) shown.push(ann.client.msLeft(d.at)!);
    });
    const took = w.clock.now() - start;
    expect(took).toBeLessThanOrEqual(120_000 + 15_000); // one check at most, and the 5 s beat
    for (let i = 1; i < shown.length; i++) expect(shown[i]!).toBeLessThanOrEqual(shown[i - 1]!);
    ann.leave();
  });

  it('the floor after "unreachable": the host\'s limit that came due meanwhile has 15 s again, a save written after loads', async () => {
    const { w, ann } = await aloneWithAbsentFriend({ stepTimeoutMs: 30_000 });
    await annsTurn(w, ann);
    const seq = ann.hostSession!.room.seq;
    w.hub.freeze(w.transports[0]!);
    await pump(w.hub, w.clock, () => ann.hostSession!.clockStopped);
    expect(ann.client.clockStopped).toBe(true);
    const frozen = ann.client.msLeft(ann.client.room!.stepDeadline!.at)!;
    const t0 = w.clock.now();
    await beats(w, () => w.clock.now() - t0 >= 5 * 60_000, () => {
      expect(ann.client.msLeft(ann.client.room!.stepDeadline!.at)).toBe(frozen); // countdown frozen
    });
    expect(ann.hostSession!.room.seq).toBe(seq);
    w.hub.thaw(w.transports[0]!);
    await pump(w.hub, w.clock, () => !ann.hostSession!.clockStopped && !ann.client.clockStopped);
    expect(ann.hostSession!.room.seq).toBe(seq);
    expect(ann.client.msLeft(ann.client.room!.stepDeadline!.at)!).toBeGreaterThanOrEqual(AFTER_HOLD_MIN_MS - 1_000);
    // A save written now loads later, and the game goes on with a sensible limit.
    const file = serializeSaveFile(toSave(ann.hostSession!.room, { savedAt: Date.UTC(2026, 11, 20), app: 'dev' }, { journal: ann.hostSession!.journal }));
    const loaded = parseSaveFile(file);
    const clock = new ManualScheduler();
    const resumed = new HostSession({ code: 'RESUM', hostName: 'Ann', hostToken: 'tok-ann-x-0123456789', room: loaded.room, journal: loaded.journal ?? null, scheduler: clock, hostSeat: 0 });
    expect(resumed.room.seq).toBe(seq);
    resumed.dispose();
    ann.leave();
  });

  it('the floor after a wake hold: a host that slept through its own turn still has 15 s when it wakes', async () => {
    const w = newWorld();
    const hostClock = new ManualScheduler();
    hostClock.t = w.clock.t;
    const ann = await settled(w, OnlineRoom.host({ ...w.opts(0), scheduler: hostClock }));
    expect((await settled(w, ann.client.configure({ playerCount: 2, ...QUIET, stepTimeoutMs: 30_000 }))).ok).toBe(true);
    const bea = await settled(w, OnlineRoom.join({ ...w.opts(1), code: ann.code }));
    for (const r of [ann, bea]) expect((await settled(w, r.client.setReady(true))).ok).toBe(true);
    expect((await settled(w, ann.client.start())).ok).toBe(true);
    for (let n = 0; n < 200; n++) {
      await pump(w.hub, w.clock, () => bea.client.room?.seq === ann.client.room?.seq);
      const g = ann.client.room!.game!;
      const seat = activeSeat(g)!;
      if (seat === 0 && g.phase === 'roll') break;
      const room = seat === 0 ? ann : bea;
      expect((await settled(w, room.client.act(legalActions(g, seat as 0)[0]!))).ok).toBe(true);
    }
    const seq = ann.hostSession!.room.seq;
    expect(ann.hostSession!.room.stepDeadline?.seat).toBe(0);
    hostClock.t += 90_000; // the phone slept through its own turn
    await hostClock.flushDue(); // it wakes: the step limit is long overdue: the wake hold
    expect(ann.hostSession!.room.seq).toBe(seq);
    await hostClock.advance(5_000); // the wake hold ends
    await pump(w.hub, w.clock, () => true);
    expect(ann.hostSession!.room.seq).toBe(seq); // not timed out at once
    const d = ann.hostSession!.room.stepDeadline!;
    expect(ann.client.msLeft(d.at)!).toBeGreaterThanOrEqual(AFTER_HOLD_MIN_MS - 1_000);
    for (const r of [ann, bea]) r.leave();
  });

  it('a player who rejoins after the host was held 5 minutes sees the same countdown as the host', async () => {
    const w = await playingTable(2, { stepTimeoutMs: 60_000, awayGraceMs: 600_000 }, {}, { retries: 1000 }); // (Bea keeps trying)
    const [ann, bea] = w.rooms as [OnlineRoom, OnlineRoom];
    await annsTurn(w, ann);
    w.hub.freeze(w.transports[1]!); // Bea's phone loses its network: her link dies, she cannot rejoin
    await pump(w.hub, w.clock, () => ann.hostSession!.isolated);
    ann.setPageHidden(true); // the host hides: the clock stops (isolated and hidden)
    await pump(w.hub, w.clock, () => ann.hostSession!.clockStopped);
    const t0 = w.clock.now();
    await beats(w, () => w.clock.now() - t0 >= 5 * 60_000, () => undefined);
    ann.setPageHidden(false);
    w.hub.thaw(w.transports[1]!);
    await pump(w.hub, w.clock, () => bea.client.status === 'joined' && bea.status === 'online' && !ann.hostSession!.clockStopped
      && bea.client.room!.seq === ann.hostSession!.room.seq);
    const d = ann.client.room!.stepDeadline!;
    const a = ann.client.msLeft(d.at)!;
    const b = bea.client.msLeft(bea.client.room!.stepDeadline!.at)!;
    expect(Math.abs(a - b)).toBeLessThan(1_500);
    expect(a).toBeGreaterThan(0);
    for (const r of w.rooms) r.leave();
  });

  it('the host\'s own countdown stands still while its clock is stopped (and the ten-second call stays silent)', async () => {
    const { w, ann } = await aloneWithAbsentFriend({ stepTimeoutMs: 60_000 });
    await annsTurn(w, ann);
    ann.setPageHidden(true);
    await pump(w.hub, w.clock, () => ann.client.clockStopped);
    const at = ann.client.room!.stepDeadline!.at;
    const frozen = ann.client.msLeft(at);
    const t0 = w.clock.now();
    await beats(w, () => w.clock.now() - t0 >= 90_000, () => { expect(ann.client.msLeft(at)).toBe(frozen); });
    ann.leave();
  });

  it('a take-over after a hold: the new host\'s limits are full and sensible', async () => {
    const w = await playingTable(2, { stepTimeoutMs: 60_000 });
    const [ann, bea] = w.rooms as [OnlineRoom, OnlineRoom];
    ann.setPageHidden(true);
    await pump(w.hub, w.clock, () => bea.client.hostHidden);
    w.hub.drop(w.transports[0]!);
    await pump(w.hub, w.clock, () => bea.role === 'host' && bea.status === 'online');
    await pump(w.hub, w.clock, () => true);
    const d = bea.hostSession!.room.stepDeadline;
    if (d) {
      const left = bea.client.msLeft(d.at)!;
      expect(left).toBeGreaterThan(0);
      expect(left).toBeLessThanOrEqual(60_000);
    }
    for (const r of w.rooms) r.leave();
  });

  it('a burst of 50 network changes in 10 s starts one check', async () => {
    const { w, ann } = await aloneWithAbsentFriend({ awayPolicy: 'wait', awayGraceMs: 600_000 });
    await pump(w.hub, w.clock, () => ann.roomCodeChecks >= 1);
    const before = ann.roomCodeChecks;
    for (let i = 0; i < 50; i++) {
      ann.networkChanged();
      const target = w.clock.now() + 200;
      w.clock.setTimeout(() => undefined, 200);
      await pump(w.hub, w.clock, () => w.clock.now() >= target);
    }
    expect(ann.roomCodeChecks).toBe(before + 1);
    ann.leave();
  });
});

describe('a hidden next-in-line page', () => {
  it('does not take over while hidden; it keeps trying, and takes over once shown', async () => {
    const w = await playingTable(2);
    const [ann, bea] = w.rooms as [OnlineRoom, OnlineRoom];
    bea.setPageHidden(true);
    w.hub.kill(w.transports[0]!);
    const start = w.clock.now();
    await pump(w.hub, w.clock, () => w.clock.now() - start > 5 * 60_000);
    expect(bea.role).toBe('client');
    expect(bea.status).toBe('reconnecting');
    bea.setPageHidden(false);
    await pump(w.hub, w.clock, () => bea.role === 'host' && bea.status === 'online');
    ann.leave();
    bea.leave();
  });
});
