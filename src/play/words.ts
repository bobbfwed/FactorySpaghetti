// Every player-facing string the play controller produces, in rulebook words.
// Kept in one module so the wording can be reviewed (and later translated) in one place.
// Never put internal names here (phase names, action type names, piece or card ids).

import type { CardType, Material, PieceType } from '../engine/config';
import { INVENTORY_CAP, MAX_CARDS_PLAYED_PER_TURN, POWER_TOKEN_CAP } from '../engine/config';
import { moduleBelowFloor } from '../engine';
import { BUILDING_NAME, CARD_NAME, MATERIAL_NAME } from '../session/describe';

export { CARD_NAME, MATERIAL_NAME };

/** "Plate Factory", "Power Plant", "Mine", "blank tile". */
export function pieceName(type: PieceType): string {
  return BUILDING_NAME[type];
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
/** "Ore", "Plates", "Spheres", "Tesseracts" (Ore has no plural). */
export const materialPlural = (m: Material): string => (m === 'ore' ? MATERIAL_NAME[m] : `${MATERIAL_NAME[m]}s`);
/** "2 Ore", "1 Plate", "3 Spheres". */
export const amountOf = (n: number, m: Material): string => `${n} ${n === 1 ? MATERIAL_NAME[m] : materialPlural(m)}`;
export const units = (n: number): string => plural(n, 'upgrade', 'upgrades');
const tokens = (n: number): string => plural(n, 'Power Token', 'Power Tokens');

export function materialList(mats: readonly Material[]): string {
  return mats.length === 0 ? 'nothing' : mats.map(m => MATERIAL_NAME[m]).join(' + ');
}

const VALUE_ORDER: readonly Material[] = ['tesseract', 'sphere', 'plate', 'ore'];

/** "a Sphere", "an Ore", "2 Spheres". */
export function someOf(n: number, m: Material): string {
  if (n !== 1) return amountOf(n, m);
  return m === 'ore' ? 'an Ore' : `a ${MATERIAL_NAME[m]}`;
}

/** "a, b and c". */
export function andList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]!}`;
}

/** A handful of materials in words, largest first: "a Sphere and a Plate", "2 Spheres", "an Ore". */
export function supplyWords(mats: readonly Material[]): string {
  const n = new Map<Material, number>();
  for (const m of mats) n.set(m, (n.get(m) ?? 0) + 1);
  return andList(VALUE_ORDER.filter(m => n.has(m)).map(m => someOf(n.get(m)!, m)));
}

// ── Card rules text (from RULES.md; matches what the engine does) ─────────────

export const CARD_TEXT: Record<CardType, string> = {
  scoutingDrone: 'Look through the stacks, choose a piece and place it on the board now.',
  shortSale: 'Claim an unclaimed building (or add to one you hold a claim on) with your lowest Control Module that is not below the number of Mines.',
  embezzlement: 'Take 1 Sphere from the bank.',
  sinkHole: 'Remove an unclaimed board piece (not a Mine). Belts on it go back to the bank.',
  overstockSupplies: 'Draw 3 pieces and place them next to the board. Played as soon as it is drawn.',
  netSurplusSellOff: 'Each other player gives you 3 Power Tokens (or all they have), until you reach 10.',
  changingPriorities: 'Move one of your Control Modules to another building: an unclaimed one, or one you hold a claim on. If it was your last one there, the building you left has no owner: its material goes to the bank and your teleporters there come back to you.',
  productionIncrease: 'Spend 4 upgrades this turn on claims and upgrades (at most one claim).',
  mineInspection: 'Take 1 Plate from the bank for each Mine in play. Played as soon as it is drawn.',
  personalJetPack: 'Collect the output of all your factories into your materials.',
  assetForfeiture: 'Take every Plate from every output buffer on the board (up to your limit).',
  rdTaxWriteOff: 'Place a teleporter on one of your buildings for free.',
  solarFlare: 'Every player gets 2 Power Tokens. Played as soon as it is drawn.',
};

// ── Steps and instructions ────────────────────────────────────────────────────

export const W = {
  // Inert / over
  spectating: 'You are watching this game.',
  noGame: 'No game in progress.',
  gameOverWinner: (name: string, how: string): string => `The game is over. ${name} wins${how}.`,
  gameOverTie: (names: string, how: string): string => `The game is over. Shared win${how}: ${names}.`,
  /** How the game ended, after the winner's name; `toWin` is the game's Tesseracts to win (4, or 3 with 5 or 6 players). */
  gameOverHow: (reason: 'tesseracts' | 'boardExhausted' | null, toWin: number): string => (reason === 'tesseracts' ? ` with ${toWin} Tesseracts`
    : reason === 'boardExhausted' ? ' on points (the pieces ran out, the last round was finished and material value was counted)' : ''),
  /** Shown all through the last round, once no piece is left to draw. */
  finalRound: 'The pieces have run out: this is the final round.',
  noPiecesLeft: 'none left',
  gameOverNone: 'The game is over.',

  // Waiting (someone else's turn)
  waitingSetup: (name: string): string => `${name} is choosing a starting building.`,
  waitingPlace: (name: string): string => `${name} is placing a board piece.`,
  waitingRoll: (name: string): string => `${name} is about to roll the dice.`,
  waitingActions: (name: string): string => `${name} is taking actions.`,
  waitingMeeple: (name: string): string => `${name} is placing their meeple.`,
  waitingDraw: (name: string): string => `${name} is choosing a stack to draw from.`,
  waitingDrew: (name: string, what: string): string => `${name} drew a ${what} and is placing it.`,
  drawPick: 'Choose a stack to draw from. The piece you draw must be placed.',
  drawFirst: 'First choose a stack to draw from: tap one of the glowing stacks.',
  notDrawnPile: (n: number): string => `You drew from stack ${n}: place that piece.`,
  pileNotNow: 'Pieces are drawn only in step 1, Place a piece.',
  /** A Leverage card played as soon as it was drawn, said on the table (n: Overstock pieces drawn). */
  playOnDraw: (card: 'overstockSupplies' | 'mineInspection' | 'solarFlare' | string, name: string, n: number, you: boolean): string => {
    const effect: Record<string, string> = {
      overstockSupplies: you ? `place ${n} board pieces` : `${name} places ${n} board pieces`,
      mineInspection: you ? 'take 1 Plate from the bank for each Mine in play' : `${name} takes 1 Plate from the bank for each Mine in play`,
      solarFlare: 'every player gets 2 Power Tokens',
    };
    const title = CARD_NAME[card as CardType] ?? card;
    return `${you ? '' : `${name} bought a Leverage card. `}${title} is played as soon as it is drawn: ${effect[card] ?? 'it takes effect at once'}.`;
  },
  playOnDrawRule: (names: readonly string[]): string =>
    `Some Leverage cards are played as soon as they are drawn and never go to a hand: ${names.join(', ')}.`,
  pileTopPlace: (what: string): string => `The ${what} on top of this stack is yours to place: tap a glowing space next to the board.`,
  waitingRoundEnd: (name: string): string => `End of the round: ${name} may use free upgrades and the building their meeple stands on.`,

  // Setup
  /** While the table shows the setup of the board (src/table/setup.ts). */
  settingUp: 'Setting up: the starting pieces go around the first Mine.',
  setupPF:'Choose your starting Plate Factory: tap a glowing one, then confirm.',
  setupPP: 'Choose your starting Power Plant: tap a glowing one, then confirm.',
  setupConfirm: (building: string, module: number): string => `Claim this ${building} with your Control Module ${module}?`,

  // Step 1
  placePickStack: 'Place a board piece: pick one of the glowing stacks.',
  placePickCell: (what: string): string => `Place the ${what}: tap a glowing space next to the board.`,
  placeTurnConfirm: (what: string): string => `Turn the ${what} if you like, then confirm.`,
  mineDropped: 'A Mine has dropped: tap a glowing space for its larger half (either half may touch the board), then turn it.',
  minePick: 'Place the Mine: tap a glowing space for its larger half (either half may touch the board), then turn it.',
  minePlaceConfirm: 'Turn the Mine if you like, then confirm.',

  // Step 2
  rollNow: 'Roll the dice: one die for each Mine in play.',
  rollNoPieces: 'The pieces have run out, so there is no piece to place: roll the dice (one die for each Mine in play).',
  /** Taking the piece (or the dropped Mine) just placed back, before the roll (#69). */
  movePiece: 'Move the piece',
  moveMine: 'Move the Mine',
  movePieceDetail: 'Take the piece you just placed back and place it again, until you roll.',
  moveMineDetail: 'Take the Mine you just placed back and place it again, until you roll.',
  rollLabel: (n: number): string => `Roll ${n} ${n === 1 ? 'die' : 'dice'}`,

  // The countdowns that press the big button by themselves (src/play/autoContinue.ts)
  /** The big button's name for screen readers, said once: "Roll 1 die. Rolls by itself in 20 seconds". */
  autoSoon: (step: 'roll' | 'endTurn', seconds: number): string =>
    (step === 'roll' ? `Rolls by itself in ${seconds} seconds` : `Your turn ends by itself in ${seconds} seconds`),
  /** The small control beside the roll that stops its countdown for this step. */
  autoWait: 'Wait',
  autoWaitDetail: 'Wait: do not roll by itself this time',

  // Step 3
  actionsIdle: 'Take any actions you want, then press Done with actions.',
  actionsDone: 'Done with actions',
  /** A dropped Mine goes before the Overstock Supplies pieces from the stack under it (#70). */
  mineBeforeOverstock: (mine: string, n: number): string => `${mine} comes first: place it, then your ${n === 1 ? 'piece' : `${n} pieces`}.`,
  /** After "place 3 board pieces": the Mine goes first. */
  mineComesFirst: (mine: string): string => `${mine} comes first.`,
  overstockMineFirst: (mine: string): string => `Place ${mine} and the Overstock Supplies pieces first.`,
  overstockPlace: (i: number, n: number, what: string): string => `Overstock Supplies: place piece ${i} of ${n} (a ${what}) next to the board.`,
  pendingMine: 'Decide how to run your activated building (or whether to skip it).',
  pendingMineMany: (n: number): string => `Decide on your ${n} activated buildings.`,

  // A hand over the limit (RULES_CHANGES.md #62): any step, any player
  discardTitle: 'Too many Leverage cards',
  discardAsk: (held: number, keep: number): string => `You hold ${held} Leverage cards and may keep ${keep}. Choose one to discard.`,
  discardNew: 'New',
  discardConfirm: (card: string): string => `Discard ${card}`,
  discardPick: 'Choose a card to discard',
  discardPickFirst: 'Tap a card first, then press its Discard button.',
  /** Under the countdown of the discard prompt. */
  discardTimeout: 'If you do not choose in time, a card is discarded at random.',
  /** Another player (or several) must discard before the game goes on. */
  waitingDiscard: (names: readonly string[]): string => (names.length === 1
    ? `${names[0]!} is choosing a Leverage card to discard.`
    : `${andList(names)} are choosing Leverage cards to discard.`),
  /** Beside my own discard: the others who are choosing too. */
  alsoDiscarding: (names: readonly string[]): string => `Also choosing a card to discard: ${andList(names)}.`,
  // The free Leverage card at the end of a round (#63)
  /** My free Overstock Supplies between the rounds: placing its pieces. */
  freeOverstockPlace: (left: number, what: string): string =>
    `Your free card is Overstock Supplies: place ${left === 1 ? 'the last piece' : `${left} pieces`} (next: a ${what}) next to the board.`,
  /** The turn bar between the rounds while I place the pieces of my free Overstock Supplies. */
  freeOverstockMine: 'Your free Overstock Supplies',
  /** Someone else's free Overstock Supplies between the rounds. */
  /** `mine`: the dropped Mine they place first (#70), or null. */
  waitingFreeOverstock: (name: string, left: number, mine: string | null = null): string => (name
    ? `${name} drew Overstock Supplies and is placing ${mine === null ? '' : `${mine}, then `}${left === 1 ? '1 piece' : `${left} pieces`}.`
    : 'The free Leverage cards are being dealt with.'),
  /** The hand limit in one sentence, for the rules reference and the guide. */
  /** `seconds`: the host's round-end time limit (0 or less: none). */
  handLimitRule: (keep: number, seconds: number): string =>
    `You may hold at most ${keep} Leverage cards. Given one more, you see it, then discard one of your cards (the new one included)${seconds > 0 ? ` within the round-end time limit (${seconds} s), or one is discarded at random` : ''}; the game waits meanwhile.`,

  // Step 4
  meeplePlace: 'Place your meeple: tap one of your glowing buildings or a Mine point. Every turn ends with this step.',
  meepleConfirm: (where: string): string => `Place your meeple on the ${where}?`,
  /** A Mine point: what it gives ("2 Ore", "3 Control Module upgrades") at the end of the round. */
  meepleConfirmGain: (where: string, gain: string): string => `Place your meeple on the ${where} to gain ${gain} at the end of the round?`,
  meepleGainMaterial: (n: number, m: Material): string => amountOf(n, m),
  meepleGainUpgrades: (n: number): string => plural(n, 'Control Module upgrade', 'Control Module upgrades'),
  /** The limit (6 of each material) would cut the Mine's reward, as things stand now. */
  meepleGainCut: (m: Material, have: number, fits: number): string => (fits <= 0
    ? ` You already hold ${INVENTORY_CAP} ${materialPlural(m)}, so it would be lost unless you spend some first.`
    : ` You hold ${amountOf(have, m)}, so only ${fits} ${fits === 1 ? 'fits' : 'fit'} under your limit of ${INVENTORY_CAP}.`),
  meepleDone: 'Your meeple is placed. End your turn.',
  meepleDoneCards: 'Your meeple is placed. You may still play a Leverage card; then end your turn.',
  endTurn: 'End turn',
  /** Taking the meeple just placed back, until the turn ends (#75). */
  moveMeeple: 'Move meeple',
  moveMeepleDetail: 'Take your meeple back and place it again, until your turn ends.',
  noMeepleSpot: 'There is nowhere to place your meeple. End your turn.',
  /** Going back from the meeple step (#59). */
  backToActions: 'Back to actions',
  backToActionsDetail: 'Forgot something? Go back to your actions as they were before Done with actions; the material that moved goes back too.',

  // Round end
  roundEndIdle: "End of the round: you may use your free upgrades (one per Mine, on one building), Mine credits, and your meeple's building. Nothing to do? Finish the round-end turn.",
  roundEndDone: 'Finish round-end turn',
  /**
   * The round-end instruction, from the state: `parts` are what the player still has to use ("your
   * 3 free upgrades (one per Mine, all on one building)", "your 2 Mine credits", "your meeple's
   * building"); `together`: all players take their round-end steps at the same time (#61).
   */
  roundEndIntro: (together: boolean, parts: readonly string[]): string => {
    const head = together ? 'End of the round: all players take their round-end steps at the same time.' : 'End of the round:';
    const finish = together ? 'Finish your round-end steps' : 'Finish the round-end turn';
    if (parts.length === 0) return `${head} ${together ? 'You have' : 'you have'} nothing left to use. ${finish}.`;
    return `${head} ${together ? 'You' : 'you'} may use ${andList(parts)}. Nothing to do? ${finish}.`;
  },
  /** Free upgrades left, before any is used: "your 3 free upgrades (one per Mine, all on one building)". */
  freeUpgradesPart: (n: number): string => `your ${plural(n, 'free upgrade', 'free upgrades')} (one per Mine, all on one building)`,
  /** Free upgrades left once one is used: "your 2 free upgrades left (all on the Plate Factory)". */
  freeUpgradesTiedPart: (n: number, building: string): string => `your ${plural(n, 'free upgrade', 'free upgrades')} left (all on the ${building})`,
  mineCreditsPart: (n: number): string => `your ${plural(n, 'Mine credit', 'Mine credits')}`,
  meepleBuildingPart: "your meeple's building",
  /** The big button at a round end taken together. */
  roundEndDoneTogether: 'Finish round-end steps',
  // Ore instead of the free Leverage card (#68), when the engine lists the choice for me.
  /** The big button: finish and take the free card (the default), drawn without seeing it first. */
  roundEndDoneCard: 'Finish · unseen Leverage card',
  /** The second button: finish and take `n` Ore instead (the Ore symbol follows the number). */
  roundEndDoneOre: (n: number): { before: string; after: string } => ({ before: `Finish · ${n}`, after: 'Ore instead' }),
  /** Its full words, for its title and screen readers. */
  roundEndDoneOreLabel: (n: number): string => `Finish and take ${n} Ore instead of the free Leverage card`,
  /**
   * The note beside the round-end instruction: what finishing gives. `n`: the Ore I would receive;
   * `full`: the amount before my limit on Ore cuts it (1 plus 1 per Mine).
   */
  roundEndChoiceNote: (n: number, full: number): string =>
    `When you finish, you take the top Leverage card without seeing it first, or ${n} Ore instead (1 plus 1 per Mine${n < full ? `: ${full}, but only ${n} ${n === 1 ? 'fits' : 'fit'} under your limit of ${INVENTORY_CAP}` : ''}).`,
  /**
   * The free Leverage card of a round end and the Ore instead (#63, #68) in one or two sentences, for
   * the rules reference. `choice`: the Ore is offered; `now`: the amount with the Mines in play now.
   */
  freeCardRule: (choice: boolean, now: number | null): string =>
    `When everyone has finished, every player takes a free Leverage card from the deck${choice
      ? `, or 1 Ore plus 1 per Mine${now === null ? '' : ` (now ${now})`} instead. Each player chooses as they finish, before the card is drawn; the card is the default, also when the time runs out, and nobody already holding ${INVENTORY_CAP} Ore is offered the Ore`
      : ''}. Nothing is handed out when the game ends with the round.`,
  /** After the round-end countdown, when the Ore choice is mine: what the timer's Done takes. */
  timeoutTakesCard: ' (you take the Leverage card)',
  /** A finished player at a round end taken together. */
  roundEndFinished: 'You have finished your round-end steps.',
  waitingRoundEndTogether: (names: string): string => `Waiting for ${names} to finish their round-end steps.`,
  /** The banner when a round end taken together starts (everyone may act). */
  roundEndBanner: 'End of the round',
  /** The local player's free claim waits for an earlier player who may still claim. */
  claimWaits: (name: string): string => `You can claim once ${name} has claimed or finished.`,
  /** Breaking down a Tesseract waits: `names` when they are few, else null. */
  tesseractWaits: (names: string | null): string =>
    `You can break down a Tesseract once ${names ?? 'the players before you'} ${names && !names.includes(' and ') ? 'has' : 'have'} finished.`,
  /** The local player's upgrades and claims do not count for the Bonus Tesseracts yet. */
  changesWait: (names: string, n: number): string => `Your upgrades count for the bonus Tesseracts once ${names} ${n === 1 ? 'has' : 'have'} finished.`,
  /** The Tesseracts to win, not the first player still busy: the win waits. */
  winWaits: (n: number): string => `You have ${n} Tesseracts. You win when the players before you have finished, unless one of them wins first.`,
  /** Finishing while the free claim waits. */
  finishAskTitle: 'Finish without claiming? Your Mine credits are lost at the end of the round.',
  finishAskYes: 'Finish without claiming',
  finishAskYesDetail: 'Your round-end steps end now',
  finishAskNo: 'Keep waiting to claim',
  finishAskNoDetail: 'Your other round-end steps stay open meanwhile',
  /** Finishing with free upgrades left that could be used now (`n`: the free upgrades left). */
  finishUpgradesTitle: (n: number): string => `You still have ${plural(n, 'free upgrade', 'free upgrades')}. Finish without using ${n === 1 ? 'it' : 'them'}?`,
  finishUpgradesYes: 'Finish without upgrading',
  finishUpgradesNo: 'Go back and upgrade',
  /** Free upgrades left and the free claim waiting: one question for both. */
  finishBothTitle: (n: number): string =>
    `You still have ${plural(n, 'free upgrade', 'free upgrades')}, and your claim is still waiting. Finish without using ${n === 1 ? 'it' : 'them'} or claiming? Your Mine credits are lost at the end of the round.`,
  finishBothYes: 'Finish without upgrading or claiming',
  finishBothNo: 'Go back',
  /** Loading an Ore into an input a Mine fills by itself (needlessLoad.ts). `last`: no round follows this one. */
  loadAskTitle: (last: boolean): string => `Load this Ore? ${last
    ? 'This building is supplied with Ore from the Mine by itself.'
    : 'Next round this building will be supplied with Ore from the Mine.'}`,
  loadAskYes: 'Load it anyway',
  loadAskYesDetail: '1 Ore from your materials goes into the input',
  loadAskNoDetail: 'Your Ore stays in your materials',
  /** What the "finish" answer ends: all players together (#61), or this player's round-end turn. */
  finishEnds: (together: boolean): string => (together ? 'Your round-end steps end now' : 'Your round-end turn ends now'),
  /** What finishing takes, when the player chose between the free Leverage card and the Ore (#68). */
  finishTakesCard: 'you take the unseen Leverage card',
  finishTakesOre: (n: number): string => `you take ${n} Ore instead of the free Leverage card`,
  finishBackDetail: 'Your round-end steps stay open',
  /** A building the player was about to claim was claimed by another player first. */
  claimTakenBy: (name: string, building: string): string => `${name} claimed the ${building} first, so your choice was put back.`,

  // Selections
  selectionGone: 'That choice is no longer possible, so it was put back.',
  routeStopped: 'The rest of the belt route could not be laid, so it was stopped.',
  confirmHint: 'Confirm to place it.',

  // Primary button reasons
  decideFirst: 'First decide on your activated building.',
  othersDeciding: (names: string): string => `Waiting for ${names} to decide on an activated building.`,
  overstockFirst: 'Place the Overstock Supplies pieces first.',
  meepleFirst: 'Place your meeple first: tap a glowing building or Mine point.',
  unspentPI: (n: number): string => `You still have ${units(n)} from Production Increase; they can be spent until your turn ends.`,

  // Generic reasons
  notYourTurn: 'It is not your turn.',
  onlyActions: 'Only during your actions step.',
  onlyActionsOrRoundEnd: 'Only during your actions step or your round-end steps.',
  nothingHere: 'Nothing to do there right now.',
  notLit: 'That is not one of the glowing choices.',

  // Bank
  bankPlaceBelt: 'Lay a belt',
  bankPlaceBeltDetail: (n: number): string => `${plural(n, 'belt', 'belts')} in your supply`,
  bankBuyBelt: 'Buy a belt',
  bankBuyCard: 'Buy a Leverage card',
  bankBuyMine: 'Buy a Mine',
  bankTeleporter: 'Place a teleporter',
  bankExchange: 'Exchange materials',
  bankExchangeDetail: 'Break one material down into smaller ones',
  bankUndoBelts: 'Take back this turn\'s belts',
  bankUndoDetail: (n: number): string => `${plural(n, 'belt', 'belts')} placed this turn`,
  price: (n: number): string => `Price ${n}, paid from your materials with change`,
  /** The teleporter's price: teleporters on the board + 1. */
  teleporterPrice: (n: number): string => `Price ${n} (teleporters on the board + 1), paid from your materials with change`,
  cardPriceDetail: (n: number, deck: number, discard: number): string =>
    `Price ${n}, paid from your materials with change · ${deck} in the deck${discard > 0 ? `, ${discard} in the discard pile (shuffled into a new deck when the deck runs out)` : ''} · some cards are played as soon as they are drawn`,
  /** What a purchase paid with change leaves (" · You keep 1 Plate and 2 Ore"); `lost`: change that did not fit under the limit. */
  payKeep: (kept: string, lost: number): string =>
    ` · You keep ${kept}${lost > 0 ? `; ${lost} of the change is lost (limit of ${INVENTORY_CAP} each)` : ''}`,
  /** Right after a purchase paid with change: "Paid 3. You keep 1 Plate and 2 Ore." */
  paidKeep: (price: number, kept: string, lost: number): string =>
    `Paid ${price}. You keep ${kept}.${lost > 0 ? ` ${lost} of the change is lost (limit of ${INVENTORY_CAP} each).` : ''}`,
  noBelts: 'No belts in your supply. Buy one first.',
  noBeltPoint: 'There is no free connection point for a belt.',
  cantAfford: (cost: number, worth: number): string => `Costs ${cost}; your materials are worth ${worth}.`,
  deckEmpty: 'No Leverage cards are left: the deck and the discard pile are both empty.',
  /** The deck was empty when a card was bought: the discard pile became a new deck. */
  reshuffled: (n: number): string => `The Leverage deck was empty, so the discard pile (${n} ${n === 1 ? 'card' : 'cards'}) was shuffled into a new deck.`,
  deckFinishFirst: 'Confirm or cancel what you are doing first, then tap the deck to buy a Leverage card.',
  allMinesIn: 'All Mines are already in play.',
  mineDropPending: 'A dropped Mine must be placed first.',
  noTeleporters: 'You have placed all your teleporters.',
  noFreeBuffer: 'Every input and output of your buildings already has a teleporter.',
  nothingToExchange: 'You have no Plate, Sphere or Tesseract to break down.',
  noBeltsThisTurn: 'You have not placed a belt this turn.',

  // Exchange
  exchangeTitle: 'Break one material down',
  exchangeLabel: (give: Material, gets: string): string => `Break 1 ${MATERIAL_NAME[give]} into ${gets}`,
  exchangeNone: (give: Material): string => `You have no ${MATERIAL_NAME[give]}.`,
  exchangeOverflow: (mats: string): string => `You are near your limit of 6 ${mats}; the extra is lost.`,
  /** "Exchange 1 Sphere for 2 Plates and 1 Ore?" */
  exchangeAsk: (give: Material, gets: readonly (readonly [Material, number])[]): string =>
    `Exchange 1 ${MATERIAL_NAME[give]} for ${gets.map(([m, n]) => amountOf(n, m)).join(' and ')}?`,
  /** The limit would cut what comes back: say how much arrives. */
  exchangeCut: (m: Material, n: number, arriving: number): string => (arriving <= 0
    ? ` You already hold ${INVENTORY_CAP} ${materialPlural(m)}, so the ${amountOf(n, m)} would be lost.`
    : ` Only ${arriving} of the ${amountOf(n, m)} ${arriving === 1 ? 'fits' : 'fit'} under your limit of ${INVENTORY_CAP}; the rest is lost.`),
  exchangeConfirm: 'Exchange',
  exchangeSelection: (give: Material): string => `Exchange 1 ${MATERIAL_NAME[give]}`,
  exchangeInvDetail: (give: Material, gets: string): string => `Tap to exchange 1 ${MATERIAL_NAME[give]} for ${gets}`,
  totalValue: (n: number): string => `Total Value: ${n}`,

  // Teleporter
  teleporterPick: 'Tap an input or the output of one of your buildings for the teleporter. A Sphere or Tesseract Factory has a spot at each of its inputs.',
  /** "Place a teleporter on input 2 of this Tesseract Factory? …" — `spot` from spotName. */
  teleporterConfirm: (spot: string, building: string, oneOfSeveral: boolean): string =>
    `Place a teleporter on ${spot} of this ${building}?${oneOfSeveral ? ` ${W.teleporterOneInput}` : ''} You cannot take it back; it returns to you only if you lose your last claim on this building.`,
  teleporterOneInput: 'It cuts off only this input (belts, a touching building and a Mine no longer fill it) and you supply only this input from your materials; the other inputs keep their belts.',
  teleporterWhich: 'Where does the teleporter go?',
  bufferName: (b: 'input' | 'output'): string => (b === 'input' ? 'input' : 'output'),
  /**
   * An input or the output, as the interface names it: "the output", "the input" (a building with
   * one input) or "input 2" (inputs counted in the engine's order, as lit on the table).
   */
  spotName: (b: 'input' | 'output', input: number | null, inputs: number): string =>
    (b === 'output' ? 'the output' : inputs <= 1 ? 'the input' : `input ${(input ?? 0) + 1}`),
  /** A menu or choice item: "Teleporter on input 2". */
  teleporterOn: (spot: string): string => `Teleporter on ${spot}`,
  /** What an input holds now, to tell the inputs apart in a list: "(empty)", "(holds Ore)". */
  inputHolds: (what: string | null): string => (what ? `holds ${what}` : 'empty'),
  teleporterDetail: (price: number): string => `Price ${price}, paid from your materials with change`,

  // Belts
  beltPickStart: 'Tap a glowing connection point where the belts should start.',
  beltPickEnd: 'Tap where the belts should end: the shortest route between the two points is shown, even if you cannot lay it all yet.',
  beltStart: 'Belt start point',
  noRoute: 'No belt route connects those two points.',
  routeBlocked: 'That route cannot be laid right now.',
  routeNeedsBuy: (cost: number, have: number): string => `This route needs ${plural(cost, 'belt', 'belts')}; you have ${have}.`,
  routeBuy: (need: number): string => `Buy ${plural(need, 'belt', 'belts')} and lay the route`,
  routeBuyDetail: (need: number): string => `Price ${need}, paid from your materials with change`,
  routeCantBuy: (need: number): string => `You cannot afford ${plural(need, 'more belt', 'more belts')}.`,
  routeCancel: 'Cancel this route',
  routeCancelDetail: 'Nothing on the board changes',
  routeDropRest: 'Drop the rest of the route',
  routeDropRestDetail: 'The belts already laid stay on the board',
  /** Beside the ✕ of a route partly laid (on a phone the ✕ replaces "Drop the rest of the route"). */
  routeDropRestNote: 'Laid belts stay',
  routeTakeBack: 'Take back this route',
  routeTakeBackDetail: (n: number): string =>
    `The ${n === 1 ? 'belt' : `${n} belts`} of this route laid this turn ${n === 1 ? 'goes' : 'go'} back to your supply`,
  routeRefused: 'This route cannot be laid now.',
  routeRestRefused: 'The rest of this route cannot be laid now.',
  routeTotals: (n: number, have: number, buy: number, short: number): string =>
    `Route: ${plural(n, 'belt', 'belts')}. You have ${have}${buy > 0 ? `, can buy ${buy} more now` : ''}${short > 0 ? `, ${short} short` : ''}.`,
  routePlaceAll: (n: number): string => `Place ${plural(n, 'belt', 'belts')}`,
  routePlaceOwn: (n: number): string => `Place ${n} from your supply`,
  routeBuyPlace: (m: number, total: number): string => `Buy ${m} and place ${total}`,
  routeOwnDetail: 'From the belts in your supply',
  routeNothingNow: 'You have no belts and cannot buy one now: keep the plan for a later turn.',
  routeNoSupply: (n: number, buy: number): string =>
    `Route: ${plural(n, 'belt', 'belts')}. No belts in your supply${buy > 0 ? `; you can buy ${buy} now` : ''}.`,
  routeLater: 'Keep the plan for a later turn',
  routeLaterDetail: 'It is offered again when you next press Lay a belt',
  layBeltFirst: 'To lay belts, press Lay a belt first, then tap where they should start.',
  routeContinue: (k: number): string => `Continue your planned route (${plural(k, 'belt', 'belts')} left)`,
  routeContinueDetail: 'The route you planned earlier on this device',
  planGone: 'Your planned route can no longer be laid, so it was dropped.',
  routeDone: 'Your planned route is complete.',
  removeBelt: 'Take back this belt',
  removeBeltToBank: 'Return this belt to the bank',
  bankRemoveBelt: 'Remove a belt',
  bankRemoveBeltDetail: 'One you laid this turn comes back to your belts; an older one goes back to the bank',
  noBeltToRemove: 'You have no belt that can be removed now.',
  removePick: 'Tap one of your glowing belts. One you laid this turn comes back to your belts; an older one goes back to the bank.',
  removeConfirm: 'You laid this belt this turn, so it comes back to your belts. Press Take back this belt.',
  removeConfirmBank: 'This belt goes back to the bank; placing a belt there again means buying one. Press Return this belt to the bank.',
  removeSelection: 'Removing belts',
  noBeltEndsHere: 'No belt can end here.',
  bufferNoBelt: "A belt cannot end on a building's input or output; it ends on the tile next to it.",
  meepleChoose: 'Place your meeple',
  meepleChooseWhy: 'Tap a glowing building or Mine point, then confirm.',
  noMeepleSpotEnd: 'No place for your meeple: end turn',
  removeBeltDetail: 'Laid this turn: it comes back to your belts. Laid earlier: it goes back to the bank',
  yourBelt: 'Your belt',

  // Building menu
  menuClaim: 'Claim with a Control Module',
  menuUpgrade: 'Upgrade a Control Module',
  payPI: (left: number): string => `Production Increase pays: ${units(left)} left`,
  payEndOfRound: (left: number): string => `End-of-round upgrades pay: ${left} left, all on one building`,
  payMineCredit: (left: number): string => `Mine credits pay: ${left} left`,
  payFreeClaim: (left: number): string => `Free claim from the Mine: ${left} credits`,
  menuUpgradeEndOfRound: 'Upgrade with end-of-round upgrades',
  menuUpgradeMineCredit: 'Upgrade with Mine credits',
  menuClaimFree: 'Claim with your free claim',
  menuLoad: (m: Material): string => `Load 1 ${MATERIAL_NAME[m]} into the input`,
  menuRun: 'Run it',
  /** The round end's one-tap run of the meeple's building followed by collecting its output (owner's item 13). */
  menuRunCollect: 'Run and collect',
  runCollectDetail: (run: string): string => `${run}, then collect it into your materials`,
  runCollectPick: 'Run and collect: choose what to provide',
  /** The run was made but the collect could not follow (refused, or no longer possible). */
  collectAfterRunFailed: 'Your building ran, but its output could not be collected, so the product stays in its output.',
  menuCollect: 'Collect the output',
  collectDetail: (what: string): string => `Moves ${what} into your materials`,
  moduleTrayTitle: 'Choose a Control Module',
  pickOld: 'Which Control Module do you upgrade?',
  oldModule: (n: number, mines = 1): string => `Control Module ${W.moduleNumber(n, mines)}`,
  claimOn: (building: string): string => `Claim the ${building}: tap a glowing Control Module.`,
  upgradeOn: (building: string, old: number): string => `Upgrade Control Module ${old} on the ${building}: tap a glowing Control Module.`,
  moduleCost: (n: number): string => units(n),
  free: 'free',
  menuSubtitleModules: (mods: string): string => `Control Modules: ${mods}`,
  menuSubtitleNone: 'Unclaimed',
  menuInput: (s: string): string => `Input: ${s}`,
  menuOutput: (s: string): string => `Output: ${s}`,
  empty: 'empty',
  teleporterMark: ' (teleporter)',
  /** The inputs of a building with several inputs that carry a teleporter: " (teleporter on input 2)". */
  teleporterMarkInputs: (inputs: readonly number[]): string =>
    ` (teleporter${inputs.length > 1 ? 's' : ''} on input${inputs.length > 1 ? 's' : ''} ${inputs.map(i => i + 1).join(' and ')})`,
  modulesOf: (name: string, mods: string): string => `${name}: ${mods}`,
  // Control Modules below the number of Mines in play (they can never be rolled).
  /** "4", or "1 (cannot be rolled)" for a module below the number of Mines in play. */
  moduleNumber: (n: number, mines: number): string => (moduleBelowFloor(n, mines) ? `${n} (cannot be rolled)` : String(n)),
  /** A list of module numbers, each marked when it cannot be rolled: "1 (cannot be rolled), 4". */
  moduleNumbers: (ns: readonly number[], mines: number): string => ns.map(n => W.moduleNumber(n, mines)).join(', '),
  /** The tray's label for a skipped module (screen readers). */
  moduleSkippedLabel: (n: number, mines: number): string => `Control Module ${n}: skipped, a ${n} cannot be rolled with ${mines} Mines in play`,
  /** Said when a skipped module in the tray is tapped. */
  moduleSkipped: (n: number, mines: number): string =>
    `Control Module ${n} is skipped: a ${n} cannot be rolled with ${mines} Mines in play, so it can no longer be placed or chosen as an upgrade.`,
  /** "Control Module 2 cannot be rolled with 3 Mines in play." */
  moduleSkippedHead: (ns: readonly number[], mines: number): string => {
    const which = ns.length === 1 ? `Control Module ${ns[0]}` : `Control Modules ${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}`;
    return `${which} cannot be rolled with ${mines} Mines in play.`;
  },
  /** It can be upgraded now: which menu entry to tap. */
  skippedUpgradeNow: (label: string, many: boolean): string => `Upgrade ${many ? 'them' : 'it'} now: tap ${label}.`,
  /** Not the player's turn: what makes it run again, without a reason of this moment. */
  skippedUpgradeLater: (many: boolean): string => `Upgrade ${many ? 'them' : 'it'} to make this building run again.`,
  /** The round-end instruction points out a module that cannot be rolled but can be upgraded now. */
  skippedUpgradable: (module: number, building: string, mines: number): string =>
    `Your Control Module ${module} on the ${building} cannot be rolled with ${mines} Mines in play: you can upgrade it now.`,
  /**
   * Why it cannot be upgraded now: the upgrades at hand reach too little. `source`: what pays;
   * `nums`: the numbers in reach that can be rolled (all out of the tray); `here`: one of them is on this building.
   */
  skippedOutOfReach: (source: 'free' | 'credits' | 'pi', n: number, max: number, nums: readonly number[], here: boolean, mines: number): string => {
    const what = source === 'free' ? plural(n, 'free upgrade', 'free upgrades')
      : source === 'credits' ? plural(n, 'Mine credit', 'Mine credits') : plural(n, 'Production Increase upgrade', 'Production Increase upgrades');
    const reach = `Your ${what} can raise it to a ${max} at most`;
    if (nums.length === 0) return `${reach}, and a ${max} cannot be rolled with ${mines} Mines in play either.`;
    const one = nums.length === 1;
    return `${reach}, and your ${andList(nums.map(String))} ${one ? 'is' : 'are'} ${here ? 'already on your buildings' : one ? 'on another building' : 'on other buildings'}.`;
  },
  /** The free upgrades of this round end went on another building. */
  skippedFreeTied: (building: string): string => `Your free upgrades this round are tied to the ${building}.`,
  skippedFreeUsed: 'You have used your free upgrades this round.',
  skippedNoSource: 'Upgrades are paid with the free upgrades at the end of the round, Mine credits or Production Increase; you have none right now.',
  /** What would make it possible: a Mine-credit upgrade elsewhere puts a module back in the tray. */
  skippedCreditFirst: (module: number, building: string): string =>
    `Upgrading your ${module} on the ${building} with Mine credits first would put it back in your tray.`,

  // Run / operate
  runDetail: (power: number, consumed: string, product: Material): string =>
    power > 0 ? `Pay ${tokens(power)}, use ${consumed}, make 1 ${MATERIAL_NAME[product]}`
      : `Use ${consumed}, make 1 ${MATERIAL_NAME[product]}`,
  runPowerPlant: (gain: number, consumed: string): string =>
    consumed === 'nothing' ? `Gain ${tokens(gain)}` : `Use ${consumed}, gain ${tokens(gain)}`,
  alreadyRan: 'You have already run this building this round.',
  powerFull: 'You already have 10 Power Tokens.',
  outputFull: 'Its output buffer is full; collect it first.',
  loadFirst: 'Load its inputs first.',
  badRecipe: 'Its inputs do not make a valid recipe.',
  needPower: (need: number, have: number): string => `Needs ${tokens(need)}; you have ${have}.`,
  inventoryFull: (m: string): string => `You already hold 6 ${m}.`,

  // Prompts (operate or skip)
  promptTitle: (building: string, module: number, total: number): string =>
    `Your ${building} (Control Module ${module}) was activated by a roll of ${total}`,
  promptRun: 'Run it',
  promptSkip: 'Skip',
  promptSkipDetail: 'Keep your Power Tokens and materials',
  promptRunUnknown: 'Run it with what is in its input',
  promptCannotRun: 'Its output buffer is already full, so it cannot run now; skip it.',
  promptHint: 'Decide on your activated building.',
  /** What the host does when an off-turn decision is not answered in time (it never supplies anything). */
  promptTimeout: 'When the time runs out, it runs only if it can without your materials; otherwise it is skipped.',

  // Supplying a building through your teleporter on its input
  /** "The Tesseract Factory needs a Sphere and a Plate to run." */
  supplyNeeds: (building: string, needs: string): string => `The ${building} needs ${needs} to run.`,
  /** Several recipes fit: "needs one of: a Plate and an Ore; or 2 Plates." */
  supplyNeedsOneOf: (building: string, options: readonly string[]): string =>
    `The ${building} needs one of these to run: ${options.join('; or ')}.`,
  supplyPlantAsk: 'Your Power Plant runs. Provide a material for more Power Tokens?',
  /** "Provide a Sphere and a Plate". */
  provide: (what: string): string => `Provide ${what}`,
  runAsIs: 'Run it with what is in it',
  /** A Power Plant's plain run: "Run it as it is (+1 Power Token)". */
  runPlantAsIs: (gain: number): string => `Run it as it is (+${tokens(gain)})`,
  plantGain: (gain: number, nominal: number): string =>
    `+${tokens(gain)}${gain < nominal ? ` (your limit is ${POWER_TOKEN_CAP})` : ''}`,
  supplyYouHold: 'Your materials',
  supplyInput: 'Its input',
  supplyLacking: 'You do not hold the materials for any of these.',
  /** An empty input without the player's teleporter (#55): nothing they hand over fills it. */
  supplyWaitsForFeed: 'An input without your teleporter is still empty: it fills only by belt, from a touching building or from a Mine.',
  supplyPlantNothing: 'You hold no Ore, Plate or Sphere to provide, so it runs as it is.',
  supplyPlantFull: `You already have ${POWER_TOKEN_CAP} Power Tokens, so it cannot run: skip it.`,
  supplyNoPower: (need: number, have: number): string => `It needs ${tokens(need)} to run; you have ${have}. Skip it.`,
  supplyHowTo: 'Your teleporter is on its input: choose what to hand over from your materials. Nothing is taken unless you choose it.',

  // Cards
  playCard: (name: string): string => `Play ${name}?`,
  cardsMaxed: `You have already played ${MAX_CARDS_PLAYED_PER_TURN} Leverage cards this turn.`,
  cardOwnTurnOnly: 'Leverage cards are played in the four steps of your own turn, not in the setup, the round-end steps or between the rounds.',
  droneBeforeDraw: 'In step 1, Scouting Drone can be played only before you draw a piece.',
  /** The only pieces left lie under a dropped Mine (#70). */
  droneMineFirst: (mine: string): string => `${mine} must be placed first.`,
  cardNoModule: (floor: number): string => `You have no Control Module of ${floor} or more left.`,
  cardNoTarget: 'There is nothing this card can be used on right now.',
  /** The big button while a Leverage card waits for its choice, and what it says when pressed. */
  cardFirst: (name: string): string => `Finish ${name} first`,
  cardFirstWhy: 'Make its choice, or put the card away with ✕.',
  /** Why an opened Leverage card cannot be played for a moment, or while someone else decides. */
  cardMoment: 'One moment: the last move is still being shown.',
  cardSending: 'One moment: your last move is being sent.',
  cardLocked: 'You cannot make moves right now.',
  cardNoTeleporters: 'You have no teleporters left.',
  shortSalePick: (module: number): string => `Short Sale: tap a building to claim it with your Control Module ${module}.`,
  shortSaleConfirm: (building: string, module: number): string => `Claim this ${building} with Control Module ${module}?`,
  sinkHolePick: 'Sink Hole: tap an unclaimed piece to remove it.',
  /** "Remove this blank tile from the board? The 2 belts on it go back to the bank: …" (#56). */
  sinkHoleConfirm: (what: string, belts = 0): string =>
    `Remove this ${what} from the board?${belts > 0 ? ` ${belts === 1 ? 'The belt on it goes' : `The ${belts} belts on it go`} back to the bank: their owners do not get them back.` : ''}`,
  cpPickFrom: 'Changing Priorities: tap the building to move a Control Module from.',
  cpPickTo: 'Now tap the building to move it to.',
  cpPickModule: 'Which Control Module moves?',
  cpConfirm: (module: number, from: string, to: string, loss: { materials: number; teleporters: number } = { materials: 0, teleporters: 0 }): string =>
    `Move Control Module ${module} from the ${from} to the ${to}?${W.cpLoss(from, loss)}`,
  /**
   * What moving the last Control Module off a building gives up (#58), or '' when nothing is lost:
   * " The Sphere Factory will have no owner: the 2 materials in it go to the bank and your teleporter there comes back to you."
   */
  cpLoss: (from: string, loss: { materials: number; teleporters: number }): string => {
    const parts: string[] = [];
    if (loss.materials === 1) parts.push('the material in it goes to the bank');
    else if (loss.materials > 1) parts.push(`the ${loss.materials} materials in it go to the bank`);
    if (loss.teleporters === 1) parts.push('your teleporter there comes back to you');
    else if (loss.teleporters > 1) parts.push(`your ${loss.teleporters} teleporters there come back to you`);
    return parts.length === 0 ? '' : ` The ${from} will have no owner: ${parts.join(' and ')}.`;
  },
  rdPick: 'R&D Tax Write-Off: tap an input or the output of one of your buildings for a free teleporter.',
  rdConfirm: (spot: string, building: string, oneOfSeveral: boolean): string =>
    `Place a free teleporter on ${spot} of this ${building}?${oneOfSeveral ? ` ${W.teleporterOneInput}` : ''} You cannot take it back; it returns to you only if you lose your last claim on this building.`,
  dronePile: 'Scouting Drone: choose a piece from the stacks',
  droneItem: (stack: number, what: string): string => `Stack ${stack}: ${what}`,
  /** The same piece type is offered more than once from one stack: tell them apart by position. */
  droneItemAt: (stack: number, pos: number, what: string): string => `Stack ${stack}: ${what} (piece ${pos})`,
  droneInstruction: 'Scouting Drone: choose a piece from the list.',
  piInstruction: (left: number): string => `Production Increase: tap a glowing building to claim or upgrade (${units(left)} left).`,
  piDone: 'Done with Production Increase',
  piDoneStep: 'Done with Production Increase: back to this step',
  piSpend: 'Spend Production Increase',
  piSpendDetail: (n: number): string => `${units(n)} left this turn`,
  piSpending: 'Tap a glowing building to claim or upgrade it.',
  piDoneDetail: 'Any upgrades left stay available until your turn ends',
  cardCount: (name: string, n: number): string => (n > 1 ? `${name} ×${n}` : name),

  // Meeple
  resourcePoint: 'Mine resource point',
  upgradePoint: 'Mine upgrade point',
  meepleOffTarget: 'Your meeple can go only on a glowing building or Mine point: tap one of them.',
  /**
   * The countdown of my own turn or round-end steps on a phone ("Ends by itself in 22 s without a
   * move"): the same meaning as the desktop's "No move for 22 s and it ends by itself" / "… and
   * your round-end steps end by themselves", short enough for the sheet's width.
   */
  countdownMinePhone: { prefix: 'Ends by itself in ', suffix: ' without a move' },

  // Why-not hints
  notYourBuilding: 'That building is not yours.',
  notAdjacent: 'Pieces must go next to the board.',
  stackLocked: 'That stack is still covered by its Mine.',
  stackEmpty: 'That stack is empty.',
  notYourBelt: 'That belt is not yours.',
  pointNotFree: 'That connection point cannot take a belt right now.',
} as const;

/** Wording for a stack, 0-based index in. */
export const stackName = (i: number): string => `stack ${i + 1}`;

/** Default display name for a seat. */
export const playerName = (id: number): string => `Player ${id + 1}`;

/** Selection kinds' default labels. */
export const selectionLabel = {
  tile: (what: string, stack: number): string => `${what} from stack ${stack + 1}`,
  mine: 'Mine',
  overstock: (what: string): string => `Overstock piece: ${what}`,
  drone: (what: string): string => `Scouting Drone piece: ${what}`,
  card: (name: string): string => name,
  building: (what: string): string => what,
  belt: 'Belt',
  teleporter: 'Teleporter',
  meeple: 'Meeple',
} as const;
