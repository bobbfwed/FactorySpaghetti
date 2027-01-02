// Your turn: the overview, the four steps, and the end of a round.

import {
  BELT_COST, CONTROL_MODULE_MAX, GO_BACK_AFTER_ACTIONS, GO_BACK_TO_MEEPLE, GO_BACK_TO_PLACEMENT, INVENTORY_CAP, LEVERAGE_HAND, MAX_CARDS_PLAYED_PER_TURN, MINE_COUNT, PLAY_ON_DRAW_COUNTS_TOWARD_LIMIT,
  PRODUCTION_INCREASE_BUDGET, ROUND_END_TIMEOUT_MS,
} from '../../../engine/config';
import { AUTO_CONTINUE } from '../../../play/autoContinue';
import { roundEndFollowUpMs } from '../../../session/room';
import { W } from '../../../play/words';
import type { Block, Topic } from '../types';
import {
  MINE_NUMBERS, MINE_RESOURCE_REWARD, ORDINAL, amount, cardPriceWords, diceOdds, likeliest, listWords, looks3D, upgradePointWords,
  minePriceWords, percent,
} from './facts';
import { ROLL_FIGURE, TURN_STEPS_FIGURE, UPGRADE_FIGURE } from './figures';
import { PLACE_PLAY_FIGURE, ROLL_PLAY_FIGURE } from './plays';
import { ACTIONS_PLAY_FIGURE, MEEPLE_PLAY_FIGURE, ROUND_END_PLAY_FIGURE, TURN_PLAY_FIGURE } from './morePlays';

const seconds = (ms: number): string => `${Math.round(ms / 1000)} seconds`;

/** "First Mine: 2 Ore. Second Mine: 1 Plate. Third Mine: 1 Sphere." */
export function resourcePointWords(): string {
  return MINE_RESOURCE_REWARD.map((r, i) => `${ORDINAL[i]![0]!.toUpperCase()}${ORDINAL[i]!.slice(1)} Mine: ${amount(r.n, r.material)}.`).join(' ');
}

/** The rewards of a Mine's two meeple points, as table rows. */
export function minePointRows(): string[][] {
  return [
    ['Resource point', resourcePointWords()],
    ['Upgrade point', `**Upgrades**: the number shown on the Mine (${upgradePointWords()}), on top of the 1 per Mine every player gets. It also lets you **claim one building** in your round-end steps.`],
  ];
}

export const turn: Topic = {
  id: 'turn',
  title: 'Your turn at a glance',
  summary: 'The four steps of every turn, and what happens when everyone has had one.',
  blocks: [
    { k: 'p', t: 'Players take turns one after another. Every turn has the same four steps, shown in the turn bar:' },
    {
      k: 'steps', items: [
        '**Place a piece**: draw a board piece and add it to the board. [[step-place|More…]]',
        '**Roll**: roll one die per Mine. Every building whose Control Module matches the total may run. [[step-roll|More…]]',
        '**Actions**: buy and lay belts, buy Leverage cards and Mines, place teleporters, and exchange materials. Press **Done with actions** when finished. [[step-actions|More…]]',
        '**Place meeple** on one of your buildings or on a Mine point, then end your turn. [[step-meeple|More…]]',
      ],
    },
    TURN_STEPS_FIGURE,
    TURN_PLAY_FIGURE,
    { k: 'p', t: `You may play up to **${MAX_CARDS_PLAYED_PER_TURN} Leverage cards** per turn, in any of the four steps of your own turn — even before you place your piece, or after your meeple is down${PLAY_ON_DRAW_COUNTS_TOWARD_LIMIT ? '; a card played as soon as it is drawn counts as one of them' : ''}. Cards are bought in the actions step, with no limit; you may hold at most ${LEVERAGE_HAND.limit} (one more, and you discard one: [[cards#hand-limit|At most ${LEVERAGE_HAND.limit} cards in your hand]]). See [[cards|Leverage cards]].` },
    { k: 'p', t: 'Once the pieces have run out, a turn has no piece to place: it starts at the roll. The round is still played to the end, round-end steps included, and then the game ends. See [[winning#exhausted|When the pieces run out]].' },
    { k: 'p', t: 'When everyone has had a turn, the round ends and all players take their short **round-end steps** at the same time: upgrades, for some a claim, and the building their meeple stands on. See [[round-end|The end of a round]].' },
    { k: 'p', t: 'Each round starts one player further on: the player who went first moves to the end of the order.' },
    { k: 'note', tone: 'tip', t: 'Other players\' rolls can activate your buildings too. If one of your factories is activated (or a Power Plant with your teleporter on its empty input), the game asks you how to run it, even when it is not your turn. See [[production|Production]].' },
  ],
  see: ['step-place', 'round-end'],
};

