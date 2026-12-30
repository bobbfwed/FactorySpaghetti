// The barriers on the table (openEnds.ts): what stands there now decides, a piece being tried counts
// as if it lay there, and everything is as before when the player takes it back.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { Action } from '../../engine/actions';
import type { Belt, BoardPiece, Buffer, GameState, PlayerId } from '../../engine/state';
import { applyAction, legalActions } from '../../engine';
import { adjAt, getRole } from '../../engine/rules/flow';
import { revealedStack } from '../../engine/rules/pieces';
import { active, findState } from '../../play/__tests__/helpers';
import { barrierAt, openEnds, pieceAcross } from '../../themes/lib/connect';
import { kindOf } from '../../themes/lib/pieceInfo';
import { Animator, type Leaving, type SceneFx } from '../animator';
import { TILE_TOP, boardBounds, modelToWorld, piecePlacement, sideLayout } from '../layout';
import { MODEL_NAMES, type ModelLib, type ModelPart } from '../models';
import { Barriers, settledAt, shownOn, wallTo, teleportersLanded, type Tried } from '../openEnds';
import { Overlay } from '../overlay';
import { PREVIEW_LIFT, PreviewLayer } from '../preview';
import type { Look } from '../look';
import { TableScene } from '../scene';
import { createGame } from '../../engine/rules/setup';
import type { FlatDesign } from '../../themes/lib/types';
import { FlatLook } from '../themed/flatLook';
import { SolidLook } from '../themed/solidLook';
import { planTransition } from '../transition';

const buffer = (n: number, teleporters: (number | null)[] = []): Buffer => ({ slots: Array.from({ length: n }, () => null), teleporters }) as unknown as Buffer;
const piece = (id: string, type: BoardPiece['type'], q: number, r: number, rotation = 0, owner: number | null = null): BoardPiece => ({
  id, type, coord: { q, r }, rotation, claims: owner === null ? [] : [{ ownerId: owner as PlayerId, controlModule: 5 }],
  input: type === 'plateFact' ? buffer(1) : type === 'sphereFact' ? buffer(2) : null, output: type === 'plateFact' || type === 'sphereFact' ? buffer(1) : null,
});
const belt = (id: string, pieceId: string, from: number, to: number, owner = 0): Belt => ({ id, ownerId: owner as PlayerId, pieceId, fromPoint: from, toPoint: to });
const gameOf = (board: readonly BoardPiece[], belts: readonly Belt[] = []): GameState => ({ board, belts, stacks: [], pendingMineIds: [], unplacedMines: [] }) as unknown as GameState;

/** The world places of a layout's open ends, sorted, the way Barriers gives them. `lift`: how high a piece hovers: its own are up there, and those that face it reach up to it. */
const key = (x: number, y: number, z: number): string => [x, y, z].map(v => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2)).join(' ');
const placesOf = (at: readonly THREE.Matrix4[]): string[] => at.map(m => key(m.elements[12], m.elements[13], m.elements[14])).sort();
const expected = (board: readonly BoardPiece[], belts: readonly Belt[] = [], lift: Record<string, number> = {}): string[] => openEnds({ board, belts }).flatMap((e) => {
  const p = board.find(b => b.id === e.pieceId)!, b = barrierAt(kindOf(p), e.pos)!, w = modelToWorld(piecePlacement(p), b.x, b.z);
  const own = lift[p.id], facing = own === undefined ? lift[pieceAcross(p, e.pos, board)?.id ?? ''] : undefined;
  return [own ?? 0, ...(facing ? wallTo(facing) : [])].map(up => key(w.x, TILE_TOP + up, w.z));
}).sort();
const flat = (): number => 0;
/** The lowest barrier of every wall: one for each end. */
const feet = (at: readonly THREE.Matrix4[]): THREE.Matrix4[] => {
  const by = new Map<string, THREE.Matrix4>();
  for (const m of at) {
    const k = [0, 2, 12, 14].map(i => m.elements[i]!.toFixed(2)).join(' '), was = by.get(k);
    if (!was || m.elements[13] < was.elements[13]) by.set(k, m);
  }
  return [...by.values()];
};

