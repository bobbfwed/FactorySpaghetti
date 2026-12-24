// Taking the piece just placed back to place it again (UNDO_PLACE_PIECE, RULES_CHANGES.md #69) through
// the session layer: only the active player may do it, the log says it, the journal and a replay hold
// the move, the record never travels in a save or a link, a new host makes it again only from its own
// journal, and the time limit for the step starts again.

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, createGame, legalActions } from '../../engine';
import { GO_BACK_TO_PLACEMENT, STEP_TIMEOUT_MS } from '../../engine/config';
import { withoutGoBack } from '../../engine/rules/goBack';
import { playersOverHandLimit } from '../../engine/rules/handLimit';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { HostSession } from '../hostSession';
import { ClientSession, promoteToHost } from '../clientSession';
import { diceRngFromSeed, rollDice } from '../dice';
import type { JournalData } from '../journal';
import { journalMatches, replayTo } from '../journal';
import { normalizeAction } from '../normalize';
import { activeSeat, type Room, type RoomSettings } from '../room';
import { FINGERPRINT_EXCLUDED, acceptHostRoom, fingerprintInput, packLink, parseSaveFile, serializeSaveFile, toSave, unpackLink, validateSave } from '../save';
import { ManualScheduler, findState, join, playingRoom, settle } from './helpers';

const QUIET: Partial<RoomSettings> = { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait', botDelayMs: 0 };
const BACK: Action = { type: 'UNDO_PLACE_PIECE' };
const SEATS = [{ kind: 'human' as const, name: 'Ann' }, { kind: 'human' as const, name: 'Bea' }];

const placements = (s: GameState): Action[] => legalActions(s, activeSeat(s)!).filter(a => a.type === 'PLACE_PIECE' || a.type === 'PLACE_MINE');
const ok = (s: GameState, a: Action): GameState => {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
  return r.state;
};

// Bea's (seat 1) turn, her piece in hand; and a dropped Mine for her to place.
const START = findState(2, s => s.phase === 'placePiece' && activeSeat(s) === 1 && s.round >= 2 && s.pendingMineIds.length === 0 && placements(s).length > 5);
const MINE = findState(2, s => s.phase === 'placePiece' && activeSeat(s) === 1 && s.pendingMineIds.length > 0);
const PLACE = placements(START)[0]!;
const PLACED = ok(START, PLACE);

interface Table { host: HostSession; ann: ClientSession; bea: ClientSession; sched: ManualScheduler }

async function table(game: GameState, settings: Partial<RoomSettings> = {}): Promise<Table> {
  const sched = new ManualScheduler();
  const room = playingRoom(game, SEATS, 0, { ...QUIET, stepTimeoutMs: 0, ...settings });
  const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched });
  const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
  const bea = join(host, 'Bea', 'tok-bea-0123456789').client;
  await settle();
  return { host, ann, bea, sched };
}

