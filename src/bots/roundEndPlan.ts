// The round-end upgrades as one plan (one amount of upgrades, RULES_CHANGES.md #74, rules v0.72):
// which claim and which upgrades together make the bot's Control Modules worth most. Shared by the
// Hard, Medium and Easy Bots (smart/) and the play styles (styles/), each with its own worth of a set
// of Control Modules.
//
// Why a search: a step that gains little by itself can be what the best plan needs. An upgrade frees
// the lower Control Module it replaces, and that may be the better one to claim with (moving 5 up to
// 6 and claiming with the 5 costs as much as claiming with the 6, but the 6 stands where it fires for
// more); and a claim made first may take the upgrades something better needs. So plans are compared
// by what they come to in the end, not step by step.
//
// Pure and deterministic; it reads only what lies open on the table. Bounded: every first step and the
// PLAN_WIDTH best positions after each further step are followed, to at most PLAN_DEPTH steps.

import type { GameState, PlayerId } from '../engine/state';
import type { Action } from '../engine/actions';
import { MAX_CLAIMS_PER_BUILDING } from '../engine/config';
import { mayAddClaim } from '../engine/rules/ownership';
import { mayStillClaim } from '../engine/rules/roundEndUpgrades';
import { isBuilding, myModules } from './styles/analysis';

export interface PlanStep {
  /** The Control Module it replaces (an upgrade), or null (a claim). */
  readonly from: number | null;
  readonly pieceId: string;
  readonly module: number;
}

export interface UpgradePlan {
  /** What the plan adds to the worth of the bot's Control Modules, less STEP_COST a step. */
  readonly gain: number;
  readonly steps: readonly PlanStep[];
}

/** The worth of the bot's Control Modules with `changes` made (building id to its modules there). */
export type ModulesWorth = (changes: Map<string, number[]>) => number;

/** Positions followed after the second and each later step. */
const PLAN_WIDTH = 10;
/** Most steps of one plan (the most upgrades there can be: 3 Mines and 4 from Mine 3's upgrade point). */
const PLAN_DEPTH = 7;
/** A step must add at least this much (as a single claim or upgrade had to). */
const STEP_COST = 0.05;

interface Node {
  readonly changes: Map<string, number[]>;
  readonly tray: readonly number[];
  readonly left: number;
  readonly mayClaim: boolean;
  readonly steps: readonly PlanStep[];
  readonly gain: number;
}

const NOTHING: UpgradePlan = { gain: 0, steps: [] };

/**
 * The best plans for `me` with `budget` upgrades: for each first step the best plan found that begins
 * with it, best first (empty when no step adds anything). `mayClaim`: one claim may be part of it.
 */
export function upgradePlans(state: GameState, me: PlayerId, budget: number, mayClaim: boolean, worth: ModulesWorth): UpgradePlan[] {
  const p = state.players[me];
  if (!p || budget <= 0) return [];
  const floor = state.mineCount;
  const buildings = state.board.filter(b => isBuilding(b) && mayAddClaim(b, me));
  const base = worth(new Map());
  const best = new Map<string, UpgradePlan>();
  const seen = new Set<string>();

  const follow = (n: Node): Node[] => {
    const out: Node[] = [];
    const add = (step: PlanStep, mods: number[], cost: number): void => {
      const changes = new Map(n.changes);
      changes.set(step.pieceId, mods);
      // The same modules in the same places cost the same, whatever the order of the steps.
      const key = [...changes].map(([id, m]) => `${id}:${m.join('.')}`).sort().join('|');
      if (seen.has(key)) return;
      seen.add(key);
      const steps = [...n.steps, step];
      const gain = worth(changes) - base - STEP_COST * steps.length;
      const tray = n.tray.filter(m => m !== step.module);
      if (step.from !== null) tray.push(step.from);
      const node: Node = { changes, tray, left: n.left - cost, mayClaim: n.mayClaim && step.from !== null, steps, gain };
      out.push(node);
      const first = steps[0]!;
      const root = `${first.pieceId}|${first.from}|${first.module}`;
      const known = best.get(root);
      if (gain > 0 && (!known || gain > known.gain + 1e-9)) best.set(root, { gain, steps });
    };
    for (const b of buildings) {
      const mods = n.changes.get(b.id) ?? myModules(b, me);
      if (n.mayClaim && mods.length < MAX_CLAIMS_PER_BUILDING) {
        for (const m of n.tray) {
          const cost = m - floor + 1;
          if (m >= floor && cost <= n.left) add({ from: null, pieceId: b.id, module: m }, [...mods, m], cost);
        }
      }
      mods.forEach((old, i) => {
        for (const m of n.tray) {
          if (m <= old || m < floor || m - old > n.left) continue;
          const next = [...mods];
          next[i] = m;
          add({ from: old, pieceId: b.id, module: m }, next, m - old);
        }
      });
    }
    return out;
  };

  let level = follow({ changes: new Map(), tray: p.controlModules, left: budget, mayClaim, steps: [], gain: 0 });
  for (let depth = 1; depth < PLAN_DEPTH && level.length > 0; depth++) {
    level = level.filter(n => n.left > 0).flatMap(follow).sort((x, y) => y.gain - x.gain).slice(0, PLAN_WIDTH);
  }
  return [...best.values()].sort((x, y) => y.gain - x.gain);
}

/** The best plan for `me` with `budget` upgrades (no steps when nothing adds anything). */
export function bestUpgradePlan(state: GameState, me: PlayerId, budget: number, mayClaim: boolean, worth: ModulesWorth): UpgradePlan {
  return upgradePlans(state, me, budget, mayClaim, worth)[0] ?? NOTHING;
}

/**
 * What the meeple on a Mine's upgrade point adds at the round end: the best plan with its
 * `fromPoint` more upgrades and the right to claim, over the best one with only 1 upgrade per Mine.
 */
export function upgradePointWorth(state: GameState, me: PlayerId, fromPoint: number, worth: ModulesWorth): number {
  const mines = state.mineCount;
  return bestUpgradePlan(state, me, mines + fromPoint, true, worth).gain - bestUpgradePlan(state, me, mines, false, worth).gain;
}

/** The plans for what `me` has left at the round end now. */
export function roundEndPlans(state: GameState, me: PlayerId, worth: ModulesWorth): UpgradePlan[] {
  return upgradePlans(state, me, state.players[me]!.freeUpgradesRemaining, mayStillClaim(state, me), worth);
}

/**
 * The next move of `plan` among the listed moves `acts`: its claim as soon as its Control Module is
 * free, else its next upgrade. Null when none of its steps can be made now (a claim that waits for an
 * earlier player while nothing else is left to do).
 */
export function nextOfPlan(plan: UpgradePlan, acts: readonly Action[]): Action | null {
  const listed = (s: PlanStep): Action | undefined => acts.find(a => s.from === null
    ? a.type === 'CLAIM_BUILDING' && a.pieceId === s.pieceId && a.controlModule === s.module
    : a.type === 'UPGRADE_BUILDING' && a.pieceId === s.pieceId && a.oldModule === s.from && a.newModule === s.module);
  for (const s of [...plan.steps].sort((x, y) => Number(y.from === null) - Number(x.from === null))) {
    const a = listed(s);
    if (a) return a;
  }
  return null;
}
