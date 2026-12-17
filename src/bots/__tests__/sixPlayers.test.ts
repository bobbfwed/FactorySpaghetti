// Bots at 5 and 6 players (RULES_CHANGES.md #64): every bot the lobby offers, the play styles and
// the random fuzzer finish whole games with no move the engine refuses, and choose only listed
// moves. Small game counts so the suite stays fast; the simulator measures the rest
// (`npm run sim -- --players 5,6`).

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import type { PlayerCount } from '../../engine/config';
import { createGame } from '../../engine/rules/setup';
import { applyAction } from '../../engine/reducer';
import { isListedMove } from '../../engine/rules/legalActions';
import { playersOverHandLimit, whoseMove } from '../../engine/rules/handLimit';
import type { BotFn } from '../botInterface';
import { BOT_TYPES, SIM_ONLY_BOTS, botById } from '../registry';
import { chooseAction as randomBot } from '../randomBot';
import { STYLE_BOTS } from '../styles/profiles';
import { playGame } from '../../sim/tournament';

const entrants = new Map<string, BotFn>([...BOT_TYPES, ...SIM_ONLY_BOTS].map(b => [b.id, b.fn]));
const styleIds = STYLE_BOTS.map(b => b.style.id);

/** Plays a game, calling `check` before each bot move (dice from a fixed sequence). */
function play(seed: number, seats: readonly BotFn[], check: (s: GameState, me: PlayerId, a: Action) => void, maxMoves = 12_000): GameState {
  let s = createGame(seed, seats.length as PlayerCount);
  let d = seed;
  for (let n = 0; n < maxMoves && !s.gameOver; n++) {
    // A discard over the hand limit first (#62), then a pending decision's owner, then the active player.
    const me = whoseMove(s)!;
    let a: Action;
    if (s.phase === 'roll' && s.pendingFactoryOps.length === 0 && playersOverHandLimit(s).length === 0) {
      a = { type: 'ROLL_DICE', rolls: Array.from({ length: s.mineCount }, () => { d = (d * 1103515245 + 12345) >>> 0; return 1 + (d >>> 16) % 6; }) };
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

describe('bots at 5 and 6 players', () => {
  for (const pc of [5, 6] as const) {
    it(`${pc} players: Hard, Medium and Easy Bots with play styles finish a game with no refused move`, () => {
      const seats = ['greedy', 'medium', 'easy', ...styleIds].slice(0, pc);
      const r = playGame({ seed: 6100 + pc, playerCount: pc, seats }, entrants);
      expect(r.error, `[${seats.join(', ')}]`).toBeUndefined();
      expect(['tesseracts', 'boardExhausted']).toContain(r.ending);
      expect(r.seats).toHaveLength(pc);
    }, 240_000);

    it(`${pc} players: a table of Hard Bots only finishes its game, and its players make Tesseracts`, () => {
      const r = playGame({ seed: 6200 + pc, playerCount: pc, seats: new Array<string>(pc).fill('greedy') }, entrants);
      expect(r.error).toBeUndefined();
      expect(['tesseracts', 'boardExhausted']).toContain(r.ending);
      expect(r.tesseracts.reduce((x, y) => x + y, 0)).toBeGreaterThan(0);
    }, 240_000);

    it(`${pc} players: the Hard Bot chooses only listed moves; the random fuzzer's game ends`, () => {
      const seats = [botById('greedy').fn, ...STYLE_BOTS.slice(0, pc - 1).map(b => b.fn)];
      let moves = 0;
      const end = play(6300 + pc, seats, (s, me, a) => {
        if (me !== 0) return;
        moves++;
        expect(isListedMove(s, me, a), `${JSON.stringify(a)} in ${s.phase}`).toBe(true);
      });
      expect(end.gameOver).toBe(true);
      expect(moves).toBeGreaterThan(50);
      const fuzz = play(6400 + pc, new Array<BotFn>(pc).fill(randomBot), () => undefined);
      expect(fuzz.gameOver).toBe(true);
    }, 240_000);
  }
});
