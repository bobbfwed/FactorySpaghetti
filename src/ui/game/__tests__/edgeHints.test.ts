// Hints at the edge of the free area for lit things out of view (edgeHints.ts): the pure part.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installFakeDom } from '../../guide/__tests__/fakeDom';
import {
  chipLabel, cluster, distanceOutside, EDGE, edgeHints, edgeLine, edgePoint, glideTime, glowColor, glowLabel, hintPoint, isOut, landingPoint, plainArea, topSymbol,
  BUTTON_CLEAR_PX, buttonCentre, clearAlong, edgeFeed, restartPulse, type EdgeEntry, type EdgeInput, type FreeArea,
} from '../edgeHints';
import type { Ctx } from '../context';

// A free area like a phone held upright: below the top row, above the bottom sheet.
const FREE = { left: 8, top: 80, right: 376, bottom: 480 };
const AREA = plainArea(FREE);
const CX = (FREE.left + FREE.right) / 2; // 192
const CY = (FREE.top + FREE.bottom) / 2; // 280

const inp = (key: string, x: number, y: number): EdgeInput<string> => ({ key, p: { x, y }, item: key });
const gap100 = (): number => 100;

describe('edgePoint: the side and the place along it', () => {
  it('a point straight left, right, above or below lands on that side, level with it', () => {
    expect(edgePoint({ x: -300, y: CY }, FREE)).toEqual({ side: 'left', along: CY });
    expect(edgePoint({ x: 900, y: CY }, FREE)).toEqual({ side: 'right', along: CY });
    expect(edgePoint({ x: CX, y: -50 }, FREE)).toEqual({ side: 'top', along: CX });
    expect(edgePoint({ x: CX, y: 1200 }, FREE)).toEqual({ side: 'bottom', along: CX });
  });

  it('the place is where the direction from the middle meets the edge', () => {
    // Left of the area and somewhat lower: the line from the middle (192, 280) to (-176, 464) meets
    // the left edge (x = 8) halfway, at y = 372.
    const e = edgePoint({ x: -176, y: 464 }, FREE);
    expect(e.side).toBe('left');
    expect(e.along).toBeCloseTo(372, 6);
  });

  it('a point just below the area near a corner stays on the bottom edge, near the point', () => {
    const e = edgePoint({ x: 30, y: 500 }, FREE);
    expect(e.side).toBe('bottom');
    expect(e.along).toBeGreaterThan(FREE.left + EDGE.endPadPx - 1);
    expect(e.along).toBeLessThan(60);
  });

  it('corners: far beyond a corner goes to the side the direction crosses, kept off the very corner', () => {
    // Exactly along the diagonal past the top-left corner: either side, but clamped from the end.
    const tl = edgePoint({ x: FREE.left - 368, y: FREE.top - 400 }, FREE);
    expect(['left', 'top']).toContain(tl.side);
    const lo = tl.side === 'left' ? FREE.top : FREE.left;
    expect(tl.along).toBe(lo + EDGE.endPadPx);
    // Far right and a little up: the right side.
    expect(edgePoint({ x: 2000, y: 0 }, FREE).side).toBe('right');
    // Far down and a little right: the bottom.
    const br = edgePoint({ x: 500, y: 3000 }, FREE);
    expect(br.side).toBe('bottom');
    expect(br.along).toBeLessThanOrEqual(FREE.right - EDGE.endPadPx);
  });

  it('an edge too short for the end padding puts the hint in its middle', () => {
    const thin = { left: 0, top: 0, right: 40, bottom: 400 };
    const e = edgePoint({ x: 20, y: -100 }, thin);
    expect(e).toEqual({ side: 'top', along: 20 });
  });
});

