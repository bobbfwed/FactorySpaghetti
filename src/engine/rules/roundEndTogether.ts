// The round end taken together (RULES_CHANGES.md #61; config ROUND_END_PROCEDURE.together).
//
// Every player takes their round-end steps at the same time, with exactly the results of the
// one-at-a-time round end (each player in `turnOrder`, the round-end order, in turn):
//
//   • The POINTER (`activePlayerIndex`) is the first player in `turnOrder` who has not finished.
//     Anything outside the engine that reads "the active player" reads the pointer.
//   • Who acts: a round-end move names its player (`by`, actions.ts RoundEndActor); absent means the
//     pointer player. A player who has finished (END_ACTIONS) has no moves.
//   • Claims wait in order: a player's free claim (`fromFreeClaim`) waits while an earlier player who
//     has not finished can still claim (Mine credits left and the free claim unused). Only claims
//     can take something from another player (the building), so claims happen in turn order.
//   • A Tesseract is broken down (or otherwise leaves the inventory) only by the pointer player: so
//     a player's Tesseract count never falls while they wait, and the count the pointer finds when
//     it reaches them is the highest they have had (see the win below).
//   • Each player's moves touch only their own part of the board: the Ore fill after running the
//     meeple building and the flow after finishing run on the actor's own buildings and teleporters
//     (flow.ts `owner`). A finished player's own flow is made when the pointer passes them (it may
//     drain a Tesseract into their inventory, which today counts only after their turn).
//   • Bonus Tesseracts and the win as in turn order: the bonus measures of the players AFTER the
//     pointer count as they were at the start of the round end (`roundEnd.base`; scoring.ts
//     countedMeasures). After a move: bonuses are worked out again; the pointer player is checked
//     for the Tesseracts to win after a move of their own (as today, after each of their moves but the last);
//     then the pointer advances one player at a time over finished players: make their flow, move
//     on, work the bonuses out again and check the new pointer player (as today when the turn passes
//     to them). The first player in round-end order is not checked before their first move (today
//     the end of the last turn checks only the player ending it).
//   • When the last player finishes, the whole board is settled once and the round ends as today.
//     The record (GameState.roundEnd) is dropped then, and when the game is won during the round end.
//   • The round end starts from a settled board in both procedures: the end of the round's last
//     turn moves the material on the whole board along (production.ts applyEndTurn, #65), so a
//     Leverage card played after Done with actions (a Teleporter, a claim) leaves nothing unsettled.
//     A state without its record (an older save, a hand-made state) still has the parts of the
//     players after the pointer settled when the record is made (withRoundEndRecord), as the
//     one-at-a-time round end's Done of the players before them would have.
//
// Why the results are the same as one at a time: a player's moves change only their own buildings,
// inventory and measures (no material, card or supply passes between players at the round end);
// the measures only rise during a round end, so working a bonus out after a jump of one player's
// measures gives the holder that step-by-step working out gives; and the player checked for the win
// at each moment sees the same counts as at the same point of the one-at-a-time round end. Proved
// by the tests in __tests__/roundEndTogether*.test.ts.

import type { GameState, PlayerId, RoundEndTogether } from '../state';
import type { Action, RulesError } from '../actions';
import { isRoundEndAction } from '../actions';
import { ROUND_END_PROCEDURE } from '../config';
import { bonusMeasures, checkTesseractVictory, postActionChecks, postRoundChecks, recomputeBonuses } from './scoring';
import { resolveDirectAdjacency } from './flow';
import { endRound } from './production';
import { settleLostClaims } from './ownership';
import { startNextRound } from './cardDeal';

type Result = { ok: true; state: GameState } | { ok: false; error: RulesError };

const refuse = (code: string, message: string): Result => ({ ok: false, error: { code, message } });

/** True when the round end is taken together now: the procedure is on, the phase is roundEnd and the game goes on. */
export function togetherActive(state: GameState): boolean {
  return ROUND_END_PROCEDURE.together && state.phase === 'roundEnd' && !state.gameOver;
}

/** The pointer player: the first player in round-end order who has not finished. */
export function pointerPlayer(state: GameState): PlayerId | undefined {
  return state.turnOrder[state.activePlayerIndex];
}

/**
 * The state with its round-end record (`roundEnd`), when the round end is taken together: as it is,
 * or made now when it is missing (the start of the round end, an older save, a hand-made state).
 * A missing record counts the players before the pointer as finished and takes the base measures
 * from the board as it is; the parts of the board of the players after the pointer are settled
 * (normally already so). The same object comes back when nothing is to be done.
 */
export function withRoundEndRecord(state: GameState): GameState {
  if (!togetherActive(state) || state.roundEnd) return state;
  const pointer = state.activePlayerIndex;
  const record: RoundEndTogether = {
    done: state.turnOrder.slice(0, pointer),
    base: state.players.map(p => bonusMeasures(state, p.id)),
  };
  let s: GameState = { ...state, roundEnd: record };
  for (const id of state.turnOrder.slice(pointer + 1)) s = resolveDirectAdjacency(s, id);
  return s;
}

