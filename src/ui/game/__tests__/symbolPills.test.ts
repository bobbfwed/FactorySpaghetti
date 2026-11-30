// The round end's symbol pills (owner's item 13): placed just above their pieces, kept off each
// other where neighbouring buildings are close, inside the window, hidden off the free area.

import { describe, expect, it } from 'vitest';
import { placeOver, type PlaceEnv } from '../anchors';

const env = (over: Partial<PlaceEnv> = {}): PlaceEnv => ({
  free: { left: 8, top: 100, right: 352, bottom: 420 }, W: 360, H: 740, tile: 64, phone: true, ...over,
});
const overlap = (a: { x: number; y: number }, b: { x: number; y: number }, w: number, h: number): boolean =>
  a.x < b.x + w && a.x + w > b.x && a.y < b.y + h && a.y + h > b.y;

describe('symbol pills above their pieces', () => {
  it('sit centred above the piece, clear of its middle', () => {
    const [p] = placeOver([{ p: { x: 180, y: 260 }, w: 70, h: 22 }], env());
    expect(p!.visible).toBe(true);
    expect(p!.x).toBe(180 - 35);
    expect(p!.y + 22).toBeLessThanOrEqual(260 - 64 * 0.42);
  });

  it('neighbouring buildings at the phone\'s starting zoom: no two pills overlap', () => {
    // Four buildings a tile apart in a row, and one just below: the pills are 4 symbols wide.
    const w = 86, h = 22;
    const pts = [{ x: 120, y: 260 }, { x: 170, y: 260 }, { x: 220, y: 260 }, { x: 145, y: 300 }, { x: 195, y: 300 }];
    const out = placeOver(pts.map(p => ({ p, w, h })), env({ tile: 50 }));
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) expect(overlap(out[i]!, out[j]!, w, h), `${i} and ${j}`).toBe(false);
    }
  });

  it('stays inside the window, and is hidden when its piece is off the free area or not drawn', () => {
    const out = placeOver([{ p: { x: 4, y: 110 }, w: 70, h: 22 }, { p: { x: 180, y: 600 }, w: 70, h: 22 }, { p: null, w: 70, h: 22 }], env());
    expect(out[0]!.x).toBeGreaterThanOrEqual(4);
    expect(out[0]!.y).toBeGreaterThanOrEqual(4);
    expect(out[1]!.visible).toBe(false);
    expect(out[2]!.visible).toBe(false);
  });
});
