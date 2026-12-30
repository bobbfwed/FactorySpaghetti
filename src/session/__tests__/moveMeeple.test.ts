// Taking the meeple back to place it again (UNDO_PLACE_MEEPLE, RULES_CHANGES.md #75) through the
// session layer: only the active player may do it, the log says it, the journal and a replay hold it,
// a save made in between plays on, and a player whose time runs out after it still gets it placed.

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState } from '../../engine/state';
import { applyAction, legalActions } from '../../engine';
import { GO_BACK_TO_MEEPLE, STEP_TIMEOUT_MS } from '../../engine/config';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import { ACTION_TYPES, journalMatches, replayTo } from '../journal';
import { normalizeAction } from '../normalize';
import { activeSeat, type RoomSettings } from '../room';
import { FINGERPRINT_EXCLUDED, fingerprintInput, packLink, parseSaveFile, serializeSaveFile, toSave, unpackLink } from '../save';
import { ManualScheduler, findState, join, playingRoom, settle } from './helpers';

const QUIET: Partial<RoomSettings> = { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait', botDelayMs: 0 };
const BACK: Action = { type: 'UNDO_PLACE_MEEPLE' };
const END: Action = { type: 'END_TURN' };
const SEATS = [{ kind: 'human' as const, name: 'Ann' }, { kind: 'human' as const, name: 'Bea' }];
const places = (s: GameState): Action[] => legalActions(s, activeSeat(s)!).filter(a => a.type === 'PLACE_MEEPLE');

/** Bea's (seat 1) meeple step, and the next turn is Ann's. */
const START = findState(2, s => s.phase === 'placeMeeple' && activeSeat(s) === 1 && s.activePlayerIndex === 0 && s.round >= 2 && s.players[1]!.meepleOnPieceId === null && places(s).length >= 3);
const [ONE, TWO] = places(START) as [Action, Action];

interface Table { host: HostSession; ann: ClientSession; bea: ClientSession; sched: ManualScheduler }

async function table(settings: Partial<RoomSettings> = {}): Promise<Table> {
  const sched = new ManualScheduler();
  const room = playingRoom(START, SEATS, 0, { ...QUIET, stepTimeoutMs: 0, ...settings });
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

describe('Move meeple through the host (#75)', () => {
  it('the active player takes it back and places it elsewhere; everyone sees it and the log says it', async () => {
    const t = await table();
    expect((await t.bea.act(BACK)).ok).toBe(false); // not down yet
    await act(t.bea, ONE);
    expect((await t.ann.act(BACK)).ok).toBe(false); // not Ann's to take back
    await act(t.bea, BACK);
    for (const r of [t.host.room, t.ann.room!, t.bea.room!]) expect(r.game!.players[1]!.meepleOnPieceId).toBeNull();
    expect(t.host.room.log.at(-1)!.text).toBe('Bea took their meeple back to place it again');
    expect((await t.bea.act(END)).ok).toBe(false); // the turn cannot end without it
    await act(t.bea, TWO);
    expect(t.ann.room!.game!.players[1]!.meepleOnPieceId).toBe((TWO as { pieceId: string }).pieceId);
    await act(t.bea, END);
    expect((await t.bea.act(BACK)).ok).toBe(false); // the turn is over
  });

  it('the journal, a replay and a save file hold the move; a save made in between plays on', async () => {
    const t = await table();
    for (const a of [ONE, BACK, TWO, BACK]) await act(t.bea, a);
    const j = t.host.journal!;
    expect(j.moves).toEqual([ONE, BACK, TWO, BACK]);
    expect(replayTo(j, t.host.room.seq)).toEqual(t.host.room.game);
    expect(ACTION_TYPES.has('UNDO_PLACE_MEEPLE')).toBe(true);
    expect(normalizeAction({ type: 'UNDO_PLACE_MEEPLE', junk: 1 })).toEqual(BACK);
    const save = toSave(t.host.room, { savedAt: 1, app: 'test' }, { journal: j });
    const file = parseSaveFile(serializeSaveFile(save));
    expect(journalMatches(file.journal!, file.room.game!, file.room.seq)).not.toBeNull();
    const linked = (await unpackLink(await packLink(toSave(t.host.room, { savedAt: 1, app: 'test' }, { forLink: true })))).room.game!;
    for (const g of [file.room.game!, linked]) {
      expect(places(g)).toEqual(places(START));
      const down = applyAction(g, ONE);
      expect(down.ok && legalActions(down.state, 1).some(a => a.type === 'UNDO_PLACE_MEEPLE')).toBe(true);
    }
  });

  it('the time limit: running out after the meeple was taken back places it and ends the turn', async () => {
    const t = await table({ stepTimeoutMs: STEP_TIMEOUT_MS });
    await act(t.bea, ONE);
    await act(t.bea, BACK);
    expect(t.host.room.stepDeadline).toEqual({ seat: 1, at: t.sched.now() + STEP_TIMEOUT_MS });
    const n = t.host.journal!.moves.length;
    await t.sched.advance(STEP_TIMEOUT_MS);
    expect(t.host.journal!.moves.slice(n).map(m => m.type)).toEqual(['PLACE_MEEPLE', 'END_TURN']);
    expect(t.host.room.log.some(e => e.text === 'Bea did not place their meeple in time.')).toBe(true);
  });

  it('the toggle is not part of the rules fingerprint', () => {
    expect(GO_BACK_TO_MEEPLE).toBe(true);
    expect('GO_BACK_TO_MEEPLE' in FINGERPRINT_EXCLUDED).toBe(true);
    expect('GO_BACK_TO_MEEPLE' in fingerprintInput()).toBe(false);
  });
});
