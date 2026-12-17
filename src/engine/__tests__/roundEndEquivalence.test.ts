// The round end taken together gives the results of one-at-a-time play (RULES_CHANGES.md #61,
// rules/roundEndTogether.ts). Over many seeded games:
//   1. one at a time under the new procedure = the old procedure: the same moves give the same state
//      after every move (apart from the record), for 2, 3 and 4 players and several bots, and the
//      board is settled and the flow idempotent at the start of every round end;
//   2. any interleaving of the players' round-end moves = one at a time: the same final state, or
//      the same winner for the same reason;
//   3. every move listed for any player in a round end taken together is accepted;
//   4. the flow of one player's part of the board is that player's share of the whole board's flow.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyAction, legalActions } from '../reducer';
import { createGame } from '../rules/setup';
import { ROUND_END_CARD, ROUND_END_PROCEDURE, BONUS_THRESHOLDS, FACTORY_RECIPES } from '../config';
import type { Action } from '../actions';
import { isRoundEndAction, sameMove } from '../actions';
import type { BonusMeasures, GameState, PlayerId } from '../state';
import { createRng, nextIntBelow, type RngState } from '../rng';
import { resolveDirectAdjacency, fillInputsFromAdjacentMines } from '../rules/flow';
import { bonusMeasures } from '../rules/scoring';
import { claimWaitsFor, pointerPlayer, withRoundEndRecord, withoutRoundEndRecord } from '../rules/roundEndTogether';
import type { BotFn } from '../../bots/botInterface';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { chooseAction as hardBot } from '../../bots/greedyBot';
import { mediumBot, easyBot } from '../../bots/levelBots';
import { chooseAction as classicBot } from '../../bots/classic/greedyClassic';
import { botById } from '../../bots/registry';
import { playBotGame } from './roundEndHelpers';

// These tests are about the round end taken together: on for each test, whatever the default.
const DEFAULT = ROUND_END_PROCEDURE.together;
beforeEach(() => { ROUND_END_PROCEDURE.together = true; });
afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });

// ── Helpers ───────────────────────────────────────────────────────────────────

/** JSON text with object keys sorted and undefined fields left out: equal text = equal states. */
function canon(x: unknown): string {
  return JSON.stringify(x, (_k, v: unknown) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const o = v as Record<string, unknown>;
      return Object.fromEntries(Object.keys(o).sort().filter(k => o[k] !== undefined).map(k => [k, o[k]]));
    }
    return v;
  });
}
const sameState = (a: GameState, b: GameState): boolean => canon(withoutRoundEndRecord(a)) === canon(withoutRoundEndRecord(b));
// Only a round-end move loses its player; a discard (#62) always names who makes it.
const withoutBy = (a: Action): Action => (isRoundEndAction(a) ? ({ ...a, by: undefined }) as unknown as Action : a);

function withMode<T>(together: boolean, f: () => T): T {
  const was = ROUND_END_PROCEDURE.together;
  ROUND_END_PROCEDURE.together = together;
  try { return f(); } finally { ROUND_END_PROCEDURE.together = was; }
}

class Rand {
  constructor(private s: RngState) {}
  below(n: number): number { const [v, next] = nextIntBelow(this.s, n); this.s = next; return v; }
  pick<T>(xs: readonly T[]): T { return xs[this.below(xs.length)]!; }
}

// ── 1. One at a time: the new procedure = the old one ─────────────────────────

interface Lockstep { moves: number; roundEndMoves: number; starts: number; unsettledStarts: number; botAgreed: number }

/**
 * Plays a game with the procedure off, choosing every move with `bot` (by owner for a pending
 * decision, else for the active player), and applies the same move, without a player named, to a
 * copy with the procedure on. The states must agree after every move. At every round-end start the
 * board must be settled (flow and Mine fill change nothing) and the flow idempotent. With
 * `botAgrees`, the bot asked on the procedure-on state must choose the same move (up to `by`).
 */
