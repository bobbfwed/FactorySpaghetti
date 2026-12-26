// The ways in and out of buildings and Mines (Stub.path, Track.points in src/themes/lib/pieceInfo.ts):
// they must go on across a tile's edge as one belt goes on into the next.

import { describe, it, expect } from 'vitest';
import type { Belt, BoardPiece } from '../../engine/state';
import { POINT_INSET, modelToWorld, piecePlacement } from '../../table/layout';
import { CHIT_PLACES } from '../../table/themed/stubPlaces';
import { groundPlan, overWays, ways as colonyWays } from '../colony/plan';
import { footprintOf, ways as frostWays } from '../frost/plan';
import { boardBelts, type BoardBelt } from '../lib/belts';
import { pieceInfo } from '../lib/pieceInfo';
import { within } from '../lib/solid';
import { PIECE_KINDS, type P2, type PieceInfo, type SolidDesign } from '../lib/types';

/** Points `step` mm apart along a way. */
function along(path: readonly P2[], step = 0.25): P2[] {
  const out: P2[] = [path[0]!];
  let left = step;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!, l = Math.hypot(b.x - a.x, b.z - a.z);
    let s = left;
    for (; s <= l; s += step) out.push({ x: a.x + ((b.x - a.x) * s) / l, z: a.z + ((b.z - a.z) * s) / l });
    left = s - l;
  }
  return out;
}
/** The tightest bend of a way: the radius of the circle through points 2 mm apart. */
function tightest(path: readonly P2[]): number {
  const p = along(path);
  let r = Infinity;
  for (let i = 8; i + 8 < p.length; i++) {
    const a = p[i - 8]!, b = p[i]!, c = p[i + 8]!, cross = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    const d = Math.hypot(b.x - a.x, b.z - a.z) * Math.hypot(c.x - b.x, c.z - b.z) * Math.hypot(c.x - a.x, c.z - a.z);
    if (cross > 1e-6) r = Math.min(r, d / (2 * cross));
  }
  return r;
}
/** Every way of a piece, walked from the tile's edge inwards. */
const waysOf = (p: PieceInfo): { name: string; pos: number; path: readonly P2[] }[] => [
  ...p.stubs.map(s => ({ name: `${p.kind} ${s.kind} ${s.slot}`, pos: s.pos, path: s.path })),
  ...p.tracks.map(t => ({ name: `${p.kind} exit ${t.pos}`, pos: t.pos, path: [...t.points].reverse() })),
];
const all = PIECE_KINDS.map(k => pieceInfo(k));

