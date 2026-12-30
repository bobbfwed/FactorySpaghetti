// Pausing a solo game (Room.paused, HostSession.setPaused): while paused the bots make no move, no
// time limit runs (operate, round end, discard, the step) and the player's moves are refused; on
// resume every limit starts again with its full time and the bots carry on. Never in a game with
// other people; never in a save or a room another host takes over.

import { describe, it, expect } from 'vitest';
import type { GameState } from '../../engine/state';
import type { CardType } from '../../engine/config';
import { FACTORY_OP_TIMEOUT_MS, ROUND_END_FOLLOW_UP_MS, ROUND_END_TIMEOUT_MS, STEP_TIMEOUT_MS } from '../../engine/config';
import { legalActions, playersOverHandLimit } from '../../engine';
import { HostSession, mayPause } from '../hostSession';
import { ClientSession } from '../clientSession';
import type { Room, RoomSettings } from '../room';
import { activeSeat, isPaused, withoutPause } from '../room';
import { isPaused as isPausedFromIndex } from '..';
import { parseSaveFile, serializeSaveFile, toSave, packLink, unpackLink, validateSave } from '../save';
import { ManualScheduler, findState, join, playingRoom, settle } from './helpers';

const HOUR = 60 * 60_000;
/** Every limit on, at the lobby's defaults; bots at a fixed pace. */
const TIMED: Partial<RoomSettings> = {
  factoryOpTimeoutMs: FACTORY_OP_TIMEOUT_MS, roundEndTimeoutMs: ROUND_END_TIMEOUT_MS, stepTimeoutMs: STEP_TIMEOUT_MS, botDelayMs: 300, botSpeed: 'fast',
};

interface Solo { host: HostSession; sched: ManualScheduler; ann: ClientSession }

