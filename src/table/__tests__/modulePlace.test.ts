// Where a building's Control Modules lie on its tile (modulePlace.ts): never under a belt. The belts
// are measured on the chain as it is drawn (the belt model bent along its curve, no WebGL).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { createGame } from '../../engine/rules/setup';
import { makeBuffers } from '../../engine/rules/pieces';
import { PIECE_TEMPLATES } from '../../engine/config';
import type { Belt, BoardPiece, GameState, PieceType } from '../../engine/state';
import { Animator } from '../animator';
import { createBotGame } from '../botGame';
import { parseGlb } from '../glb';
import {
  APOTHEM, BELT_THICKNESS, MODULE_SIZE, TILE_TOP, VIEW_ELEVATION, boardBounds, bufferSlotWorld, buildingMeepleWorld, claimLayout, edgeNormal,
  piecePlacement, pointWorld, sideLayout, teleporterPlacement, worldToModel, type XZ,
} from '../layout';
import {
  MODULE_MIN_SCALE, MODULE_THICKNESS, liftOverModules, moduleReach, modulePlace, modulePose, moduleSpot, onModule,
} from '../modulePlace';
import { boardCandidates } from '../pick';
import { bendBelts } from '../scene';
import { DUR, planTransition } from '../transition';

const TYPES = ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant'] as const;
type Building = (typeof TYPES)[number];

const MODELS = join(__dirname, '..', '..', '..', 'public', 'models');
const load = (n: string): ReturnType<typeof parseGlb> => parseGlb(new Uint8Array(readFileSync(join(MODELS, `${n}.glb`))));
const beltModel = ((): THREE.BufferGeometry => {
  const p = load('belt')[0]!;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p.positions), 3));
  if (p.indices) g.setIndex(new THREE.BufferAttribute(new Uint32Array(p.indices), 1));
  return g;
})();

/** A small seeded stream (tests only). */
function stream(seed: number): (n: number) => number {
  let s = seed;
  return (n) => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return (s >> 8) % n; };
}

function building(type: Building, rotation: number, n: number, tele = 0, id = 'b'): BoardPiece {
  const b = makeBuffers(type as PieceType);
  const put = (buf: typeof b.input, bit: number): typeof b.input => (buf ? { ...buf, teleporters: buf.slots.map((_, i) => ((tele >> (bit + i)) & 1 ? 0 : null)) } : buf);
  return {
    id, type, coord: { q: 1, r: -1 }, rotation, claims: Array.from({ length: n }, (_, k) => ({ ownerId: 0, controlModule: k + 4 })),
    input: put(b.input, 0), output: put(b.output, 3),
  } as BoardPiece;
}

const freePoints = (type: Building): number[] => PIECE_TEMPLATES[type].points.filter(p => p.enabled && p.role === 'belt').map(p => p.position);
/** Two points a belt may join: more than two apart round the tile. */
const joinable = (a: number, b: number): boolean => Math.min((a - b + 12) % 12, (b - a + 12) % 12) > 2;

/** Up to `k` belts on legal pairs of points, none sharing a point. */
function belts(type: Building, k: number, rnd: (n: number) => number, id = 'b'): Belt[] {
  const free = freePoints(type), out: Belt[] = [];
  for (let t = 0; t < 60 && out.length < k; t++) {
    const a = free[rnd(free.length)], c = free[rnd(free.length)];
    if (a === undefined || c === undefined || a === c || !joinable(a, c)) continue;
    out.push({ id: `x${out.length}`, ownerId: 0, pieceId: id, fromPoint: a, toPoint: c });
    free.splice(free.indexOf(a), 1); free.splice(free.indexOf(c), 1);
  }
  return out;
}

interface Case { piece: BoardPiece; belts: Belt[]; label: string }
/** Every building type, rotation, 1-3 modules and 1-4 belts; with and without Teleporters. */
const CASES: Case[] = TYPES.flatMap((type, t) => [0, 1, 2, 3, 4, 5].flatMap(rotation => [1, 2, 3].flatMap(n => [1, 2, 3, 4].flatMap(k => [0, 1].map(v => {
  const rnd = stream(1 + v + 2 * (k + 5 * (n + 4 * (rotation + 6 * t))));
  const tele = v === 0 ? 0 : 1 + rnd(15);
  const bs = belts(type, k, rnd);
  return { piece: building(type, rotation, n, tele), belts: bs, label: `${type} r${rotation} n${n} t${tele} ${bs.map(b => `${b.fromPoint}-${b.toPoint}`).join(',')}` };
})))));

