// Tutorial mode on a phone (real phone, 0.2.01): the Tip card starts folded for each new tip and
// never hides what it marks (the folded card goes to the top of the board when the mark is low, to
// the bottom when it is high, clear of the turn order, the camera buttons, the bottom bar and the
// question card); and while belt points are chosen, the edge hints show only a point the tip marks.

import { describe, expect, it } from 'vitest';
import type { Target } from '../../../table/types';
import { PhoneFold, phoneTipSpot, tipKey } from '../tutor';
import { withoutPointGlows, type EdgeFeed } from '../edgeHints';
import type { Box } from '../placePreview';
import type { Advice } from '../../../advice';

const overlaps = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });
/** A mark's ring and label round a point (tutor.css: a 60 px ring, the label 54 px above). */
const mark = (x: number, y: number): Box => box(x - 30, y - 62, x + 30, y + 30);

// The phone held upright (384 x 832 CSS px): the board's room above the bottom bar (at rest 230 px),
// the top row and turn order, the camera buttons down the right side.
const AREA = box(8, 8, 376, 832 - 230 - 10);
const TOP_ROW = box(8, 8, 376, 100);
const CAMERA = box(328, 110, 376, 400);
const H = 56;

describe('the phone\'s folded Tip card: where it stands', () => {
  it('a mark low on the board: at the top; a mark high: at the bottom; never over the mark', () => {
    const low = mark(150, 480), high = mark(150, 180);
    const a = phoneTipSpot(AREA, H, [TOP_ROW], [CAMERA], [low]);
    expect(a.side).toBe('top');
    expect(a.top).toBeGreaterThanOrEqual(TOP_ROW.bottom + 8); // below the turn order row
    const b = phoneTipSpot(AREA, H, [TOP_ROW], [CAMERA], [high]);
    expect(b.side).toBe('bottom');
    expect(b.top + H).toBeLessThanOrEqual(AREA.bottom); // above the bottom bar
    for (const [s, m] of [[a, low], [b, high]] as const) expect(overlaps(box(s.left, s.top, s.left + s.width, s.top + H), m)).toBe(false);
  });

  it('beside the camera buttons where they reach its height, full width where they do not', () => {
    const top = phoneTipSpot(AREA, H, [TOP_ROW], [CAMERA], [mark(150, 480)]);
    expect(top.left + top.width).toBeLessThanOrEqual(CAMERA.left - 8);
    const bottom = phoneTipSpot(AREA, H, [TOP_ROW], [CAMERA], [mark(150, 180)]);
    expect(bottom.left + bottom.width).toBe(AREA.right);
  });

  it('above a question card or a list of choices standing on the bar, below a roll line under the top row', () => {
    const ask = box(8, 470, 320, 590);
    const roll = box(8, 108, 200, 150);
    const s = phoneTipSpot(AREA, H, [TOP_ROW, roll, ask], [CAMERA], [mark(150, 200)]);
    expect(s.side).toBe('bottom');
    expect(s.top + H).toBeLessThanOrEqual(ask.top - 8);
    const t = phoneTipSpot(AREA, H, [TOP_ROW, roll, ask], [CAMERA], [mark(150, 420)]);
    expect(t.side).toBe('top');
    expect(t.top).toBeGreaterThanOrEqual(roll.bottom + 8);
  });

  it('a side that would cover the mark gives way to the other; a mark near the middle leaves it where it was', () => {
    // The first mark is in the lower half (the rule says top), a second one sits at the top: the
    // card goes to the bottom, where it covers neither.
    const room = box(8, 8, 376, 260);
    const first = box(150, 165, 160, 175), second = box(100, 20, 200, 50);
    const s = phoneTipSpot(room, H, [], [], [first, second]);
    expect(s.side).toBe('bottom');
    for (const m of [first, second]) expect(overlaps(box(s.left, s.top, s.left + s.width, s.top + H), m)).toBe(false);
    // The room's middle is 350 (below the top row at 108, above the bar at 592); this mark's box
    // has its middle 10 px below that.
    const near = box(130, 340, 170, 380);
    expect(phoneTipSpot(AREA, H, [TOP_ROW], [], [near], 'bottom').side).toBe('bottom');
    expect(phoneTipSpot(AREA, H, [TOP_ROW], [], [near], null).side).toBe('top');
  });

  it('with no mark on the board (a marked button in the bar): at the bottom, or where it was', () => {
    const button = box(10, 700, 190, 750); // in the bottom bar, below the room
    expect(phoneTipSpot(AREA, H, [TOP_ROW], [CAMERA], [button]).side).toBe('top'); // the first mark is low
    expect(phoneTipSpot(AREA, H, [TOP_ROW], [CAMERA], []).side).toBe('bottom');
    expect(phoneTipSpot(AREA, H, [TOP_ROW], [CAMERA], [], 'top').side).toBe('top');
  });

  it('sideways: beside the side panel and the camera buttons, on the board only', () => {
    const area = box(8, 8, 824, 376);
    const side = box(560, 0, 832, 384);
    const cam = box(500, 60, 548, 300);
    const s = phoneTipSpot(area, H, [box(8, 8, 540, 56)], [side, cam], [mark(300, 300)]);
    expect(s.side).toBe('top');
    expect(s.left + s.width).toBeLessThanOrEqual(cam.left - 8);
    const b = phoneTipSpot(area, H, [box(8, 8, 540, 56)], [side, cam], [mark(300, 120)]);
    expect(b.side).toBe('bottom');
    expect(b.left + b.width).toBeLessThanOrEqual(side.left - 8);
    expect(overlaps(box(b.left, b.top, b.left + b.width, b.top + H), mark(300, 120))).toBe(false);
  });
});

