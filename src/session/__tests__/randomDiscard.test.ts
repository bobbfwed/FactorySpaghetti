// A card discarded at random over the hand limit (RULES_CHANGES.md #62), when a person's time runs
// out or their seat is on autopilot, is drawn from a seeded stream of its own (the game's seed, the
// move counter and the seat), never from the dice stream: the dice of a game stay those its seed
// gives, a replay of such a game checks out, and the same position gives the same card on any host,
// after a save and after a host change.

import { describe, expect, it } from 'vitest';
import type { CardType } from '../../engine/config';
import type { GameState, Player, PlayerId } from '../../engine/state';
import { playersOverHandLimit } from '../../engine';
import { tableBot as hoarder } from '../../bots/greedyBot';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import { activeSeat } from '../room';
import type { Room } from '../room';
import { diceRngFromSeed, rollDice } from '../dice';
import { discardRng, randomDiscard } from '../discard';
import { makeReplay, verifyReplay } from '../replay';
import { parseSaveFile, serializeSaveFile, toSave } from '../save';
import { seatsMayAct } from '../roundEndSeats';
import { ManualScheduler, findState, join, playingRoom, settle } from './helpers';

const LIMIT = 40_000;

/** A 2-player game from `seed` started in a lobby: Ann (the host) and a Hard Bot. */
async function lobbyGame(seed: number, autopilot: boolean): Promise<{ host: HostSession; me: ClientSession; sched: ManualScheduler }> {
  const sched = new ManualScheduler();
  const host = new HostSession({ code: 'DISCR', hostName: 'Ann', hostToken: 'tok-ann-0123456789', scheduler: sched, randomSeed: (): number => seed });
  const me = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
  await settle();
  expect((await me.configure({ playerCount: 2, botDelayMs: 0, roundEndTimeoutMs: LIMIT })).ok).toBe(true);
  expect((await me.setSeat(1, 'bot', 'greedy')).ok).toBe(true);
  if (autopilot) expect((await me.setAutopilot(0, true)).ok).toBe(true);
  expect((await me.setReady(true)).ok).toBe(true);
  expect((await me.start()).ok).toBe(true);
  return { host, me, sched };
}

/** The dice stream of `seed` advanced by every roll the room's journal holds. */
function diceAfterRolls(seed: number, room: Room, rolls: ReadonlyArray<readonly number[]>): number {
  let rng = diceRngFromSeed(seed);
  for (const r of rolls) rng = rollDice(rng, r.length)[1];
  expect(room.diceRng).toBe(rng);
  return rng;
}

/** Every move the replay holds checks out, and so does every roll against the dice of the seed. */
async function replayChecksOut(host: HostSession, seed: number): Promise<void> {
  const journal = host.journal!;
  expect(journal.start).toEqual({ seed, playerCount: 2 });
  const cursor = await verifyReplay(makeReplay(host.room, journal, { savedAt: 1, app: 'test' }), { yieldEvery: 0 });
  expect(cursor.refused).toBeNull();
  expect(cursor.dice).toEqual({ status: 'ok', firstMismatch: null });
  expect(cursor.length).toBe(host.room.seq);
  // The dice stream is where the rolls alone leave it: as in the same game without the discards.
  const rolls = journal.moves.flatMap(m => (m.type === 'ROLL_DICE' ? [m.rolls] : []));
  diceAfterRolls(seed, host.room, rolls);
}

// The games below are played by bots, so which seed leads to a discard depends on how the bots play
// (they change over time). Each test therefore tries seeds in turn until the event it is about has
// happened in a finished game, and checks that game.
const SEEDS_TRIED = 80;

