// The time limit for each step (settings.stepTimeoutMs): it runs for every step a person owes that
// no other limit covers (the setup claims, the roll, placing a piece, the actions, the meeple),
// restarts with each move of the player's own, and when it runs out the host makes the simplest legal
// move for them; after that their next steps in the same turn get the shorter follow-up length, except
// the actions, which always start with the full time.

import { describe, it, expect } from 'vitest';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, createGame, legalActions } from '../../engine';
import { ROUND_END_FOLLOW_UP_MS, STEP_TIMEOUT_MS } from '../../engine/config';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import type { Room, RoomSettings } from '../room';
import { activeSeat, defaultSettings, stepDeadlineOf } from '../room';
import { rollShowMs } from '../pacing';
import { ManualScheduler, findState, join, playingRoom, rejoin, settle, type Joined } from './helpers';

const STEP = STEP_TIMEOUT_MS;
const FOLLOW = ROUND_END_FOLLOW_UP_MS;
const NAMES = ['Ann', 'Bea'];

/** No other limit runs unless a test asks for it; nobody is taken over by a bot when away. */
const QUIET: Partial<RoomSettings> = { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait', botDelayMs: 0 };

interface Table { host: HostSession; sched: ManualScheduler; clients: Record<number, ClientSession>; t0: number; bea: Joined }

/** Ann hosts in seat 0, Bea joins in seat 1; both connected. */
async function table(game: GameState, settings: Partial<RoomSettings> = {}, room?: (r: Room) => Room): Promise<Table> {
  const sched = new ManualScheduler();
  let r = playingRoom(game, NAMES.map(name => ({ kind: 'human' as const, name })), 0, { ...QUIET, ...settings });
  if (room) r = room(r);
  const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: r, mode: 'takeover', hostSeat: 0, scheduler: sched });
  const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789', now: (): number => sched.now() });
  const bea = join(host, 'Bea', 'tok-bea-0123456789');
  await settle();
  return { host, sched, clients: { 0: ann, 1: bea.client }, t0: sched.now(), bea };
}

/** An actions step with nothing open, after which the player has somewhere to put their meeple. */
function meepleAfterActions(): GameState {
  return findState(2, s => {
    if (s.phase !== 'actions' || s.pendingFactoryOps.length > 0 || s.overstockPieces.length > 0 || s.round < 2) return false;
    const done = applyAction(s, { type: 'END_ACTIONS' });
    return done.ok && done.state.phase === 'placeMeeple' && legalActions(done.state, activeSeat(s)!).some(a => a.type === 'PLACE_MEEPLE');
  });
}

const lastLines = (host: HostSession, n: number): string[] => host.room.log.slice(-n).map(e => e.text);
const timedOut = (host: HostSession, seat: number): boolean => host.room.lastEvents.some(e => e.kind === 'timeout' && e.seat === seat && e.what === 'step');

