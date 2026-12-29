// The Power Plant of the two 3D looks (Regolith Colony, Frost Moon) is a field of solar panels, not a
// building (src/themes/lib/solarField.ts). Its rows must leave free what the game needs: the places of
// the three Control Modules, the place of a meeple, the way in with the material and the Teleporter on
// it, the sign, the belt points at the edges, and the path of every belt that runs under the piece. And
// in Regolith Colony, where a Control Module's number stands on a large screen, no number may stand in
// front of the material on the way in.

import { describe, expect, it } from 'vitest';
import type { Belt, BoardPiece, PlayerId } from '../../engine/state';
import * as colony from '../colony/plan';
import { BAYS, TILT, seats, standing } from '../colony/seats';
import * as frost from '../frost/plan';
import { boardBelts, type BoardBelt } from '../lib/belts';
import { pieceInfo } from '../lib/pieceInfo';
import type { P2, PieceBelt, SolidDesign } from '../lib/types';
import { SLOT, fromEdge, slotCorners } from '../lib/underground';

const p = pieceInfo('powerPlant'), TOP = 3;
const piece: BoardPiece = { id: 'f', type: 'powerPlant', coord: { q: 0, r: 0 }, rotation: 0, claims: [], input: null, output: null };
const belt = (id: string, from: number, to: number): Belt => ({ id, ownerId: 0 as PlayerId, pieceId: 'f', fromPoint: from, toPoint: to });
/** Every pair of points a belt may join on a Power Plant. */
const PAIRS = ((): [number, number][] => {
  const pts = p.ports.filter(q => q.role === 'belt').map(q => q.pos), out: [number, number][] = [];
  for (const a of pts) for (const b of pts) if (b > a && Math.min(b - a, 12 - (b - a)) > 2) out.push([a, b]);
  return out;
})();
/** The area of the hexagon. */
const HEX = (3 * Math.sqrt(3) / 2) * 39.75 ** 2;

interface Rect { x0: number; x1: number; z0: number; z1: number }
/** How far a point is from a rectangle (0 inside). */
const from = (r: Rect, x: number, z: number): number => Math.hypot(Math.max(0, r.x0 - x, x - r.x1), Math.max(0, r.z0 - z, z - r.z1));
const area = (list: readonly Rect[]): number => list.reduce((s, r) => s + (r.x1 - r.x0) * (r.z1 - r.z0), 0);

interface Theme {
  readonly size: { width: number; height: number }; readonly surface: number;
  readonly field: { depth: number; unit: number; foot: number; rise: number };
  runs(belts: readonly Pick<PieceBelt, 'at' | 's0' | 's1'>[]): colony.SolarRun[];
  /** The middles of the three Control Modules' places and how far they reach; the meeple; the walls of what the way in ends in; the sign's outline; the way in. */
  readonly pods: readonly P2[]; readonly pod: number; readonly meeple: P2; readonly wall: readonly P2[]; readonly sign: readonly P2[]; readonly way: PieceBelt;
  /** How far a belt point's mark reaches in from the edge, and to each side. */
  readonly mark: readonly [number, number];
  /** Half the width of what shows of a belt's path on the ground. */
  readonly path: number;
}
const COLONY_MEEPLE: P2 = { x: 0, z: 19.6 }, S = colony.POWER_SIGN;
const THEMES: Record<string, Theme> = {
  'Regolith Colony': {
    size: { width: 9, height: 2 }, surface: 1.3, field: colony.FIELD, runs: belts => colony.solarRuns(p, belts, COLONY_MEEPLE),
    pods: BAYS['powerPlant']!.map(([x, z]) => ({ x, z })), pod: 4.2, meeple: COLONY_MEEPLE, wall: colony.groundPlan(p), way: colony.ways(p)[0]!,
    sign: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: S.x + i! * S.hx, z: S.z + j! * S.hz })), mark: [5.4, 3.9], path: 4.5,
  },
  'Frost Moon': {
    size: { width: 7.2, height: 1.3 }, surface: 1.4, field: frost.FIELD, runs: belts => frost.solarRuns(p, belts),
    pods: frost.PODS.at, pod: frost.PODS.r, meeple: p.meeple!, wall: frost.footprintOf('powerPlant')!, way: frost.ways(p)[0]!,
    sign: Array.from({ length: 6 }, (_, k) => ({ x: frost.POWER_SIGN.x + Math.cos((k * Math.PI) / 3) * 6.6, z: frost.POWER_SIGN.z + Math.sin((k * Math.PI) / 3) * 6.6 })), mark: [6.3, 2.8], path: 3.6,
  },
};

