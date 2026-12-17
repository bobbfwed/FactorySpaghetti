// The host changes the level of a bot during a game ("botLevel"): a bot seat, the stand-in bot of
// a player who is away or was removed, and the bot that will stand in for an away player when
// the countdown ends. Through the in-memory transport.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameState, PlayerId } from '../../engine/state';
import { botById } from '../../bots/registry';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import { chooseAction as greedy } from '../../bots/classic/greedyClassic';
import type { RoomSettings, Seat } from '../room';
import { STAND_IN_BOT, activeSeat } from '../room';
import { packLink, toSave, unpackLink } from '../save';
import { driveHumans, join, newLobby, rejoin, settle } from './helpers';
import type { Joined, Lobby } from './helpers';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

const QUIET: Partial<RoomSettings> = { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, botDelayMs: 0 };
const BEA = 'tok-bea-0123456789';

/** Ann hosts, Bea joins, the other seats are Medium Bots ("Medium Bot", "Medium Bot 2"); the game is started. */
async function table(playerCount: 3 | 4, settings: Partial<RoomSettings> = {}): Promise<Lobby & { bea: Joined }> {
  const lobby = await newLobby({ settings: { playerCount, ...QUIET, awayPolicy: 'bot', awayGraceMs: 60_000, ...settings } });
  const bea = join(lobby.host, 'Bea', BEA);
  await settle();
  for (let i = 2; i < playerCount; i++) expect(await lobby.me.setSeat(i, 'bot', 'medium')).toEqual({ ok: true });
  await lobby.me.setReady(true);
  await bea.client.setReady(true);
  expect(await lobby.me.start()).toEqual({ ok: true });
  await lobby.sched.flushDue();
  return { ...lobby, bea };
}

/** Who decides next, as the host sees it: a bot that owes a choice first, else the first owed choice, else the active player. */
function nextDecider(seats: readonly Seat[], g: GameState): number | null {
  const bot = g.pendingFactoryOps.find(e => seats[e.ownerId]?.kind === 'bot');
  return bot?.ownerId ?? (playersOverHandLimit(g)[0] ?? g.pendingFactoryOps[0]?.ownerId) ?? activeSeat(g);
}

/** Spies on the move functions of the three levels (the real functions still run). */
function spyLevels(): Record<'easy' | 'medium' | 'greedy', ReturnType<typeof vi.fn>> {
  return {
    easy: vi.spyOn(botById('easy'), 'fn'),
    medium: vi.spyOn(botById('medium'), 'fn'),
    greedy: vi.spyOn(botById('greedy'), 'fn'),
  } as unknown as Record<'easy' | 'medium' | 'greedy', ReturnType<typeof vi.fn>>;
}
/** The seats a spied bot function was asked to play. */
const seatsAsked = (spy: ReturnType<typeof vi.fn>): number[] => spy.mock.calls.map(c => c[1] as number);

afterEach(() => { vi.restoreAllMocks(); });

