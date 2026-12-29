// The boards the viewer shows (views): the pieces and belts of each, in the engine's own data
// shapes, and the loose things beside them. `board` and `late` are real games (../boards/make.ts);
// the others are laid out by hand here and need not be legal positions.

import type { Belt, BoardPiece, Buffer, PlayerId } from '../../../src/engine/state';
import type { Material } from '../../../src/engine/config';
import { adjAt } from '../../../src/engine/rules/flow';
import { hexNeighbours } from '../../../src/engine/rules/pieces';
import { PLAYER_COLOR_IDS, PLAYER_COLOR_NAME } from '../../../src/session/playerColors';
import { APOTHEM, HEX_RADIUS, axialToWorld, pieceCells, piecePlacement, pointRole, positionsWithRole, type Bounds, type Placement } from '../../../src/table/layout';
import boardJson from '../boards/board.json';
import lateJson from '../boards/late.json';
import { makeRng } from './noise';
import type { Design, PieceKind } from './types';

export interface BoardFile {
  readonly note: string;
  readonly mineCount: number;
  readonly board: readonly BoardPiece[];
  readonly belts: readonly Belt[];
  readonly players: readonly { readonly id: PlayerId; readonly meepleOnPieceId: string | null; readonly meepleSlotIndex: number | null }[];
}

/** A thing lying beside the board, at (x, z). */
export type Loose =
  | { what: 'controlModule'; n: number; owner: number }
  | { what: 'meeple'; owner: number }
  | { what: 'material'; m: Material }
  | { what: 'powerToken' } | { what: 'startingPlayer' } | { what: 'cardBack' }
  | { what: 'moduleTray'; owner: number; inTray: readonly number[] }
  | { what: 'die'; value: number };
export type Placed = Loose & { readonly x: number; readonly z: number; readonly yaw?: number };

export interface Stage extends BoardFile {
  /** Pieces moved off their hex place by this much (views that lay pieces out separately). */
  readonly shift: ReadonlyMap<string, { readonly x: number; readonly z: number }>;
  /** A forced variant, by piece id. */
  readonly variant: ReadonlyMap<string, number>;
  readonly loose: readonly Placed[];
  readonly labels: readonly { readonly x: number; readonly z: number; readonly text: string }[];
  /** Named parts of the view (focus=<name>). */
  readonly sections: ReadonlyMap<string, Bounds>;
  /** Millimetres of chain per piece of cargo (0: none). */
  readonly cargoEvery: number;
  /** The camera elevation this view starts with, in degrees. */
  readonly el: number;
}

export const VIEWS = ['lineup', 'board', 'late', 'belts', 'parts', 'owners', 'seams', 'joins'] as const;
export type View = typeof VIEWS[number];

export const KIND_NAME: Readonly<Record<PieceKind, string>> = {
  blank: 'Blank', plateFact: 'Plate Factory', sphereFact: 'Sphere Factory', tesseractFact: 'Tesseract Factory', powerPlant: 'Power Plant',
  'mine-1': 'Mine 1', 'mine-2': 'Mine 2', 'mine-3': 'Mine 3',
};

const NO_PLAYERS: BoardFile['players'] = [];
const none = { shift: new Map(), variant: new Map(), loose: [], labels: [], sections: new Map(), cargoEvery: 90, el: 45 } as const;

const buffer = (n: number, slots: readonly (Material | null)[] = [], teleporters: readonly (number | null)[] = []): Buffer | null =>
  (n === 0 ? null : { slots: Array.from({ length: n }, (_, i) => slots[i] ?? null), teleporters: teleporters as readonly (PlayerId | null)[] });

let nextId = 0;
interface Extra { claims?: readonly (readonly [owner: number, module: number])[]; input?: readonly (Material | null)[]; output?: Material; teleIn?: readonly (number | null)[]; teleOut?: number }
function piece(kind: PieceKind, q: number, r: number, rotation = 0, x: Extra = {}): BoardPiece {
  const mine = kind.startsWith('mine'), type = (mine ? 'mine' : kind) as BoardPiece['type'], id = mine ? kind : `${kind}-${nextId++}`;
  const count = (role: 'input_buffer' | 'output_buffer'): number => (mine ? 0 : positionsWithRole({ type, id }, role).length);
  return {
    id, type, coord: { q, r }, rotation,
    claims: (x.claims ?? []).map(([ownerId, controlModule]) => ({ ownerId: ownerId as PlayerId, controlModule })),
    input: buffer(count('input_buffer'), x.input, x.teleIn), output: buffer(count('output_buffer'), x.output ? [x.output] : [], x.teleOut !== undefined ? [x.teleOut] : []),
  };
}
let nextBelt = 0;
const belt = (p: BoardPiece, from: number, to: number, owner: number): Belt => ({ id: `b${nextBelt++}`, ownerId: owner as PlayerId, pieceId: p.id, fromPoint: from, toPoint: to });

