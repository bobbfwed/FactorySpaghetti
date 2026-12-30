import type { GameState, PlayerId } from './state';
import { GO_BACK_AFTER_ACTIONS, GO_BACK_TO_MEEPLE, GO_BACK_TO_PLACEMENT, tesseractsToWin } from './config';
import {
  goBackError, goBackRecord, meepleBackError, placementBackError, placementRecord, restoreActions, restorePlacement,
  takeMeepleBack, withoutGoBack,
} from './rules/goBack';
import type { Action, RulesError, SkipFactoryRollAction, ExchangeMaterialsAction } from './actions';
import { applySetupClaim } from './rules/setupClaim';
import { applyDrawPiece, applyPlacePiece, skipEmptyPlacePiece } from './rules/pieces';
import {
  applyRollDice,
  applyEndActions,
  applyPlaceMeeple,
  applyEndTurn,
  applyLoadBuildingInput,
  applyOperateBuilding,
  applyCollectOutput,
  applySkipFactoryRoll,
  applyExchangeMaterials,
  endTurnError,
} from './rules/production';
import {
  applyPlaceBelt, applyRemoveBelt, applyUndoBelts, applyPlaceTeleporter, applyBuyBelt,
} from './rules/flow';
import { settleLostClaims } from './rules/ownership';
import {
  applyClaimBuilding,
  applyUpgradeBuilding,
  applyBuyMine,
  applyPlaceMine,
} from './rules/buildings';
import { applyBuyCard, applyPlayCard, applyPlaceOverstockPiece } from './rules/cards';
import {
  recomputeBonuses,
  tesseractCount,
  postActionChecks,
  postRoundChecks,
} from './rules/scoring';
import { legalActions as computeLegalActions } from './rules/legalActions';
import { applyTogether, togetherActive, withRoundEndRecord } from './rules/roundEndTogether';
import { isRoundEndAction } from './actions';
import { applyDiscardCard, handLimitGate } from './rules/handLimit';
import { oreChoiceFor, oreChoiceOffered, settleCardDeal, startNextRound } from './rules/cardDeal';
import { actorOf } from './rules/roundEndTogether';

export type ApplyResult =
  | { ok: true; state: GameState }
  | { ok: false; error: RulesError };

// Raw dispatch — no victory checks.
function dispatch(state: GameState, action: Action): ApplyResult {
  switch (action.type) {
    case 'SETUP_CLAIM':           return applySetupClaim(state, action);
    case 'DRAW_PIECE':            return applyDrawPiece(state, action);
    case 'PLACE_PIECE':           return applyPlacePiece(state, action);
    case 'ROLL_DICE':             return applyRollDice(state, action);
    case 'END_ACTIONS':           return applyEndActions(state);
    case 'PLACE_MEEPLE':         return applyPlaceMeeple(state, action.pieceId, action.slotIndex);
    case 'END_TURN':             return applyEndTurn(state);
    case 'PLACE_BELT':           return applyPlaceBelt(state, action);
    case 'REMOVE_BELT':          return applyRemoveBelt(state, action);
    case 'UNDO_BELTS':           return applyUndoBelts(state);
    // Handled in applyAction before any other move (it bypasses the checks after a move).
    case 'UNDO_END_ACTIONS':
    case 'UNDO_PLACE_MEEPLE':
    case 'UNDO_PLACE_PIECE':     return { ok: false, error: { code: 'INTERNAL', message: 'Going back is handled by applyAction' } };
    case 'PLACE_TELEPORTER':     return applyPlaceTeleporter(state, action);
    case 'CLAIM_BUILDING':       return applyClaimBuilding(state, action);
    case 'UPGRADE_BUILDING':     return applyUpgradeBuilding(state, action);
    case 'BUY_MINE':             return applyBuyMine(state, action);
    case 'PLACE_MINE':           return applyPlaceMine(state, action);
    case 'BUY_CARD':             return applyBuyCard(state, action);
    case 'PLAY_CARD':            return applyPlayCard(state, action);
    // Handled in applyAction before any other move (rules/handLimit.ts).
    case 'DISCARD_CARD':         return applyDiscardCard(state, action);
    case 'PLACE_OVERSTOCK_PIECE': return applyPlaceOverstockPiece(state, action);
    case 'BUY_BELT':             return applyBuyBelt(state);
    case 'LOAD_BUILDING_INPUT':  return applyLoadBuildingInput(state, action);
    case 'OPERATE_BUILDING':     return applyOperateBuilding(state, action);
    case 'COLLECT_OUTPUT':       return applyCollectOutput(state, action);
    case 'SKIP_FACTORY_ROLL':    return applySkipFactoryRoll(state, action as SkipFactoryRollAction);
    case 'EXCHANGE_MATERIALS':   return applyExchangeMaterials(state, action as ExchangeMaterialsAction);
  }
}