describe('a random discard leaves the dice alone', () => {
  it('a seat on autopilot: the game replays cleanly from its seed, every roll as the seed gives it', async () => {
    let found = 0;
    for (let seed = 1; seed <= SEEDS_TRIED && !found; seed++) {
      const { host, sched } = await lobbyGame(seed, true);
      sched.runUntil(() => host.room.phase === 'finished');
      await settle();
      // The autopilot seat went over the hand limit and the host discarded for it.
      const auto = host.journal!.moves.filter(m => m.type === 'DISCARD_CARD' && m.by === 0);
      if (auto.length > 0) {
        await replayChecksOut(host, seed);
        found = seed;
      }
      host.dispose();
    }
    expect(found).toBeGreaterThan(0);
  }, 600_000);

  it('a person whose time runs out: the game replays cleanly from its seed', async () => {
    // Ann is played by the choices of the bot that hoards weak cards (the fixed-table Hard Bot), but
    // never chooses a discard: when she goes over the hand limit her time runs out.
    let found = 0;
    for (let seed = 1; seed <= SEEDS_TRIED && !found; seed++) {
      const { host, me, sched } = await lobbyGame(seed, false);
      let timedOut = 0;
      for (let n = 0; n < 5000; n++) {
        await sched.flushDue();
        const r = host.room;
        if (r.phase === 'finished') break;
        const g = r.game!;
        if (playersOverHandLimit(g).includes(0 as PlayerId)) {
          // Ann does not choose: her time runs out. (That the dice stream is not moved by it is checked
          // for the whole game by replayChecksOut: other players may roll while the time passes.)
          const expected = randomDiscard(g, 0 as PlayerId, r.seq)!;
          await sched.advance(LIMIT);
          expect(host.journal!.moves[r.seq]).toEqual(expected);
          expect(host.room.log.some(e => e.text === 'Ann did not choose in time: a Leverage card was discarded at random.')).toBe(true);
          timedOut++;
          continue;
        }
        if (playersOverHandLimit(g).length > 0) continue; // the bot discards on its own
        const mine = g.pendingFactoryOps.some(e => e.ownerId === 0) || seatsMayAct(g).includes(0) || activeSeat(g) === 0;
        if (!mine) continue;
        const res = await me.act(hoarder(g, 0 as PlayerId));
        if (!res.ok) throw new Error(`${res.error.code} ${res.error.message}`);
      }
      expect(host.room.phase).toBe('finished');
      if (timedOut > 0) {
        await replayChecksOut(host, seed);
        found = seed;
      }
      host.dispose();
    }
    expect(found).toBeGreaterThan(0);
  }, 600_000);
});

const FIVE: CardType[] = ['shortSale', 'sinkHole', 'embezzlement', 'scoutingDrone', 'netSurplusSellOff'];
const BASE = findState(3, s => s.phase === 'actions' && activeSeat(s) === 0 && s.round >= 2
  && s.pendingFactoryOps.length === 0 && s.overstockPieces.length === 0);
function withPlayer(s: GameState, id: number, patch: Partial<Player>): GameState {
  return { ...s, players: s.players.map((p, i) => (i === id ? { ...p, ...patch } : p)) };
}
const SEATS = [{ kind: 'human' as const, name: 'Ann' }, { kind: 'human' as const, name: 'Bea' }, { kind: 'human' as const, name: 'Cy' }];
const timedRoom = (game: GameState, seq: number): Room => ({
  ...playingRoom(game, SEATS, 0, { factoryOpTimeoutMs: 0, roundEndTimeoutMs: LIMIT, awayPolicy: 'wait', botDelayMs: 0 }), seq,
});

