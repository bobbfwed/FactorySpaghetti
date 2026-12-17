// The free Leverage card at the end of a round (RULES_CHANGES.md #63) through the session layer:
// the hand-out's log lines, a person who gets a sixth card discards (or the time runs out, also for
// a player who is away), a free Overstock Supplies placed by its person (or by the stand-in when the
// time runs out), and a whole game with the rule on where every device agrees.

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
import { ManualScheduler, driveHumans, join, playingRoom, settle } from './helpers';

const NO_TIMERS = { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait' as const, botDelayMs: 0 };
const FIVE: CardType[] = ['sinkHole', 'shortSale', 'embezzlement', 'scoutingDrone', 'netSurplusSellOff'];

/** A round end of a 3-player game (round 3 or later), nobody over the limit, with its hands and deck set. */
function roundEnd(hands: Partial<Record<number, CardType[]>>, top: CardType[]): GameState {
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
  return {
    ...s, cardDeck: [...top, ...s.cardDeck],
    players: s.players.map(p => ({ ...p, hand: hands[p.id] ?? [] })),
  };
}

interface Table { host: HostSession; sched: ManualScheduler; clients: Record<number, ClientSession> }

async function table(game: GameState, settings: Partial<Room['settings']> = {}, present: number[] = [0, 1, 2]): Promise<Table> {
  const sched = new ManualScheduler();
  const room = playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }, { kind: 'human', name: 'Cy' }], 0, { ...NO_TIMERS, ...settings });
  const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched });
  const clients: Record<number, ClientSession> = { 0: new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' }) };
  if (present.includes(1)) clients[1] = join(host, 'Bea', 'tok-bea-0123456789').client;
  if (present.includes(2)) clients[2] = join(host, 'Cy', 'tok-cyy-0123456789').client;
  await settle();
  return { host, sched, clients };
}

/** Every present person finishes their round-end steps. */
async function finishAll(t: Table): Promise<void> {
  for (const seat of [0, 1, 2]) {
    const c = t.clients[seat];
    if (!c || t.host.room.game!.phase !== 'roundEnd') continue;
    const r = await c.act({ type: 'END_ACTIONS' });
    if (!r.ok) throw new Error(r.error.code);
    await settle();
  }
}

describe('the hand-out through the host', () => {
  it('logs one line for the hand-out and names a free card played at once; the next round starts', async () => {
    const t = await table(roundEnd({}, ['sinkHole', 'solarFlare', 'shortSale']));
    const order = t.host.room.game!.turnOrder;
    await finishAll(t);
    const g = t.host.room.game!;
    expect(['placePiece', 'roll']).toContain(g.phase);
    const texts = t.host.room.log.map(e => e.text);
    expect(texts.some(x => /^End of round \d+: every player takes a free Leverage card\.$/.test(x))).toBe(true);
    const bName = ['Ann', 'Bea', 'Cy'][order[1]!]!;
    expect(texts).toContain(`${bName}'s free card is Solar Flare: every player receives 2 Power Tokens.`);
    // A card that went into a hand is not named.
    expect(texts.some(x => x.includes('Sink Hole') || x.includes('Short Sale'))).toBe(false);
    expect(t.host.room.lastEvents.filter(e => e.kind === 'freeCard').length).toBe(3);
    for (const c of Object.values(t.clients)) expect(JSON.stringify(c.room!.game)).toBe(JSON.stringify(g));
  });

  it('a person given a sixth card discards before the next round', async () => {
    const t = await table(roundEnd({ 1: FIVE }, ['changingPriorities', 'changingPriorities', 'changingPriorities']));
    await finishAll(t);
    expect(t.host.room.game!.phase).toBe('cardDeal');
    expect(legalActions(t.clients[1]!.room!.game!, 1).every(a => a.type === 'DISCARD_CARD')).toBe(true);
    // Nobody else may do anything meanwhile.
    expect((await t.clients[0]!.act({ type: 'END_TURN' })).ok).toBe(false);
    expect((await t.clients[1]!.act({ type: 'DISCARD_CARD', cardType: 'changingPriorities' })).ok).toBe(true);
    await settle();
    expect(['placePiece', 'roll']).toContain(t.host.room.game!.phase);
    expect(t.host.room.log.some(e => e.text === 'Bea discarded a Leverage card: Changing Priorities')).toBe(true);
  });

  it('the time runs out (the round-end time limit), also for a player who is away: a random card goes', async () => {
    const t = await table(roundEnd({ 1: FIVE }, ['changingPriorities', 'changingPriorities', 'changingPriorities']),
      { roundEndTimeoutMs: 30_000 }, [0, 2]);
    // Bea is away: her round-end steps end when her time runs out, then her discard waits as long again.
    await finishAll(t);
    await t.sched.advance(30_000);
    expect(t.host.room.game!.phase).toBe('cardDeal');
    expect(t.host.room.discardDeadlines?.[1]).toBe(t.sched.now() + 30_000);
    await t.sched.advance(30_000);
    expect(t.host.room.game!.players[1]!.hand.length).toBe(5);
    expect(['placePiece', 'roll']).toContain(t.host.room.game!.phase);
    expect(t.host.room.log.some(e => e.text.startsWith('Bea did not choose in time'))).toBe(true);
  });
});

