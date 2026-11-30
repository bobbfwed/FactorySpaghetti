// Config variant for this run only: the round end one player after another, as before
// RULES_CHANGES.md #61 (ROUND_END_PROCEDURE.together off). Compare with a run without it:
//   npm run sim -- --import docs/bot-study/scripts/variant-roundend-one-at-a-time.ts
// (The simulator acts for the pointer player one at a time either way, so the games are the same;
// the variant is there to show it.)
import { ROUND_END_PROCEDURE } from '../../../src/engine/config';
ROUND_END_PROCEDURE.together = false;
export default [];