describe('the time limit for each step: where it runs and what it does when it runs out', () => {
  it('a setup claim (Plate Factories): the claim is made for the player; the next player gets the full time', async () => {
    const game = createGame(5, 2);
    expect(game.phase).toBe('setupClaimPF');
    const active = activeSeat(game)!;
    const { host, sched, clients, t0 } = await table(game);
    expect(defaultSettings().stepTimeoutMs).toBe(90_000);
    expect(host.room.stepDeadline).toEqual({ seat: active, at: t0 + STEP });
    // Every device sees the same time left (the host's own client exactly; another within the clock correction).
    expect(clients[0]!.msLeft(stepDeadlineOf(clients[0]!.room, active))).toBe(STEP);
    expect(Math.abs(clients[1]!.msLeft(stepDeadlineOf(clients[1]!.room, active))! - STEP)).toBeLessThan(1000);

    await sched.advance(STEP - 1);
    expect(host.room.seq).toBe(0);
    await sched.advance(1);
    const g = host.room.game!;
    expect(host.room.seq).toBe(1);
    expect(g.board.some(p => p.type === 'plateFact' && p.claims.some(c => c.ownerId === active))).toBe(true);
    const [note, claim] = lastLines(host, 2);
    expect(note).toBe(`${NAMES[active]} did not claim a Plate Factory in time.`);
    expect(claim).toMatch(new RegExp(`^${NAMES[active]} `));
    expect(timedOut(host, active)).toBe(true);
    // The next claim is another player's turn: the full time.
    const next = activeSeat(g)!;
    expect(next).not.toBe(active);
    expect(host.room.stepDeadline).toEqual({ seat: next, at: sched.now() + STEP });
  });

  it('a setup claim (Power Plants)', async () => {
    const game = findState(2, s => s.phase === 'setupClaimPP');
    const active = activeSeat(game)!;
    const { host, sched } = await table(game);
    await sched.advance(STEP);
    expect(host.room.game!.board.some(p => p.type === 'powerPlant' && p.claims.some(c => c.ownerId === active))).toBe(true);
    expect(host.room.log.some(e => e.text === `${NAMES[active]} did not claim a Power Plant in time.`)).toBe(true);
  });

  it('the roll: the dice are rolled; the player keeps the actions step, with the full time (and the dice animation on top)', async () => {
    const game = findState(2, s => s.phase === 'roll' && s.pendingFactoryOps.length === 0 && s.round >= 2);
    const active = activeSeat(game)!;
    const { host, sched } = await table(game);
    await sched.advance(STEP);
    const g = host.room.game!;
    expect(g.phase === 'roll').toBe(false);
    expect(host.room.lastEvents.some(e => e.kind === 'roll' && e.seat === active)).toBe(true);
    expect(host.room.log.some(e => e.text === `${NAMES[active]} did not roll in time.`)).toBe(true);
    // Still the same player's turn: their actions have the full time (or wait for another
    // player's answer to the roll, with no limit of its own then).
    if (g.phase === 'actions' && g.pendingFactoryOps.every(e => e.ownerId === active)) {
      expect(host.room.stepDeadline).toEqual({ seat: active, at: sched.now() + STEP + rollShowMs(host.room.lastEvents) });
      expect(rollShowMs(host.room.lastEvents)).toBeGreaterThan(0);
    }
  });

  // Round 1 of a new game, as in the owner's report (0.2.03): the piece not placed in time, then the
  // roll, left the actions only 20 seconds, the dice animation included.
  for (const [ms, name] of [[STEP, 'the normal limit'], [40_000, 'a limit of 40 s']] as const) {
    it(`round 1, the piece and the roll out of time: the actions have the full time, the meeple the short one (${name})`, async () => {
      const game = findState(3, s => s.phase === 'placePiece' && s.round === 1);
      const active = activeSeat(game)!;
      const sched = new ManualScheduler();
      const names = ['Ann', 'Bea', 'Cid'];
      const room = playingRoom(game, names.map(name => ({ kind: 'human' as const, name })), 0, { ...QUIET, awayPolicy: 'bot', awayGraceMs: 3_600_000, factoryOpTimeoutMs: 1, stepTimeoutMs: ms });
      const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched });
      const left = (): number => host.room.stepDeadline!.at - sched.now();
      expect(left()).toBe(ms);
      await sched.advance(ms);
      expect(host.room.game!.phase).toBe('roll');
      expect(left()).toBe(FOLLOW); // the roll keeps the short time
      await sched.advance(FOLLOW);
      await sched.advance(1); // another player's building answered
      expect(host.room.game!.phase).toBe('actions');
      expect(left()).toBeGreaterThanOrEqual(ms - 1);
      expect(left()).toBeLessThanOrEqual(ms + 2000);
      const until = host.room.stepDeadline!.at;
      await sched.advance(until - sched.now() - 1);
      expect(host.room.game!.phase).toBe('actions');
      await sched.advance(1);
      expect(host.room.game!.phase).toBe('placeMeeple');
      expect(activeSeat(host.room.game)).toBe(active);
      expect(left()).toBe(FOLLOW);
      host.dispose();
    });
  }

  it('the player\'s own roll: the time the dice take to show does not come off the actions; a move after it starts the plain full time', async () => {
    const game = findState(2, s => s.phase === 'roll' && s.pendingFactoryOps.length === 0 && s.round >= 2);
    const active = activeSeat(game)!;
    const { host, sched, clients } = await table(game);
    expect(await clients[active]!.act({ type: 'ROLL_DICE', rolls: [] })).toEqual({ ok: true });
    const g = host.room.game!;
    if (g.phase !== 'actions' || g.pendingFactoryOps.length > 0) throw new Error('fixture: another roll is needed');
    const show = rollShowMs(host.room.lastEvents);
    expect(show).toBeGreaterThanOrEqual(1000);
    expect(host.room.stepDeadline).toEqual({ seat: active, at: sched.now() + STEP + show });
    const belt = legalActions(g, active as PlayerId).find(a => a.type === 'PLACE_BELT')!;
    expect(await clients[active]!.act(belt)).toEqual({ ok: true });
    expect(host.room.stepDeadline).toEqual({ seat: active, at: sched.now() + STEP });
  });

  it('with the limit off (0) nothing runs after a roll either', async () => {
    const game = findState(2, s => s.phase === 'roll' && s.pendingFactoryOps.length === 0 && s.round >= 2);
    const active = activeSeat(game)!;
    const { host, sched, clients } = await table(game, { stepTimeoutMs: 0 });
    expect(await clients[active]!.act({ type: 'ROLL_DICE', rolls: [] })).toEqual({ ok: true });
    expect(host.room.stepDeadline).toBeUndefined();
    const seq = host.room.seq;
    await sched.advance(3_600_000);
    expect(host.room.seq).toBe(seq);
  });

  it('placing a piece: drawn and placed for the player in one time-out, with one log line', async () => {
    const game = findState(2, s => s.phase === 'placePiece' && s.pendingMineIds.length === 0
      && legalActions(s, activeSeat(s)!).some(a => a.type === 'DRAW_PIECE'));
    const active = activeSeat(game)!;
    const pieces = game.board.length;
    const { host, sched } = await table(game);
    await sched.advance(STEP);
    expect(host.room.game!.board.length).toBe(pieces + 1);
    expect(host.room.game!.phase).not.toBe('placePiece');
    expect(host.room.seq).toBe(2); // the draw and the placement
    expect(host.room.log.filter(e => e.text === `${NAMES[active]} did not place a piece in time.`)).toHaveLength(1);
    // The roll that follows, in the same turn: the follow-up length.
    expect(host.room.stepDeadline).toEqual({ seat: active, at: sched.now() + FOLLOW });
  });

  it('placing a Mine that dropped: placed for the player', async () => {
    const game = findState(2, s => s.phase === 'placePiece' && s.pendingMineIds.length > 0);
    const active = activeSeat(game)!;
    const { host, sched } = await table(game);
    await sched.advance(STEP);
    const g = host.room.game!;
    expect(g.pendingMineIds).toEqual([]);
    expect(g.mineCount).toBe(game.mineCount + 1);
    const lines = host.room.log.filter(e => e.seq === 1).map(e => e.text);
    expect(lines[0]).toBe(`${NAMES[active]} did not place the Mine in time.`);
    expect(lines[1]).toMatch(new RegExp(`^${NAMES[active]} placed `));
  });

  it('the follow-up ends with the player\'s own move in another step (the meeple): the full time again', async () => {
    const game = meepleAfterActions();
    const active = activeSeat(game)!;
    const { host, sched, clients } = await table(game);
    await sched.advance(STEP); // the actions ran out: the meeple step has the follow-up length
    expect(host.room.game!.phase).toBe('placeMeeple');
    expect(host.room.stepDeadline).toEqual({ seat: active, at: sched.now() + FOLLOW });
    await sched.advance(5000);
    const meeple = legalActions(host.room.game!, active as PlayerId).find(a => a.type === 'PLACE_MEEPLE')!;
    expect(await clients[active]!.act(meeple)).toEqual({ ok: true });
    expect(host.room.game!.phase).toBe('placeMeeple'); // the turn is ended by the player (or the limit)
    expect(host.room.stepDeadline).toEqual({ seat: active, at: sched.now() + STEP });
  });

  it('when no move can be made: one log line, and no time limit again until the game moves', async () => {
    // A made-up setup claim with no Plate Factory left to claim.
    const start = createGame(5, 2);
    const active = activeSeat(start)!;
    const game: GameState = { ...start, board: start.board.map(p => (p.type === 'plateFact' ? { ...p, claims: [{ ownerId: (1 - active) as PlayerId, controlModule: 3 }] } : p)) };
    expect(legalActions(game, active as PlayerId)).toEqual([]);
    const { host, sched } = await table(game);
    await sched.advance(STEP);
    expect(host.room.seq).toBe(0);
    expect(host.room.log.filter(e => e.text === `The game waits for ${NAMES[active]}: no move could be made for them.`)).toHaveLength(1);
    expect(host.room.stepDeadline).toBeUndefined();
    await sched.advance(10 * STEP);
    expect(host.room.log.filter(e => e.text.startsWith('The game waits for'))).toHaveLength(1);
    expect(sched.pending).toBe(0);
  });

  it('a host hand-over in the middle of a step: the new host starts the full time, not the follow-up', async () => {
    const game = meepleAfterActions();
    const active = activeSeat(game)!;
    const a = await table(game);
    await a.sched.advance(STEP); // the actions ran out: the meeple step has the follow-up length
    expect(a.host.room.stepDeadline).toEqual({ seat: active, at: a.sched.now() + FOLLOW });
    await a.sched.advance(5000);
    const handed = a.host.room;
    a.host.dispose();
    // Bea's device (seat 1) takes over with the room as the old host last sent it.
    const sched = new ManualScheduler();
    const b = new HostSession({ code: 'ROOMB', hostName: 'Bea', hostToken: 'tok-bea-0123456789', room: handed, mode: 'takeover', hostSeat: 1, scheduler: sched });
    await settle();
    expect(b.room.game!.phase).toBe('placeMeeple');
    expect(b.room.stepDeadline).toEqual({ seat: active, at: sched.now() + STEP });
    b.dispose();
  });

  it('the actions: each move restarts it; when it runs out the turn moves on and nothing is bought', async () => {
    const game = findState(2, s => s.phase === 'actions' && s.pendingFactoryOps.length === 0 && s.overstockPieces.length === 0
      && legalActions(s, activeSeat(s)!).some(a => a.type === 'PLACE_BELT'));
    const active = activeSeat(game)!;
    const { host, sched, clients, t0 } = await table(game);
    const me = clients[active]!;
    expect(host.room.stepDeadline).toEqual({ seat: active, at: t0 + STEP });

    // A move after 60 s: the full time again from then. Taking the belt back (an undo) is a move too.
    await sched.advance(60_000);
    const belt = legalActions(host.room.game!, active as PlayerId).find(a => a.type === 'PLACE_BELT')!;
    expect(await me.act(belt)).toEqual({ ok: true });
    expect(host.room.stepDeadline).toEqual({ seat: active, at: t0 + 60_000 + STEP });
    await sched.advance(60_000);
    expect(await me.act({ type: 'UNDO_BELTS' })).toEqual({ ok: true });
    const moved = sched.now();
    expect(host.room.stepDeadline).toEqual({ seat: active, at: moved + STEP });

    const before = host.room.game!.players[active]!;
    await sched.advance(STEP - 1);
    expect(host.room.game!.phase).toBe('actions');
    await sched.advance(1);
    const g = host.room.game!;
    expect(g.phase).toBe('placeMeeple');
    expect(activeSeat(g)).toBe(active);
    const after = g.players[active]!;
    expect(after.hand).toEqual(before.hand);
    expect(after.beltsRemaining).toBe(before.beltsRemaining);
    expect(after.teleportersRemaining).toBe(before.teleportersRemaining);
    expect(g.belts.length).toBe(game.belts.length);
    expect(host.room.log.some(e => e.text === `${NAMES[active]}'s actions timed out.`)).toBe(true);
    expect(timedOut(host, active)).toBe(true);

    // The meeple step of the same turn: the follow-up length. A move of the player's own (going back
    // to the actions, #59) gives the full time again.
    expect(host.room.stepDeadline).toEqual({ seat: active, at: sched.now() + FOLLOW });
    await sched.advance(5000);
    expect(await me.act({ type: 'UNDO_END_ACTIONS' })).toEqual({ ok: true });
    expect(host.room.game!.phase).toBe('actions');
    expect(host.room.stepDeadline).toEqual({ seat: active, at: sched.now() + STEP });
  });

  it('the actions with the player\'s own activations open: they are answered first, then the turn moves on', async () => {
    const game = findState(2, s => s.phase === 'actions' && s.pendingFactoryOps.length > 0
      && s.pendingFactoryOps.every(e => e.ownerId === activeSeat(s)));
    const active = activeSeat(game)!;
    const { host, sched, t0 } = await table(game);
    expect(host.room.opDeadline).toBeNull();
    expect(host.room.stepDeadline).toEqual({ seat: active, at: t0 + STEP });
    await sched.advance(STEP);
    const g = host.room.game!;
    expect(g.pendingFactoryOps).toEqual([]);
    expect(g.phase).toBe('placeMeeple');
    expect(host.room.log.some(e => e.text === `${NAMES[active]}'s actions timed out.`)).toBe(true);
  });

  it('a Leverage card that needs a target (Overstock Supplies bought in the actions): its pieces are placed, then the turn moves on', async () => {
    const found = findState(2, s => s.phase === 'actions' && s.pendingFactoryOps.length === 0 && s.overstockPieces.length === 0
      && legalActions(s, activeSeat(s)!).some(a => a.type === 'BUY_CARD') && s.cardDeck.includes('overstockSupplies'));
    // Overstock Supplies on top of the deck (the same cards, in another order).
    const i = found.cardDeck.indexOf('overstockSupplies');
    const deck = [...found.cardDeck];
    [deck[0], deck[i]] = [deck[i]!, deck[0]!];
    const game: GameState = { ...found, cardDeck: deck };
    const active = activeSeat(game)!;
    const { host, sched, clients } = await table(game);
    expect(await clients[active]!.act({ type: 'BUY_CARD' })).toEqual({ ok: true });
    const pieces = host.room.game!.overstockPieces.length;
    expect(pieces).toBeGreaterThan(0);
    const board = host.room.game!.board.length;
    await sched.advance(STEP);
    const g = host.room.game!;
    expect(g.overstockPieces).toEqual([]);
    expect(g.board.length).toBe(board + pieces);
    expect(g.phase).toBe('placeMeeple');
  });

  it('the meeple: placed where the stand-in bot would put it, and the turn moves on', async () => {
    const game = findState(2, s => s.phase === 'placeMeeple' && s.round >= 2
      && legalActions(s, activeSeat(s)!).some(a => a.type === 'PLACE_MEEPLE'));
    const active = activeSeat(game)!;
    const { host, sched } = await table(game);
    await sched.advance(STEP);
    const lines = host.room.log.filter(e => e.seq === 1).map(e => e.text);
    expect(lines[0]).toBe(`${NAMES[active]} did not place their meeple in time.`);
    expect(lines[1]).toMatch(new RegExp(`^${NAMES[active]} placed their meeple `));
    const g = host.room.game!;
    expect(g.phase === 'placeMeeple' && activeSeat(g) === active).toBe(false);
    expect(host.room.seq).toBe(2); // the meeple, then the end of the turn
  });

  it('the meeple placed by the player, then nothing: the turn ends (their move gave them the full time)', async () => {
    const game = findState(2, s => s.phase === 'placeMeeple' && s.round >= 2
      && legalActions(s, activeSeat(s)!).some(a => a.type === 'PLACE_MEEPLE'));
    const active = activeSeat(game)!;
    const { host, sched, clients } = await table(game);
    await sched.advance(30_000);
    const meeple = legalActions(game, active as PlayerId).find(a => a.type === 'PLACE_MEEPLE')!;
    expect(await clients[active]!.act(meeple)).toEqual({ ok: true });
    expect(host.room.game!.phase).toBe('placeMeeple');
    expect(host.room.stepDeadline).toEqual({ seat: active, at: sched.now() + STEP });
    await sched.advance(STEP);
    expect(host.room.log.some(e => e.text === `${NAMES[active]}'s turn timed out.`)).toBe(true);
    const g = host.room.game!;
    expect(g.phase === 'placeMeeple' && activeSeat(g) === active).toBe(false);
  });

  it('after a time-out the same player\'s next turn starts with the full time', async () => {
    // Two players: the second Plate Factory claim and the first Power Plant claim are the same
    // player's, two turns in a row (the Power Plants go in reverse order).
    const game = createGame(5, 2);
    const first = activeSeat(game)!;
    const { host, sched, clients } = await table(game);
    const claim = legalActions(host.room.game!, first as PlayerId)[0]!;
    expect(await clients[first]!.act(claim)).toEqual({ ok: true });
    const second = activeSeat(host.room.game!)!;
    expect(second).not.toBe(first);
    await sched.advance(STEP);
    const g = host.room.game!;
    expect(g.phase).toBe('setupClaimPP');
    expect(activeSeat(g)).toBe(second);
    expect(host.room.stepDeadline).toEqual({ seat: second, at: sched.now() + STEP });
  });
});

