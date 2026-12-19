// Between the rounds (phase cardDeal, RULES_CHANGES.md #63) through the host: a host change while a
// discard is due and while free Overstock pieces are placed (the game survives, the time limits start
// again on the new host), a save file and a save link of both moments (read back exactly, the link in
// its compact form), and moves for another seat sent by a client (refused by the host).

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { CardType } from '../../engine/config';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, createGame, legalActions, playersOverHandLimit, whoseMove } from '../../engine';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import type { Room } from '../room';
import { diceRngFromSeed, rollDice } from '../dice';
import { packLink, parseSaveFile, serializeSaveFile, toSave, unpackLink } from '../save';
import { ManualScheduler, join, playingRoom, settle } from './helpers';

const LIMIT = 30_000;
const FIVE: CardType[] = ['sinkHole', 'shortSale', 'embezzlement', 'scoutingDrone', 'netSurplusSellOff'];
const NAMES = ['Ann', 'Bea', 'Cy'];
const TOKENS = ['tok-ann-0123456789', 'tok-bea-0123456789', 'tok-cyy-0123456789'];

function ok(r: ReturnType<typeof applyAction>): GameState {
  if (!r.ok) throw new Error(r.error.code);
  return r.state;
}

/** A 3-player round end (round 3 or later) with the given hands and deck top, finished: the hand-out made. */
function dealt(hands: (order: PlayerId[]) => Partial<Record<number, CardType[]>>, top: CardType[]): GameState {
  let s = createGame(5, 3);
  let dice = diceRngFromSeed(5);
  for (let n = 0; n < 5000 && !(s.phase === 'roundEnd' && s.round >= 3 && playersOverHandLimit(s).length === 0); n++) {
    const who = whoseMove(s)!;
    let a = randomBot(s, who);
    if (a.type === 'ROLL_DICE') { const [d, next] = rollDice(dice, s.mineCount); dice = next; a = { type: 'ROLL_DICE', rolls: d }; }
    s = ok(applyAction(s, a));
  }
  const h = hands(s.turnOrder as PlayerId[]);
  let g: GameState = { ...s, cardDeck: [...top, ...s.cardDeck], players: s.players.map(p => ({ ...p, hand: h[p.id] ?? [] })) };
  for (let i = 0; i < 10 && g.phase === 'roundEnd'; i++) g = ok(applyAction(g, { type: 'END_ACTIONS' }));
  expect(g.phase).toBe('cardDeal');
  return g;
}

/** The second in the new order holds five cards and gets a sixth: a discard is due. */
const DISCARD = dealt(o => ({ [o[1]!]: FIVE }), ['sinkHole', 'changingPriorities', 'sinkHole']);
const DISCARDER = DISCARD.turnOrder[1]! as PlayerId;
/** The first in the new order draws Overstock Supplies: three pieces to place. */
const OVERSTOCK = dealt(() => ({}), ['overstockSupplies', 'sinkHole', 'sinkHole']);
const PLACER = OVERSTOCK.turnOrder[OVERSTOCK.activePlayerIndex]! as PlayerId;

function roomOf(game: GameState): Room {
  return playingRoom(game, NAMES.map(name => ({ kind: 'human' as const, name })), 0,
    { factoryOpTimeoutMs: 0, roundEndTimeoutMs: LIMIT, awayPolicy: 'wait', botDelayMs: 0 });
}

interface Table { host: HostSession; sched: ManualScheduler; clients: ClientSession[] }

/** A host for `room` on seat `hostSeat`, the other people connected (or not, `others: false`). */
async function hostFor(room: Room, hostSeat: number, others = true): Promise<Table> {
  const sched = new ManualScheduler();
  const host = new HostSession({ code: 'ROOMA', hostName: NAMES[hostSeat]!, hostToken: TOKENS[hostSeat]!, room, mode: 'takeover', hostSeat, scheduler: sched });
  const clients: ClientSession[] = [];
  clients[hostSeat] = new ClientSession(host.connectLocal(), { name: NAMES[hostSeat]!, token: TOKENS[hostSeat]! });
  if (others) for (const i of [0, 1, 2]) if (i !== hostSeat) clients[i] = join(host, NAMES[i]!, TOKENS[i]!).client;
  await settle();
  return { host, sched, clients };
}