// While the active player has an operate-or-skip decision of their own pending (a factory of
// theirs that the roll activated), they must make it before anything else: every other move
// is refused. Answering any owner's own pending entry stays allowed (RULES_CHANGES.md #40).
function decisionPending(state: GameState, action: Action): ApplyResult | null {
  if (action.type === 'OPERATE_BUILDING' || action.type === 'SKIP_FACTORY_ROLL') return null;
  const activeId = state.turnOrder[state.activePlayerIndex];
  if (activeId === undefined || !state.pendingFactoryOps.some(e => e.ownerId === activeId)) return null;
  return {
    ok: false,
    error: { code: 'DECISION_PENDING', message: 'Run or skip your activated factory before doing anything else' },
  };
}

export function applyAction(incoming: GameState, action: Action): ApplyResult {
  if (incoming.gameOver) {
    return { ok: false, error: { code: 'GAME_OVER', message: 'The game is already over' } };
  }
  // Whatever state the engine is given (an older save, a hand-made one), a building without an
  // owner is settled before the move is judged: its material goes to the bank, its Teleporters
  // back to their placers, and a decision about a building its player does not own is dropped
  // (#58). The same object comes back when nothing needs settling (every state the engine makes);
  // legalActions judges the same settled state, so the two agree.
  const settledState = settleLostClaims(incoming);
  // A hand over the limit (#62): only discards, by the players over it, until none is.
  const discard = handLimitGate(settledState, action);
  // After the free cards of a round end (#63), the last discard lets the deal go on.
  if (discard) return discard.ok && discard.state.phase === 'cardDeal' ? { ok: true, state: settleCardDeal(discard.state) } : discard;
  if (settledState.phase === 'cardDeal') return applyCardDealMove(settledState, action);
  const pending = decisionPending(settledState, action);
  if (pending) return pending;

  // Going back to the actions step returns exactly the state from before Done with actions (#59).
  if (action.type === 'UNDO_END_ACTIONS') {
    const refused = goBackError(settledState, GO_BACK_AFTER_ACTIONS);
    return refused ? { ok: false, error: refused } : { ok: true, state: restoreActions(settledState) };
  }
  // Going back to the place-a-piece step, exactly as before the piece (or dropped Mine) was placed (#69).
  if (action.type === 'UNDO_PLACE_PIECE') {
    const refused = placementBackError(settledState, GO_BACK_TO_PLACEMENT);
    return refused ? { ok: false, error: refused } : { ok: true, state: restorePlacement(settledState) };
  }
  // Taking the meeple back, to place it again in the same step (#75).
  if (action.type === 'UNDO_PLACE_MEEPLE') {
    const refused = meepleBackError(settledState, GO_BACK_TO_MEEPLE);
    return refused ? { ok: false, error: refused } : { ok: true, state: takeMeepleBack(settledState) };
  }
  // Every other move drops the records: one step back only (an END_ACTIONS or a placement below
  // makes a new one).
  // A round-end Done that chose Ore instead of the free card (#68) is remembered.
  const chose = withOreChoice(withoutGoBack(settledState), action);
  if (!chose.ok) return chose;
  const state = chose.state;
  // The round end taken together (#61): every player who has not finished may act; the procedure
  // makes its own checks after the move (rules/roundEndTogether.ts).
  if (togetherActive(state)) return applyTogether(state, action, dispatch);
  const wrongActor = actorError(state, action);
  if (wrongActor) return wrongActor;
  if (action.type === 'END_ACTIONS') return withGoBackRecord(state, applyAfterChecks(state, action));
  if (action.type === 'PLACE_PIECE' || action.type === 'PLACE_MINE') return withPlacementRecord(state, applyAfterChecks(state, action));
  return applyAfterChecks(state, action);
}

// A round-end move may name its player (`by`, #61); outside a round end taken together that must be
// the player the engine acts for: the active player, or the owner named by an operate.
function actorError(state: GameState, action: Action): ApplyResult | null {
  if (!isRoundEndAction(action) || action.by === undefined) return null;
  const acting = action.type === 'OPERATE_BUILDING' && action.ownerId !== undefined
    ? action.ownerId
    : state.turnOrder[state.activePlayerIndex];
  if (action.by === acting) return null;
  return { ok: false, error: { code: 'NOT_YOUR_TURN', message: 'It is not your turn' } };
}

// The record that lets the player go back, on an END_ACTIONS that ends their actions step and leads
// to their meeple step (not at the round end, not when the game ended) — #59.
function withGoBackRecord(before: GameState, result: ApplyResult): ApplyResult {
  if (!result.ok || !GO_BACK_AFTER_ACTIONS) return result;
  const after = result.state;
  if (before.phase !== 'actions' || after.phase !== 'placeMeeple' || after.gameOver) return result;
  if (after.activePlayerIndex !== before.activePlayerIndex || after.round !== before.round) return result;
  const record = goBackRecord(before, after);
  return record ? { ok: true, state: { ...after, actionsUndo: record } } : result;
}

