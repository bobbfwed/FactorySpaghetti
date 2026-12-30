// Mines, bonus Tesseracts, winning, and playing online.

import {
  BONUS_THRESHOLDS, FACTORY_OP_TIMEOUT_MS, LEVERAGE_HAND, MATERIAL_VALUES, MINE_COSTS, ROUND_END_TIMEOUT_MS, STEP_TIMEOUT_MS,
  bonusesEnabled, type BonusKind,
} from '../../../engine/config';
import { defaultSettings, roundEndFollowUpMs, stepFollowUpMs } from '../../../session/room';
import { BOT_TYPES } from '../../../bots/registry';
import { LOBBY_HOLD_MS } from '../../../session/hostSession';
import { HIDDEN_HOST_WAIT_MS } from '../../../online/onlineRoom';
import { NEW_GAME_THEME, THEMES, themeInfo } from '../../../themes';
import { INTRO_LOOK } from '../../intro/look';
import type { Topic } from '../types';
import { minePointRows } from './turn';
import { MINE_FIGURE, MINE_REWARDS_FIGURE, TESSERACT_COUNT_FIGURE } from './figures';
import { BONUS_PLAY_FIGURE, MINE_DROP_PLAY_FIGURE, WIN_PLAY_FIGURE } from './morePlays';
import {
  MATERIALS, MATERIAL_NAME, ORDINAL, bonusNotUsedCounts, bonusesNotUsedWords, cardPriceWords, listWords, minePriceWords, playersWords,
  toWinWords, upgradePointWords,
} from './facts';

const secs = (ms: number): string => `${Math.round(ms / 1000)} seconds`;

/** " Not used with 5 or 6 players." after a bonus's rule, or '' for a bonus used in every game. */
function notUsedTail(kind: BonusKind): string {
  const counts = bonusNotUsedCounts(kind);
  return counts.length ? ` Not used with ${playersWords(counts)}.` : '';
}

export const mines: Topic = {
  id: 'mines',
  title: 'Mines',
  summary: 'Ore, dice, buying a Mine, and Mines that drop by themselves.',
  blocks: [
    { k: 'p', t: 'Mines give out Ore without end. The number of Mines on the board also sets:' },
    {
      k: 'list', items: [
        'how many dice are rolled: one per Mine;',
        `the price of a Leverage card: Mines + 1 (${cardPriceWords()});`,
        'the lowest Control Module you may place on a building (the claim floor);',
        'how many free upgrades everyone gets at the end of each round;',
        'how many Plates Mine Inspection gives.',
      ],
    },
    { k: 'h', t: 'Bringing the next Mine into play', id: 'next' },
    {
      k: 'list', items: [
        `**Buy it** in your actions step: ${minePriceWords()}. You place it at once, next to the board.`,
        '**It drops** when the stack before it runs out (the second Mine when stack 1 runs out, the third when stack 2 does): it comes into play by itself, and the next player places it instead of drawing a piece. If someone gets Overstock Supplies before that, they place the Mine first, then their pieces from the stack under it. Nothing comes off that stack until the Mine is on the board, not even with Scouting Drone.',
      ],
    },
    { k: 'p', t: 'Either way the stack under that Mine opens, and from then on everyone rolls one more die.' },
    MINE_DROP_PLAY_FIGURE,
    { k: 'h', t: 'Meeple points', id: 'points' },
    { k: 'p', t: 'Each Mine has a resource point and an upgrade point, each with room for one meeple. They pay out at the end of the round:' },
    MINE_FIGURE,
    { k: 'table', head: ['Point', 'Gives'], rows: minePointRows() },
    MINE_REWARDS_FIGURE,
    { k: 'p', t: `Each Mine's upgrade point gives the number shown on it (${upgradePointWords()}), however many Mines are in play.` },
    { k: 'h', t: 'Placing a Mine', id: 'placing' },
    { k: 'p', t: 'A Mine covers two spaces side by side: its larger half, with ore exits all round, and its smaller half. **Either half may touch the board**, as long as both spaces are free. Tap the glowing space for its larger half (spaces one step further out glow too, for placings where only the smaller half touches), then turn it with the turn button until it lies the way you want, and confirm.' },
    {
      k: 'details', blocks: [
        { k: 'p', t: 'Where Ore comes out: see [[belts#points|Which points take a belt]].' },
        { k: 'p', t: 'You cannot buy a Mine while a dropped Mine is still waiting to be placed.' },
        { k: 'p', t: 'Mines can never be removed.' },
        { k: 'p', t: `Buying the ${ORDINAL[1]} Mine for ${MINE_COSTS[0]} is often cheaper than waiting for stack 1 to run out — but it also opens a new stack for everyone, and changes which totals come up. See [[step-roll#odds|Which totals come up]].` },
      ],
    },
  ],
  see: ['step-roll', 'step-meeple', 'claiming'],
};

