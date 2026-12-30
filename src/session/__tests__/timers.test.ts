import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import type { BoardPiece, GameState } from '../../engine/state';
import type { Action } from '../../engine/actions';
import { applyAction, legalActions } from '../../engine';
import { FACTORY_OP_TIMEOUT_MS, ROUND_END_FOLLOW_UP_MS, ROUND_END_TIMEOUT_MS, ROUND_END_PROCEDURE } from '../../engine/config';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import type { RoomSettings } from '../room';
import { activeSeat, defaultSettings, roundEndAfterMoveMs, roundEndFollowUpMs } from '../room';
import { ManualScheduler, findState, join, playingRoom, settle } from './helpers';

async function host2(game: GameState, hostSeat: number, settings: Partial<RoomSettings>): Promise<{ host: HostSession; ann: ClientSession; bea: ClientSession; sched: ManualScheduler }> {
  const sched = new ManualScheduler();
  const names = hostSeat === 0 ? ['Ann', 'Bea'] : ['Bea', 'Ann'];
  const room = playingRoom(game, names.map(name => ({ kind: 'human' as const, name })), hostSeat,
    { awayPolicy: 'wait', botDelayMs: 0, ...settings });
  const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat, scheduler: sched });
  const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789', now: (): number => sched.now() });
  const bea = join(host, 'Bea', 'tok-bea-0123456789').client;
  await settle();
  return { host, ann, bea, sched };
}

// A roll on the active player's turn activated the other player's factory (factories only: a Power
// Plant always runs, so its owner cannot skip it).
// `runnable`: the owner can run it now as it is (an OPERATE_BUILDING without a supply is among their moves).
const offTurnState = (runnable = false): GameState => findState(2, s => s.phase === 'actions'
  && s.pendingFactoryOps.some(e => e.ownerId !== activeSeat(s))
  && s.pendingFactoryOps.every(e => e.ownerId === activeSeat(s) || s.board.find(b => b.id === e.pieceId)?.type !== 'powerPlant')
  && (!runnable || s.pendingFactoryOps.some(e => e.ownerId !== activeSeat(s)
    && legalActions(s, e.ownerId).some(a => a.type === 'OPERATE_BUILDING' && a.pieceId === e.pieceId && !a.supply?.length))));

// A round-end turn where the player has something to do besides ending it.
const roundEndState = (): GameState => findState(2, s => s.phase === 'roundEnd'
  && legalActions(s, activeSeat(s)!).some(a => a.type !== 'END_ACTIONS'));

