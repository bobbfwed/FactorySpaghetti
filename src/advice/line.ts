// Tutorial mode: a line of belts. The Hard Bot lays a line one belt at a time; a player lays the
// whole line with two taps (where it starts, where it ends), and the interface plans the shortest
// route between those two points (src/play/route.ts). So a suggestion to lay a belt becomes a
// suggestion to lay the line it starts: the bot's next belts this turn that join up end to end, as
// far as the interface would plan exactly that line between its two ends and can lay it now (from
// the player's own belts and the ones it buys as part of the route). Nothing here decides what is
// legal: the route is the interface's planner (the engine's findBeltPath), what can be laid now
// its dry run (applyAction).

import type { PlaceBeltAction } from '../engine/actions';
import type { GameState, PlayerId } from '../engine/state';
import { adjAt } from '../engine/rules/flow';
import { placement, planRoute } from '../play/route';

/** One belt of a suggested line: from the player's own belts, or one to buy as part of the route. */
export interface LineBelt {
  readonly pieceId: string;
  readonly from: number;
  readonly to: number;
  readonly tier: 'own' | 'buy';
}

/** A line of two or more belts the tutor suggests laying at once. */
export interface BeltLine {
  /** Its belts in laying order, exactly as the interface plans them between `start` and `end`. */
  readonly belts: readonly LineBelt[];
  /** Where the line starts: the first point to tap. */
  readonly start: { readonly pieceId: string; readonly point: number };
  /** Its far end: the second point to tap. */
  readonly end: { readonly pieceId: string; readonly point: number };
  /** Belts the interface buys for it (the player's own belts are used first). */
  readonly buys: number;
}

/**
 * The first belts of `belts` (in laying order) that join up end to end: each one starts at the
 * point across the seam from where the one before it ends.
 */
export function joinedUp(s: GameState, belts: readonly PlaceBeltAction[]): PlaceBeltAction[] {
  const out: PlaceBeltAction[] = [];
  for (const b of belts) {
    const prev = out[out.length - 1];
    if (prev) {
      const piece = s.board.find(p => p.id === prev.pieceId);
      const n = piece ? adjAt(piece.coord, piece.rotation ?? 0, prev.toPoint, s.board) : null;
      if (!n || n.piece.id !== b.pieceId || n.pos !== b.fromPoint) break;
    }
    out.push(b);
  }
  return out;
}

/**
 * The line to suggest for `me` in `s`, from the bot's belts `belts` (joined up, in laying order):
 * the longest start of it, two belts or more, for which the interface plans a route of the same
 * number of belts with the same first belt between its two ends, and lays all of it now. The line
 * holds the belts the interface would lay. Null when not even two belts qualify (the advice then
 * stays a single belt).
 */
export function beltLine(s: GameState, me: PlayerId, belts: readonly PlaceBeltAction[]): BeltLine | null {
  const first = belts[0];
  if (!first) return null;
  for (let k = belts.length; k >= 2; k--) {
    const last = belts[k - 1]!;
    const start = { pieceId: first.pieceId, position: first.fromPoint };
    const end = { pieceId: last.pieceId, position: last.toPoint };
    const segs = planRoute(s, me, start, end);
    if (!segs || segs.length !== k) continue;
    const s0 = segs[0]!;
    if (s0.pieceId !== first.pieceId || s0.from !== first.fromPoint || s0.to !== first.toPoint) continue;
    const lay = placement(s, me, segs, true);
    if (lay.placed !== k) continue;
    const buys = lay.actions.filter(a => a.type === 'BUY_BELT').length;
    const own = k - buys;
    return {
      belts: segs.map((x, i): LineBelt => ({ pieceId: x.pieceId, from: x.from, to: x.to, tier: i < own ? 'own' : 'buy' })),
      start: { pieceId: start.pieceId, point: start.position },
      end: { pieceId: end.pieceId, point: end.position },
      buys,
    };
  }
  return null;
}

/** The moves the interface sends for `line` from `s` (its "Place" button: buying first). */
export function lineMoves(s: GameState, me: PlayerId, line: BeltLine): ReturnType<typeof placement>['actions'] {
  return placement(s, me, line.belts, true).actions;
}