// The record that lets the player take the piece back, on a placement that leads to their roll (not
// when the game ended) — #69.
function withPlacementRecord(before: GameState, result: ApplyResult): ApplyResult {
  if (!result.ok || !GO_BACK_TO_PLACEMENT) return result;
  const after = result.state;
  if (before.phase !== 'placePiece' || after.phase !== 'roll' || after.gameOver) return result;
  const record = placementRecord(before, after);
  return record ? { ok: true, state: { ...after, placementUndo: record } } : result;
}

// A move (other than going back) on the settled state, with the checks every move gets.
function applyAfterChecks(state: GameState, action: Action): ApplyResult {
  // END_TURN is special: Tesseract victory is checked for the player ENDING their turn,
  // before the turn pointer advances to the next player.
  if (action.type === 'END_TURN') {
    const refused = endTurnError(state);
    if (refused) return refused;
    const withBonuses = recomputeBonuses(state);
    const activeId = withBonuses.turnOrder[withBonuses.activePlayerIndex];

    if (activeId !== undefined && tesseractCount(withBonuses, activeId) >= tesseractsToWin(withBonuses.playerCount)) {
      return {
        ok: true,
        state: {
          ...withBonuses,
          gameOver: true,
          gameOverReason: 'tesseracts',
          winner: activeId,
          tiedWinners: [],
        },
      };
    }

    const result = applyEndTurn(withBonuses);
    if (!result.ok) return result;

    // The board running out no longer ends the game here: the round is finished first (the
    // check runs when the round-end turns are over, below). A next player with nothing to draw
    // goes straight to the roll (RULES_CHANGES.md #44).
    // A round end taken together starts with its record (#61; nothing else changes then).
    return { ok: true, state: withRoundEndRecord(skipEmptyPlacePiece(recomputeBonuses(settleLostClaims(result.state)))) };
  }

  const result = dispatch(state, action);
  if (!result.ok) return result;

  // Skip victory/bonus checks during setup phases — no Tesseracts possible yet.
  if (result.state.phase === 'setupClaimPF' || result.state.phase === 'setupClaimPP') {
    return result;
  }

  // A building that lost its owner is settled: its Teleporters go back to their placers and its
  // material to the bank (after any action, so every claim-removing effect is covered; #37, #58).
  // Then recompute bonuses and check if the active player just reached the Tesseracts to win.
  const after = postActionChecks(settleLostClaims(result.state));
  // The last round-end turn ends the round: if every board piece has been played, the game ends
  // now, on points (postRoundChecks; RULES_CHANGES.md #44).
  // Then the free Leverage cards (#63; startNextRound starts the next round when nothing is open).
  const roundOver = state.phase === 'roundEnd' && after.phase === 'placePiece';
  return { ok: true, state: roundOver ? startNextRound(postRoundChecks(after)) : skipEmptyPlacePiece(after) };
}

// A move after the free cards of a round end (phase cardDeal, #63): only placing a free Overstock
// Supplies piece, or the dropped Mine that goes before it (#70), by the player whose pieces they are
// (discards are the hand limit's, above).
// Bonuses are worked out again; nobody can win here. Then whatever is open is played out.
function applyCardDealMove(state: GameState, action: Action): ApplyResult {
  if (action.type !== 'PLACE_OVERSTOCK_PIECE' && action.type !== 'PLACE_MINE') {
    return { ok: false, error: { code: 'WRONG_PHASE', message: 'Between the rounds only the free cards are dealt with' } };
  }
  const result = dispatch(state, action);
  if (!result.ok) return result;
  return { ok: true, state: settleCardDeal(recomputeBonuses(settleLostClaims(result.state))) };
}

// The round-end Done may carry the choice of Ore instead of the free card (#68,
// ROUND_END_CARD.oreInstead): remembered for the hand-out. `take: 'card'` is the plain Done. Refused
// where legalActions does not list it: switched off, outside the round end, or for a player it would
// give nothing (they hold the most Ore allowed).
function withOreChoice(state: GameState, action: Action): ApplyResult {
  if (action.type !== 'END_ACTIONS' || action.take === undefined || action.take === 'card') return { ok: true, state };
  const refused: ApplyResult = { ok: false, error: { code: 'NO_ORE_CHOICE', message: 'Ore instead of the free Leverage card is not offered' } };
  if (action.take !== 'ore' || !oreChoiceOffered() || state.phase !== 'roundEnd') return refused;
  const actor = togetherActive(state) ? actorOf(withRoundEndRecord(state), action) : state.turnOrder[state.activePlayerIndex];
  if (actor === undefined) return { ok: false, error: { code: 'INTERNAL', message: 'No active player' } };
  if (oreChoiceFor(state, actor) === 0) return refused;
  const chosen = state.oreInstead ?? [];
  return { ok: true, state: chosen.includes(actor) ? state : { ...state, oreInstead: [...chosen, actor] } };
}

// Returns every legal action for the given player in the current state.
// Powers both the UI (grey-out illegal moves) and the bots.
export function legalActions(state: GameState, playerId: PlayerId): Action[] {
  return computeLegalActions(state, playerId);
}