export const stepPlace: Topic = {
  id: 'step-place',
  title: 'Step 1: Place a piece',
  summary: 'Draw from a stack and add the piece next to the board.',
  blocks: [
    { k: 'p', t: 'If more than one stack is open, first choose which stack to draw from; the open stacks glow. You see the piece only once you have drawn it, and you must place what you drew. If only one stack is open, its top piece is yours to place straight away.' },
    { k: 'p', t: 'Tap a glowing space next to the board, turn the piece until it faces the way you want, and confirm. Any free space that touches the board will do, in any of the six directions.' },
    PLACE_PLAY_FIGURE,
    { k: 'note', tone: 'tip', t: 'Placing a building does not make it yours. It belongs to nobody until a Control Module is on it, and any player may claim it: at the end of a round with their meeple on a Mine\'s upgrade point, or with a Leverage card. See [[claiming|Claiming and upgrading]].' },
    { k: 'p', t: `With the looks ${looks3D()}, a white barrier stands at every input, output, and belt end that connects to nothing. While you turn the piece, before you confirm, the barriers already show what it would connect to there, on the piece and on its neighbors.` },
    ...(GO_BACK_TO_PLACEMENT ? [{ k: 'p' as const, t: 'Not happy with it? Until you roll, **Move the piece** (or **Move the Mine**) gives you the same piece back to place again; it is a convenience of this digital version, not a rule of the printed game.' }] : []),
    { k: 'note', tone: 'tip', t: 'Turn a building so its input faces something useful: a Mine\'s ore exit, another building\'s output, or a spot where your belts can reach it.' },
    { k: 'h', t: 'When a stack runs out' },
    { k: 'p', t: 'When stack 1 becomes empty, the second Mine **drops** into play by itself and stack 2, under it, opens; when stack 2 becomes empty, the third Mine drops and opens stack 3. The next player places that Mine instead of drawing a piece. If the second Mine was bought before stack 1 ran out, nothing drops when it does. See [[mines|Mines]].' },
    { k: 'p', t: 'When all three stacks are empty, the round is finished: every remaining turn starts at the roll (the turn bar shows step 1 struck through), the round-end steps are taken, and then the game ends. A notice says **The pieces have run out: this is the final round.** See [[winning#exhausted|When the pieces run out]].' },
    {
      k: 'details', blocks: [
        { k: 'p', t: 'Choosing a stack is final, even though you only see the piece afterward.' },
        { k: 'p', t: 'A dropped Mine is placed at the start of the next turn, by the player whose turn it is, in place of their piece; or earlier, by a player whose Overstock Supplies pieces come from the stack under it, before those pieces. A Mine needs two free spaces side by side, and either half may touch the board. See [[mines|Mines]].' },
        { k: 'p', t: 'You may play Leverage cards in this step too, before your piece is placed. Scouting Drone only before you draw: once you have drawn from a stack, the drawn piece must be placed first.' },
        { k: 'p', t: 'Pieces can also come from Leverage cards: Overstock Supplies takes the top pieces of the lowest-numbered open stack, and Scouting Drone lets you pick a piece from any open stack. These come on top of your normal piece for the turn.' },
      ],
    },
  ],
  see: ['table', 'mines'],
};

