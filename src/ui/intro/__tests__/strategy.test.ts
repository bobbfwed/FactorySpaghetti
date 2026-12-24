// "A simple strategy" and "The Investor": real engine moves on a staged board, every input of every
// factory supplied, a Tesseract really made, The Investor going to the player whose Control Module
// reaches 10, and the count that wins in each version (the number of players).

import { describe, expect, it } from 'vitest';
import { BONUS_THRESHOLDS, FACTORY_POWER_COST, PLAYER_COUNTS, tesseractsToWin } from '../../../engine/config';
import { applyAction } from '../../../engine/reducer';
import { resolveDirectAdjacency } from '../../../engine/rules/flow';
import type { GameState, Material } from '../../../engine/state';
import { startState } from '../../guide/figures/play';
import { buildIntro, type BuiltIntro } from '../build';
import { INTRO } from '../content';
import {
  STRATEGY_LINE_CAPTION, STRATEGY_MODULES, STRATEGY_RUN_CAPTION, STRATEGY_START, STRATEGY_TESSERACT_CAPTION, investorCaption,
} from '../strategy';
import { introGroup } from '../winning';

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
    for (const scene of ['strategy', 'investor']) {
      for (const st of steps(b, scene)) {
        if (st.picture.kind !== 'board') continue;
        const tl = b.boards[st.picture.board]!.timeline;
        for (let i = st.picture.first; i <= st.picture.last; i++) for (const m of tl.steps[i]!.moves) expect(applyAction(m.before, m.action).ok).toBe(true);
      }
    }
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

describe('The Investor', () => {
  it('goes to the player whose Control Module reaches 10, adding one Tesseract to the count that wins, in each version', () => {
    for (const n of PLAYER_COUNTS) {
      const g = introGroup(n);
      const b = buildIntro(INTRO, g);
      const { from, after } = span(b, 'investor');
      expect(from.players[0]!.bonusTesseracts.investor).toBe(false);
      expect(after.players[0]!.bonusTesseracts.investor).toBe(true);
      expect(piece(after, 'tf').claims[0]!.controlModule).toBe(BONUS_THRESHOLDS.investor);
      expect(after.playerCount).toBe(n <= 4 ? 2 : 5);
      const real = after.players[0]!.inventory.tesseract;
      expect(real + 1).toBe(tesseractsToWin(n));
      expect(steps(b, 'investor')[0]!.caption).toBe(investorCaption(g));
    }
  });

  it('captions: the right number that wins in each version', () => {
    expect(investorCaption('few')).toContain('three Tesseracts of your own, that makes the 4 that win');
    expect(investorCaption('many')).toContain('two Tesseracts of your own, that makes the 3 that win');
    expect(investorCaption('any')).toContain('toward the 4 that win, or 3 with 5 or 6 players');
  });
});

describe('the captions are read aloud', () => {
  it('plain sentences, no symbols or parentheses, short enough', () => {
    for (const c of [STRATEGY_LINE_CAPTION, STRATEGY_RUN_CAPTION, STRATEGY_TESSERACT_CAPTION, investorCaption('any'), investorCaption('few'), investorCaption('many')]) {
      expect(c.length, c).toBeLessThanOrEqual(175);
      expect(c).not.toMatch(/[()→+=]/);
    }
  });

  it('the strategy comes after the Bonus Tesseracts and before How you win', () => {
    const ids = INTRO.map(s => s.id);
    expect(ids.slice(ids.indexOf('bonuses'), ids.indexOf('bonuses') + 4)).toEqual(['bonuses', 'strategy', 'investor', 'win']);
  });
});
