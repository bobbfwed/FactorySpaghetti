// Tutorial mode: live advice for the player's own decisions (see advise.ts), and where the interface
// marks the suggested move (marks.ts); a belt that starts a line is advised as the whole line (line.ts).

export { advise, adviceFor, deciding, hasDecision, othersDeciding, MAX_REASONS } from './advise';
export { marksFor, hasMarks } from './marks';
export type { Marks } from './marks';
export { lineMoves } from './line';
export type { BeltLine, LineBelt } from './line';
export type { Advice, AdviseOptions } from './types';
