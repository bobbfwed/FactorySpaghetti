// Tutorial mode's advice: the move the game's strongest bot (the Hard Bot, id 'greedy') would make
// for this player now, with the reasons it is a good one. Pure and deterministic: no DOM, no clock,
// no randomness; the bot sees only what a player at the table can see. Memoised on the (immutable)
// state object, so a redraw never asks twice.

import type { Action } from '../engine/actions';
import type { GameState, PlayerId } from '../engine/state';
import { applyAction, legalActions } from '../engine/reducer';
import { listedForm } from '../engine/rules/legalActions';
import { chooseAction as smartBot } from '../bots/greedyBot';
import type { Advice, AdviseOptions } from './types';
import { explain } from './explain';
import { planLines } from './plan';
import { bonusChanges, gainedWords, lostWords, namesFrom, tesseractsOf } from './facts';

/** Reasons shown at most (the card stays short on a phone). */
export const MAX_REASONS = 3;

/**
 * Whether `me` has a decision to make now: a listed move, or the roll of their own turn (the roll
 * is never listed: the dice are an input).
 */
export function hasDecision(state: GameState, me: PlayerId): boolean {
  if (state.gameOver) return false;
  // The engine lists round-end moves for every player who has not finished (the round end taken
  // together, RULES_CHANGES.md #61), but the host still takes them from the active player only.
  if (state.phase === 'roundEnd' && state.turnOrder[state.activePlayerIndex] !== me) return false;
  if (legalActions(state, me).length > 0) return true;
  return state.phase === 'roll' && state.turnOrder[state.activePlayerIndex] === me
    && !state.pendingFactoryOps.some(e => e.ownerId === me);
}

/** Of the players in `state`, the one with a decision to make among `seats` (the active one first), or null. */
export function deciding(state: GameState, seats: readonly PlayerId[]): PlayerId | null {
  if (state.gameOver) return null;
  const pending = seats.find(p => state.pendingFactoryOps.some(e => e.ownerId === p));
  if (pending !== undefined) return pending;
  const active = state.turnOrder[state.activePlayerIndex];
  if (active !== undefined && seats.includes(active) && hasDecision(state, active)) return active;
  return seats.find(p => hasDecision(state, p)) ?? null;
}

const cache = new WeakMap<GameState, Map<string, Advice | null>>();
let warned = false;

/**
 * The tutor's suggestion for `me` in `state`, or null when they have no decision to make (or the
 * advice could not be worked out: then the game goes on without it, and the console says so once).
 * Never throws and never changes `state`.
 */
export function advise(state: GameState, me: PlayerId, opts: AdviseOptions = {}): Advice | null {
  const key = `${me}|${(opts.names ?? []).join('\u0001')}`;
  let m = cache.get(state);
  if (!m) { m = new Map(); cache.set(state, m); }
  if (m.has(key)) return m.get(key)!;
  let result: Advice | null = null;
  try {
    result = compute(state, me, opts);
  } catch (e) {
    if (!warned) {
      warned = true;
      // eslint-disable-next-line no-console
      console.warn('Tutorial mode: no suggestion could be worked out for this move', e);
    }
    result = null;
  }
  m.set(key, result);
  return result;
}

function compute(state: GameState, me: PlayerId, opts: AdviseOptions): Advice | null {
  if (!state.players[me] || !hasDecision(state, me)) return null;
  const raw = smartBot(state, me);
  // Going back from the meeple step to the actions step is a digital-game allowance, never advice.
  if (raw.type === 'UNDO_END_ACTIONS') return null;
  // The roll's dice are the host's: the suggestion is "roll", not a particular roll. A belt keeps
  // the direction the bot lays it in (the engine stores it as given, and the bot continues a chain
  // from its far end), so the interface marks its first point first; anything else is compared in
  // the form legalActions lists it (a Scouting Drone names the first piece of its kind).
  const action: Action = raw.type === 'ROLL_DICE' ? { type: 'ROLL_DICE', rolls: [] }
    : raw.type === 'PLACE_BELT' ? raw : listedForm(state, raw);
  return adviceFor(state, me, action, opts);
}

/**
 * The advice for a given move `action` of `me` in `state` (the move the tutor suggests, or any
 * listed move in tests): headline, reasons and plan line. Null when the engine refuses the move.
 * May throw on a broken state; advise() catches.
 */
/** How the game ends with this move, as `me` sees it. */
function gameOverWords(after: GameState, me: PlayerId, names: (id: PlayerId) => string): string {
  if (after.gameOverReason === 'tesseracts') {
    return after.winner === me
      ? `That makes ${tesseractsOf(after, me)} Tesseracts (Bonus Tesseracts included): you win the game.`
      : `That ends the game: ${after.winner !== null ? names(after.winner) : 'another player'} has 4 Tesseracts.`;
  }
  if (after.winner === me) return 'That ends the game with the pieces used up, and you have the most points: you win.';
  if (after.tiedWinners.includes(me)) return 'That ends the game with the pieces used up: you share the win on points.';
  return `That ends the game with the pieces used up: ${after.winner !== null ? names(after.winner) : 'other players'} ${after.winner !== null ? 'has' : 'have'} the most points.`;
}

export function adviceFor(state: GameState, me: PlayerId, action: Action, opts: AdviseOptions = {}): Advice | null {
  const names = namesFrom(opts.names);
  let after: GameState | null = null;
  if (action.type !== 'ROLL_DICE') {
    const r = applyAction(state, action);
    if (!r.ok) return null; // never suggest a move the engine refuses
    after = r.state;
  }
  const ex = explain(state, me, action, after, names);
  const first: string[] = [];
  const tags = [...ex.tags];
  const covered = new Set<string>();
  if (after) {
    if (after.gameOver && !state.gameOver) {
      first.push(gameOverWords(after, me, names));
      tags.push(after.winner === me ? 'win' : 'game-over');
      covered.add('plan:win');
    }
    const ch = bonusChanges(state, after, me);
    for (const g of ch.gained) {
      first.push(gainedWords(g.kind, g.from, after, me, names));
      tags.push(`bonus:${g.kind}`);
      covered.add(`plan:${g.kind}`);
    }
    for (const l of ch.lost) { first.push(lostWords(l.kind, l.to, names)); tags.push(`bonus-lost:${l.kind}`); }
  }
  const reasons = [...first, ...ex.reasons];
  for (const t of tags) {
    if (t.endsWith(':reach')) covered.add(`plan:${t.split(':')[1]}`);
    if (t === 'first-tesseract') covered.add('plan:tesseractFactory');
  }
  const plan = planLines(state, me, names).find(l => !covered.has(l.tag) && !reasons.includes(l.text)) ?? null;
  if (plan) tags.push(plan.tag);
  return {
    action,
    headline: ex.headline,
    reasons: reasons.slice(0, MAX_REASONS),
    plan: plan?.text ?? null,
    tags,
  };
}
