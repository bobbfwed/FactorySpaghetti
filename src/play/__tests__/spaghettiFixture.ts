// Test and development fixture (not part of the production build): a 4-player late-game board
// with as much belt "spaghetti" as the rules allow, for the README picture. Used by the browser
// page dev/spaghetti.html and by spaghetti.test.ts (which checks it loads as a save); it has no
// DOM, so it also runs with vite-node.
//
// How the board is made (the "recipe"): four Hard Bots (Ann, Bea, Cy, Dee) play a seeded game
// straight through the engine, with the host's seeded dice. From a set round on, at the start of
// each player's actions step, that player is handed just the belts for a few long routes (an edit
// of the state: their supply goes up by the belts laid, and back down afterwards), and the routes
// are laid as ordinary PLACE_BELT moves that applyAction accepts one belt at a time. A route is the
// shortest belt chain (planRoute, the engine's findBeltPath) between two far-apart points, the
// longest of a seeded sample. No belt is ever written into the state by hand. The game then goes
// on with the bots until the board is late (few pieces left in the stacks) and it is Ann's actions
// step with nothing pending; Ann is then a person and the others stay Hard Bots.

import { applyAction, createGame, legalActions } from '../../engine';
import { ROUND_END_CARD } from '../../engine/config';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { createRng, nextIntBelow, type RngState } from '../../engine/rng';
import type { RoutePoint } from '../../engine/routing';
// The Hard Bot as it played when the recipe was chosen (its card valuation changed on 2026-12-16;
// 'greedy-table' keeps the earlier play, so the board of the README picture stays the same).
import { tableBot as greedy } from '../../bots/greedyBot';
import { planRoute, reachableEnds, routeEnds, type Seg } from '../route';
import { describeAction } from '../../session/describe';
import { diceRngFromSeed, rollDice } from '../../session/dice';
import type { LogEntry, Room, Seat } from '../../session/room';
import { SEAT_COLORS, appendLog, defaultSettings, newLobbyRoom, openSeat } from '../../session/room';
import { pieceCells } from '../../table/layout';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

export const NAMES = ['Ann', 'Bea', 'Cy', 'Dee'] as const;
export const names = (seat: number): string => NAMES[seat] ?? `Seat ${seat + 1}`;

export interface Recipe {
  /** The game's seed (also seeds the dice and the choice of routes). */
  readonly seed: number;
  /** Routes are added from this round on, while all three Mines are in play. */
  readonly fromRound: number;
  /** Long routes added at the start of each player's actions step. */
  readonly routesPerTurn: number;
  /** Stop adding routes once this many belts are on the board. */
  readonly beltTarget: number;
  /** The game is "late" once at most this many pieces are left in the stacks. */
  readonly piecesLeft: number;
  /** Routes are between 3 and this many belts long (longer ones are left out of the sample). */
  readonly maxRoute: number;
  /** At most this many belts are added for one player (so that all four colours wind about). */
  readonly perPlayer: number;
}

/**
 * The recipe of the belt-spaghetti board: seed 6 scored best of seeds 1..12 with these settings (seed 1
 * until Mine 3 came to wait for stack 2, RULES_CHANGES.md #73; the README picture was made with it)
 * (findSpaghetti: most belts, and the fewest belts of any one player as high as can be).
 */
export const RECIPE: Recipe = { seed: 6, fromRound: 4, routesPerTurn: 2, beltTarget: 120, piecesLeft: 6, maxRoute: 10, perPlayer: 24 };

export interface Stats {
  readonly seed: number;
  readonly round: number;
  readonly seq: number;
  readonly beltsByPlayer: readonly number[];
  readonly belts: number;
  /** Belts laid by the recipe's added routes (the rest the bots laid themselves). */
  readonly added: number;
  readonly routes: number;
  readonly longestRoute: number;
  readonly pieces: number;
  readonly piecesLeft: number;
  readonly mines: number;
  readonly claimed: number;
  readonly teleporters: number;
  readonly meeples: number;
  readonly tesseracts: readonly number[];
}

export interface Built { readonly room: Room; readonly stats: Stats; readonly recipe: Recipe }

const actorOf = (g: GameState): PlayerId => (playersOverHandLimit(g)[0] ?? g.pendingFactoryOps[0]?.ownerId) ?? g.turnOrder[g.activePlayerIndex]!;
const piecesInStacks = (g: GameState): number => g.stacks.reduce((n, s) => n + s.pieces.length, 0);
const quiet = (g: GameState): boolean => g.phase === 'actions' && g.pendingFactoryOps.length === 0 && g.overstockPieces.length === 0 && !g.gameOver;

