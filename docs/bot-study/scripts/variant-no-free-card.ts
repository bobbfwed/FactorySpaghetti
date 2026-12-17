// Config variant for this run only: no free Leverage card at the end of a round (the rules of 0.70
// in this respect; RULES_CHANGES.md #63 switched off). The baseline for the free-card playtest:
//   npm run sim -- --import docs/bot-study/scripts/variant-no-free-card.ts
import { ROUND_END_CARD } from '../../../src/engine/config';
ROUND_END_CARD.enabled = false;
export default [];
