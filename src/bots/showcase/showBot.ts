// The Show Bot: plays the game behind the start menu (src/ui/backdrop/reel.ts). Its moves are
// legal but chosen to be worth watching rather than to win: in its actions step it lays one long
// belt route a turn that joins a source (a Mine's ore exit or the output of one of its buildings)
// to the input of one of its buildings far away, buys the next Mine as soon as it can, and places
// a Teleporter when it has nothing else to do and can pay for one. Every other decision (the drawn
// piece, the dice, the meeple, the round end, Leverage cards) is the Hard Bot's.
//
// How a belt is a move: PLACE_BELT lays one belt on one piece between two of its points; a route
// is a chain of such belts across the seams of touching pieces, laid one move at a time. The engine
// checks each belt on its own, so any chain of legal belts is accepted, not only the cheapest. The
// bot takes "long" to mean: of all the source-to-input pairs it can reach, the pair whose shortest
// route is longest (up to SHOW_ROUTE.maxBelts), so the route looks purposeful, not tangled.
//
// Pure and deterministic, like every bot: the next move is a function of the state alone (no
// clock, no Math.random). A route begun in a turn is continued from the end of the belts laid this
// turn (thisTurnChainEnd), so nothing has to be remembered between moves.
//
// Bounded: at most SHOW_ROUTE.maxTurnBelts belts a turn (and so at most as many purchases of a
// belt), at most two Mines a game and four Teleporters a player; after that the Hard Bot plays,
// which always ends its step. The bot never removes a belt nor goes back (no move undoes another),
// so it cannot loop.

import type { Action } from '../../engine/actions';
import type { BoardPiece, GameState, Material, PlayerId } from '../../engine/state';
import type { BeltPlacement } from '../../engine/routing';
import type { BotFn } from '../botInterface';
import { applyAction } from '../../engine/reducer';
import { playersOverHandLimit } from '../../engine/rules/handLimit';
import { BELT_COST, MINE_COSTS, pieceTemplate } from '../../engine/config';
import { adjAt, beltEndpointBlocked, getRole, inputIndexAt, payMaterials, teleporterCutsOff } from '../../engine/rules/flow';
import { canEverTake } from '../../engine/rules/beltWeaver';
import { makeSmartBot } from '../smart/smartBot';
import { SMART_STYLE } from '../smart/config';
import { PRODUCT, feedAt, isBuilding, owns, unfedInputs } from '../styles/analysis';
import { thisTurnChainEnd } from '../styles/routes';

/** The Show Bot's limits for belts. */
export const SHOW_ROUTE = {
  /** A new route is laid only if it takes at least this many belts (shorter ones are the Hard Bot's). */
  minBelts: 4,
  /** Longest route the bot goes for (longer pairs count as this long, so the nearest of them wins). */
  maxBelts: 10,
  /** Most belts laid in one turn by the show logic; past it the Hard Bot plays the turn out. */
  maxTurnBelts: 12,
  /** Most belts the bot buys for one route. */
  maxBuy: 6,
} as const;

const hard: BotFn = makeSmartBot(SMART_STYLE);
/** The Hard Bot with full appetite for Mines and Teleporters (asked only about those). */
const keen: BotFn = makeSmartBot({ ...SMART_STYLE, mineAppetite: 1, teleporterAppetite: 1 });

export const showBot: BotFn = (state: GameState, me: PlayerId): Action => {
  const show = showyMove(state, me);
  if (show) return show;
  const a = hard(state, me);
  if (a.type === 'END_ACTIONS' && myActionsStep(state, me)) {
    const t = keen(state, me);
    if (t.type === 'PLACE_TELEPORTER' && legal(state, t)) return t;
  }
  return a;
};

/** The bot's own actions step, with nothing else waiting (no factory decision, no Overstock piece, no discard over the hand limit, #62). */
function myActionsStep(state: GameState, me: PlayerId): boolean {
  return state.phase === 'actions' && !state.gameOver && state.turnOrder[state.activePlayerIndex] === me &&
    state.pendingFactoryOps.length === 0 && state.overstockPieces.length === 0 && playersOverHandLimit(state).length === 0;
}

