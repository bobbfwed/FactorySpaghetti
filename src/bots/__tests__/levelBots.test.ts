// The Medium and Easy Bots (ids 'medium', 'easy'): the Hard Bot's procedure with a level's
// shortcomings (smart/config.ts). They finish whole games at every table size, only send moves the
// move list offers, never change the state they are given, are deterministic, and keep the order
// Hard > Medium > Easy > Random Bot on fixed seeds. How they were tuned: docs/SMART_BOT_LOG.md,
// "Hard, Medium and Easy".

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { createGame } from '../../engine/rules/setup';
import { applyAction } from '../../engine/reducer';
import { isListedMove } from '../../engine/rules/legalActions';
import type { BotFn } from '../botInterface';
import { botById } from '../registry';
import { EASY_STYLE, HARD_LEVEL, MEDIUM_STYLE, SMART_STYLE } from '../smart/config';
import { makeSmartBot } from '../smart/smartBot';
import { diceStream, playGame } from '../../sim/tournament';
import type { PlayerCount } from '../../sim/tournament';
import { nextIntBelow } from '../../engine/rng';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

const ids = ['greedy', 'medium', 'easy', 'random'] as const;
const entrants = new Map<string, BotFn>(ids.map(id => [id, botById(id).fn]));

/** Plays a game with the runner's seeded dice, calling `check` before each bot move. */
function play(seed: number, seats: readonly BotFn[], check: (s: GameState, me: PlayerId, a: Action) => void, maxMoves = 12_000): GameState {
  let s = createGame(seed, seats.length as PlayerCount);
  let dice = diceStream(seed);
  for (let n = 0; !s.gameOver && n < maxMoves; n++) {
    const me = ((playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? s.turnOrder[s.activePlayerIndex])!;
    let a: Action;
    if (s.phase === 'roll' && s.pendingFactoryOps.length === 0) {
      const rolls: number[] = [];
      for (let i = 0; i < s.mineCount; i++) { const [v, next] = nextIntBelow(dice, 6); dice = next; rolls.push(v + 1); }
      a = { type: 'ROLL_DICE', rolls };
    } else {
      a = seats[me]!(s, me);
      check(s, me, a);
    }
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`refused ${r.error.code}: ${JSON.stringify(a)}`);
    s = r.state;
  }
  return s;
}

/** Wins of `a` over `b` at 2 players on `seeds` seeds, each seed in both seat orders. */
function headToHead(a: string, b: string, seeds: readonly number[]): { a: number; b: number; games: number } {
  let wa = 0;
  let wb = 0;
  for (const seed of seeds) {
    for (const seats of [[a, b], [b, a]]) {
      const r = playGame({ seed, playerCount: 2, seats }, entrants);
      expect(r.error).toBeUndefined();
      for (const w of r.winners) {
        if (seats[w] === a) wa += 1 / r.winners.length;
        else wb += 1 / r.winners.length;
      }
    }
  }
  return { a: wa, b: wb, games: seeds.length * 2 };
}

describe('the levels share one procedure', () => {
  it('the Hard Bot is the procedure with every level switch off; Medium and Easy turn them on', () => {
    expect(SMART_STYLE).toMatchObject(HARD_LEVEL);
    expect(MEDIUM_STYLE.investorClimb).toBe(0);
    expect(MEDIUM_STYLE.bonusWeight.beltWeaver).toBeLessThan(1); // no deliberate Belt Weaver chain
    expect(EASY_STYLE.bonusWeight.investor).toBeLessThan(MEDIUM_STYLE.bonusWeight.investor);
    expect(EASY_STYLE.home!.radius).toBeLessThan(MEDIUM_STYLE.home!.radius);
    expect(EASY_STYLE.maxRouteBelts).toBeLessThanOrEqual(2);
    expect(EASY_STYLE.closer).toBe(false);
    expect(EASY_STYLE.mistakeRate).toBeGreaterThan(MEDIUM_STYLE.mistakeRate);
  });
});