function lockstep(seed: number, pc: 2 | 3 | 4, bot: BotFn, stats: Lockstep, botAgrees = false, maxActions = 4000): void {
  const init = createGame(seed, pc);
  let on: GameState = init;
  withMode(false, () => {
    playBotGame(seed, pc, [bot], st => {
      const onBefore: GameState = on;
      if (st.after.phase === 'roundEnd' && st.before.phase !== 'roundEnd') {
        stats.starts++;
        const settledFlow = sameState(resolveDirectAdjacency(st.after), st.after);
        const settledFill = sameState(fillInputsFromAdjacentMines(st.after), st.after);
        if (!settledFlow || !settledFill) stats.unsettledStarts++;
        const once = resolveDirectAdjacency(st.after);
        expect(sameState(resolveDirectAdjacency(once), once), `seed ${seed}: flow not idempotent`).toBe(true);
        const f = fillInputsFromAdjacentMines(st.after);
        expect(sameState(fillInputsFromAdjacentMines(f), f), `seed ${seed}: fill not idempotent`).toBe(true);
      }
      const r = withMode(true, () => {
        if (botAgrees && st.before.phase === 'roundEnd' && st.action.type !== 'ROLL_DICE') {
          const chosen = bot(onBefore, st.actor);
          if (sameMove(withoutBy(chosen), st.action)) stats.botAgreed++;
          else throw new Error(`seed ${seed}: the bot chose ${JSON.stringify(chosen)} with the procedure on, ${JSON.stringify(st.action)} off`);
        }
        if (onBefore.phase === 'roundEnd') {
          stats.roundEndMoves++;
          // The move is the pointer player's, listed for them with their name on it.
          expect(legalActions(onBefore, st.actor).some(l => sameMove(l, st.action))).toBe(true);
        }
        return applyAction(onBefore, withoutBy(st.action));
      });
      expect(r.ok, `seed ${seed} ${pc}p: ${JSON.stringify(st.action)} refused with the procedure on: ${r.ok ? '' : r.error.code}`).toBe(true);
      if (!r.ok) return;
      on = r.state;
      stats.moves++;
      if (!sameState(on, st.after)) {
        throw new Error(`seed ${seed} ${pc}p, round ${st.before.round} ${st.before.phase}: states differ after ${JSON.stringify(st.action)}`);
      }
      // The record is there exactly in a round end that goes on.
      expect(on.roundEnd !== undefined, `seed ${seed}: record`).toBe(on.phase === 'roundEnd' && !on.gameOver);
    }, maxActions, init);
  });
}

describe('one at a time, the round end taken together is the old round end', () => {
  it('random bots, 2, 3 and 4 players: the same state after every move; the board settled at every round-end start', { timeout: 300_000 }, () => {
    const stats: Lockstep = { moves: 0, roundEndMoves: 0, starts: 0, unsettledStarts: 0, botAgreed: 0 };
    for (const pc of [2, 3, 4] as const) {
      for (let seed = 1; seed <= 8; seed++) lockstep(1000 + seed * 13 + pc, pc, randomBot, stats, seed <= 2);
    }
    // eslint-disable-next-line no-console -- coverage figures for the report
    console.log(`lockstep random: ${JSON.stringify(stats)}`);
    expect(stats.starts).toBeGreaterThan(150);
    expect(stats.roundEndMoves).toBeGreaterThan(500);
    expect(stats.unsettledStarts).toBe(0);
    expect(stats.botAgreed).toBeGreaterThan(0);
  });

  it('with the free Leverage card off (rules v0.70): the same, and the board settled at every round-end start', { timeout: 300_000 }, () => {
    const was = ROUND_END_CARD.enabled;
    ROUND_END_CARD.enabled = false;
    try {
      const stats: Lockstep = { moves: 0, roundEndMoves: 0, starts: 0, unsettledStarts: 0, botAgreed: 0 };
      for (const pc of [2, 3, 4] as const) {
        for (let seed = 1; seed <= 3; seed++) lockstep(1000 + seed * 13 + pc, pc, randomBot, stats);
      }
      lockstep(21, 2, hardBot, stats);
      lockstep(23, 4, hardBot, stats);
      expect(stats.starts).toBeGreaterThan(50);
      expect(stats.unsettledStarts).toBe(0);
    } finally {
      ROUND_END_CARD.enabled = was;
    }
  });

  it('the Hard, Medium, Easy, classic and play-style bots: the same state after every move', { timeout: 300_000 }, () => {
    const stats: Lockstep = { moves: 0, roundEndMoves: 0, starts: 0, unsettledStarts: 0, botAgreed: 0 };
    const games: Array<[number, 2 | 3 | 4, BotFn]> = [
      [21, 2, hardBot], [22, 3, hardBot], [23, 4, hardBot],
      [24, 3, mediumBot], [25, 4, easyBot], [26, 2, classicBot],
      [27, 3, botById('bonusHunter').fn], [28, 4, botById('planner').fn],
    ];
    for (const [seed, pc, bot] of games) lockstep(seed, pc, bot, stats, true);
    // eslint-disable-next-line no-console -- coverage figures for the report
    console.log(`lockstep bots: ${JSON.stringify(stats)}`);
    expect(stats.starts).toBeGreaterThan(80);
    expect(stats.unsettledStarts).toBe(0);
    expect(stats.botAgreed).toBeGreaterThan(100);
  });
});

