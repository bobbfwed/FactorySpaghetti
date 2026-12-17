// The introduction before the first move (the host's lobby setting "Start with the introduction"):
// at Start the people at the table watch it, and the game (bots and timers included) waits until
// all of them have finished or skipped it (Room.introWait). Through the in-memory transport.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGame, legalActions } from '../../engine';
import { HostSession, INTRO_DONE_TEXT, INTRO_PENDING_TEXT } from '../hostSession';
import { ClientSession, promoteToHost } from '../clientSession';
import type { Room, RoomSettings } from '../room';
import { activeSeat, introPending } from '../room';
import { normalizeSettings } from '../pacing';
import { PROTOCOL, parseClientMsg } from '../protocol';
import { acceptHostRoom, packLink, parseSaveFile, readSaveFile, toSave, unpackLink, validateSave } from '../save';
import { memoryStore, saveKey } from '../store';
import { memoryPair } from '../memoryConn';
import type { Joined, Lobby } from './helpers';
import { ManualScheduler, findState, join, newLobby, playingRoom, rejoin, settle, withTodaysPool } from './helpers';

/** The first seed (from `from`) whose 4-player game opens with a claim by one of `seats`. */
function seedOpenedBy(seats: readonly number[], playerCount: 2 | 3 | 4 = 4, from = 1): number {
  for (let s = from; s < from + 2000; s++) {
    const first = activeSeat(createGame(s, playerCount));
    if (first !== null && seats.includes(first)) return s;
  }
  throw new Error('no such seed');
}

const BOT_FIRST = seedOpenedBy([2, 3]);
const ANN = 'tok-ann-0123456789';

interface Table extends Lobby { guests: Joined[] }

/**
 * Ann hosts (seat 0) and the named guests take the next seats; the other seats are Medium Bots.
 * Real timers and the away rule "a bot takes over"; bots at Normal speed unless the settings say
 * otherwise. Everyone is ready and Ann starts.
 */
async function table(o: { intro: boolean; guests?: string[]; playerCount?: 2 | 3 | 4; seed?: number; settings?: Partial<RoomSettings>; store?: ReturnType<typeof memoryStore> }): Promise<Table> {
  const playerCount = o.playerCount ?? 4;
  const lobby = await newLobby({
    settings: { playerCount, awayPolicy: 'bot', awayGraceMs: 60_000, ...o.settings, intro: o.intro },
    randomSeed: () => o.seed ?? BOT_FIRST,
    ...(o.store ? { store: o.store } : {}),
  });
  const guests = (o.guests ?? []).map(name => join(lobby.host, name, `tok-${name.toLowerCase()}-0123456789`));
  await settle();
  for (let i = 1 + guests.length; i < playerCount; i++) expect(await lobby.me.setSeat(i, 'bot', 'medium')).toEqual({ ok: true });
  await lobby.me.setReady(true);
  for (const g of guests) expect(await g.client.setReady(true)).toEqual({ ok: true });
  expect(await lobby.me.start()).toEqual({ ok: true });
  await settle();
  return { ...lobby, guests };
}

/**
 * Nothing of any kind (a bot move, an operate or round-end limit, an away countdown) waits on the
 * host's clock. (The deadlines in the room cannot show this at move 0, where none would run anyway:
 * the tests with a game held in the actions step and the round end, below, check those.)
 */
function nothingArmed(l: Lobby): void {
  expect(l.sched.pending).toBe(0);
}

const logged = (room: Room, text: string): number => room.log.filter(e => e.text === text).length;