function pick<T>(xs: readonly T[], n: number, rng: RngState): [T[], RngState] {
  const pool = [...xs];
  const out: T[] = [];
  let r = rng;
  while (out.length < n && pool.length > 0) {
    const [i, next] = nextIntBelow(r, pool.length);
    r = next;
    out.push(pool.splice(i, 1)[0]!);
  }
  return [out, r];
}

/** The one edit of the state the recipe makes: `n` more belts in player `p`'s supply. */
function handBelts(g: GameState, p: PlayerId, n: number): GameState {
  return { ...g, players: g.players.map(x => (x.id === p ? { ...x, beltsRemaining: x.beltsRemaining + n } : x)) };
}

/** Lay `segs` in order as the active player, handed exactly the belts it needs; null when the engine refuses any belt. */
function layRoute(g: GameState, p: PlayerId, segs: readonly Seg[]): { g: GameState; actions: Action[] } | null {
  const have = g.players[p]!.beltsRemaining;
  let s = handBelts(g, p, segs.length);
  const actions: Action[] = [];
  for (const seg of segs) {
    const a: Action = { type: 'PLACE_BELT', pieceId: seg.pieceId, fromPoint: seg.from, toPoint: seg.to };
    const r = applyAction(s, a);
    if (!r.ok) return null;
    s = r.state;
    actions.push(a);
  }
  // Every belt handed over was laid: the supply is back where it was.
  if (s.players[p]!.beltsRemaining !== have) return null;
  return { g: s, actions };
}

/** The longest route of a seeded sample of start and end points that the engine lets `p` lay now. */
function longestRoute(g: GameState, p: PlayerId, rng: RngState, maxLen: number): [Seg[] | null, RngState] {
  let r = rng;
  const [starts, r1] = pick(routeEnds(g, p), 16, r);
  r = r1;
  let best: Seg[] | null = null;
  let bestScore = 0;
  for (const start of starts) {
    const [ends, r2] = pick(reachableEnds(g, p, start), 14, r);
    r = r2;
    for (const end of ends) {
      const segs = planRoute(g, p, start, end);
      if (!segs || segs.length < 3 || segs.length > maxLen) continue;
      // Long, through many different pieces, and better still from a Mine or building to another.
      const pieces = new Set(segs.map(x => x.pieceId)).size;
      const onBuilding = (pt: RoutePoint): number => (g.board.find(b => b.id === pt.pieceId)?.type === 'blank' ? 0 : 2);
      const score = segs.length + pieces + onBuilding(start) + onBuilding(end);
      if (score > bestScore && layRoute(g, p, segs)) { best = segs; bestScore = score; }
    }
  }
  return [best, r];
}

function roomOf(g: GameState, seq: number, dice: number, log: LogEntry[]): Room {
  const base = newLobbyRoom('SPAGH', 'Ann', { ...defaultSettings(), playerCount: 4 });
  const seats: Seat[] = NAMES.map((name, i) => ({
    ...openSeat(i, SEAT_COLORS[i]!), kind: i === 0 ? 'human' as const : 'bot' as const, name, botId: i === 0 ? null : 'greedy',
  }));
  return { ...base, phase: 'playing', seats, game: g, seq, diceRng: dice, log };
}

function statsOf(g: GameState, seed: number, seq: number, added: number, routes: number, longest: number): Stats {
  return {
    seed, round: g.round, seq,
    beltsByPlayer: g.players.map(p => g.belts.filter(b => b.ownerId === p.id).length),
    belts: g.belts.length, added, routes, longestRoute: longest,
    pieces: g.board.length, piecesLeft: piecesInStacks(g), mines: g.board.filter(b => b.type === 'mine').length,
    claimed: g.board.filter(b => b.type !== 'mine' && b.type !== 'blank' && b.claims.length > 0).length,
    teleporters: g.board.reduce((n, b) => n + (b.input?.teleporters?.filter(Boolean).length ?? 0) + (b.output?.teleporters?.filter(Boolean).length ?? 0), 0),
    meeples: g.players.filter(p => p.meepleOnPieceId).length,
    tesseracts: g.players.map(p => p.inventory.tesseract),
  };
}

/** Plays the recipe; null when the game ends (or goes wrong) before the late board is reached. */
export function buildSpaghetti(recipe: Recipe = RECIPE): Built | null {
  // The recipe was found under the rules without the free Leverage card at the round end (#63).
  const deal = ROUND_END_CARD.enabled;
  ROUND_END_CARD.enabled = false;
  try { return buildSpaghettiUnder(recipe); } finally { ROUND_END_CARD.enabled = deal; }
}