/** A solo game: Ann (a person, the host) in seat `me`, a bot in the other seat of a 2-player game. */
async function solo(game: GameState, me: number, settings: Partial<RoomSettings> = {}): Promise<Solo> {
  const sched = new ManualScheduler();
  const seats = [0, 1].map(i => (i === me ? { kind: 'human' as const, name: 'Ann' } : { kind: 'bot' as const, name: 'Hard Bot' }));
  const room = playingRoom(game, seats, me, { ...TIMED, ...settings });
  const host = new HostSession({ code: 'SOLOA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: me, scheduler: sched });
  const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789', now: (): number => sched.now() });
  await settle();
  return { host, sched, ann };
}

const deadlinesOf = (r: Room): unknown => ({
  op: r.opDeadline, roundEnd: r.roundEndDeadline, perSeat: r.roundEndDeadlines, discard: r.discardDeadlines, step: r.stepDeadline,
});
const NO_DEADLINES = { op: null, roundEnd: null, perSeat: undefined, discard: undefined, step: undefined };

// Ann's roll (seat 0), and the bot's (seat 1).
const annsRoll = (): GameState => findState(2, s => s.phase === 'roll' && activeSeat(s) === 0 && s.round >= 2);
const botsRoll = (): GameState => findState(2, s => s.phase === 'roll' && activeSeat(s) === 1 && s.round >= 2);
// The bot's actions step with a factory of Ann's activated by its roll (her operate-or-skip choice).
const annOwesOp = (): GameState => findState(2, s => s.phase === 'actions' && activeSeat(s) === 1
  && s.pendingFactoryOps.some(e => e.ownerId === 0)
  && s.pendingFactoryOps.every(e => e.ownerId === 1 || s.board.find(b => b.id === e.pieceId)?.type !== 'powerPlant'));
// Ann's round-end steps with something to do besides ending them.
const annsRoundEnd = (): GameState => findState(2, s => s.phase === 'roundEnd' && activeSeat(s) === 0
  && legalActions(s, 0).some(a => a.type !== 'END_ACTIONS'));

describe('isPaused', () => {
  it('is true only for a paused room; room.hold and the introduction are separate', () => {
    expect(isPaused(null)).toBe(false);
    expect(isPaused({})).toBe(false);
    expect(isPaused({ paused: true })).toBe(true);
    const held = { ...playingRoom(annsRoll(), [{ kind: 'human', name: 'Ann' }, { kind: 'bot', name: 'Bot' }], 0), hold: true };
    expect(isPaused(held)).toBe(false);
    const waiting: Room = { ...held, introWait: [0] };
    expect(isPaused(waiting)).toBe(false);
    expect(withoutPause({ ...held, paused: true })).toEqual(held);
    // The session layer's public surface has it too (for the countdowns of the interface).
    expect(isPausedFromIndex).toBe(isPaused);
  });

  it('mayPause: a solo game under way only', () => {
    const base = playingRoom(annsRoll(), [{ kind: 'human', name: 'Ann' }, { kind: 'bot', name: 'Bot' }], 0);
    expect(mayPause(base)).toBe(true);
    expect(mayPause({ ...base, hold: true })).toBe(false);
    expect(mayPause({ ...base, introWait: [0] })).toBe(false);
    expect(mayPause({ ...base, phase: 'lobby' })).toBe(false);
    expect(mayPause({ ...base, game: { ...base.game!, gameOver: true } })).toBe(false);
    const two = playingRoom(annsRoll(), [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0);
    expect(mayPause(two)).toBe(false);
  });
});

describe('pausing a solo game', () => {
  it('the bots stop: a game left paused for a long time makes no move; resumed, the bots carry on', async () => {
    const { host, sched } = await solo(botsRoll(), 0);
    expect(host.setPaused(true)).toBe(true);
    expect(isPaused(host.room)).toBe(true);
    const seq = host.room.seq;
    const before = JSON.stringify(host.room.game);
    await sched.advance(24 * HOUR);
    expect(host.room.seq).toBe(seq);
    expect(JSON.stringify(host.room.game)).toBe(before);
    expect(sched.pending).toBe(0); // no timer of any kind is waiting
    expect(host.setPaused(true)).toBe(false); // already paused

    expect(host.setPaused(false)).toBe(true);
    expect(isPaused(host.room)).toBe(false);
    expect(host.room.paused).toBeUndefined();
    await sched.advance(5_000);
    expect(host.room.seq).toBeGreaterThan(seq);
  });

  it('the player cannot move while paused, and can again after Resume', async () => {
    const { host, ann } = await solo(annsRoll(), 0);
    host.setPaused(true);
    await settle();
    expect(isPaused(ann.room)).toBe(true);
    const res = await ann.act({ type: 'ROLL_DICE', rolls: [] });
    expect(res).toMatchObject({ ok: false, error: { code: 'PAUSED' } });
    expect(host.room.seq).toBe(0);
    host.setPaused(false);
    await settle();
    expect(isPaused(ann.room)).toBe(false);
    expect(await ann.act({ type: 'ROLL_DICE', rolls: [] })).toEqual({ ok: true });
  });

  it('the time limit for each step stops, and starts again with its full time (not the follow-up length)', async () => {
    const { host, sched } = await solo(annsRoll(), 0);
    const t0 = sched.now();
    expect(host.room.stepDeadline).toEqual({ seat: 0, at: t0 + STEP_TIMEOUT_MS });
    // Her roll runs out, then her actions (which had the full time): the meeple step gets the shorter follow-up length.
    await sched.advance(STEP_TIMEOUT_MS);
    expect(host.room.seq).toBe(1);
    await sched.advance(host.room.stepDeadline!.at - sched.now());
    expect(host.room.game!.phase).toBe('placeMeeple');
    const seq = host.room.seq;
    const follow = host.room.stepDeadline;
    expect(follow?.seat).toBe(0);
    expect(follow!.at - sched.now()).toBeLessThanOrEqual(ROUND_END_FOLLOW_UP_MS);
    await sched.advance(5_000);

    host.setPaused(true);
    expect(deadlinesOf(host.room)).toEqual(NO_DEADLINES);
    await sched.advance(HOUR);
    expect(host.room.seq).toBe(seq);

    host.setPaused(false);
    expect(host.room.stepDeadline).toEqual({ seat: 0, at: sched.now() + STEP_TIMEOUT_MS });
  });

  it('paused right after her roll: the full time again, without the time of the dice a second time', async () => {
    const { host, sched, ann } = await solo(annsRoll(), 0);
    expect(await ann.act({ type: 'ROLL_DICE', rolls: [] })).toEqual({ ok: true });
    expect(host.room.game!.phase).toBe('actions');
    expect(host.room.stepDeadline!.at - sched.now()).toBeGreaterThan(STEP_TIMEOUT_MS);
    host.setPaused(true);
    await sched.advance(HOUR);
    host.setPaused(false);
    expect(host.room.stepDeadline).toEqual({ seat: 0, at: sched.now() + STEP_TIMEOUT_MS });
  });

  it('the operate-or-skip limit stops, and starts again with its full time', async () => {
    const { host, sched } = await solo(annOwesOp(), 0);
    expect(host.room.opDeadline).toBe(sched.now() + FACTORY_OP_TIMEOUT_MS);
    await sched.advance(FACTORY_OP_TIMEOUT_MS - 1000);
    host.setPaused(true);
    expect(deadlinesOf(host.room)).toEqual(NO_DEADLINES);
    const seq = host.room.seq;
    await sched.advance(HOUR);
    expect(host.room.seq).toBe(seq);
    expect(host.room.game!.pendingFactoryOps.some(e => e.ownerId === 0)).toBe(true);
    host.setPaused(false);
    expect(host.room.opDeadline).toBe(sched.now() + FACTORY_OP_TIMEOUT_MS);
  });

  it('the round-end limit stops, and starts again with its full time after a move of hers', async () => {
    const { host, sched, ann } = await solo(annsRoundEnd(), 0, { stepTimeoutMs: 0 });
    await sched.flushDue();
    expect(host.room.roundEndDeadline).toBe(sched.now() + ROUND_END_TIMEOUT_MS);
    // A move of her own with 5 s left: at least the follow-up length.
    await sched.advance(ROUND_END_TIMEOUT_MS - 5_000);
    const g = host.room.game!;
    const move = legalActions(g, 0).find(a => a.type !== 'END_ACTIONS')!;
    expect((await ann.act(move)).ok).toBe(true);
    await sched.flushDue();
    expect(host.room.game!.phase).toBe('roundEnd');
    expect(activeSeat(host.room.game!)).toBe(0);
    expect(host.room.roundEndDeadline! - sched.now()).toBe(Math.min(ROUND_END_FOLLOW_UP_MS, ROUND_END_TIMEOUT_MS));
    host.setPaused(true);
    expect(deadlinesOf(host.room)).toEqual(NO_DEADLINES);
    const seq = host.room.seq;
    await sched.advance(HOUR);
    expect(host.room.seq).toBe(seq);
    host.setPaused(false);
    expect(host.room.roundEndDeadline).toBe(sched.now() + ROUND_END_TIMEOUT_MS);
  });

  it('the time to discard stops, and starts again with its full time', async () => {
    const found = annsRoll();
    const six: CardType[] = ['shortSale', 'sinkHole', 'embezzlement', 'scoutingDrone', 'netSurplusSellOff', 'productionIncrease'];
    const game: GameState = { ...found, players: found.players.map(p => (p.id === 0 ? { ...p, hand: six } : p)) };
    expect(playersOverHandLimit(game)).toEqual([0]);
    const { host, sched } = await solo(game, 0);
    expect(host.room.discardDeadlines?.[0]).toBe(sched.now() + ROUND_END_TIMEOUT_MS);
    await sched.advance(ROUND_END_TIMEOUT_MS - 1000);
    host.setPaused(true);
    expect(deadlinesOf(host.room)).toEqual(NO_DEADLINES);
    await sched.advance(HOUR);
    expect(host.room.game!.players[0]!.hand).toHaveLength(6);
    host.setPaused(false);
    expect(host.room.discardDeadlines?.[0]).toBe(sched.now() + ROUND_END_TIMEOUT_MS);
  });

  it('is not possible in a game with another person, nor on hold, nor once it is over', async () => {
    const sched = new ManualScheduler();
    const room = playingRoom(annsRoll(), [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, TIMED);
    const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched });
    new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
    join(host, 'Bea', 'tok-bea-0123456789');
    await settle();
    expect(host.setPaused(true)).toBe(false);
    expect(isPaused(host.room)).toBe(false);
    expect(host.room.stepDeadline).toBeDefined();

    const over = await solo({ ...annsRoll(), gameOver: true }, 0);
    expect(over.host.setPaused(true)).toBe(false);
  });
});

describe('a paused solo game is never saved paused', () => {
  it('toSave leaves the pause out; a save carrying one loads without it; a host resuming it is held, not paused', async () => {
    const { host } = await solo(annsRoll(), 0);
    host.setPaused(true);
    const save = toSave(host.room, { savedAt: 1, app: 'test' });
    expect('paused' in save.room).toBe(false);
    // A link and a file read back without it.
    const link = await unpackLink(await packLink(toSave(host.room, { savedAt: 1, app: 'test' }, { forLink: true })));
    expect('paused' in link.room).toBe(false);
    const file = parseSaveFile(serializeSaveFile(save));
    expect('paused' in file.room).toBe(false);
    // Made up: a save with the field anyway. It loads, without the pause.
    const forged = validateSave(JSON.parse(JSON.stringify({ ...save, room: { ...save.room, paused: true } })));
    expect('paused' in forged.room).toBe(false);

    // A host resuming a room that still says paused (never from a save, but to be sure): held, not paused.
    const sched = new ManualScheduler();
    const resumed = new HostSession({ code: 'NEWCO', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: host.room, mode: 'resume', hostSeat: 0, scheduler: sched });
    expect(resumed.room.hold).toBe(true);
    expect(isPaused(resumed.room)).toBe(false);
    const taken = new HostSession({ code: 'NEWCO', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: host.room, mode: 'takeover', hostSeat: 0, scheduler: sched });
    expect(isPaused(taken.room)).toBe(false);
  });
});
