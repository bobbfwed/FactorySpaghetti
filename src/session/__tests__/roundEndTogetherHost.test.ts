// The host at a round end taken together (RULES_CHANGES.md #61): every seat that has not finished
// moves at the same time, the host names the player of a round-end move from the seat that sent it,
// each person has their own time limit, bots act alongside, re-sent moves and a host change keep
// every move exactly once, and the round-end record travels with the game (saves, files, links, a
// host change). In-memory transport throughout.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { BoardPiece, GameState, Material, Player, PlayerId } from '../../engine/state';
import { applyAction, createGame, legalActions } from '../../engine';
import { ROUND_END_PROCEDURE } from '../../engine/config';
import { recomputeBonuses } from '../../engine/rules/scoring';
import { withRoundEndRecord, withoutRoundEndRecord } from '../../engine/rules/roundEndTogether';
import { HostSession } from '../hostSession';
import { ClientSession, promoteToHost } from '../clientSession';
import type { Room, RoomSettings } from '../room';
import { memoryPair } from '../memoryConn';
import { packLink, parseSaveFile, serializeSaveFile, toSave, unpackLink, validateSave } from '../save';
import { journalEnd, replayTo } from '../journal';
import { roundEndSeats, seatMayAct, seatsMayAct } from '../roundEndSeats';
import type { Joined } from './helpers';
import { ManualScheduler, findState, playingRoom, rejoin, settle } from './helpers';

const DEFAULT = ROUND_END_PROCEDURE.together;
beforeEach(() => { ROUND_END_PROCEDURE.together = true; });
afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });

const ANN = 0, BEA = 1, CAL = 2;
const END: Action = { type: 'END_ACTIONS' };
const inv = (ore = 0, plate = 0, sphere = 0, tesseract = 0): Record<Material, number> => ({ ore, plate, sphere, tesseract });

/** A building far from the Mine (nothing flows into it). */
function building(id: string, owner: PlayerId | null, module: number, q: number): BoardPiece {
  return {
    id, type: 'plateFact', coord: { q, r: 0 }, rotation: 0,
    claims: owner === null ? [] : [{ ownerId: owner, controlModule: module }],
    input: { slots: [null], teleporters: [] }, output: { slots: [null], teleporters: [] },
  };
}

/**
 * A 3-player round end at its start (round-end order Ann, Bea, Cal), on Mine 1 plus a building of
 * each player and two unclaimed ones (u, v); each player has two free upgrades and a Plate.
 */
function roundEndGame(patch: (p: Player) => Partial<Player> = () => ({})): GameState {
  const g = createGame(1, 3);
  return withRoundEndRecord(recomputeBonuses({
    ...g,
    board: [g.board.find(p => p.id === 'mine-1')!, building('a', ANN, 3, 50), building('b', BEA, 3, 53), building('c', CAL, 3, 56),
      building('u', null, 0, 60), building('v', null, 0, 63)],
    turnOrder: [ANN, BEA, CAL], activePlayerIndex: 0, phase: 'roundEnd', round: 3,
    players: g.players.map(p => ({
      ...p, controlModules: [1, 2, 4, 5, 6, 7, 8], inventory: inv(0, 1), freeUpgradesRemaining: 2, freeUpgradePieceId: null,
      freeActionCredits: 0, freeClaimUsed: false, meepleOnPieceId: null, meepleSlotIndex: null, ...patch(p),
    })),
  }));
}

interface Table { host: HostSession; sched: ManualScheduler; ann: ClientSession; bea: Joined; cal: Joined }

function joinOn(host: HostSession, sched: ManualScheduler, name: string, token: string): Joined {
  const [hostEnd, clientEnd] = memoryPair();
  host.accept(hostEnd);
  return { client: new ClientSession(clientEnd, { name, token, scheduler: sched, now: (): number => sched.now() }), hostEnd, clientEnd };
}

/** Ann hosts; Bea and Cal join (Cal may be a bot). */
async function table(game: GameState, settings: Partial<RoomSettings> = {}, calKind: 'human' | 'bot' = 'human'): Promise<Table> {
  const sched = new ManualScheduler();
  const room = playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }, { kind: calKind, name: 'Cal' }], ANN,
    { awayPolicy: 'wait', botDelayMs: 0, factoryOpTimeoutMs: 0, ...settings });
  const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: ANN, scheduler: sched });
  const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789', scheduler: sched, now: (): number => sched.now() });
  const bea = joinOn(host, sched, 'Bea', 'tok-bea-0123456789');
  const cal = calKind === 'human' ? joinOn(host, sched, 'Cal', 'tok-cal-0123456789') : (null as unknown as Joined);
  for (let i = 0; i < 3; i++) await settle();
  return { host, sched, ann, bea, cal };
}

