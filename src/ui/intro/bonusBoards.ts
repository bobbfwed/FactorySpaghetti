// "Taking a Bonus Tesseract" (the owner, 2026-12-24): each Bonus Tesseract of the game's kind won
// once, quickly, on a small board of its own (none continues the boards before it): a Control Module
// raised to 10, the eighth belt of a chain, the sixth building claimed. The board is shown almost
// ready, and the last move of each is a real engine move, after which the engine itself gives the
// Bonus Tesseract (__tests__/bonusBoards.test.ts). Each starts when the voice names it.

import { BONUS_THRESHOLDS, type BonusKind } from '../../engine/config';
import type { PlayStart, SceneBelt, ScenePiece } from '../guide/figures/types';
import type { BoardPart, IntroGroup } from './types';
import { bonusKindsOf, bonusRows, groupCounts } from './winning';

const MINE: ScenePiece = { id: 'mine-1', type: 'mine', q: 0, r: 0 };
/** Animations at the game's own speed (the introduction's usual time is twice that: speed.ts). */
const QUICK = 0.5;

/** A game with the version's number of players: its Bonus Tesseracts are the ones in play. */
const seats = (group: IntroGroup, me: NonNullable<PlayStart['players']>[number]): NonNullable<PlayStart['players']> =>
  [me, ...Array.from({ length: groupCounts(group === 'many' ? 'many' : 'few')[0]! - 1 }, () => ({}))];

// ── The Investor: one upgrade short of the number ──

/** One die per Mine: with fewer Mines the number could never be rolled, and the building would stop. */
export const DIE_FACES = 6;
export const INVESTOR_MINES = Math.ceil(BONUS_THRESHOLDS.investor / DIE_FACES);
/** The Mines besides the first (placed legally: a test checks). */
export const LATER_MINES: readonly ScenePiece[] = [{ id: 'mine-2', type: 'mine', q: 2, r: -1, rot: 2 }];

export function investorBoard(group: IntroGroup): PlayStart {
  return {
    scene: { pieces: [MINE, ...LATER_MINES.slice(0, INVESTOR_MINES - 1), { id: 'ipf', type: 'plateFact', q: 0, r: 1, rot: 2, claims: [[0, BONUS_THRESHOLDS.investor - 1]], input: ['ore'] }] },
    turn: { seat: 0, phase: 'roundEnd' },
    players: seats(group, { credits: 1, freeUpgrades: 0 }),
  };
}

// ── Belt Weaver: a chain round the Mine, from an ore exit to a Plate Factory's input ──

/** The pieces the chain crosses, in order, and the belt on each (found by a search with the engine's own rules). */
const WEAVE: readonly (readonly [q: number, r: number, a: number, b: number])[] = [
  [0, -1, 9, 6], [1, -1, 1, 6], [2, -1, 1, 6], [3, -1, 1, 8], [3, 0, 3, 10], [2, 1, 5, 0], [1, 1, 7, 0], [0, 1, 7, 1],
];
const WEAVE_PIECES: readonly ScenePiece[] = [
  MINE, ...WEAVE.map(([q, r], i): ScenePiece => ({ id: `w${i + 1}`, type: 'blank', q, r })),
  { id: 'wpf', type: 'plateFact', q: -1, r: 1, rot: 3, claims: [[0, 4]] },
];
export const WEAVE_BELTS: readonly SceneBelt[] = WEAVE.map(([, , a, b], i) => ({ piece: `w${i + 1}`, a, b }));

export function weaverBoard(group: IntroGroup, belts: number): PlayStart {
  return {
    scene: { pieces: WEAVE_PIECES, belts: WEAVE_BELTS.slice(0, belts) },
    turn: { seat: 0, phase: 'actions' },
    players: seats(group, { belts: WEAVE_BELTS.length - belts }),
  };
}

// ── Factory Empire: buildings all round the Mine ──

const EMPIRE: readonly (readonly [type: ScenePiece['type'], q: number, r: number, rot: number, module: number])[] = [
  ['plateFact', -1, 0, 3, 3], ['powerPlant', 0, -1, 4, 2], ['sphereFact', 1, -1, 0, 6],
  ['tesseractFact', 1, 1, 2, 7], ['plateFact', 0, 1, 2, 4], ['powerPlant', -1, 1, 1, 5],
];