describe('the same position gives the same card', () => {
  // Bea (seat 1) holds six cards on Ann's turn, at move 137.
  const game = withPlayer(BASE, 1, { hand: [...FIVE, 'rdTaxWriteOff'] });
  const room = timedRoom(game, 137);
  const expected = randomDiscard(game, 1 as PlayerId, 137)!;

  async function timeOut(host: HostSession, sched: ManualScheduler): Promise<unknown> {
    await settle();
    expect(host.room.discardDeadlines?.[1]).toBe(sched.now() + LIMIT);
    await sched.advance(LIMIT);
    expect(host.room.game!.players[1]!.hand.length).toBe(5);
    expect(host.room.seq).toBe(138);
    expect(host.room.diceRng).toBe(room.diceRng);
    return host.journal!.moves.at(-1);
  }

  it('on the host, after a save and resume, and after a host change', async () => {
    // The host the game is on.
    const s1 = new ManualScheduler();
    const h1 = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: s1 });
    new ClientSession(h1.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
    join(h1, 'Bea', 'tok-bea-0123456789');
    expect(await timeOut(h1, s1)).toEqual(expected);
    h1.dispose();

    // A save file, resumed on another device (Bea not back yet: her time runs all the same).
    const save = parseSaveFile(serializeSaveFile(toSave(room, { savedAt: 1, app: 'test' })));
    const s2 = new ManualScheduler();
    const h2 = new HostSession({ code: 'ROOMB', hostName: 'Ann', hostToken: 'tok-ann-2-0123456789', room: save.room, mode: 'resume', scheduler: s2 });
    const ann2 = new ClientSession(h2.connectLocal(), { name: 'Ann', token: 'tok-ann-2-0123456789' });
    await settle();
    expect(h2.room.discardDeadlines).toBeUndefined(); // on hold
    expect(await ann2.resumeGame()).toEqual({ ok: true });
    expect(await timeOut(h2, s2)).toEqual(expected);
    h2.dispose();

    // Cy takes over as host (Ann's host is gone); the timer starts again on the new host.
    const s3 = new ManualScheduler();
    const h3 = new HostSession({ code: 'ROOMA', hostName: 'Cy', hostToken: 'tok-cyy-0123456789', room, mode: 'takeover', hostSeat: 2, scheduler: s3 });
    new ClientSession(h3.connectLocal(), { name: 'Cy', token: 'tok-cyy-0123456789' });
    expect(await timeOut(h3, s3)).toEqual(expected);
    h3.dispose();
  });

  it('two seats over the limit at once draw from streams of their own', async () => {
    const both = withPlayer(game, 2, { hand: [...FIVE, 'assetForfeiture'] });
    expect(discardRng(both.seed, 137, 1)).not.toBe(discardRng(both.seed, 137, 2));
    const sched = new ManualScheduler();
    const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: timedRoom(both, 137), mode: 'takeover', hostSeat: 0, scheduler: sched });
    new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
    await settle();
    expect(host.room.discardDeadlines).toEqual([null, sched.now() + LIMIT, sched.now() + LIMIT]);
    await sched.advance(LIMIT);
    const g = host.room.game!;
    expect(g.players[1]!.hand.length).toBe(5);
    expect(g.players[2]!.hand.length).toBe(5);
    // Bea's time was armed first and runs out first; Cy's draw comes one move later.
    const [first, second] = host.journal!.moves.slice(-2);
    expect(first).toEqual(randomDiscard(both, 1 as PlayerId, 137));
    // (Cy's hand is as it was: only the move counter differs.)
    expect(second).toEqual(randomDiscard(both, 2 as PlayerId, 138));
    expect(host.room.diceRng).toBe(timedRoom(both, 137).diceRng);
    host.dispose();
  });

  it('the draw depends on the seed, the move counter and the seat, and covers every card of the hand', () => {
    const seen = new Set<string>();
    for (let seq = 0; seq < 200; seq++) seen.add(randomDiscard(game, 1 as PlayerId, seq)!.cardType);
    expect(seen.size).toBe(6);
    expect(randomDiscard(game, 1 as PlayerId, 137)).toEqual(expected);
    const draws = (seat: number): number[] => Array.from({ length: 50 }, (_, seq) => discardRng(game.seed, seq, seat));
    expect(draws(1)).not.toEqual(draws(2));
    expect(discardRng(game.seed, 137, 1)).not.toBe(discardRng(game.seed + 1, 137, 1));
  });
});
