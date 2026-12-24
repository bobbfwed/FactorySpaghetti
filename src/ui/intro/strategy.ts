// "A simple strategy" (the owner, 2026-12-23): a factory line from the Mine to a Tesseract, and The
// Investor on top of it. Advice for beginners, kept modest. Every move goes through the engine (the
// introduction's boards are replayed with applyAction), and __tests__/strategy.test.ts checks that
// every input is supplied and that a Tesseract really comes out.
//
// The layout was found by a search over the engine's own flow and belt router (factories touching
// where an output can feed an input, the fewest belts for the rest): a Tesseract needs two Plates
// (one in its Sphere, one of its own), and an output feeds one input only, so the line has two
// Plate Factories. A factory's output can only feed an input of the next one by touching it or by
// belts, and the Sphere Factory cannot touch both a Plate Factory's output and a Mine exit, so the
// Ore of the Sphere Factory and the Tesseract Factory, and of one Plate Factory, comes by belts.

import { BONUS_THRESHOLDS, FACTORY_POWER_COST } from '../../engine/config';
import type { PlayStart, ScenePiece, SceneBelt } from '../guide/figures/types';
import type { IntroGroup } from './types';
import { groupCounts, toWinOf, winRows } from './winning';

/** Control Modules: one number per factory, so each run below is one roll of the one die. */
export const STRATEGY_MODULES = { pfa: 3, pfb: 4, sf: 5, tf: 6 } as const;

export const STRATEGY_PIECES: readonly ScenePiece[] = [
  { id: 'mine-1', type: 'mine', q: 0, r: 0 },
  { id: 'pfa', type: 'plateFact', q: -1, r: 0, rot: 1, claims: [[0, STRATEGY_MODULES.pfa]] },
  { id: 'pfb', type: 'plateFact', q: 0, r: 1, rot: 2, claims: [[0, STRATEGY_MODULES.pfb]] },
  { id: 'sf', type: 'sphereFact', q: -1, r: 1, rot: 1, claims: [[0, STRATEGY_MODULES.sf]] },
  { id: 'tf', type: 'tesseractFact', q: -1, r: 2, rot: 1, claims: [[0, STRATEGY_MODULES.tf]] },
  { id: 'b1', type: 'blank', q: 0, r: -1 },
  { id: 'b2', type: 'blank', q: -1, r: -1 },
  { id: 'b3', type: 'blank', q: -2, r: 1 },
  { id: 'b4', type: 'blank', q: -2, r: 2 },
];

export const STRATEGY_BELTS: readonly SceneBelt[] = [
  { piece: 'b1', a: 9, b: 1 },
  { piece: 'b2', a: 6, b: 9 },
  { piece: 'pfa', a: 5, b: 8 },
  { piece: 'b3', a: 5, b: 8 },
  { piece: 'b4', a: 3, b: 6 },
];

/** The line, Ore not in yet: Blue's actions step, with Power Tokens for every run. */
export const STRATEGY_START: PlayStart = {
  scene: { pieces: STRATEGY_PIECES, belts: STRATEGY_BELTS },
  turn: { seat: 0, phase: 'actions' },
  players: [{ power: 10 }],
};

/**
 * The fewest Mines with which The Investor's number can be rolled: one die per Mine, so the highest
 * total is 6 a Mine (2 today). With one Mine a Control Module of 10 would never run again, so the
 * page shows a later board with this many Mines in play (an introduction must not teach a beginner
 * to switch off their own Tesseract Factory).
 */
export const DIE_FACES = 6;
export const INVESTOR_MINES = Math.ceil(BONUS_THRESHOLDS.investor / DIE_FACES);

/** The Mines of that later board besides the first (placed legally, clear of the line: a test checks). */
export const LATER_MINES: readonly ScenePiece[] = [{ id: 'mine-2', type: 'mine', q: 2, r: -1, rot: 2 }];

/**
 * The Investor's start, for a version: the same line on a later board, with the second Mine in play
 * (two dice), at a round end, Blue holding one Tesseract fewer than win, and the Mine credits (from a
 * Mine's upgrade point) to raise the Tesseract Factory's Control Module to 10 (the engine's cost:
 * one upgrade a number). A game of the version's number of players, so the count of Tesseracts shows
 * the number that wins in it.
 */
export function investorStart(group: IntroGroup): PlayStart {
  const players = group === 'many' ? groupCounts('many')[0]! : groupCounts('few')[0]!;
  const toWin = toWinOf(group);
  const cost = BONUS_THRESHOLDS.investor - STRATEGY_MODULES.tf;
  return {
    scene: { pieces: [...STRATEGY_PIECES, ...LATER_MINES.slice(0, INVESTOR_MINES - 1)], belts: STRATEGY_BELTS },
    turn: { seat: 0, phase: 'roundEnd' },
    players: [{ materials: { tesseract: toWin - 1 }, credits: cost, freeUpgrades: 0 }, ...Array.from({ length: players - 1 }, () => ({}))],
  };
}

// ── Captions (read aloud: plain sentences, no symbols or parentheses) ──

export const STRATEGY_LINE_CAPTION = 'A simple way to start: two Plate Factories, a Sphere Factory and a Tesseract Factory, each feeding the next. Belts bring Ore from the Mine where no exit touches.';
export const STRATEGY_RUN_CAPTION = 'Each factory runs when its number is rolled and pays its Power Tokens. The Plates move on to the Sphere and Tesseract Factories, the Sphere to the Tesseract Factory.';
export const STRATEGY_TESSERACT_CAPTION = `With Ore, a Plate and a Sphere in its inputs, the Tesseract Factory runs for ${FACTORY_POWER_COST.tesseract} Power Tokens and makes a Tesseract.`;

const OWN_WORD = ['no', 'one', 'two', 'three', 'four', 'five'];
const MINES_WORD = ['no', 'one', 'two', 'three'];

/** The Investor's caption, in the version's numbers (the Tesseracts of your own in words, so only the number that wins is a figure). */
export function investorCaption(group: IntroGroup): string {
  const head = `Later, with ${MINES_WORD[INVESTOR_MINES] ?? INVESTOR_MINES} Mines, raise a Control Module to ${BONUS_THRESHOLDS.investor} and The Investor is yours.`;
  if (group === 'any') {
    const [few, many] = winRows('any');
    return `${head} It adds one Tesseract toward the ${few!.toWin} that win, or ${many!.toWin} with ${many!.players} players.`;
  }
  const n = toWinOf(group);
  return `${head} With ${OWN_WORD[n - 1] ?? n - 1} Tesseracts of your own, that makes the ${n} that win.`;
}

export function investorAlt(group: IntroGroup): string {
  const n = toWinOf(group);
  const own = OWN_WORD[n - 1] ?? String(n - 1);
  const tail = group === 'any' ? 'one more Tesseract toward winning' : `${own} Tesseracts and the Bonus Tesseract make the ${n} that win`;
  return `Later, with the second Mine in play, at the end of a round Blue raises the Tesseract Factory's Control Module from ${STRATEGY_MODULES.tf} to ${BONUS_THRESHOLDS.investor} with Mine credits and takes The Investor: ${tail}.`;
}