/** A transition of which only some things are said. */
const fxOf = (o: Partial<SceneFx>): SceneFx => ({ active: true, piece: () => null, claim: () => null, slot: () => null, teleporter: () => null, meeple: () => null, belt: () => null, die: () => null, extras: () => [], ...o });
const NOTHING: Leaving = { pieces: [], belts: [], teleporters: [], modules: [], meeples: [] };

/** A Plate Factory of player 0, and right of it a Sphere Factory turned so that its first input takes the Plates. */
const plate = piece('a', 'plateFact', 0, 0, 0, 0), out = Array.from({ length: 12 }, (_, i) => i).find(i => getRole(plate, i) === 'output_buffer')!;
const sphere = (owner: number | null): BoardPiece => {
  for (const [q, r] of [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]] as const) for (let rot = 0; rot < 6; rot++) {
    const s = piece('s', 'sphereFact', q, r, rot, owner), n = adjAt(plate.coord, 0, out, [s]);
    if (n && getRole(s, n.pos) === 'input_buffer') return s;
  }
  throw new Error('no turn fits');
};

describe('what stands on the table now', () => {
  it('stands on the connection points, turned out over the edge, and is worked out only when something changed', () => {
    const b = new Barriers(), g = gameOf([plate, sphere(0)]);
    expect(placesOf(b.at(g, null, flat))).toEqual(expected(g.board));
    expect(b.at(g, null, flat)).toHaveLength(3);
    for (const m of b.at(g, null, flat)) {
      const p = new THREE.Vector3().setFromMatrixPosition(m), ahead = new THREE.Vector3(0, 0, 1).applyMatrix4(m);
      // One step out over the edge is further from every piece's middle than the point itself.
      const near = (v: THREE.Vector3): number => Math.min(...g.board.map((q) => { const c = piecePlacement(q); return Math.hypot(v.x - c.x, v.z - c.z); }));
      expect(near(ahead)).toBeGreaterThan(near(p));
    }
    expect(b.asked).toBe(1);
    expect(b.at(null, null, flat)).toEqual([]);
  });

  it('a piece that drops in carries its own', () => {
    const g = gameOf([plate, sphere(0)]);
    expect(placesOf(new Barriers().at(g, null, id => (id === 's' ? 9 : 0)))).toEqual(expected(g.board, [], { s: 9 }));
  });

  it('a piece on its way connects nothing until it has landed; one that had just been tried there does all along', () => {
    const g = gameOf([plate, sphere(0)]), way = fxOf({ piece: id => (id === 's' ? { x: 500, y: 30, z: 500, yaw: 0 } : null) }), b = new Barriers();
    expect(placesOf(b.at(g, way, flat))).toEqual(expected([plate]));
    b.settled = new Set(['s']);
    const at = b.at(g, way, flat);
    expect(at).toHaveLength(3);
    // Its own travel with it, the neighbour's one stays open.
    expect(at.filter(m => m.elements[13] === 30 + TILE_TOP)).toHaveLength(2);
    expect(placesOf(b.at(g, null, flat))).toEqual(expected(g.board));
  });

  it('belts, Control Modules and Teleporters count once they are there', () => {
    const b = new Barriers(), e = piece('e', 'blank', 2, 2), one = gameOf([plate, sphere(1)]);
    // Not claimed yet as far as one can see: still open.
    expect(placesOf(b.at(one, fxOf({ claim: id => (id === 's' ? 'hide' : null) }), flat))).toEqual(expected([plate, sphere(null)]));
    expect(b.at(one, fxOf({}), flat)).toHaveLength(5);
    const laid = gameOf([plate, e], [belt('x', 'e', 0, 6)]);
    for (const y of ['hide', 7] as const) expect(placesOf(b.at(laid, fxOf({ belt: () => y }), flat))).toEqual(expected([plate, e]));
    expect(b.at(laid, fxOf({}), flat)).toHaveLength(4);
    const gate = gameOf([{ ...plate, output: buffer(1, [0]) }, sphere(0)]);
    // First the Sphere Factory's input is open and nothing of the Plate Factory's output is closed; then the input is closed.
    expect(placesOf(b.at(gate, fxOf({ teleporter: () => 0.3 }), flat))).toEqual(expected([plate, sphere(0)]));
    expect(placesOf(b.at(gate, fxOf({ teleporter: () => 0.8 }), flat))).toEqual(expected(gate.board));
    expect(expected(gate.board)).not.toEqual(expected([plate, sphere(0)]));
  });

  it('a building is drawn as its owner\'s once the Control Module has landed, and stays so while an upgrade swaps the only one', () => {
    const s = sphere(1), g = gameOf([plate, s]), arriving = fxOf({ claim: () => 'hide' });
    expect(shownOn(s, null)).toBe(s);
    expect(shownOn(s, arriving).claims).toEqual([]);
    expect(shownOn(s, fxOf({})).claims).toEqual(s.claims);
    const old = (owner: number, y: number): Leaving => ({ ...NOTHING, modules: [{ game: g, piece: s, index: 0, of: 1, owner, module: 4, y, s: 1 }] });
    expect(shownOn(s, arriving, old(1, 20)).claims[0]!.ownerId).toBe(1);
    expect(shownOn(s, arriving, old(0, 20)).claims).toEqual([]);
  });

  it('what is taken away counts until it lifts off', () => {
    const e = piece('e', 'blank', 2, 2), before = gameOf([plate, sphere(0), e], [belt('x', 'e', 0, 6)]), after = gameOf([plate, e]);
    const gone = (y: number, s: number): SceneFx => fxOf({ leaving: () => ({ ...NOTHING, pieces: [{ piece: before.board[1]!, y, s }], belts: [{ game: before, beltId: 'x', y, s }] }) });
    expect(placesOf(new Barriers().at(after, gone(0, 1), flat))).toEqual(expected(before.board, before.belts));
    expect(placesOf(new Barriers().at(after, gone(4, 0.9), flat))).toEqual(expected(after.board));
    const had: BoardPiece = { ...plate, output: buffer(1, [0]) }, off = (y: number): SceneFx => fxOf({ leaving: () => ({ ...NOTHING, teleporters: [{ piece: had, buffer: 'output', slot: 0, owner: 0, y, s: 1 }] }) });
    expect(teleportersLanded(plate, off(0), off(0).leaving!()).output!.teleporters).toEqual([0]);
    expect(teleportersLanded(plate, off(5), off(5).leaving!())).toBe(plate);
    expect(teleportersLanded(had, null)).toBe(had);
  });
});

