// The upgrades of the round end as one amount (RULES_CHANGES.md #74, rules v0.72; config
// ROUND_END_UPGRADES.oneBucket). Pure; the one place that says what a player gets, whether they may
// still claim, and what a claim is paid from.
//
// One bucket: every player gets 1 upgrade per Mine in play, and a meeple on a Mine's upgrade point
// adds that Mine's 2, 3 or 4. The whole amount is `freeUpgradesRemaining`; it pays for upgrades of
// any of the player's buildings, in any order, and for one claim when the meeple stood on an upgrade
// point. The fields of the older rules keep a fixed meaning, so saves and links keep their layout:
//   • `freeActionCredits` stays 0 and `freeUpgradePieceId` stays null;
//   • `freeClaimUsed` is true from the start of the round end for a player who may not claim this
//     round, and becomes true with the claim.
// Off (rules v0.71): two amounts. `freeUpgradesRemaining` (1 per Mine, all for one building,
// `freeUpgradePieceId`, never a claim) and `freeActionCredits` (the Mine's 2, 3 or 4: upgrades of any
// building, and one claim).

import type { GameState, Player, PlayerId } from '../state';
import { ROUND_END_UPGRADES } from '../config';

/** Whether the player's meeple stands on a Mine's upgrade point (slot 1). */
export function onUpgradePoint(player: Pick<Player, 'meepleOnPieceId' | 'meepleSlotIndex'>): boolean {
  return player.meepleOnPieceId !== null && player.meepleSlotIndex === 1;
}

type UpgradeFields = Pick<Player, 'freeUpgradesRemaining' | 'freeUpgradePieceId' | 'freeActionCredits' | 'freeClaimUsed'>;

/** The upgrades `player` starts the round end with: 1 per Mine in play, plus `fromPoint` from their Mine's upgrade point (0 without one). */
export function startingUpgrades(player: Player, mineCount: number, fromPoint: number): UpgradeFields {
  if (!ROUND_END_UPGRADES.oneBucket) {
    return { freeUpgradesRemaining: mineCount, freeUpgradePieceId: null, freeActionCredits: player.freeActionCredits + fromPoint, freeClaimUsed: player.freeClaimUsed };
  }
  return { freeUpgradesRemaining: mineCount + fromPoint, freeUpgradePieceId: null, freeActionCredits: 0, freeClaimUsed: fromPoint <= 0 };
}

/** The upgrades a round-end claim of `player` may be paid from. */
export function claimBudget(player: Player): number {
  return ROUND_END_UPGRADES.oneBucket ? player.freeUpgradesRemaining : player.freeActionCredits;
}

/**
 * Whether `playerId` may still claim a building this round end: their meeple stood on a Mine's upgrade
 * point, they have not claimed yet, and they have upgrades left to pay with. Does not say that a
 * Control Module or building fits (legalActions), nor that the claim need not wait for an earlier
 * player (claimWaitsFor). False outside the round end.
 */
export function mayStillClaim(state: Pick<GameState, 'players'>, playerId: PlayerId): boolean {
  const p = state.players[playerId];
  return !!p && !p.freeClaimUsed && claimBudget(p) > 0;
}

/**
 * A round end begun under the two amounts of the older rules, as one bucket (for a save, link or
 * starting position from rules v0.71 or older): each player's bucket is the sum of what is left of
 * both, and they may claim if Mine credits were left and the claim was not used. The same object
 * comes back when there is nothing to convert.
 *
 * A one-bucket state never shows any of the three signs of the older rules looked for here. The one
 * older position without a sign (every player on an upgrade point, all Mine credits spent, no
 * end-of-round upgrade used yet) reads as it is: those who have not claimed may still claim, as the new
 * rule would have let them.
 */
export function inOneBucket(state: GameState): GameState {
  if (!ROUND_END_UPGRADES.oneBucket || state.phase !== 'roundEnd') return state;
  const older = state.players.some(p =>
    p.freeActionCredits > 0 || p.freeUpgradePieceId !== null || (!p.freeClaimUsed && !onUpgradePoint(p)));
  if (!older) return state;
  return {
    ...state,
    players: state.players.map(p => ({
      ...p,
      freeUpgradesRemaining: p.freeUpgradesRemaining + p.freeActionCredits,
      freeUpgradePieceId: null,
      freeActionCredits: 0,
      freeClaimUsed: p.freeClaimUsed || p.freeActionCredits <= 0,
    })),
  };
}
