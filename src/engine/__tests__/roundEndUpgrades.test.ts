// The upgrades of the round end as one amount (RULES_CHANGES.md #74, rules v0.72;
// rules/roundEndUpgrades.ts): 1 per Mine in play plus the number on the Mine's upgrade point, spent
// on any building in any order; one claim, only with the meeple on an upgrade point. And with the
// switch off, exactly rules v0.71. Any order of the players' moves gives the one-at-a-time result:
// roundEndEquivalence.test.ts (games) and the case below.

import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { chooseAction as hardBot } from '../../bots/greedyBot';
import { chooseAction as randomBot } from '../../bots/randomBot';
import type { Action } from '../actions';
import { canonicalAction } from '../actions';
import { CONTROL_MODULE_MAX, ROUND_END_PROCEDURE, ROUND_END_UPGRADES } from '../config';
import { claimBudget, claimWaitsFor, createGame, inOneBucket, mayStillClaim } from '../index';
import { applyAction, legalActions } from '../reducer';
import { withRoundEndRecord } from '../rules/roundEndTogether';
import type { BoardPiece, GameState, Player, PlayerId } from '../state';
import { asV071, expectOk } from './helpers';
import { playBotGame } from './roundEndHelpers';

const PROCEDURE = ROUND_END_PROCEDURE.together;
afterEach(() => { ROUND_END_PROCEDURE.together = PROCEDURE; ROUND_END_UPGRADES.oneBucket = true; });

const code = (s: GameState, a: Action): string | null => { const r = applyAction(s, a); return r.ok ? null : r.error.code; };
const play = (s: GameState, ...moves: Action[]): GameState => moves.reduce((at, m) => expectOk(applyAction(at, m)), s);
const by = <A extends Action>(a: A, p: PlayerId): A => ({ ...a, by: p });
const up = (pieceId: string, oldModule: number, newModule: number): Action => ({ type: 'UPGRADE_BUILDING', pieceId, oldModule, newModule, freeCredits: newModule - oldModule });
const claim = (pieceId: string, controlModule: number): Action => ({ type: 'CLAIM_BUILDING', pieceId, controlModule, fromFreeClaim: true });
const moduleOn = (s: GameState, id: string): number[] => s.board.find(p => p.id === id)!.claims.map(c => c.controlModule);
/** Fields in one order, for comparing moves. */
const key = (a: Action): string => JSON.stringify(Object.entries(canonicalAction(a)).sort(([x], [y]) => (x < y ? -1 : 1)));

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

type Meeple = 'none' | { mine: 1 | 2 | 3; slot: 0 | 1 };

/** The board every case uses: player 0 owns a (4) and b (3), player 1 owns c (5); u and v are unclaimed. */
const PIECES: readonly BoardPiece[] = [
  building('a', 'sphereFact', 0, [4], 50), building('b', 'plateFact', 0, [3], 53), building('c', 'plateFact', 1, [5], 56),
  building('u', 'tesseractFact', null, [], 59), building('v', 'plateFact', null, [], 62),
];

/** The round's last turn, just before it ends, with `mines` Mines in play and the meeples given (player order). */
function lastTurn(mines: 1 | 2 | 3, meeples: Meeple[]): GameState {
  const g = createGame(3, meeples.length as 2 | 3);
  const mine1 = g.board.find(p => p.id === 'mine-1')!;
  const placed = [1, 2, 3].slice(0, mines).map(n => ({ ...mine1, id: `mine-${n}`, coord: { q: -10 * n, r: 0 } }));
  return {
    ...g, board: [...placed, ...PIECES], mineCount: mines, unplacedMines: g.unplacedMines.slice(mines - 1),
    phase: 'placeMeeple', turnOrder: [...g.players.keys()].map(i => ((i + meeples.length - 1) % meeples.length) as PlayerId),
    activePlayerIndex: meeples.length - 1, round: 4,
    players: g.players.map((p, i) => {
      const m = meeples[i]!;
      const inPlay = PIECES.flatMap(b => b.claims).filter(c => c.ownerId === p.id).map(c => c.controlModule);
      return {
        ...p,
        controlModules: p.controlModules.filter(x => !inPlay.includes(x)),
        meepleOnPieceId: m === 'none' ? 'b' : `mine-${m.mine}`,
        meepleSlotIndex: m === 'none' ? null : m.slot,
      };
    }),
  };
}

