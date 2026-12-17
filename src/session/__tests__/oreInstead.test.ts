// Ore instead of the free Leverage card (RULES_CHANGES.md #68) through the session layer: a person
// takes Ore online and every device agrees; a person's round-end time running out takes the card;
// nobody chooses for another seat; and a whole game of one person and bots with Ore taken replays
// exactly and survives the device save, the save file and the save link.

import { describe, expect, it } from 'vitest';
import type { GameState, PlayerId } from '../../engine/state';
import { ROUND_END_CARD, ROUND_END_PROCEDURE } from '../../engine/config';
import { applyAction, createGame, legalActions, oreChoiceFor, playersOverHandLimit, whoseMove } from '../../engine';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import type { Room } from '../room';
import { diceRngFromSeed, rollDice } from '../dice';
import { journalEnd, journalMatches, replayTo } from '../journal';
import { makeReplay, serializeReplay, validateReplay, verifyReplay } from '../replay';
import { packLink, packSaveFile, parseSaveFile, readSaveFile, serializeSaveFile, toSave, unpackLink } from '../save';
import { ManualScheduler, driveHumans, join, playingRoom, settle } from './helpers';

const NO_TIMERS = { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait' as const, botDelayMs: 0 };
const NAMES = ['Ann', 'Bea', 'Cy'];

/** A round end of a 3-player game (round 3 or later), nobody over the limit, every player with no Ore and no cards. */
function roundEnd(): GameState {
  let s = createGame(5, 3);
  let dice = diceRngFromSeed(5);
  for (let n = 0; n < 5000 && !(s.phase === 'roundEnd' && s.round >= 3 && playersOverHandLimit(s).length === 0); n++) {
    const who = whoseMove(s)!;
    let a = randomBot(s, who);
    if (a.type === 'ROLL_DICE') { const [d, next] = rollDice(dice, s.mineCount); dice = next; a = { type: 'ROLL_DICE', rolls: d }; }
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(r.error.code);
    s = r.state;
  }
  expect(s.phase).toBe('roundEnd');
  return { ...s, players: s.players.map(p => ({ ...p, hand: [], inventory: { ...p.inventory, ore: 0 } })) };
}

interface Table { host: HostSession; sched: ManualScheduler; clients: Record<number, ClientSession> }

async function table(game: GameState, settings: Partial<Room['settings']> = {}, present: number[] = [0, 1, 2]): Promise<Table> {
  const sched = new ManualScheduler();
  const room = playingRoom(game, NAMES.map(name => ({ kind: 'human' as const, name })), 0, { ...NO_TIMERS, ...settings });
  const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched });
  const clients: Record<number, ClientSession> = { 0: new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' }) };
  if (present.includes(1)) clients[1] = join(host, 'Bea', 'tok-bea-0123456789').client;
  if (present.includes(2)) clients[2] = join(host, 'Cy', 'tok-cyy-0123456789').client;
  await settle();
  return { host, sched, clients };
}

const sameEverywhere = (t: Table): void => {
  const g = JSON.stringify(t.host.room.game);
  for (const c of Object.values(t.clients)) expect(JSON.stringify(c.room!.game)).toBe(g);
};