// ── 2. Any interleaving = one at a time ───────────────────────────────────────

interface RoundEndRecording {
  readonly start: GameState;                    // the round end's first state, with its record
  readonly moves: ReadonlyArray<{ actor: PlayerId; action: Action }>;
  readonly end: GameState;                      // after the last round-end move, one at a time
  readonly label: string;
}

/** Plays a round end one at a time from `start` with a seeded chooser that likes claims and upgrades. */
function recordRoundEnd(start: GameState, rand: Rand, label: string): RoundEndRecording {
  let s = start;
  const moves: Array<{ actor: PlayerId; action: Action }> = [];
  let movesOfPointer = 0;
  let lastPointer = pointerPlayer(s);
  for (let n = 0; n < 200 && s.phase === 'roundEnd' && !s.gameOver; n++) {
    const p = pointerPlayer(s)!;
    if (p !== lastPointer) { movesOfPointer = 0; lastPointer = p; }
    const listed = legalActions(s, p).map(withoutBy);
    const weight = (a: Action): number => {
      if (a.type === 'END_ACTIONS') return 1 + movesOfPointer;
      if (a.type === 'CLAIM_BUILDING') return 6;
      if (a.type === 'UPGRADE_BUILDING') return 4;
      if (a.type === 'EXCHANGE_MATERIALS') return a.give === 'tesseract' ? 1 : 0.5;
      return 2;
    };
    const total = listed.reduce((t, a) => t + weight(a), 0);
    let x = (rand.below(10_000) / 10_000) * total;
    let action = listed[listed.length - 1]!;
    for (const a of listed) { x -= weight(a); if (x <= 0) { action = a; break; } }
    const r = applyAction(s, action); // no player named: the pointer player's
    expect(r.ok).toBe(true);
    if (!r.ok) break;
    moves.push({ actor: p, action });
    movesOfPointer++;
    s = r.state;
  }
  return { start, moves, end: s, label };
}

/**
 * A round-end start made livelier: every player gets Mine credits (so several may claim), more free
 * upgrades, the Control Modules they do not have in play (up to 18), and some Tesseracts.
 */
function livelier(s: GameState, rand: Rand, tesseracts: boolean): GameState {
  const inPlay = (p: PlayerId): number[] => s.board.flatMap(b => b.claims.filter(c => c.ownerId === p).map(c => c.controlModule));
  const players = s.players.map(p => ({
    ...p,
    controlModules: Array.from({ length: 18 }, (_, i) => i + 1).filter(m => !inPlay(p.id).includes(m)),
    freeActionCredits: 2 + rand.below(4),
    freeClaimUsed: false,
    freeUpgradesRemaining: s.mineCount + rand.below(6),
    inventory: tesseracts ? { ...p.inventory, tesseract: 1 + rand.below(3) } : p.inventory,
  }));
  return withRoundEndRecord(withoutRoundEndRecord({ ...s, players }));
}