describe('off-turn operate-or-skip timer', () => {
  it('answers for an off-turn owner who does not choose in time (operate when affordable)', async () => {
    const game = offTurnState(true);
    const active = activeSeat(game)!;
    const owner = 1 - active;
    const { host, ann, sched } = await host2(game, active, { factoryOpTimeoutMs: 8000, roundEndTimeoutMs: 0 });
    const start = sched.now();
    expect(host.room.opDeadline).toBe(start + 8000);
    expect(ann.msLeft(host.room.opDeadline)).toBe(8000);

    await sched.advance(7999);
    expect(host.room.game!.pendingFactoryOps.some(e => e.ownerId === owner)).toBe(true);
    expect(ann.msLeft(ann.room!.opDeadline)).toBe(1);

    await sched.advance(1);
    const g = host.room.game!;
    expect(g.pendingFactoryOps.some(e => e.ownerId === owner)).toBe(false);
    expect(host.room.opDeadline).toBeNull();
    expect(host.room.log.some(e => e.text === 'Bea did not choose in time.')).toBe(true);
    expect(host.room.log.some(e => e.seat === owner && /^Bea ran the /.test(e.text))).toBe(true);
    expect(host.room.lastEvents).toContainEqual({ kind: 'timeout', seat: owner, what: 'factory-op' });
  });

  it('does not run for the active player\'s own activations', async () => {
    const game = findState(2, s => s.phase === 'actions' && s.pendingFactoryOps.length > 0
      && s.pendingFactoryOps.every(e => e.ownerId === activeSeat(s)));
    const active = activeSeat(game)!;
    // (The time limit for each step covers them: stepTimer.test.ts. Off here.)
    const { host, sched } = await host2(game, active, { factoryOpTimeoutMs: 8000, roundEndTimeoutMs: 0, stepTimeoutMs: 0 });
    expect(host.room.opDeadline).toBeNull();
    const before = JSON.stringify(host.room.game);
    await sched.advance(10 * 60_000);
    expect(JSON.stringify(host.room.game)).toBe(before);
    expect(host.room.log.some(e => e.text.includes('did not choose'))).toBe(false);
  });

  it('does not run when disabled', async () => {
    const game = offTurnState();
    const active = activeSeat(game)!;
    const { host, sched } = await host2(game, active, { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0 });
    expect(host.room.opDeadline).toBeNull();
    const before = JSON.stringify(host.room.game);
    await sched.advance(10 * 60_000);
    expect(JSON.stringify(host.room.game)).toBe(before);
    expect(sched.pending).toBe(0);
  });

  it('is cancelled when the owner answers in time', async () => {
    const game = offTurnState();
    const active = activeSeat(game)!;
    const owner = 1 - active;
    const { host, bea, sched } = await host2(game, active, { factoryOpTimeoutMs: 8000, roundEndTimeoutMs: 0 });
    await sched.advance(5000);
    for (const e of host.room.game!.pendingFactoryOps.filter(p => p.ownerId === owner)) {
      expect(await bea.act({ type: 'SKIP_FACTORY_ROLL', pieceId: e.pieceId })).toEqual({ ok: true });
    }
    expect(host.room.opDeadline).toBeNull();
    const seq = host.room.seq;
    await sched.advance(60_000);
    expect(host.room.seq).toBe(seq);
    expect(host.room.log.some(e => e.text.includes('did not choose'))).toBe(false);
  });

  it('skips when running the factory is not affordable', async () => {
    const found = offTurnState();
    const owner = 1 - activeSeat(found)!;
    // The owner has spent their Power Tokens since the roll: operating is no longer possible.
    const game: GameState = { ...found, players: found.players.map(p => (p.id === owner ? { ...p, powerTokens: 0 } : p)) };
    const { host, sched } = await host2(game, activeSeat(game)!, { factoryOpTimeoutMs: 8000, roundEndTimeoutMs: 0 });
    await sched.advance(8000);
    expect(host.room.game!.pendingFactoryOps.some(e => e.ownerId === owner)).toBe(false);
    expect(host.room.log.some(e => e.seat === owner && /^Bea chose not to run the /.test(e.text))).toBe(true);
    expect(host.room.log.some(e => e.text === 'Bea did not choose in time.')).toBe(true);
    expect(host.room.game!.players[owner]!.powerTokens).toBe(0);
  });

  // RULES_CHANGES.md #45: what goes through an input teleporter is the owner's choice, so the
  // default never takes it: a building with an empty input is skipped, a Power Plant runs with
  // nothing supplied.
  it('never takes materials from the inventory through an input teleporter', async () => {
    const found = offTurnState();
    const active = activeSeat(found)!;
    const owner = (1 - active) as 0 | 1;
    const tpf: BoardPiece = {
      id: 'tpf', type: 'plateFact', coord: { q: 60, r: 0 }, rotation: 0, claims: [{ ownerId: owner, controlModule: 9 }],
      input: { slots: [null], teleporters: [owner] }, output: { slots: [null], teleporters: [] },
    };
    const tpp: BoardPiece = {
      id: 'tpp', type: 'powerPlant', coord: { q: 62, r: 0 }, rotation: 0, claims: [{ ownerId: owner, controlModule: 9 }],
      input: { slots: [null], teleporters: [owner] }, output: null,
    };
    const inventory = { ore: 3, plate: 1, sphere: 1, tesseract: 0 };
    const game: GameState = {
      ...found,
      board: [...found.board, tpf, tpp],
      // The two buildings take the place of two pieces of the first stack, so the pieces add up.
      stacks: [{ ...found.stacks[0], pieces: found.stacks[0].pieces.slice(2) }, found.stacks[1], found.stacks[2]],
      pendingFactoryOps: [{ pieceId: 'tpf', ownerId: owner }, { pieceId: 'tpp', ownerId: owner }],
      players: found.players.map(p => (p.id === owner ? { ...p, powerTokens: 4, inventory } : p)),
    };
    expect(legalActions(game, owner).filter(a => a.type === 'OPERATE_BUILDING' && a.pieceId === 'tpf'))
      .toEqual([{ type: 'OPERATE_BUILDING', pieceId: 'tpf', ownerId: owner, supply: ['ore'] }]);
    const { host, sched } = await host2(game, active, { factoryOpTimeoutMs: 8000, roundEndTimeoutMs: 0 });
    await sched.advance(8000);
    const g = host.room.game!;
    expect(g.pendingFactoryOps).toEqual([]);
    expect(g.players[owner]!.inventory).toEqual(inventory);
    expect(g.players[owner]!.powerTokens).toBe(5); // the Power Plant ran with nothing supplied
    expect(g.board.find(p => p.id === 'tpf')!.output!.slots).toEqual([null]); // skipped
  });

  it('also answers for an owner who is away', async () => {
    const game = offTurnState();
    const active = activeSeat(game)!;
    const owner = 1 - active;
    const sched = new ManualScheduler();
    const room = playingRoom(game, active === 0
      ? [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }]
      : [{ kind: 'human', name: 'Bea' }, { kind: 'human', name: 'Ann' }], active,
    { awayPolicy: 'wait', botDelayMs: 0, factoryOpTimeoutMs: 8000, roundEndTimeoutMs: 0 });
    const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: active, scheduler: sched });
    new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
    await settle();
    expect(host.room.seats[owner]).toMatchObject({ connected: false, autopilot: false }); // Bea never came back
    await sched.advance(8000);
    expect(host.room.game!.pendingFactoryOps.some(e => e.ownerId === owner)).toBe(false);
    expect(host.room.lastEvents).toContainEqual({ kind: 'timeout', seat: owner, what: 'factory-op' });
  });
});

