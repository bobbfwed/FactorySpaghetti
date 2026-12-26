// Which inputs, outputs and belt ends are closed off with a barrier in the 3D themes (connect.ts):
// every one that nothing can pass, by the engine's flow rules, in every turn of both pieces. What lies
// across an edge is found here by where the points are drawn, not by the engine's own seam geometry.

import { describe, it, expect } from 'vitest';
import type { Belt, BoardPiece, Buffer, PlayerId } from '../../engine/state';
import { modelToWorld, pieceCells, piecePlacement } from '../../table/layout';
import { barrierAt, openEnds } from '../lib/connect';
import { kindOf, pieceInfo } from '../lib/pieceInfo';

type Type = BoardPiece['type'];
const buffer = (n: number, teleporters: readonly (number | null)[] = []): Buffer => ({ slots: Array.from({ length: n }, () => null), teleporters: teleporters as readonly (PlayerId | null)[] });
const INPUTS: Partial<Record<Type, number>> = { plateFact: 1, sphereFact: 2, tesseractFact: 3, powerPlant: 1 };
interface Opts { rot?: number; owners?: readonly number[]; inTele?: readonly (number | null)[]; outTele?: number }
const piece = (id: string, type: Type, q: number, r: number, o: Opts = {}): BoardPiece => ({
  id, type, coord: { q, r }, rotation: o.rot ?? 0, claims: (o.owners ?? []).map((x, i) => ({ ownerId: x as PlayerId, controlModule: 5 + i })),
  input: INPUTS[type] ? buffer(INPUTS[type], o.inTele) : null, output: INPUTS[type] && type !== 'powerPlant' ? buffer(1, o.outTele === undefined ? [] : [o.outTele]) : null,
});
const belt = (id: string, pieceId: string, from: number, to: number, owner = 0): Belt => ({ id, ownerId: owner as PlayerId, pieceId, fromPoint: from, toPoint: to });

/** Every connection position of these pieces with where it is on the table and which way it faces. */
const points = (board: readonly BoardPiece[]): { piece: BoardPiece; pos: number; role: string; x: number; z: number; out: number }[] => board.flatMap((p) => {
  const pl = piecePlacement(p);
  return pieceInfo(kindOf(p)).ports.map((q) => { const w = modelToWorld(pl, q.x, q.z); return { piece: p, pos: q.pos, role: q.role, ...w, out: pl.yaw + barrierAt(kindOf(p), q.pos)!.yaw }; });
});
type Point = ReturnType<typeof points>[number];
/** What lies across the edge from a point: the point drawn at the same place. */
const facing = (all: readonly Point[], a: Point): Point | undefined => all.find(b => b.piece !== a.piece && Math.hypot(a.x - b.x, a.z - b.z) < 0.01);
/** What each building can ever use of what another makes, by the recipes in RULES.md. */
const USES: Partial<Record<Type, readonly Type[]>> = { plateFact: [], sphereFact: ['plateFact'], tesseractFact: ['plateFact', 'sphereFact'], powerPlant: ['plateFact', 'sphereFact'] };
const DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]] as const;
const closedAt = (board: readonly BoardPiece[], belts: readonly Belt[] = []): Set<string> => new Set(openEnds({ board, belts }).map(e => `${e.pieceId}:${e.pos}`));
const isStub = (p: Point): boolean => p.role === 'input_buffer' || p.role === 'output_buffer';

/** Each way two pieces can meet (every neighbour space and turn of both) with every pair of points that face each other. */
function meetings(a: (rot: number) => BoardPiece, b: (q: number, r: number, rot: number) => BoardPiece): { board: BoardPiece[]; a: Point; b: Point }[] {
  return DIRS.flatMap(([q, r]) => [0, 1, 2, 3, 4, 5].flatMap(ra => [0, 1, 2, 3, 4, 5].flatMap((rb) => {
    const board = [a(ra), b(q, r, rb)], all = points(board);
    return all.filter(p => p.piece === board[0]).flatMap((p) => { const o = facing(all, p); return o ? [{ board, a: p, b: o }] : []; });
  })));
}
const kinds = ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant'] as const;

