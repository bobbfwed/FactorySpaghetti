// The Power Plant of Regolith Colony is a solar field, not a building. Its rows of panels must leave free
// what the game needs: the places of the three Control Modules, the place of a meeple, the way in with the
// material and the Teleporter on it, the sign, the belt points at the edges, and the path of every belt
// that runs under the piece. And no Control Module's number may stand in front of the material on the way in.

import { describe, expect, it } from 'vitest';
import type { Belt, BoardPiece, PlayerId } from '../../../engine/state';
import { boardBelts, type BoardBelt } from '../../lib/belts';
import { pieceInfo } from '../../lib/pieceInfo';
import type { P2, SolidDesign } from '../../lib/types';
import { SLOT, fromEdge, slotCorners } from '../../lib/underground';
import { FIELD, INVERTER, POWER_SIGN, groundPlan, solarRuns, ways } from '../plan';
import { BAYS, TILT, seats, standing } from '../seats';

const p = pieceInfo('powerPlant'), MEEPLE: P2 = { x: 0, z: 19.6 }, TOP = 3;
const design = { type: 'solid', underground: true, beltSize: { width: 9, height: 2 }, beltSurface: 1.3, parts: { belt: () => null } } as unknown as SolidDesign;
const piece: BoardPiece = { id: 'f', type: 'powerPlant', coord: { q: 0, r: 0 }, rotation: 0, claims: [], input: null, output: null };
const belt = (id: string, from: number, to: number): Belt => ({ id, ownerId: 0 as PlayerId, pieceId: 'f', fromPoint: from, toPoint: to });
const under = (list: readonly (readonly [number, number])[]): readonly BoardBelt[] => boardBelts([piece], list.map(([a, b], i) => belt(`b${i}`, a, b)), undefined, design).all;
/** Every pair of points a belt may join on a Power Plant. */
const PAIRS = ((): [number, number][] => {
  const pts = p.ports.filter(q => q.role === 'belt').map(q => q.pos), out: [number, number][] = [];
  for (const a of pts) for (const b of pts) if (b > a && Math.min(b - a, 12 - (b - a)) > 2) out.push([a, b]);
  return out;
})();

interface Rect { x0: number; x1: number; z0: number; z1: number }
const rects = (belts: readonly BoardBelt[] = []): Rect[] => solarRuns(p, belts, MEEPLE).map(r => ({ x0: r.x0, x1: r.x1, z0: r.z - FIELD.depth / 2, z1: r.z + FIELD.depth / 2 }));
/** How far a point is from a rectangle (0 inside). */
const from = (r: Rect, x: number, z: number): number => Math.hypot(Math.max(0, r.x0 - x, x - r.x1), Math.max(0, r.z0 - z, z - r.z1));
const area = (list: readonly Rect[]): number => list.reduce((s, r) => s + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
/** The area of the hexagon. */
const HEX = (3 * Math.sqrt(3) / 2) * 39.75 ** 2;

describe('the solar field of Regolith Colony\'s Power Plant', () => {
  it('is what is seen of the piece: many panels in rows from one side of the piece to the other, over a fifth of its ground, and nothing of it higher than a conveyor and a half', () => {
    const rows = solarRuns(p, [], MEEPLE), panels = rows.reduce((n, r) => n + r.cells.length, 0);
    expect(new Set(rows.map(r => r.z)).size).toBeGreaterThanOrEqual(4);
    expect(panels).toBeGreaterThanOrEqual(24);
    expect(area(rects()) / HEX).toBeGreaterThan(0.2);
    expect(Math.max(...rows.map(r => r.x1)) - Math.min(...rows.map(r => r.x0))).toBeGreaterThan(58);
    // The building that stood here was a drum 23.6 mm across: the field is far larger than the inverter that is left.
    expect(area(rects())).toBeGreaterThan(8 * 4 * INVERTER.hx * INVERTER.hz);
    expect(FIELD.foot + FIELD.rise).toBeLessThan(3);
    // Whole panels where no belt is: each a full picture of cells.
    for (const r of rows) for (const c of r.cells) expect([c.u0, c.u1, c.x1 - c.x0]).toEqual([0, 1, FIELD.unit]);
  });

  it('leaves free the Control Modules, the meeple, the way in with its material and Teleporter, the inverter and the sign', () => {
    const way = ways(p)[0]!, stub = p.stubs[0]!;
    for (const r of rects()) {
      for (const [x, z] of BAYS['powerPlant']!) expect(from(r, x, z), 'a pod').toBeGreaterThan(4.2 + 0.5);
      expect(from(r, MEEPLE.x, MEEPLE.z), 'the meeple').toBeGreaterThan(6);
      // The conveyor is 9 mm wide, material on it 13 and a Teleporter 10.8: 2 mm beside the widest.
      for (let s = 0; s <= way.s1; s += 0.5) expect(from(r, way.at(s).x, way.at(s).z), 'the way in').toBeGreaterThan(6.5 + 1.5);
      expect(from(r, stub.material.x, stub.material.z), 'the material').toBeGreaterThan(8);
      for (const c of groundPlan(p)) expect(from(r, c.x, c.z), 'the inverter').toBeGreaterThan(1);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) expect(from(r, POWER_SIGN.x + sx * POWER_SIGN.hx, POWER_SIGN.z + sz * POWER_SIGN.hz), 'the sign').toBeGreaterThan(1.5);
    }
    // The way in comes straight to the middle of the inverter's west wall.
    expect(way.at(way.s1).z).toBeCloseTo(INVERTER.z, 3);
    expect(Math.abs(way.at(way.s1).x - INVERTER.x)).toBeLessThan(INVERTER.hx);
  });

  it('keeps clear of every belt point: the socket that shows where a belt can begin, and the slot a belt goes down into', () => {
    for (const r of rects()) for (const q of p.ports) {
      if (q.role !== 'belt') continue;
      // The socket is a plate that reaches 5.4 mm in from the edge and 3.9 mm to each side.
      for (const u of [-3.9, 0, 3.9]) expect(from(r, q.x - q.nx * 5.4 + q.nz * u, q.z - q.nz * 5.4 - q.nx * u), `the socket at ${q.pos}`).toBeGreaterThan(1.2);
    }
    for (const [a, b] of PAIRS) for (const r of rects(under([[a, b]]))) for (const pos of [a, b]) {
      for (const c of slotCorners(p.ports.find(q => q.pos === pos)!, 0.6)) expect(from(r, c.x, c.z), `the slot at ${pos}`).toBeGreaterThan(0.2);
    }
  });

  it('opens a lane for every belt under the piece, so that its path shows on the ground from slot to slot', () => {
    for (const [a, b] of PAIRS) {
      const [one] = under([[a, b]]), field = rects([one!]);
      for (let s = one!.s0; s <= one!.s1; s += 0.5) {
        const f = one!.at(s), half = fromEdge(one!, s) < SLOT.lip ? 5.6 : 4.5;
        for (const r of field) expect(from(r, f.x, f.z), `belt ${a}-${b} at ${s.toFixed(1)}`).toBeGreaterThan(half + 0.4);
      }
      // Only what is in the way goes: even the belt that runs the whole length of the field leaves a third of it.
      expect(area(field), `belt ${a}-${b}`).toBeGreaterThan(0.33 * area(rects()));
      // A belt between two points of the yard's side leaves the field whole.
      if (a >= 8) expect(area(field)).toBe(area(rects()));
    }
    // With four belts under it, the most there can be, panels still stand.
    const most = rects(under([[2, 10], [5, 9], [3, 8], [4, 11]]));
    expect(most.length).toBeGreaterThan(0);
    expect(area(most)).toBeGreaterThan(0.08 * area(rects()));
  });

  it('gives the same field for the same belts, whichever way they run and in whatever order they were laid', () => {
    const key = (list: readonly Rect[]): string => list.map(r => `${r.x0.toFixed(2)},${r.x1.toFixed(2)},${r.z0.toFixed(2)}`).sort().join(' ');
    expect(key(rects(under([[3, 8], [4, 11]])))).toBe(key(rects(under([[11, 4], [8, 3]]))));
  });
});

