// What the introduction says about winning and the Bonus Tesseracts, for the number of players of
// the game it is opened in (the owner, 2026-12-23): `few` (2 to 4 players: 4 Tesseracts win, three
// Bonus Tesseracts), `many` (5 or 6: 3 Tesseracts, two Bonus Tesseracts, Belt Weaver not mentioned)
// and `any` (no game known, the start menu: both). The groups and every number come from the
// engine's config (tesseractsToWin, bonusInPlay), never from a literal player count; a config with
// a third kind of game makes __tests__/winning.test.ts fail. Pure: no DOM.
//
// The rules (RULES.md "Bonus Tesseracts" and "Winning"): each Bonus Tesseract is one Tesseract
// toward winning only, held by one player at a time and moving as soon as another player does
// better; the first player to show the Tesseracts to win on their own turn wins, Bonus Tesseracts
// counting with the real ones.

import {
  BONUS_KINDS, BONUS_THRESHOLDS, PLAYER_COUNTS, bonusInPlay, tesseractsToWin, type BonusKind,
} from '../../engine/config';
import { BRIEF, LONG, spokenList } from './pauses';
import type { IntroGroup } from './types';

export const BONUS_TITLE: Readonly<Record<BonusKind, string>> = { investor: 'The Investor', beltWeaver: 'Belt Weaver', factoryEmpire: 'Factory Empire' };

/** What a game of `n` players is like, for the introduction: the Tesseracts to win and the Bonus Tesseracts in play. */
function signature(n: number): string {
  return `${tesseractsToWin(n)}:${BONUS_KINDS.filter(k => bonusInPlay(n, k)).join(',')}`;
}

const FEW_SIG = signature(PLAYER_COUNTS[0]);
const MANY_SIG = signature(PLAYER_COUNTS[PLAYER_COUNTS.length - 1]!);

/** The player counts of each group (by the config: those like the smallest game, those like the largest). */
export function groupCounts(group: Exclude<IntroGroup, 'any'>): number[] {
  return PLAYER_COUNTS.filter(n => signature(n) === (group === 'few' ? FEW_SIG : MANY_SIG));
}

/** The kinds of game the config makes (two today: the tests check every player count falls in one). */
export function signatures(): string[] {
  return [...new Set(PLAYER_COUNTS.map(signature))];
}

/** The introduction's version for a game of `players` players (null or undefined: no game known). */
export function introGroup(players: number | null | undefined): IntroGroup {
  if (players === null || players === undefined || !Number.isFinite(players)) return 'any';
  const sig = signature(players);
  if (sig === FEW_SIG) return 'few';
  if (sig === MANY_SIG) return 'many';
  return 'any';
}

/** A player count of the group (the smallest), to read the config with. */
const sample = (group: Exclude<IntroGroup, 'any'>): number => groupCounts(group)[0]!;

/** "2 to 4", "5 or 6", "2": player counts in words (a run of three or more as "a to b"). */
export function countsWords(counts: readonly number[]): string {
  if (counts.length === 0) return '';
  const run = counts.every((n, i) => i === 0 || n === counts[i - 1]! + 1);
  if (run && counts.length >= 3) return `${counts[0]} to ${counts[counts.length - 1]}`;
  if (counts.length === 1) return String(counts[0]);
  return `${counts.slice(0, -1).join(', ')} or ${counts[counts.length - 1]}`;
}

const NUMBER_WORD = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
const word = (n: number): string => NUMBER_WORD[n] ?? String(n);
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The Tesseracts to win in the group (`any`: the usual number, of the smallest game). */
export function toWinOf(group: IntroGroup): number {
  return tesseractsToWin(sample(group === 'many' ? 'many' : 'few'));
}

/** The Bonus Tesseracts in play in the group (`any`: all, Belt Weaver marked as used only with some games). */
export function bonusKindsOf(group: IntroGroup): BonusKind[] {
  return group === 'any' ? [...BONUS_KINDS] : BONUS_KINDS.filter(k => bonusInPlay(sample(group), k));
}

/** "not available with 5 or more players" (the owner's words, 2026-12-24). */
export const notAvailable = (counts: string): string => `not available with ${counts} players`;