/** Where a piece is drawn: its hex place, moved by the stage's shift. */
export function placeOf(stage: Pick<Stage, 'shift'>, p: BoardPiece): Placement {
  const pl = piecePlacement(p), s = stage.shift.get(p.id);
  return s ? { x: pl.x + s.x, z: pl.z + s.z, yaw: pl.yaw } : pl;
}

export function stageBounds(stage: Stage, ids?: ReadonlySet<string>): Bounds {
  const b: Bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  const grow = (x: number, z: number, rx: number, rz: number): void => {
    b.minX = Math.min(b.minX, x - rx); b.maxX = Math.max(b.maxX, x + rx); b.minZ = Math.min(b.minZ, z - rz); b.maxZ = Math.max(b.maxZ, z + rz);
  };
  for (const p of stage.board) {
    if (ids && !ids.has(p.id)) continue;
    const s = stage.shift.get(p.id) ?? { x: 0, z: 0 };
    for (const c of pieceCells(p)) { const w = axialToWorld(c); grow(w.x + s.x, w.z + s.z, APOTHEM, HEX_RADIUS); }
  }
  if (!ids) for (const l of stage.loose) { const r = l.what === 'moduleTray' ? [41, 72] as const : l.what === 'cardBack' ? [32, 44] as const : [14, 14] as const; grow(l.x, l.z, r[0], r[1]); }
  return b;
}

// ── lineup ──────────────────────────────────────────────────────────────────────────────────────