describe('the setting "Start with the introduction"', () => {
  it('is off by default; with it off, Start is exactly as before and the bots move', async () => {
    const l = await table({ intro: false, guests: ['Bea'] });
    expect(l.host.room.settings.intro).toBe(false);
    expect(l.host.room.introWait).toBeUndefined();
    expect('introWait' in l.host.room).toBe(false);
    expect(l.host.room.seq).toBe(0);
    await l.sched.advance(5000);
    expect(l.host.room.seq).toBeGreaterThan(0); // the bot that opens the game has moved
    expect(logged(l.host.room, INTRO_DONE_TEXT)).toBe(0);
  });

  it('is the host\'s, in the lobby only; a value that is not true or false is refused', async () => {
    const lobby = await newLobby({ settings: { playerCount: 2 } });
    const bea = join(lobby.host, 'Bea', 'tok-bea-0123456789');
    await settle();
    expect(await bea.client.configure({ intro: true })).toMatchObject({ ok: false, error: { code: 'NOT_HOST' } });
    expect(lobby.host.room.settings.intro).toBe(false);
    expect(await lobby.me.configure({ intro: 'yes' as unknown as boolean })).toMatchObject({ ok: false, error: { code: 'BAD_SETTINGS' } });
    expect(await lobby.me.configure({ intro: true })).toEqual({ ok: true });
    await settle();
    expect(lobby.host.room.settings.intro).toBe(true);
    expect(bea.client.room!.settings.intro).toBe(true);
    // Not a change to the game itself: Bea stays ready.
    expect(await bea.client.setReady(true)).toEqual({ ok: true });
    expect(await lobby.me.configure({ intro: false })).toEqual({ ok: true });
    expect(lobby.host.room.seats[1]!.ready).toBe(true);
    expect(await lobby.me.configure({ intro: true })).toEqual({ ok: true });

    await lobby.me.setReady(true);
    expect(await lobby.me.start()).toEqual({ ok: true });
    // Nobody can change it once the game has started (not even the host).
    expect(await lobby.me.configure({ intro: false })).toMatchObject({ ok: false, error: { code: 'NOT_IN_LOBBY' } });
    expect(await bea.client.configure({ intro: false })).toMatchObject({ ok: false, error: { code: 'NOT_HOST' } });
    expect(lobby.host.room.settings.intro).toBe(true);
    // The bot speed still may (also while the game waits for the introduction).
    expect(introPending(lobby.host.room)).toBe(true);
    expect(await lobby.me.configure({ botSpeed: 'fast' })).toEqual({ ok: true });
    expect(lobby.host.room.settings.botSpeed).toBe('fast');
  });

  it('the two new messages are understood; the protocol version went up', () => {
    expect(PROTOCOL).toBeGreaterThanOrEqual(4); // 4 brought the introduction (5: six players)
    expect(parseClientMsg({ t: 'introDone' })).toEqual({ t: 'introDone' });
    expect(parseClientMsg({ t: 'introSkipAll', id: 'x' })).toEqual({ t: 'introSkipAll', id: 'x' });
    expect(parseClientMsg({ t: 'introDone', id: 5 })).toBeNull();
  });
});

