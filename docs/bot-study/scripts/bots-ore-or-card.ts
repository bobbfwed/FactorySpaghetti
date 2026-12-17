// Two more Hard Bots for this run, under the rules as shipped (RULES_CHANGES.md #68: with their
// round-end Done a player may take 1 Ore plus 1 per Mine in play instead of the free Leverage card,
// ROUND_END_CARD.oreInstead 'minesPlusOne', the default since 2026-12-17; it was the variant script
// variant-ore-instead-mines-plus-one.ts before). The two always choose one way, beside the bots' own
// choice ('auto'); the config is not changed:
//   npm run sim -- --import docs/bot-study/scripts/bots-ore-or-card.ts --bots greedy,greedy-ore,greedy-card
// Combine with variant-ore-instead-one.ts or variant-ore-instead-per-mine.ts for the other amounts.
import { makeSmartBot } from '../../../src/bots/smart/smartBot';
import { SMART_STYLE } from '../../../src/bots/smart/config';
export default [
  { id: 'greedy-ore', label: 'Hard Bot (always Ore)', fn: makeSmartBot({ ...SMART_STYLE, roundEndTake: 'ore' }) },
  { id: 'greedy-card', label: 'Hard Bot (always the card)', fn: makeSmartBot({ ...SMART_STYLE, roundEndTake: 'card' }) },
];