describe.each([['medium', 'Medium Bot'], ['easy', 'Easy Bot']] as const)('%s (%s)', (id, label) => {
  const bot = botById(id).fn;

  it('is registered under its level name', () => {
    expect(botById(id).label).toBe(label);
  });

  it('finishes whole games at 2, 3 and 4 players with only listed moves, never changing the state it is given', () => {
    for (const pc of [2, 3, 4] as const) {
      const seats = Array.from({ length: pc }, (_, i) => (i === 0 ? bot : botById(i % 2 === 1 ? 'greedy' : id).fn));
      let moves = 0;
      const end = play(60 + pc, seats, (s, me, a) => {
        if (seats[me] !== bot) return;
        moves++;
        expect(isListedMove(s, me, a), `${JSON.stringify(a)} in ${s.phase}`).toBe(true);
        if (moves % 25 === 0) {
          const before = JSON.stringify(s);
          bot(s, me);
          expect(JSON.stringify(s)).toBe(before);
        }
      });
      expect(end.gameOver, `${pc} players`).toBe(true);
      expect(moves).toBeGreaterThan(50);
    }
  }, 120_000);

  it('a table of this level alone finishes its games, and its players make Tesseracts', () => {
    for (const pc of [2, 3, 4] as const) {
      const r = playGame({ seed: 70 + pc, playerCount: pc, seats: new Array<string>(pc).fill(id) }, entrants);
      expect(r.error).toBeUndefined();
      expect(['tesseracts', 'boardExhausted']).toContain(r.ending);
      expect(r.tesseracts.reduce((x, y) => x + y, 0), `${pc} players`).toBeGreaterThan(0);
    }
  }, 120_000);

  it('the same state gives the same move (also from a copied state), and a game replays exactly', () => {
    const fresh = makeSmartBot(id === 'medium' ? MEDIUM_STYLE : EASY_STYLE);
    const log: string[] = [];
    let i = 0;
    play(77, [bot, botById('greedy').fn, bot], (s, me, a) => {
      log.push(JSON.stringify(a));
      if (i++ % 3 !== 0 || me === 1) return;
      const copy = JSON.parse(JSON.stringify(s)) as GameState;
      expect(fresh(copy, me)).toEqual(a);
    });
    const again: string[] = [];
    play(77, [fresh, botById('greedy').fn, fresh], (_s, _me, a) => { again.push(JSON.stringify(a)); });
    expect(again).toEqual(log);
  }, 120_000);

  it('takes over a half-built position as a stand-in and finishes the game', () => {
    for (const pc of [2, 3, 4] as const) {
      const r = playGame({ seed: 300 + pc, playerCount: pc, seats: new Array<string>(pc).fill('greedy'), takeover: { atAction: 250, seat: pc - 1, bot: id } }, entrants);
      expect(r.error).toBeUndefined();
      expect(['tesseracts', 'boardExhausted']).toContain(r.ending);
    }
  }, 120_000);
});

describe('strength order on fixed seeds (2 players, both seat orders)', () => {
  const seeds = [5001, 5002, 5003, 5004, 5005, 5006, 5007, 5008, 5009, 5010];

  it('Hard beats Medium', () => {
    const r = headToHead('greedy', 'medium', seeds);
    expect(r.a).toBeGreaterThan(r.b);
  }, 120_000);

  it('Medium beats Easy', () => {
    // 40 games: the two are closer than the others (Medium won 160 of 240 on seeds 6001 to 6120, 2026-12-30),
    // and the 20 games of the shared seeds came out 10 to 10 once Mine 3 waited for stack 2 (#73).
    const r = headToHead('medium', 'easy', [...seeds, ...seeds.map(x => x + 10)]);
    expect(r.a).toBeGreaterThan(r.b);
  }, 240_000);

  it('Hard beats Easy in nearly every game', () => {
    // Hard wins about 92% (276 of 300 games on seeds 5001 to 5150, 2026-12-30, rules v0.72), but the first
    // ten of these seeds hold 6 of its 24 losses: so 40 games, and a bound that leaves room for them.
    const r = headToHead('greedy', 'easy', [...seeds, ...seeds.map(x => x + 10)]);
    expect(r.a / r.games).toBeGreaterThanOrEqual(0.8);
  }, 240_000);

  it('Easy beats Random Bot', () => {
    const r = headToHead('easy', 'random', seeds.slice(0, 5));
    expect(r.a / r.games).toBeGreaterThanOrEqual(0.9);
  }, 120_000);
});