describe('a piece being tried', () => {
  const lib: ModelLib = new Map(MODEL_NAMES.map(n => [n, []])), color = (): THREE.Color => new THREE.Color(0x2f6fd6);
  const e = piece('e', 'blank', 1, -1), game = gameOf([plate, e, piece('mine-1', 'mine', -1, 1)], [belt('x', 'e', 0, 6), belt('y', 'e', 5, 9)]);
  const scene = { game, side: sideLayout(boardBounds(game.board), 1), revealed: () => null, revealedPoseNow: () => null, hidePileTop: false, hideMineId: null } as unknown as TableScene;

  it('counts as if it lay there, unclaimed, at every turn and space; its own barriers are drawn on it; taken back, all is as before', () => {
    const layer = new PreviewLayer(lib, new THREE.BufferGeometry()), b = new Barriers(), before = placesOf(b.at(game, null, flat)), seen = new Set<string>();
    let now = 0;
    for (const type of ['sphereFact', 'plateFact', 'blank'] as const) for (const [q, r] of [[1, 0], [0, -1], [3, 3]] as const) for (let rotation = 0; rotation < 6; rotation++) {
      layer.setPreview(1, { k: 'piece', pieceType: type, q, r, rotation }, now, scene, color);
      now += 5000;
      layer.update(now, 0, scene);
      expect(b.trying(layer.tried(scene))).toBe(true);
      const lies = expected([...game.board, piece('n', type, q, r, rotation)], game.belts, { n: PREVIEW_LIFT });
      expect(placesOf(b.at(game, null, flat))).toEqual(lies);
      seen.add(lies.join());
      // Nothing moves any more: nothing to do.
      layer.update(now + 1, 0, scene);
      expect(b.trying(layer.tried(scene))).toBe(false);
    }
    expect(seen.size).toBeGreaterThan(30);
    // A space that is taken is not judged.
    layer.setPreview(1, { k: 'piece', pieceType: 'plateFact', q: 0, r: 0, rotation: 0 }, now, scene, color);
    layer.update(now, 0, scene);
    expect(layer.tried(scene)).toEqual([]);
    layer.setPreview(1, { k: 'piece', pieceType: 'sphereFact', q: 1, r: 0, rotation: 0 }, now, scene, color);
    layer.update(now, 0, scene);
    b.trying(layer.tried(scene));
    layer.setPreview(1, null, now, scene, color);
    // At once, while it still flies off.
    layer.update(now + 1, 0, scene);
    expect(b.trying(layer.tried(scene))).toBe(true);
    expect(placesOf(b.at(game, null, flat))).toEqual(before);
  });

  it('the barriers of its neighbours that face it reach up to where it hovers, so it does not hide them; the others stay as they are', () => {
    const b = new Barriers(), g = gameOf([plate]), s = sphere(1), before = placesOf(b.at(g, null, flat));
    expect(before).toHaveLength(2);
    for (let rotation = 0; rotation < 6; rotation++) {
      const n = piece('tried', 'sphereFact', s.coord.q, s.coord.r, rotation), pl = piecePlacement(n), at = new THREE.Matrix4().makeRotationY(pl.yaw).setPosition(pl.x, 7, pl.z);
      b.trying([{ type: 'sphereFact', id: 'tried', q: s.coord.q, r: s.coord.r, rotation, at }]);
      const all = placesOf(b.at(g, null, flat)), closed = openEnds({ board: [plate, n], belts: [] }), stops = closed.some(e => e.pieceId === 'a' && e.pos === out);
      // In the turn that fits, the Plates go in; in every other a wall stands there.
      expect(stops).toBe(rotation !== s.rotation && !(getRole(n, adjAt(plate.coord, 0, out, [n])!.pos) === 'input_buffer'));
      expect(all).toHaveLength(closed.length + (stops ? wallTo(7).length : 0));
      expect(all).toEqual(expected([plate, n], [], { tried: 7 }));
    }
    expect(wallTo(7)).toEqual([1.75, 3.5, 5.25, 7]);
    expect(wallTo(0)).toEqual([]);
    b.trying([]);
    expect(placesOf(b.at(g, null, flat))).toEqual(before);
  });

  it("the guide's ghost likewise; a Mine opens what faces its exits", () => {
    const part = { geometry: new THREE.BufferGeometry(), mat: new THREE.MeshStandardMaterial(), material: 'tile' } as unknown as ModelPart;
    const overlay = new Overlay(new Map(MODEL_NAMES.map(n => [n, [part]]))), b = new Barriers();
    overlay.setGhost({ pieceType: 'sphereFact', q: 1, r: 0, rotation: 2, valid: true }, game);
    b.trying(overlay.tried());
    expect(placesOf(b.at(game, null, flat))).toEqual(expected([...game.board, piece('n', 'sphereFact', 1, 0, 2)], game.belts, { n: 7 }));
    overlay.setGhost({ pieceType: 'sphereFact', q: 1, r: 0, rotation: 2, valid: false }, game);
    expect(overlay.tried()).toEqual([]);
    const only = gameOf([plate]), counts = new Set<number>();
    for (let q = -3; q <= 3; q++) for (let r = -3; r <= 3; r++) for (let rotation = 0; rotation < 6; rotation++) {
      const mine = piece('mine-2', 'mine', q, r, rotation);
      b.trying([{ type: 'mine', id: 'mine-2', q, r, rotation, at: new THREE.Matrix4() } satisfies Tried]);
      const n = b.at(only, null, flat).length;
      if (q !== 0 || r !== 0) expect(n).toBe(openEnds({ board: [plate, mine], belts: [] }).length);
      counts.add(n);
    }
    expect([...counts].sort()).toEqual([1, 2]);
  });

  it('placed where it was tried, nothing changes on the board from the first moment to the last', () => {
    const { state, player } = findState((s, p) => s.phase === 'placePiece' && active(s) === p && s.pendingMineIds.length === 0 && revealedStack(s) !== null && s.stacks[revealedStack(s)!].pieces[0]!.type !== 'blank'
      && legalActions(s, p).some(a => a.type === 'PLACE_PIECE'));
    const a = legalActions(state, player).find((x): x is Extract<Action, { type: 'PLACE_PIECE' }> => x.type === 'PLACE_PIECE')!, r = applyAction(state, a);
    if (!r.ok) throw new Error(r.error.message);
    const next = r.state, placed = next.board.filter(p => !state.board.some(q => q.id === p.id)).map(p => p.id), type = next.board.find(p => p.id === placed[0])!.type;
    const tried: Tried = { type, id: 'tried', q: a.coord.q, r: a.coord.r, rotation: a.rotation ?? 0, at: new THREE.Matrix4().makeTranslation(0, 100, 0) };
    expect(settledAt(next, placed, [{ ...tried, rotation: (tried.rotation + 1) % 6 }])).toEqual(new Set());
    expect(settledAt(next, placed, [tried])).toEqual(new Set(placed));
    const b = new Barriers(), low = (at: readonly THREE.Matrix4[]): string[] => placesOf(at.filter(m => m.elements[13] < 60)), side = sideLayout(boardBounds(next.board), next.mineCount);
    b.trying([tried]);
    const own = expected(next.board, next.belts), here = low(feet(b.at(state, null, flat)));
    b.trying([]);
    b.settled = settledAt(next, placed, [tried]);
    const fx = new Animator(new THREE.Group(), color), plan = planTransition(state, next, []);
    // Drawn from where it was tried (100 mm up here, so its own barriers are told from the board's).
    const pl = piecePlacement(next.board.find(p => p.id === placed[0])!);
    fx.start(state, next, plan.steps, 1, 1000, side, new Map([[placed[0]!, { x: pl.x, y: 100, z: pl.z, yaw: pl.yaw }]]));
    let moments = 0;
    for (let t = 1000; t < 1000 + 5000 && fx.active; t += 40) {
      fx.update(t);
      const at = feet(b.at(next, fx.active ? fx : null, flat));
      expect(at).toHaveLength(own.length);
      if (!fx.active || fx.piece(placed[0]!) === null) { expect(placesOf(at)).toEqual(own); continue; }
      const mine = at.filter(m => { const d = new THREE.Vector3().setFromMatrixPosition(m); return Math.hypot(d.x - pl.x, d.z - pl.z) < 36 && d.y > TILE_TOP + 0.01; });
      expect(placesOf(at.filter(m => !mine.includes(m)))).toEqual(here);
      moments++;
    }
    expect(moments).toBeGreaterThan(3);
  });
});