/** Pieces set out in rows, each at a hex place of its own far from the others, then moved to (x, z). */
function lineup(design: Design | null): Stage {
  const board: BoardPiece[] = [], shift = new Map<string, { x: number; z: number }>(), variant = new Map<string, number>(), labels: { x: number; z: number; text: string }[] = [];
  const rows: PieceKind[][] = [['blank'], ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant'], ['mine-1', 'mine-2', 'mine-3']];
  let z = 0;
  const row = (items: { kind: PieceKind; v: number; n: number }[]): void => {
    const width = (k: PieceKind): number => (k.startsWith('mine') ? 137.7 : 68.85), gap = 13;
    let x = -(items.reduce((s, i) => s + width(i.kind), 0) + gap * (items.length - 1)) / 2;
    for (const it of items) {
      const p = piece(it.kind, board.length * 5, 60);
      // Mines have fixed ids; further variants of one need another (it is still drawn as that mine).
      const cx = x + width(it.kind) / 2, pl = piecePlacement(p);
      board.push(p); shift.set(p.id, { x: cx - pl.x, z: z - pl.z }); variant.set(p.id, it.v);
      labels.push({ x: cx, z: z + HEX_RADIUS + 3, text: KIND_NAME[it.kind] + (it.n > 1 ? ` ${it.v + 1}` : '') });
      x += width(it.kind) + gap;
    }
    z += HEX_RADIUS * 2 + 24;
  };
  for (const kinds of rows) {
    const items = kinds.flatMap(kind => { const n = kind.startsWith('mine') ? 1 : Math.max(1, design?.variants[kind] ?? 1); return Array.from({ length: n }, (_, v) => ({ kind, v, n })); });
    for (let i = 0; i < items.length; i += 6) row(items.slice(i, i + 6));
  }
  return { ...none, note: 'Every piece', mineCount: 1, board, belts: [], players: NO_PLAYERS, shift, variant, labels, el: 52 };
}

// ── belts ───────────────────────────────────────────────────────────────────────────────────────

/** Belts on a building, as [from, to]: straight across, curved, two crossing, as many as fit. */
const ACROSS: Readonly<Record<'plateFact' | 'sphereFact' | 'tesseractFact' | 'powerPlant', readonly (readonly (readonly [number, number])[])[]>> = {
  plateFact: [[[2, 9]], [[3, 11]], [[2, 9], [5, 10]], [[3, 8], [4, 11], [2, 9], [5, 10]]],
  sphereFact: [[[5, 10]], [[3, 11]], [[3, 9], [5, 10]], [[4, 11], [3, 9], [5, 10]]],
  tesseractFact: [[[3, 9]], [[3, 10]], [[3, 9], [4, 10]], [[4, 9], [3, 10]]],
  powerPlant: [[[3, 8]], [[4, 9]], [[4, 11], [3, 9]], [[2, 10], [5, 9], [3, 8], [4, 11]]],
};

function beltsView(): Stage {
  const board: BoardPiece[] = [], belts: Belt[] = [];
  const kinds = ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant'] as const;
  const turns = [[0, 1, 2, 0], [0, 5, 0, 3], [0, 0, 4, 1], [0, 2, 3, 0]] as const;
  const full: Record<string, Extra> = {
    plateFact: { input: ['ore'], output: 'plate' }, sphereFact: { input: ['ore', 'plate'], output: 'sphere' },
    tesseractFact: { input: ['ore', 'plate', 'sphere'], output: 'tesseract' }, powerPlant: { input: ['plate'] },
  };
  // Sixteen buildings, three to a row, a blank between each two; mines above and below the block.
  const spots: { q: number; r: number }[] = [];
  kinds.forEach((kind, row) => {
    for (let c = 0; c < 4; c++) {
      const n = row * 4 + c, r = Math.floor(n / 3), q = (n % 3) * 2 + (r % 2) - Math.floor(r / 2), claims = Array.from({ length: c }, (_, i) => [(row + i) % 4, [3, 9, 6, 12, 7, 18, 5, 10][(row * 3 + c + i * 5) % 8]!] as const);
      const x = full[kind]!;
      spots.push({ q, r });
      const p = piece(kind, q, r, turns[row]![c]!, { claims, ...(c % 2 === 1 ? x : c === 2 ? { ...x, teleIn: [row], teleOut: (row + 1) % 4 } : {}) });
      board.push(p);
      ACROSS[kind][c]!.forEach(([a, b], i) => belts.push(belt(p, a, b, (c + i + row) % 4)));
    }
  });
  const blanks: BoardPiece[] = [];
  for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
    const q = c - Math.floor(r / 2);
    if (!spots.some(s => s.q === q && s.r === r)) blanks.push(piece('blank', q, r, (r * 2 + c) % 6));
  }
  // The mines hug the block; their second hexes point away from it.
  const mines = [piece('mine-1', 1, -1, 0), piece('mine-2', 4, -1, 0), piece('mine-3', -2, 6, 0)];
  board.push(...blanks, ...mines);
  for (const [q, r] of [[3, -1], [0, 6]] as const) { const b = piece('blank', q, r, 0); blanks.push(b); board.push(b); }
  // Blanks join what lies round them: every belt end, input, output and mine exit that faces a
  // blank gets a belt there, joined in pairs; an odd one runs on to a free point.
  const rng = makeRng(12);
  const used = new Set(belts.flatMap(b => [`${b.pieceId}:${b.fromPoint}`, `${b.pieceId}:${b.toPoint}`]));
  for (let pass = 0; pass < 2; pass++) for (const b of blanks) {
    const free = Array.from({ length: 12 }, (_, i) => i).filter(i => !used.has(`${b.id}:${i}`));
    const wanted = free.filter(i => {
      const n = adjAt(b.coord, b.rotation ?? 0, i, board);
      if (!n) return false;
      const role = pointRole(n.piece, n.pos);
      return used.has(`${n.piece.id}:${n.pos}`) || role === 'input_buffer' || role === 'output_buffer' || (role === 'ore_output' && rng() < 0.45);
    });
    const apart = (a: number, c: number): boolean => { const d = Math.abs(a - c); return Math.min(d, 12 - d) > 2; };
    let onIt = belts.filter(x => x.pieceId === b.id).length;
    while (wanted.length > 0 && onIt < 4) {
      const a = wanted.shift()!;
      const others = wanted.filter(w => apart(a, w)).sort((x, y) => Math.abs(6 - Math.min(Math.abs(a - x), 12 - Math.abs(a - x))) - Math.abs(6 - Math.min(Math.abs(a - y), 12 - Math.abs(a - y))));
      const rest = free.filter(w => apart(a, w) && !used.has(`${b.id}:${w}`) && !wanted.includes(w));
      const c = others[0] ?? rest[Math.floor(rng() * rest.length)];
      if (c === undefined) continue;
      if (wanted.includes(c)) wanted.splice(wanted.indexOf(c), 1);
      // The colour of the belt it goes on from, where there is one.
      const n = adjAt(b.coord, b.rotation ?? 0, a, board);
      const from = n && belts.find(x => x.pieceId === n.piece.id && (x.fromPoint === n.pos || x.toPoint === n.pos));
      belts.push(belt(b, a, c, from ? from.ownerId : Math.floor(rng() * 4)));
      used.add(`${b.id}:${a}`); used.add(`${b.id}:${c}`);
      onIt++;
    }
  }
  return { ...none, note: 'Belts across every kind of building', mineCount: 1, board, belts, players: [{ id: 0, meepleOnPieceId: board[4]!.id, meepleSlotIndex: null }, { id: 1, meepleOnPieceId: 'mine-3', meepleSlotIndex: 1 }, { id: 2, meepleOnPieceId: board[9]!.id, meepleSlotIndex: null }], cargoEvery: 75 };
}