/** The round end after it: player 0 first in the round-end order. */
const roundEnd = (mines: 1 | 2 | 3, ...meeples: Meeple[]): GameState => play(lastTurn(mines, meeples), { type: 'END_TURN' });

/** Every round-end upgrade and claim a player could ask for, in every payment. */
function candidates(s: GameState): Action[] {
  const out: Action[] = [];
  for (const p of s.board) {
    for (let m = 1; m <= CONTROL_MODULE_MAX; m++) {
      out.push(claim(p.id, m), { type: 'CLAIM_BUILDING', pieceId: p.id, controlModule: m }, { type: 'CLAIM_BUILDING', pieceId: p.id, controlModule: m, fromProductionIncrease: true });
      for (const c of p.claims) {
        const base = { type: 'UPGRADE_BUILDING' as const, pieceId: p.id, oldModule: c.controlModule, newModule: m };
        out.push(base, { ...base, fromMineCredit: true }, { ...base, fromProductionIncrease: true }, { ...base, freeCredits: 1 }, { ...base, freeCredits: Math.max(0, m - c.controlModule) });
      }
    }
  }
  return out;
}

/** The upgrades and claims listed for every player are exactly the candidates accepted from them. */
function expectListedIsAccepted(s: GameState): number {
  let n = 0;
  for (const p of s.turnOrder) {
    const listed = legalActions(s, p).filter(a => a.type === 'UPGRADE_BUILDING' || a.type === 'CLAIM_BUILDING').map(key);
    const accepted = candidates(s).map(a => by(a as Action & { by?: PlayerId }, p)).filter(a => code(s, a) === null).map(key);
    expect(new Set(accepted)).toEqual(new Set(listed));
    n += listed.length;
  }
  return n;
}

describe('the amount: 1 per Mine in play plus the upgrade point', () => {
  for (const mines of [1, 2, 3] as const) {
    it(`${mines} Mine${mines > 1 ? 's' : ''} in play: ${mines} for everyone, and 2, 3 or 4 more on Mine 1, 2 or 3`, () => {
      for (let m = 1; m <= mines; m++) {
        const mine = m as 1 | 2 | 3;
        const s = roundEnd(mines, { mine, slot: 1 }, { mine, slot: 0 }, 'none');
        expect(s.phase).toBe('roundEnd');
        expect(s.players.map(p => p.freeUpgradesRemaining)).toEqual([mines + mine + 1, mines, mines]);
        // Only the player on the upgrade point may claim: not the one on the resource point or a building.
        expect(s.players.map(p => mayStillClaim(s, p.id))).toEqual([true, false, false]);
        expect(s.players.map(p => p.freeClaimUsed)).toEqual([false, true, true]);
        for (const p of s.players) expect(p).toMatchObject({ freeActionCredits: 0, freeUpgradePieceId: null });
        expect(claimBudget(s.players[0]!)).toBe(mines + mine + 1);
      }
    });
  }

  it('what is not spent is lost with the round, and nobody may claim outside the round end', () => {
    const s = play(roundEnd(2, { mine: 1, slot: 1 }, 'none'), { type: 'END_ACTIONS' }, { type: 'END_ACTIONS' });
    expect(s.phase).not.toBe('roundEnd');
    for (const p of s.players) {
      expect(p).toMatchObject({ freeUpgradesRemaining: 0, freeActionCredits: 0, freeUpgradePieceId: null, freeClaimUsed: false });
      expect(mayStillClaim(s, p.id)).toBe(false);
    }
  });
});

