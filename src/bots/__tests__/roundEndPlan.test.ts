// The round-end upgrades as one plan (roundEndPlan.ts; one amount of upgrades, RULES_CHANGES.md #74):
// the plan found is the best there is (checked against every order of every step), an upgrade that
// frees the Control Module a claim needs is made first, nothing a better claim needs is spent on
// something else, and the bots follow it at the round end and in what the upgrade point is worth to
// their meeple.

import { afterEach, describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import { ROUND_END_UPGRADES } from '../../engine/config';
import { createGame, mayStillClaim } from '../../engine';
import { applyAction } from '../../engine/reducer';
import type { BoardPiece, GameState, PlayerId } from '../../engine/state';
import type { BotFn } from '../botInterface';
import { bestUpgradePlan, nextOfPlan, roundEndPlans, upgradePointWorth, type ModulesWorth } from '../roundEndPlan';
import { chooseAction as hardBot } from '../greedyBot';
import { easyBot, mediumBot } from '../levelBots';
import { STYLE_BOTS } from '../styles/profiles';

afterEach(() => { ROUND_END_UPGRADES.oneBucket = true; });

const me = 0 as PlayerId;
const rival = 1 as PlayerId;

/** A building far from the Mines (nothing flows into it), at column q. */
function building(id: string, type: BoardPiece['type'], owner: PlayerId | null, modules: number[], q: number): BoardPiece {
  const slots = type === 'sphereFact' ? 2 : type === 'tesseractFact' ? 3 : 1;
  return {
    id, type, coord: { q, r: 0 }, rotation: 0,
    claims: owner === null ? [] : modules.map(controlModule => ({ ownerId: owner, controlModule })),
    input: { slots: Array.from({ length: slots }, () => null), teleporters: [] },
    output: type === 'powerPlant' ? null : { slots: [null], teleporters: [] },
  };
}

/** My round end with 3 Mines, `left` upgrades, these free Control Modules and buildings; my meeple on Mine `mine`'s upgrade point, or on none. */
function roundEnd(buildings: BoardPiece[], tray: number[], left: number, mine: 1 | 2 | 3 | null): GameState {
  const g = createGame(3, 2);
  const mine1 = g.board.find(p => p.type === 'mine')!;
  const mines = [1, 2, 3].map(n => ({ ...mine1, id: `mine-${n}`, coord: { q: -10 * n, r: 0 } }));
  return {
    ...g, board: [...mines, ...buildings], mineCount: 3, unplacedMines: [], phase: 'roundEnd', turnOrder: [me, rival], activePlayerIndex: 0, round: 6,
    players: g.players.map(p => (p.id === me
      ? { ...p, controlModules: tray, freeUpgradesRemaining: left, freeClaimUsed: mine === null, meepleOnPieceId: mine === null ? null : `mine-${mine}`, meepleSlotIndex: mine === null ? null : 1 }
      : { ...p, freeClaimUsed: true })),
  };
}

/** A worth of modules for the search tests: each building has its own best number, and every claimed building counts. */
function toyWorth(s: GameState, best: Record<string, number>, perBuilding: number): ModulesWorth {
  return changes => {
    let v = 0;
    for (const b of s.board) {
      const mods = changes.get(b.id) ?? b.claims.filter(c => c.ownerId === me).map(c => c.controlModule);
      if (mods.length === 0) continue;
      v += perBuilding;
      for (const m of mods) v += 3 - Math.min(3, 0.7 * Math.abs(m - best[b.id]!));
    }
    return v;
  };
}

/** The most `worth` any legal sequence of round-end claims and upgrades adds, tried through the engine. */
function exhaustive(start: GameState, worth: ModulesWorth): number {
  const seen = new Set<string>();
  const base = worth(new Map());
  let best = 0;
  // Level by level, so a position is met first by its shortest way.
  let level: GameState[] = [start];
  let next: GameState[] = [];
  const visit = (s: GameState, steps: number): void => {
    const changes = new Map(s.board.filter(b => b.type !== 'mine').map(b => [b.id, b.claims.filter(c => c.ownerId === me).map(c => c.controlModule)]));
    const key = [...changes].map(([id, m]) => `${id}:${m.join('.')}`).join('|');
    if (seen.has(key)) return;
    seen.add(key);
    best = Math.max(best, worth(changes) - base - 0.05 * steps);
    const p = s.players[me]!;
    for (const b of s.board) {
      if (b.type === 'mine') continue;
      for (const m of p.controlModules) {
        const moves: Action[] = [{ type: 'CLAIM_BUILDING', pieceId: b.id, controlModule: m, fromFreeClaim: true },
          ...b.claims.map((c): Action => ({ type: 'UPGRADE_BUILDING', pieceId: b.id, oldModule: c.controlModule, newModule: m, freeCredits: m - c.controlModule }))];
        for (const a of moves) { const r = applyAction(s, a); if (r.ok) next.push(r.state); }
      }
    }
  };
  for (let steps = 0; level.length > 0; steps++) {
    next = [];
    for (const s of level) visit(s, steps);
    level = next;
  }
  return best;
}

const TRAY = [1, 2, 6, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];

describe('the best plan', () => {
  // a holds 4, b 5; the lowest free Control Module to claim with is the 6.
  const mine = [building('a', 'plateFact', me, [4], 50), building('b', 'plateFact', me, [5], 53), building('u', 'tesseractFact', null, [], 56), building('c', 'plateFact', rival, [7, 8, 3], 59)];

  it('upgrades first to free the Control Module the claim needs (the game RQFBJ, round 8)', () => {
    // 4 to 6 costs 2 and frees the 4, which claims for 2: as much as claiming with the 6, and both stand where they are worth most.
    const s = roundEnd(mine, TRAY, 5, 1);
    const worth = toyWorth(s, { a: 6, b: 5, u: 4, c: 1 }, 5);
    const plan = bestUpgradePlan(s, me, 5, true, worth);
    expect(plan.steps).toEqual([{ from: 4, pieceId: 'a', module: 6 }, { from: null, pieceId: 'u', module: 4 }]);
    expect(plan.gain).toBeCloseTo(exhaustive(s, worth), 9);
  });

  it('leaves alone an upgrade that would take what the claim needs, and has no claim without the right to one', () => {
    // 4 upgrades and only the 6 to claim with: all 4 go to the claim, although a 4 on b's number 9 would be worth more than nothing.
    const s = roundEnd(mine.map(b => (b.id === 'a' ? { ...b, claims: [{ ownerId: me, controlModule: 2 }] } : b)), [6, 9], 4, 3);
    const worth = toyWorth(s, { a: 2, b: 9, u: 6, c: 1 }, 5);
    expect(bestUpgradePlan(s, me, 4, true, worth).steps).toEqual([{ from: null, pieceId: 'u', module: 6 }]);
    expect(bestUpgradePlan(s, me, 4, false, worth).steps).toEqual([{ from: 5, pieceId: 'b', module: 9 }]);
    expect(upgradePointWorth({ ...s, mineCount: 3 }, me, 2, worth)).toBeCloseTo(
      bestUpgradePlan(s, me, 5, true, worth).gain - bestUpgradePlan(s, me, 3, false, worth).gain, 9);
  });

  it('is the best of every order of every step', () => {
    const numbers = [6, 10, 11, 4, 9];
    for (let k = 0; k < 12; k++) {
      const at = (i: number): number => numbers[(k + i) % numbers.length]! + ((k * (i + 3)) % 3);
      const s = roundEnd(mine, TRAY, 3 + (k % 4), k % 3 === 0 ? null : 2);
      const worth = toyWorth(s, { a: at(0), b: at(1), u: at(2), c: 1 }, 1 + (k % 5));
      const plan = roundEndPlans(s, me, worth)[0];
      expect(plan?.gain ?? 0, `case ${k}`).toBeCloseTo(exhaustive(s, worth), 9);
    }
  }, 60_000);

  it('a claim is made as soon as its Control Module is free; one that waits is passed over', () => {
    const plan = { gain: 1, steps: [{ from: 5, pieceId: 'b', module: 6 }, { from: null, pieceId: 'u', module: 4 }] };
    const up: Action = { type: 'UPGRADE_BUILDING', pieceId: 'b', oldModule: 5, newModule: 6, freeCredits: 1 };
    const claim: Action = { type: 'CLAIM_BUILDING', pieceId: 'u', controlModule: 4, fromFreeClaim: true };
    expect(nextOfPlan(plan, [up, claim])).toBe(claim);
    expect(nextOfPlan(plan, [up])).toBe(up);
    expect(nextOfPlan({ gain: 1, steps: [plan.steps[1]!] }, [up])).toBeNull();
  });
});

/** Plays `bot`'s round end to its Done; the claims and upgrades it made. */
function finish(bot: BotFn, start: GameState): { moves: Action[]; end: GameState } {
  let s = start;
  const moves: Action[] = [];
  for (let n = 0; n < 40; n++) {
    const a = bot(s, me);
    if (a.type === 'END_ACTIONS') return { moves, end: s };
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`${r.error.code}: ${JSON.stringify(a)}`);
    if (a.type === 'CLAIM_BUILDING' || a.type === 'UPGRADE_BUILDING') moves.push(a);
    s = r.state;
  }
  throw new Error('no end');
}