export const bonuses: Topic = {
  id: 'bonuses',
  title: 'Bonus Tesseracts',
  summary: `Three bonus cards, each worth one Tesseract toward winning. ${bonusesNotUsedWords()}`.trimEnd(),
  blocks: [
    ...(bonusesEnabled ? [] : [{ k: 'note' as const, tone: 'warn' as const, t: 'Bonus Tesseracts are switched off in this version of the game.' }]),
    { k: 'p', t: 'Three bonus cards each count as one Tesseract toward winning, for as long as you hold them. They are not materials: you cannot spend or exchange them, and they are worth nothing in the material-value count at the end.' },
    ...(bonusesNotUsedWords() ? [{ k: 'p' as const, t: `${bonusesNotUsedWords()} Nobody can hold it in those games, so there a player holds at most two bonus cards and every win needs at least one Tesseract they made.` }] : []),
    TESSERACT_COUNT_FIGURE,
    {
      k: 'table', head: ['Bonus', 'Who holds it'], rows: [
        ['The Investor', `The player with the highest Control Module on any building, if it is at least ${BONUS_THRESHOLDS.investor}.${notUsedTail('investor')}`],
        ['Belt Weaver', `The player with the longest unbroken chain of their own belts, from a Mine or the output of a building they have claimed to the input of a building they have claimed — at least ${BONUS_THRESHOLDS.beltWeaver} belts.${notUsedTail('beltWeaver')}`],
        ['Factory Empire', `The player with the most buildings claimed (several modules on one building count once) — at least ${BONUS_THRESHOLDS.factoryEmpire}.${notUsedTail('factoryEmpire')}`],
      ],
    },
    { k: 'p', t: 'The game checks after every move and hands a card over the moment someone beats its holder — even in the middle of another player\'s turn. The **Bonuses** tab shows who holds each one.' },
    { k: 'p', t: 'On the screen, every player\'s Tesseracts are green stars with a gold edge: first the ones they made, then one per bonus card, with the card\'s first letter under it (I, B or F). The bonus cards a player holds also hang under their name at the top of the screen (on a computer, the three cards at the top left show every holder). Tap one to see what earns it and where each player stands.' },
    BONUS_PLAY_FIGURE,
    {
      k: 'details', blocks: [
        { k: 'p', t: 'Ties: the holder keeps the card. If nobody held it yet and several players qualify at once, the player in the earliest seat (the order of the seats in the lobby) gets it.' },
        { k: 'p', t: 'Belt Weaver follows the way material travels. A chain runs from a Mine or the output of a building you have claimed to the input of a building you have claimed, and may continue through that building, from its input on to its output; the building itself does not count. Buildings of yours that touch directly (an output against an input) pass the chain on to the next. A chain ends only at the input of a building you have claimed: belts that do not reach one yet count for nothing, and so do belts from one input to another. A teleporter breaks the chain where it sits: belts leading into a teleported input, or out of a teleported output, do not count. A belt counts only where material can travel along it, so only into a building that can take that material: Plates into a Plate Factory, for example, count for nothing.' },
        { k: 'note', tone: 'example', t: 'Eight of your belts run from a Mine into your Plate Factory, and one more from its output into your Tesseract Factory: a chain of 9 belts. Four more belts from a Mine into your Tesseract Factory\'s second input are a chain of their own (4): a chain never goes from one input of a building out through another input.' },
        { k: 'p', t: 'The Investor counts any Control Module on a building, even one whose number cannot be rolled yet.' },
        { k: 'p', t: 'A bonus counts only while you hold it. Losing the lead loses the card at once.' },
      ],
    },
  ],
  see: ['winning', 'belts', 'claiming'],
};

