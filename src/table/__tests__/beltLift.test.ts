// Belts that cross arch over each other, the later-laid belt on top (beltLift.ts): display only,
// decided by the order of state.belts alone.

import { describe, it, expect } from 'vitest';
import type { Belt, BoardPiece } from '../../engine/state';
import {
  BELT_CLEARANCE, BELT_WIDTH, LIFT_END, LIFT_LEVEL, RAMP_PER_HEIGHT, RAMP_SHORTEST, beltLift, beltLifts, closestOnBelt, liftAt,
  liftAtFraction, liftProfiles, orientLift, plannedLifts, reversedLift, slopeAt, type BeltLine, type LiftProfile,
} from '../beltLift';
import { BELT_THICKNESS, axialToWorld, beltCurve, bezierAt, type XZ } from '../layout';

const tile = (id = 'T', q = 0, r = 0, rotation = 0): BoardPiece => ({ id, type: 'blank', coord: { q, r }, rotation, claims: [], input: null, output: null });
const T = tile();
const lines = (pairs: ReadonlyArray<readonly [number, number]>, piece: BoardPiece = T): BeltLine[] => pairs.map(([from, to]) => ({ piece, from, to }));
const belt = (id: string, from: number, to: number, ownerId: Belt['ownerId'] = 0, pieceId = 'T'): Belt => ({ id, ownerId, pieceId, fromPoint: from, toPoint: to });

/** Lift sampled every quarter millimetre. */
function samples(p: LiftProfile, f: (s: number) => number = s => liftAt(p, s)): number[] {
  const out: number[] = [];
  for (let s = 0; s <= p.len + 1e-9; s += 0.25) out.push(f(s));
  return out;
}

// Points of a blank tile at rotation 0: 0 and 1 on the west edge, 6 and 7 on the east edge, 3 and 4
// on the north-west / north-east, 9 and 10 opposite them. [0, 6] and [3, 9] cross at right angles in
// the middle of the tile; [0, 6] and [1, 7] at about 34 degrees; [0, 7] and [1, 6] run side by side.
const RIGHT = [[0, 6], [3, 9]] as const;
const SHALLOW = [[0, 6], [1, 7]] as const;
const THREE = [[0, 6], [3, 9], [1, 7]] as const;
const SIX = [[0, 5], [1, 8], [2, 10], [3, 7], [4, 9], [6, 11]] as const;
const TWICE = [[1, 8], [2, 7]] as const;
const CONFIGS = [RIGHT, SHALLOW, THREE, SIX, TWICE, [[0, 6], [2, 7]], [[0, 9], [2, 10]], [[1, 5], [0, 9], [3, 7]]] as const;

/**
 * Where a later belt `k` passes over an earlier belt `j` (its centre line within a quarter belt
 * width of j's), the lift of k minus the lift of j there.
 */
function clearances(ls: readonly BeltLine[], ps: readonly LiftProfile[]): number[] {
  const out: number[] = [];
  for (let k = 1; k < ls.length; k++) {
    for (let j = 0; j < k; j++) {
      for (let s = LIFT_END; s <= ps[k]!.len - LIFT_END; s += 0.25) {
        const at = pointAt(ls[k]!, s);
        const under = closestOnBelt(ls[j]!, at.x, at.z);
        if (under.d > BELT_WIDTH / 4 || under.s < LIFT_END || under.s > under.len - LIFT_END) continue;
        out.push(liftAt(ps[k]!, s) - liftAt(ps[j]!, under.s));
      }
    }
  }
  return out;
}

/** The point at arc length s along a belt's centre line (the curve sampled finely). */
function pointAt(b: BeltLine, s: number): XZ {
  const c = beltCurve(b.piece, b.from, b.to);
  const n = 400;
  let acc = 0;
  let prev = bezierAt(c, 0);
  for (let i = 1; i <= n; i++) {
    const p = bezierAt(c, i / n);
    const d = Math.hypot(p.x - prev.x, p.z - prev.z);
    if (acc + d >= s) { const f = d > 0 ? (s - acc) / d : 0; return { x: prev.x + (p.x - prev.x) * f, z: prev.z + (p.z - prev.z) * f }; }
    acc += d;
    prev = p;
  }
  return prev;
}