function oddsTable(): Block {
  const dice = MINE_NUMBERS;
  const maxTotal = 6 * MINE_COUNT;
  const odds = dice.map(diceOdds);
  const rows: string[][] = [];
  for (let t = 1; t <= maxTotal; t++) rows.push([String(t), ...odds.map(o => percent(o[t] ?? 0))]);
  return {
    k: 'table', head: ['Total', ...dice.map(d => (d === 1 ? '1 Mine' : `${d} Mines`))], rows,
    caption: 'Chance of each total in one roll',
  };
}

export const stepRoll: Topic = {
  id: 'step-roll',
  title: 'Step 2: Roll the dice',
  summary: 'One die per Mine; matching buildings run, whoever owns them.',
  blocks: [
    { k: 'p', t: `Press **Roll** (the button says how many dice). You roll one die for each Mine on the board: 1 die at the start, 2 once the second Mine is in play, ${MINE_COUNT} once the third is. Online, the host's device rolls for everyone, so nobody can choose their roll.` },
    ROLL_FIGURE,
    { k: 'p', t: 'Every building with a Control Module equal to the total **activates**, whoever owns it:' },
    {
      k: 'list', items: [
        '**Power Plants** run at once and give their owner Power Tokens — except one with its owner\'s teleporter on its empty input: its owner chooses whether to provide a material for more Power Tokens. See [[teleporters#supply|Supplying through a teleporter]].',
        '**Factories** that are able to run ask their owner how to run them, or to **Skip**. Running costs Power Tokens and uses up the inputs. See [[production|Production]].',
      ],
    },
    ROLL_PLAY_FIGURE,
    { k: 'p', t: 'Material also moves along belts and between touching pieces, just before and just after the buildings run. See [[moving#when|When material moves]].' },
    { k: 'h', t: 'Which totals come up', id: 'odds' },
    {
      k: 'table', head: ['Mines', 'Dice', 'Totals', 'Most likely'],
      rows: MINE_NUMBERS.map(m => {
        const best = likeliest(m);
        return [String(m), String(m), `${m} to ${6 * m}`, best.length === 5 * m + 1 ? 'All equally likely' : listWords(best.map(String))];
      }),
    },
    { k: 'p', t: `A Control Module whose number can no longer be rolled stays on its building, but the building will not activate. A 1 cannot be rolled once there are two Mines, and numbers above 12 need the third Mine. Your tray goes up to ${CONTROL_MODULE_MAX}, the highest total of ${MINE_COUNT} dice.` },
    { k: 'details', title: 'The chance of each total', blocks: [oddsTable()] },
  ],
  see: ['production', 'claiming'],
};

