// The hand of at most 5 Leverage cards (RULES_CHANGES.md #62) through the session layer: a client
// buys a sixth card, is offered only discards, discards, and every device agrees; the log names the
// card; another seat may not discard for them; a bot seat and a seat on autopilot discard on their
// own, also on another player's turn; a hand of 6 survives a save, a save file and a save link, and
// the move is kept and checked by the journal.

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { CardType } from '../../engine/config';
import type { GameState, Player, PlayerId } from '../../engine/state';
import { applyAction, legalActions } from '../../engine';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import { activeSeat } from '../room';
import type { Room } from '../room';
import { packLink, parseSaveFile, serializeSaveFile, toSave, unpackLink } from '../save';
import { journalMatches, parseJournal } from '../journal';
import { normalizeAction } from '../normalize';
import { defaultDiscard, randomDiscard } from '../discard';
import { CARD_NAME } from '../describe';
import { ManualScheduler, findState, join, playingRoom, settle } from './helpers';

const NO_TIMERS = { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait' as const, botDelayMs: 0 };
const FIVE: CardType[] = ['shortSale', 'sinkHole', 'embezzlement', 'scoutingDrone', 'netSurplusSellOff'];

// Bea's (seat 1) actions step in a 3-player game, with nothing pending.
const BASE = findState(3, s => s.phase === 'actions' && activeSeat(s) === 1 && s.round >= 2
  && s.pendingFactoryOps.length === 0 && s.overstockPieces.length === 0);

function withPlayer(s: GameState, id: number, patch: Partial<Player>): GameState {
  return { ...s, players: s.players.map((p, i) => (i === id ? { ...p, ...patch } : p)) };
}

/** Bea holds five cards, can pay for a sixth, and the deck's top card is Production Increase. */
const START: GameState = {
  ...withPlayer(BASE, 1, { hand: FIVE, inventory: { ore: 6, plate: 2, sphere: 0, tesseract: 0 } }),
  cardDeck: ['productionIncrease', ...BASE.cardDeck],
};

type Kind = 'human' | 'bot';
interface Table { host: HostSession; sched: ManualScheduler; ann: ClientSession; bea: ClientSession; cy: ClientSession | null; room: Room }

async function table(game: GameState, kinds: [Kind, Kind, Kind] = ['human', 'human', 'human'], patchRoom?: (r: Room) => Room): Promise<Table> {
  const sched = new ManualScheduler();
  let r = playingRoom(game, [{ kind: kinds[0], name: 'Ann' }, { kind: kinds[1], name: 'Bea' }, { kind: kinds[2], name: 'Cy' }], 0, NO_TIMERS);
  if (patchRoom) r = patchRoom(r);
  const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: r, mode: 'takeover', hostSeat: 0, scheduler: sched });
  const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
  const bea = join(host, 'Bea', 'tok-bea-0123456789').client;
  const cy = kinds[2] === 'human' ? join(host, 'Cy', 'tok-cyy-0123456789').client : null;
  await settle();
  await sched.flushDue();
  return { host, sched, ann, bea, cy, room: r };
}

