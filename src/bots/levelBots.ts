// The Medium Bot (id 'medium') and the Easy Bot (id 'easy'): the Hard Bot's decision procedure
// (smart/smartBot.ts) with a level's human shortcomings, set in smart/config.ts (MEDIUM_STYLE,
// EASY_STYLE). How they were tuned: docs/SMART_BOT_LOG.md, "Hard, Medium and Easy".

import type { BotFn } from './botInterface';
import { makeSmartBot } from './smart/smartBot';
import { EASY_STYLE, MEDIUM_STYLE } from './smart/config';

export const mediumBot: BotFn = makeSmartBot(MEDIUM_STYLE);
export const easyBot: BotFn = makeSmartBot(EASY_STYLE);
