// The introduction's pages "From Ore to Tesseract": the pictures follow the engine's recipes, and
// the captions say only what the recipes allow.

import { describe, expect, it } from 'vitest';
import { FACTORY_RECIPES, MATERIAL_VALUES, type Material } from '../../../engine/config';
import { CHAIN_FACTORIES, chainRows, isRecipe, standInRows } from '../chain';
import * as content from '../content';
import { shown } from '../pauses';

const { INTRO } = content, CHAIN_CAPTION = shown(content.CHAIN_CAPTION), STAND_IN_CAPTION = shown(content.STAND_IN_CAPTION);
import { buildIntro } from '../build';

const MATS: readonly Material[] = ['ore', 'plate', 'sphere', 'tesseract'];

describe('from Ore to Tesseract', () => {
  it('shows each factory taking one of every lower material, Ore to Plate to Sphere to Tesseract', () => {
    const rows = chainRows();
    expect(rows.map(r => r.product)).toEqual(['plate', 'sphere', 'tesseract']);
    expect(rows.map(r => r.inputs)).toEqual([['ore'], ['ore', 'plate'], ['ore', 'plate', 'sphere']]);
    for (const r of rows) expect(isRecipe(r.factory, r.inputs)).toBe(true);
  });

  it('shows two legal stand-ins: a Plate for the Ore in a Sphere Factory, a Sphere for the Plate in a Tesseract Factory', () => {
    const rows = standInRows();
    expect(rows.map(r => [r.factory, r.swapped])).toEqual([['sphereFact', ['plate', 'plate']], ['tesseractFact', ['ore', 'sphere', 'sphere']]]);
    for (const r of rows) {
      expect(isRecipe(r.factory, r.swapped)).toBe(true);
      expect(MATERIAL_VALUES[r.swapped[r.at]!]).toBeGreaterThan(MATERIAL_VALUES[r.base[r.at]!]);
    }
  });

  it('the stand-in caption is the whole rule: every recipe is the first one with materials replaced by higher ones below the product, and nothing else', () => {
    for (const type of CHAIN_FACTORIES) {
      const product = FACTORY_RECIPES[type]!.product;
      const base = MATS.filter(m => MATERIAL_VALUES[m] < MATERIAL_VALUES[product]);
      // Every way to replace each input by itself or a higher material still below the product.
      const options = base.map(m => MATS.filter(x => MATERIAL_VALUES[x] >= MATERIAL_VALUES[m] && MATERIAL_VALUES[x] < MATERIAL_VALUES[product]));
      const sets = new Set<string>();
      const walk = (i: number, acc: Material[]): void => {
        if (i === options.length) { sets.add([...acc].sort((a, b) => MATERIAL_VALUES[a] - MATERIAL_VALUES[b]).join('+')); return; }
        for (const x of options[i]!) walk(i + 1, [...acc, x]);
      };
      walk(0, []);
      const recipes = new Set(FACTORY_RECIPES[type]!.inputs.map(r => [...r].sort((a, b) => MATERIAL_VALUES[a] - MATERIAL_VALUES[b]).join('+')));
      expect([...sets].sort(), type).toEqual([...recipes].sort());
    }
  });

  it('a factory never takes the material it makes, and nothing takes a Tesseract', () => {
    for (const type of CHAIN_FACTORIES) {
      const product = FACTORY_RECIPES[type]!.product;
      for (const r of FACTORY_RECIPES[type]!.inputs) {
        expect(r).not.toContain(product);
        expect(r).not.toContain('tesseract');
      }
    }
  });

  it('captions: plain sentences for the voice, in the rulebook\'s words, short enough to read aloud', () => {
    for (const c of [CHAIN_CAPTION, STAND_IN_CAPTION]) {
      expect(c.length).toBeLessThanOrEqual(185);
      expect(c).not.toMatch(/[()→+=]/);
    }
    expect(CHAIN_CAPTION).toContain('Plate Factory takes Ore');
    expect(CHAIN_CAPTION).toContain('Sphere Factory takes Ore and a Plate');
    expect(CHAIN_CAPTION).toContain('Tesseract Factory takes Ore, a Plate, and a Sphere');
    expect(STAND_IN_CAPTION).toContain('Two Plates also make a Sphere');
    expect(STAND_IN_CAPTION).toContain('Ore with two Spheres makes a Tesseract');
  });

  it('comes right after "One way only" and before the Power Plant, as two flat pictures', () => {
    const ids = INTRO.map(s => s.id);
    expect(ids.indexOf('chain')).toBe(ids.indexOf('one-way-side') + 1);
    expect(ids[ids.indexOf('chain') + 1]).toBe('power-plant');
    const steps = buildIntro(INTRO).steps.filter(s => s.sceneId === 'chain');
    expect(steps.map(s => (s.picture.kind === 'flat' ? s.picture.flat : null))).toEqual([{ k: 'chain' }, { k: 'standIn' }]);
    expect(steps.map(s => s.caption)).toEqual([CHAIN_CAPTION, STAND_IN_CAPTION]);
  });
});
