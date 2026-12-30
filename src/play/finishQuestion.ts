// The question before finishing the end of a round (owner's request for 0.2.02): one source for the
// play controller (the table screen) and the text view. Finishing gives up the upgrades left and the
// claim a meeple on a Mine's upgrade point allows (#74), also one that still waits for an earlier
// player: ask once, naming both when both could be used. The answer that finishes keeps the choice
// of the button pressed (the free Leverage card, or Ore instead, #68).

import type { Action } from '../engine/actions';
import { sameMove } from '../engine/actions';
import { freeCardComing, oreChoiceFor } from '../engine/rules/cardDeal';
import type { GameState, Player, PlayerId } from '../engine/state';
import { claimListed, claimWaitingFor, roundEndFacts } from './roundEnd';
import { W } from './words';

/** The question and its two answers: `yes` finishes (the risky one), `no` goes back. */
export interface FinishQuestion {
  title: string;
  yes: string;
  yesDetail: string;
  no: string;
  noDetail: string;
}

/**
 * My upgrades of this round end, when the engine lists at least one upgrade I could make with them
 * now; 0 when none is left or no Control Module of mine can be upgraded.
 */
export function upgradesUsable(player: Player, legal: readonly Action[]): number {
  return legal.some(a => a.type === 'UPGRADE_BUILDING' && a.freeCredits !== undefined) ? player.freeUpgradesRemaining : 0;
}

/**
 * The question to ask before `take` (a round-end Done the engine lists for me) is sent, or null to
 * send it at once: nothing would be given up, it is not a round-end Done, or it is no longer listed.
 * `nameOf`: the players' names, for whom a claim waits for.
 */
export function finishQuestion(g: GameState, me: PlayerId, legal: readonly Action[], take: Action, nameOf: (id: PlayerId) => string): FinishQuestion | null {
  if (g.phase !== 'roundEnd' || take.type !== 'END_ACTIONS' || !legal.some(a => sameMove(a, take))) return null;
  const player = g.players[me];
  if (!player) return null;
  const waitsFor = claimWaitingFor(g, me);
  const waits = waitsFor === null ? null : nameOf(waitsFor);
  const claim = waitsFor !== null || claimListed(legal);
  const upLeft = upgradesUsable(player, legal);
  if (!claim && upLeft === 0) return null;
  const together = roundEndFacts(g, me) !== null;
  // The big button names the card only when finishing leads to one; the Ore is offered beside it.
  const oreEnd = legal.some(a => a.type === 'END_ACTIONS' && a.take === 'ore');
  const ore = oreEnd ? oreChoiceFor(g, me) : 0;
  const card = oreEnd && freeCardComing(g);
  const takes = take.take === 'ore' ? W.finishTakesOre(ore) : card ? W.finishTakesCard : null;
  const ends = `${W.finishEnds(together)}${takes ? `: ${takes}` : ''}`;
  if (upLeft === 0) {
    return {
      title: W.finishAskTitle(player.freeUpgradesRemaining, waits), yes: W.finishAskYes, yesDetail: ends,
      no: W.finishAskNo(waits !== null), noDetail: waits !== null ? W.finishAskNoDetail : W.finishBackDetail,
    };
  }
  if (claim) return { title: W.finishBothTitle(upLeft, waits), yes: W.finishBothYes, yesDetail: ends, no: W.finishBothNo, noDetail: W.finishBackDetail };
  return { title: W.finishUpgradesTitle(upLeft), yes: W.finishUpgradesYes, yesDetail: ends, no: W.finishUpgradesNo, noDetail: W.finishBackDetail };
}
