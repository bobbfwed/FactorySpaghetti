// What the end of a belt is joined to (BeltEnd.joins in src/themes/lib/types.ts): only an end that
// connects to nothing by the rules is closed off in the 3D themes. And the pattern along a chain,
// which ends on a whole repeat at an input.

import { describe, it, expect } from 'vitest';
import { adjAt } from '../../engine/rules/flow';
import type { Belt, BoardPiece, PlayerId } from '../../engine/state';
import { positionsWithRole } from '../../table/layout';
import { boardBelts, fitted } from '../lib/belts';
import { pieceInfo } from '../lib/pieceInfo';

const piece = (id: string, type: BoardPiece['type'], q: number, r: number, rotation = 0, owners: readonly number[] = []): BoardPiece =>
  ({ id, type, coord: { q, r }, rotation, claims: owners.map((o, i) => ({ ownerId: o as PlayerId, controlModule: 5 + i })), input: null, output: null });
const belt = (id: string, pieceId: string, from: number, to: number, owner = 0): Belt => ({ id, ownerId: owner as PlayerId, pieceId, fromPoint: from, toPoint: to });

/** The point of the blank at (0, 0) that lies against position `pos` of `other`. */
const against = (blank: BoardPiece, other: BoardPiece, pos: number): number => Array.from({ length: 12 }, (_, i) => i).find(i => adjAt(blank.coord, 0, i, [other])?.pos === pos)!;
const EAST = [0, 5];
/** A belt of player 0 on a blank, its end against input `slot` (or the output) of a building to its right with these owners. */
function atBuilding(type: BoardPiece['type'], what: 'input_buffer' | 'output_buffer', slot: number, owners: readonly number[]): string {
  const blank = piece('b', 'blank', 0, 0);
  for (let rot = 0; rot < 6; rot++) {
    const other = piece('f', type, 1, 0, rot, owners), at = against(blank, other, positionsWithRole(other, what)[slot]!);
    if (at === undefined) continue;
    const b = boardBelts([blank, other], [belt('x', 'b', at, (at + 6) % 12)]).all[0]!, end = b.prev.pos === at ? b.prev : b.next, far = b.prev.pos === at ? b.next : b.prev;
    expect(far.joins).toBe('none');
    return end.joins;
  }
  throw new Error('no turn fits');
}

describe('what a belt end is joined to', () => {
  const blanks = [piece('a', 'blank', 0, 0), piece('b', 'blank', EAST[0]! + 1, 0)];
  const across = against(blanks[0]!, blanks[1]!, 0) ?? against(blanks[0]!, blanks[1]!, 1), there = adjAt(blanks[0]!.coord, 0, across, blanks)!.pos;
  const pair = (owner: number): readonly string[] => {
    const all = boardBelts(blanks, [belt('x', 'a', (across + 6) % 12, across), belt('y', 'b', there, (there + 6) % 12, owner)]).all;
    return [all[0]!.prev.joins, all[0]!.next.joins, all[1]!.prev.joins, all[1]!.next.joins];
  };

  it('a belt of the same player', () => { expect(pair(0)).toEqual(['none', 'belt', 'belt', 'none']); });
  it("not another player's belt", () => { expect(pair(1)).toEqual(['none', 'none', 'none', 'none']); });
  it('not a piece without a belt there, and not the empty table', () => {
    const x = boardBelts(blanks, [belt('x', 'a', (across + 6) % 12, across)]).all[0]!;
    expect([x.prev.joins, x.next.joins]).toEqual(['none', 'none']);
  });

  it.each([['plateFact', 0], ['sphereFact', 1], ['tesseractFact', 2], ['powerPlant', 0]] as const)('an input of a %s that is mine, shared or nobody\'s, not one only others have claimed', (type, slot) => {
    expect(atBuilding(type, 'input_buffer', slot, [0])).toBe('input');
    expect(atBuilding(type, 'input_buffer', slot, [])).toBe('input');
    expect(atBuilding(type, 'input_buffer', slot, [1, 0])).toBe('input');
    expect(atBuilding(type, 'input_buffer', slot, [1])).toBe('none');
  });
  it('an output likewise', () => {
    expect(atBuilding('sphereFact', 'output_buffer', 0, [0])).toBe('output');
    expect(atBuilding('sphereFact', 'output_buffer', 0, [])).toBe('output');
    expect(atBuilding('sphereFact', 'output_buffer', 0, [1])).toBe('none');
  });

  it("a Mine's exit, but not a part of a Mine without one", () => {
    const mine = piece('mine-2', 'mine', 0, 0), seen = { ore: 0, none: 0 };
    for (const [q, r] of [[-1, 0], [0, -1], [1, -1], [0, 1], [-1, 1], [2, 0], [2, -1], [1, 1]] as const) {
      const b = piece('b', 'blank', q, r);
      for (let i = 0; i < 12; i++) {
        const n = adjAt(b.coord, 0, i, [mine]);
        if (!n) continue;
        const x = boardBelts([mine, b], [belt('x', 'b', i, (i + 6) % 12)]).all[0]!, end = x.prev.pos === i ? x.prev : x.next;
        const exit = pieceInfo('mine-2').ports.find(p => p.pos === n.pos)?.role === 'ore_output';
        expect(end.joins).toBe(exit ? 'ore' : 'none');
        seen[exit ? 'ore' : 'none']++;
      }
    }
    expect(seen.ore).toBeGreaterThan(5);
    expect(seen.none).toBeGreaterThan(3);
  });
});

describe('the pattern along a chain', () => {
  it('ends on a whole repeat at an input, and is left alone elsewhere', () => {
    const blank = piece('b', 'blank', 0, 0), plant = piece('f', 'powerPlant', 1, 0, 0, [0]), at = against(blank, plant, 0);
    const b = boardBelts([blank, plant], [belt('x', 'b', (at + 6) % 12, at)]).all[0]!;
    expect(b.chainLength).toBeCloseTo(b.s1 - b.s0, 6);
    expect((b.chainLength * fitted(b, 12)) % 12).toBeCloseTo(0, 6);
    expect(Math.abs(fitted(b, 12) - 1)).toBeLessThan(0.2);
    const loose = boardBelts([blank], [belt('x', 'b', (at + 6) % 12, at)]).all[0]!;
    expect(loose.chainLength).toBe(0);
    expect(fitted(loose, 12)).toBe(1);
  });
});