describe('changing a bot seat\'s level during a game', () => {
  it('renames an automatic name, logs it for everyone, and the next move comes from the new level', async () => {
    const l = await table(4);
    const { host, me, sched, bea } = l;
    expect(host.room.seats.slice(2).map(s => [s.name, s.botId])).toEqual([['Medium Bot', 'medium'], ['Medium Bot 2', 'medium']]);

    expect(await me.setBotLevel(2, 'greedy')).toEqual({ ok: true });
    expect(await me.setBotLevel(3, 'greedy')).toEqual({ ok: true });
    expect(host.room.seats[2]).toMatchObject({ kind: 'bot', botId: 'greedy', name: 'Hard Bot' });
    expect(host.room.seats[3]).toMatchObject({ kind: 'bot', botId: 'greedy', name: 'Hard Bot 2' });
    const lines = host.room.log.map(e => e.text);
    expect(lines).toContain('The host changed Medium Bot to Hard Bot.');
    expect(lines).toContain('The host changed Medium Bot 2 to Hard Bot 2.');
    await settle();
    expect(bea.client.room!.seats[3]).toMatchObject({ botId: 'greedy', name: 'Hard Bot 2' });
    expect(bea.client.room!.log.at(-1)!.text).toBe('The host changed Medium Bot 2 to Hard Bot 2.');

    // Choosing the level a seat already has changes nothing and logs nothing.
    const before = host.room.log.length;
    expect(await me.setBotLevel(3, 'greedy')).toEqual({ ok: true });
    expect(host.room.log.length).toBe(before);

    const spy = spyLevels();
    const seq = host.room.seq;
    await driveHumans(host, { 0: me, 1: bea.client }, r => r.log.some(e => e.seq > seq && e.seat === 3), 2000, sched);
    expect(seatsAsked(spy.greedy)).toContain(3);
    expect(seatsAsked(spy.medium)).not.toContain(3);
    expect(seatsAsked(spy.medium)).not.toContain(2);
    host.dispose();
  }, 60_000);

  it('a bot seat with a name a person chose keeps it', async () => {
    const l = await table(3);
    const { host, me, sched, bea } = l;
    // Bea leaves and the host gives her seat to a bot for good: it keeps the name "Bea".
    bea.clientEnd.close();
    await settle();
    expect(await me.setSeat(1, 'bot', 'medium')).toEqual({ ok: true });
    await sched.flushDue();
    expect(host.room.seats[1]).toMatchObject({ kind: 'bot', name: 'Bea' });
    expect(await me.setBotLevel(1, 'easy')).toEqual({ ok: true });
    expect(host.room.seats[1]).toMatchObject({ kind: 'bot', name: 'Bea', botId: 'easy' });
    expect(host.room.log.at(-1)!.text).toBe('An Easy Bot now plays for Bea.');
    host.dispose();
  });

  it('is refused from anyone but the host, for a level outside the three, and for a seat no bot plays', async () => {
    const { host, me, bea } = await table(3);
    expect(await bea.client.setBotLevel(2, 'easy')).toMatchObject({ ok: false, error: { code: 'NOT_HOST' } });
    for (const id of ['random', 'greedy-classic', 'no-such-bot', '']) {
      expect(await me.setBotLevel(2, id)).toMatchObject({ ok: false, error: { code: 'BAD_BOT' } });
    }
    expect(await me.setBotLevel(0, 'easy')).toMatchObject({ ok: false, error: { code: 'BAD_SEAT' } }); // the host, present
    expect(await me.setBotLevel(1, 'easy')).toMatchObject({ ok: false, error: { code: 'BAD_SEAT' } }); // Bea, present
    expect(await me.setBotLevel(9, 'easy')).toMatchObject({ ok: false, error: { code: 'BAD_SEAT' } });
    expect(host.room.seats.map(s => s.botId)).toEqual([null, null, 'medium']);
    host.dispose();
  });

  it('an away player under the "wait" rule has no bot to choose', async () => {
    const { host, me, bea } = await table(3, { awayPolicy: 'wait' });
    bea.clientEnd.close();
    await settle();
    expect(await me.setBotLevel(1, 'easy')).toMatchObject({ ok: false, error: { code: 'BAD_SEAT' } });
    host.dispose();
  });

  it('also in the lobby and while a resumed game is on hold', async () => {
    const lobby = await newLobby({ settings: { playerCount: 2 } });
    expect(await lobby.me.setSeat(1, 'bot', 'medium')).toEqual({ ok: true });
    expect(await lobby.me.setBotLevel(1, 'easy')).toEqual({ ok: true });
    expect(lobby.host.room.seats[1]).toMatchObject({ kind: 'bot', botId: 'easy', name: 'Easy Bot' });
    expect(lobby.host.room.log).toEqual([]); // the lobby keeps no log

    const { host, sched } = await table(3);
    const saved = host.room;
    host.dispose();
    const h2 = new HostSession({ code: 'AGAIN', hostName: 'Ann', hostToken: 'tok-ann-2-0123456789', room: saved, mode: 'resume', scheduler: sched });
    const ann = new ClientSession(h2.connectLocal(), { name: 'Ann', token: 'tok-ann-2-0123456789' });
    await settle();
    expect(h2.room.hold).toBe(true);
    expect(await ann.setBotLevel(2, 'greedy')).toEqual({ ok: true });
    expect(h2.room.seats[2]).toMatchObject({ botId: 'greedy', name: 'Hard Bot' });
    h2.dispose();
    lobby.host.dispose();
  });
});

