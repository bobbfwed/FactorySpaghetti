// Where a Teleporter stands on an input or output in the 3D themes: across the building's own conveyor,
// far enough in that bare ground shows between it and the tile's edge, with enough of the conveyor left
// between its portal and the building, clear of the building with its Control Modules, of the meeple, of the
// slots belts go down into, of other Teleporters and of material. (The recipe signs are laid out with the
// drawing code, which needs a browser: they are looked at in pictures.)

import { describe, it, expect } from 'vitest';
import type { BoardPiece } from '../../engine/state';
import { bufferSlotWorld, piecePlacement, worldToModel } from '../../table/layout';
import { stubPlaces } from '../../table/themed/stubPlaces';
import { VIEW_ELEVATION } from '../../table/layout';
import { FIELD, GATE as COLONY, groundPlan, insetOf as colonyInset, solarRuns, teleporterSpot as colonySpot, ways as colonyWays } from '../colony/plan';
import { BAYS } from '../colony/seats';
import { GATE as FROST, PODS, footprintOf, insetOf as frostInset, teleporterSpot as frostSpot, ways as frostWays } from '../frost/plan';
import { edgeFrame } from '../lib/noise';
import { pieceInfo } from '../lib/pieceInfo';
import { within } from '../lib/solid';
import type { P2, PieceInfo, Stub } from '../lib/types';
import { slotCorners } from '../lib/underground';

/** `pods`: where Control Modules stand that are not on the building itself (a Power Plant's, in its solar field), each as a disc. */
const THEMES = {
  colony: { gate: COLONY, inset: colonyInset, spot: colonySpot, ways: colonyWays, plan: (p: PieceInfo): readonly P2[] => groundPlan(p), pods: (p: PieceInfo): P2[][] => (p.kind === 'powerPlant' ? BAYS[p.kind]!.map(([x, z]) => round({ x, z }, 4.3)) : []) },
  frost: { gate: FROST, inset: frostInset, spot: frostSpot, ways: frostWays, plan: (p: PieceInfo): readonly P2[] => footprintOf(p.kind)!, pods: (p: PieceInfo): P2[][] => (p.kind === 'powerPlant' ? PODS.at.map(q => round(q, PODS.r)) : []) },
};
const KINDS = ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant'] as const;
const INPUTS = { plateFact: 1, sphereFact: 2, tesseractFact: 3, powerPlant: 1 };
const full = (type: typeof KINDS[number], rotation: number): BoardPiece => ({
  id: 'p', type, coord: { q: 0, r: 0 }, rotation, claims: [],
  input: { slots: Array.from({ length: INPUTS[type] }, () => 'ore'), teleporters: Array.from({ length: INPUTS[type] }, () => 0) },
  output: type === 'powerPlant' ? null : { slots: ['plate'], teleporters: [0] },
}) as unknown as BoardPiece;

/** How far two convex shapes are apart (mm; below 0: they overlap by so much). */
function gap(a: readonly P2[], b: readonly P2[]): number {
  let most = -Infinity;
  for (const poly of [a, b]) poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length]!, l = Math.hypot(q.x - p.x, q.z - p.z), nx = (q.z - p.z) / l, nz = -(q.x - p.x) / l;
    const on = (s: readonly P2[]): [number, number] => { const v = s.map(o => o.x * nx + o.z * nz); return [Math.min(...v), Math.max(...v)]; };
    const [a0, a1] = on(a), [b0, b1] = on(b);
    most = Math.max(most, a0 - b1, b0 - a1);
  });
  return most;
}

const round = (m: P2, r: number): P2[] => Array.from({ length: 8 }, (_, k) => ({ x: m.x + Math.cos((k * Math.PI) / 4) * r, z: m.z + Math.sin((k * Math.PI) / 4) * r }));

