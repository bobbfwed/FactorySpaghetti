// "A simple strategy": the line built up piece by piece as the voice names it, every piece and belt
// placed where the rules allow it, every input of every factory supplied, a Tesseract really made.

import { describe, expect, it } from 'vitest';
import { FACTORY_POWER_COST } from '../../../engine/config';
import { applyAction } from '../../../engine/reducer';
import { resolveDirectAdjacency } from '../../../engine/rules/flow';
import type { GameState, Material } from '../../../engine/state';
import { startState } from '../../guide/figures/play';
import { shown } from '../pauses';
import { buildIntro, type BuiltIntro } from '../build';
import { INTRO } from '../content';
import {
  STRATEGY_BUILD, STRATEGY_LINE_CAPTION, STRATEGY_MODULES, STRATEGY_RUN_CAPTION, STRATEGY_START, STRATEGY_TESSERACT_CAPTION,
} from '../strategy';
import { isAdjacentToBoard, isCoordsOccupied } from '../../../engine/rules/pieces';

const piece = (s: GameState, id: string): GameState['board'][number] => s.board.find(p => p.id === id)!;
const steps = (b: BuiltIntro, scene: string): BuiltIntro['steps'][number][] => b.steps.filter(s => s.sceneId === scene);
/** The engine's states of a step: before its first part and after its last. */
function span(b: BuiltIntro, scene: string, k = 0): { from: GameState; after: GameState; all: GameState[] } {
  const st = steps(b, scene)[k]!;
  if (st.picture.kind !== 'board') throw new Error('not a board step');
  const tl = b.boards[st.picture.board]!.timeline;
  const all: GameState[] = [];
  for (let i = st.picture.first; i <= st.picture.last; i++) all.push(tl.steps[i]!.after);
  return { from: tl.steps[st.picture.first]!.from, after: tl.steps[st.picture.last]!.after, all };
}

describe('a simple strategy: the factory line', () => {
  const b = buildIntro(INTRO, 'any');

  it('every move is accepted by the engine', () => {
    for (const scene of ['strategy']) {
      for (const st of steps(b, scene)) {
        if (st.picture.kind !== 'board') continue;
        const tl = b.boards[st.picture.board]!.timeline;
        for (let i = st.picture.first; i <= st.picture.last; i++) for (const m of tl.steps[i]!.moves) expect(applyAction(m.before, m.action).ok).toBe(true);
      }
    }
  });

  it('starts with the Mine alone; each building goes down with its words, then the belts, all where the rules allow', () => {
    const { from, all } = span(b, 'strategy', 0);
    expect(from.board.map(p => p.id)).toEqual(['mine-1']);
    expect(from.belts).toEqual([]);
    const fresh = all.map((s, i) => s.board.filter(p => !(all[i - 1] ?? from).board.some(x => x.id === p.id)).map(p => p.type));
    expect(fresh).toEqual([['plateFact', 'plateFact'], ['sphereFact'], ['tesseractFact'], ['blank', 'blank', 'blank', 'blank'], [], []]);
    expect(all.map(s => s.belts.length)).toEqual([0, 0, 0, 0, 5, 5]);
    expect(STRATEGY_BUILD.map(p => p.cue)).toEqual(['two Plate Factories', 'a Sphere Factory', 'a Tesseract Factory', 'Belts bring Ore', undefined, undefined]);
    // One piece after another, each beside the board as it is then, on a free space.
    let board = from.board;
    for (const p of all[all.length - 1]!.board.slice(1)) {
      expect(isCoordsOccupied(p.coord, board), p.id).toBe(false);
      expect(isAdjacentToBoard(p.coord, board), p.id).toBe(true);
      board = [...board, p];
    }
    // Each belt by the engine's own move (more than one turn's worth: only one may start at the Mine a turn).
    let s: GameState = { ...all[3]!, phase: 'actions' };
    for (const x of all[4]!.belts) {
      const r = applyAction({ ...s, mineBeltPlacedThisTurn: false }, { type: 'PLACE_BELT', pieceId: x.pieceId, fromPoint: x.fromPoint, toPoint: x.toPoint });
      if (!r.ok) throw new Error(`${x.id}: ${r.error.code}`);
      s = r.state;
    }
    expect(s.belts).toHaveLength(5);
  });

  it('every input of every factory is supplied by the board itself: Ore from the Mine, the Plates and the Sphere from the factories', () => {
    // The flow of the staged board, with each factory's product placed in its output.
    const set = (s: GameState, id: string, m: Material): GameState => ({ ...s, board: s.board.map(p => (p.id === id ? { ...p, output: { ...p.output!, slots: [m] } } : p)) });
    let s = resolveDirectAdjacency(startState(STRATEGY_START));
    s = resolveDirectAdjacency(set(set(s, 'pfa', 'plate'), 'pfb', 'plate'));
    s = resolveDirectAdjacency(set(s, 'sf', 'sphere'));
    const ins = (id: string): (Material | null)[] => [...piece(s, id).input!.slots].sort();
    expect(ins('pfa')).toEqual(['ore']);
    expect(ins('pfb')).toEqual(['ore']);
    expect(ins('sf')).toEqual(['ore', 'plate']);
    expect(ins('tf')).toEqual(['ore', 'plate', 'sphere']);
  });

  it('first the Ore flows in, then each factory runs on its number, and a Tesseract comes out', () => {
    const line = span(b, 'strategy', 0).after;
    expect(piece(line, 'pfa').input!.slots).toEqual(['ore']);
    expect(piece(line, 'pfb').input!.slots).toEqual(['ore']);
    const runs = span(b, 'strategy', 1);
    expect(runs.all.some(st => piece(st, 'sf').output!.slots[0] === 'sphere')).toBe(true);
    const made = span(b, 'strategy', 2);
    expect(piece(made.from, 'tf').output!.slots).toEqual([null]);
    expect(piece(made.after, 'tf').output!.slots).toEqual(['tesseract']);
    // Power Tokens: one per Plate, two for the Sphere, three for the Tesseract.
    const paid = STRATEGY_START.players![0]!.power! - made.after.players[0]!.powerTokens;
    expect(paid).toBe(2 * FACTORY_POWER_COST.plate + FACTORY_POWER_COST.sphere + FACTORY_POWER_COST.tesseract);
    // Each factory has its own number: each run is one roll of the one die.
    expect(new Set(Object.values(STRATEGY_MODULES)).size).toBe(4);
    for (const n of Object.values(STRATEGY_MODULES)) expect(n).toBeLessThanOrEqual(6);
  });
});

describe('the captions are read aloud', () => {
  it('plain sentences, no symbols or parentheses, short enough', () => {
    for (const c of [STRATEGY_LINE_CAPTION, STRATEGY_RUN_CAPTION, STRATEGY_TESSERACT_CAPTION].map(shown)) {
      expect(c.length, c).toBeLessThanOrEqual(185);
      expect(c).not.toMatch(/[()→+=]/);
    }
  });

  it('the strategy comes before the Bonus Tesseracts (the owner, 2026-12-29), which are explained and then won, before How you win', () => {
    const ids = INTRO.map(s => s.id);
    expect(ids.slice(ids.indexOf('strategy'), ids.indexOf('strategy') + 4)).toEqual(['strategy', 'bonuses', 'bonus-how', 'win']);
  });
});
