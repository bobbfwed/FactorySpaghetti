// Belts being planned, shown live to the other players (owner's change 2): the start point chosen,
// the route under the mouse, and the planned route waiting for Place travel as a small preview,
// and every other table reads back exactly the route the planner sees. Taking the plan back
// (Cancel, Later, laying it, leaving Lay a belt) leaves nothing to show.

import { describe, expect, it } from 'vitest';
import type { Action } from '../../../engine/actions';
import type { GameState } from '../../../engine/state';
import { applyAction } from '../../../engine';
import type { RoutePoint } from '../../../engine/routing';
import type { Target } from '../../../table/types';
import { allItems, beltPlanning, harness } from '../../../play/__tests__/helpers';
import { jsonSize, normalizePreview, PREVIEW_BELT_MAX_BYTES } from '../../../session/preview';
import { parseClientMsg } from '../../../session/protocol';
import { beltWire, isChain, routeFromWire } from '../beltPreview';
import { planRoute, reachableEnds, routeEnds } from '../../../play/route';

const pt = (p: RoutePoint): Target => ({ kind: 'point', pieceId: p.pieceId, point: p.position });
const segsOf = (r: readonly { pieceId: string; from: number; to: number }[] | null): { pieceId: string; from: number; to: number }[] =>
  (r ?? []).map(x => ({ pieceId: x.pieceId, from: x.from, to: x.to }));

function apply(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.state;
}

/** What one preview is on the wire: it passes the host's checks unchanged and fits the limit. */
function onWire(p: ReturnType<typeof beltWire>): void {
  expect(normalizePreview(p)).toEqual(p);
  const msg = { t: 'peek', seq: 1234, p, id: 'pk-1234' };
  expect(jsonSize(msg)).toBeLessThanOrEqual(PREVIEW_BELT_MAX_BYTES);
  expect(parseClientMsg(msg)).toEqual(msg);
}

