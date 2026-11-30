// The round end's symbol pills (owner's item 13): placed just above their pieces, kept off each
// other where neighbouring buildings are close, inside the window, hidden off the free area.

import { describe, expect, it } from 'vitest';
import { placeOver, type PlaceEnv } from '../anchors';
import { ROW_TAP_MIN, rowAt, type RowBox } from '../symbolPills';

describe('a tap on a symbol row counts for its tile', () => {
  // A row of two symbols (53 x 25 px) above building m; a one-symbol row (31 x 25) above b.
  const rows: RowBox[] = [
    { pieceId: 'm', left: 73, top: 336, right: 126, bottom: 361 },
    { pieceId: 'b', left: 197, top: 198, right: 228, bottom: 223 },
  ];
  it('inside the row: its piece', () => {
    expect(rowAt(100, 348, rows)).toBe('m');
    expect(rowAt(212, 210, rows)).toBe('b');
  });
  it('a small row is a target of at least 44 x 32 px (plus a little slack)', () => {
    // b is 31 px wide: 44 / 2 = 22 px either side of its centre (212.5), plus 4 px slack.
    expect(rowAt(212.5 + ROW_TAP_MIN.w / 2 + 3, 210, rows)).toBe('b');
    expect(rowAt(212.5 + ROW_TAP_MIN.w / 2 + 6, 210, rows)).toBeNull();
    // 25 px tall: 16 px above and below its centre (210.5), plus slack.
    expect(rowAt(212, 210.5 - ROW_TAP_MIN.h / 2 - 3, rows)).toBe('b');
    expect(rowAt(212, 210.5 + ROW_TAP_MIN.h / 2 + 6, rows)).toBeNull();
  });
  it('the ground beside a row: nothing', () => {
    expect(rowAt(160, 348, rows)).toBeNull();
    expect(rowAt(100, 400, rows)).toBeNull();
    expect(rowAt(100, 348, [])).toBeNull();
  });
  it('two rows close together: the nearer centre wins', () => {
    const close: RowBox[] = [{ pieceId: 'x', left: 0, top: 0, right: 30, bottom: 20 }, { pieceId: 'y', left: 34, top: 0, right: 64, bottom: 20 }];
    expect(rowAt(30, 10, close)).toBe('x');
    expect(rowAt(36, 10, close)).toBe('y');
  });
});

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
