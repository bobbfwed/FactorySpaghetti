// Prepared moments for checking tutorial mode in a browser (dev/tutor.html): a seeded game of Smart
// Bots played up to the first (or n-th) moment where seat 0 has a decision of a given kind, and
// the room that opens that position as a solo game for seat 0. Development aid only: no part of the
// app imports it.

import type { Action } from '../engine/actions';
import type { GameState, PlayerCount, PlayerId, RngState } from '../engine/state';
import { applyAction, createGame, playersOverHandLimit } from '../engine';
import { chooseAction as smartBot } from '../bots/greedyBot';
import { diceRngFromSeed, rollDice } from '../session/dice';
import { defaultSettings, SEAT_COLORS, type Room, type Seat } from '../session/room';
import { advise, deciding } from './advise';
import type { Advice } from './types';

export type MomentKind = 'place' | 'bonus' | 'belt' | 'line' | 'meeple' | 'run' | 'end';

export const MOMENT_KINDS: readonly MomentKind[] = ['place', 'bonus', 'belt', 'line', 'meeple', 'run', 'end'];

/** What each moment is, in words (for the dev page). */
export const MOMENT_WORDS: Record<MomentKind, string> = {
  place: 'placing a piece',
  bonus: 'a claim or upgrade at the round end with a Bonus Tesseract within reach',
  belt: 'the actions step with a belt suggestion',
  line: 'the actions step with a suggestion to lay a line of belts',
  meeple: 'the meeple step',
  run: 'an activated factory to run or skip',
  end: 'a step where the advice is to end the step',
};

function matches(kind: MomentKind, s: GameState, a: Advice): boolean {
  const t = a.action.type;
  switch (kind) {
    case 'place': return t === 'PLACE_PIECE';
    case 'bonus':
      return s.phase === 'roundEnd' && (t === 'CLAIM_BUILDING' || t === 'UPGRADE_BUILDING')
        && a.tags.some(x => x === 'bonus:factoryEmpire' || x === 'bonus:investor');
    case 'belt': return t === 'PLACE_BELT' && !a.line && a.tags.some(x => x === 'belt:feeds' || x === 'belt:route');
    case 'line': return !!a.line;
    case 'meeple': return t === 'PLACE_MEEPLE';
    case 'run': return (t === 'OPERATE_BUILDING' || t === 'SKIP_FACTORY_ROLL') && s.pendingFactoryOps.some(e => e.ownerId === 0);
    case 'end': return t === 'END_ACTIONS' && s.phase === 'actions' && a.tags.includes('end:saving');
  }
}

export interface Moment {
  readonly state: GameState;
  /** The room's dice stream after the rolls so far. */
  readonly diceRng: RngState;
  /** Moves played to reach it. */
  readonly moves: number;
  readonly advice: Advice;
}

/** Plays Smart Bots in every seat from `seed` until seat 0's `nth` moment of `kind` (1 = the first). */
export function findMoment(kind: MomentKind, seed: number, players: PlayerCount, nth = 1, maxMoves = 3000): Moment | null {
  let s = createGame(seed, players);
  let rng = diceRngFromSeed(seed);
  let found = 0;
  for (let n = 0; n < maxMoves && !s.gameOver; n++) {
    if (deciding(s, [0]) === 0) {
      const a = advise(s, 0 as PlayerId);
      if (a && matches(kind, s, a) && ++found >= nth) return { state: s, diceRng: rng, moves: n, advice: a };
    }
    const who = playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId ?? s.turnOrder[s.activePlayerIndex]!;
    let act: Action = smartBot(s, who);
    if (act.type === 'ROLL_DICE') { const [d, next] = rollDice(rng, s.mineCount); rng = next; act = { type: 'ROLL_DICE', rolls: d }; }
    const r = applyAction(s, act);
    if (!r.ok) return null;
    s = r.state;
  }
  return null;
}

const BOT_NAMES = ['Bea', 'Cy', 'Dee', 'Eve', 'Flo'];

/**
 * The room of a moment: seat 0 is the player ("You"), every other seat a Smart Bot; no timers, so
 * the position waits for the person checking it.
 */
export function momentRoom(m: Moment): Room {
  const g = m.state;
  const settings = { ...defaultSettings(), playerCount: g.playerCount, factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, stepTimeoutMs: 0 };
  const seats: Seat[] = Array.from({ length: g.playerCount }, (_, i): Seat => ({
    index: i, kind: i === 0 ? 'human' : 'bot', name: i === 0 ? 'You' : BOT_NAMES[i - 1]!, color: SEAT_COLORS[i]!,
    botId: i === 0 ? null : 'greedy', connected: false, ready: false, awaySince: null, autopilot: false,
  }));
  return {
    v: 2, code: 'PREPD', phase: 'playing', hold: false, hostSeat: 0, seats, waiting: [], settings,
    game: g, seq: m.moves, diceRng: m.diceRng, recent: [], log: [], lastEvents: [], opDeadline: null, roundEndDeadline: null, chat: [],
  };
}
