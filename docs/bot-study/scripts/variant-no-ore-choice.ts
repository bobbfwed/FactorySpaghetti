// Config variant for this run only: the free Leverage card at the end of a round without the choice
// of Ore instead (ROUND_END_CARD.oreInstead 'none': the rules as first released in 0.2.0, before
// RULES_CHANGES.md #68). The baseline for the Ore-instead rule:
//   npm run sim -- --import docs/bot-study/scripts/variant-no-ore-choice.ts
import { ROUND_END_CARD } from '../../../src/engine/config';
ROUND_END_CARD.oreInstead = 'none';
export default [];
