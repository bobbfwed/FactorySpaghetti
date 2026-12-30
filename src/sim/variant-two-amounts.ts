// Config variant for one simulator run: the round-end upgrades as two amounts, as in rules v0.71
// (ROUND_END_UPGRADES.oneBucket off, RULES_CHANGES.md #74). Compare with the same run without it:
//   npm run sim -- --mode mirror --bots greedy --players 4 --seeds 100 --start 1 --import src/sim/variant-two-amounts.ts
import { ROUND_END_UPGRADES } from '../engine/config';
ROUND_END_UPGRADES.oneBucket = false;
export default [];