export const stepActions: Topic = {
  id: 'step-actions',
  title: 'Step 3: Actions',
  summary: 'Belts, cards, Mines, teleporters, and exchanges, in any order, as often as you can pay.',
  blocks: [
    { k: 'p', t: 'This is the main part of your turn. Do any of these, in any order, as many times as you can pay for:' },
    {
      k: 'table', head: ['What', 'How', 'Price'], rows: [
        ['Lay belts', 'Press **Lay a belt**, tap where the belts start, then where they end. [[belts|Belts]]', 'Free, from your supply'],
        ['Buy a belt', 'Bank: **Belt**', String(BELT_COST)],
        ['Remove a belt', 'Press **Remove**, then tap one of your belts', 'Free. Laid this turn: it comes back to your belts; laid earlier: it goes back to the bank'],
        ['Buy a Leverage card', 'Bank: **Leverage card**', `Number of Mines + 1 (${cardPriceWords()})`],
        ['Play a Leverage card', 'Tap it in your hand, then **Play** (also in the other steps of your turn). [[cards|Leverage cards]]', `Free; at most ${MAX_CARDS_PLAYED_PER_TURN} per turn${PLAY_ON_DRAW_COUNTS_TOWARD_LIMIT ? ', cards played as soon as they are drawn included' : ''}`],
        ['Buy a Mine', 'Bank: **Mine**, then place it like a piece; either half may touch the board. [[mines|Mines]]', minePriceWords()],
        ['Place a teleporter', 'Press the **Teleporters** tile (it reads **Place a teleporter** when you can), then tap an input or the output of one of your buildings (each input of a Sphere or Tesseract Factory is its own spot). [[teleporters|Teleporters]]', 'Teleporters on the board + 1'],
        ['Exchange materials', 'Press a Plate, Sphere, or Tesseract, or the bank\'s **Exchange**, then **Exchange** to confirm. [[bank#exchange|Exchanging]]', 'Free'],
      ],
    },
    ACTIONS_PLAY_FIGURE,
    { k: 'p', t: 'You can buy anything your materials are worth in total: the game pays for you and gives change, keeping your most valuable materials. See [[bank#paying|Paying with change]].' },
    { k: 'h', t: 'Decisions on your buildings come first' },
    { k: 'p', t: 'If your roll activated one of your own buildings and the game asks you about it, decide how to run it (or **Skip**) before anything else. Factories of other players are decided by their owners on their own devices: you can carry on meanwhile, but **Done with actions** waits until they have answered.' },
    { k: 'h', t: 'Finishing' },
    { k: 'p', t: 'Press **Done with actions**. Only then does material move along the belts you laid this turn, so until then you can lay, remove, and re-lay belts as you like. **Take back this turn\'s belts** returns every belt you laid this turn to your supply.' },
    { k: 'note', t: 'You cannot claim buildings in this step except with a Leverage card (Short Sale, Production Increase, or Changing Priorities). Claims normally happen at the end of the round, by players whose meeple is on a Mine\'s upgrade point. See [[claiming|Claiming and upgrading]].' },
    {
      k: 'details', blocks: [
        { k: 'p', t: 'If you bought Overstock Supplies, place all its pieces (and first a dropped Mine that lies on them) before **Done with actions**.' },
        { k: 'p', t: `Upgrades left over from Production Increase (it gives ${PRODUCTION_INCREASE_BUDGET}) can still be spent in step 4 (press **Spend Production Increase** under Upgrades in your area); they are lost when your turn ends.` },
        { k: 'p', t: 'Belts cannot be laid or removed at any other time: not in another step, not in your round-end steps.' },
      ],
    },
  ],
  see: ['belts', 'bank', 'cards'],
};

export const stepMeeple: Topic = {
  id: 'step-meeple',
  title: 'Step 4: Place your meeple',
  summary: 'On one of your buildings, or on a Mine\'s resource or upgrade point.',
  blocks: [
    { k: 'p', t: 'Every turn ends with placing your meeple. If it has anywhere to go, it **must** be placed: your turn cannot end without it. It stays there until the end of the round. Tap a glowing spot and confirm. Then press **End turn**.' },
    { k: 'p', t: `**End turn** counts down ${seconds(AUTO_CONTINUE.endTurnMs)} and then ends your turn by itself, so you have a moment to play a Leverage card${GO_BACK_TO_MEEPLE ? ` or to correct the spot. Placed it in the wrong place? **${W.moveMeeple}**, beside **End turn**, takes your meeple back: every spot it may take glows again, and nothing counts down until you have confirmed a new one. You can do this as often as you like until your turn ends; it is a convenience of this digital version, not a rule of the printed game` : ''}. In Tutorial mode there is no countdown.` },
    ...(GO_BACK_AFTER_ACTIONS ? [{ k: 'p' as const, t: 'Forgot something before placing your meeple, such as breaking a material down? Press **Back to actions**: your actions step comes back exactly as it was before **Done with actions**, and the material that moved goes back too. It is offered until your meeple is placed; it is a convenience of this digital version, not a rule of the printed game.' }] : []),
    {
      k: 'table', head: ['Where', 'What it gives you at the end of the round'], rows: [
        ['One of your buildings', 'In your round-end steps you may load its input from your materials, run it once (even if its number was not rolled), and collect its output. See [[round-end|The end of a round]].'],
        ...minePointRows(),
      ],
    },
    MEEPLE_PLAY_FIGURE,
    { k: 'p', t: `Each Mine point holds one meeple. When you choose a Mine point, the game says what it will give you, for example "Place your meeple on the Mine resource point to gain ${amount(MINE_RESOURCE_REWARD[0]!.n, MINE_RESOURCE_REWARD[0]!.material)} at the end of the round?", and warns you if your limit of ${INVENTORY_CAP} would cut the reward.` },
    {
      k: 'details', blocks: [
        { k: 'p', t: 'A resource point\'s reward depends on which Mine it is — the order in which the Mines came into play — not on how many Mines there are.' },
        { k: 'p', t: `An upgrade point gives the number shown on its Mine: ${upgradePointWords()}. The number of Mines in play does not change it.` },
        { k: 'p', t: `Rewards above your limit of ${INVENTORY_CAP} of a material are lost.` },
        { k: 'p', t: 'Only if there is nowhere for your meeple (every Mine point taken and no building of yours on the board) do you end your turn without placing it: the button then reads **No place for your meeple: end turn**.' },
        { k: 'p', t: 'Your meeple stands in one place per turn. Tapping somewhere that is not a glowing spot puts your choice back; only a glowing spot can be confirmed.' },
      ],
    },
  ],
  see: ['round-end', 'mines'],
};

