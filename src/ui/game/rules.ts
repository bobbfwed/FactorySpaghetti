// Reference panels: the game log, a compact rules sheet and the bonus cheat sheet. Every number
// comes from the engine's config, so a tuned value shows up here without editing this file.

import type { Material, PieceType } from '../../engine/config';
import { LEVERAGE_HAND, ROUND_END_CARD, ROUND_END_PROCEDURE } from '../../engine/config';
import { oreChoiceOffered, oreInsteadAmount } from '../../engine/rules/cardDeal';
import { recipesInOrder } from '../../play/recipes';
import {
  BELT_COST, FACTORY_POWER_COST, GO_BACK_AFTER_ACTIONS, GO_BACK_TO_MEEPLE, GO_BACK_TO_PLACEMENT, FACTORY_RECIPES, INVENTORY_CAP, MATERIAL_VALUES, MAX_CARDS_PLAYED_PER_TURN,
  MAX_CLAIMS_PER_BUILDING, MINE_COSTS, POWER_PLANT_BASE_YIELD, POWER_PLANT_MATERIAL_YIELD, POWER_TOKEN_CAP, PRODUCTION_INCREASE_BUDGET,
  PLAY_ON_DRAW_CARDS, PLAY_ON_DRAW_COUNTS_TOWARD_LIMIT, bonusesEnabled, cardCost, teleporterCost, tesseractsToWin,
} from '../../engine/config';
import { BUILDING_NAME, CARD_NAME, MATERIAL_NAME } from '../../session/describe';
import { roundEndFollowUpMs } from '../../session/room';
import { MINE_RESOURCE_REWARDS, MINE_UPGRADE_REWARDS } from '../../engine/rules/mineRewards';
import { W } from '../../play/words';
import type { Child } from '../dom';
import { h } from '../dom';
import { icon } from '../icons';
import type { Ctx } from './context';
import { seatHex, seatName } from './context';
import { MATERIAL_ICON } from './pieces';
import { BONUS_KEYS, BONUS_NAME, bonusEarns, bonusUsed, notUsedWords, type BonusKey } from './bonusInfo';
import { SYMBOL_ORDER, SYMBOL_WORDS } from '../../play/tileSymbols';
import { symbolIcon } from './symbolPills';
// The bonus names and their wording live in bonusInfo.ts (the pips, labels and strip use them too).
export { BONUS_NAME, type BonusKey } from './bonusInfo';

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
/** "a", "a or b", "a, b or c". */
const listOr = (items: readonly string[]): string => (items.length <= 1 ? items[0] ?? '' : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`);

export function logList(ctx: Ctx, limit = 60): HTMLElement {
  const lines = ctx.room.log.slice(-limit);
  if (lines.length === 0) return h('p', { class: 'muted', text: 'Nothing has happened yet.' });
  // After the last entry of a roll's move, the line saying what the roll produced.
  const out: { seat: number | null; text: string; note?: boolean }[] = [];
  lines.forEach((e, i) => {
    out.push(e);
    const note = ctx.ui.rollNotes[e.seq];
    if (note && lines[i + 1]?.seq !== e.seq) out.push({ seat: null, text: note, note: true });
  });
  return h('ol', { class: 'tg-log' }, out.reverse().map(e => h('li', e.note ? { class: 'note' } : null,
    h('span', { class: 'sw', style: `background:${e.seat === null ? '#5d5a55' : seatHex(ctx.room, e.seat)}` }),
    h('span', { text: e.text }))));
}

function mats(list: readonly Material[]): Child[] {
  const out: Child[] = [];
  list.forEach((m, i) => {
    if (i > 0) out.push(h('span', { class: 'plus', text: '+' }));
    out.push(icon(MATERIAL_ICON[m], undefined, 'ic small'), h('span', { class: 'sr', text: MATERIAL_NAME[m] }));
  });
  return out;
}

function row(k: Child, v: Child): HTMLElement {
  return h('div', { class: 'tg-rrow' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v));
}

export function rulesSheet(ctx: Ctx): HTMLElement {
  const g = ctx.game;
  const mines = g.mineCount;
  const factories = (Object.entries(FACTORY_RECIPES) as [PieceType, NonNullable<(typeof FACTORY_RECIPES)[PieceType]>][]);
  return h('div', { class: 'tg-rules' },
    h('h3', { text: 'Your turn' }),
    h('ol', { class: 'tg-turnlist' },
      h('li', null, h('b', { text: 'Place a piece' }), ' next to the board, from a stack that is open. Once the pieces have run out, the turn starts at the roll.'
        + (GO_BACK_TO_PLACEMENT ? ' Not happy with it? Move the piece, until you roll.' : '')),
      h('li', null, h('b', { text: 'Roll' }), ` one die per Mine (now ${plural(mines, 'die', 'dice')}). Every building whose Control Module matches the total may run, on anyone's turn.`),
      h('li', null, h('b', { text: 'Actions' }), ': buy and lay belts, buy Leverage cards and Mines, place teleporters, exchange materials. A building of yours the roll activated is run or skipped first.'),
      h('li', null, h('b', { text: 'Place meeple' }), ' on one of your buildings or on a Mine point. If it has anywhere to go, it must be placed.'
        + (GO_BACK_AFTER_ACTIONS ? ' Forgot something? Back to actions, until the meeple is placed.' : '')
        + (GO_BACK_TO_MEEPLE ? ' Wrong place? Move meeple, until your turn ends.' : ''))),
    h('p', { class: 'muted', text: `Leverage cards: play up to ${MAX_CARDS_PLAYED_PER_TURN} per turn, in any of the four steps of your own turn (before or after your meeple is down), never in another player's turn or the round-end steps. Buy them in step 3. Scouting Drone in step 1 only before you draw. ${W.handLimitRule(LEVERAGE_HAND.limit, Math.round(ctx.room.settings.roundEndTimeoutMs / 1000))}` }),
    h('p', { class: 'muted', text: ROUND_END_PROCEDURE.together
      // The round end taken together (#61): everyone at once, settled in turn order.
      ? `End of the round (after everyone has had a turn): all players take their round-end steps at the same time. Each gets ${plural(mines, 'upgrade', 'upgrades')} (1 per Mine), and with their meeple on a Mine's upgrade point that Mine's number as well: one amount for any of their buildings. A meeple on an upgrade point also lets them claim one building with it. They may exchange materials, and load, run and collect the building their meeple stands on. Doing nothing is fine. Claims, bonus Tesseracts and the win are settled in turn order.${ctx.room.settings.roundEndTimeoutMs > 0 ? ` Each player's round-end steps end by themselves when their time runs out: ${Math.round(ctx.room.settings.roundEndTimeoutMs / 1000)} s to start with, and at least ${Math.round(roundEndFollowUpMs(ctx.room.settings.roundEndTimeoutMs) / 1000)} s after each move.` : ''}`
      : `End of the round (after everyone has had a turn): each player in turn gets ${plural(mines, 'upgrade', 'upgrades')} (1 per Mine), and with their meeple on a Mine's upgrade point that Mine's number as well: one amount for any of their buildings. A meeple on an upgrade point also lets them claim one building with it. They may exchange materials, and load, run and collect the building their meeple stands on. Doing nothing is fine.${ctx.room.settings.roundEndTimeoutMs > 0 ? ` A round-end turn ends by itself when its player's time runs out: ${Math.round(ctx.room.settings.roundEndTimeoutMs / 1000)} s to start with, and at least ${Math.round(roundEndFollowUpMs(ctx.room.settings.roundEndTimeoutMs) / 1000)} s after each move.` : ''}` }),
    // The free Leverage card, or Ore instead (#63, #68).
    ROUND_END_CARD.enabled ? h('p', { class: 'muted', attrs: { 'data-free-card': '1' }, text: W.freeCardRule(oreChoiceOffered(), oreChoiceOffered() ? oreInsteadAmount(g) : null) }) : null,
    // The symbols above the lit buildings in your round-end steps (owner's item 13), with their words.
    h('p', { class: 'muted tg-symkey' }, 'Symbols on lit buildings at the end of the round: ',
      SYMBOL_ORDER.flatMap((s, i) => [i > 0 ? ' · ' : '', symbolIcon(s), SYMBOL_WORDS[s]])),

    h('h3', { text: 'Prices' }),
    row([icon('belt'), 'Belt'], String(BELT_COST)),
    row([icon('card'), 'Leverage card'], `Mines + 1 (now ${cardCost(mines)})${ROUND_END_CARD.enabled && oreChoiceOffered() ? '; the free card at the end of a round can be taken as that much Ore instead' : ''}`),
    h('p', { class: 'muted', text: W.playOnDrawRule([...PLAY_ON_DRAW_CARDS].map(c => CARD_NAME[c]))
      + (PLAY_ON_DRAW_COUNTS_TOWARD_LIMIT ? ` They count toward the ${MAX_CARDS_PLAYED_PER_TURN} cards played per turn, but always take effect.` : '') }),
    h('p', { class: 'muted', text: `Leverage deck: ${plural(g.cardDeck.length, 'card', 'cards')}; discard pile: ${plural(g.cardDiscard.length, 'card', 'cards')}. When the deck is empty, the discard pile is shuffled into a new deck; cards run out only when both are empty.` }),    row([icon('mine'), 'Mine'], `${MINE_COSTS.join(' then ')}; either half may touch the board. Mine 2 drops when stack 1 runs out, Mine 3 when stack 2 does: it is placed in the next place-a-piece step, or before Overstock Supplies pieces from the stack under it`),
    row('Meeple on a Mine', `resource point: ${MINE_RESOURCE_REWARDS.map(r => `${r.amount} ${MATERIAL_NAME[r.material]}`).join(' / ')}; upgrade point: ${MINE_UPGRADE_REWARDS.join(' / ')} upgrades more (Mine 1 / 2 / 3) and one claim`),
    row([icon('teleporter'), 'Teleporter'], `teleporters on the board + 1 (now ${teleporterCost(g.globalTeleporterCount)})`),
    h('p', { class: 'muted', text: 'A teleporter cannot be taken back. It returns to its owner (and the price drops) only when they lose their last claim on its building. On an input, it lets you hand over materials of your own when the building runs: you choose which, and nothing is ever taken unless you choose it. If you do not answer in time on another player\'s turn, the building runs only if it can without your materials.' }),
    row('Claim with Control Module M', `M − Mines + 1 upgrades (now M − ${mines - 1})`),
    row('Upgrade', 'new − old Control Module, in upgrades'),
    row('Production Increase', `${PRODUCTION_INCREASE_BUDGET} upgrades`),
    h('div', { class: 'tg-values' }, (Object.keys(MATERIAL_VALUES) as Material[]).map(m =>
      h('span', { class: 'tg-count' }, icon(MATERIAL_ICON[m]), h('span', { text: MATERIAL_NAME[m] }), h('b', { class: 'num', text: String(MATERIAL_VALUES[m]) })))),
    h('p', { class: 'muted', text: `Prices are paid in material value, with change: you can buy whatever your materials are worth in total, and the game hands in materials so you keep the highest ones, giving change in smaller materials. Change that does not fit under your limit of ${INVENTORY_CAP} is lost. Exchange (in your actions step or your round-end steps) breaks a material down into smaller ones.` }),

    h('h3', { text: 'Belts' }),
    h('p', { class: 'muted', text: 'A belt needs at least two connection points between its two ends, counted the short way round the piece (a spot with no hole still counts as one). So a belt cannot run along one edge or cut across a single corner. Each connection point holds one belt.' }),
    h('p', { class: 'muted', text: 'Only one belt facing a Mine ore exit may be placed per turn. No material passes through a belt end that faces the input or output of a building claimed only by other players, and no new belt may end there.' }),

    h('h3', { text: 'Factories' }),
    factories.map(([type, r]) => {
      const product = r.product as Exclude<Material, 'ore'>;
      const power = FACTORY_POWER_COST[product];
      return h('div', { class: 'tg-recipe' },
        h('b', { text: BUILDING_NAME[type] }),
        h('div', { class: 'ins' }, recipesInOrder(type).map((set, i) => h('span', { class: 'set' }, i > 0 ? h('span', { class: 'or', text: 'or' }) : null, mats(set)))),
        h('div', { class: 'out' }, icon('power', undefined, 'ic small'), h('span', { text: `${power} → 1 ` }), icon(MATERIAL_ICON[product], undefined, 'ic small'),
          h('span', { class: 'sr', text: MATERIAL_NAME[product] })));
    }),
    h('h3', { text: 'Power Plant' }),
    row('Nothing in its input', `+${POWER_PLANT_BASE_YIELD}`),
    (Object.keys(POWER_PLANT_MATERIAL_YIELD) as (keyof typeof POWER_PLANT_MATERIAL_YIELD)[]).map(m =>
      row([icon(MATERIAL_ICON[m], undefined, 'ic small'), MATERIAL_NAME[m]], `+${POWER_PLANT_MATERIAL_YIELD[m]}`)),
    h('p', { class: 'muted', text: 'A Power Plant runs by itself when its number is rolled, except one with your teleporter on its empty input: then you choose to run it as it is or to provide one material for more Power Tokens.' }),

    h('h3', { text: 'Limits' }),
    row('Each material', `${INVENTORY_CAP}`),
    row('Power Tokens', `${POWER_TOKEN_CAP}`),
    outputBufferRow(g),
    row('Leverage cards in your hand', `at most ${LEVERAGE_HAND.limit}`),
    row('Leverage cards played per turn',`${MAX_CARDS_PLAYED_PER_TURN}${PLAY_ON_DRAW_COUNTS_TOWARD_LIMIT ? ' (cards played as soon as drawn count)' : ''}; buy any number`),
    row('Your claims on one building', String(MAX_CLAIMS_PER_BUILDING)),

    h('h3', { text: 'How to win' }),
    h('p', { text: winWords(g) }));
}