/** Who holds each bonus (or -1). */
const holders = (s: GameState): string => (['investor', 'beltWeaver', 'factoryEmpire'] as const)
  .map(k => s.players.find(p => p.bonusTesseracts[k])?.id ?? -1).join(',');

interface Coverage {
  roundEnds: number; interleavings: number; moves: number; twoClaimers: number; threeClaimers: number;
  bonusMoved: number; ties: number; wins: number; claimsWaited: number; tesseractWaits: number; listedChecks: number; oldEngine: number;
}

/** Checks one recorded round end against `count` seeded interleavings. */
function checkInterleavings(rec: RoundEndRecording, rand: Rand, count: number, cov: Coverage, oldEngineToo = false): void {
  cov.roundEnds++;
  // The recorded one-at-a-time round end, replayed without players named by the old procedure
  // (toggle off) from the same start without its record, gives the same result: so the interleavings
  // below are tied to the old engine as well.
  if (oldEngineToo) {
    const old = withMode(false, () => {
      let s = withoutRoundEndRecord(rec.start);
      for (const m of rec.moves) {
        const r = applyAction(s, withoutBy(m.action));
        if (!r.ok) throw new Error(`${rec.label}: the old procedure refused ${JSON.stringify(m.action)}: ${r.error.code}`);
        s = r.state;
        if (s.gameOver) break;
      }
      return s;
    });
    if (rec.end.gameOver && rec.end.gameOverReason === 'tesseracts') {
      expect({ winner: old.winner, reason: old.gameOverReason }, `${rec.label}: old procedure`).toEqual({ winner: rec.end.winner, reason: 'tesseracts' });
    } else if (!sameState(old, rec.end)) {
      throw new Error(`${rec.label}: the old procedure gives another result`);
    }
    cov.oldEngine++;
  }
  const claimers = new Set(rec.moves.filter(m => m.action.type === 'CLAIM_BUILDING').map(m => m.actor));
  if (claimers.size >= 2) cov.twoClaimers++;
  if (claimers.size >= 3) cov.threeClaimers++;
  if (holders(rec.start) !== holders(rec.end)) cov.bonusMoved++;
  if (rec.end.gameOver && rec.end.gameOverReason === 'tesseracts') cov.wins++;
  // A tie at the end of the round end between an earlier and a later player in round-end order.
  const order = rec.start.turnOrder;
  const ms = order.map(p => bonusMeasures(rec.end, p));
  const keys: Array<[keyof BonusMeasures, number]> = [['investor', BONUS_THRESHOLDS.investor], ['empire', BONUS_THRESHOLDS.factoryEmpire], ['chain', BONUS_THRESHOLDS.beltWeaver]];
  if (keys.some(([k, t]) => { const best = Math.max(...ms.map(m => m[k])); return best >= t && ms.filter(m => m[k] === best).length >= 2; })) cov.ties++;

  for (let i = 0; i < count; i++) {
    cov.interleavings++;
    const queues = new Map<PlayerId, Action[]>();
    for (const m of rec.moves) queues.set(m.actor, [...(queues.get(m.actor) ?? []), m.action]);
    let s = rec.start;
    for (let guard = 0; guard < 1000 && !s.gameOver && [...queues.values()].some(q => q.length > 0); guard++) {
      const pointer = pointerPlayer(s);
      const ready = [...queues.entries()].filter(([p, q]) => {
        const a = q[0];
        if (!a) return false;
        if (a.type === 'CLAIM_BUILDING' && a.fromFreeClaim && claimWaitsFor(s, p) !== null) { cov.claimsWaited++; return false; }
        if (a.type === 'EXCHANGE_MATERIALS' && a.give === 'tesseract' && p !== pointer) { cov.tesseractWaits++; return false; }
        return true;
      });
      expect(ready.length, `${rec.label}: nobody can move`).toBeGreaterThan(0);
      // Every move listed for every player is accepted (now and then: it is slow).
      if (i === 0 && guard % 2 === 0 && s.phase === 'roundEnd') {
        for (const p of s.turnOrder) {
          for (const a of legalActions(s, p)) {
            const r = applyAction(s, a);
            expect(r.ok, `${rec.label}: listed for ${p} but refused: ${JSON.stringify(a)} ${r.ok ? '' : r.error.code}`).toBe(true);
            cov.listedChecks++;
          }
        }
      }
      const [p, q] = rand.pick(ready);
      const action = { ...q.shift()!, by: p } as Action;
      const r = applyAction(s, action);
      if (!r.ok) throw new Error(`${rec.label}, interleaving ${i}: ${JSON.stringify(action)} refused: ${r.error.code} ${r.error.message}`);
      s = r.state;
      cov.moves++;
    }
    if (rec.end.gameOver && rec.end.gameOverReason === 'tesseracts') {
      expect({ over: s.gameOver, winner: s.winner, reason: s.gameOverReason }, `${rec.label}, interleaving ${i}`)
        .toEqual({ over: true, winner: rec.end.winner, reason: 'tesseracts' });
    } else if (!sameState(s, rec.end) || (s.roundEnd === undefined) !== (rec.end.roundEnd === undefined)) {
      throw new Error(`${rec.label}, interleaving ${i}: the final state differs from one at a time (gameOver ${s.gameOver}/${rec.end.gameOver}, winner ${s.winner}/${rec.end.winner}, holders ${holders(s)}/${holders(rec.end)})`);
    }
  }
}

