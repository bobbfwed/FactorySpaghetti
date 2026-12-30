// Going back from the roll step to place the turn's piece again (UNDO_PLACE_PIECE, RULES_CHANGES.md
// #69): an exact restore of the state before PLACE_PIECE or PLACE_MINE (deep-equal and the same JSON
// text, key order included), offered only right after the active player's own placement and until
// anything else is done, as often as they like.

import { describe, expect, it } from 'vitest';
import { chooseAction as randomBot } from '../../bots/randomBot';
import type { Action } from '../actions';
import type { PlayerCount } from '../config';
import { applyAction, legalActions } from '../reducer';
import { createRng, nextIntBelow, type RngState } from '../rng';
import { placementRecord, withoutGoBack } from '../rules/goBack';
import { playersOverHandLimit } from '../rules/handLimit';
import { openStacks, revealedStack } from '../rules/pieces';
import { createGame } from '../rules/setup';
import type { GameState, PlayerId } from '../state';

const BACK: Action = { type: 'UNDO_PLACE_PIECE' };
const active = (s: GameState): PlayerId => s.turnOrder[s.activePlayerIndex]!;
const lists = (s: GameState, p: PlayerId): boolean => legalActions(s, p).some(a => a.type === 'UNDO_PLACE_PIECE');
const placements = (s: GameState): Action[] => legalActions(s, active(s)).filter(a => a.type === 'PLACE_PIECE' || a.type === 'PLACE_MINE');