/** The rules sheet's "How to win" for this game: its Tesseracts to win and the bonuses not used. */
export function winWords(g: Pick<Ctx['game'], 'playerCount'>): string {
  const unused = BONUS_KEYS.filter(k => !bonusUsed(g, k)).map(k => BONUS_NAME[k]);
  const notUsed = unused.length === 0 ? '' : `; ${listOr(unused)} ${unused.length === 1 ? 'is' : 'are'} not used with ${g.playerCount} players`;
  return `Show ${tesseractsToWin(g.playerCount)} Tesseracts on your own turn (face-up bonus cards count${notUsed}). If the board pieces run out, the round is finished and the most material value wins.`;
}

/** The output buffer's size, read from a building on the board (the engine builds every output buffer the same). */
function outputBufferRow(g: Ctx['game']): Child {
  const n = g.board.find(p => p.output && p.type !== 'mine')?.output?.slots.length;
  return n === undefined ? null : row('Output buffer', plural(n, 'material', 'materials'));
}

export function bonusSheet(ctx: Ctx): HTMLElement {
  const g = ctx.game;
  if (!bonusesEnabled) return h('p', { class: 'muted', text: 'Bonus Tesseracts are switched off in this game.' });
  const holder = (k: BonusKey): number | null => {
    const p = g.players.find(x => x.bonusTesseracts[k]);
    return p ? p.id : null;
  };
  // A bonus not used in this game (Belt Weaver with 5 or 6 players) keeps its place, marked as such.
  const rows: { k: BonusKey; used: boolean; text: string }[] = BONUS_KEYS.map(k => {
    const used = bonusUsed(g, k);
    return { k, used, text: used ? bonusEarns(k) : `${notUsedWords(k)}: nobody can hold it in this game.` };
  });
  return h('div', { class: 'tg-bonuses' },
    h('p', { class: 'muted', text: 'Each bonus card counts as one Tesseract toward winning while it lies face-up in front of you. It moves the moment someone beats the holder.' }),
    rows.map(r => {
      const who = holder(r.k);
      return h('div', { class: `tg-bonus well${r.used ? '' : ' unused'}`, attrs: { 'data-bonus-row': r.k } },
        h('div', { class: 'hd' }, icon('tess'), h('b', { text: BONUS_NAME[r.k] }),
          h('span', { class: 'who', style: who !== null ? `--seat:${seatHex(ctx.room, who)}` : '' },
            who !== null ? h('span', { class: 'sw' }) : null, !r.used ? 'Not used' : who !== null ? (who === ctx.me ? 'You' : seatName(ctx.room, who)) : 'Nobody yet')),
        h('p', { text: r.text }));
    }));
}
