// Tutorial mode's advice: the move the game's strongest bot (the Hard Bot, id 'greedy') would make
// for this player now, with the reasons it is a good one. Pure and deterministic: no DOM, no clock,
// no randomness; the bot sees only what a player at the table can see. Memoised on the (immutable)
// state object, so a redraw never asks twice.

import type { Action } from '../engine/actions';
import type { GameState, PlayerId } from '../engine/state';
import { applyAction, legalActions } from '../engine/reducer';
import { claimWaitsFor } from '../engine/rules/roundEndTogether';
import { listedForm } from '../engine/rules/legalActions';
import { adjAt, getRole } from '../engine/rules/flow';
import { chooseAction as smartBot } from '../bots/greedyBot';
import { needlessOreLoad } from '../play/needlessLoad';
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
  if (legalActions(state, me).length > 0) return true;
  return state.phase === 'roll' && state.turnOrder[state.activePlayerIndex] === me
    && !state.pendingFactoryOps.some(e => e.ownerId === me);
}

/** On the turn of `me`, with no such decision of their own: the players who still decide whether to run an activated building. */
export function othersDeciding(state: GameState, me: PlayerId): PlayerId[] {
  if (state.gameOver || state.turnOrder[state.activePlayerIndex] !== me || state.pendingFactoryOps.some(e => e.ownerId === me)) return [];
  return [...new Set(state.pendingFactoryOps.map(e => e.ownerId))];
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

/**
 * `s` as the bot reads a chain of belts begun this turn. The bot goes on from the far end of the
 * last belt laid (the point it names second), and lays its own belts that way round; the interface
 * sends a belt as the engine lists it, lower point first, which is the same belt by the rules (it is
 * stored as given). So when only the second point of the player's last belt this turn joins up
 * (with a belt of theirs, or a Mine's ore exit or an output behind it) and the first is free, the
 * bot is shown that belt the other way round, and goes on from its free end, as the player will.
 * Only for asking the bot: the advice is for `s`, and every move is the same move in both.
 */
export function asTheBotReadsIt(s: GameState, me: PlayerId): GameState {
  const id = s.beltsPlacedThisTurn[s.beltsPlacedThisTurn.length - 1];
  const b = id === undefined ? undefined : s.belts.find(x => x.id === id);
  const piece = b ? s.board.find(p => p.id === b.pieceId) : undefined;
  if (!b || !piece || b.ownerId !== me) return s;
  const joins = (pos: number): boolean => {
    const n = adjAt(piece.coord, piece.rotation ?? 0, pos, s.board);
    if (!n) return false;
    const role = getRole(n.piece, n.pos);
    if (role === 'ore_output' || role === 'output_buffer') return true;
    return role === 'belt' && s.belts.some(x => x.ownerId === me && x.id !== b.id && x.pieceId === n.piece.id && (x.fromPoint === n.pos || x.toPoint === n.pos));
  };
  if (!joins(b.toPoint) || joins(b.fromPoint)) return s;
  return { ...s, belts: s.belts.map(x => (x.id === b.id ? { ...x, fromPoint: x.toPoint, toPoint: x.fromPoint } : x)) };
}

function compute(real: GameState, me: PlayerId, opts: AdviseOptions): Advice | null {
  if (!real.players[me] || !hasDecision(real, me)) return null;
  const state = asTheBotReadsIt(real, me);
  // While another player still decides about a building activated by my roll, my actions cannot be
  // ended, and a bot is never asked then (the host waits for the answer): one that has nothing more
  // to do falls back on the first move listed. That was shown as a tip, and it went as soon as the
  // others had answered (0.2.03: "Play Sink Hole", then "End your actions"). So the bot is asked as
  // if nobody were awaited, and when it would end the actions there is no tip yet.
  const awaited = othersDeciding(real, me).length > 0;
  const raw = smartBot(awaited ? { ...state, pendingFactoryOps: [] } : state, me);
  if (awaited && raw.type === 'END_ACTIONS') return null;
  // The same at a round end while my claim waits for an earlier player: it is not listed yet, so a bot
  // that only wants to claim finds nothing to do (the host does not ask it then). No tip until it is free.
  if (raw.type === 'END_ACTIONS' && state.phase === 'roundEnd' && claimWaitsFor(state, me) !== null) return null;
  // Going back a step (to the actions, or to place the piece or the meeple again) is a digital-game allowance, never advice.
  if (raw.type === 'UNDO_END_ACTIONS' || raw.type === 'UNDO_PLACE_PIECE' || raw.type === 'UNDO_PLACE_MEEPLE') return null;
  // Nor is loading an Ore that a Mine brings by itself (the bot does not make this move today).
  if (needlessOreLoad(state, me, raw)) return null;
  // The roll's dice are the host's: the suggestion is "roll", not a particular roll. A belt keeps
  // the direction the bot lays it in (the engine stores it as given, and the bot continues a chain
  // from its far end), so the interface marks its first point first (and a line of belts its start
  // before its far end); anything else is compared in the form legalActions lists it (a Scouting
  // Drone names the first piece of its kind).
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
      : after.winner !== null ? `That ends the game: ${names(after.winner)} has ${tesseractsOf(after, after.winner)} Tesseracts.` : 'That ends the game: another player has the Tesseracts to win.';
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
    ...(ex.line ? { line: ex.line } : {}),
  };
}
