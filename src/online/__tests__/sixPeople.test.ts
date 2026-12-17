// Six people at one table (RULES_CHANGES.md #64) over the asynchronous, size-limited memory hub that
// behaves like the PeerJS service: a host and five clients play a whole game, every message the host
// broadcasts reaches all five, and when the host's browser dies one of the five takes over.

import { describe, it, expect } from 'vitest';
import { OnlineRoom } from '../onlineRoom';
import { autoplay } from '../autoplay';
import { playingTable, pump } from './helpers';

const finished = (rooms: OnlineRoom[]): boolean => rooms.every(r => r.client.room?.phase === 'finished');

describe('six people online', () => {
  it('a host and five clients play a whole game to the end; every client holds the host\'s room', async () => {
    const w = await playingTable(6);
    const [host] = w.rooms as [OnlineRoom];
    expect(host.role).toBe('host');
    expect(w.rooms.slice(1).map(r => r.client.seat)).toEqual([1, 2, 3, 4, 5]);
    expect(host.hostSession!.room.seats.map(s => s.color)).toEqual(['blue', 'red', 'orange', 'green', 'purple', 'teal']);
    // The host's broadcast after the start reached every client.
    for (const r of w.rooms) expect(r.client.room?.seq).toBe(host.hostSession!.room.seq);

    const stops = w.rooms.map(r => autoplay(r.client));
    await pump(w.hub, w.clock, () => finished(w.rooms));
    stops.forEach(s => s());
    const final = host.hostSession!.room;
    expect(final.game!.gameOver).toBe(true);
    expect(final.game!.playerCount).toBe(6);
    for (const r of w.rooms) expect(r.client.room).toEqual(final);
    expect(w.hub.oversize).toBe(0);
    expect(w.rooms.every(r => r.status === 'online')).toBe(true);
  }, 240_000);

  it('when the host\'s browser dies, the next person takes over and the game goes on to the end', async () => {
    const w = await playingTable(6, { awayPolicy: 'bot', awayGraceMs: 5000 });
    const [ann, bea, ...rest] = w.rooms as [OnlineRoom, OnlineRoom, ...OnlineRoom[]];
    const stops = w.rooms.map(r => autoplay(r.client));
    await pump(w.hub, w.clock, () => ann.hostSession!.room.seq >= 60);

    w.hub.kill(w.transports[0]!);
    stops[0]!();
    ann.leave();
    await pump(w.hub, w.clock, () => bea.role === 'host' && rest.every(r => r.status === 'online' && r.client.status === 'joined'));
    expect(bea.hostSession!.room.seats).toHaveLength(6);
    await pump(w.hub, w.clock, () => [bea, ...rest].every(r => r.client.room?.phase === 'finished'));
    stops.forEach(s => s());
    const final = bea.hostSession!.room;
    expect(final.game!.gameOver).toBe(true);
    for (const r of rest) expect(r.client.room).toEqual(final);
  }, 240_000);
});
