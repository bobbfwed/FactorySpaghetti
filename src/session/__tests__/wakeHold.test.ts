// A host that slept holds its overdue timers for a moment (wakeHold.ts): until the matchmaking
// service accepts it again, or WAKE_HOLD_MAX_MS at most.

import { describe, it, expect } from 'vitest';
import { LOBBY_HOLD_MS } from '../hostSession';
import { WAKE_HOLD_MAX_MS } from '../wakeHold';
import { join, newLobby, settle } from './helpers';

async function heldSeatAfterSleep(): Promise<Awaited<ReturnType<typeof newLobby>>> {
  const l = await newLobby({ settings: { playerCount: 3 } });
  const bea = join(l.host, 'Bea', 'tok-bea-0123456789');
  await settle();
  bea.clientEnd.close(); // the lobby holds Bea's seat for LOBBY_HOLD_MS
  await settle();
  l.sched.t += LOBBY_HOLD_MS + 60_000; // the host's page slept through the hold
  await l.sched.flushDue(); // it wakes: the hold timer comes due, a minute late
  return l;
}

describe('a host that woke up', () => {
  it('holds its overdue timers, then runs them after WAKE_HOLD_MAX_MS at most', async () => {
    const l = await heldSeatAfterSleep();
    expect(l.host.wakingUp).toBe(true);
    expect(l.host.room.seats[1]).toMatchObject({ kind: 'human', connected: false }); // not yet opened
    await l.sched.advance(WAKE_HOLD_MAX_MS);
    expect(l.host.wakingUp).toBe(false);
    expect(l.host.room.seats[1]!.kind).toBe('open');
    l.host.dispose();
  });

  it('runs them at once when the matchmaking service has accepted it again', async () => {
    const l = await heldSeatAfterSleep();
    l.host.regained();
    await settle();
    expect(l.host.wakingUp).toBe(false);
    expect(l.host.room.seats[1]!.kind).toBe('open');
    l.host.dispose();
  });

  it('drops them when the host session ends (its code was taken)', async () => {
    const l = await heldSeatAfterSleep();
    const before = l.host.room.seats[1];
    l.host.dispose();
    await l.sched.advance(WAKE_HOLD_MAX_MS * 2);
    expect(l.host.room.seats[1]).toEqual(before);
  });
});