describe('two people and two bots, with the introduction', () => {
  it('waits for both people: no move, no bot, no timer; then the game begins and the bot moves', async () => {
    const l = await table({ intro: true, guests: ['Bea'] });
    const { host, me, sched } = l;
    const bea = l.guests[0]!.client;
    expect(host.room.introWait).toEqual([0, 1]);
    expect(host.room.seq).toBe(0);
    expect(bea.room!.introWait).toEqual([0, 1]); // everyone's copy of the room says so
    expect(me.room!.introWait).toEqual([0, 1]);
    const opening = JSON.stringify(host.room.game);
    const dice = host.room.diceRng;
    const journal = host.journal!.moves.length;

    // A move is refused with the plain reason; nothing changes.
    const g = host.room.game!;
    const move = legalActions(g, activeSeat(g)!)[0]!;
    expect(await me.act(move)).toEqual({ ok: false, error: { code: 'INTRO_PENDING', message: INTRO_PENDING_TEXT } });
    expect(await bea.act(move)).toMatchObject({ ok: false, error: { code: 'INTRO_PENDING' } });
    expect(host.room.seq).toBe(0);

    // However long the clock runs: no bot moves and no deadline is armed.
    nothingArmed(l);
    await sched.advance(15 * 60_000);
    expect(host.room.seq).toBe(0);
    expect(JSON.stringify(host.room.game)).toBe(opening);
    nothingArmed(l);

    // Chat still works while everyone watches.
    expect(bea.sendChat('Watching it now')).toBe('sent');
    await settle();
    expect(host.room.chat.map(c => c.text)).toEqual(['Watching it now']);

    // Ann finishes first: Bea still watches.
    expect(await me.introDone()).toEqual({ ok: true });
    expect(host.room.introWait).toEqual([1]);
    expect(logged(host.room, INTRO_DONE_TEXT)).toBe(0);
    await sched.advance(60_000);
    expect(host.room.seq).toBe(0);
    nothingArmed(l);

    // Bea finishes: the field is gone, one table-wide line says so, and the bot whose turn it is moves.
    // Its paced move is armed at once now (Normal speed), and was not one step before.
    expect(sched.pending).toBe(0);
    expect(await bea.introDone()).toEqual({ ok: true });
    await settle();
    expect(sched.pending).toBe(1);
    expect(host.room.seq).toBe(0);
    expect('introWait' in host.room).toBe(false);
    expect(bea.room!.introWait).toBeUndefined();
    expect(logged(host.room, INTRO_DONE_TEXT)).toBe(1);
    expect(host.room.log.find(e => e.text === INTRO_DONE_TEXT)).toEqual({ seq: 0, seat: null, text: INTRO_DONE_TEXT });
    // Not a move: the game, the dice and the journal are as they were at Start.
    expect(JSON.stringify(host.room.game)).toBe(opening);
    expect(host.room.diceRng).toBe(dice);
    expect(host.journal!.moves.length).toBe(journal);
    await sched.advance(5000);
    expect(host.room.seq).toBeGreaterThan(0);
    expect(logged(host.room, INTRO_DONE_TEXT)).toBe(1);
  });

  it('a second introDone, or one when nothing waits, changes nothing and is answered', async () => {
    const l = await table({ intro: true, guests: ['Bea'] });
    const bea = l.guests[0]!.client;
    expect(await bea.introDone()).toEqual({ ok: true });
    const before = JSON.stringify(l.host.room);
    expect(await bea.introDone()).toEqual({ ok: true });
    expect(JSON.stringify(l.host.room)).toBe(before);
    expect(await l.me.introDone()).toEqual({ ok: true });
    const after = JSON.stringify(l.host.room);
    expect(await l.me.introDone()).toEqual({ ok: true });
    expect(await bea.introDone()).toEqual({ ok: true });
    expect(JSON.stringify(l.host.room)).toBe(after);
    expect(logged(l.host.room, INTRO_DONE_TEXT)).toBe(1);
  });

  it('the host may start the game for everyone; a guest may not', async () => {
    const l = await table({ intro: true, guests: ['Bea'] });
    const bea = l.guests[0]!.client;
    expect(await bea.introSkipAll()).toMatchObject({ ok: false, error: { code: 'NOT_HOST' } });
    expect(l.host.room.introWait).toEqual([0, 1]);
    expect(await l.me.introSkipAll()).toEqual({ ok: true });
    expect('introWait' in l.host.room).toBe(false);
    expect(logged(l.host.room, INTRO_DONE_TEXT)).toBe(1);
    await l.sched.advance(5000);
    expect(l.host.room.seq).toBeGreaterThan(0);
    // Again, when nothing waits: accepted, nothing changes.
    const seq = l.host.room.seq;
    expect(await l.me.introSkipAll()).toEqual({ ok: true });
    expect(logged(l.host.room, INTRO_DONE_TEXT)).toBe(1);
    expect(l.host.room.seq).toBe(seq);
  });
});