describe('isOut: out of view, with hysteresis', () => {
  it('points well inside are in view; points beyond the edge are out', () => {
    expect(isOut({ x: CX, y: CY }, AREA, false)).toBe(false);
    expect(isOut({ x: CX, y: CY }, AREA, true)).toBe(false);
    expect(isOut({ x: -100, y: CY }, AREA, false)).toBe(true);
  });

  it('a point in view goes out only once clearly beyond the border; one out comes back the moment it is in view', () => {
    const innerLeft = FREE.left + EDGE.marginPx;
    // Just outside the inner edge (within the hysteresis band): stays as it was.
    const band = { x: innerLeft - EDGE.hysteresisPx / 2, y: CY };
    expect(isOut(band, AREA, false)).toBe(false);
    expect(isOut(band, AREA, true)).toBe(true);
    // Beyond the band: out either way.
    expect(isOut({ x: innerLeft - EDGE.hysteresisPx - 1, y: CY }, AREA, false)).toBe(true);
    // Inside the inner edge: in either way.
    expect(isOut({ x: innerLeft + 1, y: CY }, AREA, true)).toBe(false);
  });

  it('respects the free area, not the window: a point under the bottom sheet is out of view', () => {
    expect(isOut({ x: CX, y: 600 }, AREA, false)).toBe(true);
    expect(edgePoint({ x: CX, y: 600 }, FREE).side).toBe('bottom');
  });

  it('distanceOutside is 0 inside and the straight distance outside', () => {
    expect(distanceOutside({ x: CX, y: CY }, FREE)).toBe(0);
    expect(distanceOutside({ x: FREE.left - 3, y: FREE.top - 4 }, FREE)).toBe(5);
  });
});

describe('edgeHints: nothing in view, clustering, the nearest', () => {
  it('no hints when every point is in view, or a point is not on the table', () => {
    const r = edgeHints([inp('a', CX, CY), inp('b', 100, 200), { key: 'c', p: null, item: 'c' }], AREA, new Set(), gap100);
    expect(r.clusters).toEqual([]);
    expect(r.out.size).toBe(0);
  });

  it('one hint per side that has points out of view', () => {
    const r = edgeHints([inp('l', -200, CY), inp('r', 900, CY), inp('t', CX, -300), inp('b', CX, 1500)], AREA, new Set(), gap100);
    expect(r.clusters.map(c => c.side).sort()).toEqual(['bottom', 'left', 'right', 'top']);
    expect([...r.out].sort()).toEqual(['b', 'l', 'r', 't']);
  });

  it('points close together along one side merge; the merged hint keeps its nearest member', () => {
    const r = edgeHints([inp('far', -900, CY + 10), inp('near', -40, CY + 40), inp('other', -100, FREE.top + 5)], AREA, new Set(), gap100);
    const left = r.clusters.filter(c => c.side === 'left');
    expect(left).toHaveLength(2);
    const merged = left.find(c => c.entries.length === 2)!;
    expect(merged.nearest.key).toBe('near');
    expect(merged.along).toBeGreaterThan(CY);
    expect(left.find(c => c.entries.length === 1)!.nearest.key).toBe('other');
  });

  it('hysteresis carries over through wasOut', () => {
    const x = FREE.left + EDGE.marginPx - EDGE.hysteresisPx / 2;
    expect(edgeHints([inp('a', x, CY)], AREA, new Set(), gap100).clusters).toHaveLength(0);
    expect(edgeHints([inp('a', x, CY)], AREA, new Set(['a']), gap100).clusters).toHaveLength(1);
  });

  it('an empty free area gives no hints', () => {
    expect(edgeHints([inp('a', -100, 0)], plainArea({ left: 0, top: 0, right: 0, bottom: 0 }), new Set(), gap100).clusters).toEqual([]);
  });
});