const up = (pieceId: string, from: number, to: number): Action => ({ type: 'UPGRADE_BUILDING', pieceId, oldModule: from, newModule: to, freeCredits: to - from });
const exchange: Action = { type: 'EXCHANGE_MATERIALS', give: 'plate' };
const by = (a: Action, p: number): Action => ({ ...a, by: p as PlayerId }) as Action;

/** Applies moves straight through the engine. */
function engine(s: GameState, moves: Action[]): GameState {
  return moves.reduce((acc, m) => {
    const r = applyAction(acc, m);
    if (!r.ok) throw new Error(`${JSON.stringify(m)}: ${r.error.code}`);
    return r.state;
  }, s);
}

describe('every seat moves at the same time', () => {
  it('moves from three players in any order are all accepted; the room ends where the engine does', async () => {
    const game = roundEndGame();
    const t = await table(game);
    // The pointer is Ann, but Cal and Bea move first; nobody names a player: the host does.
    expect(await t.cal.client.act(up('c', 3, 4))).toEqual({ ok: true });
    expect(await t.bea.client.act(exchange)).toEqual({ ok: true });
    expect(await t.ann.act(up('a', 3, 5))).toEqual({ ok: true });
    expect(await t.cal.client.act(END)).toEqual({ ok: true });
    expect(t.host.room.game!.activePlayerIndex).toBe(0); // Ann has not finished
    expect(await t.bea.client.act(END)).toEqual({ ok: true });
    expect(await t.ann.act(END)).toEqual({ ok: true });
    await settle();
    const g = t.host.room.game!;
    expect(g.phase).toBe('placePiece');
    expect(g).toEqual(engine(game, [by(up('c', 3, 4), CAL), by(exchange, BEA), by(up('a', 3, 5), ANN), by(END, CAL), by(END, BEA), by(END, ANN)]));
    // The journal holds each move with its player; it replays to the room's game.
    const moves = t.host.journal!.moves;
    expect(moves.map(m => (m as { by?: number }).by)).toEqual([CAL, BEA, ANN, CAL, BEA, ANN]);
    expect(replayTo(t.host.journal!, journalEnd(t.host.journal!))).toEqual(g);
    // The log names the mover.
    const logOf = (seq: number): { seat: number | null; text: string } => t.host.room.log.find(e => e.seq === seq)!;
    expect(logOf(1)).toMatchObject({ seat: CAL });
    expect(logOf(1).text.startsWith('Cal ')).toBe(true);
    expect(logOf(2)).toMatchObject({ seat: BEA });
    expect(logOf(2).text.startsWith('Bea ')).toBe(true);
    t.host.dispose();
  });

  it('refuses a finished seat, a claim that waits and a move naming someone else, with the engine\'s codes', async () => {
    const game = roundEndGame(() => ({ freeActionCredits: 2 }));
    const t = await table(game);
    const claim: Action = { type: 'CLAIM_BUILDING', pieceId: 'u', controlModule: 1, fromFreeClaim: true };
    const code = async (c: ClientSession, a: Action): Promise<string | null> => { const r = await c.act(a); return r.ok ? null : r.error.code; };
    expect(await code(t.bea.client, claim)).toBe('CLAIM_WAITS');
    expect(await code(t.bea.client, by(exchange, CAL))).toBe('NOT_YOUR_MOVE');
    expect(await code(t.cal.client, END)).toBeNull();
    expect(await code(t.cal.client, exchange)).toBe('ROUND_END_FINISHED');
    // Ann claims: Bea's claim no longer waits.
    expect(await code(t.ann, claim)).toBeNull();
    expect(await code(t.bea.client, { ...claim, pieceId: 'v' } as Action)).toBeNull();
    // The helper for the interface and the app.
    const seats = roundEndSeats(t.host.room.game)!;
    expect(seats.pointer).toBe(ANN);
    expect(seats.seats.map(s => s.finished)).toEqual([false, false, true]);
    expect(seatMayAct(t.host.room.game, CAL)).toBe(false);
    expect(seatsMayAct(t.host.room.game)).toEqual([ANN, BEA]);
    t.host.dispose();
  });
});