describe('belt lift profiles', () => {
  it('no crossing: every belt lies flat', () => {
    for (const pairs of [[[0, 7], [1, 6]], [[0, 6]], [[2, 4], [8, 10]]] as const) {
      for (const p of liftProfiles(lines(pairs))) {
        expect(p.max).toBe(0);
        expect(Math.max(...samples(p))).toBe(0);
        expect(Math.max(...samples(p, s => Math.abs(slopeAt(p, s))))).toBe(0);
      }
    }
  });

  it('one crossing: the later belt is at least a belt thickness up over it; the earlier one is flat', () => {
    for (const pairs of [RIGHT, SHALLOW]) {
      const ls = lines(pairs);
      const [lower, upper] = liftProfiles(ls);
      expect(lower!.max).toBe(0);
      // The crossing is the middle of the tile.
      const mid = axialToWorld(T.coord);
      const at = closestOnBelt(ls[1]!, mid.x, mid.z);
      expect(at.d).toBeLessThan(0.5);
      expect(liftAt(upper!, at.s)).toBeCloseTo(BELT_THICKNESS + BELT_CLEARANCE, 6);
      // Flat on top across the whole width of the belt below.
      expect(liftAt(upper!, at.s - BELT_WIDTH / 2)).toBeCloseTo(LIFT_LEVEL, 6);
      expect(liftAt(upper!, at.s + BELT_WIDTH / 2)).toBeCloseTo(LIFT_LEVEL, 6);
      for (const c of clearances(ls, [lower!, upper!])) expect(c).toBeGreaterThanOrEqual(BELT_THICKNESS);
    }
  });

  it('three belts over one spot: the third clears the second where the second is raised', () => {
    const ls = lines(THREE);
    const ps = liftProfiles(ls);
    const mid = axialToWorld(T.coord);
    const at = ls.map(l => closestOnBelt(l, mid.x, mid.z));
    expect(liftAt(ps[0]!, at[0]!.s)).toBe(0);
    expect(liftAt(ps[1]!, at[1]!.s)).toBeCloseTo(LIFT_LEVEL, 6);
    expect(liftAt(ps[2]!, at[2]!.s)).toBeCloseTo(2 * LIFT_LEVEL, 6);
    for (const c of clearances(ls, ps)) expect(c).toBeGreaterThanOrEqual(BELT_THICKNESS);
  });

  it('a piece with six belts: every belt clears every earlier belt it passes over', () => {
    const ls = lines(SIX);
    const ps = liftProfiles(ls);
    expect(ps[0]!.max).toBe(0);
    expect(Math.max(...ps.map(p => p.max))).toBeGreaterThanOrEqual(2 * LIFT_LEVEL);
    const c = clearances(ls, ps);
    expect(c.length).toBeGreaterThan(20);
    for (const x of c) expect(x).toBeGreaterThanOrEqual(BELT_THICKNESS);
  });

  it('two belts whose centre lines cross twice: the later one arches over both crossings', () => {
    const ls = lines(TWICE);
    const ps = liftProfiles(ls);
    const c = clearances(ls, ps);
    expect(c.length).toBeGreaterThan(4);
    for (const x of c) expect(x).toBeGreaterThanOrEqual(BELT_THICKNESS);
    // Between the two crossings the chains overlap all the way: it stays up, no dip in between.
    for (let u = 0.25; u <= 0.75; u += 0.05) expect(liftAtFraction(ps[1]!, u)).toBeCloseTo(LIFT_LEVEL, 6);
  });

  it('the ends stay flat (the rigid pegs are never lifted)', () => {
    for (const pairs of CONFIGS) {
      for (const p of liftProfiles(lines(pairs))) {
        for (let s = 0; s <= LIFT_END; s += 0.1) {
          expect(liftAt(p, s)).toBe(0);
          expect(liftAt(p, p.len - s)).toBe(0);
        }
      }
    }
  });

  it('the ramps rise gently: slope at most pi / (2 x RAMP_PER_HEIGHT) where an end does not squeeze them', () => {
    // Crossings in the middle of the tile: the ramps have their full length.
    const bound = Math.PI / (2 * RAMP_PER_HEIGHT) + 1e-9;
    for (const pairs of [RIGHT, SHALLOW, THREE]) {
      for (const p of liftProfiles(lines(pairs))) {
        expect(Math.max(...samples(p, s => Math.abs(slopeAt(p, s))))).toBeLessThanOrEqual(bound);
      }
    }
    // Any two belts on a tile, a crossing near an end included: never steeper than a ramp squeezed
    // to RAMP_SHORTEST.
    const squeezed = (Math.PI / 2) * LIFT_LEVEL / RAMP_SHORTEST + 1e-9;
    for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) for (let c = 0; c < 12; c++) for (let d = c + 1; d < 12; d++) {
      if (new Set([a, b, c, d]).size < 4) continue;
      const [, p] = liftProfiles(lines([[a, b], [c, d]]));
      if (p!.max > 0) expect(Math.max(...p!.slope.map(Math.abs))).toBeLessThanOrEqual(squeezed);
    }
    // The stored slope is the rise of the lift (on full-length ramps; both are sampled every half millimetre).
    for (const pairs of [RIGHT, SHALLOW, THREE]) {
      for (const p of liftProfiles(lines(pairs))) {
        for (let s = LIFT_END; s < p.len - LIFT_END; s += 0.5) {
          const fd = (liftAt(p, s + 0.05) - liftAt(p, s - 0.05)) / 0.1;
          expect(Math.abs(fd - slopeAt(p, s))).toBeLessThan(0.1);
        }
      }
    }
  });

  it('removing the lower belt lets the upper one settle flat', () => {
    const game = { board: [T], belts: [belt('a', 0, 6), belt('b', 3, 9)] };
    expect(beltLift(game, 'b').max).toBeCloseTo(LIFT_LEVEL, 6);
    const after = { board: [T], belts: game.belts.filter(b => b.id !== 'a') };
    expect(beltLift(after, 'b').max).toBe(0);
  });

  it('is deterministic: the same belts in the same order give the same profiles', () => {
    const a = liftProfiles(lines(SIX));
    const b = liftProfiles(lines(SIX));
    expect(b).toEqual(a);
    const g = (): { board: BoardPiece[]; belts: Belt[] } => ({ board: [T], belts: SIX.map(([f, t], i) => belt(`b${i}`, f, t)) });
    expect([...beltLifts(g())]).toEqual([...beltLifts(g())]);
  });

  it('laying order decides which belt is on top, not the owner or the id', () => {
    const z = belt('z', 0, 6, 3), a = belt('a', 3, 9, 0);
    const first = beltLifts({ board: [T], belts: [z, a] });
    expect(first.get('z')!.max).toBe(0);
    expect(first.get('a')!.max).toBeGreaterThan(0);
    const second = beltLifts({ board: [T], belts: [a, z] });
    expect(second.get('a')!.max).toBe(0);
    expect(second.get('z')!.max).toBeGreaterThan(0);
    // Owners swapped: the same.
    const owners = beltLifts({ board: [T], belts: [{ ...z, ownerId: 0 }, { ...a, ownerId: 3 }] });
    expect(owners.get('a')).toEqual(first.get('a'));
  });

  it('belts on other pieces do not arch over each other', () => {
    const U = tile('U', 2, 0);
    const lifts = beltLifts({ board: [T, U], belts: [belt('a', 0, 6, 0, 'T'), belt('b', 3, 9, 0, 'U')] });
    expect(lifts.get('a')!.max).toBe(0);
    expect(lifts.get('b')!.max).toBe(0);
  });

  it('read from the other end, a profile is the same arch mirrored', () => {
    const [, p] = liftProfiles(lines(SHALLOW));
    const r = reversedLift(p!);
    for (let s = 0; s <= p!.len; s += 0.7) {
      expect(liftAt(r, p!.len - s)).toBeCloseTo(liftAt(p!, s), 6);
      expect(slopeAt(r, p!.len - s)).toBeCloseTo(-slopeAt(p!, s), 6);
    }
    const b = belt('x', 1, 7);
    expect(orientLift(p!, b, 1)).toBe(p);
    expect(liftAtFraction(orientLift(p!, b, 7), 0.3)).toBeCloseTo(liftAtFraction(p!, 0.7), 6);
  });

  it('a planned belt is the newest on its piece: it arches over the belts laid there, which stay as they are', () => {
    const game = { board: [T], belts: [belt('a', 0, 6), belt('b', 3, 9)] };
    const [plan] = plannedLifts(game, [{ pieceId: 'T', from: 1, to: 7 }]);
    expect(plan!.max).toBeCloseTo(2 * LIFT_LEVEL, 6);
    expect(beltLift(game, 'a').max).toBe(0);
    // Two planned belts on one piece: the later one goes over the earlier one.
    const two = plannedLifts({ board: [T], belts: [] }, [{ pieceId: 'T', from: 0, to: 6 }, { pieceId: 'T', from: 3, to: 9 }]);
    expect(two[0]!.max).toBe(0);
    expect(two[1]!.max).toBeCloseTo(LIFT_LEVEL, 6);
    // Nothing to cross: flat.
    expect(plannedLifts(null, [{ pieceId: 'T', from: 0, to: 6 }])[0]!.max).toBe(0);
  });

  it('is fast: a late-game board of belts takes well under a millisecond per piece', () => {
    // Twenty pieces, each with the six crossing belts (far more crossings than a real board has).
    const board = Array.from({ length: 20 }, (_, i) => tile(`P${i}`, (i % 5) * 2, Math.floor(i / 5) * 2, i % 6));
    const belts = board.flatMap(p => SIX.map(([f, t], k) => belt(`${p.id}-${k}`, f, t, 0, p.id)));
    beltLifts({ board, belts: [...belts] }); // warm up
    // The best of several runs (other work on the machine only makes single runs slower).
    let best = Infinity;
    for (let i = 0; i < 10; i++) {
      const t0 = performance.now();
      beltLifts({ board, belts: [...belts] });
      best = Math.min(best, performance.now() - t0);
    }
    expect(best / board.length).toBeLessThan(1);
  });
});
