// The stacks of rules v0.70 for 2 and 4 players (21 and 32 a stack), before the stacks of
// RULES_CHANGES.md #67. For tests of files and pinned games made with them: set them in place of
// today's for a while (config tables can be changed in place, as a simulator variant does), and put
// today's back afterwards. 3 players kept their stacks; 5 and 6 players did not exist then in a
// pinned game.

import { STACK_COMPOSITION, type StackComposition } from '../config';

type Stacks = [StackComposition, StackComposition, StackComposition];

export const V070_STACKS: Readonly<Record<2 | 4, Stacks>> = {
  2: [
    { plateFact: 6, sphereFact: 3, tesseractFact: 0, powerPlant: 3, blank: 9 },
    { plateFact: 4, sphereFact: 3, tesseractFact: 3, powerPlant: 3, blank: 8 },
    { plateFact: 3, sphereFact: 3, tesseractFact: 3, powerPlant: 2, blank: 10 },
  ],
  4: [
    { plateFact: 9, sphereFact: 4, tesseractFact: 0, powerPlant: 5, blank: 14 },
    { plateFact: 6, sphereFact: 5, tesseractFact: 4, powerPlant: 4, blank: 13 },
    { plateFact: 4, sphereFact: 4, tesseractFact: 5, powerPlant: 3, blank: 16 },
  ],
};

/** Puts the v0.70 stacks of these player counts in place; returns a function that puts today's back. */
export function useV070Stacks(counts: ReadonlyArray<2 | 4> = [2, 4]): () => void {
  const saved = counts.map(n => [n, STACK_COMPOSITION[n].map(s => ({ ...s }))] as const);
  for (const n of counts) STACK_COMPOSITION[n].forEach((s, i) => Object.assign(s, V070_STACKS[n][i]));
  return () => { for (const [n, rows] of saved) STACK_COMPOSITION[n].forEach((s, i) => Object.assign(s, rows[i])); };
}
