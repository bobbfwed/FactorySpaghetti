// The Hard Bot (id 'greedy', called the Smart Bot until 2026-11-28): the strongest computer
// opponent. See docs/SMART_BOT_LOG.md for how it was built and measured; the bot as it was before
// 2026-11-27 is kept for comparison in classic/ (simulator id 'greedy-classic'). The Medium and
// Easy Bots run the same procedure with a level's shortcomings (levelBots.ts).

import type { BotFn } from './botInterface';
import { makeSmartBot } from './smart/smartBot';
import { SMART_STYLE } from './smart/config';

export const chooseAction: BotFn = makeSmartBot(SMART_STYLE);