/**
 * The state without its round-end record. withRoundEndRecord makes it again from the state, exactly
 * as it was as long as no player after the pointer has made a move (the record's base measures are
 * then those on the board, and the finished players are those before the pointer): true while the
 * host lets only the pointer player act. Used by the save (session/save.ts toSave) until the save
 * format carries the record.
 */
export function withoutRoundEndRecord(state: GameState): GameState {
  if (state.roundEnd === undefined) return state;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
  const { roundEnd: _record, ...rest } = state;
  return rest;
}

function record(state: GameState): RoundEndTogether {
  return state.roundEnd ?? { done: state.turnOrder.slice(0, state.activePlayerIndex), base: [] };
}

/** Whether `playerId` has finished their round-end steps (state with its record). */
export function hasFinished(state: GameState, playerId: PlayerId): boolean {
  return record(state).done.includes(playerId);
}

/** The player a move is made by in a round end taken together: its `by`, else the pointer player. */
export function actorOf(state: GameState, action: Action): PlayerId | undefined {
  return isRoundEndAction(action) && action.by !== undefined ? action.by : pointerPlayer(state);
}

/**
 * The earlier player `playerId`'s free claim waits for: the first player before them in round-end
 * order who has not finished and can still claim (Mine credits left, free claim unused); null when
 * none (the claim may be made).
 */
export function claimWaitsFor(state: GameState, playerId: PlayerId): PlayerId | null {
  const pos = state.turnOrder.indexOf(playerId);
  for (let i = 0; i < pos; i++) {
    const q = state.turnOrder[i]!;
    const p = state.players[q];
    if (!hasFinished(state, q) && p && p.freeActionCredits > 0 && !p.freeClaimUsed) return q;
  }
  return null;
}

/** Whether `playerId` still has the Mine's free claim to make (Mine credits left, free claim unused). */
function mayClaim(state: GameState, playerId: PlayerId): boolean {
  const p = state.players[playerId];
  return !!p && p.freeActionCredits > 0 && !p.freeClaimUsed;
}

/** Whether a move by `actor` is one that takes a Tesseract out of their inventory. */
function spendsTesseract(action: Action): boolean {
  return (action.type === 'EXCHANGE_MATERIALS' && action.give === 'tesseract') ||
    (action.type === 'LOAD_BUILDING_INPUT' && action.material === 'tesseract') ||
    // A supply through an input teleporter (no recipe takes a Tesseract today; kept for safety).
    (action.type === 'OPERATE_BUILDING' && (action.supply ?? []).includes('tesseract'));
}

// Why `actor` may not make `action` now (state with its record), or null.
function refusal(state: GameState, actor: PlayerId, action: Action): Result | null {
  if (!state.turnOrder.includes(actor) || !state.players[actor]) return refuse('NOT_A_PLAYER', `There is no player ${actor} in this game`);
  if (hasFinished(state, actor)) return refuse('ROUND_END_FINISHED', 'You have finished your round-end steps');
  if (action.type === 'CLAIM_BUILDING' && action.fromFreeClaim && claimWaitsFor(state, actor) !== null) {
    return refuse('CLAIM_WAITS', 'Your claim waits until the players before you who may claim have claimed or finished');
  }
  if (spendsTesseract(action) && actor !== pointerPlayer(state)) {
    return refuse('TESSERACT_WAITS', 'A Tesseract can be broken down only when the players before you have finished');
  }
  return null;
}

/**
 * The moves `playerId` may make in a round end taken together: `ownMoves` (the round-end moves
 * worked out as if it were their turn: legalActions' computeRoundEnd) without a waiting claim or
 * Tesseract break-down, each naming its player (`by`). Nothing once they have finished.
 */
export function togetherMoves(
  incoming: GameState,
  playerId: PlayerId,
  ownMoves: (view: GameState, playerId: PlayerId) => Action[],
): Action[] {
  const state = withRoundEndRecord(incoming);
  const pos = state.turnOrder.indexOf(playerId);
  if (pos < 0 || hasFinished(state, playerId)) return [];
  const blocked = claimWaitsFor(state, playerId) !== null;
  const notPointer = playerId !== pointerPlayer(state);
  return ownMoves({ ...state, activePlayerIndex: pos }, playerId)
    .filter(a => !(blocked && a.type === 'CLAIM_BUILDING' && a.fromFreeClaim))
    .filter(a => !(notPointer && spendsTesseract(a)))
    .map(a => (isRoundEndAction(a) ? { ...a, by: playerId } : a));
}

/**
 * A move in a round end taken together. `dispatch` applies one rule function as for the active
 * player (the reducer's raw dispatch); it is given a view of the state whose active player is the
 * actor, and the pointer is put back afterwards.
 */
