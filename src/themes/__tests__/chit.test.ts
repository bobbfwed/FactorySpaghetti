// The chit-board piece of the flat themes (src/themes/lib/face.ts): its belt holes are where the
// engine lets a belt end, and they have the size, shape, place and direction of the holes of the
// printed board (public/models), so the belts' pegs fit a real board made from these files.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PIECE_TEMPLATES } from '../../engine/config';
import { parseGlb } from '../../table/glb';
import { modelFor, piecePlacement, pointWorld, worldToModel } from '../../table/layout';
import { CHIT, HOLE, chitBody, chitHoles, dieLineSvg, extent } from '../lib/face';
import { holeOutline } from '../lib/flat';
import { localPiece, pieceInfo } from '../lib/pieceInfo';
import { PIECE_KINDS, type PieceKind } from '../lib/types';

const MODELS_DIR = join(__dirname, '..', '..', '..', 'public', 'models');

/** Engine positions where a belt may end on this kind of piece. */
function beltPositions(kind: PieceKind): number[] {
  const t = PIECE_TEMPLATES[kind.startsWith('mine') ? 'mine' : kind as keyof typeof PIECE_TEMPLATES];
  return t.points.filter(p => p.enabled && p.role === 'belt').map(p => p.position).sort((a, b) => a - b);
}