function legal(state: GameState, a: Action): boolean {
  return applyAction(state, a).ok;
}

/** A showy move for this decision, or null to let the Hard Bot decide. */
function showyMove(state: GameState, me: PlayerId): Action | null {
  if (!myActionsStep(state, me)) return null;
  // A route begun this turn is finished first, so it is laid in one go.
  const placed = state.beltsPlacedThisTurn.length;
  if (placed > 0) return placed < SHOW_ROUTE.maxTurnBelts ? continueRoute(state, me) : null;
  return buyMine(state, me) ?? newRoute(state, me);
}

// ── The next Mine ─────────────────────────────────────────────────────────────

function buyMine(state: GameState, me: PlayerId): Action | null {
  if (state.unplacedMines.length === 0 || state.pendingMineIds.length > 0) return null;
  const cost = MINE_COSTS[2 - state.unplacedMines.length];
  const p = state.players[me];
  if (cost === undefined || !p || !payMaterials(p.inventory, cost)) return null;
  const a = keen(state, me);
  return a.type === 'BUY_MINE' && legal(state, a) ? a : null;
}

// ── Belts ─────────────────────────────────────────────────────────────────────

/** Belts the bot can lay now: its own and those it can buy (at most SHOW_ROUTE.maxBuy). */
function beltBudget(state: GameState, me: PlayerId): number {
  const p = state.players[me];
  if (!p) return 0;
  let inv = p.inventory;
  let buyable = 0;
  while (buyable < SHOW_ROUTE.maxBuy) {
    const next = payMaterials(inv, BELT_COST);
    if (!next) break;
    inv = next;
    buyable++;
  }
  return p.beltsRemaining + buyable;
}

/** The move that lays `belt`: the belt itself, or buying one first when none is left. */
function layMove(state: GameState, me: PlayerId, belt: BeltPlacement): Action | null {
  const place: Action = { type: 'PLACE_BELT', pieceId: belt.pieceId, fromPoint: belt.fromPoint, toPoint: belt.toPoint };
  if ((state.players[me]?.beltsRemaining ?? 0) <= 0) {
    const buy: Action = { type: 'BUY_BELT' };
    // Buy only when the belt could then be laid (the purchase does not change where it may go).
    const after = applyAction(state, buy);
    return after.ok && applyAction(after.state, place).ok ? buy : null;
  }
  return legal(state, place) ? place : null;
}

function newRoute(state: GameState, me: PlayerId): Action | null {
  const budget = beltBudget(state, me);
  if (budget < SHOW_ROUTE.minBelts) return null;
  const s = search(state, me);
  let best: { belts: BeltPlacement[]; score: number } | null = null;
  for (const start of s.sources()) {
    if (start.fromMine && state.mineBeltPlacedThisTurn) continue;
    for (const r of s.routesFrom(start, Math.min(budget, SHOW_ROUTE.maxBelts + 2))) {
      if (r.belts.length < SHOW_ROUTE.minBelts) continue;
      const score = Math.min(r.belts.length, SHOW_ROUTE.maxBelts) - 0.01 * Math.max(0, r.belts.length - SHOW_ROUTE.maxBelts)
        + (r.wanted ? 2 : 0) + (start.fromMine ? 0 : 1.5);
      if (best === null || score > best.score) best = { belts: r.belts, score };
    }
  }
  return best ? layMove(state, me, best.belts[0]!) : null;
}

function continueRoute(state: GameState, me: PlayerId): Action | null {
  const end = thisTurnChainEnd(state, me);
  if (!end) return null;
  const s = search(state, me);
  if (!s.usable(end.piece, end.pos)) return null; // the chain has arrived (or is blocked)
  const material = feedAt(state, end.piece, end.pos, me)?.material ?? null;
  if (material === null) return null; // not a chain carrying anything: leave it to the Hard Bot
  const budget = Math.min(beltBudget(state, me), SHOW_ROUTE.maxTurnBelts - state.beltsPlacedThisTurn.length);
  const room = Math.max(1, SHOW_ROUTE.maxBelts - end.length);
  let best: { belts: BeltPlacement[]; score: number } | null = null;
  for (const r of s.routesFrom({ piece: end.piece, pos: end.pos, material, source: '', fromMine: false }, budget)) {
    // Keep towards the planned length; once past it, the shortest way in.
    const score = Math.min(r.belts.length, room) - 0.01 * Math.max(0, r.belts.length - room) + (r.wanted ? 2 : 0);
    if (best === null || score > best.score) best = { belts: r.belts, score };
  }
  return best ? layMove(state, me, best.belts[0]!) : null;
}

