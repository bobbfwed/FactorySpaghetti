// Belt previews: the start point and route the active player is planning in their actions step,
// passed on like the other previews (preview.ts, kind 'belt'), through the in-memory transport.

import { describe, it, expect } from 'vitest';
import type { GameState } from '../../engine/state';
import { chooseAction as greedy } from '../../bots/greedyBot';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import { activeSeat } from '../room';
import { memoryPair } from '../memoryConn';
import type { MemoryConn } from '../memoryConn';
import type { Preview } from '../preview';
import { BELT_PREVIEW_MAX_SEGS, PREVIEW_BELT_MAX_BYTES, PREVIEW_INTERVAL_MS, PREVIEW_MAX_BYTES, mayPreview, normalizePreview } from '../preview';
import { parseClientMsg, parseHostMsg } from '../protocol';
import { ManualScheduler, findState, playingRoom, settle } from './helpers';

const QUIET = { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait' as const, botDelayMs: 0 };
const NAMES = ['Ann', 'Bea', 'Cy', 'Dee'];
const tokenOf = (seat: number): string => `tok-${NAMES[seat]!.toLowerCase()}-0123456789`;

const START: Preview = { k: 'belt', s: [3, 7] };
const LOOK: Preview = { k: 'belt', s: [3, 7], r: [3, 7, 1, 4, 9, 2] };
const LOOK2: Preview = { k: 'belt', s: [3, 7], r: [3, 7, 0] };
const PLAN: Preview = { k: 'belt', r: [3, 7, 1, 4, 9, 2], plan: 1 };

interface Device { client: ClientSession; end: MemoryConn; inbox: unknown[]; seen: Array<[number, Preview | null]> }

function wire(client: ClientSession, end: MemoryConn): Device {
  const d: Device = { client, end, inbox: [], seen: [] };
  const handler = end.onmessage!;
  end.onmessage = (m): void => { const t = (m as { t?: string }).t; if (t === 'peek' || t === 'nope') d.inbox.push(m); handler(m); };
  client.onPreview((seat, p) => { d.seen.push([seat, p]); });
  return d;
}

/** A 4-player room hosted by `hostSeat`; nobody sits at the seat after the active player's left-hand neighbour's (so a visitor may wait). */
async function table(game: GameState, hostSeat: number): Promise<{ host: HostSession; sched: ManualScheduler; seats: Device[]; visitor: Device }> {
  const absent = (activeSeat(game)! + 3) % 4;
  const sched = new ManualScheduler();
  const room = playingRoom(game, NAMES.slice(0, game.playerCount).map(name => ({ kind: 'human' as const, name })), hostSeat, QUIET);
  const host = new HostSession({
    code: 'ROOMA', hostName: NAMES[hostSeat]!, hostToken: tokenOf(hostSeat), room, mode: 'takeover', hostSeat, scheduler: sched,
  });
  const join = (name: string, token: string): Device => {
    const [h, c] = memoryPair();
    host.accept(h);
    return wire(new ClientSession(c, { name, token, scheduler: sched }), c);
  };
  const seats: Device[] = [];
  for (let s = 0; s < game.playerCount; s++) {
    if (s === absent) { seats.push(null as unknown as Device); continue; }
    if (s === hostSeat) {
      const end = host.connectLocal() as MemoryConn;
      seats.push(wire(new ClientSession(end, { name: NAMES[s]!, token: tokenOf(s), scheduler: sched }), end));
    } else seats.push(join(NAMES[s]!, tokenOf(s)));
  }
  const visitor = join('Zed', 'tok-zed-0123456789');
  await settle();
  seats.forEach((d, s) => { if (d) expect(d.client.seat).toBe(s); });
  return { host, sched, seats, visitor };
}

const inActions = (): GameState => findState(4, s => s.phase === 'actions' && s.pendingFactoryOps.length === 0 && !s.gameOver);
const othersOf = (seats: Device[], but: number): Device[] => seats.filter((d, s) => !!d && s !== but);

describe('belt previews', () => {
  it('reach every other player and a visitor, from a client and from the host\'s own player', async () => {
    const game = inActions();
    const active = activeSeat(game)!;
    for (const hostSeat of [(active + 1) % 4, active]) {
      const t = await table(game, hostSeat);
      t.seats[active]!.client.sendPreview(START);
      await settle();
      for (const d of [...othersOf(t.seats, active), t.visitor]) expect(d.seen, `host ${hostSeat}, device ${d.client.seat ?? 'visitor'}`).toEqual([[active, START]]);
      expect(t.seats[active]!.seen).toEqual([]);
      await t.sched.advance(PREVIEW_INTERVAL_MS);
      t.seats[active]!.client.sendPreview(PLAN);
      await settle();
      for (const d of [...othersOf(t.seats, active), t.visitor]) expect(d.seen).toEqual([[active, START], [active, PLAN]]);
    }
  });

  it('the last one always goes out: a quick start, look and change of mind, then a quick take-back', async () => {
    const game = inActions();
    const active = activeSeat(game)!;
    const t = await table(game, (active + 1) % 4);
    const me = t.seats[active]!;
    me.client.sendPreview(START);
    me.client.sendPreview(LOOK);
    me.client.sendPreview(LOOK2);
    await settle();
    for (const d of othersOf(t.seats, active)) expect(d.seen).toEqual([[active, START]]);
    await t.sched.advance(PREVIEW_INTERVAL_MS);
    for (const d of othersOf(t.seats, active)) expect(d.seen).toEqual([[active, START], [active, LOOK2]]);
    // Taken back right after a look: the look waits its turn, and then the take-back still arrives.
    me.client.sendPreview(LOOK);
    me.client.sendPreview(null);
    await settle();
    await t.sched.advance(PREVIEW_INTERVAL_MS);
    await t.sched.advance(PREVIEW_INTERVAL_MS);
    for (const d of othersOf(t.seats, active)) expect(d.seen[d.seen.length - 1]).toEqual([active, null]);
  });

  it('end on every device when a move is made (the belts laid, or anything else)', async () => {
    const game = inActions();
    const active = activeSeat(game)!;
    const t = await table(game, (active + 1) % 4);
    const me = t.seats[active]!;
    me.client.sendPreview(PLAN);
    await settle();
    expect((await me.client.act(greedy(t.host.room.game!, active as 0 | 1 | 2 | 3))).ok).toBe(true);
    await t.sched.advance(PREVIEW_INTERVAL_MS);
    for (const d of othersOf(t.seats, active)) expect(d.seen).toEqual([[active, PLAN], [active, null]]);
  });

  it('are dropped without a reply when malformed, too large, from anyone but the active player, or outside the actions step', async () => {
    const game = inActions();
    const active = activeSeat(game)!;
    const t = await table(game, (active + 1) % 4);
    const seq = t.host.room.seq;
    const from = t.seats[active]!.end;
    const bystander = t.seats[(active + 2) % 4]!;
    for (const d of [...t.seats, t.visitor]) if (d) { d.seen.length = 0; d.inbox.length = 0; }
    bystander.client.sendPreview(START);
    bystander.end.send({ t: 'peek', seq, p: START });
    t.visitor.end.send({ t: 'peek', seq, p: START });
    for (const p of [
      { k: 'belt', s: [3] }, { k: 'belt', s: [3, 7, 1] }, { k: 'belt', s: [3, 24] }, { k: 'belt', s: [256, 0] },
      { k: 'belt', s: [-1, 0] }, { k: 'belt', s: [1.5, 0] }, { k: 'belt', s: ['3', 7] }, { k: 'belt', r: [3, 7] },
      { k: 'belt', r: [] }, { k: 'belt', r: [3, 7, 24] }, { k: 'belt', r: new Array<number>(3 * (BELT_PREVIEW_MAX_SEGS + 1)).fill(1) },
      { k: 'belt', s: [3, 7], plan: 1 }, { k: 'belt', r: [3, 7, 1], plan: true }, { k: 'belt', s: [3, 7], extra: 1 },
      { k: 'belt', s: { 0: 3, 1: 7 } },
    ]) from.send({ t: 'peek', seq, p });
    from.send({ t: 'peek', seq, p: LOOK, id: 'x'.repeat(PREVIEW_BELT_MAX_BYTES) });   // too large
    await settle();
    await t.sched.advance(PREVIEW_INTERVAL_MS * 3);
    for (const d of [...t.seats, t.visitor]) if (d) { expect(d.seen).toEqual([]); expect(d.inbox).toEqual([]); }

    // Outside the actions step (placing a piece) a belt preview is not passed on.
    const placing = findState(4, s => s.phase === 'placePiece' && s.pendingFactoryOps.length === 0 && !s.gameOver);
    const a = activeSeat(placing)!;
    const u = await table(placing, (a + 1) % 4);
    u.seats[a]!.end.send({ t: 'peek', seq: u.host.room.seq, p: START });
    u.seats[a]!.client.sendPreview(START);
    await settle();
    for (const d of u.seats) if (d) expect(d.seen).toEqual([]);
  });

  it('say whether they were taken: not while the game is on hold, a move is in flight, or for a player not on turn', async () => {
    const game = inActions();
    const active = activeSeat(game)!;
    // A resumed game waits on hold until the host continues it.
    const sched = new ManualScheduler();
    const held = { ...playingRoom(game, NAMES.map(name => ({ kind: 'human' as const, name })), (active + 1) % 4, QUIET), hold: true };
    const host = new HostSession({
      code: 'ROOMA', hostName: NAMES[(active + 1) % 4]!, hostToken: tokenOf((active + 1) % 4), room: held, mode: 'takeover', hostSeat: (active + 1) % 4, scheduler: sched,
    });
    const [h, c] = memoryPair();
    host.accept(h);
    const me = new ClientSession(c, { name: NAMES[active]!, token: tokenOf(active), scheduler: sched });
    await settle();
    expect(me.room?.hold).toBe(true);
    expect(me.sendPreview(START)).toBe(false);
    expect(me.sendPreview(null)).toBe(false);

    const t = await table(game, (active + 1) % 4);
    expect(t.seats[active]!.client.sendPreview(START)).toBe(true);
    expect(t.seats[active]!.client.sendPreview(START)).toBe(true); // the same again: nothing new, but taken
    expect(t.seats[(active + 2) % 4]!.client.sendPreview(START)).toBe(false);
    const move = t.seats[active]!.client.act(greedy(t.host.room.game!, active as 0 | 1 | 2 | 3));
    expect(t.seats[active]!.client.sendPreview(null)).toBe(false); // a move in flight
    await move;
  });

  it('a route of the longest size fits; the limit is only raised for belt previews', () => {
    const longest: Preview = { k: 'belt', s: [255, 23], r: new Array<number>(3 * BELT_PREVIEW_MAX_SEGS).fill(0).map((_, i) => (i % 3 === 0 ? 255 : 23)), plan: 1 };
    expect(normalizePreview(longest)).toEqual(longest);
    expect(parseClientMsg({ t: 'peek', seq: 123456, p: longest, id: 'pk-123456' })).not.toBeNull();
    expect(parseHostMsg({ t: 'peek', seat: 3, seq: 123456, p: longest })).not.toBeNull();
    // A piece preview padded past the old limit is still refused.
    expect(parseClientMsg({ t: 'peek', seq: 3, p: { k: 'piece', q: 0, r: 0, rot: 0 }, id: 'x'.repeat(PREVIEW_MAX_BYTES) })).toBeNull();
    expect(parseHostMsg({ t: 'peek', seat: 1, seq: 3, p: { k: 'belt', s: [1, 30] } })).toBeNull();
  });

  it('may be shown by the active player in the actions step only; taking one away is allowed wherever a preview is', () => {
    const actions = inActions();
    const a = activeSeat(actions)!;
    expect(mayPreview(actions, a, 'belt')).toBe(true);
    expect(mayPreview(actions, (a + 1) % 4, 'belt')).toBe(false);
    expect(mayPreview(actions, a, 'piece')).toBe(false);
    expect(mayPreview(actions, a, null)).toBe(true);
    const placing = findState(4, s => s.phase === 'placePiece' && s.pendingFactoryOps.length === 0 && !s.gameOver);
    expect(mayPreview(placing, activeSeat(placing)!, 'belt')).toBe(false);
    expect(mayPreview(placing, activeSeat(placing)!, 'piece')).toBe(true);
    expect(mayPreview({ ...actions, gameOver: true }, a, 'belt')).toBe(false);
  });
});
