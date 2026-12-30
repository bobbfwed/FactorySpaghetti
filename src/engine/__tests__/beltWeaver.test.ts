import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { ROUND_END_CARD } from '../config';
import { readFileSync } from 'node:fs';
import { createGame } from '../rules/setup';
import { longestBeltChain } from '../rules/beltWeaver';
import { recomputeBonuses } from '../rules/scoring';
import { adjAt, getRole } from '../rules/flow';
import { applyAction } from '../index';
import { asV071 } from './helpers';
import type { Action } from '../actions';
import type { PointRole } from '../config';
import type { GameState, BoardPiece, PieceType, PlayerId, Belt, HexCoord } from '../state';

// Same fixture style as routing.test.ts. A horizontal row of blanks at q=2,3,4,… each
// carrying a {0,7} belt forms a continuous chain: point 7 of blank q seams to point 0 of
// blank q+1. Point 0 of the first blank faces the mine's east ore output; point 7 of the
// last blank faces a factory input to its right (a rotation-0 Plate, Sphere or Tesseract
// Factory has input #1 at point 0, on its left edge, and its output at point 7, on its right edge).
function mk(
  id: string, type: PieceType, coord: { q: number; r: number },
  rotation = 0, claims: Array<{ ownerId: PlayerId; controlModule: number }> = [],
): BoardPiece {
  return { id, type, coord, rotation, claims, input: null, output: null };
}
function fixture(board: BoardPiece[], belts: Belt[] = []): GameState {
  const ids = new Set<string>();
  for (const p of board) {
    const k = `${p.coord.q},${p.coord.r}`;
    if (ids.has(k)) throw new Error(`two pieces at ${k}`);
    ids.add(k);
  }
  return { ...createGame(1, 2), board, belts };
}
const claimMe = [{ ownerId: 0 as PlayerId, controlModule: 3 }];
const claimOther = [{ ownerId: 1 as PlayerId, controlModule: 3 }];
function beltOn(pieceId: string, owner = 0): Belt {
  return { id: `belt-${pieceId}`, ownerId: owner as PlayerId, pieceId, fromPoint: 0, toPoint: 7 };
}
// A row of `n` blanks starting at q=2, plus their {0,7} belts.
function blankRow(n: number, startQ = 2, prefix = 'bk'): { blanks: BoardPiece[]; belts: Belt[] } {
  const blanks = Array.from({ length: n }, (_, i) => mk(`${prefix}${i}`, 'blank', { q: startQ + i, r: 0 }));
  return { blanks, belts: blanks.map(b => beltOn(b.id)) };
}

// ── Free-form fixtures: runs of belts that leave a point in any direction ──

interface Pt { piece: BoardPiece; pos: number }
const HEX6: readonly HexCoord[] = [{ q: 1, r: 0 }, { q: -1, r: 0 }, { q: 0, r: 1 }, { q: 0, r: -1 }, { q: 1, r: -1 }, { q: -1, r: 1 }];

