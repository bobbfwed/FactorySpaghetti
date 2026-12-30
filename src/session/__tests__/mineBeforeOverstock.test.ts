// A dropped Mine before the Overstock Supplies pieces from the stack under it (RULES_CHANGES.md #70)
// through the session layer: time limits, a seat a bot plays, the preview the others see, the log, saves
// of app 0.2.3 made in the middle of such a placement, and a replay and a journal of the old order.

import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROUND_END_UPGRADES } from '../../engine/config';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { createGame, legalActions } from '../../engine';
import { HAND_OUT, REPORTED, activeId, bought, droneWaiting, handOut, ok, reportedAfter } from '../../engine/__tests__/mineFirstGames';
import { freeAdjacentCoord } from '../../engine/__tests__/helpers';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import { mineDropText } from '../mineDrop';
import { mayPreview } from '../preview';
import type { Room, RoomSettings } from '../room';
import { packLink, packSaveFile, readSaveFile, sameRules, toSave, unpackLink, type SaveEnvelope } from '../save';
import { journalFrom, journalMatches, replayTo } from '../journal';
import { validateReplay, verifyReplay } from '../replay';
import { describeAction } from '../describe';
import { ManualScheduler, join, playingRoom, settle } from './helpers';

const NAMES = ['Ann', 'Bea', 'Cy'];
const token = (i: number): string => `tok-${NAMES[i]!.toLowerCase()}-0123456789`;
const LIMIT = 40_000;

interface Table { host: HostSession; sched: ManualScheduler; clients: ClientSession[] }
async function table(game: GameState, settings: Partial<RoomSettings> = {}, room?: (r: Room) => Room): Promise<Table> {
  const sched = new ManualScheduler();
  let r = playingRoom(game, NAMES.map(name => ({ kind: 'human' as const, name })), 0,
    { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, stepTimeoutMs: 0, awayPolicy: 'wait', botDelayMs: 0, ...settings });
  if (room) r = room(r);
  const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: token(0), room: r, mode: 'takeover', hostSeat: 0, scheduler: sched });
  const clients = [new ClientSession(host.connectLocal(), { name: 'Ann', token: token(0) }), join(host, 'Bea', token(1)).client, join(host, 'Cy', token(2)).client];
  await settle();
  return { host, sched, clients };
}
const types = (h: HostSession): string[] => h.journal!.moves.map(m => m.type);
const lines = (h: HostSession): string[] => h.room.log.map(l => l.text);
const mine = (s: GameState): Action => legalActions(s, activeId(s)).find(a => a.type === 'PLACE_MINE')!;

// The reported position: Cy (seat 2), then Bea, have a free Overstock Supplies; Mine 2 waits.
const FREE = reportedAfter(HAND_OUT);
const BOUGHT = bought(0);

describe('time limits and bot-played seats', () => {
  it('between the rounds: each time-out makes one placement, the Mine first, and the log says so', async () => {
    const t = await table(FREE, { roundEndTimeoutMs: LIMIT });
    await t.sched.advance(LIMIT);
    expect(types(t.host)).toEqual(['PLACE_MINE']);
    expect(lines(t.host).at(-2)).toBe('Cy did not place the Mine in time.');
    expect(lines(t.host).at(-1)).toMatch(/^Cy placed the dropped Mine /);
    expect(t.host.room.game!.phase).toBe('cardDeal');
    await t.sched.advance(LIMIT);
    expect(types(t.host)).toEqual(['PLACE_MINE', 'PLACE_OVERSTOCK_PIECE']);
    expect(lines(t.host).at(-2)).toBe('Cy did not place their Overstock piece in time.');
    await t.sched.advance(5 * LIMIT);
    expect(types(t.host)).toEqual(['PLACE_MINE', ...Array.from({ length: 6 }, () => 'PLACE_OVERSTOCK_PIECE')]);
    expect(t.host.room.game!.phase).toBe('placePiece');
  });

  it('in the actions step: one time-out places the Mine and the pieces, and the turn moves on', async () => {
    const t = await table(BOUGHT, { stepTimeoutMs: LIMIT });
    await t.sched.advance(LIMIT);
    expect(types(t.host).slice(0, 5)).toEqual(['PLACE_MINE', 'PLACE_OVERSTOCK_PIECE', 'PLACE_OVERSTOCK_PIECE', 'PLACE_OVERSTOCK_PIECE', 'END_ACTIONS']);
  });

  for (const [where, game] of [['between the rounds', FREE], ['in the actions step', BOUGHT]] as const) {
    it(`a seat its stand-in bot plays places the Mine first, ${where}`, async () => {
      const seat = activeId(game);
      const t = await table(game, {}, r => ({ ...r, seats: r.seats.map(s => (s.index === seat ? { ...s, autopilot: true } : s)) }));
      await t.sched.advance(5_000);
      expect(types(t.host).slice(0, 4)).toEqual(['PLACE_MINE', 'PLACE_OVERSTOCK_PIECE', 'PLACE_OVERSTOCK_PIECE', 'PLACE_OVERSTOCK_PIECE']);
    });
  }

  it('the host refuses a piece sent before the Mine, and takes the Mine from its player only', async () => {
    const t = await table(FREE);
    const early = await t.clients[2]!.act(REPORTED.moves[HAND_OUT]!);
    expect(early).toMatchObject({ ok: false, error: { code: 'PENDING_MINE' } });
    expect((await t.clients[1]!.act(mine(FREE))).ok).toBe(false);
    expect((await t.clients[2]!.act(mine(FREE))).ok).toBe(true);
  });
});

