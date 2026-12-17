// The tutor's "plan ahead" line: one concrete thing to aim for over the next turns (the win, a
// Bonus Tesseract within reach, a Tesseract Factory to claim, the next Mine's dice). Every line is
// a fact about the state: counts, thresholds and who holds what.

import type { GameState, PlayerId } from '../engine/state';
import { BONUS_THRESHOLDS, CONTROL_MODULE_MAX, bonusInPlay, tesseractsToWin } from '../engine/config';
import {
  BONUS_NAME, buildingsOf, chainOf, diceWords, holderOf, tesseractsOf, topModule, waysToRoll, allRolls, type Names,
} from './facts';

export interface PlanLine { readonly text: string; readonly tag: string }

/** Buildings needed for Factory Empire: 6, or one more than its holder has. */
export function empireTarget(state: GameState, me: PlayerId): number | null {
  const holder = holderOf(state, 'factoryEmpire');
  if (holder === me) return null;
  return holder === null ? BONUS_THRESHOLDS.factoryEmpire : Math.max(BONUS_THRESHOLDS.factoryEmpire, buildingsOf(state, holder).length + 1);
}

/** The Control Module that takes The Investor: 10, or one more than its holder's highest; null if out of reach or held. */
export function investorTarget(state: GameState, me: PlayerId): number | null {
  const holder = holderOf(state, 'investor');
  if (holder === me) return null;
  const need = holder === null ? BONUS_THRESHOLDS.investor : Math.max(BONUS_THRESHOLDS.investor, topModule(state, holder) + 1);
  return need > CONTROL_MODULE_MAX ? null : need;
}

/** Belts needed in one chain for Belt Weaver: 8, or one more than its holder's chain; null when held or not used (5 or 6 players). */
export function weaverTarget(state: GameState, me: PlayerId): number | null {
  if (!bonusInPlay(state.playerCount, 'beltWeaver')) return null;
  const holder = holderOf(state, 'beltWeaver');
  if (holder === me) return null;
  return holder === null ? BONUS_THRESHOLDS.beltWeaver : Math.max(BONUS_THRESHOLDS.beltWeaver, chainOf(state, holder) + 1);
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Candidate plan lines in order of importance (the caller takes the first it has not said already). */
export function planLines(state: GameState, me: PlayerId, names: Names): PlanLine[] {
  const out: PlanLine[] = [];
  const t = tesseractsOf(state, me);
  if (t === tesseractsToWin(state.playerCount) - 1) {
    out.push({ tag: 'plan:win', text: `You have ${t} Tesseracts (Bonus Tesseracts included): one more, shown on your own turn, wins the game.` });
  }

  const empire = empireTarget(state, me);
  const have = buildingsOf(state, me).length;
  if (empire !== null && empire - have >= 1 && empire - have <= 2) {
    const holder = holderOf(state, 'factoryEmpire');
    const more = empire - have === 1 ? 'one more' : 'two more';
    out.push({
      tag: 'plan:factoryEmpire',
      text: `You have ${count(have, 'building', 'buildings')}; ${more} ${empire - have === 1 ? 'gives' : 'give'} you ${BONUS_NAME.factoryEmpire}${holder !== null ? ` (${names(holder)} holds it with ${buildingsOf(state, holder).length})` : ''}.`,
    });
  }

  const inv = investorTarget(state, me);
  const top = topModule(state, me);
  if (inv !== null && top > 0 && inv - top <= 4) {
    const holder = holderOf(state, 'investor');
    out.push({
      tag: 'plan:investor',
      text: `Your highest Control Module is ${top}; a ${inv} or higher on a building takes ${BONUS_NAME.investor}${holder !== null ? ` from ${names(holder)}` : ''}.`,
    });
  }

  const weave = weaverTarget(state, me);
  const chain = chainOf(state, me);
  if (weave !== null && chain >= 3 && weave - chain <= 3) {
    out.push({
      tag: 'plan:beltWeaver',
      text: `Your longest belt chain is ${count(chain, 'belt', 'belts')}; ${weave - chain} more in that chain, reaching the input of a building you have claimed, make ${weave}: ${BONUS_NAME.beltWeaver}.`,
    });
  }

  const ownsTess = buildingsOf(state, me).some(b => b.type === 'tesseractFact');
  if (!ownsTess) {
    const free = state.board.filter(b => b.type === 'tesseractFact' && b.claims.length === 0).length;
    if (free > 0) {
      out.push({
        tag: 'plan:tesseractFactory',
        text: `${free === 1 ? 'An unclaimed Tesseract Factory is' : `${free} unclaimed Tesseract Factories are`} on the table: claiming one lets you make real Tesseracts.`,
      });
    }
  }

  if (state.mineCount < 3 && state.pendingMineIds.length === 0 && state.unplacedMines.length > 0) {
    let fewest: { i: number; n: number } | null = null;
    state.stacks.forEach((s, i) => {
      if (s.available && s.pieces.length > 0 && (fewest === null || s.pieces.length < fewest.n)) fewest = { i, n: s.pieces.length };
    });
    const f = fewest as { i: number; n: number } | null;
    if (f && f.n <= state.playerCount * 2) {
      const dice = state.mineCount + 1;
      const peak = dice === 2 ? '7 then comes up most' : '10 and 11 then come up most';
      const at = dice === 2 ? 7 : 10;
      out.push({
        tag: 'plan:nextMine',
        text: `Stack ${f.i + 1} has ${count(f.n, 'piece', 'pieces')} left; when it runs out the next Mine comes in and everyone rolls ${diceWords(dice)}: ${peak} (${waysToRoll(at, dice)} of ${allRolls(dice)} rolls each).`,
      });
    }
  }
  return out;
}
