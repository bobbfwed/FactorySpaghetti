// Belts on a piece with a building, in the 3D themes: under the ground from slot to slot
// (src/themes/lib/underground.ts), so that nothing of them ever is inside the building, while what
// lights them up, picks them and points at them stays on the ground.

import { describe, it, expect } from 'vitest';
import type { Belt, BoardPiece, GameState, PlayerId } from '../../engine/state';
import { TILE_TOP, beltCurve, modelToWorld, piecePlacement, sampleCurve } from '../../table/layout';
import { liftAtFraction } from '../../table/beltLift';
import { pointAlong } from '../../table/flowPath';
import { boardCandidates, targetAnchor } from '../../table/pick';
import { DesignBelts, solidPlaces } from '../../table/themed/solidPlaces';
import { groundPlan, ways as colonyWays } from '../colony/plan';
import { footprintOf, ways as frostWays } from '../frost/plan';
import { boardBelts, type BoardBelt } from '../lib/belts';
import { pieceInfo } from '../lib/pieceInfo';
import { within } from '../lib/solid';
import type { P2, PieceInfo, PieceKind, SolidDesign } from '../lib/types';
import { SINK, SLOT, SLOT_END, fromEdge, openSlots, outsideSlot, slotCorners, under } from '../lib/underground';

const KINDS = ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant'] as const satisfies readonly PieceKind[];
const THEMES = {
  colony: { size: { width: 9, height: 2 }, surface: 1.3, plan: (p: PieceInfo): readonly P2[] => groundPlan(p), ways: colonyWays },
  frost: { size: { width: 7.2, height: 1.3 }, surface: 1.4, plan: (p: PieceInfo): readonly P2[] => footprintOf(p.kind)!, ways: frostWays },
} as const;
const designOf = (t: { size: { width: number; height: number }; surface: number }): SolidDesign => ({ type: 'solid', underground: true, beltSize: t.size, beltSurface: t.surface, parts: { belt: () => null } }) as unknown as SolidDesign;
const piece = (type: BoardPiece['type'], rotation = 0, id = 'f'): BoardPiece => ({ id, type, coord: { q: 0, r: 0 }, rotation, claims: [], input: null, output: null });
const belt = (id: string, from: number, to: number, on = 'f'): Belt => ({ id, ownerId: 0 as PlayerId, pieceId: on, fromPoint: from, toPoint: to });
/** Every pair of points a belt may join on this kind. */
function pairs(kind: PieceKind): [number, number][] {
  const pts = pieceInfo(kind).ports.filter(p => p.role === 'belt').map(p => p.pos), out: [number, number][] = [];
  for (const a of pts) for (const b of pts) if (b > a && Math.min(b - a, 12 - (b - a)) > 2) out.push([a, b]);
  return out;
}
const steps = (b: BoardBelt): number[] => Array.from({ length: Math.ceil((b.s1 - b.s0) / 0.5) + 1 }, (_, i) => Math.min(b.s1, b.s0 + i * 0.5));

