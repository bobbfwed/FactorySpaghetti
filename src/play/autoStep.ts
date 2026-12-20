// Which of my steps the device may press by itself (the countdowns of autoContinue.ts), from the game
// alone: one source for the play controller (the table screen) and the text view. My roll step, and
// my meeple step once no meeple spot is left to choose and "End turn" is listed. Each screen adds
// what only it knows: the play controller marks the step only while nothing is picked up, and the
// text view only while it shows the button the countdown would press.

import type { Action } from '../engine/actions';
import { playersOverHandLimit } from '../engine/rules/handLimit';
import type { GameState, PlayerId } from '../engine/state';
import { activeId } from './info';
import type { AutoStep } from './types';

/** A step whose button the countdown may press, and the name of this step of this turn of this seat. */
export interface AutoStepMark { step: AutoStep; key: string }

/** Names one step of one turn of one seat, for the countdown that presses its button (PlayView.autoStep). */
export function autoKey(step: AutoStep, g: GameState, me: PlayerId): string {
  return `${step}|${g.round}|${g.activePlayerIndex}|${me}`;
}

/**
 * My step whose button the countdown may press now, or null: it is my own turn, nothing comes first
 * (a hand over the limit, an operate-or-skip choice of mine), and either the dice are mine to roll
 * or ending the turn is what is left of the meeple step (`legal`: my legal actions now).
 */
export function autoStepOf(g: GameState, me: PlayerId, legal: readonly Action[]): AutoStepMark | null {
  if (g.gameOver || activeId(g) !== me) return null;
  if (playersOverHandLimit(g).length > 0) return null;
  if (g.pendingFactoryOps.some(e => e.ownerId === me)) return null;
  if (g.phase === 'roll') return { step: 'roll', key: autoKey('roll', g, me) };
  if (g.phase === 'placeMeeple' && !legal.some(a => a.type === 'PLACE_MEEPLE') && legal.some(a => a.type === 'END_TURN')) {
    return { step: 'endTurn', key: autoKey('endTurn', g, me) };
  }
  return null;
}