describe('a person takes Ore instead of the free card online', () => {
  it('the host takes it, every device agrees, and the log and the events say so', async () => {
    const base = roundEnd();
    const t = await table(base);
    const n = base.mineCount + 1;
    // Ann's device lists the choice from its own config, with her player named (taken together).
    const listed = legalActions(t.clients[0]!.room!.game!, 0).filter(a => a.type === 'END_ACTIONS');
    expect(listed.map(a => (a.type === 'END_ACTIONS' ? a.take ?? 'card' : null))).toEqual(['card', 'ore']);
    expect((await t.clients[0]!.act({ type: 'END_ACTIONS', take: 'ore' })).ok).toBe(true);
    await settle();
    expect(t.host.room.game!.oreInstead).toEqual([0]);
    sameEverywhere(t);
    for (const seat of [1, 2]) {
      if (t.host.room.game!.phase !== 'roundEnd') break;
      expect((await t.clients[seat]!.act({ type: 'END_ACTIONS' })).ok).toBe(true);
      await settle();
    }
    const g = t.host.room.game!;
    expect(['placePiece', 'roll']).toContain(g.phase);
    expect(g.players[0]!.inventory.ore).toBe(n);
    expect(g.players[0]!.hand).toEqual([]);
    expect(g.freeCards!.dealt.find(d => d.player === 0)).toEqual({ player: 0, card: null, ore: n });
    for (const p of [1, 2]) expect(g.freeCards!.dealt.find(d => d.player === p)!.card).not.toBeNull();
    const texts = t.host.room.log.map(e => e.text);
    expect(texts.some(x => /^End of round \d+: every player takes a free Leverage card or Ore instead\.$/.test(x))).toBe(true);
    expect(texts).toContain(`Ann takes ${n} Ore instead of a free Leverage card.`);
    // Her Done said the choice when she made it (the replay viewer shows the same words).
    expect(texts).toContain('Ann finished their round-end steps, choosing Ore instead of a free Leverage card');
    expect(t.host.room.lastEvents).toContainEqual({ kind: 'freeCard', seat: 0, card: null, playedOnDraw: false, got: false, ore: n });
    sameEverywhere(t);
  });

  it('one at a time, too: the active person chooses with their Done', async () => {
    const was = ROUND_END_PROCEDURE.together;
    ROUND_END_PROCEDURE.together = false;
    try {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
      const { roundEnd: _r, ...base } = roundEnd();
      const t = await table(base);
      const first = base.turnOrder[base.activePlayerIndex]!;
      const other = base.turnOrder.find(p => p !== first)!;
      // Not their turn: refused, nothing chosen.
      expect((await t.clients[other]!.act({ type: 'END_ACTIONS', take: 'ore' })).ok).toBe(false);
      expect(t.host.room.game!.oreInstead).toBeUndefined();
      expect((await t.clients[first]!.act({ type: 'END_ACTIONS', take: 'ore' })).ok).toBe(true);
      await settle();
      expect(t.host.room.game!.oreInstead).toEqual([first]);
      sameEverywhere(t);
    } finally { ROUND_END_PROCEDURE.together = was; }
  });
});