// ── Route search ──────────────────────────────────────────────────────────────

interface Start {
  readonly piece: BoardPiece;
  readonly pos: number;
  readonly material: Material;
  /** The piece the material comes from ('' when continuing a chain). */
  readonly source: string;
  readonly fromMine: boolean;
}

interface Found {
  readonly belts: BeltPlacement[];
  /** The input is one the building's recipe still wants (analysis.unfedInputs). */
  readonly wanted: boolean;
}

interface Search {
  usable(piece: BoardPiece, pos: number): boolean;
  sources(): Start[];
  /** The shortest route from `start` to every input of the bot's buildings it reaches within `maxBelts`. */
  routesFrom(start: Start, maxBelts: number): Found[];
}

function circ(a: number, b: number, n: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, n - d);
}

/**
 * The same model as the engine's findRoute (engine/routing.ts): a belt joins two points of one
 * piece more than two apart; material crosses a seam for free; a point used by a belt, facing a
 * building reserved for another player or another player's belt is off limits (the engine's own
 * beltEndpointBlocked). Searches breadth first from one start to every input at once.
 */
function search(state: GameState, me: PlayerId): Search {
  const used = new Set<string>();
  for (const b of state.belts) { used.add(`${b.pieceId}:${b.fromPoint}`); used.add(`${b.pieceId}:${b.toPoint}`); }
  const beltPts = new Map<string, number[]>();
  for (const p of state.board) {
    if (p.type === 'mine') continue;
    beltPts.set(p.id, pieceTemplate(p).points.filter(pt => pt.enabled && pt.role === 'belt').map(pt => pt.position));
  }
  const usableMemo = new Map<string, boolean>();
  const usable = (piece: BoardPiece, pos: number): boolean => {
    const k = `${piece.id}:${pos}`;
    let u = usableMemo.get(k);
    if (u === undefined) {
      u = !used.has(k) && getRole(piece, pos) === 'belt' && !beltEndpointBlocked(state, piece, pos, me);
      usableMemo.set(k, u);
    }
    return u;
  };
  const seamMemo = new Map<string, { piece: BoardPiece; pos: number } | null>();
  const seam = (piece: BoardPiece, pos: number): { piece: BoardPiece; pos: number } | null => {
    const k = `${piece.id}:${pos}`;
    let n = seamMemo.get(k);
    if (n === undefined) {
      n = adjAt(piece.coord, piece.rotation ?? 0, pos, state.board);
      seamMemo.set(k, n);
    }
    return n;
  };
  // Inputs of my buildings a belt may end at, with whether the recipe still wants them.
  const wantedInputs = new Map<string, Material[]>();
  for (const b of state.board) {
    if (!isBuilding(b) || !owns(b, me)) continue;
    for (const u of unfedInputs(state, b, me)) wantedInputs.set(`${b.id}:${u.pos}`, u.wants);
  }
  const isDest = (n: { piece: BoardPiece; pos: number }, material: Material, source: string): boolean =>
    n.piece.id !== source && isBuilding(n.piece) && owns(n.piece, me) && getRole(n.piece, n.pos) === 'input_buffer' &&
    !teleporterCutsOff(n.piece, 'input', inputIndexAt(n.piece, n.pos)) && canEverTake(n.piece, material);

  return {
    usable,
    sources(): Start[] {
      const out: Start[] = [];
      for (const piece of state.board) {
        if (piece.type === 'mine') continue;
        for (const pos of beltPts.get(piece.id) ?? []) {
          if (!usable(piece, pos)) continue;
          const n = seam(piece, pos);
          if (!n) continue;
          const role = getRole(n.piece, n.pos);
          if (role === 'ore_output') out.push({ piece, pos, material: 'ore', source: n.piece.id, fromMine: true });
          else if (role === 'output_buffer' && isBuilding(n.piece) && owns(n.piece, me) && !teleporterCutsOff(n.piece, 'output')) {
            const m = PRODUCT[n.piece.type];
            if (m) out.push({ piece, pos, material: m, source: n.piece.id, fromMine: false });
          }
        }
      }
      return out;
    },
    routesFrom(start: Start, maxBelts: number): Found[] {
      const out: Found[] = [];
      if (maxBelts < 1) return out;
      const key = (id: string, pos: number): string => `${id}:${pos}`;
      const parent = new Map<string, { belt?: BeltPlacement; parentKey: string | null }>();
      const reached = new Set<string>();
      const startKey = key(start.piece.id, start.pos);
      parent.set(startKey, { parentKey: null });
      const queue: Array<{ piece: BoardPiece; pos: number; cost: number }> = [{ piece: start.piece, pos: start.pos, cost: 0 }];
      for (let head = 0; head < queue.length; head++) {
        const node = queue[head]!;
        if (node.cost + 1 > maxBelts) continue;
        const piece = node.piece;
        const total = pieceTemplate(piece).hexCount * 12;
        const nodeKey = key(piece.id, node.pos);
        // Points this route already used on this piece (a route may cross a piece twice).
        const usedHere = new Set<number>();
        for (let k: string | null = nodeKey; k !== null;) {
          const p = parent.get(k);
          if (!p) break;
          if (p.belt && p.belt.pieceId === piece.id) { usedHere.add(p.belt.fromPoint); usedHere.add(p.belt.toPoint); }
          k = p.parentKey;
        }
        if (usedHere.has(node.pos)) continue;
        for (const r of beltPts.get(piece.id) ?? []) {
          if (r === node.pos || circ(node.pos, r, total) <= 2 || usedHere.has(r) || !usable(piece, r)) continue;
          const rn = seam(piece, r);
          if (!rn) continue;
          const belt: BeltPlacement = { pieceId: piece.id, fromPoint: node.pos, toPoint: r };
          const rk = key(rn.piece.id, rn.pos);
          if (isDest(rn, start.material, start.source)) {
            if (reached.has(rk)) continue;
            reached.add(rk);
            const belts: BeltPlacement[] = [belt];
            for (let k: string | null = nodeKey; k !== null;) {
              const p = parent.get(k);
              if (!p) break;
              if (p.belt) belts.push(p.belt);
              k = p.parentKey;
            }
            belts.reverse();
            out.push({ belts, wanted: wantedInputs.get(rk)?.includes(start.material) ?? false });
            continue;
          }
          if (rn.piece.type === 'mine' || !usable(rn.piece, rn.pos) || parent.has(rk)) continue;
          parent.set(rk, { belt, parentKey: nodeKey });
          queue.push({ piece: rn.piece, pos: rn.pos, cost: node.cost + 1 });
        }
      }
      return out;
    },
  };
}

/** For tests and measurements: the belts of `state` in chains (belts of one player joined end to end), as lengths. */
export function beltRunLengths(state: GameState): number[] {
  const at = new Map<string, number>();
  state.belts.forEach((b, i) => { at.set(`${b.pieceId}:${b.fromPoint}`, i); at.set(`${b.pieceId}:${b.toPoint}`, i); });
  const byId = new Map(state.board.map(p => [p.id, p]));
  const seen = new Set<number>();
  const out: number[] = [];
  state.belts.forEach((_, start) => {
    if (seen.has(start)) return;
    const group = [start];
    seen.add(start);
    for (let i = 0; i < group.length; i++) {
      const b = state.belts[group[i]!]!;
      const piece = byId.get(b.pieceId);
      if (!piece) continue;
      for (const pos of [b.fromPoint, b.toPoint]) {
        const n = adjAt(piece.coord, piece.rotation ?? 0, pos, state.board);
        if (!n) continue;
        const j = at.get(`${n.piece.id}:${n.pos}`);
        if (j === undefined || seen.has(j) || state.belts[j]!.ownerId !== b.ownerId) continue;
        seen.add(j);
        group.push(j);
      }
    }
    out.push(group.length);
  });
  return out;
}