describe('what the others see', () => {
  it('the Mine is previewed like in the place-a-piece step; the pieces are not, as before', () => {
    for (const s of [FREE, BOUGHT]) {
      const who = activeId(s);
      expect(mayPreview(s, who, 'piece')).toBe(true);
      expect(mayPreview(s, who, 'meeple')).toBe(false);
      expect(mayPreview(s, (who + 1) % 3, 'piece')).toBe(false);
      expect(mayPreview(ok(s, mine(s)), who, 'piece')).toBe(false);
    }
  });

  it('a Mine that drops is said once in the log, with when it is placed', async () => {
    // The last piece of stack 1, placed in the place-a-piece step.
    const at = REPORTED.moves.findIndex((_, i) => i > 0 && i < HAND_OUT && reportedAfter(i + 1).pendingMineIds.length > 0);
    const t = await table(reportedAfter(at));
    const who = activeId(t.host.room.game!);
    expect((await t.clients[who]!.act(REPORTED.moves[at]!)).ok).toBe(true);
    const said = 'Mine 2 has dropped. It is placed in the next place-a-piece step, or before Overstock Supplies pieces from its stack.';
    expect(lines(t.host).at(-1)).toBe(said);
    // Taken back, and placed again: the Mine does not "drop" by being taken back.
    if ((await t.clients[who]!.act({ type: 'UNDO_PLACE_PIECE' })).ok) expect(lines(t.host).filter(l => l === said)).toHaveLength(1);
  });

  it('a Mine dropped by an Overstock Supplies draw: placed before the pieces from under it', () => {
    const before = reportedAfter(HAND_OUT - 1);
    const s0: GameState = { ...before, pendingMineIds: [], unplacedMines: [{ id: 'mine-2', type: 'mine' }, { id: 'mine-3', type: 'mine' }] };
    expect(mineDropText(s0, handOut(1, ['overstockSupplies', 'sinkHole', 'sinkHole']))).toBe('Mine 2 has dropped. It is placed before the Overstock Supplies pieces from the stack under it.');
    expect(mineDropText(s0, handOut(3, ['overstockSupplies', 'overstockSupplies', 'sinkHole']))).toBe('Mine 2 has dropped. It is placed before the next Overstock Supplies pieces.');
    expect(mineDropText(s0, handOut(3, ['overstockSupplies', 'sinkHole', 'sinkHole']))).toBe('Mine 2 has dropped. It is placed in the next place-a-piece step, or before Overstock Supplies pieces from its stack.');
    expect(mineDropText(s0, handOut(4, ['overstockSupplies', 'sinkHole', 'sinkHole']))).toBeNull();
  });

  it('the record of cards played tells of the Mine without naming the pieces to come', async () => {
    const t = await table(BOUGHT, {}, r => ({ ...r, cardPlays: [{ seq: r.seq, seat: activeId(BOUGHT), card: 'overstockSupplies', how: 'Drew 3 board pieces from the stacks to place.' }] }));
    const who = activeId(BOUGHT);
    await t.clients[who]!.act(mine(BOUGHT));
    expect(t.host.room.cardPlays!.at(-1)!.how).toMatch(/^Drew 3 board pieces from the stacks to place\. Then placed Mine 2 .+\.$/);
  });
});