describe('one time limit per seat', () => {
  it('starts with the full time for every person, restarts only on the seat\'s own move, and ends only that seat', async () => {
    const t = await table(roundEndGame());
    const t0 = t.sched.now();
    expect(t.host.room.roundEndDeadlines).toEqual([t0 + 40_000, t0 + 40_000, t0 + 40_000]);
    expect(t.host.room.roundEndDeadline).toBe(t0 + 40_000);
    expect(t.bea.client.room!.roundEndDeadlines).toEqual(t.host.room.roundEndDeadlines);
    await t.sched.advance(25_000);
    expect(await t.cal.client.act(up('c', 3, 4))).toEqual({ ok: true });
    await settle();
    expect(t.host.room.roundEndDeadlines).toEqual([t0 + 40_000, t0 + 40_000, t0 + 45_000]);
    expect(t.host.room.roundEndDeadline).toBe(t0 + 40_000); // the earliest
    await t.sched.advance(15_000); // 40 s: Ann and Bea time out, Cal goes on
    const g = t.host.room.game!;
    expect(roundEndSeats(g)!.seats.map(s => s.finished)).toEqual([true, true, false]);
    expect(g.activePlayerIndex).toBe(2);
    expect(t.host.room.log.some(e => e.text === "Ann's round-end steps timed out.")).toBe(true);
    expect(t.host.room.log.some(e => e.text === "Bea's round-end steps timed out.")).toBe(true);
    expect(t.host.room.roundEndDeadlines).toEqual([null, null, t0 + 45_000]);
    expect(t.host.room.roundEndDeadline).toBe(t0 + 45_000);
    await t.sched.advance(5_000);
    expect(t.host.room.game!.phase).toBe('placePiece');
    expect(t.host.room.roundEndDeadlines).toBeUndefined();
    expect(t.host.room.roundEndDeadline).toBeNull();
    t.host.dispose();
  });

  it('no limit while a claim waits; the full time when it no longer waits', async () => {
    const t = await table(roundEndGame(p => ({ freeActionCredits: p.id === CAL ? 0 : 2 })));
    const t0 = t.sched.now();
    expect(t.host.room.roundEndDeadlines).toEqual([t0 + 40_000, null, t0 + 40_000]);
    await t.sched.advance(5_000);
    expect(await t.ann.act({ type: 'CLAIM_BUILDING', pieceId: 'u', controlModule: 1, fromFreeClaim: true })).toEqual({ ok: true });
    await settle();
    expect(t.host.room.roundEndDeadlines).toEqual([t0 + 25_000, t0 + 45_000, t0 + 40_000]);
    t.host.dispose();
  });

  it('bots have none, and with the limit switched off nobody has one', async () => {
    const withBot = await table(roundEndGame(), {}, 'bot');
    await withBot.sched.flushDue();
    expect(withBot.host.room.roundEndDeadlines![CAL]).toBeNull();
    withBot.host.dispose();
    const off = await table(roundEndGame(), { roundEndTimeoutMs: 0 });
    expect(off.host.room.roundEndDeadlines).toEqual([null, null, null]);
    expect(off.host.room.roundEndDeadline).toBeNull();
    off.host.dispose();
  });
});

describe('bots act alongside', () => {
  it('a bot seat makes its round-end moves before the pointer reaches it', async () => {
    const t = await table(roundEndGame(), {}, 'bot');
    for (let i = 0; i < 5; i++) { await t.sched.flushDue(); await settle(); }
    const g = t.host.room.game!;
    expect(g.phase).toBe('roundEnd');
    expect(g.activePlayerIndex).toBe(0); // Ann has not moved
    expect(roundEndSeats(g)!.seats[CAL]!.finished).toBe(true);
    expect(t.host.room.log.some(e => e.text.includes('found no move'))).toBe(false);
    t.host.dispose();
  });

  it('a whole game played by bots finishes every round end, with no refused bot move', async () => {
    const sched = new ManualScheduler();
    const game = createGame(31, 4);
    const room = playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'bot', name: 'B' }, { kind: 'bot', name: 'C' }, { kind: 'bot', name: 'D' }], 0,
      { botDelayMs: 0, factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0 });
    room.seats[0] = { ...room.seats[0]!, autopilot: true, botId: 'medium' };
    const host = new HostSession({ code: 'ROOMB', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched });
    sched.runUntil(() => host.room.phase === 'finished' || (host.room.game?.round ?? 0) >= 6);
    expect(host.room.game!.round).toBeGreaterThanOrEqual(6);
    expect(host.room.log.some(e => e.text.includes('found no move'))).toBe(false);
    host.dispose();
  }, 60_000);
});