const ANGLES = Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6);

/** Whether (x, z) is over a module turned by az: a square with corners rounded by 2 mm (at full size). */
function overModule(m: { x: number; z: number; s: number }, az: number, x: number, z: number): boolean {
  const dx = x - m.x, dz = z - m.z, h = (MODULE_SIZE / 2) * m.s, c = Math.cos(az), s = Math.sin(az);
  const u = Math.abs(dx * c - dz * s), v = Math.abs(dx * s + dz * c), k = h - 2 * m.s;
  return u < h && v < h && (u < k || v < k || Math.hypot(u - k, v - k) < 2 * m.s);
}

/** Throws when the drawn belts of `belts` on `piece` cover one of its modules, or hide its number at the usual view, at one of the camera angles. */
function checkReadable(piece: BoardPiece, on: Belt[], label: string, angles: readonly number[] = ANGLES): void {
  const pos = bendBelts(beltModel, { belts: on, board: [piece] }, () => new THREE.Color(), on, new Map()).getAttribute('position');
  const clear = moduleSpot({ belts: on }, piece).kind !== 'onTop';
  // Only the parts of the belts near the modules matter.
  const at = modulePlace({ belts: on }, piece), reach = moduleReach(piece.claims.length) * at.s + 6;
  const near = Array.from({ length: pos.count }, (_, v) => v).filter(v => pos.getY(v) > TILE_TOP - 0.5 && Math.hypot(pos.getX(v) - at.x, pos.getZ(v) - at.z) < reach);
  for (const az of angles) {
    for (let i = 0; i < piece.claims.length; i++) {
      const m = modulePose({ belts: on }, piece, i, az);
      const face = m.y + MODULE_THICKNESS * m.s;
      // The number itself: its figures take about 60 % of the module's width.
      const numeral = { ...m, s: m.s * 0.6 };
      for (const v of near) {
        const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
        if (overModule(m, az, x, z)) {
          if (clear) throw new Error(`${label}: a belt crosses module ${i}`);
          if (y > m.y) throw new Error(`${label}: a belt ${(y - m.y).toFixed(2)} mm above the underside of module ${i}`);
        }
        // Seen from the viewer's side, a point above the face hides what lies behind it.
        const d = y - face;
        if (d <= 0) continue;
        const back = d / Math.tan(VIEW_ELEVATION);
        if (overModule(numeral, az, x - Math.sin(az) * back, z - Math.cos(az) * back)) throw new Error(`${label}: a belt hides the number of module ${i} at ${Math.round((az * 180) / Math.PI)} degrees`);
      }
    }
  }
}