describe.each(Object.entries(THEMES))('the solar field of the Power Plant in %s', (_name, t) => {
  const design = { type: 'solid', underground: true, beltSize: t.size, beltSurface: t.surface, parts: { belt: () => null } } as unknown as SolidDesign;
  const under = (list: readonly (readonly [number, number])[]): readonly BoardBelt[] => boardBelts([piece], list.map(([a, b], i) => belt(`b${i}`, a, b)), undefined, design).all;
  const rects = (belts: readonly BoardBelt[] = []): Rect[] => t.runs(belts).map(r => ({ x0: r.x0, x1: r.x1, z0: r.z - t.field.depth / 2, z1: r.z + t.field.depth / 2 }));

  it('is what is seen of the piece: many panels in rows from one side of the piece to the other, over a fifth of its ground, and nothing of it higher than a conveyor and a half', () => {
    const rows = t.runs([]), panels = rows.reduce((n, r) => n + r.cells.length, 0);
    expect(new Set(rows.map(r => r.z)).size).toBeGreaterThanOrEqual(4);
    expect(panels).toBeGreaterThanOrEqual(24);
    expect(area(rects()) / HEX).toBeGreaterThan(0.2);
    expect(Math.max(...rows.map(r => r.x1)) - Math.min(...rows.map(r => r.x0))).toBeGreaterThan(58);
    // What is left of a building is far smaller than the field.
    expect(area(rects())).toBeGreaterThan(8 * (Math.max(...t.wall.map(q => q.x)) - Math.min(...t.wall.map(q => q.x))) * (Math.max(...t.wall.map(q => q.z)) - Math.min(...t.wall.map(q => q.z))));
    expect(t.field.foot + t.field.rise).toBeLessThan(3);
    // Whole panels where no belt is.
    for (const r of rows) for (const c of r.cells) expect([c.u0, c.u1, c.x1 - c.x0]).toEqual([0, 1, t.field.unit]);
  });

  it('leaves free the Control Modules, the meeple, the way in with its material and Teleporter, what the way ends in and the sign', () => {
    const stub = p.stubs[0]!;
    for (const r of rects()) {
      for (const q of t.pods) expect(from(r, q.x, q.z), 'a Control Module').toBeGreaterThan(t.pod + 0.5);
      expect(from(r, t.meeple.x, t.meeple.z), 'the meeple').toBeGreaterThan(6);
      // The conveyor is at most 9 mm wide, material on it 13 and a Teleporter 10.8: 1.5 mm beside the widest.
      for (let s = 0; s <= t.way.s1; s += 0.5) expect(from(r, t.way.at(s).x, t.way.at(s).z), 'the way in').toBeGreaterThan(6.5 + 1.5);
      expect(from(r, stub.material.x, stub.material.z), 'the material').toBeGreaterThan(8);
      for (const c of t.wall) expect(from(r, c.x, c.z), 'the end of the way in').toBeGreaterThan(1);
      for (const c of t.sign) expect(from(r, c.x, c.z), 'the sign').toBeGreaterThan(1.2);
    }
    // The way in comes straight to the middle of a wall.
    const end = t.way.at(t.way.s1), zs = t.wall.map(q => q.z), xs = t.wall.map(q => q.x);
    expect(end.z).toBeCloseTo((Math.min(...zs) + Math.max(...zs)) / 2, 3);
    expect(end.x).toBeGreaterThan(Math.min(...xs));
    expect(end.x).toBeLessThan(Math.max(...xs));
    expect(t.way.at(0).tz).toBeCloseTo(0, 6);
    expect(t.way.at(t.way.s1 - 1).tz).toBeCloseTo(0, 6);
  });

  it('the Control Modules, the meeple, the sign and the end of the way in stand clear of each other and of every slot a belt goes down into', () => {
    const disc = (m: P2, r: number): P2[] => Array.from({ length: 12 }, (_, k) => ({ x: m.x + Math.cos((k * Math.PI) / 6) * r, z: m.z + Math.sin((k * Math.PI) / 6) * r }));
    const things: [string, readonly P2[]][] = [...t.pods.map((q, i): [string, P2[]] => [`Control Module ${i + 1}`, disc(q, t.pod)]), ['the meeple', disc(t.meeple, 4.6)], ['the sign', t.sign], ['the end of the way in', t.wall]];
    const apart = (a: readonly P2[], b: readonly P2[]): number => Math.min(...a.flatMap(q => b.map((c, j) => { const d = b[(j + 1) % b.length]!, l2 = (d.x - c.x) ** 2 + (d.z - c.z) ** 2, u = Math.max(0, Math.min(1, ((q.x - c.x) * (d.x - c.x) + (q.z - c.z) * (d.z - c.z)) / l2)); return Math.hypot(q.x - c.x - (d.x - c.x) * u, q.z - c.z - (d.z - c.z) * u); })));
    things.forEach(([a, shape], i) => {
      things.forEach(([b, other], j) => { if (j > i) expect(Math.min(apart(shape, other), apart(other, shape)), `${a} and ${b}`).toBeGreaterThan(0.4); });
      for (const q of p.ports) if (q.role === 'belt') expect(Math.min(apart(shape, slotCorners(q)), apart(slotCorners(q), shape)), `${a} and the slot at ${q.pos}`).toBeGreaterThan(0.4);
    });
  });

  it('keeps clear of every belt point: the mark that shows where a belt can begin, and the slot a belt goes down into', () => {
    const [deep, wide] = t.mark;
    for (const r of rects()) for (const q of p.ports) {
      if (q.role !== 'belt') continue;
      for (const u of [-wide, 0, wide]) expect(from(r, q.x - q.nx * deep + q.nz * u, q.z - q.nz * deep - q.nx * u), `the belt point at ${q.pos}`).toBeGreaterThan(1.2);
    }
    for (const [a, b] of PAIRS) for (const r of rects(under([[a, b]]))) for (const pos of [a, b]) {
      for (const c of slotCorners(p.ports.find(q => q.pos === pos)!, 0.6)) expect(from(r, c.x, c.z), `the slot at ${pos}`).toBeGreaterThan(0.2);
    }
  });

  it('opens a lane for every belt under the piece, so that its path shows on the ground from slot to slot', () => {
    for (const [a, b] of PAIRS) {
      const [one] = under([[a, b]]), field = rects([one!]);
      for (let s = one!.s0; s <= one!.s1; s += 0.5) {
        const f = one!.at(s), half = fromEdge(one!, s) < SLOT.lip ? 5.6 : t.path;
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
        const near = Math.min(...hidden.map((a, j) => { const b = hidden[(j + 1) % 4]!, l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2, u = Math.max(0, Math.min(1, ((m.x - a.x) * (b.x - a.x) + (m.z - a.z) * (b.z - a.z)) / l2)); return Math.hypot(m.x - a.x - (b.x - a.x) * u, m.z - a.z - (b.z - a.z) * u); }));
        expect(near, `${filled} Control Modules, number ${i + 1}, side ${k}`).toBeGreaterThan(6.5);
      }
    }
  });
});