describe('spending it', () => {
  it('on several buildings, back and forth, until it is used up', () => {
    let s = roundEnd(3, { mine: 1, slot: 1 }, 'none'); // 3 + 2
    s = play(s, up('a', 4, 6), up('b', 3, 5), up('a', 6, 7));
    expect(moduleOn(s, 'a')).toEqual([7]);
    expect(moduleOn(s, 'b')).toEqual([5]);
    expect(s.players[0]).toMatchObject({ freeUpgradesRemaining: 0, freeUpgradePieceId: null });
    expect(code(s, up('b', 5, 6))).toBe('INSUFFICIENT_FREE_UPGRADES');
    expect(legalActions(s, 0).some(a => a.type === 'UPGRADE_BUILDING' || a.type === 'CLAIM_BUILDING')).toBe(false);
  });

  it('also without a meeple on an upgrade point: 1 per Mine, on several buildings', () => {
    const s = play(roundEnd(2, 'none', 'none'), up('a', 4, 5), up('b', 3, 4));
    expect([moduleOn(s, 'a'), moduleOn(s, 'b'), s.players[0]!.freeUpgradesRemaining]).toEqual([[5], [4], 0]);
  });

  it('the game that led to the rule: upgrade 4 to 6 first, then claim with the 4 it freed', () => {
    // RQFBJ, round 8: 3 Mines in play, the meeple on Mine 1's upgrade point, a Sphere Factory with a 4.
    const s = roundEnd(3, { mine: 1, slot: 1 }, 'none');
    expect(s.players[0]!.freeUpgradesRemaining).toBe(5);
    expect(legalActions(s, 0).some(a => a.type === 'CLAIM_BUILDING' && a.controlModule === 4)).toBe(false); // the 4 is in play
    const upgraded = play(s, up('a', 4, 6));
    expect(upgraded.players[0]!.freeUpgradesRemaining).toBe(3);
    expect(legalActions(upgraded, 0).map(key)).toContain(key(by(claim('u', 4) as Action & { by?: PlayerId }, 0)));
    const claimed = play(upgraded, claim('u', 4));
    expect(moduleOn(claimed, 'u')).toEqual([4]);
    expect(claimed.players[0]).toMatchObject({ freeUpgradesRemaining: 1, freeClaimUsed: true, freeActionCredits: 0 });
    // Under rules v0.71 the same moves left nothing to claim with.
    asV071(() => {
      const old = play(roundEnd(3, { mine: 1, slot: 1 }, 'none'), { type: 'UPGRADE_BUILDING', pieceId: 'a', oldModule: 4, newModule: 6, fromMineCredit: true });
      expect(old.players[0]).toMatchObject({ freeUpgradesRemaining: 3, freeActionCredits: 0 });
      expect(code(old, claim('u', 4))).toBe('INSUFFICIENT_CREDITS');
    });
  });

  it('there are no separate Mine credits to name', () => {
    const s = roundEnd(3, { mine: 1, slot: 1 }, 'none');
    expect(code(s, { type: 'UPGRADE_BUILDING', pieceId: 'a', oldModule: 4, newModule: 6, fromMineCredit: true })).toBe('NO_MINE_CREDITS');
    expect(legalActions(s, 0).some(a => a.type === 'UPGRADE_BUILDING' && a.fromMineCredit)).toBe(false);
  });
});

describe('the claim', () => {
  it('is neither listed nor accepted without the meeple on an upgrade point', () => {
    const s = roundEnd(3, { mine: 1, slot: 0 }, 'none');
    for (const p of [0, 1] as PlayerId[]) {
      expect(s.players[p]!.freeUpgradesRemaining).toBe(3);
      expect(legalActions(s, p).some(a => a.type === 'CLAIM_BUILDING')).toBe(false);
      expect(code(s, by(claim('u', 3) as Action & { by?: PlayerId }, p))).toBe('NO_CLAIM_THIS_ROUND');
    }
  });

  it('is one a round; the upgrades left still upgrade, the new claim included', () => {
    const s = play(roundEnd(1, { mine: 1, slot: 1 }, 'none'), claim('v', 1)); // 3 upgrades, 1 spent
    expect(s.players[0]!.freeUpgradesRemaining).toBe(2);
    expect(mayStillClaim(s, 0)).toBe(false);
    expect(legalActions(s, 0).some(a => a.type === 'CLAIM_BUILDING')).toBe(false);
    expect(code(s, claim('u', 2))).toBe('FREE_CLAIM_USED');
    expect(moduleOn(play(s, up('v', 1, 2)), 'v')).toEqual([2]);
  });

  it('costs its Control Module less the Mines plus 1, from the whole amount', () => {
    const s = roundEnd(3, { mine: 3, slot: 1 }, 'none'); // 3 + 4
    const nums = legalActions(s, 0).filter(a => a.type === 'CLAIM_BUILDING' && a.pieceId === 'u').map(a => (a as { controlModule: number }).controlModule);
    expect([...nums].sort((x, y) => x - y)).toEqual([5, 6, 7, 8, 9]); // 3 and 4 are in play; a 9 costs 7
    expect(play(s, claim('u', 9)).players[0]!.freeUpgradesRemaining).toBe(0);
    expect(code(s, claim('u', 10))).toBe('INSUFFICIENT_CREDITS');
    expect(code(s, claim('u', 2))).toBe('CLAIM_FLOOR_VIOLATION');
  });
});