/** The board with the first `claimed` buildings Blue's. */
export function empireBoard(group: IntroGroup, claimed: number): PlayStart {
  return {
    scene: { pieces: [MINE, ...EMPIRE.map(([type, q, r, rot, m], i): ScenePiece => ({ id: `e${i + 1}`, type, q, r, rot, ...(i < claimed ? { claims: [[0, m] as const] } : {}) }))] },
    turn: { seat: 0, phase: 'roundEnd' },
    players: seats(group, { credits: EMPIRE[EMPIRE.length - 1]![4], freeUpgrades: 0 }),
  };
}

// ── The step ──

const WEAVER_CUE = `join ${BONUS_THRESHOLDS.beltWeaver} belts`;
const EMPIRE_CUE = `claim ${BONUS_THRESHOLDS.factoryEmpire} buildings`;

/** The parts that win one Bonus Tesseract: the board at once, what leads up to it, then the move that wins it. */
function partsOf(kind: BonusKind, group: IntroGroup): BoardPart[] {
  switch (kind) {
    case 'investor': return [
      { jump: investorBoard(group), holdMs: 600 },
      { moves: [{ act: { type: 'UPGRADE_BUILDING', pieceId: 'ipf', oldModule: BONUS_THRESHOLDS.investor - 1, newModule: BONUS_THRESHOLDS.investor, fromMineCredit: true } }] },
    ];
    case 'beltWeaver': {
      const last = WEAVE_BELTS[WEAVE_BELTS.length - 1]!;
      return [
        { jump: weaverBoard(group, 0), cue: WEAVER_CUE, holdMs: 100 },
        { grow: weaverBoard(group, WEAVE_BELTS.length - 1), pace: QUICK },
        { moves: [{ act: { type: 'PLACE_BELT', pieceId: last.piece, fromPoint: last.a, toPoint: last.b } }], pace: QUICK },
      ];
    }
    case 'factoryEmpire': return [
      { jump: empireBoard(group, 0), cue: EMPIRE_CUE, holdMs: 100 },
      { grow: empireBoard(group, EMPIRE.length - 1), pace: QUICK },
      { moves: [{ act: { type: 'CLAIM_BUILDING', pieceId: `e${EMPIRE.length}`, controlModule: EMPIRE[EMPIRE.length - 1]![4], fromFreeClaim: true } }], pace: QUICK },
    ];
  }
}

/** Every Bonus Tesseract of the version, one after another. */
export function bonusParts(group: IntroGroup): BoardPart[] {
  return bonusKindsOf(group).flatMap(k => partsOf(k, group));
}

/** Every piece of the version's boards, for the picture's frame. */
export const BONUS_FRAME: readonly string[] = [
  ...new Set([...investorBoard('any').scene!.pieces!, ...WEAVE_PIECES, ...empireBoard('any', 0).scene!.pieces!].map(p => p.id)),
];

// ── The words (read aloud: plain sentences, no symbols or parentheses) ──

export function bonusHowCaption(group: IntroGroup): string {
  const parts = bonusRows(group).map(r => {
    const who = r.players ? `, with ${r.players} players` : '';
    return r.kind === 'investor' ? `raise a Control Module to ${r.threshold} for ${r.name}`
      : r.kind === 'beltWeaver' ? `${WEAVER_CUE} in one chain for ${r.name}${who}`
        : `${EMPIRE_CUE} for ${r.name}`;
  });
  const all = parts.length > 2 ? `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}` : parts.join(', and ');
  return `${all.charAt(0).toUpperCase()}${all.slice(1)}.`;
}

export function bonusHowAlt(group: IntroGroup): string {
  const what: Readonly<Record<BonusKind, string>> = {
    investor: `Blue raises the Control Module on a Plate Factory from ${BONUS_THRESHOLDS.investor - 1} to ${BONUS_THRESHOLDS.investor} and takes The Investor`,
    beltWeaver: `Blue lays ${BONUS_THRESHOLDS.beltWeaver} belts in one chain from the Mine to a Plate Factory and takes Belt Weaver`,
    factoryEmpire: `Blue claims a sixth building and takes Factory Empire`,
  };
  return `${bonusKindsOf(group).map((k, i) => `${i === 0 ? 'On a board of its own, ' : 'On another board, '}${what[k]}`).join('. ')}.`;
}