describe('ways in and out', () => {
  it('there is one for every input, output and exit', () => {
    for (const p of all) expect(waysOf(p).map(w => w.pos).sort((a, b) => a - b), p.kind).toEqual(p.ports.filter(o => o.role !== 'belt' && o.role !== 'disabled').map(o => o.pos).sort((a, b) => a - b));
  });

  it('each starts exactly at its connection point, square to the edge, and is straight as far as a belt is', () => {
    for (const p of all) for (const w of waysOf(p)) {
      const q = p.ports.find(o => o.pos === w.pos)!;
      expect(Math.hypot(w.path[0]!.x - q.x, w.path[0]!.z - q.z), w.name).toBeLessThan(1e-6);
      for (const a of along(w.path).slice(0, Math.floor(POINT_INSET / 0.25))) {
        const dx = a.x - q.x, dz = a.z - q.z;
        // Along the edge: nothing; inwards only.
        expect(Math.abs(dx * -q.nz + dz * q.nx), w.name).toBeLessThan(0.02);
        expect(dx * q.nx + dz * q.nz, w.name).toBeLessThanOrEqual(1e-6);
      }
    }
  });

  it('bends gently: no kink, no bend tighter than about 6 mm', () => {
    for (const p of all) for (const w of waysOf(p)) expect(tightest(w.path), w.name).toBeGreaterThan(5.6);
  });

  it('ways of one piece keep apart near the edge', () => {
    for (const p of all) {
      const list = waysOf(p).map(w => ({ ...w, near: along(w.path).slice(0, 36) })); // the first 9 mm
      list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
        const d = Math.min(...a.near.map(m => Math.min(...b.near.map(n => Math.hypot(m.x - n.x, m.z - n.z)))));
        expect(d, `${a.name} and ${b.name}`).toBeGreaterThan(9);
      }));
    }
  });

  it("Mine 1's long ways keep clear of the places where a worker is set down", () => {
    const p = pieceInfo('mine-1');
    for (const t of p.tracks) for (const q of along(t.points)) for (const s of p.mineSlots) expect(Math.hypot(q.x - s.x, q.z - s.z), `exit ${t.pos}`).toBeGreaterThan(14.4);
  });

  it('material and Teleporter stand on the way, the Teleporter square to the edge and facing in', () => {
    for (const p of all) for (const s of p.stubs) {
      const q = p.ports.find(o => o.pos === s.pos)!, line = along(s.path);
      for (const at of [s.material, s.teleporter]) expect(Math.min(...line.map(o => Math.hypot(o.x - at.x, o.z - at.z))), `${p.kind} ${s.kind} ${s.slot}`).toBeLessThan(0.3);
      expect(Math.cos(s.teleporter.yaw) * -q.nx + -Math.sin(s.teleporter.yaw) * -q.nz).toBeCloseTo(1, 6);
    }
  });
});

describe('the ways to the walls of the 3D themes', () => {
  const themes = { colony: { ways: colonyWays, plan: (p: PieceInfo) => groundPlan(p) }, frost: { ways: frostWays, plan: (p: PieceInfo) => footprintOf(p.kind)! } };
  const buildings = all.filter(p => p.stubs.length > 0);
  for (const [name, t] of Object.entries(themes)) {
    /** Where a way crosses the wall: the place, the way's direction there, and how square it is to the wall (1: quite). */
    const doors = (p: PieceInfo): { x: number; z: number; square: number }[] => t.ways(p).map((w) => {
      const plan = t.plan(p);
      let s = 0;
      while (s < w.length && !within(plan, w.at(s))) s += 0.05;
      const f = w.at(s);
      let best = Infinity, square = 0;
      plan.forEach((a, i) => {
        const b = plan[(i + 1) % plan.length]!, l = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / l, uz = (b.z - a.z) / l, u = Math.min(l, Math.max(0, (f.x - a.x) * ux + (f.z - a.z) * uz));
        const d = Math.hypot(f.x - a.x - ux * u, f.z - a.z - uz * u);
        if (d < best) { best = d; square = Math.abs(f.tx * uz - f.tz * ux); }
      });
      return { x: f.x, z: f.z, square };
    });

    it(`${name}: they begin as the shared ones do and bend gently`, () => {
      for (const p of buildings) t.ways(p).forEach((w, i) => {
        const q = p.ports.find(o => o.pos === p.stubs[i]!.pos)!, label = `${p.kind} ${p.stubs[i]!.kind} ${p.stubs[i]!.slot}`, a = w.at(0), b = w.at(POINT_INSET - 0.9);
        expect(Math.hypot(a.x - q.x, a.z - q.z), label).toBeLessThan(1e-6);
        for (const f of [a, b]) expect(-f.tx * q.nx - f.tz * q.nz, label).toBeCloseTo(1, 3);
        expect(tightest(Array.from({ length: Math.floor(w.length) }, (_, k) => w.at(k))), label).toBeGreaterThan(9);
      });
    });
    it(`${name}: they come in square to the wall, each at a door of its own`, () => {
      for (const p of buildings) {
        const list = doors(p);
        list.forEach((d, i) => { expect(d.square, `${p.kind} way ${i}`).toBeGreaterThan(Math.cos((9 * Math.PI) / 180)); });
        list.forEach((a, i) => list.slice(i + 1).forEach((b) => { expect(Math.hypot(a.x - b.x, a.z - b.z), p.kind).toBeGreaterThan(8.2); }));
      }
    });
  }
});

