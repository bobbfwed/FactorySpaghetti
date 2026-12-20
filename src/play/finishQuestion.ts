// The question before finishing the end of a round (owner's request for 0.2.02): one source for the
// play controller (the table screen) and the text view. Finishing while the free claim still waits
// for an earlier player gives the claim up, and finishing with free upgrades left that the engine
// lets me use now gives them up: ask once, naming both when both apply. The answer that finishes
// keeps the choice of the button pressed (the free Leverage card, or Ore instead, #68).

import type { Action, UpgradeBuildingAction } from '../engine/actions';
import { sameMove } from '../engine/actions';
import { freeCardComing, oreChoiceFor } from '../engine/rules/cardDeal';
import type { GameState, Player, PlayerId } from '../engine/state';
import { claimWaitingFor, roundEndFacts } from './roundEnd';
import { W } from './words';

/** The question and its two answers: `yes` finishes (the risky one), `no` goes back. */
export interface FinishQuestion {
  title: string;
  yes: string;
  yesDetail: string;
  no: string;
  noDetail: string;
}

/** An upgrade paid with the free upgrades of the round end (not a Production Increase, not a Mine credit). */
function isFreeUpgrade(a: Action): a is UpgradeBuildingAction {
  return a.type === 'UPGRADE_BUILDING' && !a.fromProductionIncrease && !a.fromMineCredit && a.freeCredits !== undefined;
}

/**
 * My free upgrades of this round end, when the engine lists at least one upgrade I could make with
 * them now; 0 when none is left or there is nothing to spend them on.
 */
export function freeUpgradesUsable(player: Player, legal: readonly Action[]): number {
  if (player.freeUpgradesRemaining <= 0) return 0;
  return legal.some(isFreeUpgrade) ? player.freeUpgradesRemaining : 0;
}

/**
 * The question to ask before `take` (a round-end Done the engine lists for me) is sent, or null to
 * send it at once: nothing would be given up, it is not a round-end Done, or it is no longer listed.
 */
export function finishQuestion(g: GameState, me: PlayerId, legal: readonly Action[], take: Action): FinishQuestion | null {
  if (g.phase !== 'roundEnd' || take.type !== 'END_ACTIONS' || !legal.some(a => sameMove(a, take))) return null;
  const player = g.players[me];
  if (!player) return null;
  const claimWaits = claimWaitingFor(g, me) !== null;
  const upLeft = freeUpgradesUsable(player, legal);
  if (!claimWaits && upLeft === 0) return null;
  const together = roundEndFacts(g, me) !== null;
  // The big button names the card only when finishing leads to one; the Ore is offered beside it.
  const oreEnd = legal.some(a => a.type === 'END_ACTIONS' && a.take === 'ore');
  const ore = oreEnd ? oreChoiceFor(g, me) : 0;
  const card = oreEnd && freeCardComing(g);
  const takes = take.take === 'ore' ? W.finishTakesOre(ore) : card ? W.finishTakesCard : null;
  const ends = `${W.finishEnds(together)}${takes ? `: ${takes}` : ''}`;
  if (upLeft === 0) {
    return { title: W.finishAskTitle, yes: W.finishAskYes, yesDetail: takes ? ends : W.finishAskYesDetail, no: W.finishAskNo, noDetail: W.finishAskNoDetail };
  }
  if (claimWaits) return { title: W.finishBothTitle(upLeft), yes: W.finishBothYes, yesDetail: ends, no: W.finishBothNo, noDetail: W.finishBackDetail };
  return { title: W.finishUpgradesTitle(upLeft), yes: W.finishUpgradesYes, yesDetail: ends, no: W.finishUpgradesNo, noDetail: W.finishBackDetail };
}