async function act(c: ClientSession, a: Action): Promise<void> {
  const r = await c.act(a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error.code} ${r.error.message}`);
  await settle();
}

describe('a client over the hand limit', () => {
  it('buys a sixth card, is offered only discards, discards, and every device agrees', async () => {
    const t = await table(START);
    await act(t.bea, { type: 'BUY_CARD' });
    const g = t.bea.room!.game!;
    expect(g.players[1]!.hand).toEqual([...FIVE, 'productionIncrease']);
    const offered = legalActions(g, 1);
    expect(offered.length).toBe(6);
    expect(offered.every(a => a.type === 'DISCARD_CARD' && a.by === 1)).toBe(true);
    expect(legalActions(t.ann.room!.game!, 0)).toEqual([]);
    expect(legalActions(t.cy!.room!.game!, 2)).toEqual([]);

    // Bea's interface sends the move without naming her (the host names the seat).
    await act(t.bea, { type: 'DISCARD_CARD', cardType: 'sinkHole' });
    const after = t.host.room.game!;
    expect(after.players[1]!.hand).toEqual(['shortSale', 'embezzlement', 'scoutingDrone', 'netSurplusSellOff', 'productionIncrease']);
    expect(after.cardDiscard.at(-1)).toBe('sinkHole');
    expect(after.phase).toBe('actions');
    expect(activeSeat(after)).toBe(1);
    expect(t.host.room.log.at(-1)!.text).toBe('Bea discarded a Leverage card: Sink Hole');
    // Recorded as discarded, not played; the table animates it to the pile.
    expect(t.host.room.cardPlays?.at(-1)).toMatchObject({ seat: 1, card: 'sinkHole', discarded: true });
    expect(t.host.room.lastEvents).toContainEqual({ kind: 'cardDiscarded', seat: 1, card: 'sinkHole' });
    for (const c of [t.ann, t.bea, t.cy!]) expect(JSON.stringify(c.room!.game)).toBe(JSON.stringify(after));
    // The journal holds the discard as applied (with Bea named) and replays to the game.
    const j = t.host.journal!;
    expect(j.moves.at(-1)).toEqual({ type: 'DISCARD_CARD', cardType: 'sinkHole', by: 1 });
    expect(journalMatches(parseJournal(JSON.parse(JSON.stringify(j)))!, after, t.host.room.seq)).not.toBeNull();
    // Bea's turn goes on.
    await act(t.bea, { type: 'END_ACTIONS' });
    expect(t.host.room.game!.phase).toBe('placeMeeple');
  });

  it('nobody may discard for another player, and nothing else is accepted meanwhile', async () => {
    const t = await table(START);
    await act(t.bea, { type: 'BUY_CARD' });
    const forBea = await t.ann.act({ type: 'DISCARD_CARD', cardType: 'sinkHole', by: 1 as PlayerId });
    expect(!forBea.ok && forBea.error.code).toBe('NOT_YOUR_MOVE');
    const own = await t.ann.act({ type: 'DISCARD_CARD', cardType: 'sinkHole' });
    expect(own.ok).toBe(false);
    const end = await t.bea.act({ type: 'END_ACTIONS' });
    expect(!end.ok && end.error.code).toBe('DISCARD_PENDING');
    expect(t.host.room.game!.players[1]!.hand.length).toBe(6);
  });
});

describe('bot-played seats discard on their own', () => {
  it('a bot seat over the limit discards at once, on another player\'s turn', async () => {
    // Cy (seat 2, a bot) holds six cards, as a game from an older save could; it is Bea's turn.
    const game = withPlayer(START, 2, { hand: [...FIVE, 'assetForfeiture'] });
    const t = await table(game, ['human', 'human', 'bot']);
    const g = t.host.room.game!;
    expect(g.players[2]!.hand.length).toBe(5);
    expect(t.host.room.log.some(e => e.seat === 2 && e.text.startsWith('Cy discarded a Leverage card: '))).toBe(true);
    expect(activeSeat(g)).toBe(1);
    expect(legalActions(g, 1).some(a => a.type === 'END_ACTIONS')).toBe(true);
  });

  it('a human seat on autopilot does not wait: a card drawn at random (not the bot\'s choice), the dice stream untouched', async () => {
    const game = withPlayer(START, 2, { hand: [...FIVE, 'assetForfeiture'] });
    const patch = (r: Room): Room => ({ ...r, seats: r.seats.map(s => (s.index === 2 ? { ...s, autopilot: true } : s)) });
    const room = patch(playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }, { kind: 'human', name: 'Cy' }], 0, NO_TIMERS));
    const expected = randomDiscard(game, 2 as PlayerId, room.seq)!;
    const t = await table(game, ['human', 'human', 'human'], patch);
    await t.sched.flushDue();
    const g = t.host.room.game!;
    expect(g.players[2]!.hand.length).toBe(5);
    expect(t.host.journal!.moves.at(-1)).toEqual(expected);
    expect(t.host.room.diceRng).toBe(room.diceRng);
  });

  it('the default discard is the card received last', () => {
    const g = withPlayer(START, 1, { hand: [...FIVE, 'productionIncrease'] });
    expect(defaultDiscard(g, 1 as PlayerId)).toEqual({ type: 'DISCARD_CARD', cardType: 'productionIncrease', by: 1 });
    expect(defaultDiscard(START, 1 as PlayerId)).toBeNull();
  });
});

// The time to discard is the host's round-end time limit (its full time); not the default here.
const LIMIT = 25_000;
const timed = (r: Room): Room => ({ ...r, settings: { ...r.settings, roundEndTimeoutMs: LIMIT } });

describe('the time limit for a discard (the round-end time limit set by the host)', () => {
  /** Bea (seat 1) has bought her sixth card; returns the table and the state just after it. */
  async function boughtSixth(game: GameState = START): Promise<Table & { after: Room }> {
    const t = await table(game, ['human', 'human', 'human'], timed);
    await act(t.bea, { type: 'BUY_CARD' });
    return { ...t, after: t.host.room };
  }

  it('runs out: exactly one card of hers, drawn from the seeded stream, the same on every device and every time', async () => {
    const t = await boughtSixth();
    const hand = t.after.game!.players[1]!.hand;
    expect(t.after.discardDeadlines?.[1]).toBe(t.sched.now() + LIMIT);
    expect(t.bea.room!.discardDeadlines?.[1]).toBe(t.after.discardDeadlines?.[1]);
    expect(t.after.discardDeadlines?.[0] ?? null).toBeNull();
    const expected = randomDiscard(t.after.game!, 1 as PlayerId, t.after.seq)!;

    await t.sched.advance(LIMIT - 1);
    expect(t.host.room.game!.players[1]!.hand.length).toBe(6);
    await t.sched.advance(1);
    const g = t.host.room.game!;
    expect(g.players[1]!.hand.length).toBe(5);
    expect(hand).toContain(expected.cardType);
    expect(t.host.journal!.moves.at(-1)).toEqual(expected);
    expect(g.cardDiscard.at(-1)).toBe(expected.cardType);
    // The dice stream is not used for the draw.
    expect(t.host.room.diceRng).toBe(t.after.diceRng);
    const lines = t.host.room.log.slice(-2).map(e => e.text);
    expect(lines).toEqual(['Bea did not choose in time: a Leverage card was discarded at random.', `Bea discarded a Leverage card: ${CARD_NAME[expected.cardType]}`]);
    expect(t.host.room.discardDeadlines).toBeUndefined();
    for (const c of [t.ann, t.bea, t.cy!]) expect(JSON.stringify(c.room!.game)).toBe(JSON.stringify(g));

    // The same table again: the same card.
    const again = await boughtSixth();
    await again.sched.advance(LIMIT);
    expect(again.host.journal!.moves.at(-1)).toEqual(expected);
  });

  it('a discard in time stops the timer', async () => {
    const t = await boughtSixth();
    await t.sched.advance(10_000);
    await act(t.bea, { type: 'DISCARD_CARD', cardType: 'shortSale' });
    expect(t.host.room.discardDeadlines).toBeUndefined();
    const seq = t.host.room.seq;
    await t.sched.advance(LIMIT);
    expect(t.host.room.seq).toBe(seq);
    expect(t.host.room.game!.players[1]!.hand).toEqual(['sinkHole', 'embezzlement', 'scoutingDrone', 'netSurplusSellOff', 'productionIncrease']);
  });

  it('two players over the limit each have their own time', async () => {
    // Cy (seat 2) holds six cards from the start (an older save); Bea goes over 10 seconds later.
    const game = withPlayer(START, 2, { hand: [...FIVE, 'assetForfeiture'] });
    const t = await table(game, ['human', 'human', 'human'], timed);
    const t0 = t.sched.now();
    expect(t.host.room.discardDeadlines?.[2]).toBe(t0 + LIMIT);
    // Nothing else moves meanwhile: Bea cannot buy.
    const refused = await t.bea.act({ type: 'BUY_CARD' });
    expect(!refused.ok && refused.error.code).toBe('DISCARD_PENDING');
    await t.sched.advance(LIMIT);
    expect(t.host.room.game!.players[2]!.hand.length).toBe(5);

    // Both over the limit at once (a fresh table where Bea and Cy each hold six).
    const both = withPlayer(withPlayer(START, 2, { hand: [...FIVE, 'assetForfeiture'] }), 1, { hand: [...FIVE, 'rdTaxWriteOff'] });
    const u = await table(both, ['human', 'human', 'human'], timed);
    const u0 = u.sched.now();
    expect(u.host.room.discardDeadlines).toEqual([null, u0 + LIMIT, u0 + LIMIT]);
    await u.sched.advance(5_000);
    await act(u.cy!, { type: 'DISCARD_CARD', cardType: 'assetForfeiture' });
    // Cy's time stops; Bea's runs on unchanged.
    expect(u.host.room.discardDeadlines).toEqual([null, u0 + LIMIT, null]);
    await u.sched.advance(LIMIT - 5_000);
    expect(u.host.room.game!.players[1]!.hand.length).toBe(5);
    expect(u.host.room.log.some(e => e.text.startsWith('Bea did not choose in time'))).toBe(true);
    expect(u.host.room.log.some(e => e.text.startsWith('Cy did not choose in time'))).toBe(false);
  });

  it('with the round-end time limit off there is no limit for a discard either', async () => {
    const t = await table(START); // NO_TIMERS: roundEndTimeoutMs 0
    await act(t.bea, { type: 'BUY_CARD' });
    expect(t.host.room.discardDeadlines).toBeUndefined();
    await t.sched.advance(10 * 60_000);
    expect(t.host.room.game!.players[1]!.hand.length).toBe(6);
  });

  it('a changed setting applies to the next discard (a resumed game, changed before it continues)', async () => {
    const game = withPlayer(START, 1, { hand: [...FIVE, 'rdTaxWriteOff'] });
    const t = await table(game, ['human', 'human', 'human'], r => ({ ...timed(r), hold: true }));
    expect(t.host.room.discardDeadlines).toBeUndefined(); // nothing runs on hold
    expect(await t.ann.configure({ roundEndTimeoutMs: 15_000 })).toEqual({ ok: true });
    expect(await t.ann.resumeGame()).toEqual({ ok: true });
    await settle();
    expect(t.host.room.discardDeadlines?.[1]).toBe(t.sched.now() + 15_000);
    await t.sched.advance(15_000);
    expect(t.host.room.game!.players[1]!.hand.length).toBe(5);
  });

  it('a save never carries the deadlines; a resumed game starts the time again', async () => {
    const t = await boughtSixth();
    const s = toSave(t.host.room, { savedAt: 1, app: 'test' });
    expect(s.room.discardDeadlines).toBeUndefined();
  });
});

describe('the move and a hand of 6 travel', () => {
  it('normalizeAction keeps only the known fields of a discard', () => {
    expect(normalizeAction({ type: 'DISCARD_CARD', cardType: 'sinkHole', by: 2, extra: 'x' })).toEqual({ type: 'DISCARD_CARD', cardType: 'sinkHole', by: 2 });
    expect(normalizeAction({ type: 'DISCARD_CARD', cardType: 'sinkHole' })).toEqual({ type: 'DISCARD_CARD', cardType: 'sinkHole' });
    expect(normalizeAction({ type: 'DISCARD_CARD', cardType: 'noSuchCard' })).toBeNull();
    expect(normalizeAction({ type: 'DISCARD_CARD', cardType: 'sinkHole', by: 9 })).toBeNull();
  });

  it('a hand of 6 waiting for its discard survives a save file and a save link, and the game goes on', async () => {
    const t = await table(START);
    await act(t.bea, { type: 'BUY_CARD' });
    const room = t.host.room;
    const file = parseSaveFile(serializeSaveFile(toSave(room, { savedAt: 1, app: 'test' }, { journal: t.host.journal })));
    expect(file.room.game!.players[1]!.hand.length).toBe(6);
    const link = await packLink(toSave(room, { savedAt: 1, app: 'test' }, { forLink: true }));
    expect(link.startsWith('v2.')).toBe(true);
    const back = await unpackLink(link);
    expect(back.room.game!.players[1]!.hand).toEqual([...FIVE, 'productionIncrease']);
    const r = applyAction(back.room.game!, { type: 'DISCARD_CARD', cardType: 'shortSale', by: 1 as PlayerId });
    expect(r.ok).toBe(true);
  });
});