describe('inputs and outputs that connect to nothing', () => {
  it('a building alone: every one of them, facing out over the edge', () => {
    for (const type of kinds) for (let rot = 0; rot < 6; rot++) {
      const p = piece('a', type, 0, 0, { rot }), stubs = pieceInfo(kindOf(p)).stubs;
      expect(openEnds({ board: [p], belts: [] })).toEqual(stubs.map(s => ({ pieceId: 'a', pos: s.pos, what: s.kind })));
      expect(stubs.length).toBe(INPUTS[type]! + (type === 'powerPlant' ? 0 : 1));
      for (const s of points([p]).filter(isStub)) {
        // One step out along the way it faces is further from the middle of the piece.
        const c = piecePlacement(p), d = (k: number): number => Math.hypot(s.x + Math.sin(s.out) * k - c.x, s.z + Math.cos(s.out) * k - c.z);
        expect(d(1)).toBeGreaterThan(d(0) + 0.8);
      }
    }
  });
  it('a blank and a Mine have none', () => {
    for (let rot = 0; rot < 6; rot++) for (const p of [piece('a', 'blank', 0, 0, { rot }), piece('mine-2', 'mine', 0, 0, { rot }), piece('mine-1', 'mine', 0, 0, { rot })]) expect(openEnds({ board: [p], belts: [] })).toEqual([]);
  });

  it('two touching buildings: open only output against input of a building that can use it, in every turn', () => {
    const seen: Record<string, number> = {}, met = new Set<string>();
    for (const x of kinds) for (const y of kinds) for (const m of meetings(rot => piece('a', x, 0, 0, { rot }), (q, r, rot) => piece('b', y, q, r, { rot }))) {
      const closed = closedAt(m.board), lined = isStub(m.a) && isStub(m.b) && m.a.role !== m.b.role;
      const [from, to] = m.a.role === 'output_buffer' ? [x, y] : [y, x], open = lined && USES[to]!.includes(from);
      if (lined) met.add(`${from}-${to}: ${open ? 'open' : 'closed'}`);
      for (const [p, o] of [[m.a, m.b], [m.b, m.a]] as const) {
        expect(closed.has(`${p.piece.id}:${p.pos}`)).toBe(isStub(p) && !open);
        if (isStub(p)) { const k = `${p.role}-${isStub(o) ? o.role : 'nothing'}`; seen[k] = (seen[k] ?? 0) + 1; }
      }
    }
    // Every factory's output has met every building's input.
    expect([...met].sort()).toEqual([
      'plateFact-plateFact: closed', 'plateFact-powerPlant: open', 'plateFact-sphereFact: open', 'plateFact-tesseractFact: open',
      'sphereFact-plateFact: closed', 'sphereFact-powerPlant: open', 'sphereFact-sphereFact: closed', 'sphereFact-tesseractFact: open',
      'tesseractFact-plateFact: closed', 'tesseractFact-powerPlant: closed', 'tesseractFact-sphereFact: closed', 'tesseractFact-tesseractFact: closed',
    ]);
    // Two outputs never face each other: they all sit at the same end of their edge.
    expect(Object.keys(seen).sort()).toEqual(['input_buffer-input_buffer', 'input_buffer-nothing', 'input_buffer-output_buffer', 'output_buffer-input_buffer', 'output_buffer-nothing']);
  });

  it.each([['the same owner', [0], [0], true], ['one of two owners', [1, 0], [0], true], ['different owners', [0], [1], false], ['only one claimed', [0], [], true], ['the other claimed', [], [1], true], ['nobody', [], [], true]] as const)('an output against an input of %s', (_, one, two, open) => {
    let n = 0;
    for (const m of meetings(rot => piece('a', 'plateFact', 0, 0, { rot, owners: one }), (q, r, rot) => piece('b', 'sphereFact', q, r, { rot, owners: two }))) {
      // The Plates into the Sphere Factory; the Spheres are of no use to the Plate Factory.
      if (m.a.role !== 'output_buffer' || m.b.role !== 'input_buffer') continue;
      const closed = closedAt(m.board);
      expect([closed.has(`a:${m.a.pos}`), closed.has(`b:${m.b.pos}`)]).toEqual([!open, !open]);
      n++;
    }
    expect(n).toBeGreaterThan(10);
  });

  it('an output against an input that cannot use it: closed whoever owns them; what lies in the inputs does not matter', () => {
    let n = 0;
    for (const [one, two] of [[[0], [0]], [[], []], [[0], []], [[0], [1]]] as const) for (const m of meetings(rot => piece('a', 'sphereFact', 0, 0, { rot, owners: one }), (q, r, rot) => piece('b', 'plateFact', q, r, { rot, owners: two }))) {
      if (m.a.role !== 'output_buffer' || m.b.role !== 'input_buffer') continue;
      const closed = closedAt(m.board);
      expect([closed.has(`a:${m.a.pos}`), closed.has(`b:${m.b.pos}`)]).toEqual([true, true]);
      n++;
    }
    for (const m of meetings(rot => piece('a', 'plateFact', 0, 0, { rot, owners: [0] }), (q, r, rot) => ({ ...piece('b', 'sphereFact', q, r, { rot, owners: [0] }), input: { ...buffer(2), slots: ['plate', 'plate'] } }))) {
      if (m.a.role !== 'output_buffer' || m.b.role !== 'input_buffer') continue;
      expect(closedAt(m.board).has(`b:${m.b.pos}`)).toBe(false);
      n++;
    }
    expect(n).toBe(36);
  });

  it("a Mine's exit opens an input, never an output, and a part of a Mine without one opens nothing", () => {
    const seen = { exit: 0, output: 0, none: 0 };
    for (const mine of ['mine-1', 'mine-2', 'mine-3']) for (let rm = 0; rm < 6; rm++) for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) for (let rot = 0; rot < 6; rot++) {
      const board = [piece(mine, 'mine', 0, 0, { rot: rm }), piece('b', 'sphereFact', q, r, { rot, owners: [0] })], all = points(board);
      if (pieceCells(board[0]!).some(c => c.q === q && c.r === r)) continue;
      const closed = closedAt(board);
      for (const p of all.filter(x => x.piece === board[1] && isStub(x))) {
        const o = facing(all, p);
        if (!o) continue;
        const exit = o.role === 'ore_output';
        expect(closed.has(`b:${p.pos}`)).toBe(!(exit && p.role === 'input_buffer'));
        seen[exit ? p.role === 'input_buffer' ? 'exit' : 'output' : 'none']++;
      }
    }
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(20);
  });

  it("a belt that ends there opens it, but not one of a player with no part in a building others own; a blank without one does not", () => {
    let n = 0;
    for (const [owners, owner, open] of [[[0], 0, true], [[1, 0], 0, true], [[], 0, true], [[1], 0, false]] as const) for (const m of meetings(rot => piece('a', 'tesseractFact', 0, 0, { rot, owners }), (q, r, rot) => piece('b', 'blank', q, r, { rot }))) {
      if (!isStub(m.a)) continue;
      const there = `a:${m.a.pos}`, far = (m.b.pos + 6) % 12, laid = [belt('x', 'b', m.b.pos, far, owner)];
      expect(closedAt(m.board).has(there)).toBe(true);
      expect(closedAt(m.board, [belt('x', 'b', (m.b.pos + 1) % 12, far, owner)]).has(there)).toBe(true);
      expect(closedAt(m.board, laid).has(there)).toBe(!open);
      // The belt's end says the same, and its other end is loose.
      expect(closedAt(m.board, laid).has(`b:${m.b.pos}`)).toBe(!open);
      expect(closedAt(m.board, laid).has(`b:${far}`)).toBe(true);
      n++;
    }
    expect(n).toBeGreaterThan(100);
  });

  it('with a Teleporter on it: never closed, and whatever faces it is', () => {
    let n = 0;
    for (const m of meetings(rot => piece('a', 'plateFact', 0, 0, { rot, owners: [0], outTele: 0 }), (q, r, rot) => piece('b', 'sphereFact', q, r, { rot, owners: [0], inTele: [null, 0] }))) {
      const closed = closedAt(m.board), second = pieceInfo('sphereFact').stubs.find(s => s.kind === 'input' && s.slot === 1)!.pos;
      expect(closed.has(`a:${pieceInfo('plateFact').stubs.find(s => s.kind === 'output')!.pos}`)).toBe(false);
      expect(closed.has(`b:${second}`)).toBe(false);
      if (m.a.role === 'output_buffer' && m.b.role === 'input_buffer' && m.b.pos !== second) { expect(closed.has(`b:${m.b.pos}`)).toBe(true); n++; }
    }
    // A belt's end against a stub with a Teleporter, and against the input beside it.
    for (const m of meetings(rot => piece('a', 'sphereFact', 0, 0, { rot, owners: [0], inTele: [null, 1] }), (q, r, rot) => piece('b', 'blank', q, r, { rot }))) {
      if (!isStub(m.a)) continue;
      const slot = pieceInfo('sphereFact').stubs.find(s => s.pos === m.a.pos)!, tele = slot.kind === 'input' && slot.slot === 1;
      const closed = closedAt(m.board, [belt('x', 'b', m.b.pos, (m.b.pos + 6) % 12)]);
      expect(closed.has(`b:${m.b.pos}`)).toBe(tele);
      expect(closed.has(`a:${m.a.pos}`)).toBe(false);
      n++;
    }
    expect(n).toBeGreaterThan(100);
  });
});
