// Checks that what the tutor says is true, worked out independently of the tutor's own code: the
// dice odds by counting every roll, the Bonus Tesseracts by applying the move.

import { expect } from 'vitest';
import type { GameState, PlayerId } from '../../engine/state';
import type { Advice } from '..';
import { applyAction } from '../../engine';

/** Rolls of `dice` dice (6^dice in all) that sum to `module`, counted one by one. */
export function countRolls(module: number, dice: number): number {
  let n = 0;
  const rec = (d: number, sum: number): void => {
    if (d === 0) { if (sum === module) n++; return; }
    for (let f = 1; f <= 6; f++) rec(d - 1, sum + f);
  };
  rec(dice, 0);
  return n;
}

const diceOf = (total: number): number => Math.round(Math.log(total) / Math.log(6));

/** Every dice figure in `text` agrees with counting the rolls; returns how many were checked. */
export function checkDice(text: string, mines: number): number {
  let n = 0;
  for (const m of text.matchAll(/(\d+) (?:runs|comes up) on (\d+) of (\d+) rolls/g)) {
    expect(countRolls(Number(m[1]), diceOf(Number(m[3]))), text).toBe(Number(m[2]));
    n++;
  }
  for (const m of text.matchAll(/Control Module (\d+) runs on 1 roll in 6/g)) {
    expect(countRolls(Number(m[1]), 1), text).toBe(1);
    expect(mines, text).toBe(1);
    n++;
  }
  for (const m of text.matchAll(/(\d+) can never be rolled with (\d) Mines?/g)) {
    expect(countRolls(Number(m[1]), Number(m[2])), text).toBe(0);
    n++;
  }
  for (const m of text.matchAll(/Neither (\d+) nor (\d+) can be rolled with (\d) Mines?/g)) {
    expect(countRolls(Number(m[1]), Number(m[3])), text).toBe(0);
    expect(countRolls(Number(m[2]), Number(m[3])), text).toBe(0);
    n++;
  }
  return n;
}

const BONUS: Array<['investor' | 'factoryEmpire' | 'beltWeaver', string]> = [
  ['investor', 'The Investor'], ['factoryEmpire', 'Factory Empire'], ['beltWeaver', 'Belt Weaver'],
];

/** "You take <bonus>" is said exactly when applying the move hands that Bonus Tesseract to the player. */
export function checkBonus(s: GameState, me: PlayerId, a: Advice): void {
  if (a.action.type === 'ROLL_DICE') return;
  const r = applyAction(s, a.action);
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  const text = a.reasons.join(' ');
  for (const [k, name] of BONUS) {
    const gained = !s.players[me]!.bonusTesseracts[k] && r.state.players[me]!.bonusTesseracts[k];
    const says = new RegExp(`(?<!would )take ${name}, a Bonus Tesseract`).test(text);
    if (a.reasons.length < 3 || gained) expect(says, `${name}: ${text}`).toBe(gained);
  }
}
