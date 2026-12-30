// The round end taken together (RULES_CHANGES.md #61), as the interface tells it: who is still
// busy, who waits for whom, and what the local player's moves would be once nothing waits. Pure
// reads of the engine (roundEndStatus, legalActions); nothing here decides what is allowed.

import type { Action, ClaimBuildingAction } from '../engine/actions';
import type { GameState, PlayerId } from '../engine/state';
import { tesseractsToWin } from '../engine/config';
import { claimBudget, mayStillClaim, mineBeforeOverstock, onUpgradePoint, roundEndStatus, type RoundEndPlayerStatus, type RoundEndStatus } from '../engine';
import { moduleBelowFloor } from '../engine/rules/modules';
import { tesseractCount } from '../engine/rules/scoring';
import { playersOverHandLimit } from '../engine/rules/handLimit';
import { waitingMineLabel } from '../session/mineDrop';
import { actionKey, legalFor } from './info';
import { W, andList } from './words';

export interface RoundEndFacts {
  readonly status: RoundEndStatus;
  /** The local player's line, or null (watching, or not in the game). */
  readonly mine: RoundEndPlayerStatus | null;
  /** Players who have not finished, in round-end order. */
  readonly busy: PlayerId[];
  /** Players before the local player in round-end order who have not finished. */
  readonly before: PlayerId[];
}

/**
 * Between the rounds (phase cardDeal, #63): whom the table waits for. First every player over the
 * hand limit (choosing a card to discard, all at once), then the player placing the pieces of a free
 * Overstock Supplies (the engine's active player then); `queued`: those whose free Overstock
 * Supplies comes after; `mine`: the dropped Mine placed before the next piece (#70), in words (absent:
 * none). Null in every other phase.
 */
export function cardDealFacts(g: GameState): { discarding: PlayerId[]; placing: PlayerId | null; queued: PlayerId[]; mine?: string } | null {
  if (g.gameOver || g.phase !== 'cardDeal') return null;
  const discarding = playersOverHandLimit(g);
  const placing = discarding.length === 0 && g.overstockPieces.length > 0 ? g.turnOrder[g.activePlayerIndex] ?? null : null;
  return { discarding, placing, queued: [...(g.cardDeal?.overstock ?? [])], ...(mineBeforeOverstock(g) ? { mine: waitingMineLabel(g) } : {}) };
}

/**
 * Where everyone stands, seen from `me`; null when the round end is not taken together now. The
 * one place the interface reads the engine's roundEndStatus (engine player id = seat index), so a
 * seat-based helper can take its place.
 */
export function roundEndFacts(g: GameState, me: number | null): RoundEndFacts | null {
  const status = roundEndStatus(g);
  if (!status) return null;
  const mine = me === null ? null : status.players.find(p => p.player === me) ?? null;
  const busy = status.players.filter(p => !p.finished).map(p => p.player);
  const pos = me === null ? -1 : g.turnOrder.indexOf(me as PlayerId);
  const before = pos < 0 ? [] : status.players.slice(0, pos).filter(p => !p.finished).map(p => p.player);
  return { status, mine, busy, before };
}

/** Whether `me` may take round-end steps now (a round end taken together, not finished yet). */
export function busyAtRoundEnd(g: GameState, me: number | null): boolean {
  const f = roundEndFacts(g, me);
  return !!f?.mine && !f.mine.finished;
}

/** "Ann", "Ann and Cy", "Ann, Bea and Cy". */
export function namesOf(ids: readonly PlayerId[], nameOf: (id: PlayerId) => string): string {
  return andList(ids.map(nameOf));
}

/** "Waiting for Ann and Cy to finish their round-end steps." (null when nobody is busy). */
export function waitingLine(g: GameState, me: number | null, nameOf: (id: PlayerId) => string): string | null {
  const f = roundEndFacts(g, me);
  if (!f) return null;
  const others = f.busy.filter(p => p !== me);
  return others.length === 0 ? null : W.waitingRoundEndTogether(namesOf(others, nameOf));
}

/** Moves of mine that wait for earlier players: the claims and the Tesseract break-down. */
export interface WaitingMoves {
  /** Claims the engine would list once the earlier players have finished (not listed now). */
  readonly claims: ClaimBuildingAction[];
  /** Breaking down a Tesseract would be listed once the earlier players have finished. */
  readonly tesseract: boolean;
}

const NONE: WaitingMoves = { claims: [], tesseract: false };
const waitCache = new WeakMap<GameState, Map<number, WaitingMoves>>();

/**
 * What the engine would list for `me` if every player before them had finished (the same state,
 * those players marked finished and `me` as the pointer), less what it lists now: the claims and
 * the Tesseract break-down that wait. Asked of the engine, never worked out here.
 */
export function waitingMoves(g: GameState, me: number): WaitingMoves {
  const f = roundEndFacts(g, me);
  if (!f?.mine || f.mine.finished || (f.mine.claimWaitsFor === null && !f.mine.tesseractWaits)) return NONE;
  let m = waitCache.get(g);
  if (!m) { m = new Map(); waitCache.set(g, m); }
  const hit = m.get(me);
  if (hit) return hit;
  const pos = g.turnOrder.indexOf(me as PlayerId);
  const earlier = g.turnOrder.slice(0, pos);
  const hypo: GameState = {
    ...g,
    activePlayerIndex: pos,
    ...(g.roundEnd ? { roundEnd: { ...g.roundEnd, done: [...new Set([...g.roundEnd.done, ...earlier])] } } : {}),
  };
  const now = new Set(legalFor(g, me as PlayerId).map(actionKey));
  const later = legalFor(hypo, me as PlayerId).filter(a => !now.has(actionKey(a)));
  const out: WaitingMoves = {
    claims: later.filter((a): a is ClaimBuildingAction => a.type === 'CLAIM_BUILDING' && !!a.fromFreeClaim),
    tesseract: later.some((a: Action) => a.type === 'EXCHANGE_MATERIALS' && a.give === 'tesseract'),
  };
  m.set(me, out);
  return out;
}