/** The starts of the round ends of a seeded game (procedure on, one at a time). */
function roundEndStarts(seed: number, pc: 2 | 3 | 4, bot: BotFn, maxActions = 4000): GameState[] {
  const starts: GameState[] = [];
  playBotGame(seed, pc, [bot], st => {
    if (st.after.phase === 'roundEnd' && st.before.phase !== 'roundEnd' && !st.after.gameOver) starts.push(st.after);
  }, maxActions);
  return starts;
}

describe('any interleaving of the round-end moves gives the one-at-a-time result', () => {
  it('round ends of bot games, as played and made livelier (several claimers, bonuses changing hands, ties, wins)', { timeout: 600_000 }, () => {
    const cov: Coverage = { roundEnds: 0, interleavings: 0, moves: 0, twoClaimers: 0, threeClaimers: 0, bonusMoved: 0, ties: 0, wins: 0, claimsWaited: 0, tesseractWaits: 0, listedChecks: 0, oldEngine: 0 };
    const rand = new Rand(createRng(61));
    const games: Array<[number, 2 | 3 | 4, BotFn]> = [
      [301, 2, randomBot], [302, 3, randomBot], [303, 4, randomBot],
      [304, 3, hardBot], [305, 4, hardBot], [306, 2, mediumBot],
    ];
    for (const [seed, pc, bot] of games) {
      const starts = roundEndStarts(seed, pc, bot);
      starts.forEach((start, k) => {
        if (k % 2 === 0) checkInterleavings(recordRoundEnd(start, rand, `seed ${seed} ${pc}p round ${start.round}`), rand, 6, cov, true);
        // Livelier copies, late in the game (higher modules near the Investor's threshold).
        if (k % 3 === 1 || k === starts.length - 1) {
          const live = livelier(start, rand, k % 2 === 1);
          checkInterleavings(recordRoundEnd(live, rand, `seed ${seed} ${pc}p round ${start.round} (livelier)`), rand, 8, cov, true);
        }
      });
    }
    // eslint-disable-next-line no-console -- coverage figures for the report
    console.log(`interleavings: ${JSON.stringify(cov)}`);
    expect(cov.interleavings).toBeGreaterThan(500);
    expect(cov.twoClaimers).toBeGreaterThan(0);
    expect(cov.threeClaimers).toBeGreaterThan(0);
    expect(cov.bonusMoved).toBeGreaterThan(0);
    expect(cov.ties).toBeGreaterThan(0);
    expect(cov.wins).toBeGreaterThan(0);
    expect(cov.claimsWaited).toBeGreaterThan(0);
    expect(cov.listedChecks).toBeGreaterThan(1000);
    expect(cov.oldEngine).toBeGreaterThan(20);
  });
});

