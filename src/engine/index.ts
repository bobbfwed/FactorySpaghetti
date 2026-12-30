// Public engine API. Consumers (client, bots, server) import only from here.

export { createGame } from './rules/setup';
export { applyAction, legalActions } from './reducer';
export { revealedStack, piecesExhausted, coveredByWaitingMine, mineBeforeOverstock, stackBeforeNextMine, OWN_TURN_STEPS } from './rules/pieces';
export { upcomingTurnOrder, operateSupplies, isPowerPlantDecision } from './rules/production';
export { cardsLeftToDraw, nextCardDrawn } from './rules/cards';
export { playersOverHandLimit, overHandLimit, discardMoves, whoseMove } from './rules/handLimit';
export { startNextRound, dealFreeCards, settleCardDeal, oreChoiceOffered, oreInsteadAmount, oreChoiceFor, handOutComing, freeCardComing } from './rules/cardDeal';
export { canonicalAction, sameMove } from './actions';
export { beltDirections, type BeltDirection } from './rules/beltDirection';
export {
  mineSlotReward, cappedAmount, MINE_RESOURCE_REWARDS, MINE_UPGRADE_REWARDS, type MineSlotReward,
} from './rules/mineRewards';
export { mayStillClaim, claimBudget, onUpgradePoint, inOneBucket } from './rules/roundEndUpgrades';
export { listedForm, isListedMove } from './rules/legalActions';
export {
  roundEndStatus, actingAs, togetherActive, claimWaitsFor, hasFinished, pointerPlayer,
  type RoundEndStatus, type RoundEndPlayerStatus,
} from './rules/roundEndTogether';
export { isRoundEndAction, ROUND_END_ACTION_TYPES, type RoundEndAction } from './actions';
export { payMaterials, canAfford, isReservedPoint, directFlowAllowed, beltLaidThisTurn } from './rules/flow';
export { moduleBelowFloor } from './rules/modules';
export { buildingOwner, mayAddClaim, hasTwoOwners, materialsIn, lossIfModuleLeaves } from './rules/ownership';
export {
  teleporterOn, teleportersOf, hasTeleporter, teleporterCount, supplySlots, hasInputTeleporterOf, freeTeleporterSlots, withTeleporter,
} from './rules/teleporters';

export type {
  GameState,
  Player,
  BoardPiece,
  UnplacedPiece,
  Buffer,
  PieceStack,
  HexCoord,
  TurnPhase,
  PlayerId,
  Material,
  PieceType,
  CardType,
  RngState,
  RoundEndTogether,
  BonusMeasures,
} from './state';

export type { Action, RulesError } from './actions';