describe('people leaving the wait', () => {
  it('a person who disconnects stops waiting; the last one leaving ends the wait; coming back does not restart it', async () => {
    const l = await table({ intro: true, guests: ['Bea', 'Cy'] });
    const [bea, cy] = l.guests as [Joined, Joined];
    expect(l.host.room.introWait).toEqual([0, 1, 2]);

    // Cy drops while the others still watch: out of the list, no away countdown yet.
    cy.clientEnd.close();
    await settle();
    expect(l.host.room.introWait).toEqual([0, 1]);
    expect(l.host.room.seats[2]).toMatchObject({ connected: false, autopilot: false });
    nothingArmed(l);
    await l.sched.advance(10 * 60_000); // far past the grace period: no bot takes Cy's seat during the wait
    expect(l.host.room.seats[2]!.autopilot).toBe(false);
    expect(l.host.room.seq).toBe(0);

    // Ann finishes; Bea, the last one watching, drops: the wait ends.
    expect(await l.me.introDone()).toEqual({ ok: true });
    bea.clientEnd.close();
    await settle();
    expect('introWait' in l.host.room).toBe(false);
    const texts = l.host.room.log.map(e => e.text);
    expect(texts.indexOf('Bea left the table.')).toBeLessThan(texts.indexOf(INTRO_DONE_TEXT));
    expect(logged(l.host.room, INTRO_DONE_TEXT)).toBe(1);
    // The away countdowns start now, from the end of the wait.
    const ended = l.sched.now();
    expect(l.host.room.seats[1]!.awaySince).toBe(ended);
    expect(l.host.room.seats[2]!.awaySince).toBe(ended);

    // Bea comes back: her seat, and no new wait.
    const back = rejoin(l.host, bea);
    await settle();
    expect(back.client.seat).toBe(1);
    expect(l.host.room.introWait).toBeUndefined();
    expect(back.client.room!.introWait).toBeUndefined();
    // Cy stays away: after the grace period a bot plays her seat.
    await l.sched.advance(60_000);
    expect(l.host.room.seats[2]!.autopilot).toBe(true);
  });

  it('a person the host removes, or whose seat a bot takes over, stops waiting', async () => {
    const l = await table({ intro: true, guests: ['Bea', 'Cy'] });
    expect(await l.me.kick(2)).toEqual({ ok: true });
    expect(l.host.room.introWait).toEqual([0, 1]);
    expect(await l.me.setAutopilot(1, true)).toEqual({ ok: true });
    expect(l.host.room.introWait).toEqual([0]);
    expect(await l.me.introDone()).toEqual({ ok: true });
    expect('introWait' in l.host.room).toBe(false);
    expect(logged(l.host.room, INTRO_DONE_TEXT)).toBe(1);
  });

  it('only connected people who play their own seat are asked to watch', async () => {
    const lobby = await newLobby({ settings: { playerCount: 3, intro: true }, randomSeed: () => BOT_FIRST });
    const bea = join(lobby.host, 'Bea', 'tok-bea-0123456789');
    await settle();
    expect(await lobby.me.setSeat(2, 'bot', 'medium')).toEqual({ ok: true });
    expect(await lobby.me.setAutopilot(1, true)).toEqual({ ok: true }); // a bot plays for Bea from the start
    await lobby.me.setReady(true);
    await bea.client.setReady(true);
    expect(await lobby.me.start()).toEqual({ ok: true });
    expect(lobby.host.room.introWait).toEqual([0]);
  });
});

describe('a solo game (one person and bots)', () => {
  async function solo(settings: Partial<RoomSettings>): Promise<Lobby> {
    const lobby = await newLobby({ settings: { playerCount: 4, ...settings }, randomSeed: () => BOT_FIRST });
    for (let i = 1; i < 4; i++) expect(await lobby.me.setSeat(i, 'bot', 'medium')).toEqual({ ok: true });
    expect(await lobby.me.start()).toEqual({ ok: true });
    await settle();
    return lobby;
  }

  for (const botSpeed of ['normal', 'instant'] as const) {
    it(`waits for the person, then the bots move (bot speed ${botSpeed})`, async () => {
      const l = await solo({ intro: true, botSpeed });
      expect(l.host.room.introWait).toEqual([0]);
      await l.sched.flushDue();
      await l.sched.advance(10 * 60_000);
      expect(l.host.room.seq).toBe(0);
      nothingArmed(l);
      expect(await l.me.introDone()).toEqual({ ok: true });
      await l.sched.flushDue();
      if (botSpeed === 'instant') expect(l.host.room.seq).toBeGreaterThan(0); // at once
      await l.sched.advance(5000);
      expect(l.host.room.seq).toBeGreaterThan(0);
      expect(logged(l.host.room, INTRO_DONE_TEXT)).toBe(1);
    });
  }

  it('without the setting, instant bots move at Start as before', async () => {
    const l = await solo({ botSpeed: 'instant' });
    await l.sched.flushDue();
    expect(l.host.room.introWait).toBeUndefined();
    expect(l.host.room.seq).toBeGreaterThan(0);
  });
});