/** The hex across point `at.pos` of `at.piece`, and the point there that faces it. */
function across(at: Pt): { coord: HexCoord; pos: number } {
  const probes = HEX6.map((d, i) => mk(`probe${i}`, 'blank', { q: at.piece.coord.q + d.q, r: at.piece.coord.r + d.r }));
  const a = adjAt(at.piece.coord, at.piece.rotation ?? 0, at.pos, probes);
  if (!a) throw new Error('no neighbour');
  return { coord: a.piece.coord, pos: a.pos };
}
/** `n` blanks in a straight line away from `from`, each carrying a belt straight across it (the last one may end on the edge's other point). */
function straight(prefix: string, from: Pt, n: number, otherLaneAtEnd = false): { blanks: BoardPiece[]; belts: Belt[]; end: Pt } {
  const blanks: BoardPiece[] = [];
  const belts: Belt[] = [];
  let cur = from;
  for (let i = 0; i < n; i++) {
    const { coord, pos: entry } = across(cur);
    let exit = (((entry >> 1) + 3) % 6) * 2 + (1 - (entry % 2)); // the same lane on the opposite edge
    if (otherLaneAtEnd && i === n - 1) exit ^= 1;
    const blank = mk(`${prefix}${i}`, 'blank', coord);
    blanks.push(blank);
    belts.push({ id: `belt-${blank.id}`, ownerId: 0, pieceId: blank.id, fromPoint: entry, toPoint: exit });
    cur = { piece: blank, pos: exit };
  }
  return { blanks, belts, end: cur };
}
/** Blanks at the given hexes, each with a belt from the point facing the previous piece to `exit`. */
function lay(prefix: string, from: Pt, steps: Array<[number, number, number]>): { blanks: BoardPiece[]; belts: Belt[]; end: Pt } {
  const blanks: BoardPiece[] = [];
  const belts: Belt[] = [];
  let cur = from;
  steps.forEach(([q, r, exit], i) => {
    const blank = mk(`${prefix}${i}`, 'blank', { q, r });
    const a = adjAt(cur.piece.coord, cur.piece.rotation ?? 0, cur.pos, [blank]);
    if (!a) throw new Error(`${prefix}${i} is not next to the previous piece`);
    blanks.push(blank);
    belts.push({ id: `belt-${blank.id}`, ownerId: 0, pieceId: blank.id, fromPoint: a.pos, toPoint: exit });
    cur = { piece: blank, pos: exit };
  });
  return { blanks, belts, end: cur };
}
/** A building on the hex across `at`, turned so that the point facing `at` has `role`. */
function attach(id: string, type: PieceType, at: Pt, role: PointRole, claims = claimMe): BoardPiece {
  const { coord } = across(at);
  for (let rot = 0; rot < 6; rot++) {
    const cand = mk(id, type, coord, rot, claims);
    const a = adjAt(at.piece.coord, at.piece.rotation ?? 0, at.pos, [cand]);
    if (a && getRole(cand, a.pos) === role) return cand;
  }
  throw new Error(`no rotation of ${type} faces ${role}`);
}
/** `board` with player 0's Teleporters on piece `id`: on the given inputs (engine slot order) and/or its output. */
function teleport(board: BoardPiece[], id: string, t: { inputs?: number[]; output?: boolean }): BoardPiece[] {
  const inputs = (type: PieceType): number => (type === 'sphereFact' ? 2 : type === 'tesseractFact' ? 3 : 1);
  return board.map(p => {
    if (p.id !== id) return p;
    const n = inputs(p.type);
    const tele: Array<PlayerId | null> = Array.from({ length: n }, (_, i) => ((t.inputs ?? []).includes(i) ? 0 : null));
    while (tele.length > 0 && tele[tele.length - 1] === null) tele.pop();
    return {
      ...p,
      input: { slots: Array.from({ length: n }, () => null), teleporters: tele },
      output: { slots: [null], teleporters: t.output ? [0] : [] },
    };
  });
}
function faces(at: Pt, board: BoardPiece[]): { id: string; role: PointRole } | null {
  const a = adjAt(at.piece.coord, at.piece.rotation ?? 0, at.pos, board);
  return a ? { id: a.piece.id, role: getRole(a.piece, a.pos) } : null;
}

