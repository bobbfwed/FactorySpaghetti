// One plain sentence per kind of thing a player can tap or pick, saying what it does and what it
// costs or gives (work package E, point 8, after a four-player phone game of the sister game: on a
// phone the first visible line must say what a thing is for). Each is at most LEAD_MAX characters
// and is built from the rules' own numbers (src/engine/config.ts and the Mine rewards), so it can
// never disagree with the engine. The information card shows it right under its title
// (src/ui/game/aboutCard.ts); a tap on a Control Module or the Power Tokens in the tray shows its
// line as the short notice.
//
// Leverage cards have no line here: their face shows the card's own rules text right under the
// name, everywhere a card is shown (src/ui/game/pieces.ts cardFace).

import type { Material, PieceType } from '../engine/config';
import {
  BELT_COST, FACTORY_POWER_COST, FACTORY_RECIPES, MATERIAL_VALUES, PIECE_COUNTS, POWER_PLANT_BASE_YIELD,
  POWER_PLANT_MATERIAL_YIELD, POWER_TOKEN_CAP, cardCost,
} from '../engine/config';
import type { MineSlotReward } from '../engine/rules/mineRewards';
import { BUILDING_NAME, MATERIAL_NAME } from '../session/describe';

/** The longest a lead line may be (characters). */
export const LEAD_MAX = 60;

const cnt = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
/** "Ore", "Plates", "Spheres", "Tesseracts" (Ore has no plural). */
const plural = (m: Material): string => (m === 'ore' ? MATERIAL_NAME[m] : `${MATERIAL_NAME[m]}s`);
const article = (name: string): string => (/^[AEIOU]/i.test(name) ? `an ${name}` : `a ${name}`);
const tokens = (n: number): string => cnt(n, 'Power Token', 'Power Tokens');

/** What a factory takes, short: its one or two materials ("Ore", "Plates and Ore"), or "3 materials". */
function inputWords(type: PieceType): string {
  const r = FACTORY_RECIPES[type];
  if (!r) return '';
  const used = [...new Set(r.inputs.flat())].sort((a, b) => MATERIAL_VALUES[b] - MATERIAL_VALUES[a]);
  if (used.length <= 2) return used.map(plural).join(' and ');
  return `${Math.max(...r.inputs.map(s => s.length))} materials`;
}

/** The line for a kind of board piece: each building type, the Mine and the blank tile. */
export function pieceLead(type: PieceType): string {
  if (type === 'mine') return 'Gives Ore without end to touching buildings and belts.';
  if (type === 'blank') return 'Makes nothing and cannot be claimed; belts cross it.';
  if (type === 'powerPlant') {
    const best = (Object.entries(POWER_PLANT_MATERIAL_YIELD) as [Material, number][]).reduce((a, b) => (b[1] > a[1] ? b : a));
    return `Makes Power Tokens: ${POWER_PLANT_BASE_YIELD}, or up to ${best[1]} with ${article(MATERIAL_NAME[best[0]])} in it.`;
  }
  const r = FACTORY_RECIPES[type];
  if (!r || r.product === 'ore') return `${BUILDING_NAME[type]}.`;
  return `Makes ${plural(r.product)} from ${inputWords(type)}: ${tokens(FACTORY_POWER_COST[r.product])} a run.`;
}

/** A belt. */
export const BELT_LEAD = `Carries Ore or products into inputs; costs ${BELT_COST} from the bank.`;

/** A teleporter, on an input or on the output of a building. */
export function teleporterLead(buffer: 'input' | 'output'): string {
  return buffer === 'output'
    ? 'Sends what the building makes straight to its owner.'
    : 'Lets its owner hand in their own material for this input.';
}

/** A meeple point of a Mine (0 = resource point, 1 = upgrade point), with what it gives. */
export function minePointLead(reward: MineSlotReward | null): string {
  if (reward?.kind === 'credits') return `Gives ${cnt(reward.amount, 'upgrade', 'upgrades')} and a claim at the end of the round.`;
  const what = !reward ? 'nothing'
    : reward.material === 'ore' ? `${reward.amount} Ore` : cnt(reward.amount, MATERIAL_NAME[reward.material], plural(reward.material));
  return `A meeple here gets ${what} at the end of the round.`;
}

/** A stack of board pieces. */
export const STACK_LEAD = 'Board pieces, face down: draw one in step 1 of a turn.';

/** The Leverage deck, with the price of a card now. */
export function deckLead(mineCount: number): string {
  return `Leverage cards: buy the top one for Mines + 1 (now ${cardCost(mineCount)}).`;
}

/** A Control Module in the tray. */
export const CONTROL_MODULE_LEAD = 'Claims a building; it runs when this number is rolled.';

/** The Power Tokens in the player's area. */
export const POWER_TOKEN_LEAD = `Pays for running factories; you may hold up to ${POWER_TOKEN_CAP}.`;

/** Every lead line, by what it is about (for the test and for review). `mineCounts`: the deck's line at each. */
export function allLeads(mineCounts: readonly number[] = [1, 2, 3]): { what: string; text: string }[] {
  const pieces = (Object.keys(PIECE_COUNTS) as PieceType[]).map(t => ({ what: BUILDING_NAME[t], text: pieceLead(t) }));
  return [
    ...pieces,
    { what: 'belt', text: BELT_LEAD },
    { what: 'teleporter on an input', text: teleporterLead('input') },
    { what: 'teleporter on the output', text: teleporterLead('output') },
    { what: 'stack', text: STACK_LEAD },
    ...mineCounts.map(n => ({ what: `Leverage deck, ${cnt(n, 'Mine', 'Mines')}`, text: deckLead(n) })),
    { what: 'Control Module', text: CONTROL_MODULE_LEAD },
    { what: 'Power Tokens', text: POWER_TOKEN_LEAD },
  ];
}