describe('timer lengths', () => {
  it('defaults to 16 s for the operate timer and 40 s, then 20 s, for the round-end timer', () => {
    expect(FACTORY_OP_TIMEOUT_MS).toBe(16_000);
    expect(ROUND_END_TIMEOUT_MS).toBe(40_000);
    expect(ROUND_END_FOLLOW_UP_MS).toBe(20_000);
    expect(defaultSettings()).toMatchObject({ factoryOpTimeoutMs: FACTORY_OP_TIMEOUT_MS, roundEndTimeoutMs: ROUND_END_TIMEOUT_MS });
    expect(roundEndFollowUpMs(ROUND_END_TIMEOUT_MS)).toBe(20_000);
    // The same follow-up whatever the first wait, never longer than the setting, and off stays off.
    expect(roundEndFollowUpMs(600_000)).toBe(ROUND_END_FOLLOW_UP_MS);
    expect(roundEndFollowUpMs(60_000)).toBe(ROUND_END_FOLLOW_UP_MS);
    expect(roundEndFollowUpMs(20_000)).toBe(20_000);
    expect(roundEndFollowUpMs(15_000)).toBe(15_000);
    expect(roundEndFollowUpMs(3_000)).toBe(3_000);
    expect(roundEndFollowUpMs(0)).toBe(0);
    expect(roundEndFollowUpMs(-1)).toBe(0);
    // After a move: what was left, and at least the follow-up.
    expect(roundEndAfterMoveMs(180_000, 150_000)).toBe(150_000);
    expect(roundEndAfterMoveMs(180_000, 5_000)).toBe(20_000);
    expect(roundEndAfterMoveMs(15_000, 2_000)).toBe(15_000);
    expect(roundEndAfterMoveMs(0, 9_000)).toBe(0);
  });

  it('runs the operate timer for 16 s with the default settings', async () => {
    const game = offTurnState();
    const active = activeSeat(game)!;
    const owner = 1 - active;
    const { host, ann, sched } = await host2(game, active, { roundEndTimeoutMs: 0 });
    expect(host.room.settings.factoryOpTimeoutMs).toBe(16_000);
    expect(host.room.opDeadline).toBe(sched.now() + 16_000);
    expect(ann.room!.opDeadline).toBe(host.room.opDeadline);
    await sched.advance(15_999);
    expect(host.room.game!.pendingFactoryOps.some(e => e.ownerId === owner)).toBe(true);
    await sched.advance(1);
    expect(host.room.game!.pendingFactoryOps.some(e => e.ownerId === owner)).toBe(false);
    expect(host.room.lastEvents).toContainEqual({ kind: 'timeout', seat: owner, what: 'factory-op' });
  });
});