export const winning: Topic = {
  id: 'winning',
  title: 'Winning and the end of the game',
  summary: `${toWinWords()} on your own turn — or the most valuable materials when the pieces run out.`,
  blocks: [
    { k: 'p', t: `You win the moment you hold **${toWinWords()}** — in your materials plus your bonus cards — during your own turn, your round-end steps included. The game checks after every move; there is nothing to announce.` },
    WIN_PLAY_FIGURE,
    { k: 'p', t: 'Tesseracts that reach you on someone else\'s turn, for example through an output teleporter, count as soon as your next turn (or your round-end steps) begins and you make a move.' },
    { k: 'p', t: 'At the end of a round all players take their round-end steps at the same time, but the win is settled in turn order: with the Tesseracts to win you win once the players before you have finished, unless one of them wins first. See [[round-end|The end of a round]].' },
    { k: 'h', t: 'When the pieces run out', id: 'exhausted' },
    { k: 'p', t: 'When all three stacks are empty (and no Mine is waiting to be placed), the round is finished: the notice **The pieces have run out: this is the final round** appears, every player still to play takes their turn — starting at the roll, since there is nothing to place — and the round-end steps are taken. You can still win with Tesseracts in those last turns.' },
    { k: 'p', t: `When the last player has finished their round-end steps the game ends, and the player whose materials are worth the most wins: ${listWords(MATERIALS.map(m => `${MATERIAL_NAME[m]} ${MATERIAL_VALUES[m]}`))}. Bonus cards add nothing to this total. The game-over card says the game was won on points because the pieces ran out.` },
    {
      k: 'details', title: 'Tie-breaks', blocks: [
        { k: 'p', t: 'If players are level, the game compares, in this order, until one is ahead:' },
        {
          k: 'steps', items: [
            'The most material value.',
            'The most Tesseracts, bonus cards included.',
            'The most Spheres.',
            'The most Plates.',
            'The most Ore.',
            'Who comes earliest in the turn order the last round end used.',
          ],
        },
        { k: 'p', t: 'Only if they are still level do they share the win — which the last step makes impossible in practice.' },
        { k: 'p', t: 'The Mine points pay out at the end of the last round as usual, before the round-end steps.' },
        { k: 'p', t: 'Whether the pieces have run out is checked when a round ends, before the free Leverage cards are handed out. If the pieces of a free Overstock Supplies use up the last ones, one more full round is played, and the game ends at its end. See [[cards#free-card|A free card at the end of each round]].' },
      ],
    },
  ],
  see: ['bonuses', 'goal'],
};

const st = defaultSettings();