describe('belts that cross an input or output of the building they lie by', () => {
  const lone = (from: number, to: number): BoardBelt => {
    const p = { id: 'f', type: 'plateFact', coord: { q: 0, r: 0 }, rotation: 0, claims: [], input: null, output: null } as unknown as BoardPiece;
    const design = { beltSize: { width: 9, height: 2 }, beltLift: overWays, parts: { belt: () => null } } as unknown as SolidDesign;
    return boardBelts([p], [{ id: 'b', ownerId: 0, pieceId: 'f', fromPoint: from, toPoint: to }] as unknown as Belt[], undefined, design).all[0]!;
  };
  it('Regolith Colony: go over it, and still lie flat at the edge', () => {
    const f = pieceInfo('plateFact'), plan = groundPlan(f), b = lone(3, 8);
    let met = 0;
    for (let s = 8; s <= b.length - 8; s += 0.5) {
      const at = b.at(s), near = Math.min(...colonyWays(f).flatMap(w => Array.from({ length: Math.floor(w.length) }, (_, i) => w.at(i))).filter(q => !within(plan, q)).map(q => Math.hypot(q.x - at.x, q.z - at.z)));
      if (near < 8) { met++; expect(at.y).toBeGreaterThan(5.1); }
    }
    expect(met).toBeGreaterThan(5);
    for (const s of [b.s0, 0, b.length, b.s1]) expect(b.at(s).y).toBeCloseTo(3, 6);
  });
  it('and stay down where nothing is in the way', () => { expect(Math.max(...lone(2, 5).lift)).toBe(0); });
});

describe('Teleporters on the ways of a theme', () => {
  const board = (type: BoardPiece['type'], rotation: number, n: number): BoardPiece => ({ id: 'p', type, coord: { q: 2, r: -1 }, rotation, claims: [], input: { slots: Array.from({ length: n }, () => 'plate'), teleporters: Array.from({ length: n }, () => 0) }, output: { slots: ['plate'], teleporters: [0] } }) as unknown as BoardPiece;
  it('stand on the straight part, portal inwards, clear of all material beside them and of each other, at every turn', () => {
    for (const [type, n] of [['plateFact', 1], ['sphereFact', 2], ['tesseractFact', 3]] as const) for (let rotation = 0; rotation < 6; rotation++) {
      const p = board(type, rotation, n), info = pieceInfo(type), spots = [...Array.from({ length: n }, (_, i) => ['input', i] as const), ['output', 0] as const];
      const at = spots.map(([b, i]) => ({ t: CHIT_PLACES.teleporter(p, b, i), portal: CHIT_PLACES.portal(p, b, i), m: CHIT_PLACES.material(p, b, i), stub: info.stubs.find(s => s.kind === b && s.slot === i)! }));
      for (const a of at) {
        const q = info.ports.find(o => o.pos === a.stub.pos)!, w = modelToWorld(piecePlacement(p), q.x, q.z);
        // From the middle of its foot to the connection point: straight out, 6 mm.
        expect(Math.hypot(a.t.x - w.x, a.t.z - w.z)).toBeCloseTo(6.025, 3);
        expect(Math.hypot(a.portal.x - w.x, a.portal.z - w.z)).toBeCloseTo(11.65, 3);
        for (const b of at) {
          // A Teleporter reaches 6.9 mm at most from its middle, material (0.8 of 12 to 16 mm across) 6.
          expect(Math.hypot(a.t.x - b.m.x, a.t.z - b.m.z), `${type} material`).toBeGreaterThan(9.5);
          if (a !== b) expect(Math.hypot(a.t.x - b.t.x, a.t.z - b.t.z), type).toBeGreaterThan(12.4);
        }
      }
    }
  });
});