/** The closed outlines of the holes in the top face (y = 3) of a printed model: points in the model frame. */
function printedHoles(kind: PieceKind): { x: number; z: number }[][] {
  const parts = parseGlb(new Uint8Array(readFileSync(join(MODELS_DIR, `${modelFor(localPiece(kind))}.glb`))));
  const key = (x: number, z: number): string => `${Math.round(x * 200)},${Math.round(z * 200)}`;
  const edges = new Map<string, { n: number; a: [number, number]; b: [number, number] }>();
  for (const p of parts) {
    const count = p.indices ? p.indices.length : p.positions.length / 3, at = (i: number): number => (p.indices ? p.indices[i]! : i) * 3;
    for (let i = 0; i < count; i += 3) {
      const v = [at(i), at(i + 1), at(i + 2)].map(o => [p.positions[o]!, p.positions[o + 1]!, p.positions[o + 2]!] as const);
      if (!v.every(q => Math.abs(q[1] - 3) < 0.02)) continue;
      for (let k = 0; k < 3; k++) {
        const a = v[k]!, b = v[(k + 1) % 3]!, ka = key(a[0], a[2]), kb = key(b[0], b[2]);
        if (ka === kb) continue;
        const e = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`, old = edges.get(e);
        if (old) old.n++; else edges.set(e, { n: 1, a: [a[0], a[2]], b: [b[0], b[2]] });
      }
    }
  }
  // Edges used by one triangle only lie on a rim; chain them into loops.
  const next = new Map<string, [number, number][]>();
  for (const e of edges.values()) if (e.n === 1) for (const [s, t] of [[e.a, e.b], [e.b, e.a]] as const) { const k = key(s[0], s[1]); next.set(k, [...(next.get(k) ?? []), t]); }
  const seen = new Set<string>(), loops: { x: number; z: number }[][] = [];
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: { x: number; z: number }[] = [];
    let k = start;
    for (;;) {
      seen.add(k);
      const t = next.get(k)!.find(q => !seen.has(key(q[0], q[1])));
      if (!t) break;
      loop.push({ x: t[0], z: t[1] });
      k = key(t[0], t[1]);
    }
    // The point it began at: the last one found leads back to it.
    const back = next.get(k)!.find(q => key(q[0], q[1]) === start);
    if (back) loop.push({ x: back[0], z: back[1] });
    loops.push(loop);
  }
  // A belt hole is 6.75 mm across; the piece's own rim, the symbols and the module square are not.
  return loops.filter(l => {
    const w = Math.max(...l.map(q => q.x)) - Math.min(...l.map(q => q.x)), h = Math.max(...l.map(q => q.z)) - Math.min(...l.map(q => q.z));
    return l.length >= 12 && Math.max(w, h) > 6.6 && Math.max(w, h) < 6.9 && Math.min(w, h) > 4.8;
  });
}

describe('the belt holes of a chit piece', () => {
  for (const kind of PIECE_KINDS) {
    it(`${kind}: one hole at every position a belt may end at, and nowhere else`, () => {
      const holes = chitHoles(pieceInfo(kind)), piece = localPiece(kind), pl = piecePlacement(piece);
      expect(holes.map(h => h.pos).sort((a, b) => a - b)).toEqual(beltPositions(kind));
      for (const h of holes) {
        const w = pointWorld(piece, h.pos), m = worldToModel(pl, w.x, w.z);
        expect(Math.hypot(h.x - m.x, h.z - m.z)).toBeLessThan(1e-6);
      }
    });

    it(`${kind}: the holes are the printed board's, in size, shape, place and direction`, () => {
      const holes = chitHoles(pieceInfo(kind)), printed = printedHoles(kind);
      expect(printed.length).toBe(holes.length);
      for (const h of holes) {
        const cx = h.port.x - h.nx * HOLE.centre, cz = h.port.z - h.nz * HOLE.centre;
        const loop = printed.find(l => l.every(q => Math.hypot(q.x - cx, q.z - cz) < HOLE.radius + 0.1));
        expect(loop, `no printed hole at position ${h.pos}`).toBeDefined();
        let straight = 0;
        for (const q of loop!) {
          // Every point of the printed rim is on the circle, or on the chord that faces the edge.
          const out = (q.x - cx) * h.nx + (q.z - cz) * h.nz, onChord = Math.abs(out - (HOLE.centre - HOLE.flat)) < 0.03;
          expect(onChord || Math.abs(Math.hypot(q.x - cx, q.z - cz) - HOLE.radius) < 0.03, `position ${h.pos}: ${q.x.toFixed(2)}, ${q.z.toFixed(2)}`).toBe(true);
          if (onChord) straight++;
        }
        expect(straight).toBeGreaterThanOrEqual(2);
        // And ours covers the same span: 2.17 to 7.13 mm in from the edge, 6.75 mm wide.
        const ours = holeOutline(h.port, 0, 64), depth = ours.map(q => (h.port.x - q.x) * h.nx + (h.port.z - q.z) * h.nz), across = ours.map(q => (q.x - cx) * -h.nz + (q.z - cz) * h.nx);
        expect(Math.min(...depth)).toBeCloseTo(2.165, 2);
        expect(Math.max(...depth)).toBeCloseTo(7.135, 2);
        expect(Math.max(...across) - Math.min(...across)).toBeCloseTo(6.75, 2);
      }
    });
  }
});

