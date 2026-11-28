// Tutorial mode: live advice for the player's own decisions (see advise.ts), and where the interface
// marks the suggested move (marks.ts).

export { advise, adviceFor, deciding, hasDecision, MAX_REASONS } from './advise';
export { marksFor, hasMarks } from './marks';
export type { Marks } from './marks';
export type { Advice, AdviseOptions } from './types';