describe('saves never carry the introduction', () => {
  it('a save taken during the wait has neither the wait nor the setting, and resumes without waiting', async () => {
    const store = memoryStore();
    const l = await table({ intro: true, guests: ['Bea'], store });
    expect(introPending(l.host.room)).toBe(true);
    const save = toSave(l.host.room, { savedAt: 5, app: 'test' });
    expect('introWait' in save.room).toBe(false);
    expect('intro' in save.room.settings).toBe(false);
    // As a file, a link (still the compact form) and the device's own save.
    expect('introWait' in validateSave(JSON.parse(JSON.stringify(save))).room).toBe(false);
    const link = await packLink(toSave(l.host.room, { savedAt: 5, app: 'test' }, { forLink: true }));
    expect(link.startsWith('v2.')).toBe(true);
    const fromLink = await unpackLink(link);
    expect(fromLink.room.introWait).toBeUndefined();
    const device = parseSaveFile(store.get(saveKey(l.host.room.code))!);
    expect(device.room.introWait).toBeUndefined();
    expect('intro' in device.room.settings).toBe(false);

    // Resumed: on hold until the host continues, never waiting for the introduction.
    for (const s of [save, fromLink, device]) {
      const h2 = new HostSession({ code: 'AGAIN', hostName: 'Ann', hostToken: ANN, room: s.room, mode: 'resume' });
      expect(h2.room.introWait).toBeUndefined();
      expect(h2.room.settings.intro).toBe(false);
      expect(h2.room.hold).toBe(true);
      h2.dispose();
    }
  });

  it('a room handed to a resuming host with the wait still in it loses it (the resume rule wins)', async () => {
    const l = await table({ intro: true, guests: ['Bea'] });
    const h2 = new HostSession({ code: 'AGAIN', hostName: 'Ann', hostToken: ANN, room: l.host.room, mode: 'resume' });
    expect(h2.room.introWait).toBeUndefined();
    expect(h2.room.settings.intro).toBe(false);
    h2.dispose();
  });

  it('a wait or a setting written into a save by hand is dropped when it loads', async () => {
    const l = await table({ intro: true, guests: ['Bea'] });
    const save = toSave(l.host.room, { savedAt: 5, app: 'test' });
    const forged = JSON.parse(JSON.stringify(save)) as { room: Record<string, unknown> & { settings: Record<string, unknown> } };
    forged.room.introWait = [0, 1];
    forged.room.settings.intro = true;
    const loaded = validateSave(forged);
    expect('introWait' in loaded.room).toBe(false);
    expect('intro' in loaded.room.settings).toBe(false);
  });

  it('a save without the setting (the 0.1.5 file, its version taken out: 0.1.14 and older are refused) loads, and its game has the setting off', async () => {
    // Its 2-player game cut to today's stacks (#67), which hold fewer pieces than those of 0.1.5.
    const text = withTodaysPool(readFileSync(new URL('./fixtures/save-0.1.5.fsgame', import.meta.url), 'utf8').replace('"app":"0.1.5+abcdef0"', '"app":"dev"'));
    const save = await readSaveFile(text);
    expect(save.room.introWait).toBeUndefined();
    expect(normalizeSettings(save.room.settings).intro).toBe(false);
    const seat = save.room.seats.find(s => s.kind === 'human')!;
    const h = new HostSession({ code: 'OLDER', hostName: seat.name, hostToken: ANN, room: save.room, mode: 'resume', hostSeat: seat.index });
    expect(h.room.settings.intro).toBe(false);
    expect(h.room.introWait).toBeUndefined();
    h.dispose();
  });
});

describe('the room as the guests receive it', () => {
  it('keeps a well-formed wait (in seat order) and drops one that is not', async () => {
    const l = await table({ intro: true, guests: ['Bea'] });
    const room = JSON.parse(JSON.stringify(l.host.room)) as Room;
    expect(acceptHostRoom(room)!.introWait).toEqual([0, 1]);
    expect(acceptHostRoom({ ...room, introWait: [1, 0] })!.introWait).toEqual([0, 1]);
    for (const bad of [[], [7], [1, 1], ['1'], 'x', null, [0, 1, 2, 3, 0]]) {
      const got = acceptHostRoom({ ...room, introWait: bad as unknown as number[] });
      expect(got, JSON.stringify(bad)).not.toBeNull();
      expect('introWait' in got!, JSON.stringify(bad)).toBe(false);
    }
    // Only a game being played waits.
    const lobby = acceptHostRoom({ ...room, phase: 'lobby', game: null, introWait: [0] });
    expect(lobby && 'introWait' in lobby).toBe(false);
    // A setting that is not true or false is not kept.
    const odd = acceptHostRoom({ ...room, settings: { ...room.settings, intro: 'yes' as unknown as boolean } });
    expect('intro' in odd!.settings).toBe(false);
  });
});