describe('the phone\'s Tip card: folded and unfolded', () => {
  it('starts folded for every new tip; unfolded, it folds again on a tap on the board, a step of the move, or a new tip', () => {
    const f = new PhoneFold();
    const idle = { k: 'idle' }, belt = { k: 'belt', start: null };
    expect(f.folded('tip A', idle)).toBe(true);
    f.unfold('tip A', idle);
    expect(f.folded('tip A', idle)).toBe(false); // redraws keep it open
    expect(f.folded('tip A', idle)).toBe(false);
    f.fold(); // a tap on the board
    expect(f.folded('tip A', idle)).toBe(true);
    f.unfold('tip A', idle);
    expect(f.folded('tip A', belt)).toBe(true); // the player started the move
    expect(f.folded('tip A', idle)).toBe(true); // and it stays folded
    f.unfold('tip A', idle);
    expect(f.folded('tip B', idle)).toBe(true); // a new tip
    expect(f.folded('tip A', idle)).toBe(true); // not remembered
  });

  it('a tip is new when its headline or its move is', () => {
    const a = { headline: 'Lay a belt between the marked points', action: { type: 'PLACE_BELT', pieceId: 'p', fromPoint: 1, toPoint: 6 } } as unknown as Advice;
    expect(tipKey(a)).toBe(tipKey({ ...a }));
    expect(tipKey({ ...a, headline: 'Lay a line of 3 belts between the marked points' })).not.toBe(tipKey(a));
    expect(tipKey({ ...a, action: { ...a.action, toPoint: 7 } } as Advice)).not.toBe(tipKey(a));
  });
});

describe('edge hints while belt points are chosen', () => {
  const p = (pieceId: string, point: number): Target => ({ kind: 'point', pieceId, point });
  const feed: EdgeFeed = { glows: [p('a', 1), p('a', 7), p('b', 3), p('c', 9)], chips: [], color: '#3a7bd5' };

  it('none for the lit connection points', () => {
    expect(withoutPointGlows(feed, true, [])).toBeNull();
  });

  it('with a point the tip marks: that one alone', () => {
    expect(withoutPointGlows(feed, true, [p('b', 3)])?.glows).toEqual([p('b', 3)]);
    // A mark that is not lit (a button, a piece) keeps none of them.
    expect(withoutPointGlows(feed, true, [{ kind: 'piece', pieceId: 'b' }])).toBeNull();
  });

  it('nor the Leverage deck (lit meanwhile only so a card can be bought); other steps unchanged', () => {
    const withDeck: EdgeFeed = { ...feed, glows: [...feed.glows, { kind: 'deck' }] };
    expect(withoutPointGlows(withDeck, true, [])).toBeNull();
    expect(withoutPointGlows(withDeck, true, [p('a', 7)])?.glows).toEqual([p('a', 7)]);
    expect(withoutPointGlows(withDeck, false, [])).toBe(withDeck);
    // Round-end chips are not glows: they stay.
    const chips: EdgeFeed = { ...feed, chips: [{ pieceId: 'x', symbols: [] }] };
    expect(withoutPointGlows(chips, true, [])?.chips).toEqual(chips.chips);
    expect(withoutPointGlows(null, true, [])).toBeNull();
  });
});