describe('the bots at the round end', () => {
  const bots: Array<[string, BotFn]> = [['Hard Bot', hardBot], ...STYLE_BOTS.map(({ style, fn }): [string, BotFn] => [style.label, fn])];
  // 3 upgrades and a free 5: the 5 fires more often than the 4, so it belongs on my Tesseract Factory,
  // and the 4 it frees on the Plate Factory. Claiming with the 5 first would spend all three.
  const board = [building('a', 'tesseractFact', me, [4], 50), building('u', 'plateFact', null, [], 56), building('c', 'plateFact', rival, [3, 7, 8], 59)];
  const tray = [1, 2, 5, 11, 12, 13, 14, 15, 16, 17, 18];

  it.each(bots)('%s frees a Control Module with an upgrade and claims with it, in the same round', (_name, bot) => {
    const { moves, end } = finish(bot, roundEnd(board, tray, 3, 1));
    expect(moves.map(a => a.type)).toEqual(['UPGRADE_BUILDING', 'CLAIM_BUILDING']);
    expect(end.board.find(b => b.id === 'u')!.claims).toEqual([{ ownerId: me, controlModule: 4 }]);
    expect(end.players[me]!.freeUpgradesRemaining).toBe(0);
  });

  // (The Medium and Easy Bots now and then take a good plan instead of the best one.)
  it.each([...bots, ['Medium Bot', mediumBot], ['Easy Bot', easyBot]] as typeof bots)('%s off an upgrade point upgrades only', (_name, bot) => {
    const start = roundEnd(board, tray, 3, null);
    expect(mayStillClaim(start, me)).toBe(false);
    expect(finish(bot, start).moves.every(a => a.type === 'UPGRADE_BUILDING')).toBe(true);
  });
});