describe.each(Object.entries(THEMES))('belts under a building: %s', (_name, t) => {
  const design = designOf(t);
  it.each(KINDS)('%s: every belt is at full height and level at both edges, and under the ground before the building', (kind) => {
    const info = pieceInfo(kind), plan = t.plan(info);
    expect(pairs(kind).length).toBeGreaterThan(2);
    for (const [a, z] of pairs(kind)) {
      const b = boardBelts([piece(kind)], [belt('b', a, z)], undefined, design).all[0]!;
      for (const s of [b.s0, b.s0 + 1, b.s1 - 1, b.s1]) { expect(b.at(s).y).toBeCloseTo(TILE_TOP, 6); expect(b.at(s).slope).toBeCloseTo(0, 6); }
      expect(b.buried!.to - b.buried!.from, `${kind} ${a}-${z}`).toBeGreaterThan(8);
      for (const s of steps(b)) {
        const f = b.at(s), top = f.y + t.size.height, half = t.size.width / 2;
        const inside = [-half, 0, half].some(u => within(plan, { x: f.x - f.tz * u, z: f.z + f.tx * u }));
        // Nothing of the belt is in the building: under it the whole belt, not only its middle, is below the ground.
        if (inside) { expect(top, `${kind} ${a}-${z} at ${s}`).toBeLessThan(TILE_TOP); expect(fromEdge(b, s)).toBeGreaterThan(SLOT_END); }
        if (fromEdge(b, s) >= SLOT.lip) expect(top).toBeLessThan(TILE_TOP - 0.9);
        // As long as something of it stands above the ground, it is within its slot.
        const e = fromEdge(b, s);
        if (e > SLOT.flat && top > TILE_TOP) for (const u of [-half, half]) {
          const port = info.ports.find(q => q.pos === (s - b.s0 < b.s1 - s ? b.from : b.to))!;
          expect(outsideSlot(port, f.x - f.tz * u, f.z + f.tx * u), `${kind} ${a}-${z}`).toBeLessThan(0.2);
        }
      }
    }
  });

  it.each(KINDS)('%s: the slots keep clear of the building, of its inputs and output and of each other', (kind) => {
    const info = pieceInfo(kind), plan = t.plan(info), ports = info.ports.filter(p => p.role === 'belt');
    for (const q of ports) {
      for (const c of slotCorners(q)) expect(within(plan, c), `${kind} ${q.pos}`).toBe(false);
      for (const w of t.ways(info)) for (let s = 0; s < w.length - 3; s += 0.5) { const f = w.at(s); expect(outsideSlot(q, f.x, f.z), `${kind} ${q.pos}`).toBeGreaterThan(t.size.width / 2 - 1); }
      for (const o of ports) if (o !== q) for (const c of slotCorners(o)) expect(outsideSlot(q, c.x, c.z), `${kind} ${q.pos} ${o.pos}`).toBeGreaterThan(0.05);
    }
  });

  it('on a blank and on a Mine nothing is under the ground, and no slot is open', () => {
    const b = boardBelts([piece('blank')], [belt('b', 1, 6)], undefined, design).all[0]!;
    expect(b.buried).toBeNull();
    for (const s of steps(b)) { expect(b.at(s).y).toBe(TILE_TOP); expect(under(b, s)).toBe(0); }
    expect(openSlots(pieceInfo('blank'), [b])).toEqual([]);
    expect(openSlots(pieceInfo('plateFact'), [{ from: 3, to: 8 }]).map(q => q.pos)).toEqual([3, 8]);
  });

  it('belts that cross under the ground need no arch', () => {
    const all = boardBelts([piece('plateFact')], [belt('a', 3, 8), belt('b', 4, 11), belt('c', 2, 9), belt('d', 5, 10)], undefined, design).all;
    for (const b of all) for (const s of steps(b)) expect(b.at(s).y).toBeLessThanOrEqual(TILE_TOP + 1e-9);
  });

  const places = solidPlaces(design, new DesignBelts(design));
  const game = (type: BoardPiece['type'], rotation: number, belts: Belt[]): GameState => ({ board: [piece(type, rotation)], belts, players: [] }) as unknown as GameState;

  it('what follows a belt (glow, tip line, marks) lies on the ground above it, never under it', () => {
    for (const kind of KINDS) for (const [a, z] of pairs(kind)) for (const [from, to] of [[a, z], [z, a]] as const) {
      const g = game(kind, 0, [belt('b', from, to)]), lift = places.lifts(g).get('b')!;
      expect(TILE_TOP + places.beltTop + liftAtFraction(lift, 0.5)).toBeCloseTo(TILE_TOP, 6);
      for (let u = 0; u <= 1; u += 0.05) expect(places.beltTop + liftAtFraction(lift, u)).toBeGreaterThan(-1e-6);
      expect(liftAtFraction(lift, 0)).toBeGreaterThan(-places.beltTop);
      expect(liftAtFraction(places.planned(g, [{ pieceId: 'f', from, to }])[0]!, 0.5)).toBeCloseTo(-places.beltTop, 6);
      expect(targetAnchor(g, null as never, null as never, { kind: 'belt', beltId: 'b' }, places)!.y).toBeCloseTo(TILE_TOP, 6);
    }
  });

  it('a tap on its path on the ground means the belt, also from a slanted view', () => {
    for (let rotation = 0; rotation < 6; rotation++) {
      const g = game('sphereFact', rotation, [belt('b', 3, 9)]), p = g.board[0]!, line = sampleCurve(beltCurve(p, 3, 9), 20).pts;
      // The place the ray meets the ground, and where it is 1.5 mm higher (45 degrees, seen from the front).
      for (const q of [line[5]!, line[15]!]) expect(boardCandidates(g, q.x, q.z, { x: q.x, z: q.z + 1.5 }, undefined, undefined, 0, places).some(c => c.target.kind === 'belt' && c.score < 0.4)).toBe(true);
    }
  });

  it('material goes down with the belt, is out of sight under the building and comes up again', () => {
    for (const [a, z] of pairs('plateFact')) {
      const g = game('plateFact', 2, [belt('b', a, z)]), p = g.board[0]!, way = places.flow(g, sampleCurve(beltCurve(p, a, z), 12).pts), plan = t.plan(pieceInfo('plateFact')), pl = piecePlacement(p);
      const moments = Array.from({ length: 101 }, (_, i) => pointAlong(way, i / 100));
      expect(moments[0]!.under ?? 0).toBeLessThan(0.45);
      expect(moments[100]!.under ?? 0).toBeLessThan(0.45);
      const seen = plan.map(c => modelToWorld(pl, c.x, c.z));
      for (const m of moments) if (within(seen, m)) { expect(m.under).toBe(1); expect(m.lift).toBeLessThan(-SINK); }
      // Never jumping: down once, up once.
      const deep = moments.map(m => m.under ?? 0), turns = deep.slice(1).filter((d, i) => Math.abs(d - deep[i]!) > 0.35).length;
      expect(turns).toBe(0);
    }
  });
});
