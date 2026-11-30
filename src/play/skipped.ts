// A Control Module of mine on a building that can no longer be rolled (below the number of Mines
// in play): whether it can be upgraded right now, and if not, why, in one plain sentence. Every
// fact comes from the engine: the listed upgrades (legalActions), the tray, the free upgrades and
// the building they are tied to, the Mine credits, the Production Increase budget, the Mine count.

import type { Action, UpgradeBuildingAction } from '../engine/actions';
import type { BoardPiece, GameState, PlayerId } from '../engine/state';
import { CONTROL_MODULE_MAX } from '../engine/config';
import { moduleBelowFloor } from '../engine/rules/modules';
import { W, pieceName } from './words';

const ofUpgrades = (legal: readonly Action[]): UpgradeBuildingAction[] =>
  legal.filter((a): a is UpgradeBuildingAction => a.type === 'UPGRADE_BUILDING');

/** My modules on this building that cannot be rolled, lowest first. */
export function skippedOn(g: GameState, me: PlayerId, piece: BoardPiece): number[] {
  return piece.claims.filter(c => c.ownerId === me).map(c => c.controlModule)
    .filter(m => moduleBelowFloor(m, g.mineCount)).sort((x, y) => x - y);
}

/** The menu entry that upgrades with this currency (controller.ts menuItems). */
function entryLabel(a: UpgradeBuildingAction): string {
  if (a.fromProductionIncrease) return W.menuUpgrade;
  if (a.fromMineCredit) return W.menuUpgradeMineCredit;
  return W.menuUpgradeEndOfRound;
}

/** The listed upgrades of a skipped module of mine on this building, in the menu's order (Production Increase, free upgrades, Mine credits). */
export function skippedUpgrades(g: GameState, me: PlayerId, piece: BoardPiece, legal: readonly Action[]): UpgradeBuildingAction[] {
  const skipped = new Set(skippedOn(g, me, piece));
  const rank = (a: UpgradeBuildingAction): number => (a.fromProductionIncrease ? 0 : a.fromMineCredit ? 2 : 1);
  return ofUpgrades(legal).filter(a => a.pieceId === piece.id && skipped.has(a.oldModule)).sort((x, y) => rank(x) - rank(y));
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
  const now = skippedUpgrades(g, me, piece, legal)[0];
  if (now) return `${head} ${W.skippedUpgradeNow(entryLabel(now), many)}`;
  if (!canAct) return `${head} ${W.skippedUpgradeLater(many)}`;
  return `${head} ${whyNoUpgrade(g, me, piece, skipped[0]!, legal)}`;
}

/** Why the module `m` on this building cannot be upgraded now (nothing lists an upgrade of it). */
export function whyNoUpgrade(g: GameState, me: PlayerId, piece: BoardPiece, m: number, legal: readonly Action[]): string {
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
  const outOfReach = (source: 'free' | 'credits' | 'pi', n: number): string | null => {
    const r = reach(n);
    if (r.nums.some(k => tray.has(k))) return null;
    const here = piece.claims.some(c => c.ownerId === me && r.nums.includes(c.controlModule));
    return W.skippedOutOfReach(source, n, r.max, r.nums, here, g.mineCount);
  };
  if (g.phase === 'roundEnd') {
    if (p.freeUpgradesRemaining > 0) {
      if (p.freeUpgradePieceId !== null && p.freeUpgradePieceId !== piece.id) {
        const tied = g.board.find(b => b.id === p.freeUpgradePieceId);
        return W.skippedFreeTied(tied ? pieceName(tied.type) : pieceName(piece.type));
      }
      const why = outOfReach('free', p.freeUpgradesRemaining);
      if (why) {
        // A Mine-credit upgrade of one of those modules (on another building) would put it back in
        // the tray, in reach of the free upgrades: say so only when the engine lists one.
        const nums = new Set(reach(p.freeUpgradesRemaining).nums);
        const back = ofUpgrades(legal).find(a => a.fromMineCredit && a.pieceId !== piece.id && nums.has(a.oldModule));
        const where = back ? g.board.find(b => b.id === back.pieceId) : undefined;
        return back && where ? `${why} ${W.skippedCreditFirst(back.oldModule, pieceName(where.type))}` : why;
      }
    }
    if (p.freeActionCredits > 0) {
      const why = outOfReach('credits', p.freeActionCredits);
      if (why) return why;
    }
    if (p.freeUpgradesRemaining <= 0) return p.freeActionCredits > 0 ? W.skippedUpgradeLater(false) : W.skippedFreeUsed;
    return W.skippedUpgradeLater(false);
  }
  if (g.productionIncreaseBudget > 0) {
    const why = outOfReach('pi', g.productionIncreaseBudget);
    if (why) return why;
  }
  return W.skippedNoSource;
}
