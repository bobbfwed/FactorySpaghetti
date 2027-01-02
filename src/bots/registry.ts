// Registry of the bots. BOT_TYPES is what the lobby offers: three levels of one decision
// procedure. Every other bot stays for the simulator and for older saves (SIM_ONLY_BOTS); a room
// or save that names one keeps playing with it.

import type { BotFn } from './botInterface';
import { chooseAction as greedyBot, tableBot } from './greedyBot';
import { easyBot, mediumBot } from './levelBots';
import { chooseAction as greedyClassic } from './classic/greedyClassic';
import { chooseAction as randomBot } from './randomBot';
import { STYLE_BOTS } from './styles/profiles';

export interface BotType {
  readonly id: string;
  readonly label: string;
  /** One line in plain words for the lobby (the bots the lobby offers only). */
  readonly description?: string;
  readonly fn: BotFn;
}

/** The levels the lobby offers, easiest first. Ids are stored in rooms and saves: never change them. */
export const BOT_TYPES: readonly BotType[] = [
  { id: 'easy', label: 'Easy Bot', description: 'Plays a small corner of the board and misses things', fn: easyBot },
  { id: 'medium', label: 'Medium Bot', description: 'A steady all-round player', fn: mediumBot },
  // The Smart Bot of 2026-11-28 under a new name; id kept as 'greedy' (saved games store it).
  { id: 'greedy', label: 'Hard Bot', description: 'Plans ahead, plays the whole board, and goes for the Bonus Tesseracts', fn: greedyBot },
];

/**
 * Bots the simulator knows but the lobby does not offer: the six play styles and Random Bot
 * (offered in the lobby until 2026-11-28, so older rooms and saves may name them), and the Smart
 * Bot as it was before 2026-11-27 ('greedy-classic'), kept so every new version can be measured
 * against it, and the Hard Bot with the fixed Leverage card table it used until 2026-12-16
 * ('greedy-table'), kept to measure its card valuation from the position against.
 */
export const SIM_ONLY_BOTS: readonly BotType[] = [
  // Play-style bots (styles/): one shared plan-following procedure, each with its own priorities.
  ...STYLE_BOTS.map(({ style, fn }) => ({ id: style.id, label: style.label, fn })),
  { id: 'random', label: 'Random Bot', fn: randomBot },
  { id: 'greedy-classic', label: 'Smart Bot (classic)', fn: greedyClassic },
  { id: 'greedy-table', label: 'Hard Bot (card table)', fn: tableBot },
];

/** Names bots had in older versions (rooms and saves keep the names given then): the Hard Bot was the Smart Bot. */
export const LEGACY_BOT_LABELS: readonly string[] = ['Smart Bot'];

/**
 * The bot a new bot seat gets, and the one an unknown id plays as. (The stand-in for an away
 * player is session/room.ts STAND_IN_BOT.)
 */
export const DEFAULT_BOT_ID = 'medium';

/** Every bot by id: the lobby's levels and every older or simulator-only bot. Unknown ids play as the Medium Bot. */
export function botById(id: string): BotType {
  return BOT_TYPES.find(b => b.id === id) ?? SIM_ONLY_BOTS.find(b => b.id === id) ?? BOT_TYPES.find(b => b.id === DEFAULT_BOT_ID)!;
}

/** "A Hard Bot", "An Easy Bot": a bot's label with its article, for sentences in the log and on screen. */
export function articled(label: string): string {
  return `${/^[AEIOU]/i.test(label) ? 'An' : 'A'} ${label}`;
}
