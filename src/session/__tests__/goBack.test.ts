// Going back to the actions (UNDO_END_ACTIONS, RULES_CHANGES.md #59) through the session layer: a
// client's request is validated by the host like any move and broadcast, the log says it in the
// rulebook's words, the record travels in the room broadcast (the client's interface reads
// legalActions from it) but never in a save, and a save, link or a room taken over from another
// host never brings one in.

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, createGame, legalActions } from '../../engine';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { diceRngFromSeed, rollDice } from '../dice';
import { HostSession } from '../hostSession';
import { ClientSession, promoteToHost } from '../clientSession';
import { activeSeat } from '../room';
import type { Room } from '../room';
import { acceptHostRoom, packLink, parseSaveFile, serializeSaveFile, toSave, unpackLink, validateSave } from '../save';
import type { JournalData } from '../journal';
import { journalMatches, sameGame } from '../journal';
import { ManualScheduler, findState, join, playingRoom, settle } from './helpers';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

const NO_TIMERS = { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait' as const, botDelayMs: 0 };
const END: Action = { type: 'END_ACTIONS' };
const BACK: Action = { type: 'UNDO_END_ACTIONS' };

// Bea's (seat 1) actions step with nothing pending (material moving back is the engine's and the
// table's tests: engine/__tests__/goBack.test.ts, table/__tests__/goBack.test.ts).
const START = findState(2, s => s.phase === 'actions' && activeSeat(s) === 1 && s.round >= 2
  && s.pendingFactoryOps.length === 0 && s.overstockPieces.length === 0);

interface Table { host: HostSession; ann: ClientSession; bea: ClientSession }

async function table(game: GameState, room?: Room): Promise<Table> {
  const sched = new ManualScheduler();
  const r = room ?? playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, NO_TIMERS);
  const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: r, mode: 'takeover', hostSeat: 0, scheduler: sched });
  const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
  const bea = join(host, 'Bea', 'tok-bea-0123456789').client;
  await settle();
  return { host, ann, bea };
}

