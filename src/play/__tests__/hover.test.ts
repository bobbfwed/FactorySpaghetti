// Hovering a belt's end point with a mouse or pen (owner's change 4): once the start point is
// chosen, the lit end point under the pointer shows the route a tap there would plan. Hovering is
// only a look: it changes no mode, no plan, nothing lit and nothing sent; a tap works as before.

import { describe, expect, it } from 'vitest';
import type { RoutePoint } from '../../engine/routing';
import type { Target } from '../../table/types';
import { planRoute } from '../route';
import { allItems, beltPlanning, harness } from './helpers';

const pt = (p: RoutePoint): Target => ({ kind: 'point', pieceId: p.pieceId, point: p.position });

describe('hovering a belt end point', () => {
  it('shows the route a tap there would plan, with the same tiers, and changes nothing else', () => {
    const { s, p, start, far } = beltPlanning();
    const { c, sent } = harness(s, p);
    c.choose('bank:placeBelt');
    c.tap(pt(start));
    expect(c.view.beltStart).toEqual({ pieceId: start.pieceId, point: start.position });
    expect(c.view.hoverRoute).toBeNull();
    const before = JSON.stringify({ ...c.view, hoverRoute: null });
    c.hover(pt(far));
    const look = c.view.hoverRoute;
    expect(look).not.toBeNull();
    expect(look!.length).toBeGreaterThanOrEqual(2);
    // Nothing but the look changed: same instruction, lit targets, buttons, nothing sent.
    expect(JSON.stringify({ ...c.view, hoverRoute: null })).toBe(before);
    expect(c.view.route).toBeNull();
    expect(sent).toEqual([]);
    // The tap plans exactly that route.
    c.tap(pt(far));
    expect(c.view.route).toEqual(look);
    expect(c.view.hoverRoute).toBeNull();
    expect(allItems(c.view).length + (c.view.primary ? 1 : 0)).toBeGreaterThan(0);
    expect(sent).toEqual([]);
  });

  it('shows nothing over the start point, over something that is not an end, off the table, or before a start is chosen', () => {
    const { s, p, start, far } = beltPlanning();
    const { c } = harness(s, p);
    c.choose('bank:placeBelt');
    c.hover(pt(far));
    expect(c.view.hoverRoute).toBeNull(); // no start chosen yet: every point is a start
    c.tap(pt(start));
    c.hover(pt(start));
    expect(c.view.hoverRoute).toBeNull();
    c.hover({ kind: 'cell', q: 99, r: 99 });
    expect(c.view.hoverRoute).toBeNull();
    c.hover(pt(far));
    expect(c.view.hoverRoute).not.toBeNull();
    c.hover(null);
    expect(c.view.hoverRoute).toBeNull();
  });

  it('moving to another end shows its route; coming back reuses the route worked out before (no new search)', () => {
    const { s, p, start, ends, far } = beltPlanning();
    const other = ends.find(e => e.pieceId !== far.pieceId || e.position !== far.position)!;
    const { c } = harness(s, p);
    c.choose('bank:placeBelt');
    c.tap(pt(start));
    c.hover(pt(far));
    const a = c.view.hoverRoute;
    c.hover(pt(other));
    const b = c.view.hoverRoute;
    expect(b).not.toEqual(a);
    expect(b!.map(x => ({ pieceId: x.pieceId, from: x.from, to: x.to }))).toEqual(planRoute(s, p, start, other));
    c.hover(pt(far));
    expect(c.view.hoverRoute).toBe(a);
    // A redraw for any reason keeps the look while the pointer stays.
    c.rotate(1);
    c.choose('nothing-there');
    expect(c.view.hoverRoute).toBe(a);
  });

  it('tells the listeners only when the look changes', () => {
    const { s, p, start, far } = beltPlanning();
    const { c } = harness(s, p);
    c.choose('bank:placeBelt');
    c.tap(pt(start));
    let told = 0;
    c.subscribe(() => { told++; });
    c.hover(pt(far));
    c.hover(pt(far));
    c.hover({ kind: 'point', pieceId: far.pieceId, point: far.position });
    expect(told).toBe(1);
    c.hover(pt(start));
    c.hover(null);
    expect(told).toBe(2);
  });
});