async function act(c: ClientSession, a: Action): Promise<void> {
  const r = await c.act(a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
  await settle();
}

describe('through the host', () => {
  it('the active player takes the piece back and places it elsewhere; everyone sees it and the log says it', async () => {
    const t = await table(START);
    await act(t.bea, PLACE);
    expect(legalActions(t.bea.room!.game!, 1)).toContainEqual(BACK);
    expect(legalActions(t.ann.room!.game!, 0)).not.toContainEqual(BACK);
    expect((await t.ann.act(BACK)).ok).toBe(false); // not Ann's to take back
    await act(t.bea, BACK);
    for (const r of [t.host.room, t.ann.room!, t.bea.room!]) expect(JSON.stringify(r.game)).toBe(JSON.stringify(START));
    expect(t.host.room.log.at(-1)!.text).toBe('Bea took their piece back to place it again');
    expect((await t.bea.act(BACK)).ok).toBe(false); // the piece is in her hand already
    await act(t.bea, placements(START)[3]!);
    await act(t.bea, { type: 'ROLL_DICE', rolls: [] });
    expect((await t.bea.act(BACK)).ok).toBe(false); // the dice are rolled
  });

  it('a dropped Mine: the log names the Mine', async () => {
    const t = await table(MINE);
    await act(t.bea, placements(MINE)[0]!);
    await act(t.bea, BACK);
    expect(t.host.room.game).toEqual(MINE);
    expect(t.host.room.log.at(-1)!.text).toBe('Bea took the Mine back to place it again');
  });

  it('the journal and a replay of it hold the move', async () => {
    const t = await table(START);
    for (const a of [PLACE, BACK, placements(START)[2]!, BACK, PLACE]) await act(t.bea, a);
    const j = t.host.journal!;
    expect(j.moves.map(m => m.type)).toEqual(['PLACE_PIECE', 'UNDO_PLACE_PIECE', 'PLACE_PIECE', 'UNDO_PLACE_PIECE', 'PLACE_PIECE']);
    expect(replayTo(j, t.host.room.seq)).toEqual(PLACED);
    expect(normalizeAction({ type: 'UNDO_PLACE_PIECE', junk: 1 })).toEqual(BACK);
    const file = parseSaveFile(serializeSaveFile(toSave(t.host.room, { savedAt: 1, app: 'test' }, { journal: j })));
    expect(file.journal!.moves).toEqual(j.moves);
    expect(journalMatches(file.journal!, file.room.game!, file.room.seq)).not.toBeNull();
  });
});

describe('the time limit for each step', () => {
  it('starts again at each move, and running out places the piece, never takes it back', async () => {
    const STEP = STEP_TIMEOUT_MS;
    const t = await table(START, { stepTimeoutMs: STEP });
    await t.sched.advance(50_000);
    await act(t.bea, PLACE);
    expect(t.host.room.stepDeadline).toEqual({ seat: 1, at: t.sched.now() + STEP });
    await t.sched.advance(50_000);
    await act(t.bea, BACK);
    expect(t.host.room.stepDeadline).toEqual({ seat: 1, at: t.sched.now() + STEP });
    await t.sched.advance(STEP); // nothing done: the host places it
    expect(t.host.room.game!.phase).toBe('roll');
    expect(t.host.room.log.some(e => e.text === 'Bea did not place a piece in time.')).toBe(true);
    const n = t.host.journal!.moves.length;
    await t.sched.advance(STEP); // then rolls
    expect(t.host.journal!.moves[n]!.type).toBe('ROLL_DICE');
  });
});

describe('saves, links and rooms from outside', () => {
  const room = (game: GameState): Room => playingRoom(game, SEATS, 0, QUIET);
  const meta = { savedAt: 1, app: 'test' };

  it('a save and a link do not carry the record, load, and play on; the link is as long as without it', async () => {
    const save = toSave(room(PLACED), meta);
    expect('placementUndo' in save.room.game!).toBe(false);
    const loaded = parseSaveFile(serializeSaveFile(save)).room.game!;
    expect(loaded).toEqual(withoutGoBack(PLACED));
    expect(legalActions(loaded, 1)).not.toContainEqual(BACK);
    const link = await packLink(toSave(room(PLACED), meta, { forLink: true }));
    expect(link).toBe(await packLink(toSave(room(withoutGoBack(PLACED)), meta, { forLink: true })));
    expect(link.startsWith('v2.')).toBe(true); // the compact form
    expect((await unpackLink(link)).room.game).toEqual(withoutGoBack(PLACED));
  });

  it('a 4-player save link is as long as without the record', async () => {
    const g = findState(4, s => s.phase === 'placePiece' && s.round >= 5 && placements(s).length > 0);
    const placed = ok(g, placements(g)[0]!);
    expect(placed.placementUndo).toBeDefined();
    const four = (game: GameState): Room => playingRoom(game, ['Ann', 'Bea', 'Cy', 'Dee'].map(name => ({ kind: 'human' as const, name })), 0, QUIET);
    const [a, b] = await Promise.all([placed, withoutGoBack(placed)].map(x => packLink(toSave(four(x), meta, { forLink: true }))));
    expect(a).toBe(b);
    expect(a!.length).toBeLessThan(6000);
  });

  it('a forged record in a save is ignored', () => {
    const save = toSave(room(PLACED), meta);
    const forged = { ...save, room: { ...save.room, game: { ...save.room.game!, placementUndo: { stack: 2, drawn: 2 } } } };
    expect('placementUndo' in validateSave(JSON.parse(JSON.stringify(forged))).room.game!).toBe(false);
  });

  it("the host's broadcast keeps a well-formed record and drops any other", () => {
    const wire = JSON.parse(JSON.stringify(room(PLACED))) as Room;
    expect(acceptHostRoom(wire)!.game!.placementUndo).toEqual(PLACED.placementUndo);
    for (const bad of [3, null, {}, { stack: 7 }, { stack: '0' }, { stack: 0, extra: 1 }, { stack: 0, dropped: true }, { stack: 0, dropped: false },
      { stack: 0, opened: [9] }, { stack: 0, bonuses: [{}] }, { stack: 0, drawn: 'x' }, { constructor: 1 }]) {
      const got = acceptHostRoom({ ...wire, game: { ...wire.game!, placementUndo: bad as never } });
      expect(got, JSON.stringify(bad)).not.toBeNull();
      expect('placementUndo' in got!.game!, JSON.stringify(bad)).toBe(false);
    }
  });

  it('every record the engine makes in seeded random games passes that check', { timeout: 120_000 }, () => {
    let checked = 0;
    for (const [seed, pc] of [[21, 2], [22, 3], [23, 4]] as const) {
      let s = createGame(seed, pc), dice = diceRngFromSeed(seed);
      for (let n = 0; n < 2500 && !s.gameOver; n++) {
        const me = (playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId ?? activeSeat(s)) as PlayerId;
        let a = randomBot(s, me);
        if (a.type === 'ROLL_DICE') { const [rolls, next] = rollDice(dice, s.mineCount); dice = next; a = { type: 'ROLL_DICE', rolls }; }
        s = ok(s, a);
        if (!s.placementUndo) continue;
        const wire = JSON.parse(JSON.stringify(playingRoom(s, ['Ann', 'Bea', 'Cy', 'Dee'].slice(0, pc).map(name => ({ kind: 'human' as const, name })), 0, QUIET))) as Room;
        expect(acceptHostRoom(wire)!.game!.placementUndo, `seed ${seed} move ${n}`).toEqual(wire.game!.placementUndo);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(80);
  });

  it('a new host drops the record it was handed and makes it again only from its own journal', () => {
    const handed = { ...room(PLACED), seq: 5 };
    const promote = (journal?: JournalData): HostSession =>
      promoteToHost(handed, 0, { hostToken: 'tok-ann-0123456789', scheduler: new ManualScheduler(), ...(journal ? { journal } : {}) });
    expect('placementUndo' in promote().room.game!).toBe(false);
    expect(promote({ start: { state: START, seq: 4 }, moves: [PLACE] }).room.game!.placementUndo).toEqual(PLACED.placementUndo);
    expect('placementUndo' in promote({ start: { state: PLACED, seq: 5 }, moves: [] }).room.game!).toBe(false);
    // A game loaded from a save does not get it back.
    const resumed = new HostSession({ code: 'ROOMB', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: handed, scheduler: new ManualScheduler(), journal: { start: { state: START, seq: 4 }, moves: [PLACE] } });
    expect('placementUndo' in resumed.room.game!).toBe(false);
  });

  it('the toggle is not part of the rules fingerprint', () => {
    expect(GO_BACK_TO_PLACEMENT).toBe(true);
    expect('GO_BACK_TO_PLACEMENT' in FINGERPRINT_EXCLUDED).toBe(true);
    expect('GO_BACK_TO_PLACEMENT' in fingerprintInput()).toBe(false);
  });
});