/** Player counts in words, "5 or more" when they run up to the largest game (but are not all of them); else countsWords. */
function upWords(counts: readonly number[]): string {
  const least = Math.min(...counts);
  return counts.length > 1 && PLAYER_COUNTS.filter(n => n >= least).length === counts.length ? `${least} or more` : countsWords(counts);
}

export interface BonusRow {
  readonly kind: BonusKind;
  readonly name: string;
  /** What it goes to, in a few words. */
  readonly measure: string;
  readonly threshold: number;
  /** In `any`: the player counts it is not used with ("5 or more"); else null. */
  readonly notWith: string | null;
}

const MEASURE: Readonly<Record<BonusKind, string>> = {
  investor: 'Highest Control Module',
  beltWeaver: 'Longest belt chain',
  factoryEmpire: 'Most buildings claimed',
};

export function bonusRows(group: IntroGroup): BonusRow[] {
  return bonusKindsOf(group).map(kind => {
    const without = PLAYER_COUNTS.filter(n => !bonusInPlay(n, kind));
    return {
      kind, name: BONUS_TITLE[kind], measure: MEASURE[kind], threshold: BONUS_THRESHOLDS[kind],
      notWith: group !== 'any' || without.length === 0 ? null : upWords(without),
    };
  });
}

export interface WinRow {
  /** The player counts, in words: "2 to 4", "5 or more". */
  readonly players: string;
  readonly toWin: number;
  /** The Bonus Tesseracts that can be held in such a game. */
  readonly bonuses: readonly BonusKind[];
}

/** The rows of the win page: one for the group, both for `any`. */
export function winRows(group: IntroGroup): WinRow[] {
  const row = (g: Exclude<IntroGroup, 'any'>): WinRow => ({ players: upWords(groupCounts(g)), toWin: toWinOf(g), bonuses: bonusKindsOf(g) });
  return group === 'any' ? [row('few'), row('many')] : [row(group)];
}

// ── Captions (read aloud: plain sentences, no symbols or parentheses; the pauses: pauses.ts) ──

/** The goal page. With no game known, the number for larger games follows in a sentence of its own (the owner, 2026-12-29). */
export function goalCaption(group: IntroGroup): string {
  const rows = winRows(group);
  const others = rows.slice(1).map(r => ` With ${r.players} players, ${BRIEF}${r.toWin} Tesseracts are needed to win.`).join('');
  return `You build a factory that turns Ore into ${spokenList(['Plates', 'Spheres', 'Tesseracts'])}. The first player to show ${rows[0]!.toWin} Tesseracts on their own turn wins.${others}`;
}

export function bonusCaption(group: IntroGroup): string {
  const n = bonusKindsOf(group).length;
  const lead = group === 'any' ? 'Bonus Tesseracts each count' : `${cap(word(n))} Bonus Tesseracts each count`;
  return `${lead} as one Tesseract toward winning ${BRIEF}but cannot be spent. Only one player holds each, ${BRIEF}and it moves as soon as another player does better.`;
}

export function bonusRulesCaption(group: IntroGroup): string {
  // One sentence each: "The Investor needs …, at least 10. Belt Weaver needs …. Factory Empire needs …."
  const part = (r: BonusRow): string => {
    const what = r.kind === 'investor' ? 'the highest Control Module' : r.kind === 'beltWeaver' ? 'the longest belt chain' : 'the most buildings claimed';
    return `${r.name} needs ${what}, ${BRIEF}at least ${r.threshold}${r.notWith ? `, ${BRIEF}and is ${notAvailable(r.notWith)}` : ''}.`;
  };
  return bonusRows(group).map(part).join(` ${LONG}`);
}

export function winCaption(group: IntroGroup): string {
  const rows = winRows(group);
  const first = `The first player to show ${rows[0]!.toWin} Tesseracts on their own turn wins${rows.slice(1).map(r => `, ${BRIEF}or ${r.toWin} with ${r.players} players`).join('')}.`;
  return `${first} Bonus Tesseracts count together with the Tesseracts you make.`;
}