describe('longestBeltChain (Belt Weaver metric)', () => {
  it('counts a straight chain from a mine to a building', () => {
    const { blanks, belts } = blankRow(8); // q=2..9
    const state = fixture(
      [mk('mine', 'mine', { q: 0, r: 0 }), ...blanks, mk('pf', 'plateFact', { q: 10, r: 0 }, 0, claimMe)],
      belts,
    );
    expect(longestBeltChain(state, 0)).toBe(8); // mine + building, 8 belts
  });

  it('counts belts through a claimed factory pass-through (input → factory → output)', () => {
    // mine, 4 blanks, plate factory (claimed), 4 blanks, tesseract factory (claimed).
    const left = blankRow(4, 2);                 // q=2..5  → plate input at q=6
    const right = blankRow(4, 7, 'rk');          // q=7..10
    const state = fixture(
      [
        mk('mine', 'mine', { q: 0, r: 0 }),
        ...left.blanks,
        mk('pf', 'plateFact', { q: 6, r: 0 }, 0, claimMe),
        ...right.blanks,
        mk('tf', 'tesseractFact', { q: 11, r: 0 }, 0, claimMe),
      ],
      [...left.belts, ...right.belts],
    );
    // 4 + 4 belts bridged through the plate factory = 8, connecting plate + tesseract.
    expect(longestBeltChain(state, 0)).toBe(8);
  });

  it('does not count a chain that reaches no building (mine only)', () => {
    const { blanks, belts } = blankRow(8);
    const state = fixture([mk('mine', 'mine', { q: 0, r: 0 }), ...blanks], belts); // no factory at the end
    expect(longestBeltChain(state, 0)).toBe(0);
  });

  it('ignores another player’s belts', () => {
    const { blanks, belts } = blankRow(8);
    const oppBelts = belts.map(b => ({ ...b, ownerId: 1 as PlayerId }));
    const state = fixture(
      [mk('mine', 'mine', { q: 0, r: 0 }), ...blanks, mk('pf', 'plateFact', { q: 10, r: 0 }, 0, claimMe)],
      oppBelts,
    );
    expect(longestBeltChain(state, 0)).toBe(0); // player 0 owns no belts
  });
});

// The reported game in miniature (RULES_CHANGES.md #60): run A, 3 belts from Mine 1 to the input
// of a claimed Plate Factory P; run B, 2 belts from P's output to input #1 of a claimed Sphere
// Factory S; run C, 4 belts from the output of another claimed Plate Factory U to S's input #2.
function ownersShape(opts: { p?: typeof claimMe | []; s?: typeof claimMe | []; c?: boolean } = {}): { board: BoardPiece[]; belts: Belt[]; S: BoardPiece } {
  const A = blankRow(3, 2, 'a');                                         // q=2..4
  const P = mk('P', 'plateFact', { q: 5, r: 0 }, 0, opts.p ?? claimMe);
  const B = blankRow(2, 6, 'b');                                         // q=6..7
  const S = mk('S', 'sphereFact', { q: 8, r: 0 }, 0, opts.s ?? claimMe);
  const C = straight('c', { piece: S, pos: 2 }, 4);                      // from S's input #2, up and left
  const U = attach('U', 'plateFact', C.end, 'output_buffer');
  const board = [mk('mine', 'mine', { q: 0, r: 0 }), ...A.blanks, P, ...B.blanks, S];
  const belts = [...A.belts, ...B.belts];
  if (opts.c !== false) { board.push(...C.blanks, U); belts.push(...C.belts); }
  return { board, belts, S };
}