describe('the body of a chit piece', () => {
  const inTriangle = (p: ArrayLike<number>, x: number, z: number): boolean => {
    const s = (i: number, j: number): number => (p[j * 3]! - p[i * 3]!) * (z - p[i * 3 + 2]!) - (p[j * 3 + 2]! - p[i * 3 + 2]!) * (x - p[i * 3]!);
    const a = s(0, 1), b = s(1, 2), c = s(2, 0);
    return (a > 0 && b > 0 && c > 0) || (a < 0 && b < 0 && c < 0);
  };
  for (const kind of PIECE_KINDS) for (const detail of ['near', 'far'] as const) {
    it(`${kind}, ${detail}: the holes are open, the piece keeps its size, and it stays light`, () => {
      const info = pieceInfo(kind), g = chitBody(info, detail), { hx, hz } = extent(info);
      const pos = g.face.getAttribute('position').array as Float32Array, nor = g.face.getAttribute('normal').array as Float32Array, uv = g.face.getAttribute('uv').array as Float32Array;
      const triangles = (pos.length + (g.body.getAttribute('position').array as Float32Array).length) / 9;
      expect(triangles).toBeLessThanOrEqual(detail === 'near' ? 720 : 150);
      // Nothing of the printed sheet lies over the middle of a hole, or anywhere inside its cut.
      for (const h of chitHoles(info)) for (const q of [{ x: h.x, z: h.z }, ...(detail === 'near' ? holeOutline(h.port, -0.2, 12) : [])]) {
        for (let t = 0; t < pos.length; t += 9) expect(inTriangle(pos.subarray(t, t + 9), q.x, q.z), `${kind} hole ${h.pos}`).toBe(false);
      }
      // The sheet reaches the cut line and no further; it lies at the top; the picture's uv stay inside the picture.
      const xs: number[] = [], zs: number[] = [];
      for (let i = 0; i < pos.length; i += 3) { xs.push(pos[i]!); zs.push(pos[i + 2]!); expect(pos[i + 1]!).toBeLessThanOrEqual(CHIT.top + 1e-6); expect(pos[i + 1]!).toBeGreaterThanOrEqual(CHIT.top - CHIT.drop - 1e-6); }
      expect(Math.max(...xs)).toBeCloseTo(Math.max(...info.outline.map(p => p.x)), 3);
      expect(Math.max(...zs)).toBeLessThan(Math.max(...info.outline.map(p => p.z)));
      expect(Math.max(...zs)).toBeGreaterThan(Math.max(...info.outline.map(p => p.z)) - 0.6);
      for (let i = 0; i < uv.length; i++) { expect(uv[i]!).toBeGreaterThan(BLEED_UV(hx, hz)); expect(uv[i]!).toBeLessThan(1 - BLEED_UV(hx, hz)); }
      for (let i = 0; i < nor.length; i += 3) expect(Math.hypot(nor[i]!, nor[i + 1]!, nor[i + 2]!)).toBeCloseTo(1, 5);
      // The cut core stands on the table.
      const wall = g.body.getAttribute('position').array as Float32Array;
      let low = Infinity;
      for (let i = 1; i < wall.length; i += 3) low = Math.min(low, wall[i]!);
      expect(low).toBe(0);
    });
  }
  it('is made once per kind and detail', () => {
    expect(chitBody(pieceInfo('blank'))).toBe(chitBody(pieceInfo('blank'), 'near'));
    expect(chitBody(pieceInfo('blank'), 'far')).not.toBe(chitBody(pieceInfo('blank'), 'near'));
  });
});

describe('the die line for a real print', () => {
  for (const kind of PIECE_KINDS) {
    it(`${kind}: the outline and one cut per belt hole, in millimetres`, () => {
      const info = pieceInfo(kind), svg = dieLineSvg(info), { hx, hz } = extent(info);
      expect(svg).toContain(`width="${Math.round(hx * 2000) / 1000}mm"`);
      expect(svg).toContain(`height="${Math.round(hz * 2000) / 1000}mm"`);
      expect([...svg.matchAll(/id="hole-(\d+)"/g)].map(m => Number(m[1])).sort((a, b) => a - b)).toEqual(chitHoles(info).map(h => h.pos).sort((a, b) => a - b));
      expect(svg.match(/id="outline"/g)).toHaveLength(1);
      // Every hole is a true arc of the hole's radius, the long way round, closed by its chord.
      for (const m of svg.matchAll(/id="hole-\d+" d="M(\S+) (\S+)A(\S+) (\S+) 0 1 1 (\S+) (\S+)Z"/g)) {
        expect(Number(m[3])).toBe(HOLE.radius);
        expect(Math.hypot(Number(m[5]) - Number(m[1]), Number(m[6]) - Number(m[2]))).toBeCloseTo(2 * Math.sqrt(HOLE.radius ** 2 - (HOLE.centre - HOLE.flat) ** 2), 2);
      }
    });
  }
});

/** Just under the 3 mm of bleed, as a part of the smaller side of the picture. */
function BLEED_UV(hx: number, hz: number): number { return 2.9 / (2 * Math.max(hx, hz)); }