describe('a free Overstock Supplies of a person', () => {
  it('its player places the pieces; the others wait; the next round then starts', async () => {
    const base = roundEnd({}, ['overstockSupplies', 'sinkHole', 'sinkHole']);
    const first = base.turnOrder[0]!;
    const t = await table(base);
    await finishAll(t);
    let g = t.host.room.game!;
    expect(g.phase).toBe('cardDeal');
    expect(g.turnOrder[g.activePlayerIndex]).toBe(first);
    const others = [0, 1, 2].filter(s => s !== first);
    for (const o of others) expect(legalActions(g, o as PlayerId)).toEqual([]);
    for (let i = 0; i < 3 && g.phase === 'cardDeal'; i++) {
      const place = legalActions(g, first).find(a => a.type === 'PLACE_OVERSTOCK_PIECE') as Action;
      expect((await t.clients[first]!.act(place)).ok).toBe(true);
      await settle();
      g = t.host.room.game!;
    }
    expect(['placePiece', 'roll']).toContain(g.phase);
  });

  it('when the round-end time limit runs out, the piece goes where the stand-in would put it', async () => {
    const base = roundEnd({}, ['overstockSupplies', 'sinkHole', 'sinkHole']);
    const t = await table(base, { roundEndTimeoutMs: 20_000 });
    await finishAll(t);
    expect(t.host.room.game!.phase).toBe('cardDeal');
    expect(t.host.room.roundEndDeadline).toBe(t.sched.now() + 20_000);
    const board = t.host.room.game!.board.length;
    await t.sched.advance(20_000);
    expect(t.host.room.game!.board.length).toBe(board + 1);
    await t.sched.advance(3 * 20_000);
    expect(['placePiece', 'roll']).toContain(t.host.room.game!.phase);
  });
});

describe('a whole game with the free card', () => {
  it('one person and two bots play to the end; every device agrees', async () => {
    const sched = new ManualScheduler();
    const room = playingRoom(createGame(31, 3), [{ kind: 'human', name: 'Ann' }, { kind: 'bot', name: 'Bot 1' }, { kind: 'bot', name: 'Bot 2' }], 0,
      { ...NO_TIMERS, botSpeed: 'instant' });
    const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched });
    const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
    await settle();
    await driveHumans(host, { 0: ann }, r => r.phase === 'finished', 8000, sched);
    const g = host.room.game!;
    expect(g.gameOver).toBe(true);
    expect(g.freeCards).toBeDefined();
    expect(JSON.stringify(ann.room!.game)).toBe(JSON.stringify(g));
    // Free cards were handed out round after round (the log keeps only its newest lines).
    expect(g.freeCards!.round).toBeGreaterThan(3);
  }, 120_000);
});