describe('re-sent moves', () => {
  it('a move the host never got is still taken after others moved; one it took is not taken twice', async () => {
    const t = await table(roundEndGame());
    // Bea's move never reaches the host; meanwhile Cal moves.
    t.bea.hostEnd.dropIncoming = true;
    const pending = t.bea.client.act(up('b', 3, 4));
    await settle();
    expect(await t.cal.client.act(up('c', 3, 4))).toEqual({ ok: true });
    // Bea's connection comes back: her move is sent again (a re-send at an older move number).
    t.bea.clientEnd.close();
    await settle();
    rejoin(t.host, t.bea);
    for (let i = 0; i < 4; i++) await settle();
    expect(await pending).toEqual({ ok: true });
    const seqBefore = t.host.room.seq;
    expect(t.host.room.game!.board.find(p => p.id === 'b')!.claims[0]!.controlModule).toBe(4);
    // A move the host applied but whose answer was lost: sent again, acknowledged, applied once.
    t.cal.clientEnd.dropIncoming = true;
    const second = t.cal.client.act(exchange);
    await settle();
    expect(t.host.room.seq).toBe(seqBefore + 1);
    t.cal.clientEnd.close();
    await settle();
    rejoin(t.host, t.cal);
    for (let i = 0; i < 4; i++) await settle();
    expect(await second).toEqual({ ok: true });
    expect(t.host.room.seq).toBe(seqBefore + 1);
    t.host.dispose();
  });
});

// ── The record travels with the game (review of part 1, item 1) ───────────────────────────────

/**
 * A real 3-player round-end start, set up so that the first player (P0) holds The Investor with a
 * 10 and has 3 Tesseracts, and the third (P2) has a 9 it can upgrade to 11 with two free upgrades.
 * One at a time, P0's next move wins; P2's upgrade must not count before P0 and P1 have finished.
 */
function investorCase(): { game: GameState; p0: PlayerId; p2: PlayerId; p2Building: string } {
  const s = findState(3, x => x.phase === 'roundEnd' && x.activePlayerIndex === 0 && x.round >= 3
    && x.turnOrder.every(p => x.board.some(b => b.type !== 'mine' && b.claims.some(c => c.ownerId === p))));
  const [p0, , p2] = s.turnOrder as [PlayerId, PlayerId, PlayerId];
  const own = (p: PlayerId): string => s.board.find(b => b.type !== 'mine' && b.type !== 'blank' && b.claims.some(c => c.ownerId === p))!.id;
  const b0 = own(p0);
  const b2 = own(p2);
  const board = s.board.map(b => ({
    ...b,
    claims: b.claims.map((c, i) => {
      if (b.id === b0 && i === 0) return { ...c, controlModule: 10 };
      if (b.id === b2 && i === 0) return { ...c, controlModule: 9 };
      return { ...c, controlModule: Math.min(c.controlModule, 5) };
    }),
  }));
  const inPlay = (p: PlayerId): number[] => board.flatMap(b => b.claims.filter(c => c.ownerId === p).map(c => c.controlModule));
  const players = s.players.map(p => ({
    ...p,
    controlModules: Array.from({ length: 18 }, (_, i) => i + 1).filter(m => !inPlay(p.id).includes(m)),
    inventory: p.id === p0 ? { ...p.inventory, plate: Math.max(1, p.inventory.plate), tesseract: 3 } : { ...p.inventory, tesseract: 0 },
    freeUpgradesRemaining: p.id === p2 ? 2 : p.freeUpgradesRemaining,
    freeUpgradePieceId: null,
  }));
  const game = withRoundEndRecord(withoutRoundEndRecord(recomputeBonuses({ ...s, board, players })));
  expect(game.players[p0]!.bonusTesseracts.investor).toBe(true);
  return { game, p0, p2, p2Building: b2 };
}

