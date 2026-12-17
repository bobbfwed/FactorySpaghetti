// How the bots follow the rules that depend on the number of players (RULES_CHANGES.md #66): the
// Tesseracts to win (config tesseractsToWin: 4, and 3 with 5 or 6 players) and the Bonus Tesseracts
// not used (config bonusInPlay: no Belt Weaver with 5 or 6 players). Not rules themselves: the
// engine decides who wins and who holds a bonus; this only keeps the bots' judgement in line.

import { BONUS_KINDS, bonusInPlay, tesseractsToWin } from '../engine/config';
import { tesseractCount } from '../engine/rules/scoring';
import type { GameState, PlayerId } from '../engine/state';

/**
 * The Tesseracts to win the bots' numbers were tuned for (not a rule: the rule is tesseractsToWin).
 * With fewer to win the bots count the Tesseracts a player holds as that many nearer the goal
 * (tessNearness), so their urgency matches the target.
 */
export const TUNED_TARGET = 4;

/** A player's Tesseracts (bonus cards included) as nearness to the win on the bots' tuned scale. */
export function tessNearness(state: GameState, id: PlayerId): number {
  return tesseractCount(state, id) + (TUNED_TARGET - tesseractsToWin(state.playerCount));
}

type BonusWeights = { readonly investor: number; readonly beltWeaver: number; readonly factoryEmpire: number };

const cache = new WeakMap<object, Map<number, object>>();

/**
 * The style with the weight of every Bonus Tesseract not used at this player count set to 0, so a
 * bot neither chases nor defends it (weight 0 switches off the Investor climb and lock, the Belt
 * Weaver chain building and the Factory Empire term). The same object when every bonus is used.
 */
export function withBonusesInPlay<S extends { readonly bonusWeight: BonusWeights }>(style: S, playerCount: number): S {
  if (BONUS_KINDS.every(k => bonusInPlay(playerCount, k))) return style;
  let m = cache.get(style);
  if (!m) { m = new Map(); cache.set(style, m); }
  let s = m.get(playerCount) as S | undefined;
  if (!s) {
    const w = style.bonusWeight;
    s = {
      ...style,
      bonusWeight: {
        investor: bonusInPlay(playerCount, 'investor') ? w.investor : 0,
        beltWeaver: bonusInPlay(playerCount, 'beltWeaver') ? w.beltWeaver : 0,
        factoryEmpire: bonusInPlay(playerCount, 'factoryEmpire') ? w.factoryEmpire : 0,
      },
    };
    m.set(playerCount, s);
  }
  return s;
}
