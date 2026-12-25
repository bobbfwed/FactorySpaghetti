// Rooms of 5 and 6 seats (RULES_CHANGES.md #64) through the session layer and the in-memory
// connections: a full 6-player game with three people and three bots, bot names, saves and save
// links of 6-player games (and their length), and the host hand-over in a 6-seat room.

import { describe, it, expect } from 'vitest';
import { HostSession } from '../hostSession';
import { ClientSession, promoteToHost } from '../clientSession';
import { chooseSuccessor } from '../seating';
import { SEAT_COLORS, type Room } from '../room';
import { packLink, packSaveFile, parseSaveFile, readSaveFile, serializeSaveFile, toSave, unpackLink, validateSave } from '../save';
import { memoryStore } from '../store';
import { memoryPair } from '../memoryConn';
import { ManualScheduler, driveHumans, join, newLobby, settle } from './helpers';

const LIMIT = 6000;

/** A lobby of `pc` seats: the host Ann (seat 0), people Bea and Cy (seats 1, 2), bots in the rest. */
async function table(pc: 5 | 6, seed: number): Promise<{ host: HostSession; sched: ManualScheduler; clients: Record<number, ClientSession> }> {
  const { host, sched, me } = await newLobby({ randomSeed: (): number => seed, settings: { playerCount: pc, botDelayMs: 0, factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0 } });
  const bea = join(host, 'Bea', 'tok-bea-0123456789').client;
  const cy = join(host, 'Cy', 'tok-cy-01234567890').client;
  await settle();
  expect(bea.seat).toBe(1);
  expect(cy.seat).toBe(2);
  for (let i = 3; i < pc; i++) expect((await me.setSeat(i, 'bot', 'greedy')).ok).toBe(true);
  for (const c of [me, bea, cy]) expect((await c.setReady(true)).ok).toBe(true);
  expect((await me.start()).ok).toBe(true);
  await settle();
  return { host, sched, clients: { 0: me, 1: bea, 2: cy } };
}

describe('a 6-seat room', () => {
  it('one host, two people and three bots play a full game to the end over in-memory connections', async () => {
    const { host, sched, clients } = await table(6, 6006);
    expect(host.room.phase).toBe('playing');
    expect(host.room.game!.playerCount).toBe(6);
    expect(host.room.seats.map(s => s.color)).toEqual(['blue', 'red', 'orange', 'green', 'purple', 'teal']);
    expect(host.room.seats.map(s => s.name)).toEqual(['Ann', 'Bea', 'Cy', 'Hard Bot', 'Hard Bot 2', 'Hard Bot 3']);
    // Every client holds the same room as the host.
    for (const c of Object.values(clients)) expect(c.room?.seats.length).toBe(6);

    await driveHumans(host, clients, r => r.phase === 'finished', 20_000, sched);
    expect(host.room.game!.gameOver).toBe(true);
    expect(host.room.log.some(e => e.text.startsWith('Game over'))).toBe(true);
    await settle();
    for (const c of Object.values(clients)) expect(JSON.stringify(c.room?.game)).toBe(JSON.stringify(host.room.game));

    // The finished 6-player game: its save link stays under 6,000 characters and round-trips.
    const save = toSave(host.room, { savedAt: 1_766_000_000_000, app: '0.2.0' }, { forLink: true });
    const link = await packLink(save);
    // eslint-disable-next-line no-console
    console.log(`6-player end-of-game save link (3 people, 3 Hard Bots, seed 6006): ${link.length} characters, round ${host.room.game!.round}, ${host.room.game!.belts.length} belts`);
    expect(link.startsWith('v2.')).toBe(true);
    expect(link.length).toBeLessThan(LIMIT);
    expect(await unpackLink(link)).toEqual(save);
    host.dispose();
  }, 240_000);

  it('five bots in a room all get different names', async () => {
    const { host, me } = await newLobby({ settings: { playerCount: 6, botDelayMs: 0 } });
    for (let i = 1; i < 6; i++) expect((await me.setSeat(i, 'bot', 'greedy')).ok).toBe(true);
    const names = host.room.seats.slice(1).map(s => s.name);
    expect(names).toEqual(['Hard Bot', 'Hard Bot 2', 'Hard Bot 3', 'Hard Bot 4', 'Hard Bot 5']);
    // Mixed levels too.
    expect((await me.setSeat(2, 'bot', 'easy')).ok).toBe(true);
    expect((await me.setSeat(4, 'bot', 'medium')).ok).toBe(true);
    const all = host.room.seats.map(s => s.name.toLowerCase());
    expect(new Set(all).size).toBe(6);
    host.dispose();
  });

  it('a 5-seat room starts with five players and five colours', async () => {
    const { host, sched, clients } = await table(5, 505);
    expect(host.room.game!.playerCount).toBe(5);
    expect(host.room.seats.map(s => s.color)).toEqual(SEAT_COLORS.slice(0, 5));
    await driveHumans(host, clients, r => (r.game?.round ?? 0) >= 3, 5000, sched);
    expect(host.room.game!.round).toBeGreaterThanOrEqual(3);
    host.dispose();
  }, 120_000);
});