describe('belt plans shown to the other players', () => {
  it('the start point, the route under the pointer, then the planned route: each read back as the planner sees it', () => {
    const { s, p, start, far } = beltPlanning();
    const { c } = harness(s, p);
    c.choose('bank:placeBelt');
    expect(beltWire(s, c.view)).toBeNull(); // nothing chosen yet

    c.tap(pt(start));
    const chosen = beltWire(s, c.view)!;
    onWire(chosen);
    expect(chosen.r).toBeUndefined();
    expect(routeFromWire(s, p, chosen)).toEqual({ start: { pieceId: start.pieceId, point: start.position }, segments: [], planned: false });

    c.hover(pt(far));
    const look = beltWire(s, c.view)!;
    onWire(look);
    expect(look.plan).toBeUndefined();
    const seen = routeFromWire(s, p, look)!;
    expect(seen.start).toEqual({ pieceId: start.pieceId, point: start.position });
    expect(seen.segments).toEqual(segsOf(c.view.hoverRoute));
    expect(seen.planned).toBe(false);

    c.tap(pt(far));
    const plan = beltWire(s, c.view)!;
    onWire(plan);
    expect(plan.plan).toBe(1);
    expect(plan.s).toBeUndefined(); // a planned route shows no separate start
    const planned = routeFromWire(s, p, plan)!;
    expect(planned).toEqual({ start: null, segments: segsOf(c.view.route), planned: true });
  });

  it('a route partly laid is read back on the newer state as the rest the planner still sees', () => {
    const { s, p, start, far } = beltPlanning();
    const { c, sent } = harness(s, p);
    c.choose('bank:placeBelt');
    c.tap(pt(start));
    c.tap(pt(far));
    // Lay it (from the supply or buying first, whichever is offered first).
    const lay = allItems(c.view).find(i => (i.id === 'route:own' || i.id === 'route:buy') && i.enabled);
    if (lay) c.choose(lay.id); else c.primary();
    let g = s;
    let checkedMidway = false;
    for (let i = 0; i < 40 && sent.length > 0; i++) {
      const a = sent.shift()!;
      g = apply(g, a);
      c.update(g, p);
      const w = beltWire(g, c.view);
      if (c.view.route) {
        // Midway: the planner sees the rest of the route; the others read the same rest on this state.
        expect(routeFromWire(g, p, w!)!.segments).toEqual(segsOf(c.view.route));
        checkedMidway ||= a.type === 'PLACE_BELT';
      }
    }
    // All laid (or as much as could be): no plan is shown any more, so nothing is sent but "none".
    if (!c.view.route) expect(beltWire(g, c.view)).toBeNull();
    expect(checkedMidway).toBe(true);
  });

  it('Cancel, Later and leaving Lay a belt leave nothing to show', () => {
    const { s, p, start, far } = beltPlanning();
    for (const how of ['cancel', 'later', 'leave'] as const) {
      const { c } = harness(s, p);
      c.choose('bank:placeBelt');
      c.tap(pt(start));
      c.tap(pt(far));
      expect(beltWire(s, c.view)).not.toBeNull();
      if (how === 'cancel') c.choose('route:cancel');
      else if (how === 'later') {
        const later = allItems(c.view).find(i => i.id === 'route:later');
        if (later) c.choose('route:later'); else c.cancel();
      } else c.cancel();
      // After Cancel the player is back to choosing a start point: nothing chosen, nothing shown.
      expect(beltWire(s, c.view), how).toBeNull();
    }
    // A start chosen, then Lay a belt closed.
    const { c } = harness(s, p);
    c.choose('bank:placeBelt');
    c.tap(pt(start));
    c.cancel();
    expect(beltWire(s, c.view)).toBeNull();
  });

  it('a route the player could not lay is not drawn (only the start point shows); nonsense reads as nothing', () => {
    const { s, p, start } = beltPlanning();
    const i = s.board.findIndex(b => b.id === start.pieceId);
    // A belt between two neighbouring points of one piece: never a belt anyone can lay.
    const bad = routeFromWire(s, p, { k: 'belt', s: [i, start.position], r: [i, 0, 1] });
    expect(bad).toEqual({ start: { pieceId: start.pieceId, point: start.position }, segments: [], planned: false });
    expect(routeFromWire(s, p, { k: 'belt', r: [s.board.length + 5, 0, 6] })).toBeNull();
    expect(routeFromWire(s, p, { k: 'belt', s: [s.board.length + 5, 0] })).toBeNull();
  });

  it('a start marker only where a belt of that player can start (not on a Mine spot or a point in use)', () => {
    const { s, p } = beltPlanning();
    const ends = routeEnds(s, p);
    const key = (id: string, pos: number): string => `${id}:${pos}`;
    const startable = new Set(ends.map(e => key(e.pieceId, e.position)));
    // Every point of every piece: a marker exactly where the engine says a belt may start.
    for (let i = 0; i < s.board.length; i++) {
      const piece = s.board[i]!;
      for (let pos = 0; pos < (piece.type === 'mine' ? 24 : 12); pos++) {
        const r = routeFromWire(s, p, { k: 'belt', s: [i, pos] });
        expect(r !== null, key(piece.id, pos)).toBe(startable.has(key(piece.id, pos)));
      }
    }
  });

  it('a route is drawn only as one chain from its start: legal belts scattered over the board are not', () => {
    const { s, p, start, far } = beltPlanning();
    const route = planRoute(s, p, start, far)!;
    expect(route.length).toBeGreaterThanOrEqual(2);
    const idx = (id: string): number => s.board.findIndex(b => b.id === id);
    const flat = (segs: readonly { pieceId: string; from: number; to: number }[]): number[] => segs.flatMap(x => [idx(x.pieceId), x.from, x.to]);
    const si: [number, number] = [idx(start.pieceId), start.position];
    expect(routeFromWire(s, p, { k: 'belt', s: si, r: flat(route) })!.segments).toEqual(route);
    expect(isChain(s, route, { pieceId: start.pieceId, point: start.position })).toBe(true);
    // The same belts with one missing from the middle: no longer one chain.
    if (route.length >= 3) {
      const gap = [route[0]!, ...route.slice(2)];
      expect(routeFromWire(s, p, { k: 'belt', s: si, r: flat(gap) })!.segments).toEqual([]);
    }
    // The chain begins somewhere else than the start sent with it: start only.
    const other = routeEnds(s, p).find(e => e.pieceId !== start.pieceId)!;
    const shifted = routeFromWire(s, p, { k: 'belt', s: [idx(other.pieceId), other.position], r: flat(route) });
    expect(shifted).toEqual({ start: { pieceId: other.pieceId, point: other.position }, segments: [], planned: false });
    // Two legal single belts far apart, sent as one "plan": not drawn.
    const singles = routeEnds(s, p).flatMap(e => reachableEnds(s, p, e).map(f => planRoute(s, p, e, f)).filter((r): r is NonNullable<typeof r> => r?.length === 1));
    const a = singles[0]![0]!;
    const b = singles.map(x => x[0]!).find(x => x.pieceId !== a.pieceId && !isChain(s, [a, x], null))!;
    expect(routeFromWire(s, p, { k: 'belt', r: flat([a, b]), plan: 1 })).toBeNull();
  });
});