describe('a chain follows the way material travels (#60)', () => {
  it('the reported shape: in by one input and out by another input does not join (5, not 9)', () => {
    const { board, belts } = ownersShape();
    expect(faces({ piece: board.find(p => p.id === 'c0')!, pos: belts.find(b => b.pieceId === 'c0')!.fromPoint }, board))
      .toEqual({ id: 'S', role: 'input_buffer' });
    expect(longestBeltChain(fixture(board, belts), 0)).toBe(5); // A + B through P; C alone is 4
    expect(longestBeltChain(fixture(board, belts.filter(b => !b.pieceId.startsWith('a') && !b.pieceId.startsWith('b'))), 0)).toBe(4);
  });

  it('belts after the last building add nothing until they reach the input of a building of the player\'s', () => {
    const { board, belts } = ownersShape();
    const hang = blankRow(1, 9, 'h'); // one belt off S's output, loose
    expect(longestBeltChain(fixture([...board, ...hang.blanks], [...belts, ...hang.belts]), 0)).toBe(5);
    const on = blankRow(2, 9, 'h');   // two belts to a Tesseract Factory's input
    const T = (claims: typeof claimMe | []): BoardPiece => mk('T', 'tesseractFact', { q: 11, r: 0 }, 0, claims);
    expect(longestBeltChain(fixture([...board, ...on.blanks, T(claimMe)], [...belts, ...on.belts]), 0)).toBe(7);
    expect(longestBeltChain(fixture([...board, ...on.blanks, T([])], [...belts, ...on.belts]), 0)).toBe(5);
    expect(longestBeltChain(fixture([...board, ...on.blanks, T(claimOther)], [...belts, ...on.belts]), 0)).toBe(5);
  });

  it('a run from an input to an input, or from a source to a source, counts 0', () => {
    const X = mk('X', 'plateFact', { q: 0, r: 5 }, 0, claimMe);
    const west = straight('w', { piece: X, pos: 0 }, 3, true);
    const Y = attach('Y', 'plateFact', west.end, 'input_buffer');
    expect(longestBeltChain(fixture([X, ...west.blanks, Y], west.belts), 0)).toBe(0);
    const east = straight('e', { piece: X, pos: 7 }, 3, true);
    const Z = attach('Z', 'plateFact', east.end, 'output_buffer');
    expect(longestBeltChain(fixture([X, ...east.blanks, Z], east.belts), 0)).toBe(0);
    // Turned the right way round, the same run counts (Plates into a Sphere Factory).
    const east2 = straight('e', { piece: X, pos: 7 }, 3);
    const Zin = attach('Z', 'sphereFact', east2.end, 'input_buffer');
    expect(longestBeltChain(fixture([X, ...east2.blanks, Zin], east2.belts), 0)).toBe(3);
  });

  it('a run into an unclaimed building\'s input, or out of an unclaimed building\'s output, counts 0', () => {
    const { blanks, belts } = blankRow(8);
    const mine = mk('mine', 'mine', { q: 0, r: 0 });
    expect(longestBeltChain(fixture([mine, ...blanks, mk('pf', 'plateFact', { q: 10, r: 0 })], belts), 0)).toBe(0);
    // Unclaimed Plate Factory at q=1 feeding 8 belts to a claimed Sphere Factory at q=10.
    const src = mk('src', 'plateFact', { q: 1, r: 0 });
    expect(longestBeltChain(fixture([src, ...blanks, mk('sf', 'sphereFact', { q: 10, r: 0 }, 0, claimMe)], belts), 0)).toBe(0);
    expect(longestBeltChain(fixture([{ ...src, claims: claimMe }, ...blanks, mk('sf', 'sphereFact', { q: 10, r: 0 }, 0, claimMe)], belts), 0)).toBe(8);
  });

  it('passes through a building only with a claim on it', () => {
    const chain = (p: typeof claimMe | [], s: typeof claimMe | [] = claimMe): number => {
      const { board, belts } = ownersShape({ p, s, c: false });
      return longestBeltChain(fixture(board, belts), 0);
    };
    expect(chain(claimMe)).toBe(5);
    expect(chain([])).toBe(0);           // A ends at an unclaimed input, B starts at an unclaimed output
    expect(chain(claimOther)).toBe(0);   // both ends at P are reserved for player 1: dead ends (#38)
    expect(chain(claimMe, [])).toBe(3);  // A alone: B ends at an unclaimed Sphere Factory
  });

  it('buildings of the player\'s touching directly pass the chain on; anyone else\'s do not', () => {
    // mine → 3 belts → Plate Factory P (q=5) touching Sphere Factory Q (q=6) → 2 belts → Tesseract Factory S (q=9)
    const run = (q: typeof claimMe | [], qType: PieceType = 'sphereFact'): number => {
      const A = blankRow(3, 2, 'a');
      const P = mk('P', 'plateFact', { q: 5, r: 0 }, 0, claimMe);
      const Q = mk('Q', qType, { q: 6, r: 0 }, 0, q);
      const B = blankRow(2, 7, 'b');
      const S = mk('S', 'tesseractFact', { q: 9, r: 0 }, 0, claimMe);
      return longestBeltChain(fixture([mk('mine', 'mine', { q: 0, r: 0 }), ...A.blanks, P, Q, ...B.blanks, S], [...A.belts, ...B.belts]), 0);
    };
    expect(run(claimMe)).toBe(5);
    expect(run([])).toBe(3);
    expect(run(claimOther)).toBe(3);
    // A Plate Factory touching a Plate Factory passes nothing on: it can never take a Plate.
    expect(run(claimMe, 'plateFact')).toBe(3);
  });

  it('touching buildings at the end of a chain add nothing', () => {
    const A = blankRow(3, 2, 'a');
    const board = [mk('mine', 'mine', { q: 0, r: 0 }), ...A.blanks,
      mk('P', 'plateFact', { q: 5, r: 0 }, 0, claimMe), mk('Q', 'sphereFact', { q: 6, r: 0 }, 0, claimMe)];
    expect(longestBeltChain(fixture(board, A.belts), 0)).toBe(3);
  });

  it('a run counts only into a building that can ever take its material (by the recipes, not by what lies there)', () => {
    // 3 belts from a claimed building's output (or Mine 1) along r=0 into a claimed building at q=5.
    const link = (from: PieceType, to: PieceType, filled = false): number => {
      const A = blankRow(3, 2, 'a');
      const src = from === 'mine' ? mk('mine', 'mine', { q: 0, r: 0 }) : mk('src', from, { q: 1, r: 0 }, 0, claimMe);
      const dst = mk('dst', to, { q: 5, r: 0 }, 0, claimMe);
      // Whatever lies in the inputs now does not matter: full of the very material, or empty.
      const n = to === 'sphereFact' ? 2 : to === 'tesseractFact' ? 3 : 1;
      const dstNow: BoardPiece = filled ? { ...dst, input: { slots: Array.from({ length: n }, () => 'sphere' as const), teleporters: [] } } : dst;
      return longestBeltChain(fixture([src, ...A.blanks, dstNow], A.belts), 0);
    };
    for (const to of ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant'] as const) expect(link('mine', to), `Mine → ${to}`).toBe(3);
    expect(link('plateFact', 'plateFact')).toBe(0);
    expect(link('sphereFact', 'sphereFact')).toBe(0);
    expect(link('sphereFact', 'plateFact')).toBe(0);
    for (const to of ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant'] as const) expect(link('tesseractFact', to), `Tesseract → ${to}`).toBe(0);
    for (const to of ['sphereFact', 'tesseractFact', 'powerPlant'] as const) expect(link('plateFact', to), `Plate → ${to}`).toBe(3);
    for (const to of ['tesseractFact', 'powerPlant'] as const) expect(link('sphereFact', to), `Sphere → ${to}`).toBe(3);
    expect(link('plateFact', 'sphereFact', true)).toBe(3);
  });

  it('a Teleporter on an output breaks the chain there: the run after it counts nothing', () => {
    const shape = ownersShape();
    const cut = (c: boolean): number => {
      const { board, belts } = ownersShape({ c });
      return longestBeltChain(fixture(teleport(board, 'P', { output: true }), belts), 0);
    };
    expect(cut(false)).toBe(3); // A alone: B starts at P's teleported output
    expect(cut(true)).toBe(4);  // C, 4 belts into S's other input
    expect(longestBeltChain(fixture(teleport(shape.board, 'S', { output: true }), shape.belts), 0)).toBe(5); // nothing after S
  });

  it('a Teleporter on an input cuts off only the run into that input; the chain still passes through by another input', () => {
    const { board, belts } = ownersShape();
    expect(longestBeltChain(fixture(teleport(board, 'S', { inputs: [0] }), belts), 0)).toBe(4); // B into input 1 cut: A 3, C 4
    expect(longestBeltChain(fixture(teleport(board, 'S', { inputs: [1] }), belts), 0)).toBe(5); // C into input 2 cut: A + B
    // On from S's output to a Tesseract Factory: the chain enters S by its untouched input 1.
    const on = blankRow(2, 9, 'h');
    const T = mk('T', 'tesseractFact', { q: 11, r: 0 }, 0, claimMe);
    expect(longestBeltChain(fixture([...teleport(board, 'S', { inputs: [1] }), ...on.blanks, T], [...belts, ...on.belts]), 0)).toBe(7);
    expect(longestBeltChain(fixture([...teleport(board, 'S', { inputs: [0] }), ...on.blanks, T], [...belts, ...on.belts]), 0)).toBe(6); // C 4 + 2
  });

  it('a building fed only by Teleporters still starts a chain at its output', () => {
    const { board, belts } = ownersShape({ c: false });
    expect(longestBeltChain(fixture(teleport(board, 'P', { inputs: [0] }), belts), 0)).toBe(2); // A cut; B from P's output
  });

  it('a Teleporter on either side of two touching buildings stops the chain passing from one to the other', () => {
    const touching = (tp: { at: 'P' | 'Q'; output?: boolean; inputs?: number[] } | null): number => {
      const A = blankRow(3, 2, 'a');
      const B = blankRow(2, 7, 'b');
      let board = [mk('mine', 'mine', { q: 0, r: 0 }), ...A.blanks, mk('P', 'plateFact', { q: 5, r: 0 }, 0, claimMe),
        mk('Q', 'sphereFact', { q: 6, r: 0 }, 0, claimMe), ...B.blanks, mk('S', 'tesseractFact', { q: 9, r: 0 }, 0, claimMe)];
      if (tp) board = teleport(board, tp.at, tp);
      return longestBeltChain(fixture(board, [...A.belts, ...B.belts]), 0);
    };
    expect(touching(null)).toBe(5);
    expect(touching({ at: 'P', output: true })).toBe(3);
    expect(touching({ at: 'Q', inputs: [0] })).toBe(3);
  });

  it('a loop of belts through two buildings ends, and counts only the runs material can travel', () => {
    // Plate Factory P (0,0) → 1 belt → Sphere Factory Q (2,0); Q's output → 6 belts round the top → P's
    // input. No recipe lets material go round a loop (a Plate Factory never takes a Sphere), so only the
    // first run counts; the search still passes each building at most once.
    const P = mk('P', 'plateFact', { q: 0, r: 0 }, 0, claimMe);
    const X = mk('X', 'blank', { q: 1, r: 0 });
    const Q = mk('Q', 'sphereFact', { q: 2, r: 0 }, 0, claimMe);
    const back = lay('k', { piece: Q, pos: 7 }, [[3, 0, 3], [3, -1, 1], [2, -1, 1], [1, -1, 1], [0, -1, 11], [-1, 0, 7]]);
    const board = [P, X, Q, ...back.blanks];
    expect(faces(back.end, board)).toEqual({ id: 'P', role: 'input_buffer' });
    expect(longestBeltChain(fixture(board, [beltOn('X'), ...back.belts]), 0)).toBe(1);
    // With a Power Plant in P's place the 6 belts back are a link too, but a Power Plant has no output: 6.
    const pp = mk('P', 'powerPlant', { q: 0, r: 0 }, 0, claimMe);
    expect(longestBeltChain(fixture([pp, X, Q, ...back.blanks], [beltOn('X'), ...back.belts]), 0)).toBe(6);
    // Without P, the same 6 belts leave Q's output and end nowhere: nothing.
    expect(longestBeltChain(fixture([X, Q, ...back.blanks], back.belts), 0)).toBe(0);
  });
});

describe('Belt Weaver bonus (recomputeBonuses)', () => {
  it('awards the bonus for a chain ≥ threshold and withholds it below', () => {
    const big = blankRow(8);
    const won = recomputeBonuses(fixture(
      [mk('mine', 'mine', { q: 0, r: 0 }), ...big.blanks, mk('pf', 'plateFact', { q: 10, r: 0 }, 0, claimMe)],
      big.belts,
    ));
    expect(won.players[0]!.bonusTesseracts.beltWeaver).toBe(true);

    const small = blankRow(3);
    const none = recomputeBonuses(fixture(
      [mk('mine', 'mine', { q: 0, r: 0 }), ...small.blanks, mk('pf', 'plateFact', { q: 5, r: 0 }, 0, claimMe)],
      small.belts,
    ));
    expect(none.players[0]!.bonusTesseracts.beltWeaver).toBe(false);
  });

  it('a Teleporter placed on the holder\'s chain takes the bonus away at once, to a player still above the threshold', () => {
    // Player 0: 9 belts from Mine 1 into their Plate Factory pf. Player 1: 8 belts from their own
    // Plate Factory X's output into their Sphere Factory Y, further down the board.
    const mine = blankRow(9);
    const pf: BoardPiece = { ...mk('pf', 'plateFact', { q: 11, r: 0 }, 0, claimMe), input: { slots: [null], teleporters: [] }, output: { slots: [null], teleporters: [] } };
    const X = mk('X', 'plateFact', { q: 0, r: 6 }, 0, claimOther);
    const run = straight('x', { piece: X, pos: 7 }, 8);
    const Y = attach('Y', 'sphereFact', run.end, 'input_buffer', claimOther);
    const g = createGame(1, 2);
    let s: GameState = {
      ...fixture([mk('mine', 'mine', { q: 0, r: 0 }), ...mine.blanks, pf, X, ...run.blanks, Y],
        [...mine.belts, ...run.belts.map(b => ({ ...b, ownerId: 1 as PlayerId }))]),
      turnOrder: [0, 1], activePlayerIndex: 0, phase: 'actions', pendingFactoryOps: [],
      players: g.players.map(p => ({ ...p, inventory: { ...p.inventory, ore: 6 } })),
    };
    s = recomputeBonuses(s);
    expect([longestBeltChain(s, 0), longestBeltChain(s, 1)]).toEqual([9, 8]);
    expect(s.players.map(p => p.bonusTesseracts.beltWeaver)).toEqual([true, false]);
    // Player 0 puts a Teleporter on pf's input: their 9 belts no longer carry anything there.
    const r = applyAction(s, { type: 'PLACE_TELEPORTER', pieceId: 'pf', bufferType: 'input', inputIndex: 0 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(longestBeltChain(r.state, 0)).toBe(0);
    expect(r.state.players.map(p => p.bonusTesseracts.beltWeaver)).toEqual([false, true]);
    // Alone at the table, the holder would simply lose it (below 8).
    const alone = applyAction({ ...s, belts: s.belts.filter(b => b.ownerId === 0) }, { type: 'PLACE_TELEPORTER', pieceId: 'pf', bufferType: 'input', inputIndex: 0 });
    expect(alone.ok && alone.state.players.map(p => p.bonusTesseracts.beltWeaver)).toEqual([false, false]);
  });
});

// The owner's game that reported the wrong count (fixtures/belt-weaver-round-5.json: the start and
// the moves of a 3-player replay, nothing else). Player 0 has 9 belts: 3 from Mine 1 to their Plate
// Factory, 2 from it to their Sphere Factory, and 4 from Mine 1 to the Sphere Factory's other input.
describe('the reported game (seed 2876741340, 3 players)', () => {
  // Played under rules 0.70: no free Leverage card at the round end (#63), two amounts of upgrades (#74).
  const was = ROUND_END_CARD.enabled;
  beforeAll(() => { ROUND_END_CARD.enabled = false; });
  afterAll(() => { ROUND_END_CARD.enabled = was; });
  const game = JSON.parse(readFileSync(new URL('./fixtures/belt-weaver-round-5.json', import.meta.url), 'utf8')) as {
    start: { seed: number; playerCount: 2 | 3 | 4 }; moves: Action[];
  };
  it('replays, and player 0\'s longest chain is 5: nobody holds Belt Weaver', () => {
    const s = asV071(() => game.moves.reduce((at, m, i) => {
      const r = applyAction(at, m);
      if (!r.ok) throw new Error(`move ${i + 1} refused: ${r.error.code}`);
      return r.state;
    }, createGame(game.start.seed, game.start.playerCount)));
    expect(s.belts.filter(b => b.ownerId === 0)).toHaveLength(9);
    expect(longestBeltChain(s, 0)).toBe(5);
    expect(s.players.map(p => p.bonusTesseracts.beltWeaver)).toEqual([false, false, false]);
  });
});