/** The claim of `me` waits for an earlier player (and there is something to claim then): that player, or null. */
export function claimWaitingFor(g: GameState, me: number): PlayerId | null {
  const f = roundEndFacts(g, me);
  if (!f?.mine || f.mine.finished || f.mine.claimWaitsFor === null || !mayStillClaim(g, me as PlayerId)) return null;
  return waitingMoves(g, me).claims.length > 0 ? f.mine.claimWaitsFor : null;
}

/** Whether the engine lists a claim for `me` now, paid from the upgrades of the round end. */
export function claimListed(legal: readonly Action[]): boolean {
  return legal.some(a => a.type === 'CLAIM_BUILDING' && !!a.fromFreeClaim);
}

/**
 * Why `me` cannot claim a building at this round end, in one sentence; null when they can (now, or
 * once an earlier player has claimed or finished: roundEndNotes says that), outside the round end,
 * and when nothing is left to claim. Whether a claim is possible is the engine's answer; the sentence
 * says which of its conditions fails (#74).
 */
export function noClaimReason(g: GameState, me: number): string | null {
  const p = g.players[me];
  if (!p || g.gameOver || g.phase !== 'roundEnd') return null;
  if (!mayStillClaim(g, me as PlayerId)) {
    return !onUpgradePoint(p) ? W.noClaimPoint : p.freeClaimUsed ? W.noClaimUsed : W.noClaimUpgrades;
  }
  if (claimListed(legalFor(g, me as PlayerId)) || claimWaitingFor(g, me) !== null) return null;
  const left = claimBudget(p);
  const lowest = p.controlModules.filter(m => !moduleBelowFloor(m, g.mineCount)).sort((x, y) => x - y)[0] ?? null;
  const cost = lowest === null ? 0 : lowest - g.mineCount + 1;
  return lowest !== null && cost <= left ? null : W.noClaimModule(left, lowest, cost);
}

/**
 * The upgrades `me` has left in their round-end steps and whether they may claim, with the reason
 * when they cannot (the text view, where no building can be tapped to ask); null when it is not
 * theirs to act.
 */
export function upgradesLeftText(g: GameState, me: number): string | null {
  const p = g.players[me];
  if (!p || g.phase !== 'roundEnd' || !legalFor(g, me as PlayerId).some(a => a.type === 'END_ACTIONS')) return null;
  const why = noClaimReason(g, me);
  const left = W.upgradesLeft(p.freeUpgradesRemaining, why === null && mayStillClaim(g, me as PlayerId));
  // With no upgrades left the reason would only say it again.
  return why === null || why === W.noClaimUpgrades ? left : `${left} ${why}`;
}

/** "Ann and Bea" for the players before me when they are few; null when there are more than two. */
function shortBefore(f: RoundEndFacts, nameOf: (id: PlayerId) => string): string | null {
  return f.before.length > 0 && f.before.length <= 2 ? namesOf(f.before, nameOf) : null;
}

/** Why breaking down a Tesseract waits, in words. */
export function tesseractWaitText(g: GameState, me: number, nameOf: (id: PlayerId) => string): string {
  const f = roundEndFacts(g, me);
  return W.tesseractWaits(f ? shortBefore(f, nameOf) : null);
}

/**
 * The standing notes of the local player's round end taken together: a claim that waits, upgrades
 * that do not count for the Bonus Tesseracts yet, the Tesseracts to win that win only once the players
 * before have finished. Empty outside a round end taken together.
 */
export function roundEndNotes(g: GameState, me: number | null, nameOf: (id: PlayerId) => string): string[] {
  if (me === null) return [];
  const f = roundEndFacts(g, me);
  if (!f?.mine) return [];
  const out: string[] = [];
  const claimWait = claimWaitingFor(g, me);
  if (claimWait !== null) out.push(W.claimWaits(nameOf(claimWait)));
  if (f.mine.changesWaiting && f.before.length > 0) out.push(W.changesWait(namesOf(f.before, nameOf), f.before.length));
  if (me !== f.status.pointer && tesseractCount(g, me as PlayerId) >= tesseractsToWin(g.playerCount)) out.push(W.winWaits(tesseractCount(g, me as PlayerId)));
  return out;
}

/** The parts of a room the round-end countdowns are read from (session/room.ts Room). */
export interface DeadlineSource {
  readonly roundEndDeadline: number | null;
  /** By seat (the host of a round end taken together); absent from an older host. */
  readonly roundEndDeadlines?: ReadonlyArray<number | null>;
}

/**
 * The round-end countdown of one seat (host clock ms), or null when none runs for it: the seat's
 * own entry when the room carries one per seat, else the single deadline, which is the active seat's.
 */
export function seatDeadline(room: DeadlineSource, g: GameState, seat: number): number | null {
  if (g.gameOver || g.phase !== 'roundEnd') return null;
  const per = room.roundEndDeadlines;
  if (per) return per[seat] ?? null;
  return g.turnOrder[g.activePlayerIndex] === seat ? room.roundEndDeadline : null;
}