describe.each(Object.entries(THEMES))('a Teleporter in %s', (_, t) => {
  const { gate } = t;
  /** Its foot on the ground. */
  const foot = (p: PieceInfo, s: Stub): P2[] => {
    const o = t.spot(p, s), c = Math.cos(o.yaw), n = Math.sin(o.yaw);
    return [[-gate.back, -gate.half], [gate.front, -gate.half], [gate.front, gate.half], [-gate.back, gate.half]].map(([x, z]) => ({ x: o.x + x! * c + z! * n, z: o.z - x! * n + z! * c }));
  };

  it.each(KINDS)('%s: bare ground to the edge, conveyor to the building; clear of the building, the meeple, the slots and the other Teleporters', (kind) => {
    const p = pieceInfo(kind), feet = p.stubs.map(s => foot(p, s)), wall = t.plan(p);
    p.stubs.forEach((s, i) => {
      const what = `${kind} ${s.kind} ${s.slot}`, way = t.ways(p)[i]!, at = t.spot(p, s);
      expect(Math.min(...feet[i]!.map(q => edgeFrame(p, q.x, q.z).d)), `${what}: gap to the edge`).toBeGreaterThan(3.7);
      // It looks along the way, towards the building.
      const f = way.at(t.inset(p));
      expect(Math.cos(at.yaw) * f.tx - Math.sin(at.yaw) * f.tz).toBeCloseTo(1, 6);
      let meet = 0;
      while (!within(wall, { x: way.at(meet).x, z: way.at(meet).z })) meet += 0.1;
      expect(meet - t.inset(p) - gate.portal, `${what}: conveyor left`).toBeGreaterThan(5);
      // Every Control Module stands on the building, so within its walls, or on a pod of its own.
      expect(gap(feet[i]!, wall), `${what} and the building`).toBeGreaterThan(0);
      for (const pod of t.pods(p)) expect(gap(feet[i]!, pod), `${what} and a Control Module's pod`).toBeGreaterThan(0);
      for (const m of [p.meeple!, { x: 0, z: 19.6 }]) expect(gap(feet[i]!, round(m, 5)), `${what} and the meeple`).toBeGreaterThan(0);
      feet.forEach((o, j) => { if (j > i) expect(gap(feet[i]!, o), `${what} and stub ${j}`).toBeGreaterThan(0); });
      for (const q of p.ports) if (q.role === 'belt') expect(gap(feet[i]!, slotCorners(q)), `${what} and the slot at ${q.pos}`).toBeGreaterThan(0);
    });
  });

  it('material lies beside it, clear of every Teleporter, and comes out of its portal over the conveyor, at every turn', () => {
    const places = stubPlaces(3, t.spot);
    for (const kind of KINDS) for (let rotation = 0; rotation < 6; rotation++) {
      const piece = full(kind, rotation), p = pieceInfo(kind), pl = piecePlacement(piece);
      p.stubs.forEach((s, i) => {
        const w = bufferSlotWorld(piece, s.kind, s.slot), around = round(worldToModel(pl, w.x, w.z), 4.3);
        for (const o of p.stubs) expect(gap(foot(p, o), around), `${kind} material of ${s.kind} ${s.slot}, ${o.kind} ${o.slot}`).toBeGreaterThan(0);
        const tele = places.teleporter(piece, s.kind, s.slot), out = places.portal(piece, s.kind, s.slot), q = worldToModel(pl, out.x, out.z), f = t.ways(p)[i]!.at(t.inset(p) + gate.portal);
        expect(Math.hypot(tele.x - out.x, tele.z - out.z)).toBeCloseTo(gate.portal, 6);
        expect(Math.hypot(q.x - f.x, q.z - f.z)).toBeLessThan(0.3);
      });
    }
  });
});

it("no solar panel of Regolith Colony's Power Plant is in front of the Teleporter on its input, of the conveyor behind it or of the material on it, at any turn", () => {
  const p = pieceInfo('powerPlant'), s = p.stubs[0]!, way = colonyWays(p)[0]!, spot = colonySpot(p, s), c = Math.cos(spot.yaw), n = Math.sin(spot.yaw);
  let wall = 0;
  while (!within(groundPlan(p), { x: way.at(wall).x, z: way.at(wall).z })) wall += 0.1;
  const box = (x0: number, x1: number, half: number): P2[] => [[x0, -half], [x1, -half], [x1, half], [x0, half]].map(([x, z]) => ({ x: spot.x + x! * c + z! * n, z: spot.z - x! * n + z! * c }));
  const strip = (a: number, b: number): P2[] => [a, b].flatMap((e, i) => { const f = way.at(e); return [-4.5, 4.5].map(u => ({ x: f.x - f.tz * u * (i ? -1 : 1), z: f.z + f.tx * u * (i ? -1 : 1) })); });
  // What is seen, at the heights where it is lowest: the Teleporter's foot, the conveyor from the tile's edge to the wall, the material lying on it.
  const seen: [P2[], number][] = [[box(-COLONY.back, COLONY.front, COLONY.half), 3], [strip(0, wall), 3 + 1.3], [round(s.material, 6.5), 3 + 1.3]];
  // The whole field, as it stands with no belt under the piece: every row at the height of its back edge.
  const rows = solarRuns(p, [], { x: 0, z: 19.6 }), top = 3 + FIELD.foot + FIELD.rise;
  expect(rows.length).toBeGreaterThan(3);
  for (let turn = 0; turn < 6; turn++) {
    // Away from the viewer, as seen from the piece: what is `up` higher hides what lies this much further back.
    const a = -Math.PI / 2 + (turn * Math.PI) / 3, back = 1 / Math.tan(VIEW_ELEVATION);
    for (const r of rows) for (const [what, h] of seen) {
      const d = (top - h) * back, row = [[r.x0, r.z - FIELD.depth / 2], [r.x1, r.z - FIELD.depth / 2], [r.x1, r.z + FIELD.depth / 2], [r.x0, r.z + FIELD.depth / 2]].map(([x, z]) => ({ x: x! + Math.cos(a) * d, z: z! + Math.sin(a) * d }));
      expect(gap(row, what), `turn ${turn}, row at ${r.z} from ${r.x0}`).toBeGreaterThan(0);
    }
  }
});