describe('saves', () => {
  it('a save link taken in this position reads back exactly and goes on with the Mine', async () => {
    for (const game of [FREE, BOUGHT]) {
      const save = toSave(playingRoom(game, NAMES.map(name => ({ kind: 'human' as const, name })), 0), { savedAt: 1, app: 'test' }, { forLink: true });
      const link = await packLink(save);
      expect(link.startsWith('v2.')).toBe(true);
      const back = await unpackLink(link);
      expect(JSON.stringify(back)).toBe(JSON.stringify(save));
      expect(legalActions(back.room.game!, activeId(game)).find(a => a.type.startsWith('PLACE_') && 'coord' in a)!.type).toBe('PLACE_MINE');
    }
  });

  /**
   * The reported game after move 182, saved by the code of app 0.2.3: Mine 2 waits, the first of the
   * three pieces from under it is already placed. The link and the file (with its journal) as text.
   */
  const LINK_0_2_3 = 'v2.sIsDcAPiaiaq0aMC4yLjMrNzFmNGI0OYGzMcm5kbHBoRSakpyKpoBgBkFubgAQZCZWEgIEQ3lAAYAfogXEEBC_hQsgn2gA2gQto7f3hQAE0DARhSDGwYyDcMk116UILG5p6MGMZw6EqWxrnwjIoqhhFAAAxqoACoAARzx0qWxrnwjIhTCqHKEABDAAKgABlPHQlS2Nc-EZEKKokAAAEMRmAKgASEZEoxjAGoABpugOTxIZBhLQPZpEYUg4aSMFQBCnUCBQcqwHY9ARy0UEACFKgMBkAGzJBQvAFVlAJAAaCgAANotEIAALSQBhspBAABcqAHRwAAFa4AtaQAADLEAkdAFYWAACYsAiHYARO0AAMHERgYmhrA3i8qdCVSQ65XBzcRWJiSB6BrZ-RgkYSF6viamuECEYJltKE1M5axkwB7QnxmJ8QxgIhpFZxwd1BJRkQd0iGQIGcEQNA6HHCNkqERYNm4HFJOAhKnRLCoELINggKCwLpIDnQHlIBpKAQEgARolAACwyoAQAaAiIBEo-o1';
  const FILE_0_2_3 = readFileSync(new URL('./fixtures/save-0.2.3-overstock.fsgame', import.meta.url), 'utf8');
  for (const [what, open] of [
    ['link', (): Promise<SaveEnvelope> => unpackLink(LINK_0_2_3)],
    ['file', (): Promise<SaveEnvelope> => readSaveFile(FILE_0_2_3)],
  ] as const) {
    it(`a ${what} saved by app 0.2.3 in the middle of the placement loads (as other rules) and goes on: the Mine, then the pieces left`, async () => {
      const save = await open();
      expect(save.app).toBe('0.2.3+71f4b49');
      expect(sameRules(save)).toBe(false);
      const g = save.room.game!;
      expect(g.pendingMineIds).toEqual(['mine-2']);
      expect(g.overstockPieces).toHaveLength(2);
      const sched = new ManualScheduler();
      const host = new HostSession({ code: 'RESUM', hostName: 'Ann', hostToken: token(0), room: save.room, mode: 'resume', hostSeat: 0, scheduler: sched, journal: save.journal ?? null });
      const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: token(0) });
      const bea = join(host, 'Bea', token(1)).client;
      const cy = join(host, 'Cy', token(2)).client;
      await settle();
      expect(await ann.resumeGame()).toEqual({ ok: true });
      const by = [ann, bea, cy];
      const done: string[] = [];
      while (host.room.game!.phase === 'cardDeal') {
        const s = host.room.game!, who = activeId(s), a = legalActions(s, who)[0]!;
        expect(await by[who]!.act(a)).toEqual({ ok: true });
        done.push(`${who} ${a.type}`);
      }
      expect(done).toEqual(['2 PLACE_MINE', '2 PLACE_OVERSTOCK_PIECE', '2 PLACE_OVERSTOCK_PIECE', ...Array.from({ length: 3 }, () => '1 PLACE_OVERSTOCK_PIECE')]);
      // The old moves do not replay under this order, so the journal starts again from the save, and
      // from there it replays to the game as it is.
      const j = host.journal!;
      expect(journalFrom(j)).toBe(182);
      expect(replayTo(j, host.room.seq)).toEqual(host.room.game);
    });
  }
});

describe('Scouting Drone while a Mine waits', () => {
  it('a save file and a link in that position read back exactly, and the Drone still waits for the Mine', async () => {
    for (const phase of ['placePiece', 'roll', 'actions', 'placeMeeple'] as const) {
      const game = droneWaiting(phase);
      const r = playingRoom(game, NAMES.map(name => ({ kind: 'human' as const, name })), 0);
      const file = toSave(r, { savedAt: 1, app: 'test' });
      expect(await readSaveFile(await packSaveFile(file))).toEqual(file);
      const forLink = toSave(r, { savedAt: 1, app: 'test' }, { forLink: true });
      const link = await packLink(forLink);
      expect(link.startsWith('v2.')).toBe(true);
      const back = await unpackLink(link);
      expect(JSON.stringify(back)).toBe(JSON.stringify(forLink));
      expect(legalActions(back.room.game!, activeId(game)).some(a => a.type === 'PLAY_CARD')).toBe(false);
    }
  });

  it('the host refuses it', async () => {
    const game = droneWaiting('actions');
    const t = await table(game);
    const sent: Action = { type: 'PLAY_CARD', cardType: 'scoutingDrone', stackIndex: 1, pieceIndex: 0, coord: freeAdjacentCoord(game), rotation: 0 };
    expect(await t.clients[activeId(game)]!.act(sent)).toMatchObject({ ok: false, error: { code: 'PENDING_MINE' } });
  });
});