describe('a host hand-over during the wait', () => {
  it('keeps the wait for the players who come back; the old host stops waiting; nothing moves until it ends', async () => {
    // The bot in seat 3 or Ann (whose seat a bot takes) opens the game.
    const l = await table({ intro: true, guests: ['Bea', 'Cy'], settings: { awayGraceMs: 30_000 }, seed: seedOpenedBy([0, 3]) });
    const { host, sched } = l;
    const [bea, cy] = l.guests as [Joined, Joined];
    expect(await bea.client.introDone()).toEqual({ ok: true });
    await settle();
    expect(cy.client.room!.introWait).toEqual([0, 2]);

    // Ann (the host) disappears; Bea takes over from her copy of the room.
    host.dispose();
    await settle();
    const newHost = promoteToHost(bea.client.room!, 1, { hostToken: 'tok-bea-0123456789', scheduler: sched });
    expect(newHost.room.introWait).toEqual([2]); // Ann, who left, no longer counts
    bea.client.reattach(newHost.connectLocal());
    const [hostEnd, clientEnd] = memoryPair();
    newHost.accept(hostEnd);
    cy.client.reattach(clientEnd);
    await settle();
    expect(cy.client.seat).toBe(2);
    expect(cy.client.room!.introWait).toEqual([2]);

    // The new host holds everything back as the old one did, Ann's away countdown included.
    expect(newHost.room.opDeadline).toBeNull();
    expect(newHost.room.roundEndDeadline).toBeNull();
    expect(sched.pending).toBe(0);
    await sched.advance(10 * 60_000);
    expect(newHost.room.seq).toBe(0);
    expect(newHost.room.seats[0]!.autopilot).toBe(false);
    const g = newHost.room.game!;
    expect(await cy.client.act(legalActions(g, activeSeat(g)!)[0]!)).toMatchObject({ ok: false, error: { code: 'INTRO_PENDING' } });

    // Cy finishes: the game begins on the new host; Ann's seat goes to a bot after the grace period.
    expect(await cy.client.introDone()).toEqual({ ok: true });
    await settle();
    expect('introWait' in newHost.room).toBe(false);
    expect(logged(newHost.room, INTRO_DONE_TEXT)).toBe(1);
    await sched.advance(30_000);
    expect(newHost.room.seats[0]).toMatchObject({ connected: false, autopilot: true });
    expect(newHost.room.seq).toBeGreaterThan(0);
    newHost.dispose();
  });

  it('a new host whose only waiting seat was the old host\'s starts the game', async () => {
    const l = await table({ intro: true, guests: ['Bea'] });
    const bea = l.guests[0]!;
    expect(await bea.client.introDone()).toEqual({ ok: true });
    await settle();
    l.host.dispose();
    await settle();
    const newHost = promoteToHost(bea.client.room!, 1, { hostToken: 'tok-bea-0123456789', scheduler: l.sched });
    expect('introWait' in newHost.room).toBe(false);
    expect(logged(newHost.room, INTRO_DONE_TEXT)).toBe(1);
    bea.client.reattach(newHost.connectLocal());
    await l.sched.advance(5000);
    expect(newHost.room.seq).toBeGreaterThan(0);
    newHost.dispose();
  });
});

