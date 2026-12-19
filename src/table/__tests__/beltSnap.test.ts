// Laying a belt on a phone (Table.setTapSnap, pick.ts snapToPoint): a tap that misses every lit
// target goes to the nearest lit connection point within a radius on screen, larger for a finger
// than for a mouse; a direct hit on a lit target stays; a tap far from every lit point, or in the
// middle of a piece, stays a miss.

import { describe, expect, it } from 'vitest';
import { BELT_SNAP_MOUSE_PX, BELT_SNAP_TOUCH_PX, snapToPoint, targetKey } from '../pick';
import type { Target } from '../types';

const pt = (pieceId: string, point: number): Target => ({ kind: 'point', pieceId, point });
const A = pt('a', 1), B = pt('a', 2), C = pt('b', 7);
/** Three lit points on screen, 10 px apart in a row, the way they stand at a phone's usual zoom. */
const points = [{ target: A, x: 100, y: 100 }, { target: B, x: 110, y: 100 }, { target: C, x: 120, y: 100 }];
const lit = new Set([A, B, C].map(targetKey));
const miss: Target = { kind: 'piece', pieceId: 'a' };

describe('a tap that misses every lit target while a belt is laid', () => {
  it('goes to the nearest lit point when several are in reach', () => {
    expect(snapToPoint(miss, lit, points, { x: 103, y: 104 }, BELT_SNAP_TOUCH_PX)).toEqual(A);
    expect(snapToPoint(miss, lit, points, { x: 106, y: 90 }, BELT_SNAP_TOUCH_PX)).toEqual(B);
    expect(snapToPoint(miss, lit, points, { x: 150, y: 100 }, BELT_SNAP_TOUCH_PX)).toEqual(C);
    // Between two points, the nearer one, whichever way round.
    expect(snapToPoint(miss, lit, points, { x: 114, y: 100 }, BELT_SNAP_TOUCH_PX)).toEqual(B);
    expect(snapToPoint(miss, lit, points, { x: 116, y: 100 }, BELT_SNAP_TOUCH_PX)).toEqual(C);
  });

  it('stays a miss when no lit point is in reach (or none is lit)', () => {
    expect(snapToPoint(miss, lit, points, { x: 200, y: 100 }, BELT_SNAP_TOUCH_PX)).toEqual(miss);
    expect(snapToPoint(null, lit, points, { x: 100, y: 200 }, BELT_SNAP_TOUCH_PX)).toBeNull();
    expect(snapToPoint(miss, new Set(), [], { x: 100, y: 100 }, BELT_SNAP_TOUCH_PX)).toEqual(miss);
  });

  it('reaches farther for a finger than for a mouse', () => {
    expect(BELT_SNAP_TOUCH_PX).toBeGreaterThan(BELT_SNAP_MOUSE_PX);
    const at = { x: 120 + (BELT_SNAP_TOUCH_PX + BELT_SNAP_MOUSE_PX) / 2, y: 100 };
    expect(snapToPoint(miss, lit, points, at, BELT_SNAP_TOUCH_PX)).toEqual(C);
    expect(snapToPoint(miss, lit, points, at, BELT_SNAP_MOUSE_PX)).toEqual(miss);
  });

  it('in the middle of a piece (nearer its middle than any lit point) stays a miss', () => {
    // The middle of the piece 21 px from its points (a phone's usual zoom).
    const middle = { x: 110, y: 121 };
    expect(snapToPoint(miss, lit, points, { x: 110, y: 118 }, BELT_SNAP_TOUCH_PX, middle)).toEqual(miss);
    // Nearer the edge than the middle: the point.
    expect(snapToPoint(miss, lit, points, { x: 110, y: 108 }, BELT_SNAP_TOUCH_PX, middle)).toEqual(B);
  });
});

describe('a direct hit on a lit target', () => {
  it('stays, even with a lit point nearer on screen (a lit point, the deck, another lit target)', () => {
    expect(snapToPoint(B, lit, points, { x: 101, y: 100 }, BELT_SNAP_TOUCH_PX)).toEqual(B);
    const deck: Target = { kind: 'deck' };
    const withDeck = new Set([...lit, targetKey(deck)]);
    expect(snapToPoint(deck, withDeck, points, { x: 100, y: 100 }, BELT_SNAP_TOUCH_PX)).toEqual(deck);
    // The same tap on the deck while it is not lit: the nearest point.
    expect(snapToPoint(deck, lit, points, { x: 100, y: 100 }, BELT_SNAP_TOUCH_PX)).toEqual(A);
  });
});