describe('saves of a 6-player game', () => {
  it('a save file and a save link round-trip, mid-game', async () => {
    const { host, sched, clients } = await table(6, 61);
    await driveHumans(host, clients, r => (r.game?.round ?? 0) >= 6 && r.game!.phase === 'actions', 10_000, sched);
    const room = host.room;
    expect(room.game!.belts.length + room.game!.board.filter(p => p.claims.length > 0).length).toBeGreaterThan(6);
    const file = toSave(room, { savedAt: 1, app: '0.2.0' }, { journal: host.journal });
    expect(JSON.stringify(parseSaveFile(serializeSaveFile(file)))).toBe(JSON.stringify(file));
    expect(JSON.stringify(await readSaveFile(await packSaveFile(file)))).toBe(JSON.stringify(file));
    const forLink = toSave(room, { savedAt: 1, app: '0.2.0' }, { forLink: true });
    const link = await packLink(forLink);
    expect(link.startsWith('v2.')).toBe(true);
    expect(JSON.stringify(await unpackLink(link))).toBe(JSON.stringify(forLink));
    // A stored game resumes on another device as a 6-seat room.
    const store = memoryStore();
    const resumed = new HostSession({ code: 'SIXRS', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: validateSave(forLink).room, mode: 'resume', scheduler: new ManualScheduler(), store });
    expect(resumed.room.seats).toHaveLength(6);
    expect(resumed.room.game).toEqual(room.game);
    resumed.dispose();
    host.dispose();
  }, 240_000);

  it('a save with a 7th seat, a colour outside the list or a player count of 7 is refused', () => {
    const { room } = toSave(fakeSix(), { savedAt: 1, app: '0.2.0' });
    const seven = { ...room, seats: [...room.seats, { ...room.seats[0]!, index: 6, color: 'blue' }] };
    expect(() => validateSave({ format: 'factory-spaghetti-save', v: 1, savedAt: 1, app: '0.2.0', rules: 'x', room: seven })).toThrow();
    const pink = { ...room, seats: room.seats.map((s, i) => (i === 5 ? { ...s, color: 'pink' } : s)) };
    expect(() => validateSave({ format: 'factory-spaghetti-save', v: 1, savedAt: 1, app: '0.2.0', rules: 'x', room: pink })).toThrow();
    const count7 = { ...room, settings: { ...room.settings, playerCount: 7 } };
    expect(() => validateSave({ format: 'factory-spaghetti-save', v: 1, savedAt: 1, app: '0.2.0', rules: 'x', room: count7 })).toThrow();
    expect(validateSave({ format: 'factory-spaghetti-save', v: 1, savedAt: 1, app: '0.2.0', rules: 'x', room }).room.seats).toHaveLength(6);
  });
});

/** A 6-seat lobby room (no game), seats 0, 3 and 5 people. */
function fakeSix(): Room {
  const names = ['Ann', 'Bot', 'Bot 2', 'Dee', 'Bot 3', 'Fay'];
  return {
    v: 2, code: 'SIXXX', phase: 'lobby', hold: false, hostSeat: 0,
    seats: names.map((name, i) => ({
      index: i, kind: i === 0 || i === 3 || i === 5 ? 'human' as const : 'bot' as const, name, color: SEAT_COLORS[i]!,
      botId: i === 0 || i === 3 || i === 5 ? null : 'greedy', connected: true, ready: false, awaySince: null, autopilot: false,
    })),
    waiting: [], settings: { playerCount: 6, factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'bot', awayGraceMs: 0, botDelayMs: 0, botSpeed: 'instant', intro: false, stepTimeoutMs: 0, theme: 'printed' },
    game: null, seq: 0, diceRng: 0, recent: [], log: [], lastEvents: [], opDeadline: null, roundEndDeadline: null, chat: [],
  };
}

describe('host hand-over in a 6-seat room', () => {
  it('picks the first connected person after the host, the same on every device', () => {
    const room = fakeSix();
    expect(chooseSuccessor(room)).toBe(3);
    expect(chooseSuccessor({ ...room, seats: room.seats.map(s => (s.index === 3 ? { ...s, connected: false } : s)) })).toBe(5);
    expect(chooseSuccessor({ ...room, hostSeat: 5 })).toBe(0);
  });

  it('during a game: the host leaves, the successor in seat 2 takes over and play goes on', async () => {
    const { host, sched, clients } = await table(6, 62);
    await driveHumans(host, clients, r => (r.game?.round ?? 0) >= 2, 5000, sched);
    // Ann hands her seat to a bot before she goes, so nobody waits for her.
    expect((await clients[0]!.setAutopilot(0, true)).ok).toBe(true);
    await settle();
    const room = clients[2]!.room!;
    // Ann (the host, seat 0) leaves: Bea (seat 1) is the first connected person after her.
    const without = { ...room, seats: room.seats.map(s => (s.index === 0 ? { ...s, connected: false } : s)) };
    expect(chooseSuccessor(without)).toBe(1);
    host.dispose();
    await settle();
    const bea = clients[1]!;
    const next = promoteToHost(bea.room!, 1, { hostToken: 'tok-bea-0123456789', scheduler: sched, journal: bea.journal });
    expect(next.room.seats).toHaveLength(6);
    expect(next.room.game).toEqual(room.game);
    bea.reattach(next.connectLocal());
    const cy = clients[2]!;
    const [hostEnd, clientEnd] = memoryPair();
    next.accept(hostEnd);
    cy.reattach(clientEnd);
    await settle();
    expect(cy.seat).toBe(2);
    expect(next.room.seats.filter(s => s.kind === 'human' && s.connected).map(s => s.index)).toEqual([1, 2]);
    const seq = next.room.seq;
    await driveHumans(next, { 1: bea, 2: cy }, r => r.seq >= seq + 40 || r.phase === 'finished', 5000, sched);
    expect(next.room.seq).toBeGreaterThan(seq);
    next.dispose();
  }, 240_000);
});
