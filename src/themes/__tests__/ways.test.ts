// The ways in and out of buildings and Mines (Stub.path, Track.points in src/themes/lib/pieceInfo.ts):
// they must go on across a tile's edge as one belt goes on into the next.

import { describe, it, expect } from 'vitest';
import { POINT_INSET } from '../../table/layout';
import { pieceInfo } from '../lib/pieceInfo';
import { PIECE_KINDS, type P2, type PieceInfo } from '../lib/types';

/** Points `step` mm apart along a way. */
export function along(path: readonly P2[], step = 0.25): P2[] {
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