describe('several players at once', () => {
  it('a claim waits for an earlier player who may still claim, and only for such a player', () => {
    // Players 0, 1 and 2 in round-end order; 0 has a meeple on a building, 1 and 2 on upgrade points.
    const s = roundEnd(2, 'none', { mine: 1, slot: 1 }, { mine: 2, slot: 1 });
    expect(s.turnOrder).toEqual([0, 1, 2]);
    expect([0, 1, 2].map(p => claimWaitsFor(s, p as PlayerId))).toEqual([null, null, 1]);
    const two = by(claim('u', 2) as Action & { by?: PlayerId }, 2);
    expect(code(s, two)).toBe('CLAIM_WAITS');
    // Player 1's upgrades spent in part: they may still claim, so player 2 still waits; all of them: no longer.
    const part = play(s, by(up('c', 5, 8) as Action & { by?: PlayerId }, 1));
    expect(code(part, two)).toBe('CLAIM_WAITS');
    expect(code(play(part, by(up('c', 8, 9) as Action & { by?: PlayerId }, 1)), two)).toBeNull();
    expect(code(play(s, by(claim('v', 2) as Action & { by?: PlayerId }, 1)), two)).toBeNull();
    expect(code(play(s, by({ type: 'END_ACTIONS' } as Action & { by?: PlayerId }, 1)), two)).toBeNull();
  });

  it('any order of the moves gives the one-at-a-time result', () => {
    const own: Record<number, Action[]> = {
      0: [up('a', 4, 6), claim('u', 4), up('b', 3, 4 + 1), { type: 'END_ACTIONS' }],
      1: [up('c', 5, 6), claim('v', 5), { type: 'END_ACTIONS' }],
    };
    const start = roundEnd(3, { mine: 2, slot: 1 }, { mine: 1, slot: 1 }); // 6 and 5 upgrades
    ROUND_END_PROCEDURE.together = false;
    const oneByOne = play(roundEnd(3, { mine: 2, slot: 1 }, { mine: 1, slot: 1 }), ...own[0]!, ...own[1]!);
    ROUND_END_PROCEDURE.together = true;
    let orders = 0;
    const go = (s: GameState, i: number, j: number): void => {
      if (i === own[0]!.length && j === own[1]!.length) { orders++; expect(s).toEqual(oneByOne); return; }
      if (i < own[0]!.length) go(play(s, by(own[0]![i]! as Action & { by?: PlayerId }, 0)), i + 1, j);
      if (j < own[1]!.length) {
        const m = by(own[1]![j]! as Action & { by?: PlayerId }, 1);
        if (m.type === 'CLAIM_BUILDING' && claimWaitsFor(s, 1) !== null) expect(code(s, m)).toBe('CLAIM_WAITS');
        else go(play(s, m), i, j + 1);
      }
    };
    go(start, 0, 0);
    expect(orders).toBeGreaterThan(5);
  });
});

describe('the list is exactly what the engine accepts', () => {
  it('for every Mine count, meeple place and amount left, before and after moves', () => {
    let listed = 0;
    for (const mines of [1, 2, 3] as const) {
      const places: Meeple[] = ['none', { mine: 1, slot: 0 }, ...[1, 2, 3].slice(0, mines).map(m => ({ mine: m as 1 | 2 | 3, slot: 1 as const }))];
      for (const first of places) {
        let s = roundEnd(mines, first, { mine: 1, slot: first !== 'none' && first.mine === 1 && first.slot === 1 ? 0 : 1 });
        for (let step = 0; step < 4; step++) {
          listed += expectListedIsAccepted(s);
          const spend = legalActions(s, 0).filter(a => (step === 1 ? a.type === 'CLAIM_BUILDING' : a.type === 'UPGRADE_BUILDING'));
          if (spend.length === 0) break;
          s = play(s, spend[step % spend.length]!);
        }
      }
    }
    expect(listed).toBeGreaterThan(200);
  });
});