describe('floating panels', () => {
  // The phone's column of camera buttons at the right, cut away from the free area (freeArea.ts carve).
  const cam = { left: 330, top: 120, right: 376, bottom: 360 };
  const area: FreeArea = { base: FREE, panels: [cam], free: { ...FREE, right: cam.left - 8 } };

  it('a target under a panel is out of view; its hint sits on the edge of the area clear of the panel', () => {
    expect(isOut({ x: 352, y: 200 }, area, false)).toBe(true);
    const r = edgeHints([inp('a', 352, 200)], area, new Set(), gap100);
    expect(r.clusters).toHaveLength(1);
    expect(r.clusters[0]!.side).toBe('right');
  });

  it('a target beside a panel (in the strip the carve cut off, but not under the panel) is in view', () => {
    expect(isOut({ x: 352, y: 420 }, area, false)).toBe(false);
    expect(edgeHints([inp('a', 352, 420)], area, new Set(), gap100).clusters).toEqual([]);
  });

  it('a panel has the same hysteresis as the border', () => {
    // Just inside the panel's edge: not out yet from in view, still out once out.
    const p = { x: cam.left + EDGE.hysteresisPx / 2, y: 200 };
    expect(isOut(p, area, false)).toBe(false);
    expect(isOut(p, area, true)).toBe(true);
    // Just beside it: out stays out within the margin, in otherwise.
    expect(isOut({ x: cam.left - EDGE.marginPx / 2, y: 200 }, area, true)).toBe(true);
    expect(isOut({ x: cam.left - EDGE.marginPx - 1, y: 200 }, area, true)).toBe(false);
  });

  it('a hint hugs the edge of the base, pulled in only where a panel covers its place', () => {
    // Beside the camera column: at the very edge; level with it: just left of it.
    expect(edgeLine('right', 420, FREE, [cam])).toBe(FREE.right);
    expect(edgeLine('right', 200, FREE, [cam])).toBe(cam.left - 6);
    expect(hintPoint('right', 200, area, [cam])).toEqual({ x: cam.left - 6, y: 200 });
    // A box further in than the hint reaches does not move it.
    expect(edgeLine('left', 200, FREE, [cam])).toBe(FREE.left);
    // Two boxes, the second reached only after the first pull: both are cleared.
    const a = { left: 360, top: 180, right: 376, bottom: 220 }, b = { left: 300, top: 190, right: 350, bottom: 210 };
    expect(edgeLine('right', 200, FREE, [b, a])).toBe(b.left - 6);
    // Top and bottom the same way.
    expect(edgeLine('bottom', 100, FREE, [{ left: 80, top: 440, right: 140, bottom: 480 }])).toBe(434);
    expect(edgeLine('top', 100, FREE, [{ left: 80, top: 80, right: 140, bottom: 110 }])).toBe(116);
  });

  it('a hint is never pulled past the middle of the free area', () => {
    const wall = { left: 20, top: 0, right: 370, bottom: 900 };
    expect(hintPoint('right', 200, area, [wall]).x).toBe((area.free.left + area.free.right) / 2);
  });

  it('under a panel too big to cut away (inside the carved area): no hint', () => {
    const big = { left: 0, top: 0, right: 400, bottom: 900 };
    expect(edgeHints([inp('a', CX, CY)], { base: FREE, panels: [big], free: FREE }, new Set(), gap100).clusters).toEqual([]);
  });
});

