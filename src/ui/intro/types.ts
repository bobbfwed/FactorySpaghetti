// The introduction for new players, as plain data (content.ts), in the style of the guide's
// content: scenes of one or two short steps, each a caption under a picture. A picture is either
// the 3D board (an animated example of the guide, figures/types.ts PlayExample: real engine moves,
// drawn and animated by the game's own code) or a flat picture built from the game's own HTML
// pieces (material pictures, dice, Leverage cards).

import type { CardType } from '../../engine/config';
import type { FigModel, PlayExample, PlayStep } from '../guide/figures/types';

/** A flat picture, drawn by flat.ts. */
export type FlatPicture =
  /** The four materials in a row, ending with Tesseracts, and the Tesseracts needed to win. */
  | { readonly k: 'goal' }
  /**
   * What the materials are worth, built up over four steps (the owner's script): 1 = one Ore and
   * its value; 2 = a Plate, then the three Ore it equals; 3 = a Sphere, then two Plates and an
   * Ore, then seven Ore; 4 = the Tesseract. The material the step is about is there first (the owner, 2026-12-28).
   */
  | { readonly k: 'values'; readonly stage: 1 | 2 | 3 | 4 }
  /**
   * From Ore to Tesseract: each factory (its real tile) with the inputs of its first recipe, every
   * material below the one it makes, and what it makes; the Mine gives the Ore. From the engine's
   * recipes (config.FACTORY_RECIPES).
   */
  | { readonly k: 'chain' }
  /**
   * A higher-value material standing in for a lower one: the Sphere Factory and the Tesseract
   * Factory, each with its first recipe and one recipe where a higher material takes a lower one's
   * place (marked). Every row is a recipe of config.FACTORY_RECIPES.
   */
  | { readonly k: 'standIn' }
  /**
   * What a Power Plant gives: one row each for an empty input, Ore, a Plate and a Sphere, with the
   * Power Plant's tile and the Power Tokens it gives (config.POWER_PLANT_BASE_YIELD and
   * POWER_PLANT_MATERIAL_YIELD).
   */
  | { readonly k: 'powerYield' }
  /** The four steps of a turn, numbered, each with what is done in it. */
  | { readonly k: 'turnSteps' }
  /** One die per Mine, and how often each total comes up (computed from the dice). */
  | { readonly k: 'dice'; readonly mines: 1 | 2 | 3 }
  /** Leverage card faces, with the card price for one Mine. */
  | { readonly k: 'cards'; readonly cards: readonly CardType[] }
  /** The end: the game guide button and the tutorial mode bulb. */
  | { readonly k: 'close' }
  /** The Bonus Tesseracts of the game's kind (winning.ts): each card, worth one Tesseract toward winning. */
  | { readonly k: 'bonuses' }
  /** What each Bonus Tesseract goes to, with its threshold (winning.ts bonusRows). */
  | { readonly k: 'bonusRules' }
  /** The Tesseracts to win, Bonus Tesseracts among them (winning.ts winRows). */
  | { readonly k: 'win' };

/**
 * The introduction's version for the number of players of the game it is opened in (winning.ts):
 * 2 to 4 players ('few'), 5 or 6 ('many'), or no game known ('any', which says both).
 */
export type IntroGroup = 'any' | 'few' | 'many';

/** A step's words for one version of the introduction. */
export interface StepWords {
  readonly caption: string;
  /** The caption with the voice's pauses in it (pauses.ts), when it has any. */
  readonly say?: string;
  readonly alt: string;
}

/**
 * One part of a board step: an example step without its caption (the intro step has the caption).
 * `holdMs`: a step without moves (a picture that only lights something) rests this long when the
 * intro step plays, instead of the usual still-step time; one with moves stays this long once played.
 * `cue`: words of the caption; the part waits until the voice reaches them (the clip's index has the times
 * measured when the clip is rendered; without the voice the picture keeps the same times).
 * `pace`: this part's animation takes this share of the introduction's usual time (0.5: twice as fast).
 */
export type BoardPart = Omit<PlayStep, 'caption'> & { readonly holdMs?: number; readonly cue?: string; readonly pace?: number };

export interface IntroStep {
  /** Two short sentences (three where the facts need it), in the rulebook's words. */
  readonly caption: string;
  /** The caption with the voice's pauses in it (pauses.ts), when it has any. */
  readonly say?: string;
  /** What a screen reader says for the picture at the end of the step. */
  readonly alt: string;
  /**
   * On a board scene: the example steps this step plays, one after another (none: the board as the
   * previous step left it). Each move goes through the engine (applyAction).
   */
  readonly parts?: readonly BoardPart[];
  /** Parts that depend on the introduction's version (the number of players). Used instead of `parts`. */
  readonly partsFor?: (group: IntroGroup) => readonly BoardPart[];
  /** On a flat scene: its picture (drawn for the introduction's version: flat.ts). */
  readonly flat?: FlatPicture;
  /** On a flat scene with rows: words of the caption, one for each row, which appears as the voice reaches them. */
  readonly rowCues?: readonly string[];
  /**
   * A step that depends on the number of players: its words for a game of 2 to 4 players and of 5
   * or 6 (caption and alt above are the 'any' version). Each version has its own voice clip.
   */
  readonly variants?: Readonly<Record<Exclude<IntroGroup, 'any'>, StepWords>>;
}

/** How the 3D board of a scene looks for its whole length (an animated example without its steps). */
export type IntroBoard = Omit<PlayExample, 'id' | 'steps' | 'aspect'> & {
  /** On a picture taller than wide (a phone held upright), turn the view this many 60-degree steps (1.5: a quarter turn). */
  readonly portraitTurn?: number;
  /**
   * A board whose start depends on the introduction's version (the number of players: winning.ts),
   * for example the Tesseracts a player holds toward the number that wins. Used instead of `start`.
   */
  readonly startFor?: (group: IntroGroup) => PlayExample['start'];
  /** A close-up of a small thing the board shows, in a corner of the picture, with its name. */
  readonly closeUp?: { readonly model: FigModel; readonly name: string };
};

export interface IntroScene {
  /** Unique; names the scene in tests and in the page. */
  readonly id: string;
  /** A few words shown above the picture. */
  readonly title: string;
  /** The board this scene starts (its steps are board steps), or 'continues' the previous scene's board. */
  readonly board?: IntroBoard | 'continues';
  readonly steps: readonly IntroStep[];
}