// The one-at-a-time round end (ROUND_END_PROCEDURE.together off): one timer, for the active seat.
// The per-seat limits of a round end taken together (#61): roundEndTogetherHost.test.ts.
describe('round-end idle timer', () => {
  const DEFAULT = ROUND_END_PROCEDURE.together;
  beforeEach(() => { ROUND_END_PROCEDURE.together = false; });
  afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });
  /** The round-end turn has not ended yet (same round, same player, still the round end). */
  const sameTurn = (host: HostSession, round: number, index: number): boolean => {
    const g = host.room.game!;
    return g.phase === 'roundEnd' && g.round === round && g.activePlayerIndex === index;
  };
  /** A move of the active player's that leaves their round-end turn open for another move. */
  const keepGoing = (s: GameState): Action | undefined => {
    const me = activeSeat(s)!;
    return legalActions(s, me).find(a => {
      if (a.type === 'END_ACTIONS') return false;
      const r = applyAction(s, a);
      return r.ok && r.state.phase === 'roundEnd' && activeSeat(r.state) === me
        && legalActions(r.state, me).some(b => b.type !== 'END_ACTIONS');
    });
  };
  // A round-end turn with room for two moves that each leave it open.
  const twoMoveState = (): GameState => findState(2, s => {
    if (s.phase !== 'roundEnd') return false;
    const first = keepGoing(s);
    const after = first && applyAction(s, first);
    return !!after && after.ok && keepGoing(after.state) !== undefined;
  });

  async function roundEndHost(settings: Partial<RoomSettings>): Promise<Awaited<ReturnType<typeof host2>> & { active: number; round: number; index: number }> {
    const game = twoMoveState();
    const active = activeSeat(game)!;
    const h = await host2(game, 1 - active, { factoryOpTimeoutMs: 0, ...settings });
    return { ...h, active, round: game.round, index: game.activePlayerIndex };
  }

  /** The deadline the host armed is the one in the room every device received. */
  function deadlineShared(host: HostSession, ann: ClientSession, bea: ClientSession): void {
    expect(ann.room!.roundEndDeadline).toBe(host.room.roundEndDeadline);
    expect(bea.room!.roundEndDeadline).toBe(host.room.roundEndDeadline);
  }

  it('ends a round-end turn with no move after 40 s, not before', async () => {
    const { host, ann, bea, sched, active, round, index } = await roundEndHost({});
    expect(host.room.settings.roundEndTimeoutMs).toBe(ROUND_END_TIMEOUT_MS);
    expect(host.room.roundEndDeadline).toBe(sched.now() + 40_000);
    deadlineShared(host, ann, bea);
    expect(ann.msLeft(ann.room!.roundEndDeadline)).toBe(40_000);

    await sched.advance(39_900);
    expect(sameTurn(host, round, index)).toBe(true);
    expect(host.room.log.some(e => e.text.includes('timed out'))).toBe(false);

    await sched.advance(100);
    expect(sameTurn(host, round, index)).toBe(false);
    expect(host.room.log.some(e => e.text === "Bea's round-end turn timed out.")).toBe(true);
    expect(host.room.lastEvents).toContainEqual({ kind: 'timeout', seat: active, what: 'round-end' });
  });

  it('leaves at least 20 s after each move made late', async () => {
    const { host, ann, bea, sched, round, index } = await roundEndHost({});
    await sched.advance(30_000);
    expect(await bea.act(keepGoing(host.room.game!)!)).toEqual({ ok: true });
    await settle();
    expect(sameTurn(host, round, index)).toBe(true);
    expect(host.room.roundEndDeadline).toBe(sched.now() + 20_000);
    deadlineShared(host, ann, bea);
    expect(ann.msLeft(ann.room!.roundEndDeadline)).toBe(20_000); // a fresh countdown, from full

    await sched.advance(19_999); // past the first 40 s: the move restarted the clock
    expect(sameTurn(host, round, index)).toBe(true);

    // A second move restarts the follow-up countdown again.
    expect(await bea.act(keepGoing(host.room.game!)!)).toEqual({ ok: true });
    await settle();
    expect(sameTurn(host, round, index)).toBe(true);
    expect(host.room.roundEndDeadline).toBe(sched.now() + 20_000);
    deadlineShared(host, ann, bea);
    await sched.advance(19_999);
    expect(sameTurn(host, round, index)).toBe(true);
    expect(host.room.log.some(e => e.text.includes('timed out'))).toBe(false);
    await sched.advance(1);
    expect(sameTurn(host, round, index)).toBe(false);
    expect(host.room.log.some(e => e.text === "Bea's round-end turn timed out.")).toBe(true);
    // The next player's round-end turn, if one follows, starts again with the full 40 s.
    if (host.room.game!.phase === 'roundEnd') expect(host.room.roundEndDeadline).toBe(sched.now() + 40_000);
  });

  it('follows the host\'s setting: 60 s to start with, still at least 20 s after each move', async () => {
    const { host, ann, bea, sched, round, index } = await roundEndHost({ roundEndTimeoutMs: 60_000 });
    expect(host.room.roundEndDeadline).toBe(sched.now() + 60_000);
    deadlineShared(host, ann, bea);
    await sched.advance(59_000);
    expect(await bea.act(keepGoing(host.room.game!)!)).toEqual({ ok: true });
    await settle();
    expect(host.room.roundEndDeadline).toBe(sched.now() + 20_000);
    deadlineShared(host, ann, bea);
    await sched.advance(19_999);
    expect(sameTurn(host, round, index)).toBe(true);
    await sched.advance(1);
    expect(sameTurn(host, round, index)).toBe(false);
  });

  it('a setting shorter than the follow-up is used both times: 15 s, then 15 s', async () => {
    const { host, ann, bea, sched, round, index } = await roundEndHost({ roundEndTimeoutMs: 15_000 });
    expect(host.room.roundEndDeadline).toBe(sched.now() + 15_000);
    await sched.advance(10_000);
    expect(await bea.act(keepGoing(host.room.game!)!)).toEqual({ ok: true });
    await settle();
    expect(host.room.roundEndDeadline).toBe(sched.now() + 15_000);
    deadlineShared(host, ann, bea);
    await sched.advance(14_999);
    expect(sameTurn(host, round, index)).toBe(true);
    await sched.advance(1);
    expect(sameTurn(host, round, index)).toBe(false);
  });

  it('a move never takes time away: with 3 minutes set, a move after 30 s leaves 2:30', async () => {
    const { host, ann, bea, sched, round, index } = await roundEndHost({ roundEndTimeoutMs: 180_000 });
    const t0 = sched.now();
    await sched.advance(30_000);
    expect(await bea.act(keepGoing(host.room.game!)!)).toEqual({ ok: true });
    await settle();
    expect(host.room.roundEndDeadline).toBe(t0 + 180_000);
    deadlineShared(host, ann, bea);
    await sched.advance(149_999);
    expect(sameTurn(host, round, index)).toBe(true);
    await sched.advance(1);
    expect(sameTurn(host, round, index)).toBe(false);
  });

  it('is off with a setting of 0', async () => {
    const { host, sched } = await roundEndHost({ roundEndTimeoutMs: 0 });
    expect(host.room.roundEndDeadline).toBeNull();
    const before = JSON.stringify(host.room.game);
    await sched.advance(10 * 60_000);
    expect(JSON.stringify(host.room.game)).toBe(before);
    expect(sched.pending).toBe(0);
  });

  it('a saved game keeps its own timers, and its host can change them before it continues', async () => {
    const game = twoMoveState();
    const active = activeSeat(game)!;
    // A game saved before the change: the old 8 s and 20 s, on hold in its resume lobby.
    const { host, ann, sched } = await host2(game, 1 - active, { factoryOpTimeoutMs: 8_000, roundEndTimeoutMs: 20_000 });
    host.room = { ...host.room, hold: true };
    expect(await ann.configure({ factoryOpTimeoutMs: 16_000, roundEndTimeoutMs: 40_000 })).toEqual({ ok: true });
    expect(host.room.settings).toMatchObject({ factoryOpTimeoutMs: 16_000, roundEndTimeoutMs: 40_000 });
    expect(host.room.roundEndDeadline).toBeNull(); // nothing runs on hold

    expect(await ann.resumeGame()).toEqual({ ok: true });
    expect(host.room.roundEndDeadline).toBe(sched.now() + 40_000);
    // Once the game is on, only the bot speed may change.
    expect(await ann.configure({ roundEndTimeoutMs: 60_000 })).toMatchObject({ ok: false, error: { code: 'NOT_IN_LOBBY' } });
  });

  it('does nothing when disabled', async () => {
    const game = roundEndState();
    const active = activeSeat(game)!;
    const { host, sched } = await host2(game, 1 - active, { factoryOpTimeoutMs: 0, roundEndTimeoutMs: -1 });
    expect(host.room.roundEndDeadline).toBeNull();
    const before = JSON.stringify(host.room.game);
    await sched.advance(10 * 60_000);
    expect(JSON.stringify(host.room.game)).toBe(before);
  });
});
