// Ore leaves a Mine along the curved way that the themes draw there, not straight across the ground.

import { describe, expect, it } from 'vitest';
import type { BoardPiece } from '../../engine/state';
import { kindOf, pieceInfo } from '../../themes/lib/pieceInfo';
import { bufferSlotWorld, modelToWorld, piecePlacement, pointNormal, pointWorld, positionsWithRole, type XZ } from '../layout';
import { PRINTED_PLACES } from '../places';
import { CHIT_PLACES, alongMineWay } from '../themed/stubPlaces';

const mine = (rotation: number, id = 'mine-1'): BoardPiece => ({ id, type: 'mine', coord: { q: 0, r: 0 }, rotation, claims: [], input: null, output: null }) as unknown as BoardPiece;
const toLine = (p: XZ, line: readonly XZ[]): number => Math.min(...line.slice(1).map((b, i) => {
  const a = line[i]!, dx = b.x - a.x, dz = b.z - a.z, l = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l));
  return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
}));

describe('a material leaving a Mine', () => {
  it.each(['mine-1', 'mine-2', 'mine-3'])('%s: keeps to the way of its exit, in every rotation, to a belt and to a building beside it', (id) => {
    for (let r = 0; r < 6; r++) {
      const m = mine(r, id), pl = piecePlacement(m), pit = bufferSlotWorld(m, 'output', 0);
      // By place, not by number: a turned Mine counts its exits in another order.
      const drawn = pieceInfo(kindOf(m)).tracks.map(t => t.points.map(p => modelToWorld(pl, p.x, p.z)));
      const exits = positionsWithRole(m, 'ore_output');
      expect(exits.length).toBe(drawn.length);
      for (const pos of exits) {
        const edge = pointWorld(m, pos, 0), n = pointNormal(m, pos);
        const track = drawn.find(d => Math.hypot(d[d.length - 1]!.x - edge.x, d[d.length - 1]!.z - edge.z) < 1e-6)!;
        expect(track).toBeDefined();
        const hole = { x: edge.x + n.x * 4.65, z: edge.z + n.z * 4.65 }, on = { x: edge.x + n.x * 20, z: edge.z + n.z * 20 };
        for (const next of [edge, hole]) {
          const way = alongMineWay({ board: [m] }, [pit, next, on]);
          expect(way.slice(0, 1).concat(way.slice(-2))).toEqual([pit, next, on]);
          expect(way.length).toBe(track.length + 3);
          for (const p of way.slice(1, -2)) expect(toLine(p, track)).toBeLessThan(1e-6);
          expect(Math.hypot(way[way.length - 3]!.x - edge.x, way[way.length - 3]!.z - edge.z)).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('any other way stays as it is, and the printed set keeps its straight rays', () => {
    const m = mine(0), pit = bufferSlotWorld(m, 'output', 0), way = [{ x: 300, z: 0 }, { x: 340, z: 10 }];
    expect(alongMineWay({ board: [m] }, way)).toBe(way);
    const ray = [pit, pointWorld(m, 3, 0)];
    expect(PRINTED_PLACES.flow({ board: [m], belts: [] }, ray)).toBe(ray);
    expect(CHIT_PLACES.flow({ board: [m], belts: [] }, ray).length).toBeGreaterThan(3);
  });
});