// ── 4. One player's part of the board ─────────────────────────────────────────

describe('the flow of one player\'s part of the board', () => {
  it('changes only that player\'s buildings and inventory, by exactly their share of the whole board\'s flow', { timeout: 300_000 }, () => {
    let checked = 0;
    let changed = 0;
    for (const [seed, pc] of [[401, 2], [402, 3], [403, 4], [404, 4]] as const) {
      let n = 0;
      playBotGame(seed, pc, [randomBot], st => {
        if (++n % 15 !== 0) return;
        // Every claimed building with empty inputs and its product in its output: plenty to flow.
        const s: GameState = {
          ...st.after,
          board: st.after.board.map(b => {
            if (b.claims.length === 0 || b.type === 'mine') return b;
            const product = FACTORY_RECIPES[b.type]?.product;
            return {
              ...b,
              input: b.input && { ...b.input, slots: b.input.slots.map(() => null) },
              output: b.output && product ? { ...b.output, slots: b.output.slots.map(() => product) } : b.output,
            };
          }),
        };
        const whole = resolveDirectAdjacency(s);
        if (!sameState(whole, s)) changed++;
        let each = s;
        for (const p of s.players) {
          const own = resolveDirectAdjacency(s, p.id);
          s.board.forEach((piece, i) => {
            const mine = piece.claims.some(c => c.ownerId === p.id);
            expect(canon(own.board[i]), `${piece.id}`).toBe(canon(mine ? whole.board[i] : piece));
          });
          s.players.forEach((q, i) => expect(canon(own.players[i])).toBe(canon(q.id === p.id ? whole.players[i] : q)));
          const fill = fillInputsFromAdjacentMines(s, p.id);
          const fillAll = fillInputsFromAdjacentMines(s);
          s.board.forEach((piece, i) => expect(canon(fill.board[i])).toBe(canon(piece.claims.some(c => c.ownerId === p.id) ? fillAll.board[i] : piece)));
          each = resolveDirectAdjacency(each, p.id);
        }
        expect(canon(each.board)).toBe(canon(whole.board));
        expect(canon(each.players)).toBe(canon(whole.players));
        checked++;
      }, 3000);
    }
    // eslint-disable-next-line no-console -- coverage figures for the report
    console.log(`own-part flow: ${checked} states, ${changed} with something to flow`);
    expect(checked).toBeGreaterThan(100);
    expect(changed).toBeGreaterThan(5);
  });
});

// ── Determinism ───────────────────────────────────────────────────────────────

describe('determinism', () => {
  it('the same seed and moves give the same game, with the procedure on', { timeout: 120_000 }, () => {
    const a: Action[] = [];
    const first = playBotGame(77, 3, [randomBot], st => { a.push(st.action); }, 2500);
    const b: Action[] = [];
    const second = playBotGame(77, 3, [randomBot], st => { b.push(st.action); }, 2500);
    expect(canon(b)).toBe(canon(a));
    expect(canon(second)).toBe(canon(first));
    // The recorded moves, replayed with the procedure off and without players named, give the same game.
    const replayed = withMode(false, () => {
      let s = playBotGame(77, 3, [randomBot], () => {}, 0);
      for (const m of a) s = (applyAction(s, withoutBy(m)) as { ok: true; state: GameState }).state;
      return s;
    });
    expect(sameState(replayed, first)).toBe(true);
  });
});