export const online: Topic = {
  id: 'online',
  title: 'Playing online, saving and resuming',
  summary: 'Room codes, saves, away players, the host, timers, bots and the look of the board.',
  blocks: [
    { k: 'h', t: 'Room codes and invite links', id: 'codes' },
    { k: 'p', t: 'The host\'s browser runs the game. The others connect to it directly over the internet, using the 5-letter room code to find it. **Copy invite link** in the lobby gives a link that opens the game with the code already filled in.' },
    { k: 'p', t: 'The host\'s device rolls every die and checks every move, so all devices see the same game and nobody can make a move the rules do not allow.' },
    { k: 'p', t: 'Everyone plays the same version of the game. If yours differs from the host\'s, joining says which two versions they are (or that your copies of one version differ): everyone refreshes the page, then joins again.' },
    { k: 'p', t: 'If you open the game again in another tab or on another device, that one takes over your seat, and the first one says so and offers **Play here instead**. The host\'s own device does not get a second seat.' },
    { k: 'h', t: 'Saving and resuming', id: 'saving' },
    { k: 'p', t: 'The game saves itself on your device after every move. The start menu lists your saved games: press **Resume**.' },
    { k: 'p', t: 'To carry a game to another device, or to a friend, use the game menu: **Copy save link**, **Download save file** or **Share save…**. On the other device, open the link, or choose **Load a save (link or file)** on the start menu.' },
    { k: 'p', t: 'A resumed online game opens in the lobby. Players get their seat back by joining with the same name as before; the host can also hand an empty seat to someone waiting, or to a bot. The host presses **Continue game** when ready.' },
    { k: 'h', t: 'If someone drops out', id: 'away' },
    { k: 'p', t: `In the lobby, a player whose connection drops keeps their seat, name and **Ready** for ${secs(LOBBY_HOLD_MS)}, shown as not connected; coming back in time gives the same seat. After that the seat opens again.` },
    { k: 'p', t: 'If the host stops answering, a button you pressed says **Sending…**; a few seconds later the screen says **Not connected**, and your device joins again by itself, keeping your seat and sending your press again. Nobody else is told.' },
    { k: 'p', t: `If a player loses their connection, their seat keeps everything. The host chooses what happens: a bot plays the seat until the player comes back (by default after ${secs(st.awayGraceMs)}), or the game waits for them.` },
    { k: 'p', t: 'The host does not have to wait: **Remove player** on an away player\'s seat lets a bot play it at once. The host can remove any other player at any time the same way (tap their seat to find the button). A removed player is not banned: if they join again with the room code, they get their seat back.' },
    { k: 'p', t: 'If the host leaves, another player takes over as host by themselves, under the same room code, and the game carries on. If nobody hosting can be reached, your device still holds the game, and you can host it from your copy.' },
    { k: 'p', t: `If the host's phone locks or switches to another app, the others wait up to ${secs(HIDDEN_HOST_WAIT_MS)} for it to come back before another player takes over. A host that comes back after someone took over joins that game as a player, with its seat back: there is never a second game.` },
    { k: 'h', t: 'Autoplay' },
    { k: 'p', t: '**Autoplay my seat** in the game menu lets a bot on your device play for you. **Take my seat back** to play again.' },
    { k: 'h', t: 'Timers', id: 'timers' },
    {
      k: 'table', head: ['Timer', 'Normally', 'What it does'], rows: [
        ['Operate timer', secs(FACTORY_OP_TIMEOUT_MS), 'Time to answer for a building of yours activated on someone else\'s turn. When it runs out, the building runs only if it can without your materials, and is skipped otherwise; nothing is taken from your inventory. In a solo game it is off unless you switch it on in the set-up.'],
        ['Round-end timer', `${secs(ROUND_END_TIMEOUT_MS)}, and at least ${secs(roundEndFollowUpMs(ROUND_END_TIMEOUT_MS))} after each move`, `Your round-end steps end by themselves when your time runs out (each player has their own countdown), and free upgrades and Mine credits you have not used are lost. A move never takes time away: you keep what is left, and have at least the shorter time after each move. The full time is also how long you have to choose a card to discard when you hold more than ${LEVERAGE_HAND.limit} Leverage cards; then one is discarded at random. In a solo game it is off unless you switch it on in the set-up.`],
        ['Time limit for each step', `${secs(STEP_TIMEOUT_MS)} for each step; ${secs(stepFollowUpMs(STEP_TIMEOUT_MS))} after one of yours has run out, until you move again (your actions always start with the full time)`, 'Everything else you do on your own turn: the setup claims, the roll, placing a piece, each of your actions and the meeple. Each move you make starts it again. When it runs out, the game makes the simplest move for you: it rolls the dice, ends your actions (nothing is bought or built for you), or makes the claim or places the piece or meeple as a bot would. The rest of that turn is still yours: the full time for your actions, the shorter time for the other steps. In a solo game it is off unless you switch it on in the set-up.'],
        ['If a player drops', `A bot takes over after ${secs(st.awayGraceMs)}`, 'Or the game waits for the player to come back: their steps are not timed, but the operate and round-end timers still apply to their seat.'],
      ],
    },
    { k: 'p', t: 'The host sets the three timers and the wait for a dropped player in the lobby, and can switch the timers off (the time limit for each step can be set from 40 seconds to 5 minutes). A saved game keeps its own timers; the host can change them in the lobby of the resumed game, before pressing **Continue game**.' },
    { k: 'note', tone: 'warn', t: 'Timers keep counting while this guide is open, and the game carries on underneath it. If the game is waiting for you, close the guide to answer.' },
    { k: 'p', t: 'A solo game can wait for you: **Pause game** in the game menu stops the bots and every timer until you press **Resume**. A solo game also pauses by itself when you switch to another app or tab or the screen turns off.' },
    { k: 'h', t: 'Bots', id: 'bots' },
    { k: 'p', t: 'Bots follow the same rules and choose from the same legal moves as you. In the lobby (and on the solo **Game set-up** screen) the host chooses the level of each bot seat with the **Easy**, **Medium** and **Hard** buttons on the seat:' },
    { k: 'list', items: BOT_TYPES.map(b => `**${b.label}**: ${b.description ?? ''}.`) },
    { k: 'p', t: 'During the game the host can change a bot\'s level at any time: tap the bot\'s seat and choose **Easy**, **Medium** or **Hard**. The bot plays its next move at the new level.' },
    { k: 'p', t: 'A new bot seat gets a **Medium Bot**, and a Medium Bot also plays for a player who drops out or is removed by the host. The host can give that seat an easier or harder bot the same way, by tapping the player\'s seat; when the player comes back, the seat is theirs again. A saved game from an earlier version keeps the bots it was saved with.' },
    { k: 'p', t: 'A bot seat is named after its level ("Hard Bot", "Hard Bot 2"), numbered when there are several of a level. **Bot speed** (Instant, Fast or Normal) sets how quickly bots move; on Normal you see each of their moves on the table.' },
    { k: 'h', t: 'Look of the board', id: 'look' },
    { k: 'p', t: `The host chooses the **Look of the board** for everyone in the lobby (in a solo game, on the **Game set-up** screen), and can change it at any time in the game menu. It changes only how the pieces are drawn, never the rules. The pictures in this guide have the look of your game; the introduction always shows **${themeInfo(INTRO_LOOK).name}**. New games start with **${themeInfo(NEW_GAME_THEME).name}**, or with the look you chose last as a host. A saved game keeps its look; one saved before there were looks keeps the 3D-printed pieces.` },
    { k: 'list', items: THEMES.map(t => `**${t.name}**: ${t.blurb}`) },
    { k: 'h', t: 'Replays and rules problems', id: 'replays' },
    { k: 'p', t: 'The game menu can **Save replay** and **Watch this game again**; **Watch a replay** on the start menu opens a saved replay. If you think the game applied a rule wrongly, **Report a rules problem** writes a file with the game and your note. It sends nothing anywhere; pass the file to the game\'s designer.' },
    { k: 'h', t: 'Installing', id: 'install' },
    { k: 'p', t: '**Install app** on the start menu adds the game to your home screen. After one visit, a solo game works without a connection.' },
  ],
  see: ['starting', 'screen'],
};