/**
 * The scene (scene.ts) with its real wiring; only the drawing surfaces for its card and dice pictures are
 * dummies. (table.ts itself, its frame loop and animateTo, needs a graphics chip: that part is checked in a browser.)
 */
describe('on the table\'s scene', () => {
  const nothing: unknown = new Proxy(() => nothing, { get: (_t, k) => (k === Symbol.toPrimitive ? (): number => 0 : nothing), set: () => true });
  beforeAll(() => { vi.stubGlobal('document', { createElement: (): unknown => ({ width: 0, height: 0, getContext: (): unknown => nothing }) }); });
  afterAll(() => { vi.unstubAllGlobals(); });

  const part = { geometry: new THREE.BoxGeometry(), mat: new THREE.MeshStandardMaterial(), material: 'tile' } as unknown as ModelPart;
  const lib: ModelLib = new Map(MODEL_NAMES.map(n => [n, [part]]));
  const game = { ...createGame(7, 2), belts: [], mineCount: 1 }, board = [game.board.find(p => p.type === 'mine')!, piece('a', 'plateFact', 4, 0, 0, 0)], one: GameState = { ...game, board };
  const at = (g: GameState): string[] => expected(g.board, g.belts);
  /** A 3D look that only notes where barriers are asked for. */
  const solid = (scene: TableScene): { look: SolidLook; put: string[][] } => {
    const put: string[][] = [], make = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(), part.mat);
    const look = new SolidLook({ type: 'solid', id: 'x', name: '', group: 'other', blurb: '', variants: {}, build: make, parts: { barrier: make } }, scene.printed), real = look.barriers!;
    Object.assign(look, { barriers: (m: readonly THREE.Matrix4[]): void => { put.push(placesOf(m)); real(m); } });
    return { look, put };
  };

  it('every rebuild puts them; a piece being tried moves only them, and taking it back puts them back', () => {
    const scene = new TableScene(lib), { look, put } = solid(scene);
    scene.setLook(look);
    scene.setGame(one, 0);
    scene.rebuild(1000, 0);
    expect(put.pop()).toEqual(at(one));
    const begun = vi.spyOn(look, 'begin'), n = piece('n', 'sphereFact', 5, 0, 1), tried: Tried = { type: 'sphereFact', id: 'tried', q: 5, r: 0, rotation: 1, at: new THREE.Matrix4().makeRotationY(piecePlacement(n).yaw).setPosition(piecePlacement(n).x, 6, piecePlacement(n).z) };
    expect(scene.setTried([tried])).toBe(true);
    expect(scene.setTried([tried])).toBe(false);
    scene.placeBarriers(1000);
    expect(put.pop()).toEqual(expected([...board, n], [], { n: 6 }));
    expect(scene.setTried([])).toBe(true);
    scene.placeBarriers(1000);
    expect(put.pop()).toEqual(at(one));
    expect(begun).not.toHaveBeenCalled();
    scene.dispose();
  });

  it('a piece placed where it was tried (settle) counts from the first moment, any other when it has landed', () => {
    const scene = new TableScene(lib), { look, put } = solid(scene), s = sphere(null), prev: GameState = { ...one, board: [board[0]!, plate] }, next: GameState = { ...one, board: [...prev.board, s] };
    scene.setLook(look);
    const fx = new Animator(scene.root, () => new THREE.Color());
    const run = (settled: ReadonlySet<string>): { first: string[]; last: string[] } => {
      scene.fx = null;
      scene.setGame(prev, 0);
      scene.settle(settled);
      scene.setGame(next, 0);
      scene.clearAppear(['s']);
      fx.start(prev, next, planTransition(prev, next, []).steps, 1, 0, scene.side, new Map([['s', { x: 900, y: 9, z: 900, yaw: 0 }]]));
      scene.fx = fx;
      fx.update(1);
      scene.rebuild(1, 0);
      const first = put.pop()!;
      fx.finish();
      scene.rebuild(5000, 0);
      return { first, last: put.pop()! };
    };
    const plain = run(new Set()), tried = run(new Set(['s']));
    expect(plain.first).toEqual(expected(prev.board));
    expect(plain.last).toEqual(expected(next.board));
    // The Plate Factory's output is open all along, and the piece's own barriers travel with it.
    expect(tried.first).toHaveLength(expected(next.board).length);
    expect(tried.first.filter(k => expected(prev.board).includes(k))).toEqual(expected(prev.board).filter(k => expected(next.board).includes(k)));
    expect(tried.last).toEqual(plain.last);
    scene.dispose();
  });

  it('Orbital Survey and the printed set draw none: they have none, and the scene does not even work them out', () => {
    const scene = new TableScene(lib), flatDesign: FlatDesign = { type: 'flat', id: 'flat-survey', name: '', blurb: '', group: 'planet', variants: {}, draw: () => undefined };
    const work = vi.spyOn(Barriers.prototype, 'at');
    for (const look of [scene.printed, new FlatLook(flatDesign, scene.printed, 1)]) {
      expect((look as Look).barriers).toBeUndefined();
      scene.setLook(look);
      scene.setGame(null, 0);
      scene.placeBarriers(0);
    }
    expect(work).not.toHaveBeenCalled();
    // The same scene with a 3D look does.
    scene.setLook(solid(scene).look);
    scene.placeBarriers(0);
    expect(work).toHaveBeenCalled();
    work.mockRestore();
  });
});