function buildSpaghettiUnder(recipe: Recipe): Built | null {
  let g = createGame(recipe.seed, 4);
  let dice = diceRngFromSeed(recipe.seed);
  let rng = createRng(recipe.seed * 7919 + 17);
  let log: LogEntry[] = [];
  let added = 0, routes = 0, longest = 0;
  const done = new Set<string>();
  const addedBy: number[] = [0, 0, 0, 0];
  let seq = 0;
  for (let step = 0; step < 6000 && !g.gameOver; step++) {
    const p = actorOf(g);
    const mines = g.board.filter(b => b.type === 'mine').length;
    if (quiet(g) && p === 0 && mines === 3 && piecesInStacks(g) <= recipe.piecesLeft && g.belts.length >= recipe.beltTarget * 0.75) {
      return { room: roomOf(g, seq, dice, log), stats: statsOf(g, recipe.seed, seq, added, routes, longest), recipe };
    }
    // The recipe's routes, once per player's actions step.
    const turnKey = `${g.round}:${p}`;
    if (quiet(g) && p === g.turnOrder[g.activePlayerIndex] && !done.has(turnKey) && g.round >= recipe.fromRound && mines === 3
      && g.belts.length < recipe.beltTarget) {
      done.add(turnKey);
      for (let k = 0; k < recipe.routesPerTurn; k++) {
        const [segs, r] = longestRoute(g, p, rng, Math.min(recipe.maxRoute, recipe.perPlayer - (addedBy[p] ?? 0)));
        rng = r;
        if (!segs) break;
        const laid = layRoute(g, p, segs);
        if (!laid) break;
        // The same moves again, for real and logged: handed the belts, then one PLACE_BELT each.
        g = handBelts(g, p, segs.length);
        for (const a of laid.actions) {
          seq++;
          const res = applyAction(g, a);
          if (!res.ok) return null;
          log = appendLog(log, [{ seq, seat: p, text: describeAction(g, a, names(p), res.state, names) }]);
          g = res.state;
        }
        added += segs.length;
        addedBy[p] = (addedBy[p] ?? 0) + segs.length;
        routes++;
        longest = Math.max(longest, segs.length);
      }
      continue;
    }
    let a = greedy(g, p);
    if (a.type === 'ROLL_DICE') {
      const [rolls, next] = rollDice(dice, g.mineCount);
      dice = next;
      a = { type: 'ROLL_DICE', rolls };
    }
    const res = applyAction(g, a);
    if (!res.ok) return null;
    seq++;
    log = appendLog(log, [{ seq, seat: p, text: describeAction(g, a, names(p), res.state, names) }]);
    g = res.state;
  }
  return null;
}

/** The recipe with the most belts over seeds `from`..`to` (the search behind RECIPE). */
export function findSpaghetti(from: number, to: number, base: Omit<Recipe, 'seed'> = RECIPE): Built | null {
  // The most belts, as evenly spread over the four players as can be.
  const score = (b: Built): number => b.stats.belts + 2 * Math.min(...b.stats.beltsByPlayer);
  let best: Built | null = null;
  for (let seed = from; seed <= to; seed++) {
    const b = buildSpaghetti({ ...base, seed });
    if (b && (!best || score(b) > score(best))) best = b;
  }
  return best;
}

/** Is `p` allowed anything at all now (a sanity check for the stored state)? */
export const hasMoves = (g: GameState, p: PlayerId): boolean => legalActions(g, p).length > 0;

export interface Area {
  /** The board piece in the middle. */
  readonly pieceId: string;
  readonly type: string;
  /** Belts on this piece and the pieces one step away (about 7 tiles), and two steps away (about 19). */
  readonly near1: number;
  readonly near2: number;
}

const hexDistance = (a: { q: number; r: number }, b: { q: number; r: number }): number =>
  (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;

/** The most belt-dense areas of the board, densest first (by belts within two steps, then one). */
export function denseAreas(g: GameState, top = 10): Area[] {
  const beltsOn = new Map<string, number>();
  for (const b of g.belts) beltsOn.set(b.pieceId, (beltsOn.get(b.pieceId) ?? 0) + 1);
  const cells = new Map(g.board.map(p => [p.id, pieceCells(p)]));
  const dist = (a: string, b: string): number => Math.min(...cells.get(a)!.flatMap(x => cells.get(b)!.map(y => hexDistance(x, y))));
  const out = g.board.map((p): Area => {
    let near1 = 0, near2 = 0;
    for (const o of g.board) {
      const d = dist(p.id, o.id);
      const n = beltsOn.get(o.id) ?? 0;
      if (d <= 1) near1 += n;
      if (d <= 2) near2 += n;
    }
    return { pieceId: p.id, type: p.type, near1, near2 };
  });
  return out.sort((a, b) => b.near2 - a.near2 || b.near1 - a.near1 || a.pieceId.localeCompare(b.pieceId)).slice(0, top);
}