describe('the round-end record travels with the game', () => {
  function afterParallelUpgrade(): { game: GameState; p0: PlayerId } {
    const { game, p0, p2, p2Building } = investorCase();
    const upgraded = engine(game, [by(up(p2Building, 9, 11), p2)]);
    expect(upgraded.players[p0]!.bonusTesseracts.investor).toBe(true);
    // Without the record the upgrade would count at once and P0's move would not win: the case matters.
    const lost = engine(withoutRoundEndRecord(upgraded), [by(exchange, p0)]);
    expect(lost.gameOver).toBe(false);
    return { game: upgraded, p0 };
  }
  const wins = (g: GameState, p0: PlayerId): void => {
    const after = engine(g, [by(exchange, p0)]);
    expect(after.gameOver).toBe(true);
    expect(after.winner).toBe(p0);
  };
  const roomOf = (g: GameState): Room => playingRoom(g, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }, { kind: 'human', name: 'Cal' }], 0);

  it('(a) through a save file', () => {
    const { game, p0 } = afterParallelUpgrade();
    const back = parseSaveFile(serializeSaveFile(toSave(roomOf(game), { savedAt: 1, app: 'test' }))).room.game!;
    expect(back.roundEnd).toEqual(game.roundEnd);
    wins(back, p0);
  });

  it('(b) through a save link (compact, layout revision 3)', async () => {
    const { game, p0 } = afterParallelUpgrade();
    const link = await packLink(toSave(roomOf(game), { savedAt: 1, app: 'test' }, { forLink: true }));
    expect(link.startsWith('v2.')).toBe(true);
    const back = validateSave(await unpackLink(link)).room.game!;
    expect(back.roundEnd).toEqual(game.roundEnd);
    wins(back, p0);
  });

  it('(c) through a host change in the middle of the round end', async () => {
    const { game, p0, p2, p2Building } = investorCase();
    const names = ['Ann', 'Bea', 'Cal'];
    const sched = new ManualScheduler();
    // The host is the second player; the first (P0) and the third (P2) play on other devices.
    const hostSeat = game.turnOrder[1]!;
    const seats = [0, 1, 2].map(i => ({ kind: 'human' as const, name: names[i]! }));
    const room = playingRoom(game, seats, hostSeat, { roundEndTimeoutMs: 0, factoryOpTimeoutMs: 0, awayPolicy: 'wait' });
    const host = new HostSession({ code: 'ROOMC', hostName: names[hostSeat]!, hostToken: 'tok-host-0123456789', room, mode: 'takeover', hostSeat, scheduler: sched });
    const host0 = host.connectLocal();
    new ClientSession(host0, { name: names[hostSeat]!, token: 'tok-host-0123456789', scheduler: sched });
    const d0 = joinOn(host, sched, names[p0]!, `tok-p${p0}-0123456789`);
    const d2 = joinOn(host, sched, names[p2]!, `tok-p${p2}-0123456789`);
    for (let i = 0; i < 3; i++) await settle();
    expect(await d2.client.act(up(p2Building, 9, 11))).toEqual({ ok: true });
    await settle();
    expect(d0.client.room!.game!.roundEnd).toEqual(host.room.game!.roundEnd);
    // The host's tab closes; P0's device takes over with its copy of the room.
    host.dispose();
    await settle();
    const next = promoteToHost(d0.client.room!, p0, { hostToken: `tok-p${p0}-0123456789`, scheduler: sched, journal: d0.client.journal });
    d0.client.reattach(next.connectLocal());
    rejoin(next, d2);
    for (let i = 0; i < 4; i++) await settle();
    expect(next.room.game!.roundEnd).toEqual(engine(game, [by(up(p2Building, 9, 11), p2)]).roundEnd);
    expect(await d0.client.act(exchange)).toEqual({ ok: true });
    await settle();
    expect(next.room.game!.gameOver).toBe(true);
    expect(next.room.game!.winner).toBe(p0);
    next.dispose();
  }, 60_000);

  it('a bad record in a save is dropped; an older save without it continues', () => {
    const { game } = afterParallelUpgrade();
    const save = toSave(roomOf(game), { savedAt: 1, app: 'test' });
    const bad = JSON.parse(JSON.stringify(save)) as { room: { game: { roundEnd: unknown } } };
    bad.room.game.roundEnd = { done: [7], base: [] };
    expect(validateSave(bad).room.game!.roundEnd).toBeUndefined();
    // A save from before the record (one at a time, the second player in turn): it plays on.
    const old = roomOf({ ...withoutRoundEndRecord(roundEndGame()), activePlayerIndex: 1 });
    const loaded = validateSave(JSON.parse(JSON.stringify(toSave(old, { savedAt: 1, app: 'test' })))).room.game!;
    expect(loaded.roundEnd).toBeUndefined();
    expect(legalActions(loaded, ANN)).toEqual([]);
    expect(engine(loaded, [by(up('c', 3, 4), CAL), by(END, BEA)]).activePlayerIndex).toBe(2);
  });
});

describe('replays', () => {
  it('a game recorded without players named (one at a time) replays to the same end', async () => {
    const t = await table(roundEndGame());
    for (const [c, a] of [[t.ann, up('a', 3, 4)], [t.ann, END], [t.bea.client, END], [t.cal.client, exchange], [t.cal.client, END]] as const) {
      expect(await c.act(a)).toEqual({ ok: true });
    }
    const j = t.host.journal!;
    const plain = { ...j, moves: j.moves.map(m => ({ ...m, by: undefined }) as unknown as Action) };
    expect(replayTo(JSON.parse(JSON.stringify(plain)), journalEnd(j))).toEqual(t.host.room.game);
    t.host.dispose();
  });
});
