// The record of Leverage cards played (cardPlays.ts): how each card was used, in the rulebook's
// words, built from real engine states; follow-up moves added to their card's entry; the cap; only
// public information; the host building it and its clients receiving it; saves and links.

import { describe, it, expect } from 'vitest';
import type { Action, PlayCardAction } from '../../engine/actions';
import type { CardType } from '../../engine/config';
import { CARD_COUNTS, INVENTORY_CAP, POWER_TOKEN_CAP } from '../../engine/config';
import type { GameState } from '../../engine/state';
import { applyAction, legalActions } from '../../engine';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import { activeSeat, LOG_TEXT_MAX, NAME_MAX } from '../room';
import type { Room } from '../room';
import { diceRngFromSeed } from '../dice';
import { BUILDING_NAME, describeAction } from '../describe';
import {
  CARD_HOW_MAX, CARD_PLAYS_CAP, cardHow, clipHow, followUp, nextCardPlays, normalizeCardPlays, type CardPlay,
} from '../cardPlays';
import { acceptHostRoom, packLink, parseSaveFile, serializeSaveFile, toSave, unpackLink, validateSave } from '../save';
import { ManualScheduler, findState, join, playingRoom, settle } from './helpers';

const NAMES = ['Ann', 'Bea', 'Cy', 'Dee'];
const names = (seat: number): string => NAMES[seat] ?? `Seat ${seat + 1}`;
const META = { savedAt: 1_700_000_000_000, app: '0.1.11' };

function run(g: GameState, action: Action): GameState {
  const res = applyAction(g, action);
  if (!res.ok) throw new Error(`${res.error.code}: ${res.error.message}`);
  return res.state;
}

function me(g: GameState): number {
  return activeSeat(g)!;
}

/** `g` with one `card` moved from the deck (or the discard pile, or made up) into the active player's hand. */
function withCard(g: GameState, card: CardType): GameState {
  const id = me(g);
  const inDeck = g.cardDeck.indexOf(card);
  return {
    ...g,
    cardDeck: inDeck >= 0 ? g.cardDeck.filter((_, i) => i !== inDeck) : g.cardDeck,
    players: g.players.map(p => (p.id === id ? { ...p, hand: [...p.hand, card] } : p)),
  };
}

/** `g` with `card` on top of the deck and the active player able to pay for it. */
function onTop(g: GameState, card: CardType): GameState {
  const id = me(g);
  const rest = [...g.cardDeck];
  const i = rest.indexOf(card);
  if (i >= 0) rest.splice(i, 1);
  return {
    ...g,
    cardDeck: [card, ...rest],
    players: g.players.map(p => (p.id === id ? { ...p, inventory: { ...p.inventory, sphere: Math.max(p.inventory.sphere, 3) } } : p)),
  };
}

function setPlayer(g: GameState, id: number, patch: Partial<GameState['players'][number]>): GameState {
  return { ...g, players: g.players.map(p => (p.id === id ? { ...p, ...patch } : p)) };
}

/** An actions step with no factory waiting and no card played yet, where `extra` holds. */
function quietActions(pc: 2 | 3 | 4 = 2, extra: (s: GameState) => boolean = () => true): GameState {
  return findState(pc, s => s.phase === 'actions' && s.pendingFactoryOps.length === 0 && s.cardsPlayedThisTurn === 0
    && s.overstockPieces.length === 0 && s.pendingMineIds.length === 0
    && s.board.some(p => p.claims.some(c => c.ownerId === activeSeat(s)))
    && s.board.some(p => p.claims.length === 0 && p.type !== 'mine' && p.type !== 'blank')
    && extra(s));
}

function play(g: GameState, card: CardType, pick: (a: PlayCardAction) => boolean = () => true): PlayCardAction {
  const a = legalActions(g, me(g) as never).find((x): x is PlayCardAction => x.type === 'PLAY_CARD' && x.cardType === card && pick(x));
  if (!a) throw new Error(`no legal ${card}`);
  return a;
}

