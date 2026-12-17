// The three Bonus Tesseracts in the interface's words: names, first letters, what earns each one
// (with the thresholds from the engine's config), who holds each, and where every player stands.
// Plain data and pure functions of the engine state, so the pip rows, the labels under the
// player chips, the desktop strip and the fanfare all say the same thing. Nothing here decides a
// rule: who holds a bonus is read from the state (the engine's recomputeBonuses wrote it), and the
// standings use the engine's own measures (longestBeltChain, buildingOwner, the claims on the board).

import { BONUS_THRESHOLDS, PLAYER_COUNTS, bonusInPlay, bonusesEnabled, tesseractsToWin } from '../../engine/config';
import { longestBeltChain } from '../../engine/rules/beltWeaver';
import { buildingOwner } from '../../engine/rules/ownership';
import { tesseractCount } from '../../engine/rules/scoring';
import type { GameState, PlayerId } from '../../engine/state';

export type BonusKey = 'investor' | 'beltWeaver' | 'factoryEmpire';

/** The order the bonuses are always listed in (pip rows, labels, the strip). */
export const BONUS_KEYS: readonly BonusKey[] = ['investor', 'beltWeaver', 'factoryEmpire'];
export const BONUS_NAME: Record<BonusKey, string> = { investor: 'The Investor', beltWeaver: 'Belt Weaver', factoryEmpire: 'Factory Empire' };
/** The first letter, shown on the small card tag under a bonus pip and on crowded phone labels. */
export const BONUS_LETTER: Record<BonusKey, string> = { investor: 'I', beltWeaver: 'B', factoryEmpire: 'F' };

/** Whether a bonus can be held in this game (Belt Weaver is not used with 5 or 6 players, RULES_CHANGES.md #66). */
export function bonusUsed(g: Pick<GameState, 'playerCount'>, k: BonusKey): boolean {
  return bonusInPlay(g.playerCount, k);
}

/** "5 or 6": the player counts a bonus is not used with (from the engine's config), or null when it is always used. */
export function notUsedCounts(k: BonusKey): string | null {
  const counts = PLAYER_COUNTS.filter(n => !bonusInPlay(n, k)).map(String);
  if (counts.length === 0) return null;
  return counts.length === 1 ? counts[0]! : `${counts.slice(0, -1).join(', ')} or ${counts[counts.length - 1]}`;
}

/** "Not used with 5 or 6 players", for a bonus that is not used in some games. */
export function notUsedWords(k: BonusKey): string {
  return `Not used with ${notUsedCounts(k) ?? 'any number of'} players`;
}

/** What earns each bonus, in a sentence or two (also the bonus cheat sheet's words). */
export function bonusEarns(k: BonusKey): string {
  switch (k) {
    case 'investor': return `Highest Control Module on a claimed building, at least ${BONUS_THRESHOLDS.investor}.`;
    case 'beltWeaver': return `Longest unbroken chain of your belts, at least ${BONUS_THRESHOLDS.beltWeaver}. It runs from a Mine or the output of a building you have claimed to the input of a building you have claimed that can take that material, and on from that building's output. Belts that do not reach such an input yet do not count, nor do belts into or out of a teleported input or output.`;
    case 'factoryEmpire': return `Most buildings claimed (several claims on one count once), at least ${BONUS_THRESHOLDS.factoryEmpire}.`;
  }
}

/** What each bonus measures, for the standings: "Highest Control Module", and the value in words. */
export const BONUS_MEASURE: Record<BonusKey, { title: string; value: (n: number) => string }> = {
  investor: { title: 'Highest Control Module', value: n => (n > 0 ? String(n) : 'none') },
  beltWeaver: { title: 'Longest belt chain', value: n => `${n} ${n === 1 ? 'belt' : 'belts'}` },
  factoryEmpire: { title: 'Buildings claimed', value: n => String(n) },
};

/** The bonuses a player holds now, in the fixed order (none when bonuses are switched off). */
export function heldBonuses(g: GameState, player: number): BonusKey[] {
  const p = g.players[player];
  if (!p || !bonusesEnabled) return [];
  return BONUS_KEYS.filter(k => p.bonusTesseracts[k]);
}

/** Who holds a bonus now, or null. */
export function bonusHolder(g: GameState, k: BonusKey): number | null {
  if (!bonusesEnabled) return null;
  return g.players.find(p => p.bonusTesseracts[k])?.id ?? null;
}

/** A player's Tesseracts toward winning: the real ones (made), then the bonus ones. */
export interface TessTally {
  /** Real Tesseracts in the player's materials. */
  readonly real: number;
  /** Bonus Tesseracts held, in the fixed order. */
  readonly bonuses: readonly BonusKey[];
  /** Everything that counts toward winning (the engine's tesseractCount). */
  readonly total: number;
  /** The Tesseracts to win this game (4, or 3 with 5 or 6 players). */
  readonly toWin: number;
}

export function tessTally(g: GameState, player: number): TessTally {
  const p = g.players[player];
  const toWin = tesseractsToWin(g.playerCount);
  if (!p) return { real: 0, bonuses: [], total: 0, toWin };
  return { real: p.inventory.tesseract, bonuses: heldBonuses(g, player), total: tesseractCount(g, player as PlayerId), toWin };
}

/** "Tesseracts: 3 of 4, 1 made, 2 bonus (The Investor, Factory Empire)"; "Tesseracts: 1 of 3" with no bonus. */
export function tallyLabel(t: Pick<TessTally, 'real' | 'bonuses' | 'toWin'>, label = 'Tesseracts'): string {
  const total = t.real + t.bonuses.length;
  const head = `${label}: ${total} of ${t.toWin}`;
  if (t.bonuses.length === 0) return head;
  return `${head}, ${t.real} made, ${t.bonuses.length} bonus (${t.bonuses.map(k => BONUS_NAME[k]).join(', ')})`;
}

/** One player's measure for one bonus. */
export interface Standing { readonly player: number; readonly value: number; readonly holds: boolean }

/**
 * Where every player stands for a bonus, highest first (ties in seat order): the highest Control
 * Module on the board, the longest belt chain, or the number of buildings claimed. The same
 * measures the engine compares when it moves a bonus (src/engine/rules/scoring.ts).
 */
export function bonusStandings(g: GameState, k: BonusKey): Standing[] {
  const holder = bonusHolder(g, k);
  const value = (id: number): number => {
    switch (k) {
      case 'investor': {
        let best = 0;
        for (const piece of g.board) for (const c of piece.claims) if (c.ownerId === id && c.controlModule > best) best = c.controlModule;
        return best;
      }
      case 'beltWeaver':
        return g.belts.some(b => b.ownerId === id) ? longestBeltChain(g, id as PlayerId) : 0;
      case 'factoryEmpire':
        return g.board.filter(piece => piece.type !== 'mine' && piece.type !== 'blank' && buildingOwner(piece) === id).length;
    }
  };
  return g.players
    .map(p => ({ player: p.id as number, value: value(p.id), holds: p.id === holder }))
    .sort((a, b) => b.value - a.value || a.player - b.player);
}

/** The threshold a player must reach to hold the bonus at all. */
export function bonusThreshold(k: BonusKey): number {
  return BONUS_THRESHOLDS[k];
}