describe('the time limit for each step: when it does not run', () => {
  const actionsState = (): GameState => findState(2, s => s.phase === 'actions' && s.pendingFactoryOps.length === 0 && s.overstockPieces.length === 0);

  it('switched off (0): no deadline, and nothing happens however long the player waits', async () => {
    const game = actionsState();
    const { host, sched } = await table(game, { stepTimeoutMs: 0 });
    expect(host.room.stepDeadline).toBeUndefined();
    await sched.advance(30 * 60_000);
    expect(host.room.game).toEqual(game);
    expect(sched.pending).toBe(0);
  });

  it('not for a bot seat, nor for a seat a bot plays for its player', async () => {
    // Bea's turn (seat 1); bots that wait 5 s before each move (none has moved when the room is looked at).
    const game = findState(2, s => s.phase === 'actions' && s.pendingFactoryOps.length === 0 && activeSeat(s) === 1);
    const slow: Partial<RoomSettings> = { botSpeed: 'fast', botDelayMs: 5000 };
    const bot = await table(game, slow, r => ({ ...r, seats: r.seats.map(s => (s.index === 1 ? { ...s, kind: 'bot' as const, botId: 'greedy', name: 'Hard Bot' } : s)) }));
    expect(bot.host.room.seats[1]!.kind).toBe('bot');
    expect(bot.host.room.stepDeadline).toBeUndefined();
    const auto = await table(game, slow);
    expect(auto.host.room.stepDeadline?.seat).toBe(1);
    expect(await auto.clients[0]!.setAutopilot(1, true)).toEqual({ ok: true });
    expect(auto.host.room.stepDeadline).toBeUndefined();
    // When the player takes the seat back, it runs for them, with the full time.
    expect(auto.host.room.seq).toBe(0);
    expect(await auto.clients[1]!.setAutopilot(1, false)).toEqual({ ok: true });
    expect(auto.host.room.stepDeadline).toEqual({ seat: 1, at: auto.sched.now() + STEP });
  });

  it('not while the game waits for the introduction', async () => {
    const game = actionsState();
    const { host } = await table(game, {}, r => ({ ...r, introWait: [0, 1] }));
    expect(host.room.introWait).toEqual([0, 1]);
    expect(host.room.stepDeadline).toBeUndefined();
  });

  it('not while a resumed game is paused; it starts when the host continues', async () => {
    const game = actionsState();
    const active = activeSeat(game)!;
    const sched = new ManualScheduler();
    const room = playingRoom(game, NAMES.map(name => ({ kind: 'human' as const, name })), 0, QUIET);
    const host = new HostSession({ code: 'ROOMB', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'resume', hostSeat: 0, scheduler: sched });
    const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789', now: (): number => sched.now() });
    await settle();
    expect(host.room.hold).toBe(true);
    expect(host.room.stepDeadline).toBeUndefined();
    await sched.advance(10 * 60_000);
    expect(host.room.seq).toBe(room.seq);
    expect(await ann.resumeGame()).toEqual({ ok: true });
    expect(host.room.stepDeadline).toEqual({ seat: active, at: sched.now() + STEP });
  });

  it('not once the game is over', async () => {
    const found = actionsState();
    const game: GameState = { ...found, gameOver: true, winner: activeSeat(found)!, gameOverReason: 'tesseracts' };
    const { host, sched } = await table(game, {}, r => ({ ...r, phase: 'finished' }));
    expect(host.room.stepDeadline).toBeUndefined();
    expect(sched.pending).toBe(0);
  });

  it('not while the player waits for another player\'s run-or-skip answer (it has its own limit); afterwards it starts again', async () => {
    const game = findState(2, s => s.phase === 'actions' && s.pendingFactoryOps.some(e => e.ownerId !== activeSeat(s))
      && s.pendingFactoryOps.every(e => e.ownerId === activeSeat(s) || s.board.find(b => b.id === e.pieceId)?.type !== 'powerPlant'));
    const active = activeSeat(game)!;
    const owner = 1 - active;
    const { host, sched, clients } = await table(game, { factoryOpTimeoutMs: 8000 });
    expect(host.room.opDeadline).toBe(sched.now() + 8000);
    expect(host.room.stepDeadline).toBeUndefined();
    await sched.advance(3000);
    for (const e of host.room.game!.pendingFactoryOps.filter(p => p.ownerId === owner)) {
      expect(await clients[owner]!.act({ type: 'SKIP_FACTORY_ROLL', pieceId: e.pieceId })).toEqual({ ok: true });
    }
    expect(host.room.opDeadline).toBeNull();
    expect(host.room.stepDeadline).toEqual({ seat: active, at: sched.now() + STEP });
  });

  it('not while a discard over the hand limit is due (it has its own limit); afterwards it starts again', async () => {
    const found = actionsState();
    const active = activeSeat(found)!;
    const six = ['sinkHole', 'shortSale', 'embezzlement', 'scoutingDrone', 'netSurplusSellOff', 'solarFlare'] as const;
    const game: GameState = { ...found, players: found.players.map(p => (p.id === active ? { ...p, hand: [...six] } : p)) };
    const { host, sched, clients } = await table(game, { roundEndTimeoutMs: 30_000 });
    expect(host.room.discardDeadlines?.[active]).toBe(sched.now() + 30_000);
    expect(host.room.stepDeadline).toBeUndefined();
    await sched.advance(5000);
    expect(await clients[active]!.act({ type: 'DISCARD_CARD', cardType: 'sinkHole' })).toEqual({ ok: true });
    expect(host.room.discardDeadlines).toBeUndefined();
    expect(host.room.stepDeadline).toEqual({ seat: active, at: sched.now() + STEP });
  });

  it('not at the round end, which has its own limit (also when that one is switched off)', async () => {
    const game = findState(2, s => s.phase === 'roundEnd');
    const { host, sched } = await table(game, { roundEndTimeoutMs: 0 });
    expect(host.room.stepDeadline).toBeUndefined();
    await sched.advance(30 * 60_000);
    expect(host.room.game).toEqual(game);
  });
});