describe('the arrow button keeps off lit things in view', () => {
  const place = (side: 'left' | 'right' | 'top' | 'bottom') => (a: number): { x: number; y: number } => hintPoint(side, a, AREA, []);
  it('its middle is 24 px in from the edge', () => {
    expect(buttonCentre('right', { x: 376, y: 200 })).toEqual({ x: 352, y: 200 });
    expect(buttonCentre('top', { x: 100, y: 80 })).toEqual({ x: 100, y: 104 });
  });
  it('stays where it is wanted when nothing lit is under its button', () => {
    expect(clearAlong('right', 200, place('right'), [{ x: 300, y: 200 }], 106, 454)).toBe(200);
    expect(clearAlong('right', 200, place('right'), [], 106, 454)).toBe(200);
  });
  it('moves along the edge, to the nearest clear place, from a lit piece at the edge', () => {
    // A lit piece right under where the button would be.
    const a = clearAlong('right', 200, place('right'), [{ x: 350, y: 205 }], 106, 454);
    expect(a).not.toBe(200);
    const c = buttonCentre('right', place('right')(a));
    expect(Math.hypot(c.x - 350, c.y - 205)).toBeGreaterThanOrEqual(BUTTON_CLEAR_PX);
    expect(Math.abs(a - 200)).toBeLessThanOrEqual(60);
  });
  it('keeps within the edge, and stays put when no place along it is clear', () => {
    const lit = Array.from({ length: 30 }, (_, i) => ({ x: 352, y: 80 + i * 14 }));
    expect(clearAlong('right', 200, place('right'), lit, 106, 454)).toBe(200);
    // At the end of the edge it may only move inwards.
    const a = clearAlong('right', 110, place('right'), [{ x: 352, y: 112 }], 106, 454);
    expect(a).toBeGreaterThan(110);
  });
});

describe('cluster', () => {
  const e = (key: string, side: EdgeEntry<string>['side'], along: number, dist = 10): EdgeEntry<string> => ({ key, side, along, dist, p: { x: 0, y: 0 }, item: key });

  it('chains hints each closer than the gap to the next, and centres the run', () => {
    const cs = cluster([e('a', 'top', 100), e('b', 'top', 180), e('c', 'top', 260), e('d', 'top', 400)], gap100);
    expect(cs.map(c => c.entries.map(x => x.key))).toEqual([['a', 'b', 'c'], ['d']]);
    expect(cs[0]!.along).toBe(180);
  });

  it('merged hints stay at least the gap apart', () => {
    const cs = cluster([e('a', 'left', 0), e('b', 'left', 90), e('c', 'left', 191)], gap100);
    expect(cs).toHaveLength(2);
    expect(cs[1]!.along - cs[0]!.along).toBeGreaterThanOrEqual(100);
  });

  it('never merges across sides; the gap may differ per side', () => {
    const cs = cluster([e('a', 'top', 100), e('b', 'bottom', 100), e('c', 'left', 100), e('d', 'left', 140)], s => (s === 'left' ? 30 : 100));
    expect(cs).toHaveLength(4);
  });
});

describe('the glide', () => {
  it('puts the target well inside the free area, moving as little as it can', () => {
    const to = landingPoint({ x: -300, y: CY + 20 }, FREE);
    const mx = Math.max(EDGE.landInsetPx, (FREE.right - FREE.left) * EDGE.landShare);
    expect(to.x).toBeCloseTo(FREE.left + mx, 6);
    expect(to.y).toBe(CY + 20);
    // Far below the sheet: up to the lower part of the area.
    const my = Math.max(EDGE.landInsetPx, (FREE.bottom - FREE.top) * EDGE.landShare);
    expect(landingPoint({ x: 100, y: 2000 }, FREE)).toEqual({ x: 104, y: FREE.bottom - my });
  });

  it('never past the middle of a small area', () => {
    const small = { left: 0, top: 0, right: 100, bottom: 60 };
    expect(landingPoint({ x: -500, y: -500 }, small)).toEqual({ x: 50, y: 30 });
  });

  it('takes longer for a longer way, within its limits', () => {
    expect(glideTime({ x: 0, y: 0 }, { x: 10, y: 0 })).toBe(EDGE.glideMinMs);
    expect(glideTime({ x: 0, y: 0 }, { x: 10000, y: 0 })).toBe(EDGE.glideMaxMs);
    const mid = glideTime({ x: 0, y: 0 }, { x: 1100, y: 0 });
    expect(mid).toBeGreaterThan(EDGE.glideMinMs);
    expect(mid).toBeLessThanOrEqual(EDGE.glideMaxMs);
  });
});