describe('the place of the Control Modules on a building', () => {
  it('is never under a belt: no drawn belt is higher than a module where they meet, nor hides its number, at any camera angle', { timeout: 60000 }, () => {
    for (const c of CASES) checkReadable(c.piece, c.belts, c.label);
  });

  it('keeps today\'s place in the middle while no belt comes near, and only then', () => {
    for (const type of TYPES) for (const n of [1, 2, 3]) {
      const p = building(type, 2, n);
      expect(moduleSpot({ belts: [] }, p)).toEqual({ kind: 'middle', x: 0, z: 0, scale: 1, up: 0 });
      const c = piecePlacement(p);
      expect(modulePlace({ belts: [] }, p)).toEqual({ x: c.x, y: TILE_TOP, z: c.z, s: 1 });
      const lay = claimLayout(n);
      for (const [i, o] of lay.offsets.entries()) {
        const m = modulePose({ belts: [] }, p, i, 0);
        expect([m.x, m.z, m.s]).toEqual([expect.closeTo(c.x + o.x, 9), expect.closeTo(c.z + o.z, 9), lay.scale]);
      }
    }
    // A short belt round a corner of the tile leaves a single module where it is.
    const p = building('plateFact', 0, 1);
    const kind = (fromPoint: number, toPoint: number): string => moduleSpot({ belts: [{ id: 'c', ownerId: 0, pieceId: 'b', fromPoint, toPoint }] }, p).kind;
    expect([kind(2, 11), kind(5, 8), kind(2, 8), kind(3, 9)]).toEqual(['middle', 'middle', 'clear', 'clear']);
  });

  it('is inside the tile, no smaller than allowed, and clear of the stubs\' material, the Teleporters, the meeple and the free belt holes when moved', () => {
    const seen = { middle: 0, clear: 0, onTop: 0 };
    for (const c of CASES) {
      const spot = moduleSpot({ belts: c.belts }, c.piece), at = modulePlace({ belts: c.belts }, c.piece);
      seen[spot.kind]++;
      expect(spot.scale, c.label).toBeGreaterThanOrEqual(MODULE_MIN_SCALE);
      expect(spot.scale, c.label).toBeLessThanOrEqual(1);
      expect(spot.up > 0, c.label).toBe(spot.kind === 'onTop');
      const r = moduleReach(c.piece.claims.length) * spot.scale;
      const mid = piecePlacement(c.piece);
      for (let e = 0; e < 6; e++) { const n = edgeNormal(e); expect((at.x - mid.x) * n.x + (at.z - mid.z) * n.z + r, c.label).toBeLessThan(APOTHEM); }
      if (spot.x === 0 && spot.z === 0) continue;
      const far = (p: XZ): number => Math.hypot(p.x - at.x, p.z - at.z);
      expect(far(buildingMeepleWorld(c.piece)), c.label).toBeGreaterThan(r + 11);
      for (const which of ['input', 'output'] as const) {
        const buf = c.piece[which];
        buf?.slots.forEach((_, i) => {
          expect(far(bufferSlotWorld(c.piece, which, i)), `${c.label} ${which} ${i}`).toBeGreaterThan(r + 5);
          if (buf.teleporters?.[i] !== null && buf.teleporters?.[i] !== undefined) expect(far(teleporterPlacement(c.piece, which, i)), `${c.label} ${which} ${i}`).toBeGreaterThan(r + 8); // and does not hide a number behind it
        });
      }
      const used = new Set(c.belts.flatMap(b => [b.fromPoint, b.toPoint]));
      for (const p of freePoints(c.piece.type as Building)) if (!used.has(p)) expect(far(pointWorld(c.piece, p)), `${c.label} hole ${p}`).toBeGreaterThan(r + 4);
    }
    // Every case is met.
    expect(Math.min(seen.middle, seen.clear, seen.onTop)).toBeGreaterThan(0);
  });

  it('follows from the state alone: the same in any order of asking, on any tile, and turned with it', () => {
    const ask = (list: readonly Case[]): Map<Case, string> => new Map(list.map(c => [c, JSON.stringify(moduleSpot({ belts: [...c.belts] }, { ...c.piece }))]));
    const a = ask(CASES), b = ask([...CASES].reverse());
    for (const c of CASES) expect(b.get(c)).toBe(a.get(c));
    for (const c of CASES.slice(0, 40)) {
      const other = { ...c.piece, id: 'z', coord: { q: -3, r: 4 }, rotation: ((c.piece.rotation ?? 0) + 1) % 6 };
      const bs = c.belts.map(x => ({ ...x, pieceId: 'z' }));
      const spot = moduleSpot({ belts: c.belts }, c.piece);
      expect(moduleSpot({ belts: bs }, other)).toEqual(spot);
      const w = modulePlace({ belts: bs }, other), m = worldToModel(piecePlacement(other), w.x, w.z);
      expect(m.x).toBeCloseTo(spot.x, 9);
      expect(m.z).toBeCloseTo(spot.z, 9);
    }
  });

  it('the measures it uses match the models', () => {
    const far = (n: string): number => Math.max(...load(n).flatMap(p => Array.from({ length: p.positions.length / 3 }, (_, i) => Math.hypot(p.positions[i * 3]!, p.positions[i * 3 + 2]!))));
    expect(moduleReach(1)).toBeGreaterThanOrEqual(far('control-module') - 0.01);
    expect(moduleReach(1)).toBeLessThan(far('control-module') + 0.1);
    expect(Math.max(...load('control-module').flatMap(p => [...p.positions].filter((_, i) => i % 3 === 1)))).toBeCloseTo(MODULE_THICKNESS, 2);
  });

  it('on boards of bot games no module is ever covered', { timeout: 60000 }, () => {
    const g = createBotGame(7, 4);
    let checked = 0;
    while (g.step()) {
      if (g.actions % 25 !== 0) continue;
      for (const p of g.state.board) {
        if (p.claims.length === 0) continue;
        const on = g.state.belts.filter(b => b.pieceId === p.id);
        if (on.length === 0) continue;
        checked++;
        checkReadable(p, on, `move ${g.actions} ${p.id}`, [0, Math.PI / 6]);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

// ── Everything that follows the place ─────────────────────────────────────────────────────────

/** A board with one Plate Factory (claimed) at the origin of nothing else, and belts over it. */
function staged(piece: BoardPiece, bs: Belt[]): GameState {
  const g = createGame(1, 2);
  return { ...g, board: [g.board.find(p => p.type === 'mine')!, piece], belts: bs, phase: 'actions', pendingFactoryOps: [] };
}
const across: Belt = { id: 'x', ownerId: 0, pieceId: 'b', fromPoint: 3, toPoint: 9 };

describe('what follows the place of the modules', () => {
  const p = building('plateFact', 0, 1);
  const before = staged(p, []), after = staged(p, [across]);

  it('a belt laid across them slides them away first, then drops; a belt taken away lets them back', () => {
    const plan = planTransition(before, after, []);
    const move = plan.steps.find(s => s.kind === 'regroup')!, belt = plan.steps.find(s => s.kind === 'belt')!;
    expect(move).toMatchObject({ pieceId: 'b', claims: [{ from: 0, to: 0 }], dur: DUR.regroup });
    expect(belt.at).toBeGreaterThan(move.at + move.dur / 2);
    const back = planTransition(after, before, []);
    const off = back.steps.find(s => s.kind === 'unbelt')!, home = back.steps.find(s => s.kind === 'regroup')!;
    expect(home.at).toBeGreaterThan(off.at);

    const a = new Animator(new THREE.Group(), () => new THREE.Color());
    a.start(before, after, plan.steps, 1, 0, sideLayout(boardBounds(after.board), 1));
    a.update(move.at);
    expect(a.claim('b', 0)).toMatchObject({ from: { piece: before.board[1], index: 0, t: 0 } });
    a.update(move.at + move.dur / 2);
    const mid = a.claim('b', 0) as { from: { t: number } };
    expect(mid.from.t).toBeCloseTo(0.5, 5);
    a.update(move.at + move.dur + 1);
    expect(a.claim('b', 0)).toBeNull();
    a.dispose();
  });

  it('nothing slides when no module has to move', () => {
    const far: Belt = { ...across, fromPoint: 2, toPoint: 11 };
    expect(planTransition(before, staged(p, [far]), []).steps.some(s => s.kind === 'regroup')).toBe(false);
    expect(planTransition(before, staged({ ...p, claims: [] }, [across]), []).steps.some(s => s.kind === 'regroup')).toBe(false);
  });

  it('a tap on a moved module means its building, on the belt the belt, and a lit target still wins', () => {
    const flat = (x: number, z: number): ReturnType<typeof boardCandidates> => boardCandidates(after, x, z, { x, z }, { x, z }, undefined, 0);
    const m = modulePose(after, p, 0, 0);
    expect(flat(m.x, m.z)[0]!.target).toEqual({ kind: 'piece', pieceId: 'b' });
    const mid = piecePlacement(p);
    expect(flat(mid.x, mid.z)[0]!.target).toEqual({ kind: 'belt', beltId: 'x' });
    // On top of the belts: the module is what is seen there, so its building is meant; the belt under it can still be picked where it is lit.
    const three = CASES.find(c => c.piece.type === 'tesseractFact' && c.piece.claims.length === 1 && c.belts.length === 1 && moduleSpot({ belts: c.belts }, c.piece).kind === 'onTop')!;
    const t = modulePose({ belts: three.belts }, three.piece, 0, 0);
    const c = boardCandidates({ board: [three.piece], belts: three.belts }, t.x, t.z, undefined, undefined, undefined, 0);
    expect(c[0]!.target.kind).toBe('piece');
    // In the middle, as ever: nothing special about the module.
    expect(onModule(before, p, 0, () => mid)).toBe(false);
  });

  it('material travelling along a belt under the modules passes over them', () => {
    const three = CASES.find(c => c.piece.type === 'tesseractFact' && c.piece.claims.length === 2 && c.belts.length === 1 && moduleSpot({ belts: c.belts }, c.piece).kind === 'onTop')!;
    const at = modulePlace({ belts: three.belts }, three.piece), over = liftOverModules({ belts: three.belts }, three.piece)!;
    // Material lies this far above a flat belt: on the modules' upper face over them, on the belt away from them.
    const face = at.y + MODULE_THICKNESS * modulePose({ belts: three.belts }, three.piece, 0, 0).s;
    expect(TILE_TOP + BELT_THICKNESS + over(at)).toBeCloseTo(face, 6);
    expect(over({ x: at.x + 30, z: at.z })).toBe(0);
    expect(liftOverModules(after, p)).toBeNull();
  });
});
