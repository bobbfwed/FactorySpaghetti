// WIP, failing on purpose (analysis of 1 December 2026): with the same-browser transport, a host
// tab whose page stalls for a few seconds (busy main thread, throttled background tab) is taken
// for gone by its guest, and the guest becomes a second host of the same room code while the old
// host carries on. The two tabs then play two copies of the game.
//
// The stall is simulated on the host tab's BroadcastChannel: while stalled, nothing it posts goes
// out and nothing sent to it is handled; on waking, both happen at once (as when a blocked page's
// queued work runs). Real timers, with the transport's timings shortened (as in local.test.ts).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { localTransport } from '../../net/local';
import type { OnlineOptions } from '../onlineRoom';
import { OnlineRoom } from '../onlineRoom';

const RealChannel = globalThis.BroadcastChannel;

/** A BroadcastChannel whose tab can be stalled and woken. */
class StallableChannel extends RealChannel {
  static made: StallableChannel[] = [];
  stalled = false;
  private fn: ((ev: MessageEvent) => void) | null = null;
  private held: unknown[] = [];
  private inbox: MessageEvent[] = [];

  constructor(name: string) {
    super(name);
    StallableChannel.made.push(this);
    super.onmessage = (ev: MessageEvent): void => {
      if (this.stalled) this.inbox.push(ev); else this.fn?.(ev);
    };
  }

  override get onmessage(): ((ev: MessageEvent) => void) | null { return this.fn; }
  override set onmessage(fn: ((ev: MessageEvent) => void) | null) { this.fn = fn; }

  override postMessage(m: unknown): void {
    if (this.stalled) this.held.push(m); else super.postMessage(m);
  }

  wake(): void {
    this.stalled = false;
    for (const m of this.held.splice(0)) super.postMessage(m);
    for (const ev of this.inbox.splice(0)) this.fn?.(ev);
  }
}

const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out');
    await wait(5);
  }
}

// The defaults are 150 ms probe, 3 s join timeout, 1 s heartbeat, 5 s silence; scaled down ten times.
const FAST = { probeMs: 15, joinTimeoutMs: 300, heartbeatMs: 100, deadAfterMs: 500 };
const opts = (name: string): OnlineOptions => ({
  transport: localTransport(FAST), name, token: `tok-${name.toLowerCase()}-0123456789`,
  retryMs: 100, retries: 30, rejoinDelayMs: 150, welcomeTimeoutMs: 2000, randomSeed: () => 7,
});

const rooms: OnlineRoom[] = [];
afterEach(() => {
  for (const r of rooms.splice(0)) r.leave();
  vi.unstubAllGlobals();
  StallableChannel.made = [];
});

describe('a host tab that stalls right after Start (same-browser transport)', () => {
  it.fails('stays the only host: its guest does not take over while it is merely slow', async () => {
    vi.stubGlobal('BroadcastChannel', StallableChannel);
    const ann = await OnlineRoom.host(opts('Ann'));
    rooms.push(ann);
    const annChannel = StallableChannel.made[0]!; // the host tab's channel
    expect((await ann.client.configure({ playerCount: 2, factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, intro: true })).ok).toBe(true);
    const bea = await OnlineRoom.join({ ...opts('Bea'), code: ann.code });
    rooms.push(bea);
    expect((await ann.client.setReady(true)).ok).toBe(true);
    expect((await bea.client.setReady(true)).ok).toBe(true);
    expect((await ann.client.start()).ok).toBe(true);
    await until(() => bea.client.room?.phase === 'playing');
    expect(bea.client.room!.introWait).toEqual([0, 1]);

    // Ann's tab stalls for 1.5 s (15 s at the real timings: loading the table and the introduction
    // in a background tab), then carries on.
    annChannel.stalled = true;
    await wait(1500);
    annChannel.wake();
    await wait(1500);

    // One room: Bea is still Ann's guest, and both see the same host.
    expect(bea.role).toBe('client');
    expect(ann.role).toBe('host');
    expect(bea.client.room!.hostSeat).toBe(0);
    expect(ann.hostSession!.room.seats[1]!.connected).toBe(true);
  }, 15_000);

  it('(what happens today) splits into two hosts, each with its own copy of the room', async () => {
    vi.stubGlobal('BroadcastChannel', StallableChannel);
    const ann = await OnlineRoom.host(opts('Ann'));
    rooms.push(ann);
    const annChannel = StallableChannel.made[0]!;
    expect((await ann.client.configure({ playerCount: 2, factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, intro: true })).ok).toBe(true);
    const bea = await OnlineRoom.join({ ...opts('Bea'), code: ann.code });
    rooms.push(bea);
    await ann.client.setReady(true);
    await bea.client.setReady(true);
    expect((await ann.client.start()).ok).toBe(true);
    await until(() => bea.client.room?.phase === 'playing');

    annChannel.stalled = true;
    await wait(1500);
    annChannel.wake();
    await wait(1500);

    // Bea took over; Ann never learnt of it and dropped Bea as a player who left.
    expect(bea.role).toBe('host');
    expect(ann.role).toBe('host');
    expect(bea.client.room!.hostSeat).toBe(1);
    expect(bea.client.room!.log.at(-1)!.text).toBe('Bea took over as host.');
    expect(bea.client.room!.introWait).toEqual([1]);
    expect(ann.hostSession!.room.seats[1]!.connected).toBe(false);
    expect(ann.hostSession!.room.log.map(e => e.text)).toContain('Bea left the table.');
    expect(ann.hostSession!.room.introWait).toEqual([0]);
  }, 15_000);
});
