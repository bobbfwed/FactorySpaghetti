// Who may act at the round end, by seat (RULES_CHANGES.md #61). With the engine's round end taken
// together (ROUND_END_PROCEDURE.together) every player who has not finished may make their
// round-end moves at the same time; the host takes a round-end move from any such seat. A seat's
// index is its engine PlayerId. Pure; shared by the host, the app and the interface.

import type { GameState, PlayerId } from '../engine/state';
import { legalActions, roundEndStatus, togetherActive } from '../engine';
import { activeSeat } from './room';

/** One seat's standing in a round end taken together. */
export interface SeatRoundEnd {
  readonly seat: number;
  /** Has finished their round-end steps (Done). */
  readonly finished: boolean;
  /** The seat their free claim waits for (an earlier player who may still claim), or null. */
  readonly claimWaitsFor: number | null;
  /** May not break down a Tesseract yet (an earlier player has not finished). */
  readonly tesseractWaits: boolean;
  /** Their upgrades and claims count for the Bonus Tesseracts now. */
  readonly countsNow: boolean;
  /** They changed a bonus measure that will count when every earlier player has finished. */
  readonly changesWaiting: boolean;
  /** Has a move they may make now (listed by the engine). */
  readonly mayAct: boolean;
}

/** True while the round end is taken together: the engine's procedure is on and it is the round end. */
export function togetherRoundEnd(game: GameState | null | undefined): boolean {
  return !!game && togetherActive(game);
}

/**
 * Every seat in a round end taken together, indexed by seat, with the pointer (the first player in
 * round-end order who has not finished); null at any other time.
 */
export function roundEndSeats(game: GameState | null | undefined): { pointer: number; seats: SeatRoundEnd[] } | null {
  if (!game) return null;
  const status = roundEndStatus(game);
  if (!status) return null;
  const seats: SeatRoundEnd[] = [];
  for (const p of status.players) {
    seats[p.player] = {
      seat: p.player,
      finished: p.finished,
      claimWaitsFor: p.claimWaitsFor,
      tesseractWaits: p.tesseractWaits,
      countsNow: p.countsNow,
      changesWaiting: p.changesWaiting,
      mayAct: !p.finished && legalActions(game, p.player).length > 0,
    };
  }
  return { pointer: status.pointer, seats };
}

/**
 * Whether `seat` may make an ordinary move now: in a round end taken together, when the engine lists
 * a move for it; otherwise when it is the active seat. (Operate-or-skip choices of other owners are
 * separate: pendingFactoryOps.)
 */
export function seatMayAct(game: GameState | null | undefined, seat: number | null): boolean {
  if (!game || seat === null || game.gameOver) return false;
  if (togetherRoundEnd(game)) return legalActions(game, seat as PlayerId).length > 0;
  return activeSeat(game) === seat;
}

/** The seats that may make an ordinary move now, in round-end order (see seatMayAct). */
export function seatsMayAct(game: GameState | null | undefined): number[] {
  if (!game || game.gameOver) return [];
  if (togetherRoundEnd(game)) return game.turnOrder.filter(p => legalActions(game, p).length > 0);
  const a = activeSeat(game);
  return a === null ? [] : [a];
}
