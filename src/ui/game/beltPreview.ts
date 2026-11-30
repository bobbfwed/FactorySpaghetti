// Belts being planned, shared with the other players (session/preview.ts, kind 'belt'): what this
// player's Lay a belt shows becomes a small message, and a message from another player becomes
// what this table draws for them. Pure functions of the game state of the preview's move number.

import type { GameState, PlayerId } from '../../engine/state';
import { pieceTemplate } from '../../engine/config';
import type { PlayView } from '../../play';
import { adjAt } from '../../engine/rules/flow';
import { routeEnds, stillPossible, type Seg } from '../../play/route';
import type { RoutePreview } from '../../table/types';
import { BELT_PREVIEW_MAX_SEGS, type Preview as WirePreview } from '../../session/preview';

type BeltWire = Extract<WirePreview, { k: 'belt' }>;

/**
 * What this player's belt planning shows the others now (null: nothing): the start point chosen,
 * the route the pointer is over (hoverRoute), or the planned route waiting for Place (route).
 */
export function beltWire(g: GameState, v: Pick<PlayView, 'beltStart' | 'hoverRoute' | 'route'>): BeltWire | null {
  const index = new Map(g.board.map((p, i) => [p.id, i]));
  const planned = !!v.route && v.route.length > 0;
  const route = planned ? v.route : v.hoverRoute;
  const start = planned ? null : v.beltStart;
  const out: BeltWire = { k: 'belt' };
  const si = start ? index.get(start.pieceId) : undefined;
  if (start && si !== undefined) out.s = [si, start.point];
  if (route && route.length > 0 && route.length <= BELT_PREVIEW_MAX_SEGS) {
    const r: number[] = [];
    for (const s of route) {
      const i = index.get(s.pieceId);
      if (i === undefined) { r.length = 0; break; }
      r.push(i, s.from, s.to);
    }
    if (r.length > 0) {
      out.r = r;
      if (planned) out.plan = 1;
    }
  }
  return out.s || out.r ? out : null;
}

const checked = new WeakMap<GameState, Map<string, RoutePreview | null>>();

/**
 * Another player's belt preview, read against the game state of its move number: the start point
 * and route to draw for `seat`. The start point is drawn only where a belt of that player can
 * start (routeEnds, from the engine). The route is drawn only when it is one chain (each belt
 * meets the next across a piece edge, beginning at the start point when one is sent) and every
 * belt of it is one that player could lay some day (stillPossible); otherwise only the start
 * point shows. null when nothing is left to draw.
 */
export function routeFromWire(g: GameState, seat: number, p: BeltWire): RoutePreview | null {
  let m = checked.get(g);
  if (!m) { m = new Map(); checked.set(g, m); }
  const key = `${seat}|${JSON.stringify(p)}`;
  const hit = m.get(key);
  if (hit !== undefined) return hit;
  const out = readWire(g, seat, p);
  if (m.size > 200) m.clear();
  m.set(key, out);
  return out;
}

function readWire(g: GameState, seat: number, p: BeltWire): RoutePreview | null {
  const pointOk = (i: number, point: number): string | null => {
    const piece = g.board[i];
    return piece && point >= 0 && point < pieceTemplate(piece).hexCount * 12 ? piece.id : null;
  };
  let start: RoutePreview['start'] = null;
  // Sent at all, a start must be a real one; a route sent with a bad start is not drawn either.
  let startBad = false;
  if (p.s) {
    const id = pointOk(p.s[0], p.s[1]);
    const point = p.s[1];
    if (id && routeEnds(g, seat as PlayerId).some(e => e.pieceId === id && e.position === point)) start = { pieceId: id, point };
    else startBad = true;
  }
  let segments: Seg[] = [];
  if (p.r && !startBad) {
    for (let k = 0; k + 2 < p.r.length; k += 3) {
      const i = p.r[k]!, from = p.r[k + 1]!, to = p.r[k + 2]!;
      const id = pointOk(i, from);
      if (!id || !pointOk(i, to) || from === to) { segments = []; break; }
      segments.push({ pieceId: id, from, to });
    }
    if (segments.length > 0 && !isChain(g, segments, start)) segments = [];
    if (segments.length > 0 && !stillPossible(g, seat as PlayerId, segments)) segments = [];
  }
  if (!start && segments.length === 0) return null;
  return { start, segments, planned: p.plan === 1 && segments.length > 0 };
}

/**
 * The belts follow one another: each meets the next across the edge between their pieces (an end
 * of one is the board neighbour of an end of the next), and the first begins at `start` if given.
 */
export function isChain(g: GameState, segs: readonly Seg[], start: { pieceId: string; point: number } | null): boolean {
  const byId = new Map(g.board.map(b => [b.id, b]));
  const first = segs[0];
  if (!first) return false;
  if (start && !(first.pieceId === start.pieceId && (first.from === start.point || first.to === start.point))) return false;
  for (let k = 0; k + 1 < segs.length; k++) {
    const a = segs[k]!, b = segs[k + 1]!;
    const pa = byId.get(a.pieceId);
    if (!pa) return false;
    const meets = [a.from, a.to].some(e => {
      const n = adjAt(pa.coord, pa.rotation ?? 0, e, g.board);
      return !!n && n.piece.id === b.pieceId && (n.pos === b.from || n.pos === b.to);
    });
    if (!meets) return false;
  }
  return true;
}
