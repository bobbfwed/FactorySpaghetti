// "A simple strategy" (the owner, 2026-12-23): a factory line from the Mine to a Tesseract. Advice for beginners, kept modest. Every move goes through the engine (the
// introduction's boards are replayed with applyAction), and __tests__/strategy.test.ts checks that
// every input is supplied and that a Tesseract really comes out.
//
// The layout was found by a search over the engine's own flow and belt router (factories touching
// where an output can feed an input, the fewest belts for the rest): a Tesseract needs two Plates
// (one in its Sphere, one of its own), and an output feeds one input only, so the line has two
// Plate Factories. A factory's output can only feed an input of the next one by touching it or by
// belts, and the Sphere Factory cannot touch both a Plate Factory's output and a Mine exit, so the
// Ore of the Sphere Factory and the Tesseract Factory, and of one Plate Factory, comes by belts.

import { FACTORY_POWER_COST } from '../../engine/config';
import type { PlayStart, ScenePiece, SceneBelt } from '../guide/figures/types';
import type { BoardPart } from './types';
import { BRIEF, ITEM, spokenList } from './pauses';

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

const has = (...ids: string[]): ScenePiece[] => STRATEGY_PIECES.filter(p => ids.includes(p.id));
const LINE_IDS = ['mine-1', 'pfa', 'pfb', 'sf', 'tf'] as const;
/** The board with these pieces of the line on it, before Blue is done with actions. */
const stage = (pieces: readonly ScenePiece[], belts: readonly SceneBelt[] = []): PlayStart => ({ ...STRATEGY_START, scene: { pieces, belts } });

/** The picture starts with the Mine alone; the line is built up as the voice names it (the owner, 2026-12-24). */
export const STRATEGY_EMPTY: PlayStart = stage(has('mine-1'));

/** Arriving pieces and belts play at the game's own speed, so each lands while its words are spoken. */
const QUICK = 0.5;

/** The first page: each building goes down when it is named, then the belts on their pieces, then the Ore flows. */
export const STRATEGY_BUILD: readonly BoardPart[] = [
  { grow: stage(has(...LINE_IDS.slice(0, 3))), cue: 'two Plate Factories', pace: QUICK },
  { grow: stage(has(...LINE_IDS.slice(0, 4))), cue: 'a Sphere Factory', pace: QUICK },
  { grow: stage(has(...LINE_IDS)), cue: 'a Tesseract Factory', pace: QUICK },
  { grow: stage(STRATEGY_PIECES), cue: 'Belts bring Ore', pace: QUICK },
  { grow: STRATEGY_START, pace: QUICK },
  { moves: [{ act: { type: 'END_ACTIONS' } }] },
];

// ── Captions (read aloud: plain sentences, no symbols or parentheses) ──

export const STRATEGY_LINE_CAPTION = `The simplest way to manufacture Tesseracts: ${ITEM}${spokenList(['two Plate Factories', 'a Sphere Factory', 'a Tesseract Factory'], ITEM)}, ${BRIEF}each feeding the next. Belts bring Ore from the Mine where no exit touches.`;
export const STRATEGY_RUN_CAPTION = `Each factory runs when its number is rolled ${BRIEF}and pays its Power Tokens. The Plates move on to the Sphere and Tesseract Factories, ${ITEM}the Sphere to the Tesseract Factory.`;
export const STRATEGY_TESSERACT_CAPTION = `With ${spokenList(['Ore', 'a Plate', 'a Sphere'])} in its inputs, ${BRIEF}the Tesseract Factory runs for ${FACTORY_POWER_COST.tesseract} Power Tokens ${BRIEF}and makes a Tesseract.`;