describe('a second Overstock Supplies bought while pieces wait (#71)', () => {
  const again = (s: GameState): GameState => ok({ ...s, cardDeck: ['overstockSupplies', ...s.cardDeck] }, { type: 'BUY_CARD' });
  const SIX = again(BOUGHT);

  it('a save file and a save link with 6 pieces waiting, and with 12, read back exactly', async () => {
    const richer = { ...SIX, players: SIX.players.map(p => ({ ...p, inventory: { ore: 6, plate: 6, sphere: 6, tesseract: 0 } })) };
    for (const [game, n] of [[SIX, 6], [again(again(richer)), 12]] as const) {
      expect(game.overstockPieces).toHaveLength(n);
      const r = playingRoom(game, NAMES.map(name => ({ kind: 'human' as const, name })), 0);
      const file = toSave(r, { savedAt: 1, app: 'test' });
      expect(await readSaveFile(await packSaveFile(file))).toEqual(file);
      const forLink = toSave(r, { savedAt: 1, app: 'test' }, { forLink: true });
      const link = await packLink(forLink);
      expect(link.startsWith('v2.')).toBe(true);
      expect(JSON.stringify(await unpackLink(link))).toBe(JSON.stringify(forLink));
    }
  });

  it('one time-out places the Mine and all six pieces, and the turn moves on', async () => {
    const t = await table(SIX, { stepTimeoutMs: LIMIT });
    await t.sched.advance(LIMIT);
    expect(types(t.host).slice(0, 8)).toEqual(['PLACE_MINE', ...Array.from({ length: 6 }, () => 'PLACE_OVERSTOCK_PIECE'), 'END_ACTIONS']);
  });

  it('the log says how many pieces this card drew, not how many wait', async () => {
    const t = await table({ ...BOUGHT, cardDeck: ['overstockSupplies', ...BOUGHT.cardDeck] });
    expect((await t.clients[activeId(BOUGHT)]!.act({ type: 'BUY_CARD' })).ok).toBe(true);
    expect(lines(t.host).at(-1)).toMatch(/bought Overstock Supplies, which is played at once: drew 3 board pieces from the stacks to place$/);
    expect(t.host.room.game!.overstockPieces).toHaveLength(6);
  });
});

describe('games recorded in the old order', () => {
  // Recorded under rules v0.71, with two amounts of upgrades (#74); today a replay stops at the first
  // upgrade paid with Mine credits (roundEndUpgrades.test.ts), before the moves looked at here.
  beforeAll(() => { ROUND_END_UPGRADES.oneBucket = false; });
  afterAll(() => { ROUND_END_UPGRADES.oneBucket = true; });
  const file = {
    kind: 'factory-spaghetti-replay', v: 1, rules: '6f972684', app: '0.2.3+71f4b49', savedAt: 1, code: 'MINES', start: REPORTED.start,
    players: NAMES.map((name, seat) => ({ seat, name, color: ['blue', 'green', 'orange'][seat], bot: null })), moves: REPORTED.moves,
  };

  it('a replay plays up to the first piece placed before the Mine and names the move that was refused', async () => {
    const c = await verifyReplay(validateReplay(file), { yieldEvery: 0 });
    expect(c.sameRules).toBe(false);
    expect(c.length).toBe(HAND_OUT);
    expect(c.refused).toMatchObject({ seq: HAND_OUT + 1, error: { code: 'PENDING_MINE', message: 'Place the dropped Mine before the Overstock Supplies pieces from the stack under it' } });
    expect(c.stateAt(c.length)).toEqual(FREE);
    expect(describeAction(FREE, c.refused!.action, 'Cy')).toBe('Cy placed an Overstock Supplies piece');
    const all = Array.from({ length: c.length + 1 }, (_, p) => c.lineAt(p));
    expect(all.filter(l => l.includes('Mine 2 has dropped.'))).toHaveLength(1);
  });

  it('a journal of the old order is not used for the game (and does no harm)', () => {
    const j = { start: REPORTED.start, moves: REPORTED.moves.slice(0, 184) };
    expect(replayTo(j, 184)).toBeNull();
    expect(journalMatches(j, FREE, 184)).toBeNull();
    expect(replayTo(j, HAND_OUT)).toEqual(FREE);
  });

  it('the fixture is the game it says it is', () => {
    expect(createGame(REPORTED.start.seed, REPORTED.start.playerCount).playerCount).toBe(3);
    expect(FREE.freeCards!.dealt.filter(d => d.card === 'overstockSupplies').map(d => d.player as PlayerId)).toEqual([2, 1]);
  });
});