describe('the Control Modules of Regolith Colony\'s Power Plant', () => {
  /** Height angle of the view. */
  const EL = Math.PI / 4;
  /** The four corners of a seat's screen as it faces a viewer at `az`: [x, y, z]. */
  function screen(filled: number, i: number, az: number): [number, number, number][] {
    const s = seats(p, filled)[i]!, { pivot } = standing(s.screen, true), w = s.screen.size;
    // Towards the viewer, and to the viewer's right.
    const vx = Math.sin(az), vz = Math.cos(az), ux = Math.cos(az), uz = -Math.sin(az);
    const cx = s.x + s.screen.arm[0], cz = s.z + s.screen.arm[2], cy = s.y + pivot - 0.5;
    return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([side, near]) => {
      // Its near edge is low, its far edge high: it leans back by TILT.
      const out = 0.3 + near! * (w / 2) * Math.cos(TILT), up = (1 - near!) * (w / 2) * Math.sin(TILT);
      return [cx + ux * side! * (w / 2) + vx * out, cy + up, cz + uz * side! * (w / 2) + vz * out];
    });
  }

  it('stand on low pods: just high enough to hold a cartridge, and lower than the roofs of the other buildings', () => {
    for (const [, , y] of BAYS['powerPlant']!) { expect(y).toBeGreaterThanOrEqual(TOP + 5); expect(y).toBeLessThan(10); }
  });

  it('no number stands in front of the material on the way in, from any of the table\'s twelve sides', () => {
    const m = p.stubs[0]!.material;
    for (const filled of [1, 2, 3]) for (let i = 0; i < filled; i++) for (let k = 0; k < 12; k++) {
      const az = (k * Math.PI) / 6;
      // What the screen hides at the height of the material's foot and of its top: the screen moved away from the viewer by its height over that.
      for (const h of [TOP + 1.3, TOP + 1.3 + 3.6]) {
        const hidden = screen(filled, i, az).map(([x, y, z]) => ({ x: x - Math.sin(az) * (y - h) / Math.tan(EL), z: z - Math.cos(az) * (y - h) / Math.tan(EL) }));
        const near = Math.min(...hidden.map((a, j) => { const b = hidden[(j + 1) % 4]!, l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2, t = Math.max(0, Math.min(1, ((m.x - a.x) * (b.x - a.x) + (m.z - a.z) * (b.z - a.z)) / l2)); return Math.hypot(m.x - a.x - (b.x - a.x) * t, m.z - a.z - (b.z - a.z) * t); }));
        expect(near, `${filled} Control Modules, number ${i + 1}, side ${k}`).toBeGreaterThan(6.5);
      }
    }
  });
});