// ── parts ───────────────────────────────────────────────────────────────────────────────────────

function partsView(): Stage {
  const board: BoardPiece[] = [], belts: Belt[] = [], loose: Placed[] = [], labels: { x: number; z: number; text: string }[] = [];
  const shift = new Map<string, { x: number; z: number }>(), sections = new Map<string, Bounds>();
  let far = 0;
  /** Pieces that touch, given with hex places from (0, 0), set down with that place at (x, z). */
  const set = (x: number, z: number, ps: readonly BoardPiece[], text?: string): readonly BoardPiece[] => {
    far += 12;
    const moved = ps.map(p => ({ ...p, coord: { q: p.coord.q + far * 2, r: p.coord.r - far } }));
    const o = axialToWorld({ q: far * 2, r: -far });
    for (const p of moved) { board.push(p); shift.set(p.id, { x: x - o.x, z: z - o.z }); }
    if (text) labels.push({ x: x + 34.4 * (Math.max(...ps.map(p => p.coord.q)) + 0), z: z + HEX_RADIUS + 3, text });
    return moved;
  };
  // Belts.
  const one = (x: number, z: number, list: readonly (readonly [number, number, number])[], text: string): void => {
    const [p] = set(x, z, [piece('blank', 0, 0)], text);
    for (const [a, b, o] of list) belts.push(belt(p!, a, b, o));
  };
  one(0, 0, [[1, 6, 0]], 'Straight');
  one(82, 0, [[1, 9, 1]], 'Curved');
  one(164, 0, [[1, 6, 0], [2, 9, 1]], 'Crossing');
  one(246, 0, [[0, 7, 1], [3, 8, 0], [5, 10, 1]], 'Three belts');
  const chain = set(0, 100, [piece('blank', 0, 0), piece('blank', 1, 0), piece('blank', 2, 0), piece('blank', 3, 0)], 'A chain of 3, its ends loose');
  belts.push(belt(chain[0]!, 2, 6, 0), belt(chain[1]!, 1, 7, 0), belt(chain[2]!, 0, 4, 0));
  sections.set('belts', { minX: -36, maxX: 282, minZ: -42, maxZ: 152 });

  // Buildings with 0 to 3 Control Modules.
  const kinds = ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant'] as const;
  kinds.forEach((k, i) => {
    for (let n = 0; n < 4; n++) {
      const claims = ([[i % 4, 3 + i], [(i + 1) % 4, 9 + i], [(i + 2) % 4, 6 + i * 3]] as const).slice(0, n);
      set(350 + 34.4 + n * 80, i * 98, [piece(k, 0, 0, 0, { claims })], i === 3 ? `${n} Control Module${n === 1 ? '' : 's'}` : undefined);
    }
  });
  sections.set('buildings', { minX: 348, maxX: 662, minZ: -42, maxZ: 340 });

  // The small parts.
  const at = (x: number, z: number, l: Loose, text?: string, yaw = 0): void => { loose.push({ ...l, x, z, yaw } as Placed); if (text) labels.push({ x, z: z + 13, text }); };
  const y0 = 188;
  [1, 6, 9, 12, 18].forEach((n, i) => at(-24 + i * 23, y0, { what: 'controlModule', n, owner: i % 4 }));
  labels.push({ x: 22, z: y0 + 12, text: 'Control Modules' });
  for (let i = 0; i < 6; i++) at(-24 + i * 24, y0 + 40, { what: 'meeple', owner: i });
  labels.push({ x: 36, z: y0 + 53, text: 'The six player colours' });
  for (let i = 0; i < 6; i++) at(-24 + i * 24, y0 + 74, { what: 'controlModule', n: [2, 4, 8, 11, 15, 17][i]!, owner: i });
  (['ore', 'plate', 'sphere', 'tesseract'] as const).forEach((m, i) => at(-22 + i * 24, y0 + 106, { what: 'material', m }, { ore: 'Ore', plate: 'Plate', sphere: 'Sphere', tesseract: 'Tesseract' }[m]));
  at(82, y0 + 106, { what: 'powerToken' }, 'Power Token');
  at(124, y0 + 100, { what: 'startingPlayer' });
  labels.push({ x: 124, z: y0 + 121, text: 'Starting player' });
  at(104, y0 - 4, { what: 'die', value: 5 }, undefined, 0.3); at(128, y0 + 2, { what: 'die', value: 2 }, undefined, -0.25);
  at(184, y0 + 44, { what: 'cardBack' });
  labels.push({ x: 184, z: y0 + 91, text: 'Leverage card' });
  at(272, y0 + 66, { what: 'moduleTray', owner: 0, inTray: [2, 3, 6, 7, 10, 11, 13, 15, 18] });
  labels.push({ x: 272, z: y0 + 140, text: 'Control Module tray' });
  // Teleporters on an input and on an output.
  set(0, y0 + 184, [piece('plateFact', 0, 0, 0, { claims: [[0, 5]], input: ['ore'], teleIn: [0], teleOut: 0, output: 'plate' })], 'Teleporter on input and output');
  set(82, y0 + 184, [piece('tesseractFact', 0, 0, 0, { claims: [[1, 7]], input: ['ore', 'plate', 'sphere'], output: 'tesseract', teleIn: [null, 1] })], 'Teleporter on input 2');
  set(164, y0 + 184, [piece('sphereFact', 0, 0, 0, { claims: [[2, 8]], input: ['ore', 'plate'], output: 'sphere' })], 'With meeple and material');
  sections.set('small', { minX: -40, maxX: 320, minZ: 168, maxZ: 422 });
  const meepled = board[board.length - 1]!.id;
  return { ...none, note: 'Every part', mineCount: 1, board, belts, players: [{ id: 2, meepleOnPieceId: meepled, meepleSlotIndex: null }], shift, loose, labels, sections, cargoEvery: 40 };
}