export const roundEnd: Topic = {
  id: 'round-end',
  title: 'The end of a round',
  summary: 'Upgrades, a claim, and your meeple\'s building, all players at the same time.',
  blocks: [
    { k: 'p', t: 'When the last player of the round has placed their meeple, the round ends:' },
    {
      k: 'steps', items: [
        'Meeples on a Mine\'s resource point collect their reward.',
        `Everyone gets **upgrades**: 1 per Mine in play. A meeple on a Mine's upgrade point adds the number shown on that Mine (${upgradePointWords()}).`,
        'All players take their **round-end steps** **at the same time**. The turn queue shows who is still busy and who has finished.',
        'When everyone is done, every player takes a **free Leverage card** from the deck, in the next round\'s turn order, or **Ore instead** (1 Ore plus 1 per Mine), whichever they chose as they finished. A player who then holds too many cards discards one, and a free Overstock Supplies is placed by its player. Then the next round begins. See [[cards#free-card|A free card at the end of each round]].',
      ],
    },
    { k: 'p', t: 'The results are settled as if the players had gone one after another, in the new turn order (the next round\'s first player first). In practice that means two short waits. A claim waits until every player before you who could still claim has claimed or finished: **${W.menuClaim}** shows the reason until then and becomes available by itself. And you can break down a Tesseract only once the players before you have finished.' },
    { k: 'p', t: 'Bonus Tesseracts and the win are settled in that order too: your upgrades count for the bonus Tesseracts once the players before you have finished, and with the Tesseracts to win you win at that moment, unless one of them wins first. A note beside the instruction says when something of yours waits.' },
    { k: 'h', t: 'In your round-end steps you may' },
    {
      k: 'list', items: [
        'Spend your **upgrades** on any of your buildings, in any order. They are one amount: with 3 Mines in play and your meeple on the first Mine\'s upgrade point you have 3 + 2 = 5. The instruction says how many are left.',
        '**Claim one building**, if your meeple is on a Mine\'s upgrade point. Any of your upgrades pay for it, and you may upgrade first and then claim with the Control Module that came back to your tray. The instruction says so while you may; otherwise tap an unclaimed building to see why you cannot.',
        'If your meeple is on one of your buildings: load its input from your materials, **Run it** once, and **Collect the output** — each optional, in any order. With your teleporter on its input you can also run it by providing materials straight from your inventory.',
        'Exchange materials with the bank.',
      ],
    },
    { k: 'p', t: 'While you take your round-end steps, every building you can do something with glows and shows a small row of symbols above it. Tap the building to open its menu: each entry starts with the same symbol. A building that only waits for Ore from a Mine does not glow: the Ore comes by itself before the next round, so you need not load one.' },
    {
      k: 'icons', items: [
        { icon: 'symRunCollect', label: 'Run and collect: run your meeple\'s building, then collect what it made, in one tap' },
        { icon: 'symRun', label: 'Run your meeple\'s building' },
        { icon: 'symCollect', label: 'Collect its output into your materials' },
        { icon: 'symClaim', label: 'Claim it' },
        { icon: 'symUpgrade', label: 'Upgrade a Control Module on it' },
        { icon: 'symLoad', label: 'Load its input from your materials' },
        { icon: 'hourglass', label: 'Dimmed, with an hourglass: a claim you can make once the players before you have claimed or finished' },
      ],
    },
    { k: 'p', t: '**Run and collect** is offered when the product would wait in the building\'s output; with your teleporter on its output it comes to you anyway, so only **Run it** is offered. The separate **Run it** and **Collect the output** stay in the menu too.' },
    { k: 'p', t: 'An upgrade costs the difference of the two numbers (from a 2 to a 5 costs 3). The module you upgrade to must be in your tray. So with 3 upgrades a 2 can become a 5 at most; if your 3, 4, and 5 are on other buildings, it cannot be upgraded this round. Tapping a building with a Control Module that cannot be rolled says whether it can be upgraded now, and if not, why.' },
    ROUND_END_PLAY_FIGURE,
    UPGRADE_FIGURE,
    { k: 'p', t: `Press **Finish** when you are done; then you wait for the others. Finishing is also where you choose what you get at the end of the round: **${W.roundEndDoneCard}** gives you the top card of the deck, which you see only once it is yours, and **Finish · 3 Ore instead** (the number is 1 plus 1 per Mine in play: 2, 3, or 4) gives you that much Ore from the bank and no card, up to your limit of ${INVENTORY_CAP}. Holding ${INVENTORY_CAP} Ore already, you are not offered the Ore; at the last round end, when the pieces have run out and the game ends, nothing is handed out and the button is just **${W.roundEndDoneTogether}**. Whatever you do not use is lost: upgrades and the claim do not carry over to the next round. If you could still use some, or your claim is still waiting, Finish asks first. See [[claiming|Claiming and upgrading]] for the costs.` },
    { k: 'p', t: `Online, a player's round-end steps end by themselves when their time runs out: ${seconds(ROUND_END_TIMEOUT_MS)} to start with, and always at least ${seconds(roundEndFollowUpMs(ROUND_END_TIMEOUT_MS))} after a move (the host can change this). They then take the Leverage card, not the Ore. Each player has their own countdown, and a move never takes time away.` },
    { k: 'p', t: 'When the last player has finished, the meeples come back and the next round begins.' },
    {
      k: 'details', blocks: [
        { k: 'p', t: 'Order: as a round ends, the player who started it moves to the end of the turn order. The round end is settled in the new order, so the next round\'s first player counts first.' },
        { k: 'p', t: 'Running your meeple\'s building works whether or not its number was rolled. You pay the Power Tokens as usual. A factory whose output is full cannot run: collect first, then run, then collect again if you like.' },
        { k: 'p', t: 'Loading only fills empty input slots; you can never swap or take out what is there. Only a material that keeps a valid recipe possible can go in. See [[factories|Factories and recipes]].' },
        { k: 'p', t: 'Just before the round-end steps, every input that touches a Mine\'s ore exit directly is filled with Ore. After each player\'s round-end steps, material moves along their belts; for a player who finishes early this happens when the players before them have finished.' },
        { k: 'p', t: `Your upgrades are 1 per Mine in play plus, with your meeple on an upgrade point, the number shown on that Mine: ${upgradePointWords()}.` },
        { k: 'p', t: 'In the last round (the pieces have run out) the round-end steps are still taken; the game ends when the last player has finished.' },
      ],
    },
  ],
  see: ['claiming', 'step-meeple', 'online'],
};
