// Never leave a player tapping a dead button (point 3 of the phone-session lessons). A link that
// works in one direction only (the host's answers are lost) is noticed by the request that gets
// no answer: "Sending…" after 1 second, then after 4 seconds in the lobby (8 in a game) the page
// joins again by itself, quietly: same seat, nobody else is told anything, and a request that
// never got through is sent again, never one that could apply twice.

import { describe, it, expect } from 'vitest';
import { OnlineRoom } from '../onlineRoom';
import { legalActions } from '../../engine';
import { activeSeat } from '../../session/room';
import { movesAfter } from '../../session/journal';
import type { GameState, PlayerId } from '../../engine/state';
import { playersOverHandLimit } from '../../engine/rules/handLimit';
import { chooseAction as greedy } from '../../bots/greedyBot';
import type { MemoryHub } from '../../net/memory';
import { STALE_GAME_MS, STALE_LOBBY_MS, SENDING_MS } from '../../session/clientSession';
import { QUIET, newWorld, playingTable, pump, settled } from './helpers';
import type { World } from './helpers';

/** The hub link from `joinerIndex`'s transport to the host. */
function linkOf(w: Pick<World, 'hub' | 'transports'>, joinerIndex: number): ReturnType<MemoryHub['links']>[number] {
  const link = w.hub.links().find(l => l.joiner === w.transports[joinerIndex]);
  if (!link) throw new Error('no link');
  return link;
}

async function lobbyOfThree(): Promise<{ w: ReturnType<typeof newWorld>; rooms: OnlineRoom[] }> {
  const w = newWorld();
  const host = await settled(w, OnlineRoom.host(w.opts(0)));
  expect((await settled(w, host.client.configure({ playerCount: 3, ...QUIET }))).ok).toBe(true);
  const rooms = [host];
  for (let i = 1; i < 3; i++) rooms.push(await settled(w, OnlineRoom.join({ ...w.opts(i), code: host.code })));
  return { w, rooms };
}

describe('a request that gets no answer', () => {
  it('in the lobby: Ready shows "Sending…" after 1 s, the page rejoins quietly after 4 s, and Ready gets through', async () => {
    const { w, rooms } = await lobbyOfThree();
    const [host, bea, cy] = rooms as [OnlineRoom, OnlineRoom, OnlineRoom];
    const seatWatch: string[] = [];
    host.hostSession!.subscribe(() => {
      const s = host.hostSession!.room.seats[1]!;
      seatWatch.push(`${s.kind}:${s.connected}`);
    });
    const cyRooms: number[] = [];
    cy.client.subscribe(() => { cyRooms.push(1); });
    linkOf(w, 1).mute('to-joiner'); // Bea's requests reach the host; nothing comes back
    const start = w.clock.now();
    let answer: { ok: boolean } | null = null;
    void bea.client.setReady(true).then(r => { answer = r; });
    await pump(w.hub, w.clock, () => bea.client.sending);
    expect(w.clock.now() - start).toBe(SENDING_MS);
    expect(bea.status).toBe('online');
    const statuses: string[] = [];
    bea.subscribe(() => statuses.push(bea.status));
    await pump(w.hub, w.clock, () => answer !== null);
    expect(answer).toEqual({ ok: true });
    expect(w.clock.now() - start).toBeGreaterThanOrEqual(STALE_LOBBY_MS);
    expect(statuses).toContain('reconnecting');
    expect(bea.status).toBe('online');
    expect(bea.client.sending).toBe(false);
    expect(bea.client.seat).toBe(1);
    expect(host.hostSession!.room.seats[1]).toMatchObject({ kind: 'human', name: 'Bea', connected: true, ready: true });
    // Nobody saw Bea leave: her seat never opened and never showed as not connected.
    expect(seatWatch.every(x => x === 'human:true')).toBe(true);
    expect(w.hub.links().filter(l => l.joiner === w.transports[1])).toHaveLength(1);
    void cyRooms;
    for (const r of rooms) r.leave();
  });

  it('in a game: the page rejoins after 8 s, and a move the host did apply is not applied twice', async () => {
    const w = await playingTable(2, {}, {}, {});
    const [host, bea] = w.rooms as [OnlineRoom, OnlineRoom];
    // Play the host's own steps until it is Bea's (whatever the engine lists first).
    for (let n = 0; n < 200 && activeSeat(host.client.room!.game) !== 1; n++) {
      const game = host.client.room!.game!;
      const a = legalActions(game, activeSeat(game) as 0)[0];
      if (!a) throw new Error('no move for the host');
      expect((await settled(w, host.client.act(a))).ok).toBe(true);
    }
    await pump(w.hub, w.clock, () => bea.client.room!.seq === host.client.room!.seq);
    const move = legalActions(bea.client.room!.game!, 1)[0];
    if (!move) throw new Error(`no move for Bea (${bea.client.room!.game!.phase}, active ${String(activeSeat(bea.client.room!.game))}, host sees ${String(activeSeat(host.client.room!.game))})`);
    const seqBefore = host.hostSession!.room.seq;
    linkOf(w, 1).mute('to-joiner');
    const start = w.clock.now();
    const res = await settled(w, bea.client.act(move));
    expect(res.ok).toBe(true);
    expect(w.clock.now() - start).toBeGreaterThanOrEqual(STALE_GAME_MS);
    // Applied once: nothing else moves by itself here (no bots, no time limits).
    const after = host.hostSession!.room;
    expect(after.seq).toBe(seqBefore + 1);
    expect(after.log.filter(e => e.text.includes('left the table') || e.text.includes('is back'))).toEqual([]);
    for (const r of w.rooms) r.leave();
  });

  it('a page that goes stale again soon after rejoining waits twice as long', async () => {
    const { w, rooms } = await lobbyOfThree();
    const bea = rooms[1]!;
    linkOf(w, 1).mute('to-joiner');
    await settled(w, bea.client.setReady(true));
    linkOf(w, 1).mute('to-joiner'); // the new link goes bad too
    const start = w.clock.now();
    await settled(w, bea.client.setReady(false));
    expect(w.clock.now() - start).toBeGreaterThanOrEqual(2 * STALE_LOBBY_MS);
    for (const r of rooms) r.leave();
  });
});