// ── owners ──────────────────────────────────────────────────────────────────────────────────────

/** Whose a building is: every kind unclaimed and claimed by each of the six players; and Power Plants at work, with what stands on them and belts under them. */
function ownersView(): Stage {
  const board: BoardPiece[] = [], belts: Belt[] = [], labels: { x: number; z: number; text: string }[] = [];
  const shift = new Map<string, { x: number; z: number }>(), sections = new Map<string, Bounds>();
  let far = 0;
  const set = (x: number, z: number, p0: BoardPiece, text?: string): BoardPiece => {
    far += 12;
    const p = { ...p0, coord: { q: far * 2, r: -far } }, o = axialToWorld(p.coord);
    board.push(p); shift.set(p.id, { x: x - o.x, z: z - o.z });
    if (text) labels.push({ x, z: z + HEX_RADIUS + 3, text });
    return p;
  };
  const kinds = ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant'] as const;
  kinds.forEach((k, i) => {
    for (let c = 0; c < 7; c++) set(c * 80, i * 98, piece(k, 0, 0, 0, c === 0 ? {} : { claims: [[c - 1, [3, 8, 5, 11, 6, 9][c - 1]!]] }), i === 3 ? (c === 0 ? 'Nobody\'s' : PLAYER_COLOR_NAME[PLAYER_COLOR_IDS[c - 1]!]) : undefined);
  });
  sections.set('colours', { minX: -38, maxX: 518, minZ: -42, maxZ: 346 });

  // Power Plants at work.
  const z = 4 * 98 + 30, on = (p: BoardPiece, list: readonly (readonly [number, number, number])[]): void => { for (const [a, b, o] of list) belts.push(belt(p, a, b, o)); };
  const a = set(0, z, piece('powerPlant', 0, 0, 0, { claims: [[1, 8]], input: ['ore'] }), 'Material and a meeple');
  const b = set(80, z, piece('powerPlant', 0, 0, 0, { claims: [[0, 5], [0, 9], [0, 12]], input: ['plate'], teleIn: [0] }), 'Three Control Modules, a Teleporter');
  const c = set(160, z, piece('powerPlant', 0, 0, 0, { claims: [[3, 7]], input: ['sphere'] }), 'A belt under it');
  on(c, [[3, 8, 3]]);
  const d = set(240, z, piece('powerPlant', 0, 0, 0, { claims: [[2, 6], [2, 10]], input: ['ore'] }), 'Two belts that cross');
  on(d, [[4, 11, 2], [3, 9, 1]]);
  const e = set(320, z, piece('powerPlant', 0, 0, 0, { claims: [[4, 4]] }), 'Four belts');
  on(e, [[2, 10, 4], [5, 9, 0], [3, 8, 1], [4, 11, 3]]);
  const f = set(400, z, piece('powerPlant', 0, 0, 0), 'Along the whole field');
  on(f, [[2, 5, 5]]);
  const g = set(480, z, piece('powerPlant', 0, 0, 0, { claims: [[5, 12]] }), 'Along the yard: the field is whole');
  on(g, [[8, 11, 5]]);
  sections.set('plants', { minX: -38, maxX: 518, minZ: z - 42, maxZ: z + 52 });
  const players = [{ id: 1, meepleOnPieceId: a.id }, { id: 0, meepleOnPieceId: b.id }, { id: 2, meepleOnPieceId: d.id }].map(m => ({ id: m.id as PlayerId, meepleOnPieceId: m.meepleOnPieceId, meepleSlotIndex: null }));
  return { ...none, note: 'Whose a building is', mineCount: 1, board, belts, players, shift, labels, sections, cargoEvery: 0, el: 48 };
}