export function applyTogether(
  incoming: GameState,
  action: Action,
  dispatch: (state: GameState, action: Action) => Result,
): Result {
  const state = withRoundEndRecord(incoming);
  const actor = actorOf(state, action);
  if (actor === undefined) return refuse('INTERNAL', 'No active player');
  const refused = refusal(state, actor, action);
  if (refused) return refused;
  const pointer = pointerPlayer(state);

  let s: GameState;
  if (action.type === 'END_ACTIONS') {
    // Finished: the own flow is made when the pointer passes them (advance).
    const rec = record(state);
    s = { ...state, roundEnd: { ...rec, done: [...rec.done, actor] } };
  } else {
    const r = dispatch({ ...state, activePlayerIndex: state.turnOrder.indexOf(actor) }, action);
    if (!r.ok) return r;
    if (r.state.phase !== 'roundEnd') return refuse('INTERNAL', `A round-end move left the round end (${r.state.phase})`);
    s = { ...r.state, activePlayerIndex: state.activePlayerIndex };
    if (actor !== pointer && s.players[actor]!.inventory.tesseract < state.players[actor]!.inventory.tesseract) {
      return refuse('TESSERACT_WAITS', 'A Tesseract can be broken down only when the players before you have finished');
    }
  }

  s = recomputeBonuses(settleLostClaims(s));
  // The pointer player is checked after a move of their own, as after each move of a turn today.
  if (actor === pointer && action.type !== 'END_ACTIONS') {
    s = checkTesseractVictory(s);
    if (s.gameOver) return { ok: true, state: withoutRoundEndRecord(s) };
  }
  return { ok: true, state: advance(s) };
}

// Moves the pointer over the finished players, one at a time, as the turn passed today: their own
// flow, the next player, bonuses again, and that player checked for the Tesseracts to win. After the last
// player the whole board is settled and the round ends (the checks of a round's end included).
function advance(state: GameState): GameState {
  let s = state;
  for (;;) {
    const k = s.activePlayerIndex;
    const p = s.turnOrder[k];
    if (p === undefined || !hasFinished(s, p)) return s;
    s = resolveDirectAdjacency(s, p);
    if (k >= s.turnOrder.length - 1) {
      // The last player has finished: the whole board once, as today's last Done, and the round ends.
      const ended = postActionChecks(settleLostClaims(endRound(resolveDirectAdjacency(s))));
      // Then the free Leverage cards (#63), as after the last round-end Done one at a time.
      return startNextRound(postRoundChecks(ended));
    }
    s = checkTesseractVictory(recomputeBonuses({ ...s, activePlayerIndex: k + 1 }));
    if (s.gameOver) return withoutRoundEndRecord(s);
  }
}

/**
 * The move as `me` makes it: in a round end taken together a round-end move without a player gets
 * `by: me` (for the bots, which build some moves themselves). Any other move as it is.
 */
export function actingAs(state: GameState, me: PlayerId, action: Action): Action {
  if (!togetherActive(state) || !isRoundEndAction(action) || action.by !== undefined) return action;
  return { ...action, by: me };
}

// ── For the interface and the host ────────────────────────────────────────────

export interface RoundEndPlayerStatus {
  readonly player: PlayerId;
  /** Finished their round-end steps (Done). */
  readonly finished: boolean;
  /** The earlier player their free claim waits for (claimWaitsFor), or null; null too when they have no claim to make (no Mine credits, or the free claim used). */
  readonly claimWaitsFor: PlayerId | null;
  /** Holds a Tesseract and may not break it down yet (not the pointer player and not finished). */
  readonly tesseractWaits: boolean;
  /** Their upgrades and claims count for the Bonus Tesseracts now (at or before the pointer). */
  readonly countsNow: boolean;
  /** Not counting yet, and they have already changed a bonus measure that will count when the pointer reaches them. */
  readonly changesWaiting: boolean;
}

export interface RoundEndStatus {
  /** The pointer player: the first in round-end order who has not finished. */
  readonly pointer: PlayerId;
  /** Every player, in round-end order (`turnOrder`). */
  readonly players: ReadonlyArray<RoundEndPlayerStatus>;
}

/** Where everyone stands in a round end taken together; null when the round end is not taken together now. */
export function roundEndStatus(incoming: GameState): RoundEndStatus | null {
  if (!togetherActive(incoming)) return null;
  const state = withRoundEndRecord(incoming);
  const pointer = pointerPlayer(state);
  if (pointer === undefined) return null;
  const base = record(state).base;
  return {
    pointer,
    players: state.turnOrder.map((player, i) => {
      const finished = hasFinished(state, player);
      const countsNow = i <= state.activePlayerIndex;
      const b = base[player];
      const live = countsNow || !b ? null : bonusMeasures(state, player);
      return {
        player,
        finished,
        claimWaitsFor: finished || !mayClaim(state, player) ? null : claimWaitsFor(state, player),
        tesseractWaits: !finished && player !== pointer && (state.players[player]?.inventory.tesseract ?? 0) > 0,
        countsNow,
        changesWaiting: !!live && !!b && (live.investor !== b.investor || live.empire !== b.empire || live.chain !== b.chain),
      };
    }),
  };
}
