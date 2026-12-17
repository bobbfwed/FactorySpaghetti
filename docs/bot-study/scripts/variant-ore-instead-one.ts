// Config variant for this run only (simulator playtest, never offered to players): with their
// round-end Done a player may take 1 Ore instead of the free Leverage card (RULES_CHANGES.md #63,
// ROUND_END_CARD.oreInstead 'one'; the rule as shipped, #68, gives 1 Ore plus 1 per Mine in play).
// Adds two Hard Bots that always choose one way, beside the bots'
// own choice ('auto'):
//   npm run sim -- --import docs/bot-study/scripts/variant-ore-instead-one.ts --bots greedy,greedy-ore,greedy-card
import { ROUND_END_CARD } from '../../../src/engine/config';
import { makeSmartBot } from '../../../src/bots/smart/smartBot';
import { SMART_STYLE } from '../../../src/bots/smart/config';
ROUND_END_CARD.oreInstead = 'one';
export default [
  { id: 'greedy-ore', label: 'Hard Bot (always Ore)', fn: makeSmartBot({ ...SMART_STYLE, roundEndTake: 'ore' }) },
  { id: 'greedy-card', label: 'Hard Bot (always the card)', fn: makeSmartBot({ ...SMART_STYLE, roundEndTake: 'card' }) },
];