/** Play with the greedy bot through each seat's own page until `until` holds (or give up). */
async function playUntil(w: World, until: (g: GameState) => boolean): Promise<void> {
  for (let n = 0; n < 400; n++) {
    const host = w.rooms[0]!;
    await pump(w.hub, w.clock, () => w.rooms.every(r => r.client.room!.seq === host.client.room!.seq));
    const g = host.client.room!.game!;
    if (until(g)) return;
    const actor = (playersOverHandLimit(g)[0] ?? g.pendingFactoryOps[0]?.ownerId ?? activeSeat(g)) as PlayerId;
    const res = await settled(w, w.rooms[actor]!.client.act(greedy(g, actor)));
    if (!res.ok) throw new Error(`playUntil: ${res.error.code}`);
  }
  throw new Error('playUntil: the state never came');
}

describe('a move after a quiet rejoin (sent again only when it was not applied)', () => {
  it('a move lost on the way TO the host is sent again after the quiet rejoin and applied exactly once', async () => {
    const w = await playingTable(2);
    await playUntil(w, g => activeSeat(g) === 1 && g.pendingFactoryOps.length === 0 && playersOverHandLimit(g).length === 0);
    const [host, bea] = w.rooms as [OnlineRoom, OnlineRoom];
    const g = bea.client.room!.game!;
    const seqBefore = host.hostSession!.room.seq;
    linkOf(w, 1).mute('to-host'); // the move never reaches the host
    const res = await settled(w, bea.client.act(greedy(g, 1)));
    expect(res.ok).toBe(true);
    expect(host.hostSession!.room.seq).toBe(seqBefore + 1);
    for (const r of w.rooms) r.leave();
  });

  it('a dice roll whose answer was lost rolls once (the re-sent roll is recognised)', async () => {
    const w = await playingTable(2);
    await playUntil(w, g => g.phase === 'roll' && activeSeat(g) === 1 && g.pendingFactoryOps.length === 0);
    const [host, bea] = w.rooms as [OnlineRoom, OnlineRoom];
    const seqBefore = host.hostSession!.room.seq;
    const diceBefore = JSON.stringify(host.hostSession!.room.diceRng);
    linkOf(w, 1).mute('to-joiner'); // the host rolls; its answer is lost
    const res = await settled(w, bea.client.act({ type: 'ROLL_DICE', rolls: [] }));
    expect(res.ok).toBe(true);
    const room = host.hostSession!.room;
    expect(room.seq).toBe(seqBefore + 1);
    expect(movesAfter(host.hostSession!.journal!, seqBefore).map(m => m.type)).toEqual(['ROLL_DICE']);
    expect(JSON.stringify(room.diceRng)).not.toBe(diceBefore);
    for (const r of w.rooms) r.leave();
  });

  it('a move the host refuses as stale after the quiet rejoin shows an error and leaves the page usable', async () => {
    // The step time limit makes Bea's move for her while her own move is lost on the way.
    const w = await playingTable(2, { stepTimeoutMs: 5000 });
    await playUntil(w, g => activeSeat(g) === 1 && g.pendingFactoryOps.length === 0 && playersOverHandLimit(g).length === 0);
    const [host, bea] = w.rooms as [OnlineRoom, OnlineRoom];
    const g = bea.client.room!.game!;
    const seqBefore = host.hostSession!.room.seq;
    linkOf(w, 1).mute('to-host');
    const res = await settled(w, bea.client.act(greedy(g, 1)));
    expect(res).toMatchObject({ ok: false, error: { code: 'STALE' } });
    expect(host.hostSession!.room.seq).toBeGreaterThan(seqBefore);
    expect(bea.status).toBe('online');
    expect(bea.client.pending).toBeNull();
    expect(bea.client.sending).toBe(false);
    // The page is usable: a new move goes through as usual (or is refused for a reason of the game, never BUSY).
    await pump(w.hub, w.clock, () => bea.client.room!.seq === host.hostSession!.room.seq);
    const now = bea.client.room!.game!;
    const actor = (playersOverHandLimit(now)[0] ?? now.pendingFactoryOps[0]?.ownerId ?? activeSeat(now)) as PlayerId;
    const next = await settled(w, w.rooms[actor]!.client.act(greedy(now, actor)));
    expect(next.ok || next.error.code !== 'BUSY').toBe(true);
    for (const r of w.rooms) r.leave();
  });
});