describe('changing the level of the bot that plays for a player', () => {
  it('away: chosen during the countdown, kept while the bot plays, changed again; the returning player gets the seat; next time it is Medium again', async () => {
    const { host, me, sched, bea } = await table(3);
    bea.clientEnd.close();
    await settle();
    expect(host.room.seats[1]).toMatchObject({ connected: false, autopilot: false });

    // During the countdown: the bot that will play.
    expect(await me.setBotLevel(1, 'easy')).toEqual({ ok: true });
    expect(host.room.seats[1]).toMatchObject({ kind: 'human', name: 'Bea', autopilot: false, botId: 'easy' });
    expect(host.room.log.at(-1)!.text).toBe('An Easy Bot will play for Bea if they do not return in time.');

    await sched.advance(60_000);
    expect(host.room.seats[1]).toMatchObject({ autopilot: true, botId: 'easy' });

    // While it plays: another level, for as long as the autopilot lasts.
    expect(await me.setBotLevel(1, 'greedy')).toEqual({ ok: true });
    expect(host.room.seats[1]).toMatchObject({ kind: 'human', name: 'Bea', autopilot: true, botId: 'greedy' });
    expect(host.room.log.at(-1)!.text).toBe('A Hard Bot now plays for Bea.');
    const spy = spyLevels();
    const seq = host.room.seq;
    await driveHumans(host, { 0: me }, r => r.log.some(e => e.seq > seq && e.seat === 1), 2000, sched);
    expect(seatsAsked(spy.greedy)).toContain(1);
    expect(seatsAsked(spy.easy)).not.toContain(1);
    expect(seatsAsked(spy.medium)).not.toContain(1);
    vi.restoreAllMocks();

    // Bea comes back: the seat is hers again.
    const back = rejoin(host, bea);
    await settle();
    expect(back.client.seat).toBe(1);
    expect(host.room.seats[1]).toMatchObject({ connected: true, autopilot: false, botId: null });

    // She leaves again: the stand-in starts at the default level.
    back.clientEnd.close();
    await settle();
    await sched.advance(60_000);
    expect(host.room.seats[1]).toMatchObject({ autopilot: true, botId: STAND_IN_BOT });
    host.dispose();
  }, 60_000);

  it('removed by the host: the level of the stand-in can be changed right after', async () => {
    const { host, me, sched, bea } = await table(3);
    expect(await me.kick(1)).toEqual({ ok: true });
    await sched.advance(50);
    expect(bea.client.closedWhy).toBe('kicked');
    expect(host.room.seats[1]).toMatchObject({ autopilot: true, botId: STAND_IN_BOT });
    expect(await me.setBotLevel(1, 'easy')).toEqual({ ok: true });
    expect(host.room.seats[1]).toMatchObject({ autopilot: true, botId: 'easy', name: 'Bea' });
    expect(host.room.log.at(-1)!.text).toBe('An Easy Bot now plays for Bea.');
    host.dispose();
  });

  it('a level chosen during the countdown is kept when the host removes the player', async () => {
    const { host, me, bea } = await table(3);
    bea.clientEnd.close();
    await settle();
    expect(await me.setBotLevel(1, 'greedy')).toEqual({ ok: true });
    expect(await me.kick(1)).toEqual({ ok: true });
    expect(host.room.seats[1]).toMatchObject({ autopilot: true, botId: 'greedy' });
    host.dispose();
  });
});

describe('a change while the bot is about to move', () => {
  it('the move already scheduled is made once, by the new level, and the seat keeps playing', async () => {
    const { host, me, sched, bea } = await table(3, { botSpeed: 'fast', botDelayMs: 300 });
    // Play the people's seats until the bot owes the next decision (its move is then scheduled).
    const people: Record<number, ClientSession> = { 0: me, 1: bea.client };
    for (let n = 0; n < 2000; n++) {
      await settle();
      const r = host.room;
      const g = r.game!;
      if (nextDecider(r.seats, g) === 2) break;
      const seat = nextDecider(r.seats, g)!;
      expect((await people[seat]!.act(greedy(g, seat as PlayerId))).ok).toBe(true);
    }
    expect(nextDecider(host.room.seats, host.room.game!)).toBe(2);
    expect(sched.pending).toBeGreaterThan(0);
    const seq = host.room.seq;

    const spy = spyLevels();
    expect(await me.setBotLevel(2, 'easy')).toEqual({ ok: true });
    expect(host.room.seq).toBe(seq); // the change itself makes no move

    // Step the clock until the bot moves: one move, by the Easy Bot.
    for (let t = 0; t < 5000 && host.room.seq === seq; t += 10) await sched.advance(10);
    expect(host.room.seq).toBe(seq + 1);
    expect(seatsAsked(spy.easy)).toEqual([2]);
    expect(seatsAsked(spy.medium)).toEqual([]);

    // Not stuck: the game carries on past the bot.
    for (let t = 0; t < 60_000 && nextDecider(host.room.seats, host.room.game!) === 2; t += 100) await sched.advance(100);
    expect(nextDecider(host.room.seats, host.room.game!)).not.toBe(2);
    expect(seatsAsked(spy.medium)).toEqual([]);
    host.dispose();
  }, 60_000);
});

describe('saving after a change', () => {
  it('a save link still packs in the compact form and resumes with the changed level', async () => {
    const { host, me, sched } = await table(3);
    expect(await me.setBotLevel(2, 'easy')).toEqual({ ok: true });
    const link = await packLink(toSave(host.room, { savedAt: 1, app: 'test' }, { forLink: true }));
    expect(link.startsWith('v2.')).toBe(true);
    host.dispose();

    const save = await unpackLink(link);
    expect(save.room.seats[2]).toMatchObject({ kind: 'bot', botId: 'easy', name: 'Easy Bot' });
    const h2 = new HostSession({ code: 'AGAIN', hostName: 'Ann', hostToken: 'tok-ann-2-0123456789', room: save.room, mode: 'resume', scheduler: sched });
    expect(h2.room.seats[2]).toMatchObject({ kind: 'bot', botId: 'easy', name: 'Easy Bot' });
    h2.dispose();
  });
});