async function act(c: ClientSession, a: Action): Promise<void> {
  const r = await c.act(a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
  await settle();
}

describe('going back through the host', () => {
  it("a client's request is accepted, broadcast, and logged in the rulebook's words", async () => {
    const t = await table(START);
    await act(t.bea, END);
    // The broadcast keeps the record, so Bea's interface is offered going back.
    expect(t.bea.room!.game!.actionsUndo).toBeDefined();
    expect(legalActions(t.bea.room!.game!, 1).at(-1)).toEqual(BACK);
    expect(legalActions(t.ann.room!.game!, 0)).not.toContainEqual(BACK);
    await act(t.bea, BACK);
    expect(sameGame(t.host.room.game, START)).toBe(true);
    expect(JSON.stringify(t.host.room.game)).toBe(JSON.stringify(START));
    expect(JSON.stringify(t.ann.room!.game)).toBe(JSON.stringify(START));
    expect(t.host.room.log.at(-1)!.text).toBe('Bea went back to their actions');
    // And on again: Done with actions makes the same state as the first time.
    await act(t.bea, END);
    expect(t.host.room.game!.phase).toBe('placeMeeple');
  });

  it('another player cannot send it, and it is refused when not listed', async () => {
    const t = await table(START);
    await act(t.bea, END);
    const ann = await t.ann.act(BACK);
    expect(ann.ok).toBe(false);
    await act(t.bea, BACK);
    const twice = await t.bea.act(BACK);
    expect(twice.ok).toBe(false);
  });
});

describe('saves and rooms from outside never bring the record in', () => {
  it('a save taken in the meeple step loads without the record and plays on', async () => {
    const t = await table(START);
    await act(t.bea, END);
    const save = toSave(t.host.room, { savedAt: 1, app: 'test' }, { journal: t.host.journal });
    expect(save.room.game!.actionsUndo).toBeUndefined();
    expect('actionsUndo' in save.room.game!).toBe(false);
    // The link stays in the compact form.
    const link = await packLink(toSave(t.host.room, { savedAt: 1, app: 'test' }, { forLink: true }));
    expect(link.startsWith('v2.')).toBe(true);
    expect((await unpackLink(link)).room.game!.actionsUndo).toBeUndefined();

    const loaded = parseSaveFile(serializeSaveFile(save));
    expect(loaded.room.game!.actionsUndo).toBeUndefined();
    // Its journal still leads to the game (the replay makes the record; it is left out of the comparison).
    expect(journalMatches(loaded.journal!, loaded.room.game!, loaded.room.seq)).not.toBeNull();
    const host = new HostSession({ code: 'ROOMB', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: loaded.room, scheduler: new ManualScheduler(), journal: loaded.journal! });
    expect(host.journal!.start).toEqual(loaded.journal!.start); // the journal was kept
    const g = host.room.game!;
    expect(legalActions(g, 1)).not.toContainEqual(BACK);
    const place = legalActions(g, 1).find(a => a.type === 'PLACE_MEEPLE')!;
    expect(applyAction(g, place).ok).toBe(true);
  });

  it('a forged record in a save is ignored', () => {
    const t = toSave(playingRoom(START, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, NO_TIMERS), { savedAt: 1, app: 'test' });
    const afterEnd = applyAction(START, END);
    if (!afterEnd.ok) throw new Error('END');
    // A meeple step whose record would hand Bea six Tesseracts on going back.
    const forged = {
      ...afterEnd.state,
      actionsUndo: { fields: { phase: 'actions' }, pieces: [], players: [{ ...afterEnd.state.players[1]!, inventory: { ore: 6, plate: 6, sphere: 6, tesseract: 6 } }] },
    };
    const text = JSON.stringify({ ...t, room: { ...t.room, game: forged } });
    const loaded = parseSaveFile(text);
    expect(loaded.room.game!.actionsUndo).toBeUndefined();
    expect(validateSave(JSON.parse(text)).room.game!.actionsUndo).toBeUndefined();
    expect(applyAction(loaded.room.game!, BACK).ok).toBe(false);
  });

  it("the host's broadcast keeps a well-formed record; a malformed one is dropped", () => {
    const afterEnd = applyAction(START, END);
    if (!afterEnd.ok) throw new Error('END');
    const room = playingRoom(afterEnd.state, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, NO_TIMERS);
    const wire = JSON.parse(JSON.stringify(room)) as Room;
    expect(acceptHostRoom(wire)!.game!.actionsUndo).toEqual(JSON.parse(JSON.stringify(afterEnd.state.actionsUndo)));
    const bad = { ...wire, game: { ...wire.game!, actionsUndo: { fields: 3 } } };
    expect(acceptHostRoom(bad)!.game!.actionsUndo).toBeUndefined();
  });

  it('a record whose parts are not of the right kinds is dropped from the broadcast', () => {
    const afterEnd = applyAction(START, END);
    if (!afterEnd.ok) throw new Error('END');
    const room = playingRoom(afterEnd.state, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, NO_TIMERS);
    const wire = JSON.parse(JSON.stringify(room)) as Room;
    const rec = JSON.parse(JSON.stringify(afterEnd.state.actionsUndo)) as Record<string, unknown>;
    const p0 = wire.game!.players[0]!;
    const piece = wire.game!.board[0]!;
    const records: [string, unknown][] = [
      ['a board that is not a board, a player that is not one', { fields: { board: 'boom' }, pieces: [], players: [{}] }],
      ['a hidden field added', { ...rec, added: ['seed'] }],
      ['a hidden field changed', { ...rec, fields: { ...(rec.fields as object), seed: 1 } }],
      ['an unknown field', { ...rec, fields: { ...(rec.fields as object), cheat: true } }],
      ['an unknown field added', { ...rec, added: ['cheat'] }],
      ['an added name that is not text', { ...rec, added: [7] }],
      ['an unknown part', { ...rec, extra: 1 }],
      ['a player without materials', { ...rec, players: [{ ...p0, inventory: 'lots' }] }],
      ['a player who is not in the game', { ...rec, players: [{ ...p0, id: 7 }] }],
      ['a piece without a place', { ...rec, pieces: [{ ...piece, coord: null }] }],
      ['a piece that is not on the board', { ...rec, pieces: [{ ...piece, id: 'nowhere' }] }],
      ['a piece of no known type', { ...rec, pieces: [{ ...piece, type: 'castle' }] }],
      ['a going back that leads to no actions step', { ...rec, fields: { ...(rec.fields as object), phase: 'roll' } }],
      ['a phase that is not one', { ...rec, fields: { ...(rec.fields as object), phase: 'boom' } }],
    ];
    for (const [what, actionsUndo] of records) {
      const sent = { ...wire, game: { ...wire.game!, actionsUndo } };
      const got = acceptHostRoom(sent);
      expect(got, what).not.toBeNull();
      expect(got!.game!.actionsUndo, what).toBeUndefined();
      expect(legalActions(got!.game!, 1), what).not.toContainEqual(BACK);
    }
    // The engine's own record still passes.
    expect(acceptHostRoom({ ...wire, game: { ...wire.game!, actionsUndo: rec } })!.game!.actionsUndo).toEqual(rec);
  });

  it("every record the engine makes in seeded random games passes the broadcast's check", { timeout: 120_000 }, () => {
    let checked = 0;
    for (const [seed, pc] of [[21, 2], [22, 3], [23, 4]] as const) {
      let s = createGame(seed, pc);
      let dice = diceRngFromSeed(seed);
      for (let n = 0; n < 2500 && !s.gameOver; n++) {
        const me = ((playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? activeSeat(s)) as PlayerId;
        let a = randomBot(s, me);
        if (a.type === 'ROLL_DICE') {
          const [rolls, next] = rollDice(dice, s.mineCount);
          dice = next;
          a = { type: 'ROLL_DICE', rolls };
        }
        const res = applyAction(s, a);
        if (!res.ok) throw new Error(res.error.code);
        s = res.state;
        if (!s.actionsUndo) continue;
        const names = ['Ann', 'Bea', 'Cy', 'Dee'].slice(0, pc).map(name => ({ kind: 'human' as const, name }));
        const wire = JSON.parse(JSON.stringify(playingRoom(s, names, 0, NO_TIMERS))) as Room;
        expect(acceptHostRoom(wire)!.game!.actionsUndo, `seed ${seed} move ${n}`).toEqual(wire.game!.actionsUndo);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(30);
  });

  it('a new host taking over the room drops the record', () => {
    const afterEnd = applyAction(START, END);
    if (!afterEnd.ok) throw new Error('END');
    const room = playingRoom(afterEnd.state, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, NO_TIMERS);
    const host = promoteToHost(room, 0, { hostToken: 'tok-ann-0123456789', scheduler: new ManualScheduler() });
    expect(host.room.game!.actionsUndo).toBeUndefined();
    expect(legalActions(host.room.game!, 1)).not.toContainEqual(BACK);
  });

  it('a new host makes the record again only from a replay of its own journal', () => {
    const afterEnd = applyAction(START, END);
    if (!afterEnd.ok) throw new Error('END');
    const room = { ...playingRoom(afterEnd.state, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, NO_TIMERS), seq: 5 };
    const promote = (journal: JournalData): HostSession =>
      promoteToHost(room, 0, { hostToken: 'tok-ann-0123456789', scheduler: new ManualScheduler(), journal });
    // The journal's Done with actions, replayed: the engine's own record, and Bea may go back.
    const host = promote({ start: { state: START, seq: 4 }, moves: [END] });
    expect(host.room.game!.actionsUndo).toEqual(afterEnd.state.actionsUndo);
    expect(legalActions(host.room.game!, 1)).toContainEqual(BACK);
    // A journal that only starts in the meeple step, its starting state carrying a (forged) record:
    // nothing replayed, so nothing is taken from it.
    const forged = { ...afterEnd.state, actionsUndo: { fields: { phase: 'actions' }, pieces: [], players: [] } };
    expect(promote({ start: { state: forged, seq: 5 }, moves: [] }).room.game!.actionsUndo).toBeUndefined();
    // Nor through a go-back as the journal's first move, which would use the starting state's
    // record (here even a true one): the replay starts without it, so the journal does not replay.
    const withBack: JournalData = { start: { state: afterEnd.state, seq: 3 }, moves: [BACK, END] };
    expect(journalMatches(withBack, afterEnd.state, 5)).not.toBeNull(); // it does lead to this game
    expect(promote(withBack).room.game!.actionsUndo).toBeUndefined();
    // A game loaded from a save does not get it back (the record never comes in with a save).
    const resumed = new HostSession({ code: 'ROOMB', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, scheduler: new ManualScheduler(), journal: { start: { state: START, seq: 4 }, moves: [END] } });
    expect(resumed.room.game!.actionsUndo).toBeUndefined();
  });
});