// ── seams ───────────────────────────────────────────────────────────────────────────────────────

function seams(): Stage {
  const rng = makeRng(5), board: BoardPiece[] = [], taken = new Set<string>();
  const add = (p: BoardPiece): void => { board.push(p); for (const c of pieceCells(p)) taken.add(`${c.q},${c.r}`); };
  add(piece('mine-1', 1, 1, 0)); add(piece('mine-2', 3, 3, 3)); add(piece('mine-3', 0, 3, 5));
  const bag: PieceKind[] = ['blank', 'plateFact', 'blank', 'sphereFact', 'blank', 'tesseractFact', 'blank', 'powerPlant'];
  let i = 0;
  for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) {
    const q = c - Math.floor(r / 2);
    if (taken.has(`${q},${r}`)) continue;
    add(piece(bag[i++ % bag.length]!, q, r, Math.floor(rng() * 6)));
  }
  return { ...none, note: 'Edges against edges', mineCount: 3, board, belts: [], players: NO_PLAYERS, el: 90 };
}

// ── joins ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Every pair of ways that can meet at an edge, at least once: belts, inputs (straight and slanted),
 * outputs, and all exits of Mine 1. Sections (focus=): `mine-belts`, `mine-buildings`, `buildings`
 * (output or input against input), `belts` (belts into inputs and out of outputs), `ends` (where a
 * belt's end is joined, and where it is not).
 */
function joins(): Stage {
  const board: BoardPiece[] = [], belts: Belt[] = [], labels: { x: number; z: number; text: string }[] = [];
  const shift = new Map<string, { x: number; z: number }>(), sections = new Map<string, Bounds>();
  let far = 0;
  /** Pieces that touch, given with hex places from (0, 0), set down with that place at (x, z). */
  const set = (x: number, z: number, ps: readonly BoardPiece[], text?: string): readonly BoardPiece[] => {
    far += 14;
    const o = axialToWorld({ q: far * 2, r: -far }), moved = ps.map(p => ({ ...p, coord: { q: p.coord.q + far * 2, r: p.coord.r - far } }));
    for (const p of moved) { board.push(p); shift.set(p.id, { x: x - o.x, z: z - o.z }); }
    if (text) labels.push({ x: x + 34.4 * Math.max(...ps.map(p => p.coord.q)), z: z + HEX_RADIUS + 3 + 59.6 * Math.max(...ps.map(p => p.coord.r)), text });
    return moved;
  };
  const section = (name: string, minX: number, maxX: number, minZ: number, maxZ: number): void => { sections.set(name, { minX, maxX, minZ, maxZ }); };
  /** The turn that brings the edge of position `pos` to the right (or left) side of a single-hex piece. */
  const right = (pos: number): number => (9 - Math.floor(pos / 2)) % 6, left = (pos: number): number => (6 - Math.floor(pos / 2)) % 6;
  const own = (): Extra => ({ claims: [[0, 5]] });

  // Mine 1 with a belt at every one of its thirteen exits, straight ones and curved ones in turn.
  const ringOf = (m: BoardPiece): { q: number; r: number }[] => {
    const cells = pieceCells(m), out: { q: number; r: number }[] = [];
    for (const c of cells) for (const n of hexNeighbours(c)) if (![...cells, ...out].some(o => o.q === n.q && o.r === n.r)) out.push({ q: n.q, r: n.r });
    return out;
  };
  const mineA = piece('mine-1', 0, 0, 0);
  const first = set(0, 0, [mineA, ...ringOf(mineA).map(c => piece('blank', c.q, c.r, 0))], 'Mine 1: a belt at every exit');
  first.slice(1).forEach((b, k) => {
    for (let i = 0; i < 12; i++) {
      const n = adjAt(b.coord, 0, i, first);
      if (!n || pointRole(n.piece, n.pos) !== 'ore_output') continue;
      belts.push(belt(b, i, (i + (i % 2 ? [5, 3, 4][k % 3]! : [7, 9, 8][k % 3]!)) % 12, k % 4));
    }
  });
  section('mine-belts', -72, 142, -104, 104);

  // Mine 1 again, with buildings against its exits, each turned so that a certain input faces one.
  const mineB: BoardPiece = { ...piece('mine-1', 0, 0, 0), id: 'mine-1b' };
  const met = (kind: PieceKind, c: { q: number; r: number }, want: number): BoardPiece => {
    const p = piece(kind, c.q, c.r, 0, own());
    let best = p, score = -1;
    for (let rot = 0; rot < 6; rot++) {
      let n = 0;
      positionsWithRole(p, 'input_buffer').forEach((pos, slot) => { const a = adjAt(p.coord, rot, pos, [mineB]); if (a && pointRole(a.piece, a.pos) === 'ore_output') n += slot === want ? 3 : 1; });
      if (n > score) { score = n; best = { ...p, rotation: rot }; }
    }
    return best;
  };
  const guests: readonly (readonly [PieceKind, number])[] = [['sphereFact', 1], ['tesseractFact', 2], ['plateFact', 0], ['sphereFact', 1], ['powerPlant', 0], ['tesseractFact', 1], ['sphereFact', 0], ['tesseractFact', 2]];
  set(290, 0, [mineB, ...ringOf(mineB).map((c, i) => met(...([guests[i % 8]![0], c, guests[i % 8]![1]] as const)))], 'Mine 1: buildings at its exits');
  section('mine-buildings', 218, 432, -104, 104);

  // Building against building.
  const pairs: readonly (readonly [PieceKind, number, PieceKind, number, string])[] = [
    ['plateFact', 7, 'plateFact', 0, 'Output, an input that cannot use it'], ['plateFact', 7, 'sphereFact', 2, 'Output, slanted input'], ['sphereFact', 7, 'tesseractFact', 2, 'Output, slanted input'],
    ['tesseractFact', 11, 'powerPlant', 0, 'Two inputs'], ['tesseractFact', 11, 'sphereFact', 2, 'Two inputs'],
  ];
  pairs.forEach(([a, pa, b, pb, text], i) => {
    set(-34 + (i % 3) * 158, 172 + Math.floor(i / 3) * 104, [piece(a, 0, 0, right(pa), own()), piece(b, 1, 0, left(pb), own())], text);
  });
  // Two Mines, exits against exits, and belts at the end of a Mine that has no exits there.
  const m2 = piece('mine-2', 0, 0, 0), dir = pieceCells(m2)[1]!;
  const lean = set(-34 + 2 * 158 + 172, 276, [m2, { ...piece('mine-3', -dir.q, -dir.r, 0), rotation: 1 }, piece('blank', dir.q * 2, dir.r * 2)], 'Two Mines; belts at an end without exits')[2]!;
  belts.push(belt(lean, 0, 7, 2), belt(lean, 1, 4, 0));
  section('buildings', -72, 632, 128, 320);

  // Belts into every kind of input, and out of an output: straight and curved.
  const into: readonly (readonly [PieceKind, number, number, string])[] = [
    ['plateFact', 0, 5, 'Straight belt, input'], ['plateFact', 0, 3, 'Curved belt, input'], ['sphereFact', 2, 5, 'Sphere, input 2'], ['sphereFact', 2, 9, 'Sphere, input 2, curved'],
    ['tesseractFact', 2, 3, 'Tesseract, input 2'], ['tesseractFact', 11, 7, 'Tesseract, input 3'], ['tesseractFact', 11, 9, 'Tesseract, input 3, curved'], ['powerPlant', 0, 8, 'Power Plant'],
    ['sphereFact', 7, 7, 'Output, straight belt'], ['tesseractFact', 7, 9, 'Output, curved belt'], ['plateFact', 7, 4, 'Output, belt curved back'],
  ];
  into.forEach(([kind, pos, step, text], i) => {
    // The blank lies left of an input, right of an output.
    const x = -34 + (i % 4) * 158, z = 400 + Math.floor(i / 4) * 104;
    const here = pos === 7 ? set(x, z, [piece(kind, 0, 0, right(pos), own()), piece('blank', 1, 0)], text) : set(x, z, [piece('blank', 0, 0), piece(kind, 1, 0, left(pos), own())], text);
    const b = here.find(p => p.type === 'blank')!;
    const at = Array.from({ length: 12 }, (_, k) => k).find(k => { const n = adjAt(b.coord, 0, k, here); return n?.pos === pos; })!;
    belts.push(belt(b, at, (at + step) % 12, 0));
  });
  section('belts', -72, 546, 356, 652);

  // Ends: joined to the same player's belt; loose; at another player's belt; at a building only another player has claimed; at nobody's; at a point where nothing attaches.
  const row = (k: number, text: string, pieces: readonly BoardPiece[]): readonly BoardPiece[] => set(-34 + (k % 4) * 158, 712 + Math.floor(k / 4) * 104, pieces, text);
  const blank2 = (): BoardPiece[] => [piece('blank', 0, 0), piece('blank', 1, 0)];
  const a = row(0, 'Joined', blank2()); belts.push(belt(a[0]!, 1, 6, 0), belt(a[0]!, 10, 7, 0), belt(a[1]!, 1, 9, 0), belt(a[1]!, 0, 5, 0));
  const b = row(1, 'Loose', blank2()); belts.push(belt(b[0]!, 1, 6, 0), belt(b[0]!, 10, 7, 0));
  const c = row(2, 'Two players', blank2()); belts.push(belt(c[0]!, 1, 6, 0), belt(c[1]!, 1, 9, 1));
  const d = row(3, "Another player's building", [piece('blank', 0, 0), piece('plateFact', 1, 0, 0, { claims: [[1, 7]] })]); belts.push(belt(d[0]!, 0, 7, 0), belt(d[0]!, 9, 6, 0));
  const e = row(4, "Nobody's building", [piece('blank', 0, 0), piece('sphereFact', 1, 0, 0)]); belts.push(belt(e[0]!, 0, 7, 0), belt(e[0]!, 2, 6, 1));
  section('ends', -72, 546, 668, 860);
  return { ...none, note: 'Every pair of ways that can meet', mineCount: 3, board, belts, players: NO_PLAYERS, shift, labels, sections, cargoEvery: 0, el: 60 };
}

export function makeStage(view: View, design: Design | null): Stage {
  nextId = 0; nextBelt = 0;
  switch (view) {
    case 'lineup': return lineup(design);
    case 'board': return { ...none, ...(boardJson as unknown as BoardFile) };
    case 'late': return { ...none, ...(lateJson as unknown as BoardFile), cargoEvery: 160 };
    case 'belts': return beltsView();
    case 'parts': return partsView();
    case 'owners': return ownersView();
    case 'seams': return seams();
    case 'joins': return joins();
  }
}