describe('switched off: rules v0.71', () => {
  it('two amounts: 1 per Mine for one building and no claim, and the Mine credits for the rest', () => {
    asV071(() => {
      const s = roundEnd(2, { mine: 2, slot: 1 }, 'none');
      expect(s.players.map(p => [p.freeUpgradesRemaining, p.freeActionCredits, p.freeClaimUsed])).toEqual([[2, 3, false], [2, 0, false]]);
      expect(s.players.map(p => mayStillClaim(s, p.id))).toEqual([true, false]);
      const one = play(s, up('a', 4, 5));
      expect(one.players[0]).toMatchObject({ freeUpgradesRemaining: 1, freeUpgradePieceId: 'a', freeActionCredits: 3 });
      expect(code(one, up('b', 3, 4))).toBe('WRONG_FREE_UPGRADE_TARGET');
      const two = play(one, { type: 'UPGRADE_BUILDING', pieceId: 'b', oldModule: 3, newModule: 4, fromMineCredit: true }, claim('v', 3));
      expect(two.players[0]).toMatchObject({ freeUpgradesRemaining: 1, freeActionCredits: 0, freeClaimUsed: true });
      expect(code(s, claim('v', 6))).toBe('INSUFFICIENT_CREDITS');
      expectListedIsAccepted(s);
      expectListedIsAccepted(one);
    });
  });

  it('whole games end exactly as with the engine before the rule (commit 228e7f4)', { timeout: 120_000 }, () => {
    asV071(() => {
      for (const [seed, pc, bot, hash] of [[31, 3, randomBot, '3692f007bdea8a54'], [32, 4, hardBot, 'c9c6f79af12b3f8f'], [33, 2, randomBot, '3409ac7cf3c5e94d']] as const) {
        const s = playBotGame(seed, pc, [bot]);
        expect(s.gameOver).toBe(true);
        expect(createHash('sha256').update(JSON.stringify(s)).digest('hex').slice(0, 16), `seed ${seed}`).toBe(hash);
      }
    });
  });
});

describe('a round end begun under rules v0.71, as one amount (inOneBucket)', () => {
  const old = (...moves: Action[]): GameState => asV071(() => play(roundEnd(3, { mine: 1, slot: 1 }, { mine: 2, slot: 0 }, { mine: 2, slot: 1 }), ...moves));
  const fields = (p: Player): unknown[] => [p.freeUpgradesRemaining, p.freeActionCredits, p.freeUpgradePieceId, p.freeClaimUsed];

  it('at its start: the position the new rule would have made', () => {
    expect(inOneBucket(old())).toEqual(roundEnd(3, { mine: 1, slot: 1 }, { mine: 2, slot: 0 }, { mine: 2, slot: 1 }));
  });

  it('in the middle: the sum of both, and the claim if credits were left and it was not used', () => {
    const mine = (o: number, n: number): Action => ({ type: 'UPGRADE_BUILDING', pieceId: 'a', oldModule: o, newModule: n, fromMineCredit: true });
    expect(fields(inOneBucket(old(up('b', 3, 5))).players[0]!)).toEqual([1 + 2, 0, null, false]);
    expect(fields(inOneBucket(old(mine(4, 5))).players[0]!)).toEqual([3 + 1, 0, null, false]);
    expect(fields(inOneBucket(old(mine(4, 6))).players[0]!)).toEqual([3, 0, null, true]); // no credits left to claim with
    expect(fields(inOneBucket(old(up('b', 3, 6), mine(4, 5), claim('u', 3))).players[0]!)).toEqual([0, 0, null, true]);
    const s = inOneBucket(old(up('b', 3, 5)));
    expectListedIsAccepted(s);
    expect(code(s, by(claim('u', 3) as Action & { by?: PlayerId }, 2))).toBe('CLAIM_WAITS');
    play(s, claim('u', 3), up('a', 4, 6), { type: 'END_ACTIONS' }, { type: 'END_ACTIONS' }, { type: 'END_ACTIONS' });
  });

  it('leaves a position of the new rule, and any other step, as it is', () => {
    const s = roundEnd(3, { mine: 1, slot: 1 }, { mine: 3, slot: 1 });
    for (const x of [s, play(s, up('b', 3, 5), claim('u', 3)), play(s, up('a', 4, 6), up('b', 3, 5)), lastTurn(3, ['none', 'none']), withRoundEndRecord(s)]) expect(inOneBucket(x)).toBe(x);
    const before = old();
    expect(asV071(() => inOneBucket(before))).toBe(before);
  });

  it('is never needed in a game of the new rule', () => {
    let seen = 0;
    playBotGame(41, 3, [randomBot], st => { if (st.after.phase === 'roundEnd') { seen++; expect(inOneBucket(st.after)).toBe(st.after); } });
    expect(seen).toBeGreaterThan(50);
  });
});
