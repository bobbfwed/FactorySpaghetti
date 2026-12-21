// Which copy wins after a split (Room.gen). Every take-over starts a new host generation. A page that
// hosted an older generation and joins the game that replaced it is behind whatever its move counter:
// it re-makes nothing of what its copy did alone. A page that was only a player keeps today's
// recovery (recovery.ts): moves it saw from the old host that the new host lacks are made again.

import { describe, it, expect } from 'vitest';
import type { RoomSettings } from '../room';
import { promoteToHost } from '../clientSession';
import { RECOVERY_DEADLINE_MS } from '../clientSession';
import { driveHumans, join, newLobby, rejoin, settle } from './helpers';
import type { Joined } from './helpers';

const SETTINGS: Partial<RoomSettings> = { playerCount: 2, factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, botDelayMs: 0, awayPolicy: 'wait' };

/** Ann hosts and plays with Bea; then Bea stops hearing the host, and Ann's copy goes on alone for a while. */
async function split(): Promise<{ lonely: number; at: number; ann: Awaited<ReturnType<typeof newLobby>>; bea: Joined; last: NonNullable<Joined['client']['room']> }> {
  const ann = await newLobby({ settings: SETTINGS, randomSeed: () => 4242 });
  const bea = join(ann.host, 'Bea', 'tok-bea-0123456789');
  await settle();
  for (const c of [ann.me, bea.client]) expect((await c.setReady(true)).ok).toBe(true);
  expect((await ann.me.start()).ok).toBe(true);
  await driveHumans(ann.host, { 0: ann.me, 1: bea.client }, r => r.seq >= 6, 400, ann.sched);
  await settle();
  const last = bea.client.room!;
  const at = last.seq;
  // Bea hears nothing more; the host's copy goes on: a bot plays Bea's seat, Ann plays her own.
  bea.clientEnd.dropIncoming = true;
  expect((await ann.me.setAutopilot(1, true)).ok).toBe(true);
  await driveHumans(ann.host, { 0: ann.me }, r => r.seq >= at + 6, 400, ann.sched);
  await settle();
  const lonely = ann.host.room.seq - at;
  expect(lonely).toBeGreaterThanOrEqual(6);
  expect(ann.me.room!.seq).toBe(at + lonely);
  return { lonely, at, ann, bea, last };
}

describe('after a split, the old host joins the game that replaced it', () => {
  it('what its copy did alone is discarded: nothing is made again, the player is told', async () => {
    const { lonely, at, ann, bea, last } = await split();
    const gen = ann.host.room.gen ?? 0;
    ann.host.dispose();
    await settle();
    // Bea takes over from the room she had: a new host generation.
    const nh = promoteToHost(last, 1, { hostToken: 'tok-bea-0123456789', scheduler: ann.sched });
    expect(nh.room.gen).toBe(gen + 1);
    bea.client.reattach(nh.connectLocal());
    // Ann's page hosted generation `gen`; it joins the newer one.
    ann.me.supersededAfter(gen);
    rejoin(nh, { client: ann.me } as Joined);
    await settle();
    await ann.sched.advance(RECOVERY_DEADLINE_MS + 1000);
    expect(ann.me.seat).toBe(0);
    expect(nh.room.seq).toBe(at); // none of the lonely moves entered the game
    expect(ann.me.room!.seq).toBe(at);
    expect(ann.me.takeRollback()).toEqual({ at, lost: lonely });
    expect(nh.room.seats[0]).toMatchObject({ connected: true });
    nh.dispose();
  });

  it('without that rule its own lonely moves would be made again (the recovery of a player who saw them)', async () => {
    const { at, ann, bea, last } = await split();
    ann.host.dispose();
    await settle();
    const nh = promoteToHost(last, 1, { hostToken: 'tok-bea-0123456789', scheduler: ann.sched });
    bea.client.reattach(nh.connectLocal());
    rejoin(nh, { client: ann.me } as Joined); // as a player's page would: no supersededAfter
    await settle();
    await ann.sched.advance(RECOVERY_DEADLINE_MS + 1000);
    expect(nh.room.seq).toBeGreaterThan(at); // Ann's own lost move was made again
    nh.dispose();
  });

  it('the generation survives a save file and a later take-over', async () => {
    const { ann, last } = await split();
    ann.host.dispose();
    const nh = promoteToHost(last, 1, { hostToken: 'tok-bea-0123456789', scheduler: ann.sched });
    const third = promoteToHost(nh.room, 1, { hostToken: 'tok-bea-0123456789', scheduler: ann.sched });
    expect(third.room.gen).toBe(2);
    const { toSave, serializeSaveFile, parseSaveFile } = await import('../save');
    const save = toSave(third.room, { savedAt: 1, app: '0.2.3' }, { forLink: false, journal: null });
    const back = parseSaveFile(serializeSaveFile(save));
    expect(back.room.gen).toBe(2);
    nh.dispose();
    third.dispose();
  });
});