function ok(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${JSON.stringify(a)}: ${r.error.code} ${r.error.message}`);
  return r.state;
}

/** Exactly the same state: deep-equal, and the same JSON text (key order too). */
function expectSame(a: GameState, b: GameState): void {
  expect(a).toStrictEqual(b);
  expect(JSON.stringify(a)).toBe(JSON.stringify(b));
}

/** Placing from `s`, going back and placing again: exact both ways. Returns the state after the placement. */
function roundTrip(s: GameState, a: Action): GameState {
  const me = active(s);
  const after = ok(s, a);
  expect(after.phase).toBe('roll');
  expect(legalActions(after, me).at(-1)).toEqual(BACK); // listed last
  const back = ok(after, BACK);
  expectSame(back, s);
  expectSame(ok(back, a), after);
  // JSON is how a room travels: a state that went through it goes back the same.
  expect(ok(JSON.parse(JSON.stringify(after)) as GameState, BACK)).toEqual(JSON.parse(JSON.stringify(s)));
  return after;
}

/** The move the random bot makes in `s`, with dice from `dice`. */
function step(s: GameState, dice: RngState): { a: Action; dice: RngState } {
  const me = playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId ?? active(s);
  const a = randomBot(s, me);
  if (a.type !== 'ROLL_DICE') return { a, dice };
  const rolls: number[] = [];
  let d = dice;
  for (let i = 0; i < s.mineCount; i++) { const [v, next] = nextIntBelow(d, 6); rolls.push(v + 1); d = next; }
  return { a: { type: 'ROLL_DICE', rolls }, dice: d };
}

/** The first state of a seeded random game that passes `want`. */
function find(want: (s: GameState) => boolean, pc: PlayerCount = 2): GameState {
  for (let seed = 1; seed <= 30; seed++) {
    let s = createGame(seed, pc), dice: RngState = createRng(seed);
    for (let n = 0; n < 2500 && !s.gameOver; n++) {
      if (want(s)) return s;
      const m = step(s, dice);
      dice = m.dice;
      s = ok(s, m.a);
    }
  }
  throw new Error('no such state');
}

const placing = (s: GameState): boolean => s.phase === 'placePiece' && playersOverHandLimit(s).length === 0;
/** An ordinary placement: one stack open, the piece not its last. */
const PLAIN = find(s => placing(s) && s.pendingMineIds.length === 0 && openStacks(s).length === 1 && s.stacks[openStacks(s)[0]!].pieces.length > 1);

describe('going back restores the place-a-piece step exactly', () => {
  it('after a normal placement', () => {
    const [first, ...rest] = placements(PLAIN);
    const after = roundTrip(PLAIN, first!);
    // The record is tiny.
    expect(after.placementUndo).toEqual({ stack: 0 });
    // Placed elsewhere, or turned, as often as the player likes.
    let s = ok(after, BACK);
    for (const a of rest.slice(0, 5)) s = ok(roundTrip(s, a), BACK);
    expectSame(s, PLAIN);
  });

  it('with two open stacks: the drawn stack stays chosen, and no other can be drawn', () => {
    const before = find(s => placing(s) && s.pendingMineIds.length === 0 && openStacks(s).length === 2);
    for (const stackIndex of openStacks(before)) {
      const drawn = ok(before, { type: 'DRAW_PIECE', stackIndex });
      const after = roundTrip(drawn, placements(drawn)[0]!);
      expect(after.placementUndo).toMatchObject({ stack: stackIndex, drawn: stackIndex });
      const back = ok(after, BACK);
      expect(revealedStack(back)).toBe(stackIndex);
      expect(legalActions(back, active(back)).some(a => a.type === 'DRAW_PIECE')).toBe(false);
      expect(applyAction(back, { type: 'DRAW_PIECE', stackIndex: before.stacks.findIndex((x, i) => i !== stackIndex && x.available) as 0 | 1 | 2 }).ok).toBe(false);
    }
  });

  it.each([[2, 'mine-2'], [1, 'mine-3']] as const)('on the last piece of a stack, with %i Mines still to come: the Mine that dropped goes back', (left, mine) => {
    const s = find(x => placing(x) && x.pendingMineIds.length === 0 && x.unplacedMines.length === left
      && placements(x).some(a => a.type === 'PLACE_PIECE' && x.stacks[a.stackIndex].pieces.length === 1));
    const a = placements(s).find(x => x.type === 'PLACE_PIECE' && s.stacks[x.stackIndex].pieces.length === 1)!;
    const after = roundTrip(s, a);
    expect(after.pendingMineIds).toEqual([mine]);
    expect(after.placementUndo).toMatchObject({ dropped: true, opened: [left === 2 ? 1 : 2] });
    expect(ok(after, BACK).unplacedMines[0]!.id).toBe(mine);
  });

  it('after placing a dropped Mine', () => {
    const s = find(x => placing(x) && x.pendingMineIds.length > 0);
    const after = roundTrip(s, placements(s)[0]!);
    expect(after.mineCount).toBe(s.mineCount + 1);
    expect(after.placementUndo?.stack).toBeUndefined();
    expect(ok(after, BACK).pendingMineIds).toEqual(s.pendingMineIds);
  });

  it('a state from before the draw step has no drawn-stack field: it comes back without it', () => {
    const old = { ...PLAIN };
    delete (old as { drawnStackIndex?: unknown }).drawnStackIndex;
    const after = roundTrip(old, placements(old)[0]!);
    expect('drawnStackIndex' in ok(after, BACK)).toBe(false);
  });

  it('Bonus Tesseracts a placement changed come back, and anything else it changed means no record', () => {
    const after = ok(PLAIN, placements(PLAIN)[0]!);
    const bare = withoutGoBack(after);
    const other = { ...bare, players: bare.players.map((p, i) => (i === 0 ? { ...p, bonusTesseracts: { ...p.bonusTesseracts, beltWeaver: !p.bonusTesseracts.beltWeaver } } : p)) };
    const rec = placementRecord(PLAIN, other)!;
    expect(rec.bonuses).toEqual(PLAIN.players.map(p => p.bonusTesseracts));
    expectSame(ok({ ...other, placementUndo: rec }, BACK), PLAIN);
    expect(placementRecord(PLAIN, { ...bare, rng: (bare.rng + 1) as RngState })).toBeNull();
    expect(placementRecord(PLAIN, { ...bare, players: bare.players.map((p, i) => (i === 0 ? { ...p, powerTokens: p.powerTokens + 1 } : p)) })).toBeNull();
  });
});

describe('when it is offered', () => {
  const me = active(PLAIN);
  const withHand = (hand: GameState['players'][number]['hand']): GameState =>
    ({ ...PLAIN, cardsPlayedThisTurn: 0, players: PLAIN.players.map(p => (p.id === me ? { ...p, hand } : p)) });

  it('to the active player only, and not at the start of a turn', () => {
    const after = ok(PLAIN, placements(PLAIN)[0]!);
    expect(lists(after, me)).toBe(true);
    for (const p of after.turnOrder) if (p !== me) expect(lists(after, p)).toBe(false);
    expect(lists(PLAIN, me)).toBe(false);
    expect(applyAction(PLAIN, BACK).ok).toBe(false);
  });

  it('not after the roll', () => {
    const rolled = ok(ok(PLAIN, placements(PLAIN)[0]!), { type: 'ROLL_DICE', rolls: PLAIN.mineCount === 1 ? [6] : [6, 6] });
    expect('placementUndo' in rolled).toBe(false);
    for (const p of rolled.turnOrder) expect(lists(rolled, p)).toBe(false);
    expect(applyAction(rolled, BACK).ok).toBe(false);
  });

  it('not after a Leverage card played before the roll', () => {
    const s = withHand(['embezzlement']);
    const after = ok(s, placements(s)[0]!);
    expect(lists(after, me)).toBe(true);
    const played = ok(after, { type: 'PLAY_CARD', cardType: 'embezzlement' });
    expect(played.phase).toBe('roll');
    expect('placementUndo' in played).toBe(false);
    expect(lists(played, me)).toBe(false);
    expect(applyAction(played, BACK).ok).toBe(false);
  });

  it('not after a Production Increase is played or spent before the roll', () => {
    const s = withHand(['productionIncrease']);
    const played = ok(ok(s, placements(s)[0]!), { type: 'PLAY_CARD', cardType: 'productionIncrease' });
    expect(lists(played, me)).toBe(false);
    // Played before the placement: spending it after the placement ends the option too.
    const early = ok(s, { type: 'PLAY_CARD', cardType: 'productionIncrease' });
    const after = ok(early, placements(early)[0]!);
    expect(lists(after, me)).toBe(true);
    const spend = legalActions(after, me).find(a => (a.type === 'CLAIM_BUILDING' || a.type === 'UPGRADE_BUILDING') && a.fromProductionIncrease)!;
    const spent = ok(after, spend);
    expect(spent.phase).toBe('roll');
    expect(lists(spent, me)).toBe(false);
  });

  it('not when the pieces have run out and the turn starts at the roll', () => {
    const s = find(x => x.phase === 'roll' && x.stacks.every(k => k.pieces.length === 0) && x.pendingMineIds.length === 0 && !x.placementUndo);
    expect(lists(s, active(s))).toBe(false);
    expect(applyAction(s, BACK).ok).toBe(false);
  });
});

describe('seeded random games: every placement can be taken back exactly', () => {
  it('holds for 2 to 6 players, whichever placement is made', { timeout: 120_000 }, () => {
    const seen = { piece: 0, mine: 0, drawn: 0, last: 0 };
    let pick: RngState = createRng(99);
    // The last two are games in which a Mine is bought early, so two stacks are open for a while.
    for (const [seed, pc] of [[31, 2], [32, 3], [33, 4], [34, 5], [35, 6], [42, 4], [61, 3]] as const) {
      let s = createGame(seed, pc), dice: RngState = createRng(seed);
      for (let n = 0; n < 2500 && !s.gameOver; n++) {
        if (placing(s)) {
          // Three of the listed placements, at random, besides the one the game goes on with.
          const all = placements(s);
          for (let k = 0; k < 3 && all.length > 0; k++) {
            const [i, next] = nextIntBelow(pick, all.length);
            pick = next;
            const a = all[i]!;
            if (ok(s, a).gameOver) continue;
            const after = roundTrip(s, a);
            if (a.type === 'PLACE_MINE') seen.mine++; else seen.piece++;
            if (after.placementUndo!.drawn !== undefined) seen.drawn++;
            if (after.placementUndo!.dropped) seen.last++;
          }
        }
        const m = step(s, dice);
        dice = m.dice;
        expect(m.a.type).not.toBe('UNDO_PLACE_PIECE');
        s = ok(s, m.a);
        if (s.placementUndo) {
          expect(['PLACE_PIECE', 'PLACE_MINE']).toContain(m.a.type);
          expect(JSON.stringify(s.placementUndo).length).toBeLessThan(80 + 80 * pc);
        }
      }
    }
    expect(seen.piece).toBeGreaterThan(300);
    expect(seen.mine).toBeGreaterThan(10);
    expect(seen.drawn).toBeGreaterThan(20);
    expect(seen.last).toBeGreaterThan(5);
  });
});