function howOf(g: GameState, action: Action): string {
  const h = cardHow(g, action, run(g, action), names);
  if (h === null) throw new Error('no how');
  return h;
}

const PIECE_WORDS = Object.values(BUILDING_NAME).filter(n => n !== 'Mine');

describe('how each Leverage card was used', () => {
  const base = quietActions();

  it('Scouting Drone: which piece from which stack, and where it went', () => {
    const g = withCard(base, 'scoutingDrone');
    const h = howOf(g, play(g, 'scoutingDrone'));
    expect(h).toMatch(/^Took an? (Power Plant|Plate Factory|Sphere Factory|Tesseract Factory|blank tile) from the (first|second|third) stack and placed it .+\.( A stack ran out, so the next Mine dropped, to be placed next\.)?$/);
    // Only the piece it placed: nothing about the rest of the stack.
    expect(PIECE_WORDS.filter(w => h.includes(w))).toHaveLength(1);
  });

  it('Short Sale: the building it claimed and the Control Module', () => {
    const g = withCard(base, 'shortSale');
    const lowest = Math.min(...g.players[me(g)]!.controlModules.filter(m => m >= g.mineCount));
    expect(howOf(g, play(g, 'shortSale'))).toMatch(new RegExp(`^Claimed the .+ for free with Control Module ${lowest}\\.$`));
  });

  it('Embezzlement: a Sphere from the bank, or none at the limit', () => {
    const g = withCard(base, 'embezzlement');
    expect(howOf(g, play(g, 'embezzlement'))).toBe('Took 1 Sphere from the bank.');
    const full = setPlayer(g, me(g), { inventory: { ...g.players[me(g)]!.inventory, sphere: INVENTORY_CAP } });
    expect(howOf(full, play(full, 'embezzlement'))).toBe(`Took no Sphere: ${names(me(g))} already held the limit of ${INVENTORY_CAP}.`);
  });

  it('Sink Hole: the piece removed and whose belts went back to the bank', () => {
    const g = withCard(base, 'sinkHole');
    const target = g.board.find(p => p.type !== 'mine' && p.claims.length === 0)!;
    const word = BUILDING_NAME[target.type];
    expect(howOf(g, play(g, 'sinkHole', a => a.pieceId === target.id))).toMatch(new RegExp(`^Removed the ${word}( .+)? from the board\\.$`));
    // Belts on it: one of Bea's, then two of Bea's and one of Ann's.
    const belt = (id: string, ownerId: number, from: number): GameState['belts'][number] => ({ id, ownerId: ownerId as never, pieceId: target.id, fromPoint: from, toPoint: from + 3 });
    const one: GameState = { ...g, belts: [...g.belts.filter(b => b.pieceId !== target.id), belt('t1', 1, 0)] };
    expect(howOf(one, play(one, 'sinkHole', a => a.pieceId === target.id))).toMatch(/ from the board\. The belt on it went back to the bank \(Bea's\)\.$/);
    const three: GameState = { ...one, belts: [...one.belts, belt('t2', 1, 6), belt('t3', 0, 12)] };
    expect(howOf(three, play(three, 'sinkHole', a => a.pieceId === target.id))).toMatch(/ from the board\. The 3 belts on it went back to the bank \(2 of Bea's and 1 of Ann's\)\.$/);
  });

  it('Net Surplus Sell-Off: how many Power Tokens from whom, clockwise', () => {
    const g0 = withCard(quietActions(3), 'netSurplusSellOff');
    const id = me(g0);
    const order = g0.turnOrder;
    const at = order.indexOf(id as never);
    const next = order[(at + 1) % 3]!, last = order[(at + 2) % 3]!;
    let g = setPlayer(g0, id, { powerTokens: 2 });
    g = setPlayer(g, next, { powerTokens: 1 });
    g = setPlayer(g, last, { powerTokens: 7 });
    expect(howOf(g, play(g, 'netSurplusSellOff'))).toBe(`Took 1 Power Token from ${names(next)} and 3 from ${names(last)}.`);
    const nearly = setPlayer(g, id, { powerTokens: POWER_TOKEN_CAP - 2 });
    expect(howOf(nearly, play(nearly, 'netSurplusSellOff'))).toBe(`Took 1 Power Token from ${names(next)} and 1 from ${names(last)}. ${names(id)} now holds the limit of ${POWER_TOKEN_CAP}.`);
    const none = setPlayer(setPlayer(g, next, { powerTokens: 0 }), last, { powerTokens: 0 });
    expect(howOf(none, play(none, 'netSurplusSellOff'))).toBe('Took no Power Tokens: the other players had none.');
  });

  it('Changing Priorities: the Control Module, from where, to where', () => {
    const g = withCard(base, 'changingPriorities');
    const a = play(g, 'changingPriorities');
    expect(howOf(g, a)).toMatch(new RegExp(`^Moved Control Module ${a.controlModule!} from the .+ to the .+\\.( The building it left has no owner now: .+\\.)?$`));
  });

  it('Production Increase: the upgrades it gave', () => {
    const g = withCard(base, 'productionIncrease');
    expect(howOf(g, play(g, 'productionIncrease'))).toBe('Got 4 upgrades to spend this turn on claims and upgrades (at most one claim).');
  });

  it('Personal Jet Pack: what it collected from the factories of its player', () => {
    const g0 = withCard(quietActions(2, s => s.board.some(p => p.type === 'plateFact' && p.output && p.claims.some(c => c.ownerId === activeSeat(s)))), 'personalJetPack');
    const f = g0.board.find(p => p.type === 'plateFact' && p.output && p.claims.some(c => c.ownerId === me(g0)))!;
    const g: GameState = { ...g0, board: g0.board.map(p => (p.id === f.id ? { ...p, output: { ...p.output!, slots: p.output!.slots.map((_, i) => (i === 0 ? 'plate' : null)) } } : p)) };
    const plates = g.players[me(g)]!.inventory.plate;
    if (plates < INVENTORY_CAP) expect(howOf(g, play(g, 'personalJetPack'))).toBe(`Collected 1 Plate from the output buffers of ${names(me(g))}'s factories.`);
    const empty: GameState = { ...g0, board: g0.board.map(p => (p.output && p.type !== 'mine' ? { ...p, output: { ...p.output, slots: p.output.slots.map(() => null) } } : p)) };
    expect(howOf(empty, play(empty, 'personalJetPack'))).toBe(`Collected nothing: the output buffers of ${names(me(g0))}'s factories were empty.`);
  });

  it("Asset Forfeiture: every Plate in the output buffers, by whose buildings, and what was kept", () => {
    const g0 = withCard(quietActions(2, s => s.board.filter(p => p.type === 'plateFact' && p.claims.length > 0).length >= 2
      && new Set(s.board.filter(p => p.type === 'plateFact' && p.claims.length > 0).map(p => p.claims[0]!.ownerId)).size === 2), 'assetForfeiture');
    const id = me(g0);
    const mine = g0.board.find(p => p.type === 'plateFact' && p.claims[0]?.ownerId === id)!;
    const theirs = g0.board.find(p => p.type === 'plateFact' && p.claims.length > 0 && p.claims[0]!.ownerId !== id)!;
    const other = theirs.claims[0]!.ownerId;
    // Every output slot of the two Plate Factories holds a Plate; every other output is empty.
    const full = (p: GameState['board'][number]): GameState['board'][number] => ({ ...p, output: { ...p.output!, slots: p.output!.slots.map(() => 'plate' as const) } });
    let g: GameState = { ...g0, board: g0.board.map(p => (p.id === mine.id || p.id === theirs.id ? full(p) : (p.output && p.type !== 'mine' ? { ...p, output: { ...p.output, slots: p.output.slots.map(() => null) } } : p))) };
    g = setPlayer(g, id, { inventory: { ...g.players[id]!.inventory, plate: 0 } });
    const own = mine.output!.slots.length, others = theirs.output!.slots.length, total = own + others;
    const ownWords = `${own} from ${names(id)}'s own buildings`, theirWords = `${others} from ${names(other)}'s buildings`;
    const order = g.board.findIndex(p => p.id === mine.id) < g.board.findIndex(p => p.id === theirs.id) ? `${ownWords} and ${theirWords}` : `${theirWords} and ${ownWords}`;
    expect(howOf(g, play(g, 'assetForfeiture'))).toBe(`Took all ${total} Plates from the output buffers: ${order}.`);
    const nearly = setPlayer(g, id, { inventory: { ...g.players[id]!.inventory, plate: INVENTORY_CAP - 1 } });
    expect(howOf(nearly, play(nearly, 'assetForfeiture'))).toMatch(new RegExp(`Kept 1; the other ${total - 1} went to the bank \\(the limit is ${INVENTORY_CAP}\\)\\.$`));
    // One Plate in all: said plainly.
    const one: GameState = { ...g, board: g.board.map(p => (p.id === mine.id ? { ...p, output: { ...p.output!, slots: p.output!.slots.map(() => null) } }
      : p.id === theirs.id ? { ...p, output: { ...p.output!, slots: p.output!.slots.map((_, i) => (i === 0 ? 'plate' as const : null)) } } : p)) };
    expect(howOf(one, play(one, 'assetForfeiture'))).toBe(`Took the only Plate in the output buffers, from ${names(other)}'s buildings.`);
  });

  it('R&D Tax Write-Off: where the free teleporter went', () => {
    const g = withCard(base, 'rdTaxWriteOff');
    expect(howOf(g, play(g, 'rdTaxWriteOff'))).toMatch(/^Placed a free teleporter on (the output|the input|input \d) of the .+\.$/);
  });

  it('Mine Inspection, Solar Flare and Overstock Supplies, played as soon as they are bought', () => {
    const mi = onTop(base, 'mineInspection');
    const plates = (n: number): string => `${n} Plate${n === 1 ? '' : 's'}`;
    expect(howOf(mi, { type: 'BUY_CARD' })).toBe(`Took ${plates(mi.mineCount)} from the bank, 1 for each Mine in play.`);

    const sf = onTop(base, 'solarFlare');
    const low = sf.players.reduce((s, p) => setPlayer(s, p.id, { powerTokens: 1 }), sf);
    expect(howOf(low, { type: 'BUY_CARD' })).toBe('Every player got 2 Power Tokens.');
    const other = sf.turnOrder.find(id => id !== me(sf))!;
    const capped = setPlayer(low, other, { powerTokens: POWER_TOKEN_CAP - 1 });
    expect(howOf(capped, { type: 'BUY_CARD' })).toBe(`Every player got 2 Power Tokens, up to the limit of ${POWER_TOKEN_CAP}: ${capped.turnOrder.map(id => `${names(id)} ${id === other ? 1 : 2}`).join(', ')}.`);

    const os = onTop(base, 'overstockSupplies');
    const h = howOf(os, { type: 'BUY_CARD' });
    expect(h).toBe('Drew 3 board pieces from the stacks to place.');
    // The pieces drawn are not named until they are placed.
    expect(PIECE_WORDS.some(w => h.includes(w))).toBe(false);
  });

  it('covers every card type', () => {
    // Every card of the deck has words of its own (the switch in cardHow is exhaustive); this
    // list is the one the tests above went through.
    const tested: CardType[] = ['scoutingDrone', 'shortSale', 'embezzlement', 'sinkHole', 'netSurplusSellOff', 'changingPriorities',
      'productionIncrease', 'personalJetPack', 'assetForfeiture', 'rdTaxWriteOff', 'mineInspection', 'solarFlare', 'overstockSupplies'];
    expect([...tested].sort()).toEqual(Object.keys(CARD_COUNTS).sort());
  });

  it('a card bought into a hand is never named, and buys nothing into the record', () => {
    const g = onTop(base, 'embezzlement');
    const after = run(g, { type: 'BUY_CARD' });
    expect(cardHow(g, { type: 'BUY_CARD' }, after, names)).toBeNull();
    expect(nextCardPlays([], g, { type: 'BUY_CARD' }, after, 5, me(g), names)).toEqual([]);
    expect(describeAction(g, { type: 'BUY_CARD' }, 'Ann', after)).toBe('Ann bought a Leverage card');
  });
});

describe('the record', () => {
  const base = quietActions();

  it('adds an entry for a card play, and the log line says the same', () => {
    const g = withCard(base, 'embezzlement');
    const a = play(g, 'embezzlement');
    const after = run(g, a);
    expect(nextCardPlays(undefined, g, a, after, 7, me(g), names)).toEqual([{ seq: 7, seat: me(g), card: 'embezzlement', how: 'Took 1 Sphere from the bank.' }]);
    expect(describeAction(g, a, 'Ann', after, names)).toBe('Ann played Embezzlement: took 1 Sphere from the bank');
  });

  it(`keeps the newest ${CARD_PLAYS_CAP}`, () => {
    const g = withCard(base, 'embezzlement');
    const a = play(g, 'embezzlement');
    const after = run(g, a);
    let plays: CardPlay[] | undefined;
    for (let seq = 1; seq <= CARD_PLAYS_CAP + 5; seq++) plays = nextCardPlays(plays, g, a, after, seq, me(g), names);
    expect(plays).toHaveLength(CARD_PLAYS_CAP);
    expect(plays![0]!.seq).toBe(6);
    expect(plays!.at(-1)!.seq).toBe(CARD_PLAYS_CAP + 5);
  });

  it('a move that plays no card leaves the record as it is (the same list)', () => {
    const plays: CardPlay[] = [{ seq: 1, seat: 0, card: 'embezzlement', how: 'Took 1 Sphere from the bank.' }];
    const a = legalActions(base, me(base) as never).find(x => x.type === 'END_ACTIONS')!;
    expect(nextCardPlays(plays, base, a, run(base, a), 2, me(base), names)).toBe(plays);
  });

  it('adds the claims and upgrades of Production Increase to its entry', () => {
    const g = withCard(base, 'productionIncrease');
    const pi = play(g, 'productionIncrease');
    let s = run(g, pi);
    let plays = nextCardPlays([], g, pi, s, 10, me(g), names);
    const claim = legalActions(s, me(s) as never)
      .filter((x): x is Extract<Action, { type: 'CLAIM_BUILDING' }> => x.type === 'CLAIM_BUILDING' && x.fromProductionIncrease === true)
      .sort((x, y) => x.controlModule - y.controlModule)[0]!;
    const cost = claim.controlModule - s.mineCount + 1;
    let next = run(s, claim);
    expect(followUp(s, claim, next)).toMatchObject({ card: 'productionIncrease' });
    plays = nextCardPlays(plays, s, claim, next, 11, me(g), names);
    s = next;
    const up = legalActions(s, me(s) as never).find((x): x is Extract<Action, { type: 'UPGRADE_BUILDING' }> => x.type === 'UPGRADE_BUILDING' && x.fromProductionIncrease === true)!;
    next = run(s, up);
    plays = nextCardPlays(plays, s, up, next, 12, me(g), names);
    expect(plays).toHaveLength(1);
    expect(plays![0]!.seq).toBe(10);
    expect(plays![0]!.how).toMatch(new RegExp(`^Got 4 upgrades .*\\. Then claimed the .+ with Control Module ${claim.controlModule} \\(${cost} upgrades?\\)\\. Then upgraded Control Module ${up.oldModule} to ${up.newModule} on the .+ \\(${up.newModule - up.oldModule} upgrades?\\)\\.$`));
  });

  it('adds the pieces of Overstock Supplies to its entry as they are placed', () => {
    const g = onTop(base, 'overstockSupplies');
    let s = run(g, { type: 'BUY_CARD' });
    let plays = nextCardPlays([], g, { type: 'BUY_CARD' }, s, 20, me(g), names);
    for (let i = 0; i < 3; i++) {
      const place = legalActions(s, me(s) as never).find(x => x.type === 'PLACE_OVERSTOCK_PIECE')!;
      const type = s.overstockPieces[0]!.type;
      const next = run(s, place);
      plays = nextCardPlays(plays, s, place, next, 21 + i, me(g), names);
      expect(plays!.at(-1)!.how).toContain(`Then placed ${/^[AEIOU]/.test(BUILDING_NAME[type]) ? 'an' : 'a'} ${BUILDING_NAME[type]} `);
      s = next;
    }
    expect(plays).toHaveLength(1);
    expect(plays![0]!.how.match(/Then placed/g)).toHaveLength(3);
  });

  it('a follow-up goes to the entry of the same card and seat, never past the length limit', () => {
    const long = clipHow('x'.repeat(CARD_HOW_MAX + 20));
    expect(Array.from(long)).toHaveLength(CARD_HOW_MAX);
    expect(long.endsWith('…')).toBe(true);
    const g = withCard(base, 'productionIncrease');
    const pi = play(g, 'productionIncrease');
    const s = run(g, pi);
    const claim = legalActions(s, me(s) as never).find(x => x.type === 'CLAIM_BUILDING' && x.fromProductionIncrease === true)!;
    const next = run(s, claim);
    const plays: CardPlay[] = [{ seq: 1, seat: me(g), card: 'productionIncrease', how: long }, { seq: 2, seat: 1 - me(g), card: 'productionIncrease', how: 'Got 4 upgrades.' }];
    expect(nextCardPlays(plays, s, claim, next, 3, me(g), names)).toBe(plays);
    const near: CardPlay[] = [{ seq: 1, seat: me(g), card: 'productionIncrease', how: 'y'.repeat(CARD_HOW_MAX - 10) }];
    const out = nextCardPlays(near, s, claim, next, 3, me(g), names)!;
    expect(Array.from(out[0]!.how).length).toBeLessThanOrEqual(CARD_HOW_MAX);
  });

  it('a log line stays within the log limit with the longest name', () => {
    const g = withCard(base, 'sinkHole');
    for (const a of legalActions(g, me(g) as never).filter(x => x.type === 'PLAY_CARD')) {
      const line = describeAction(g, a, 'N'.repeat(NAME_MAX), null, () => 'M'.repeat(NAME_MAX));
      expect(line.length).toBeLessThanOrEqual(LOG_TEXT_MAX + 40); // the log clips the rest (appendLog)
      expect(line).toMatch(/^N+ played Sink Hole: removed /);
    }
  });
});

describe('the record in the room', () => {
  interface Table { host: HostSession; ann: ClientSession; bea: ClientSession }

  async function table(game: GameState): Promise<Table> {
    const sched = new ManualScheduler();
    const room: Room = { ...playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait', botDelayMs: 0 }), diceRng: diceRngFromSeed(5) };
    const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched });
    const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
    const bea = join(host, 'Bea', 'tok-bea-0123456789').client;
    await settle();
    return { host, ann, bea };
  }

  it('the host adds each play, every client receives it, and the log line agrees', async () => {
    const g = withCard(quietActions(), 'embezzlement');
    const t = await table(g);
    const actor = me(g) === 0 ? t.ann : t.bea;
    expect((await actor.act(play(g, 'embezzlement'))).ok).toBe(true);
    await settle();
    const entry = { seq: t.host.room.seq, seat: me(g), card: 'embezzlement', how: 'Took 1 Sphere from the bank.' };
    expect(t.host.room.cardPlays).toEqual([entry]);
    expect(t.ann.room?.cardPlays).toEqual([entry]);
    expect(t.bea.room?.cardPlays).toEqual([entry]);
    expect(t.host.room.log.at(-1)!.text).toBe(`${names(me(g))} played Embezzlement: took 1 Sphere from the bank`);
    t.host.dispose();
  });

  it('a save file keeps the record; a save link carries none of it and stays short', async () => {
    const g = withCard(quietActions(), 'embezzlement');
    const plays: CardPlay[] = Array.from({ length: CARD_PLAYS_CAP }, (_, i) => ({ seq: i + 1, seat: i % 2, card: 'sinkHole', how: clipHow(`Removed the blank tile ${i} spaces away. `.repeat(20)) }));
    const room: Room = { ...playingRoom(g, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0), seq: 40, cardPlays: plays };

    const file = parseSaveFile(serializeSaveFile(toSave(room, META)));
    expect(file.room.cardPlays).toEqual(plays);

    const linkSave = toSave(room, META, { forLink: true });
    expect('cardPlays' in linkSave.room).toBe(false);
    const link = await packLink(linkSave);
    const back = await unpackLink(link);
    expect(back.room.cardPlays).toBeUndefined();
    const plain = await packLink(toSave({ ...room, cardPlays: [] }, META, { forLink: true }));
    expect(link.length).toBe(plain.length);
    expect(link.length).toBeLessThan(6000);
  });

  it('an old save without the record loads, and resumes with an empty one', () => {
    const g = quietActions();
    const room: Room = { ...playingRoom(g, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0), seq: 40 };
    const save = validateSave(JSON.parse(serializeSaveFile(toSave(room, META))));
    expect(save.room.cardPlays).toBeUndefined();
    const host = new HostSession({ code: 'ROOMB', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: save.room, mode: 'resume', scheduler: new ManualScheduler() });
    expect(host.room.cardPlays ?? []).toEqual([]);
    host.dispose();
  });

  it('bad entries are dropped when a save or a room is read, never the save', () => {
    const g = quietActions();
    const good: CardPlay = { seq: 3, seat: 1, card: 'solarFlare', how: 'Every player got 2 Power Tokens.' };
    const bad: unknown[] = [
      null, 'x', { seq: -1, seat: 0, card: 'embezzlement', how: 'a' }, { seq: 1.5, seat: 0, card: 'embezzlement', how: 'a' },
      { seq: 1, seat: 2, card: 'embezzlement', how: 'a' }, { seq: 1, seat: 0, card: 'notACard', how: 'a' },
      { seq: 1, seat: 0, card: 'embezzlement', how: 'x'.repeat(CARD_HOW_MAX + 1) }, { seq: 1, seat: 0, card: 'embezzlement', how: 'a\u0000b' },
      { seq: 1, seat: 0, card: 'embezzlement', how: 42 },
    ];
    const room = { ...playingRoom(g, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0), seq: 40, cardPlays: [...bad, good] } as unknown as Room;
    const save = validateSave(JSON.parse(serializeSaveFile(toSave(room, META))));
    expect(save.room.cardPlays).toEqual([good]);
    const many = Array.from({ length: CARD_PLAYS_CAP + 7 }, (_, i) => ({ ...good, seq: i }));
    expect(normalizeCardPlays(many, 2)!.map(e => e.seq)).toEqual(many.slice(-CARD_PLAYS_CAP).map(e => e.seq));
    expect(normalizeCardPlays('nope', 2)).toEqual([]);
    expect(normalizeCardPlays(undefined, 2)).toBeUndefined();
    // A room the host sent: the same.
    const sent = acceptHostRoom(JSON.parse(JSON.stringify({ ...room, cardPlays: [good, ...bad] })));
    expect(sent?.cardPlays).toEqual([good]);
  });
});