describe('a listed player who does not come back to the new host', () => {
  /** Ann, Bea, Cy and a bot; Ann (the host) disappears during the wait and Bea takes over. Cy is not reconnected yet. */
  async function handedOver(settings: Partial<RoomSettings> = {}, beaDone = false): Promise<{ l: Table; newHost: HostSession; cy: Joined }> {
    const l = await table({ intro: true, guests: ['Bea', 'Cy'], settings: { awayGraceMs: 30_000, ...settings }, seed: seedOpenedBy([3]) });
    const [bea, cy] = l.guests as [Joined, Joined];
    if (beaDone) expect(await bea.client.introDone()).toEqual({ ok: true });
    await settle();
    l.host.dispose();
    await settle();
    const newHost = promoteToHost(bea.client.room!, 1, { hostToken: 'tok-bea-0123456789', scheduler: l.sched });
    bea.client.reattach(newHost.connectLocal());
    await settle();
    return { l, newHost, cy };
  }

  it('leaves the list when the away grace time ends; the wait goes on for the others', async () => {
    const { l, newHost } = await handedOver();
    expect(newHost.room.introWait).toEqual([1, 2]);
    expect(l.sched.pending).toBe(1); // only Cy's grace time; no away takeover, no bot, no other timer
    await l.sched.advance(29_999);
    expect(newHost.room.introWait).toEqual([1, 2]);
    await l.sched.advance(1);
    expect(newHost.room.introWait).toEqual([1]);
    expect(newHost.room.seats[2]).toMatchObject({ connected: false, autopilot: false });
    expect(l.sched.pending).toBe(0);
    expect(logged(newHost.room, INTRO_DONE_TEXT)).toBe(0);
    expect(newHost.room.seq).toBe(0);
    newHost.dispose();
  });

  it('ends the wait when it was the last one listed, and the game begins', async () => {
    const { l, newHost } = await handedOver({}, true);
    expect(newHost.room.introWait).toEqual([2]);
    await l.sched.advance(30_000);
    expect('introWait' in newHost.room).toBe(false);
    expect(logged(newHost.room, INTRO_DONE_TEXT)).toBe(1);
    // From now on Cy is an ordinary away player: her countdown starts at the end of the wait.
    expect(newHost.room.seats[2]!.awaySince).toBe(l.sched.now());
    await l.sched.advance(5000);
    expect(newHost.room.seq).toBeGreaterThan(0); // the bot in seat 3 opens the game
    newHost.dispose();
  });

  it('under the away rule "wait" too, after the same grace time', async () => {
    const { l, newHost } = await handedOver({ awayPolicy: 'wait', awayGraceMs: 10_000 }, true);
    await l.sched.advance(9_999);
    expect(newHost.room.introWait).toEqual([2]);
    await l.sched.advance(1);
    expect(newHost.room.introWait).toBeUndefined();
    newHost.dispose();
  });

  it('a player who comes back in time stays listed until they finish', async () => {
    const { l, newHost, cy } = await handedOver();
    await l.sched.advance(29_000);
    const [hostEnd, clientEnd] = memoryPair();
    newHost.accept(hostEnd);
    cy.client.reattach(clientEnd);
    await settle();
    expect(cy.client.seat).toBe(2);
    expect(l.sched.pending).toBe(0); // her grace time was cleared
    await l.sched.advance(10 * 60_000);
    expect(newHost.room.introWait).toEqual([1, 2]);
    expect(await cy.client.introDone()).toEqual({ ok: true });
    expect(newHost.room.introWait).toEqual([1]);
    newHost.dispose();
  });

  it('the grace time ends with the wait, and with the host', async () => {
    const first = await handedOver();
    expect(first.l.sched.pending).toBe(1);
    // Bea, the new host, starts the game for everyone.
    expect(await first.l.guests[0]!.client.introSkipAll()).toEqual({ ok: true });
    expect(first.newHost.room.introWait).toBeUndefined();
    // Cy and Ann are ordinary away players now (a bot after the grace time); the wait's own timer is
    // gone, so nothing takes Cy "out of the list" again or ends the wait a second time.
    await first.l.sched.advance(30_000);
    expect(logged(first.newHost.room, INTRO_DONE_TEXT)).toBe(1);
    expect(first.newHost.room.seats[2]).toMatchObject({ connected: false, autopilot: true });
    expect(first.newHost.room.seats[0]).toMatchObject({ connected: false, autopilot: true });
    first.newHost.dispose();

    const second = await handedOver();
    expect(second.l.sched.pending).toBe(1);
    second.newHost.dispose();
    expect(second.l.sched.pending).toBe(0);
  });
});