describe('edgeFeed: what the hints are about', () => {
  const view = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    targets: [{ kind: 'piece', pieceId: 'a' }, { kind: 'piece', pieceId: 'w' }, { kind: 'cell', q: 1, r: 0 }],
    tileSymbols: [{ pieceId: 'a', symbols: ['upgrade'], waiting: [], more: false }, { pieceId: 'w', symbols: [], waiting: ['claim'], more: false }],
    tray: [], menu: null, choices: null, ...extra,
  });
  const ctx = (v: Record<string, unknown>, busy = false): Ctx => ({ view: v, busy }) as unknown as Ctx;

  it('round-end symbols lit for the player become chips; other lit targets glow; a building is never both', () => {
    const f = edgeFeed(ctx(view()), '#2f6fd6')!;
    expect(f.chips).toEqual([{ pieceId: 'a', symbols: ['upgrade'] }]);
    // The building with only a waiting (dimmed) symbol is not a chip; as a lit target it glows.
    expect(f.glows).toEqual([{ kind: 'piece', pieceId: 'w' }, { kind: 'cell', q: 1, r: 0 }]);
    expect(f.color).toBe(glowColor('#2f6fd6'));
  });

  it('while a menu is open the chips are put away, and their buildings do not glow instead', () => {
    const f = edgeFeed(ctx(view({ menu: { pieceId: 'a' } })), '#2f6fd6')!;
    expect(f.chips).toEqual([]);
    expect(f.glows.some(t => 'pieceId' in t && t.pieceId === 'a')).toBe(false);
  });

  it('nothing while the picture catches up, or when nothing is lit', () => {
    expect(edgeFeed(ctx(view(), true), '#2f6fd6')).toBeNull();
    expect(edgeFeed(ctx(view({ targets: [], tileSymbols: [] })), '#2f6fd6')).toBeNull();
  });
});

describe('colour and words', () => {
  it('a dark highlight colour is lightened for the glow; a light one stays', () => {
    const blue = glowColor('#2f6fd6');
    expect(blue).not.toBe('#2f6fd6');
    expect(parseInt(blue.slice(1, 3), 16)).toBeGreaterThan(0x2f);
    expect(glowColor('#ffd040')).toBe('#ffd040');
    expect(glowColor('not a colour')).toBe('not a colour');
  });

  it('the most important symbol leads a merged chip', () => {
    expect(topSymbol(['upgrade', 'run'])).toBe('run');
    expect(topSymbol(['upgrade'])).toBe('upgrade');
    expect(topSymbol([])).toBeNull();
  });

  it('labels say where, in plain words', () => {
    expect(glowLabel('left', 1)).toBe('Show the highlighted place to the left');
    expect(glowLabel('bottom', 3)).toBe('Show the nearest of 3 highlighted places below');
    expect(chipLabel('right', ['upgrade'], 1)).toBe('Show the building to the right where you can upgrade');
    expect(chipLabel('top', ['upgrade', 'claim'], 2)).toBe('Show the nearest of 2 buildings above where you can claim or upgrade');
  });
});

describe('the glow pulses again when it moves to another edge or count while it stays on (battery)', () => {
  let undo: () => void = () => undefined;
  beforeAll(() => { undo = installFakeDom(); });
  afterAll(() => undo());
  it('replaces the glow\'s bar with a fresh one, which replays its few beats', () => {
    let replacedWith: unknown = null;
    const bar = { replaceWith: (n: unknown): void => { replacedWith = n; } };
    const glow = { querySelector: (sel: string): unknown => (sel === '.bar' ? bar : null) } as unknown as Element;
    restartPulse(glow);
    expect(replacedWith).not.toBeNull();
    expect((replacedWith as { classList: { contains(c: string): boolean } }).classList.contains('bar')).toBe(true);
  });
  it('does nothing without a bar', () => {
    expect(() => restartPulse({ querySelector: () => null } as unknown as Element)).not.toThrow();
  });
});