describe('a game of bots and one person who does nothing', () => {
  it('finishes: every step of the silent player is made for them when its time runs out', () => {
    const sched = new ManualScheduler();
    const game = createGame(77, 3);
    const room = playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'bot', name: 'Hard Bot' }, { kind: 'bot', name: 'Hard Bot 2' }], 0,
      { awayPolicy: 'wait', botDelayMs: 0, stepTimeoutMs: 40_000 });
    const host = new HostSession({ code: 'SILNT', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched });
    // Count the silent player's time-outs as they happen (the log keeps only its last lines).
    const kinds = new Map<string, number>();
    let seen = 0;
    host.subscribe(() => {
      for (const e of host.room.log) {
        if (e.seq <= seen || e.seat !== 0) continue;
        const m = /^Ann( did not (claim a Plate Factory|claim a Power Plant|roll|place a piece|place the Mine|place their meeple)|'s actions timed out|'s round-end turn timed out|'s round-end steps timed out)/.exec(e.text);
        if (m) kinds.set(m[1]!, (kinds.get(m[1]!) ?? 0) + 1);
      }
      seen = host.room.seq;
    });
    const t0 = sched.now();
    sched.runUntil(() => host.room.phase === 'finished', 2_000_000);
    expect(host.room.phase).toBe('finished');
    expect(host.room.game!.gameOver).toBe(true);
    // Every kind of step ran out for the silent player.
    for (const k of [' did not claim a Plate Factory', ' did not claim a Power Plant', ' did not roll', ' did not place a piece', ' did not place their meeple', '\'s actions timed out']) {
      expect(kinds.get(k) ?? 0, k).toBeGreaterThan(0);
    }
    // eslint-disable-next-line no-console
    console.log(`silent player: the game ended after ${Math.round((sched.now() - t0) / 60_000)} minutes of game time, ${host.room.seq} moves; time-outs ${JSON.stringify([...kinds])}`);
    host.dispose();
  }, 240_000);
});

