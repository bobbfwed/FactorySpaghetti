// Tutorial mode: what the tutor says about one decision. Pure data, no DOM.

import type { Action } from '../engine/actions';
import type { BeltLine } from './line';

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
  /**
   * When the suggested move (a belt, or a belt to buy) starts a line of two or more belts the tutor
   * would lay this turn: the whole line, laid with two taps (its start, then its far end) and the
   * route's Place button. `action` stays the bot's one move; the headline and the marks are for the
   * line. Absent otherwise.
   */
  readonly line?: BeltLine;
}

export interface AdviseOptions {
  /** Display names by seat (engine player id); "Player N" when missing. */
  readonly names?: readonly string[];
}
