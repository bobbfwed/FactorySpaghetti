// M6: Scoring, bonus-Tesseract computation, victory checks, and tiebreaks.
// All functions are pure: never mutate state.

import type { BonusMeasures, GameState, Player, PlayerId } from '../state';
import {
  MATERIAL_VALUES,
  BONUS_THRESHOLDS,
  ROUND_END_PROCEDURE,
  bonusInPlay,
  bonusesEnabled,
  tesseractsToWin,
} from '../config';
import { longestBeltChain } from './beltWeaver';
import { piecesExhausted } from './pieces';
import { buildingOwner } from './ownership';

// ── Per-player resource points ────────────────────────────────────────────────

// Total inventory value for a player (does NOT include bonus Tesseracts).
export function resourcePoints(player: Player): number {
  const inv = player.inventory;
  return (
    inv.ore       * MATERIAL_VALUES.ore +
    inv.plate     * MATERIAL_VALUES.plate +
    inv.sphere    * MATERIAL_VALUES.sphere +
    inv.tesseract * MATERIAL_VALUES.tesseract
  );
}

// Total Tesseracts counting toward victory (inventory + face-up bonuses if enabled). A Bonus
// Tesseract not used at this player count (config bonusInPlay, #66) never counts.
export function tesseractCount(state: GameState, playerId: PlayerId): number {
  const player = state.players[playerId];
  if (!player) return 0;
  const base = player.inventory.tesseract;
  if (!bonusesEnabled) return base;
  const b = player.bonusTesseracts;
  const pc = state.playerCount;
  return base
    + (b.investor && bonusInPlay(pc, 'investor') ? 1 : 0)
    + (b.beltWeaver && bonusInPlay(pc, 'beltWeaver') ? 1 : 0)
    + (b.factoryEmpire && bonusInPlay(pc, 'factoryEmpire') ? 1 : 0);
}

// ── Bonus-Tesseract holder computation ───────────────────────────────────────
// "It moves the instant someone surpasses the holder." On a tie the current
// holder keeps it; if no holder, the lowest-indexed player gets it.

function keepOrLowest(candidates: PlayerId[], currentHolders: PlayerId[]): PlayerId | null {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0]!;
  for (const h of currentHolders) {
    if (candidates.includes(h)) return h;
  }
  return candidates.slice().sort((a, b) => a - b)[0]!;
}

// A player's three Bonus Tesseract measures on the board as it is:
//   investor — the highest Control Module they have in play (0 with none);
//   empire   — the distinct buildings they own (multi-claims on one building count once, and a
//              building has one owner, #57);
//   chain    — their longest belt chain (RULES_CHANGES.md #60, beltWeaver.longestBeltChain); 0 while
//              they have fewer belts on the board than the Belt Weaver threshold (a chain cannot be
//              longer than that, so the traversal is skipped; recomputeBonuses runs after every move).
// Each depends only on the player's own claims and belts. During a round end they only rise.
export function bonusMeasures(state: GameState, playerId: PlayerId): BonusMeasures {
  let investor = 0;
  let empire = 0;
  for (const piece of state.board) {
    for (const claim of piece.claims) {
      if (claim.ownerId === playerId && claim.controlModule > investor) investor = claim.controlModule;
    }
    if (piece.type !== 'mine' && piece.type !== 'blank' && buildingOwner(piece) === playerId) empire++;
  }
  const placed = state.belts.reduce((n, b) => (b.ownerId === playerId ? n + 1 : n), 0);
  const chain = placed >= BONUS_THRESHOLDS.beltWeaver ? longestBeltChain(state, playerId) : 0;
  return { investor, empire, chain };
}

// Whether `playerId`'s measures count as they are now. In a round end taken together (#61) the
// measures of a player after the pointer (GameState.roundEnd) count as they were at the start of the
// round end (roundEnd.base) until the pointer reaches them, so what they did in parallel counts only
// in turn order. Everywhere else, and with the procedure off, every player's measures count live.
function countsLive(state: GameState, playerId: PlayerId): boolean {
  if (!state.roundEnd || state.phase !== 'roundEnd' || !ROUND_END_PROCEDURE.together) return true;
  const pos = state.turnOrder.indexOf(playerId);
  return pos < 0 || pos <= state.activePlayerIndex || state.roundEnd.base[playerId] === undefined;
}

// The measures the bonuses are worked out with: live, or the round end's base for a player whose
// round-end moves do not count yet (countsLive).
export function countedMeasures(state: GameState, playerId: PlayerId): BonusMeasures {
  return countsLive(state, playerId) ? bonusMeasures(state, playerId) : state.roundEnd!.base[playerId]!;
}

// The holder of one bonus: the player with the highest measure, when that is at least the threshold
// (and above 0); on a tie the current holder keeps it, else the lowest-indexed player of the tie.
// "Above 0" is what the per-bonus code before #61 did too, also for a threshold of 0: The Investor
// and Factory Empire counted only players with a claim or a building (a measure of at least 1), and
// Belt Weaver only a chain above 0, so a best of 0 had no candidate and no holder. Checked against
// that code in scoring.test.ts (thresholds 0 and the defaults).
function holderOf(
  values: ReadonlyArray<readonly [PlayerId, number]>,
  threshold: number,
  current: PlayerId[],
): PlayerId | null {
  let best = 0;
  for (const [, v] of values) if (v > best) best = v;
  if (best <= 0 || best < threshold) return null;
  return keepOrLowest(values.filter(([, v]) => v === best).map(([id]) => id), current);
}