describe('nobody chooses for another seat', () => {
  it('a Done naming another player is refused, and changes nothing', async () => {
    const t = await table(roundEnd());
    const r = await t.clients[1]!.act({ type: 'END_ACTIONS', by: 0 as PlayerId, take: 'ore' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('NOT_YOUR_MOVE');
    expect(t.host.room.game!.oreInstead).toBeUndefined();
    expect(t.host.room.game!.roundEnd!.done).toEqual([]);
  });

  it('a player who holds the most Ore allowed is not offered it, and the host refuses it', async () => {
    const base = roundEnd();
    const full = { ...base, players: base.players.map(p => (p.id === 0 ? { ...p, inventory: { ...p.inventory, ore: 6 } } : p)) };
    const t = await table(full);
    expect(oreChoiceFor(full, 0)).toBe(0);
    expect(legalActions(full, 0).some(a => a.type === 'END_ACTIONS' && a.take === 'ore')).toBe(false);
    const r = await t.clients[0]!.act({ type: 'END_ACTIONS', take: 'ore' });
    expect(r.ok).toBe(false);
    expect(t.host.room.game!.oreInstead).toBeUndefined();
  });
});

describe('a person\'s round-end time runs out', () => {
  it('the host\'s Done takes the free card, not the Ore', async () => {
    const base = roundEnd();
    const t = await table(base, { roundEndTimeoutMs: 30_000 });
    // Bea and Cy finish (Cy takes Ore); Ann does nothing.
    expect((await t.clients[1]!.act({ type: 'END_ACTIONS' })).ok).toBe(true);
    expect((await t.clients[2]!.act({ type: 'END_ACTIONS', take: 'ore' })).ok).toBe(true);
    await settle();
    expect(t.host.room.game!.phase).toBe('roundEnd');
    await t.sched.advance(30_000);
    const g = t.host.room.game!;
    expect(['placePiece', 'roll', 'cardDeal']).toContain(g.phase);
    expect(g.freeCards!.dealt.find(d => d.player === 0)!.card).not.toBeNull();
    expect(g.freeCards!.dealt.find(d => d.player === 0)!.ore).toBe(0);
    expect(g.freeCards!.dealt.find(d => d.player === 2)).toEqual({ player: 2, card: null, ore: base.mineCount + 1 });
    expect(t.host.room.log.some(e => e.text === "Ann's round-end steps timed out.")).toBe(true);
    sameEverywhere(t);
  });
});

describe('a whole game of one person and two bots with Ore taken', () => {
  it('replays exactly, and the device save, the save file and the save link carry it', async () => {
    expect(ROUND_END_CARD).toEqual({ enabled: true, oreInstead: 'minesPlusOne' });
    const sched = new ManualScheduler();
    const room = playingRoom(createGame(31, 3), [{ kind: 'human', name: 'Ann' }, { kind: 'bot', name: 'Bot 1' }, { kind: 'bot', name: 'Bot 2' }], 0,
      { ...NO_TIMERS, botSpeed: 'instant' });
    const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched });
    const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
    await settle();
    // Ann (played by the Hard Bot's choice, driveHumans) until she has taken Ore once, then a save
    // in the middle of a round end where a player has chosen Ore, then on to the end.
    let midChoice: Room | null = null;
    host.subscribe(() => {
      const g = host.room.game;
      if (!midChoice && g && g.phase === 'roundEnd' && (g.oreInstead?.length ?? 0) > 0) midChoice = JSON.parse(JSON.stringify(host.room)) as Room;
    });
    await driveHumans(host, { 0: ann }, r => r.phase === 'finished', 8000, sched);
    const final = host.room;
    const g = final.game!;
    expect(g.gameOver).toBe(true);
    expect(JSON.stringify(ann.room!.game)).toBe(JSON.stringify(g));
    const journal = host.journal!;
    expect(journalEnd(journal)).toBe(final.seq);
    const taken = journal.moves.filter(m => m.type === 'END_ACTIONS' && m.take === 'ore');
    expect(taken.length).toBeGreaterThan(0);
    // Ann herself took Ore at least once (the Hard Bot's choice made for her by driveHumans).
    expect(taken.some(m => m.type === 'END_ACTIONS' && (m.by ?? 0) === 0)).toBe(true);
    expect(replayTo(journal, final.seq)).toEqual(g);

    // The replay file, as text: every move checks out and ends at the same state.
    const replay = validateReplay(JSON.parse(serializeReplay(makeReplay(final, journal, { savedAt: 1, app: 'test' }))));
    const cursor = await verifyReplay(replay, { yieldEvery: 0 });
    expect(cursor.refused).toBeNull();
    expect(cursor.sameRules).toBe(true);
    expect(cursor.stateAt(cursor.length)).toEqual(g);

    // The saves, at the end and in the middle of a round end with an Ore choice made.
    expect(midChoice).not.toBeNull();
    const mid = midChoice! as Room;
    for (const r of [final, mid]) {
      const device = toSave(r, { savedAt: 2, app: 'test' }, { journal });
      const back = parseSaveFile(serializeSaveFile(device));
      expect(back.room.game).toEqual(r.game);
      const file = await readSaveFile(await packSaveFile(device));
      expect(JSON.stringify(file.room.game)).toBe(JSON.stringify(device.room.game));
      if (r === final) expect(journalMatches(file.journal!, file.room.game!, file.room.seq)).not.toBeNull();
      const forLink = toSave(r, { savedAt: 2, app: 'test' }, { forLink: true });
      const link = await packLink(forLink);
      expect(link.startsWith('v2.')).toBe(true);
      expect(link.length).toBeLessThan(6000);
      expect(JSON.stringify(await unpackLink(link))).toBe(JSON.stringify(forLink));
    }
    expect(mid.game!.oreInstead!.length).toBeGreaterThan(0);
    // Resumed from the link in the middle of the round end, the choice made is still there.
    const resumed = await unpackLink(await packLink(toSave(mid, { savedAt: 3, app: 'test' }, { forLink: true })));
    expect(resumed.room.game!.oreInstead).toEqual(mid.game!.oreInstead);
  }, 180_000);
});
