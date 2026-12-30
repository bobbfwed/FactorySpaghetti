// A Control Module of mine on a building that can no longer be rolled (below the number of Mines
// in play): whether it can be upgraded right now, and if not, why, in one plain sentence. Every
// fact comes from the engine: the listed upgrades (legalActions), the tray, the upgrades of the round
// end (one amount for all buildings, #74), the Production Increase budget, the Mine count.

import type { Action, UpgradeBuildingAction } from '../engine/actions';
import type { BoardPiece, GameState, PlayerId } from '../engine/state';
import { CONTROL_MODULE_MAX } from '../engine/config';
import { moduleBelowFloor } from '../engine/rules/modules';
import { W } from './words';

const ofUpgrades = (legal: readonly Action[]): UpgradeBuildingAction[] =>
  legal.filter((a): a is UpgradeBuildingAction => a.type === 'UPGRADE_BUILDING');

/** My modules on this building that cannot be rolled, lowest first. */
export function skippedOn(g: GameState, me: PlayerId, piece: BoardPiece): number[] {
  return piece.claims.filter(c => c.ownerId === me).map(c => c.controlModule)
    .filter(m => moduleBelowFloor(m, g.mineCount)).sort((x, y) => x - y);
}

/** The listed upgrades of a skipped module of mine on this building. */
export function skippedUpgrades(g: GameState, me: PlayerId, piece: BoardPiece, legal: readonly Action[]): UpgradeBuildingAction[] {
  const skipped = new Set(skippedOn(g, me, piece));
  return ofUpgrades(legal).filter(a => a.pieceId === piece.id && skipped.has(a.oldModule));
}

/**
 * The line for my building that holds a module that cannot be rolled, or null when it holds none.
 * `canAct`: the player may make moves now (their turn, or their round-end steps); on another
 * player's turn only what would make it run again is said.
 */
export function skippedNote(g: GameState, me: PlayerId, piece: BoardPiece, legal: readonly Action[], canAct: boolean): string | null {
  const skipped = skippedOn(g, me, piece);
  if (skipped.length === 0) return null;
  const head = W.moduleSkippedHead(skipped, g.mineCount);
  const many = skipped.length > 1;
  if (skippedUpgrades(g, me, piece, legal).length > 0) return `${head} ${W.skippedUpgradeNow(W.menuUpgrade, many)}`;
  if (!canAct) return `${head} ${W.skippedUpgradeLater(many)}`;
  return `${head} ${whyNoUpgrade(g, me, piece, skipped[0]!)}`;
}

/** Why the module `m` on this building cannot be upgraded now (nothing lists an upgrade of it). */
export function whyNoUpgrade(g: GameState, me: PlayerId, piece: BoardPiece, m: number): string {
  const p = g.players[me];
  if (!p) return W.skippedNoSource;
  const tray = new Set(p.controlModules);
  const reach = (n: number): { max: number; nums: number[] } => {
    const max = Math.min(m + n, CONTROL_MODULE_MAX);
    const nums: number[] = [];
    for (let k = m + 1; k <= max; k++) if (!moduleBelowFloor(k, g.mineCount)) nums.push(k);
    return { max, nums };
  };
  // The numbers in reach are all out of the tray (else an upgrade would be listed): say so.
  const outOfReach = (source: 'round' | 'pi', n: number): string | null => {
    const r = reach(n);
    if (r.nums.some(k => tray.has(k))) return null;
    const here = piece.claims.some(c => c.ownerId === me && r.nums.includes(c.controlModule));
    return W.skippedOutOfReach(source, n, r.max, r.nums, here, g.mineCount);
  };
  if (g.phase === 'roundEnd') {
    if (p.freeUpgradesRemaining <= 0) return W.skippedUsed;
    return outOfReach('round', p.freeUpgradesRemaining) ?? W.skippedUpgradeLater(false);
  }
  if (g.productionIncreaseBudget > 0) {
    const why = outOfReach('pi', g.productionIncreaseBudget);
    if (why) return why;
  }
  return W.skippedNoSource;
}