describe('"If a player drops: wait for the player" pauses the time limit for each step', () => {
  /** Bea's (seat 1) actions step with nothing open. */
  const beasActions = (): GameState => findState(2, s => s.phase === 'actions' && activeSeat(s) === 1
    && s.pendingFactoryOps.length === 0 && s.overstockPieces.length === 0 && s.round >= 2);
  const drop = async (t: Table): Promise<void> => { t.bea.clientEnd.close(); await settle(); };

  it('a dropped player: no deadline, no countdown for anyone, nothing played for them; back: the full time', async () => {
    const game = beasActions();
    const t = await table(game, { awayPolicy: 'wait' });
    expect(t.host.room.stepDeadline).toEqual({ seat: 1, at: t.t0 + STEP });
    await t.sched.advance(30_000);
    await drop(t);
    expect(t.host.room.seats[1]!.connected).toBe(false);
    // A drop in the middle of a running clock clears it.
    expect(t.host.room.stepDeadline).toBeUndefined();
    expect(t.clients[0]!.room!.stepDeadline).toBeUndefined();
    await t.sched.advance(30 * 60_000);
    expect(t.host.room.seq).toBe(0);
    expect(t.host.room.game).toEqual(game);
    // Back: the full time from now.
    t.bea = rejoin(t.host, t.bea);
    await settle();
    expect(t.host.room.seats[1]!.connected).toBe(true);
    expect(t.host.room.stepDeadline).toEqual({ seat: 1, at: t.sched.now() + STEP });
    expect(t.clients[0]!.room!.stepDeadline).toEqual({ seat: 1, at: t.sched.now() + STEP });
  });

  it('a player who drops during the follow-up gets the full time back, not the follow-up', async () => {
    const t = await table(beasActions(), { awayPolicy: 'wait' });
    await t.sched.advance(STEP); // the actions ran out while Bea was there: the meeple step has the follow-up
    expect(t.host.room.game!.phase).toBe('placeMeeple');
    expect(t.host.room.stepDeadline).toEqual({ seat: 1, at: t.sched.now() + FOLLOW });
    await drop(t);
    expect(t.host.room.stepDeadline).toBeUndefined();
    await t.sched.advance(10 * 60_000);
    t.bea = rejoin(t.host, t.bea);
    await settle();
    expect(t.host.room.stepDeadline).toEqual({ seat: 1, at: t.sched.now() + STEP });
  });

  it('a dropped player in the setup: the claim waits for them too', async () => {
    // A Plate Factory claim of Bea's (seat 1).
    const game = findState(2, s => s.phase === 'setupClaimPF' && activeSeat(s) === 1);
    const t = await table(game, { awayPolicy: 'wait' });
    await drop(t);
    await t.sched.advance(10 * STEP);
    expect(t.host.room.seq).toBe(0);
    expect(t.host.room.stepDeadline).toBeUndefined();
    expect(t.host.room.game!.phase).toBe(game.phase);
    expect(activeSeat(t.host.room.game)).toBe(1);
  });

  it('under "a bot takes over" nothing changes: the clock runs on through the grace time', async () => {
    const t = await table(beasActions(), { awayPolicy: 'bot', awayGraceMs: 10 * 60_000 });
    await drop(t);
    expect(t.host.room.seats[1]).toMatchObject({ connected: false, autopilot: false });
    expect(t.host.room.stepDeadline).toEqual({ seat: 1, at: t.t0 + STEP });
    await t.sched.advance(STEP);
    expect(t.host.room.log.some(e => e.text === 'Bea\'s actions timed out.')).toBe(true);
  });

  it('the older limits still run for a dropped player under "wait": the operate timer answers for them', async () => {
    // Ann's roll activated Bea's factory; Bea has dropped.
    const game = findState(2, s => s.phase === 'actions' && activeSeat(s) === 0 && s.pendingFactoryOps.some(e => e.ownerId === 1)
      && s.pendingFactoryOps.every(e => e.ownerId === 0 || s.board.find(b => b.id === e.pieceId)?.type !== 'powerPlant'));
    const t = await table(game, { awayPolicy: 'wait', factoryOpTimeoutMs: 8000 });
    await drop(t);
    expect(t.host.room.opDeadline).not.toBeNull();
    await t.sched.advance(8000);
    expect(t.host.room.game!.pendingFactoryOps.some(e => e.ownerId === 1)).toBe(false);
    expect(t.host.room.log.some(e => e.text === 'Bea did not choose in time.')).toBe(true);
  });

  it('the older limits still run for a dropped player under "wait": the round-end limit ends their steps', async () => {
    const game = findState(2, s => s.phase === 'roundEnd' && s.roundEnd != null && !s.roundEnd.done.includes(1 as PlayerId));
    const t = await table(game, { awayPolicy: 'wait', roundEndTimeoutMs: 30_000 });
    await drop(t);
    expect(t.host.room.roundEndDeadlines?.[1] ?? t.host.room.roundEndDeadline).not.toBeNull();
    await t.sched.advance(30_000);
    expect(t.host.room.log.some(e => /^Bea's round-end (steps|turn) timed out\.$/.test(e.text))).toBe(true);
  });
});