// Update every player's bonusTesseracts flags to reflect the current board: The Investor (highest
// Control Module in play), Factory Empire (most buildings), Belt Weaver (longest belt chain), each
// from the players' counted measures (countedMeasures). A Bonus Tesseract not used at this player
// count (config bonusInPlay: Belt Weaver with 5 or 6 players, #66) has no holder.
export function recomputeBonuses(state: GameState): GameState {
  if (!bonusesEnabled) return state;

  const measures = state.players.map(p => [p.id, countedMeasures(state, p.id)] as const);
  const holders = (key: keyof BonusMeasures, flag: keyof Player['bonusTesseracts'], threshold: number): PlayerId | null =>
    holderOf(measures.map(([id, m]) => [id, m[key]] as const), threshold, state.players.filter(p => p.bonusTesseracts[flag]).map(p => p.id));

  const pc = state.playerCount;
  const investorId      = bonusInPlay(pc, 'investor') ? holders('investor', 'investor', BONUS_THRESHOLDS.investor) : null;
  const beltWeaverId    = bonusInPlay(pc, 'beltWeaver') ? holders('chain', 'beltWeaver', BONUS_THRESHOLDS.beltWeaver) : null;
  const factoryEmpireId = bonusInPlay(pc, 'factoryEmpire') ? holders('empire', 'factoryEmpire', BONUS_THRESHOLDS.factoryEmpire) : null;

  const newPlayers = state.players.map(p => ({
    ...p,
    bonusTesseracts: {
      investor:      p.id === investorId,
      beltWeaver:    p.id === beltWeaverId,
      factoryEmpire: p.id === factoryEmpireId,
    },
  }));

  return { ...state, players: newPlayers };
}

// ── Tiebreak ladder ───────────────────────────────────────────────────────────
// Used for board-exhaustion endings.
// Criteria (descending priority):
//   1. Most resource points (inventory value)
//   2. Most Tesseracts (incl. face-up bonuses)
//   3. Most Spheres in inventory
//   4. Most Plates in inventory
//   5. Most Ore in inventory
//   6. Earliest position in turnOrder (lower turnOrder index = better)
//   Remaining ties → shared win (tiedWinners has > 1 entry).

function tiebreakWinners(state: GameState): ReadonlyArray<PlayerId> {
  let contenders: PlayerId[] = state.players.map(p => p.id);

  type Criterion = (pid: PlayerId) => number;
  const criteria: Criterion[] = [
    (pid): number => resourcePoints(state.players[pid]!),
    (pid): number => tesseractCount(state, pid),
    (pid): number => state.players[pid]!.inventory.sphere,
    (pid): number => state.players[pid]!.inventory.plate,
    (pid): number => state.players[pid]!.inventory.ore,
    // Negate index so that an earlier position (lower index) scores higher.
    (pid): number => -(state.turnOrder.indexOf(pid)),
  ];

  for (const crit of criteria) {
    if (contenders.length <= 1) break;
    const best = Math.max(...contenders.map(crit));
    contenders = contenders.filter(pid => crit(pid) === best);
  }

  return contenders;
}

// ── Victory check: the Tesseracts to win ──────────────────────────────────────

// Check whether the CURRENT active player has won by holding the Tesseracts to win (config
// tesseractsToWin: 4, and 3 with 5 or 6 players, #66).
// Must be called with bonuses already recomputed. Exported for the round end taken together
// (rules/roundEndTogether.ts), where the active player is the pointer.
export function checkTesseractVictory(state: GameState): GameState {
  const activeId = state.turnOrder[state.activePlayerIndex];
  if (activeId === undefined) return state;
  if (tesseractCount(state, activeId) < tesseractsToWin(state.playerCount)) return state;

  return {
    ...state,
    gameOver: true,
    gameOverReason: 'tesseracts',
    winner: activeId,
    tiedWinners: [],
  };
}

// ── Victory check: board exhaustion ──────────────────────────────────────────

// Check whether every board piece has been played (all stacks empty, no Mine waiting) and, if
// so, end the game on points + tiebreak. Called only when a round is complete — every player's
// turn and the round-end turns played — so the round in which the pieces ran out is finished
// first, as the rulebook says (RULES_CHANGES.md #44). The turn order of the tiebreak is the one
// the round-end turns just used.
function checkBoardExhaustion(state: GameState): GameState {
  if (!piecesExhausted(state)) return state;

  const winners = tiebreakWinners(state);
  return {
    ...state,
    gameOver: true,
    gameOverReason: 'boardExhausted',
    winner:      winners.length === 1 ? winners[0]! : null,
    tiedWinners: winners.length > 1  ? winners      : [],
  };
}

// ── Public hooks for the reducer ──────────────────────────────────────────────

// Called after every non-END_TURN action.
// Recomputes bonuses then checks if the active player holds the Tesseracts to win.
export function postActionChecks(state: GameState): GameState {
  if (state.gameOver) return state;
  const s = recomputeBonuses(state);
  return checkTesseractVictory(s);
}

// Called only when a complete round finishes (the last round-end turn ended).
// Recomputes bonuses then checks board-exhaustion end condition.
export function postRoundChecks(state: GameState): GameState {
  if (state.gameOver) return state;
  const s = recomputeBonuses(state);
  return checkBoardExhaustion(s);
}