describe('a host change between the rounds', () => {
  it('while a discard is due: the game carries over and the time to discard starts again on the new host', async () => {
    const a = await hostFor(roomOf(DISCARD), 0);
    expect(a.host.room.discardDeadlines?.[DISCARDER]).toBe(a.sched.now() + LIMIT);
    await a.sched.advance(10_000); // a third of the time passes on the old host
    const handed = a.host.room;
    a.host.dispose();

    // Cy takes over (the room as the old host last sent it): a new full time limit.
    const b = await hostFor(handed, 2, false);
    expect(JSON.stringify(b.host.room.game)).toBe(JSON.stringify(handed.game));
    expect(b.host.room.game!.phase).toBe('cardDeal');
    expect(b.host.room.discardDeadlines?.[DISCARDER]).toBe(b.sched.now() + LIMIT);
    await b.sched.advance(LIMIT - 1);
    expect(b.host.room.game!.players[DISCARDER]!.hand.length).toBe(6);
    await b.sched.advance(1);
    expect(b.host.room.game!.players[DISCARDER]!.hand.length).toBe(5);
    expect(['placePiece', 'roll']).toContain(b.host.room.game!.phase);
    b.host.dispose();
  });

  it('while free Overstock pieces are placed: the pieces still to place carry over and the time limit starts again', async () => {
    const a = await hostFor(roomOf(OVERSTOCK), 0);
    expect(a.host.room.roundEndDeadline).toBe(a.sched.now() + LIMIT);
    // The round-end limit covers it: no second clock (the time limit for each step is on, 90 s).
    expect(a.host.room.settings.stepTimeoutMs).toBe(90_000);
    expect(a.host.room.stepDeadline).toBeUndefined();
    // One piece placed by its player.
    const place = legalActions(a.host.room.game!, PLACER).find(x => x.type === 'PLACE_OVERSTOCK_PIECE')!;
    expect((await a.clients[PLACER]!.act(place)).ok).toBe(true);
    await settle();
    expect(a.host.room.game!.overstockPieces.length).toBe(2);
    const handed = a.host.room;
    a.host.dispose();

    const newHost = PLACER === 2 ? 1 : 2;
    const b = await hostFor(handed, newHost, false);
    expect(JSON.stringify(b.host.room.game)).toBe(JSON.stringify(handed.game));
    expect(b.host.room.roundEndDeadline).toBe(b.sched.now() + LIMIT);
    const board = b.host.room.game!.board.length;
    await b.sched.advance(LIMIT);
    expect(b.host.room.game!.board.length).toBe(board + 1); // placed where the stand-in would put it
    await b.sched.advance(2 * LIMIT);
    expect(['placePiece', 'roll']).toContain(b.host.room.game!.phase);
    b.host.dispose();
  });
});

describe('a save of a moment between the rounds', () => {
  for (const [label, game] of [['a discard due', DISCARD], ['free Overstock pieces to place', OVERSTOCK]] as const) {
    it(`${label}: a save file and a save link read back exactly; the link is the compact one`, async () => {
      const room = roomOf(game);
      const save = toSave(room, { savedAt: 1, app: 'test' });
      const file = parseSaveFile(serializeSaveFile(save));
      expect(JSON.stringify(file.room.game)).toBe(JSON.stringify(save.room.game));
      expect(file.room.game!.phase).toBe('cardDeal');
      const linkSave = toSave(room, { savedAt: 1, app: 'test' }, { forLink: true });
      const link = await packLink(linkSave);
      expect(link.startsWith('v2.')).toBe(true); // not the uncompressed fallback ('v1.')
      const back = await unpackLink(link);
      expect(JSON.stringify(back.room.game)).toBe(JSON.stringify(linkSave.room.game));
      expect(back.room.game!.cardDeal).toEqual(game.cardDeal);
      expect(back.room.game!.overstockPieces).toEqual(game.overstockPieces);
      expect(back.room.game!.players.map(p => p.hand)).toEqual(game.players.map(p => p.hand));
    });
  }
});

describe('moves for another seat between the rounds', () => {
  it('a free Overstock piece sent by someone else is refused by the host', async () => {
    const t = await hostFor(roomOf(OVERSTOCK), 0);
    const other = ([0, 1, 2] as PlayerId[]).find(p => p !== PLACER)!;
    const place = legalActions(t.host.room.game!, PLACER).find(x => x.type === 'PLACE_OVERSTOCK_PIECE')! as Action;
    const r = await t.clients[other]!.act(place);
    expect(r.ok).toBe(false);
    expect(t.host.room.game!.overstockPieces.length).toBe(3);
    t.host.dispose();
  });

  it('a discard for another seat is refused by the host', async () => {
    const t = await hostFor(roomOf(DISCARD), 0);
    const other = ([0, 1, 2] as PlayerId[]).find(p => p !== DISCARDER)!;
    const forThem = await t.clients[other]!.act({ type: 'DISCARD_CARD', cardType: 'sinkHole', by: DISCARDER });
    expect(!forThem.ok && forThem.error.code).toBe('NOT_YOUR_MOVE');
    const own = await t.clients[other]!.act({ type: 'DISCARD_CARD', cardType: 'sinkHole' });
    expect(own.ok).toBe(false);
    expect(t.host.room.game!.players[DISCARDER]!.hand.length).toBe(6);
    t.host.dispose();
  });
});
