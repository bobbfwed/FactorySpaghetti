// Tutorial mode: what the tutor says about one decision. Pure data, no DOM.

import type { Action } from '../engine/actions';

/**
 * One suggestion: the move the game's strongest bot would make for this player now, and why, in
 * the rulebook's words. Every sentence states a fact about the state in front of the player (or
 * says plainly that it is the tutor's judgement).
 */
export interface Advice {
  /** The suggested move, exactly as legalActions lists it (the roll: dice filled in by the host). */
  readonly action: Action;
  /** What to do, in a few words: "Place the Sphere Factory on the marked space". */
  readonly headline: string;
  /** Why, in one to three short sentences. */
  readonly reasons: readonly string[];
  /** A short "plan ahead" line when there is something concrete to aim for, else null. */
  readonly plan: string | null;
  /**
   * The kinds of reasons given, for tests and the interface (never shown): for example
   * 'odds', 'feed:mine', 'bonus:factoryEmpire', 'nothing-special'.
   */
  readonly tags: readonly string[];
}

export interface AdviseOptions {
  /** Display names by seat (engine player id); "Player N" when missing. */
  readonly names?: readonly string[];
}
