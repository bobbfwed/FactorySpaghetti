// What the introduction's two pages "From Ore to Tesseract" show (flat.ts draws them), worked out
// from the engine's recipes (config.FACTORY_RECIPES), never typed in, so a recipe change cannot
// leave the pictures wrong without a test failing (__tests__/chain.test.ts). Pure: no DOM.
//
// The rules they show (RULES.md "Factories (recipes)"): a Plate Factory takes Ore; a Sphere Factory
// Ore and a Plate, or two Plates; a Tesseract Factory Ore, a Plate and a Sphere, or the same with a
// higher-value material in place of a lower one. No factory takes the material it makes, and a
// Tesseract is never an input.

import {
  FACTORY_RECIPES, MATERIAL_VALUES, POWER_PLANT_BASE_YIELD, POWER_PLANT_INPUTS, POWER_PLANT_MATERIAL_YIELD, type Material, type PieceType,
} from '../../engine/config';

export type ChainFactory = 'plateFact' | 'sphereFact' | 'tesseractFact';
export const CHAIN_FACTORIES: readonly ChainFactory[] = ['plateFact', 'sphereFact', 'tesseractFact'];

const MATS: readonly Material[] = ['ore', 'plate', 'sphere', 'tesseract'];
const byValue = (a: Material, b: Material): number => MATERIAL_VALUES[a] - MATERIAL_VALUES[b];
const same = (a: readonly Material[], b: readonly Material[]): boolean => {
  const x = [...a].sort(byValue), y = [...b].sort(byValue);
  return x.length === y.length && x.every((m, i) => m === y[i]);
};

/** Whether these inputs are a recipe of the factory. */
export function isRecipe(type: PieceType, inputs: readonly Material[]): boolean {
  return (FACTORY_RECIPES[type]?.inputs ?? []).some(r => same(r, inputs));
}

export interface ChainRow {
  readonly factory: ChainFactory;
  /** Every material below the product, once each (lowest first): the factory's first recipe. */
  readonly inputs: readonly Material[];
  readonly product: Material;
}

/** Ore to Plate to Sphere to Tesseract: each factory takes one of every lower material. */
export function chainRows(): ChainRow[] {
  return CHAIN_FACTORIES.map(factory => {
    const product = FACTORY_RECIPES[factory]!.product;
    const inputs = MATS.filter(m => MATERIAL_VALUES[m] < MATERIAL_VALUES[product]);
    if (!isRecipe(factory, inputs)) throw new Error(`intro chain: ${inputs.join('+')} is not a ${factory} recipe`);
    return { factory, inputs, product };
  });
}

export interface StandInRow {
  readonly factory: ChainFactory;
  readonly product: Material;
  /** The first recipe: one of every lower material. */
  readonly base: readonly Material[];
  /** The same recipe with one material replaced by a higher one. */
  readonly swapped: readonly Material[];
  /** Which input (index in `swapped`) holds the higher material. */
  readonly at: number;
}

/**
 * One example each: in a Sphere Factory a Plate in the Ore's place (two Plates), in a Tesseract
 * Factory a Sphere in the Plate's place (Ore and two Spheres), as the caption says.
 */
const SWAPS: readonly { factory: ChainFactory; from: Material; to: Material }[] = [
  { factory: 'sphereFact', from: 'ore', to: 'plate' },
  { factory: 'tesseractFact', from: 'plate', to: 'sphere' },
];

export function standInRows(): StandInRow[] {
  const rows = chainRows();
  return SWAPS.map(({ factory, from, to }) => {
    const row = rows.find(r => r.factory === factory)!;
    const at = row.inputs.indexOf(from);
    const swapped = row.inputs.map((m, i) => (i === at ? to : m));
    if (at < 0 || MATERIAL_VALUES[to] <= MATERIAL_VALUES[from] || !isRecipe(factory, swapped)) {
      throw new Error(`intro stand-in: ${swapped.join('+')} is not a ${factory} recipe`);
    }
    return { factory, product: row.product, base: row.inputs, swapped, at };
  });
}

/**
 * The Power Plant's page: what lies in its input (null: nothing) and the Power Tokens it gives
 * (RULES.md "Production": 1, or 2, 5 or 10 for the Ore, Plate or Sphere it uses up).
 */
export function powerRows(): { input: Material | null; tokens: number }[] {
  return [
    { input: null, tokens: POWER_PLANT_BASE_YIELD },
    ...POWER_PLANT_INPUTS.map(m => ({ input: m, tokens: POWER_PLANT_MATERIAL_YIELD[m as Exclude<Material, 'tesseract'>] })),
  ];
}