describe('seats and connections during the wait', () => {
  it('a waiting visitor seated by name, or one the host seats, is not added to the list', async () => {
    const l = await table({ intro: true, guests: ['Bea', 'Cy'] });
    const [bea, cy] = l.guests as [Joined, Joined];
    // Cy leaves: her seat is away, so newcomers may wait for a seat.
    cy.clientEnd.close();
    await settle();
    expect(l.host.room.introWait).toEqual([0, 1]);
    // A second device of Bea's while Bea is still here waits; so does Zed.
    const phone = join(l.host, 'Bea', 'tok-bea-phone-0123456789');
    const zed = join(l.host, 'Zed', 'tok-zed-0123456789');
    await settle();
    expect(l.host.room.waiting.map(w => w.name)).toEqual(['Bea 2', 'Zed']);
    // Bea's first device drops: she leaves the list, and her phone takes the seat at once by name.
    bea.clientEnd.close();
    await settle();
    expect(phone.client.seat).toBe(1);
    expect(l.host.room.introWait).toEqual([0]);
    // The host seats Zed in Cy's seat: not listed either.
    expect(await l.me.assign(l.host.room.waiting.find(w => w.name === 'Zed')!.id, 2)).toEqual({ ok: true });
    await settle();
    expect(zed.client.seat).toBe(2);
    expect(l.host.room.introWait).toEqual([0]);
  });

  it('the host\'s own connection closing takes the host\'s seat out of the list', async () => {
    const l = await table({ intro: true, guests: ['Bea'] });
    const bea = l.guests[0]!.client;
    l.me.dispose(); // the host's local client goes away (the host session stays)
    await settle();
    expect(l.host.room.seats[0]!.connected).toBe(false);
    expect(l.host.room.introWait).toEqual([1]);
    expect(l.host.room.log.map(e => e.text)).toContain('Ann left the table.');
    nothingArmed(l); // Ann's away countdown waits for the end of the wait
    expect(await bea.introDone()).toEqual({ ok: true });
    expect('introWait' in l.host.room).toBe(false);
    expect(l.sched.pending).toBeGreaterThan(0); // now Ann's countdown (and the bot) run
    // Ann comes back on a new local connection: her seat, no new wait.
    const again = new ClientSession(l.host.connectLocal(), { name: 'Ann', token: ANN });
    await settle();
    expect(again.seat).toBe(0);
    expect(l.host.room.introWait).toBeUndefined();
  });
});

describe('deadlines held back by the wait, and armed the moment it ends', () => {
  /**
   * A game of Ann and Bea held for the introduction at a given position (as a new host receives it
   * from a client's copy of the room); Ann hosts, Bea reconnects by name.
   */
  async function heldAt(game: ReturnType<typeof findState>): Promise<{ host: HostSession; sched: ManualScheduler; ann: ClientSession; bea: Joined }> {
    const room: Room = { ...playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0), introWait: [0, 1] };
    const sched = new ManualScheduler();
    const host = promoteToHost(room, 0, { hostToken: ANN, scheduler: sched });
    const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: ANN });
    const bea = join(host, 'Bea', 'tok-bea-0123456789');
    await settle();
    expect(bea.client.seat).toBe(1);
    expect(host.room.introWait).toEqual([0, 1]);
    return { host, sched, ann, bea };
  }

  it('the operate-or-skip limit of a choice owed on someone else\'s turn', async () => {
    const g = findState(2, s => s.phase === 'actions' && s.pendingFactoryOps.some(e => e.ownerId !== activeSeat(s)));
    const { host, sched, ann, bea } = await heldAt(g);
    const ms = host.room.settings.factoryOpTimeoutMs;
    expect(ms).toBeGreaterThan(0);
    expect(await ann.introDone()).toEqual({ ok: true });
    await sched.advance(10 * 60_000);
    expect(host.room.opDeadline).toBeNull(); // one step before the end of the wait
    expect(sched.pending).toBe(0);
    expect(await bea.client.introDone()).toEqual({ ok: true });
    expect(host.room.opDeadline).toBe(sched.now() + ms);
    expect(sched.pending).toBe(1);
    host.dispose();
  });

  it('the time limit of a round-end turn', async () => {
    const g = findState(2, s => s.phase === 'roundEnd');
    const { host, sched, ann, bea } = await heldAt(g);
    expect(await ann.introDone()).toEqual({ ok: true });
    await sched.advance(10 * 60_000);
    expect(host.room.roundEndDeadline).toBeNull();
    expect(sched.pending).toBe(0);
    expect(await bea.client.introDone()).toEqual({ ok: true });
    expect(host.room.roundEndDeadline).toBe(sched.now() + host.room.settings.roundEndTimeoutMs);
    expect(sched.pending).toBeGreaterThan(0);
    host.dispose();
  });
});
