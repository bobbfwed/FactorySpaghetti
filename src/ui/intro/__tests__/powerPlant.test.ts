// The introduction's Power Plant pages: the numbers come from the engine's config, the 3D step is a
// real engine move, and the captions are fit to be read aloud.

import { describe, expect, it } from 'vitest';
import {
  POWER_PLANT_BASE_YIELD, POWER_PLANT_INPUTS, POWER_PLANT_MATERIAL_YIELD, POWER_TOKEN_CAP, STARTING_POWER_TOKENS,
} from '../../../engine/config';
import { powerRows } from '../chain';
import * as content from '../content';
import { shown } from '../pauses';
import { buildIntro } from '../build';

const { INTRO } = content, POWER_PLANT_CAPTION = shown(content.POWER_PLANT_CAPTION), POWER_YIELD_CAPTION = shown(content.POWER_YIELD_CAPTION);
const intro = buildIntro(INTRO);

describe('the Power Plant in the introduction', () => {
  it('comes right after "From Ore to Tesseract" and before "Belts": a 3D step, then a flat picture', () => {
    const ids = INTRO.map(s => s.id);
    expect(ids.slice(ids.indexOf('chain'), ids.indexOf('chain') + 4)).toEqual(['chain', 'power-plant', 'power-yield', 'belts']);
    const steps = intro.steps.filter(s => s.sceneId === 'power-plant' || s.sceneId === 'power-yield');
    expect(steps.map(s => s.picture.kind)).toEqual(['board', 'flat']);
    expect(steps.map(s => s.caption)).toEqual([POWER_PLANT_CAPTION, POWER_YIELD_CAPTION]);
  });

  it('the 3D step: Red rolls 2, Blue\'s Power Plant with Control Module 2 runs for free, uses up its Ore and gives its Power Tokens', () => {
    const step = intro.steps.find(s => s.sceneId === 'power-plant')!;
    if (step.picture.kind !== 'board') throw new Error('not a board step');
    const tl = intro.boards[step.picture.board]!.timeline;
    const from = tl.steps[step.picture.first]!.from, after = tl.steps[step.picture.last]!.after;
    expect(from.players[0]!.powerTokens).toBe(STARTING_POWER_TOKENS);
    expect(after.players[0]!.powerTokens).toBe(STARTING_POWER_TOKENS + POWER_PLANT_MATERIAL_YIELD.ore);
    // Its input faces an ore exit: the Mine fills it again with new Ore after the run.
    expect(after.board.find(p => p.id === 'pp')!.input!.slots).toEqual(['ore']);
  });

  it('the flat picture: nothing, Ore, a Plate and a Sphere, with what each gives', () => {
    expect(powerRows()).toEqual([
      { input: null, tokens: POWER_PLANT_BASE_YIELD },
      ...POWER_PLANT_INPUTS.map(m => ({ input: m, tokens: POWER_PLANT_MATERIAL_YIELD[m as 'ore' | 'plate' | 'sphere'] })),
    ]);
    expect(powerRows().map(r => r.tokens)).toEqual([1, 2, 5, 10]);
  });

  it('captions: the config\'s numbers, plain sentences, short enough to read aloud', () => {
    for (const c of [POWER_PLANT_CAPTION, POWER_YIELD_CAPTION]) {
      expect(c.length).toBeLessThanOrEqual(200);
      expect(c).not.toMatch(/[()→+=]/);
    }
    expect(POWER_PLANT_CAPTION).toContain('runs for free');
    expect(POWER_YIELD_CAPTION).toContain(`with Ore, ${POWER_PLANT_MATERIAL_YIELD.ore}; with a Plate, ${POWER_PLANT_MATERIAL_YIELD.plate}; with a Sphere, ${POWER_PLANT_MATERIAL_YIELD.sphere}.`);
    expect(POWER_YIELD_CAPTION).toContain(`${STARTING_POWER_TOKENS} Power Tokens, and may hold up to ${POWER_TOKEN_CAP}`);
  });
});
