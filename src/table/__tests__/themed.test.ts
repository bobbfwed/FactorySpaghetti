// The looks of 3D themes on the table (src/table/themed): where things stand, how high belts run,
// which shapes are built when, how they are drawn together, and that everything is let go again.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Belt, BoardPiece, GameState } from '../../engine/state';
import { hashString } from '../../themes/lib/noise';
import { boardBelts } from '../../themes/lib/belts';
import { tunnelMaterial, tunnelOf } from '../../themes/lib/solid';
import { claimTunnel, releaseTunnel, tunnelLayers, tunnelTexture, tunnelsLost } from '../../themes/lib/tunnels';
import { FACE_VIEWER, type Detail, type PieceBelt, type SolidDesign } from '../../themes/lib/types';
import { BELT_THICKNESS, TILE_TOP, bufferSlotWorld, modelToWorld, piecePlacement, pointWorld, sampleCurve, beltCurve } from '../layout';
import { liftAtFraction } from '../beltLift';
import { seeThrough } from '../copies';
import type { LookFrame } from '../look';
import { boardCandidates, choose, targetAnchor, targetKey } from '../pick';
import { PRINTED_PLACES } from '../places';
import type { PrintedLook } from '../printedLook';
import { heightMap, hitBody } from '../themed/heightMap';
import { flatten, materialKey, weld } from '../themed/shapes';
import { DesignBelts, profileOf, solidPlaces } from '../themed/solidPlaces';
import { SolidLook } from '../themed/solidLook';

const piece = (id: string, type: BoardPiece['type'], q: number, r: number, rotation = 0, claims: BoardPiece['claims'] = []): BoardPiece => ({
  id, type, coord: { q, r }, rotation, claims,
  input: type === 'plateFact' ? { slots: ['ore'], teleporters: [] } as unknown as BoardPiece['input'] : null, output: type === 'plateFact' ? { slots: ['plate'], teleporters: [] } as unknown as BoardPiece['output'] : null,
});
const belt = (id: string, pieceId: string, fromPoint: number, toPoint: number, ownerId: 0 | 1 = 0): Belt => ({ id, ownerId, pieceId, fromPoint, toPoint });
const gameOf = (board: BoardPiece[], belts: Belt[] = []): GameState => ({ board, belts, players: [], mineCount: 1 }) as unknown as GameState;

const skin = new THREE.MeshStandardMaterial({ color: '#888888' }), glow = new THREE.MeshBasicMaterial({ color: '#ff0000' });
interface Log { builds: { kind: string; detail: Detail | undefined; belts: number; owner: string | null | undefined }[]; belts: number; ticks: number[] }
/** A small design: a block with three seats on buildings, a flat slab on the rest, box belts 10 mm wide and 2 mm high. */
function design(log: Log, extra: Partial<SolidDesign> = {}): SolidDesign {
  return {
    type: 'solid', id: 'test', name: 'Test', group: 'other', blurb: '', variants: { blank: 3 },
    beltSize: { width: 10, height: 2 }, beltSurface: 1.2, teleporterY: 4,
    build(p, _v, _r, belts, filled, detail, owner): THREE.Object3D {
      const looks = p.moduleSquare ? belts.length : 0;
      log.builds.push({ kind: p.kind, detail, belts: looks, owner });
      const g = new THREE.Group(), n = detail === 'far' ? 1 : 3;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(60, 3, 60, n, 1, n).translate(0, 1.5, 0), skin));
      if (p.moduleSquare) g.add(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20).translate(0, 13, 0), skin));
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1, 1 + filled, 1), glow);
      lamp.position.set(5, 3, 0);
      lamp.userData['shadow'] = false;
      g.add(lamp);
      return g;
    },
    moduleSeats: () => [0, 1, 2].map(i => ({ x: -10 + 10 * i, y: 23, z: 0, faces: i === 2 ? 'fixed' as const : 'viewer' as const })),
    meepleSpot: () => ({ x: 3, z: 25, y: 5 }),
    materialSpot: (_p, s) => ({ x: s.material.x, z: s.material.z, y: 4.5, scale: 0.9 }),
    parts: {
      belt(b, _p, detail): THREE.Object3D {
        log.belts++;
        const f = b.at(b.length / 2);
        return new THREE.Mesh(new THREE.BoxGeometry(10, 2, 10, detail === 'far' ? 1 : 2).translate(f.x, f.y + 1, f.z), skin);
      },
      controlModule(): THREE.Object3D {
        const g = new THREE.Group(), face = new THREE.Group();
        g.add(new THREE.Mesh(new THREE.BoxGeometry(8, 8, 1), skin));
        face.name = FACE_VIEWER;
        face.add(new THREE.Mesh(new THREE.PlaneGeometry(6, 6).translate(0, 0, 2), glow));
        g.add(face);
        return g;
      },
      material: () => new THREE.Mesh(new THREE.SphereGeometry(4), skin),
      meeple: () => new THREE.Mesh(new THREE.BoxGeometry(5, 9, 5), skin),
      teleporter: () => new THREE.Mesh(new THREE.BoxGeometry(5, 9, 5), skin),
    },
    tick: (t): void => { log.ticks.push(t); },
    ...extra,
  };
}
const newLog = (): Log => ({ builds: [], belts: 0, ticks: [] });

/** The printed set, for parts a design has none of: these tests only need it to be there. */
const base = (): PrintedLook => new Proxy({ moving: 0, pending: 0 }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : (): undefined => undefined) }) as unknown as PrintedLook;
const COLORS = ['#2f6fd6', '#d63a2f'];
const frame = (game: GameState | null, az = 0): LookFrame => ({ game, az, colorKey: 'x', colorOf: i => new THREE.Color(COLORS[i] ?? '#888888') });

/** Lays a state out as TableScene does: every piece and belt. */
function lay(look: SolidLook, game: GameState): void {
  look.begin(frame(game));
  for (const p of game.board) {
    const pl = piecePlacement(p);
    look.tile(p, new THREE.Matrix4().makeRotationY(pl.yaw).setPosition(pl.x, 0, pl.z), p);
    p.claims.forEach((c, i) => { look.module(look.places.module(game, p, i, 0), c.controlModule, { id: c.ownerId, color: new THREE.Color(COLORS[c.ownerId]) }, false); });
  }
  look.belts(game.belts, new Map(), []);
  look.end();
}
const finish = (look: SolidLook): void => { while (look.pending > 0) look.work(1000); };
/** Copies drawn now, of every batch. */
function copies(look: SolidLook): number {
  let n = 0;
  look.root.traverse((o) => {
    const b = o as THREE.BatchedMesh;
    if (!b.isBatchedMesh) return;
    for (let i = 0; i < b.maxInstanceCount; i++) { try { if (b.getVisibleAt(i)) n++; } catch { /* a free place */ } }
  });
  return n;
}

const claims = [{ ownerId: 0, controlModule: 5 }, { ownerId: 1, controlModule: 7 }, { ownerId: 0, controlModule: 9 }] as unknown as BoardPiece['claims'];

describe('places on the pieces of a 3D theme', () => {
  const d = design(newLog()), places = solidPlaces(d, new DesignBelts(d));

  it('Control Modules stand on the seats, turned with the building or to the viewer', () => {
    for (let rotation = 0; rotation < 6; rotation++) {
      const p = piece('p', 'plateFact', 1, -2, rotation, claims), pl = piecePlacement(p), az = 0.7;
      [0, 1, 2].forEach((i) => {
        const m = places.module(null, p, i, az), w = modelToWorld(pl, -10 + 10 * i, 0);
        expect([m.x, m.y, m.z]).toEqual([expect.closeTo(w.x, 6), 23, expect.closeTo(w.z, 6)]);
        expect(m.yaw).toBeCloseTo(i === 2 ? pl.yaw : az, 6);
      });
    }
  });

  it('a module keeps its place when another one is added, or a belt is laid', () => {
    const one = piece('p', 'plateFact', 0, 0, 0, claims.slice(0, 1)), three = { ...one, claims };
    expect(places.seated).toBe(true);
    expect(places.module(gameOf([three], [belt('b', 'p', 1, 6)]), three, 0, 0)).toEqual(places.module(gameOf([one]), one, 0, 0));
  });

  it('meeples, material and Teleporters stand where the design says', () => {
    const p = piece('p', 'plateFact', 2, 1, 4), pl = piecePlacement(p), w = modelToWorld(pl, 3, 25);
    const m = places.meeple(p, null);
    expect([m.x, m.y, m.z]).toEqual([expect.closeTo(w.x, 6), expect.closeTo(5.05), expect.closeTo(w.z, 6)]);
    const at = places.material(p, 'input', 0), was = bufferSlotWorld(p, 'input', 0);
    expect(Math.hypot(at.x - was.x, at.z - was.z)).toBeLessThan(1e-6);
    expect([at.y, at.s]).toEqual([expect.closeTo(4.55), 0.9]);
    expect(places.teleporter(p, 'input', 0).y).toBe(4);
    expect(places.portal(p, 'input', 0).y - PRINTED_PLACES.portal(p, 'input', 0).y).toBeCloseTo(1);
  });

  it('pop-overs about a building point at its height, about a belt at its surface', () => {
    const p = piece('p', 'plateFact', 0, 0), g = gameOf([p, piece('e', 'blank', 1, 0)], [belt('b', 'e', 0, 6)]);
    const at = (t: Parameters<typeof targetAnchor>[3]): number => targetAnchor(g, {} as never, {} as never, t, places)!.y;
    expect(at({ kind: 'piece', pieceId: 'p' })).toBe(23);
    expect(at({ kind: 'piece', pieceId: 'e' })).toBe(TILE_TOP);
    expect(at({ kind: 'belt', beltId: 'b' })).toBeCloseTo(TILE_TOP + 1.2);
  });
});

describe('belts of a design\'s own size', () => {
  const d = design(newLog()), places = solidPlaces(d, new DesignBelts(d)), e = piece('e', 'blank', 0, 0);

  it('a later belt arches over an earlier one by the belt\'s height, read from either end alike', () => {
    const g = gameOf([e], [belt('a', 'e', 0, 6), belt('b', 'e', 3, 9)]), lifts = places.lifts(g);
    expect(lifts.get('a')!.max).toBe(0);
    expect(lifts.get('b')!.max).toBeCloseTo(2.15, 2);
    const b = boardBelts(g.board, g.belts, undefined, d, 0).all[1]!;
    const p = profileOf(b, 3), q = profileOf(b, 9);
    for (const u of [0, 0.2, 0.35, 0.5, 0.8, 1]) expect(liftAtFraction(p, u)).toBeCloseTo(liftAtFraction(q, 1 - u), 6);
  });

  it('a planned belt arches over the ones laid, and the state shown is not changed', () => {
    const g = gameOf([e], [belt('a', 'e', 0, 6)]);
    expect(places.planned(g, [{ pieceId: 'e', from: 3, to: 9 }, { pieceId: 'gone', from: 0, to: 5 }]).map(p => p.max)).toEqual([expect.closeTo(2.15, 2), 0]);
    expect(g.belts).toHaveLength(1);
  });

  it('material on its way rides on the belts as drawn, over their arches', () => {
    const g = gameOf([e], [belt('a', 'e', 0, 6), belt('b', 'e', 3, 9)]);
    const way = places.flow(g, sampleCurve(beltCurve(e, 3, 9), 12).pts), top = Math.max(...way.map(p => p.lift ?? 0));
    expect(TILE_TOP + BELT_THICKNESS + top).toBeCloseTo(TILE_TOP + 2.15 + 1.2, 1);
    expect(TILE_TOP + BELT_THICKNESS + (way[0]!.lift ?? 0)).toBeCloseTo(TILE_TOP + 1.2, 1);
  });

  it('a wide belt is hit over its whole width', () => {
    const g = gameOf([e], [belt('a', 'e', 0, 7)]), m = sampleCurve(beltCurve(e, 0, 7), 2).pts[1]!;
    const hit = (dz: number, on = places): string => targetKey(choose(boardCandidates(g, m.x, m.z + dz, undefined, undefined, undefined, 0, on), new Set(['belt:a']))!);
    expect(hit(4.6)).toBe('belt:a');
    expect(hit(4.6, PRINTED_PLACES)).not.toBe('belt:a');
  });
});

describe('shapes a design hands over', () => {
  it('equal vertices are stored once, and the triangles stay the same', () => {
    const g = new THREE.BoxGeometry(2, 2, 2).toNonIndexed(), w = weld(g);
    expect(w.getAttribute('position').count).toBe(24);
    const p = w.getAttribute('position'), i = w.index!, q = g.getAttribute('position');
    for (let k = 0; k < i.count; k++) expect([p.getX(i.getX(k)), p.getY(i.getX(k)), p.getZ(i.getX(k))]).toEqual([q.getX(k), q.getY(k), q.getZ(k)]);
  });

  it('what stands still is merged per material in the thing\'s own frame; hidden parts are left out', () => {
    const g = new THREE.Group(), inner = new THREE.Group();
    inner.position.set(0, 10, 0);
    inner.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), skin));
    const hidden = new THREE.Mesh(new THREE.BoxGeometry(99, 99, 99), skin);
    hidden.visible = false;
    g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), skin), inner, hidden, new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), glow));
    const f = flatten(g);
    expect(f.leaves).toHaveLength(2);
    const box = new THREE.Box3().setFromBufferAttribute(f.leaves.find(l => l.material === skin)!.geometry.getAttribute('position') as THREE.BufferAttribute);
    expect([box.min.y, box.max.y, box.max.x]).toEqual([-0.5, 10.5, 0.5]);
  });

  it('colours keep their fourth part (how solid they are), apart from shapes whose colours have three', () => {
    const halo = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true });
    const quad = (size: 3 | 4): THREE.Mesh => {
      const g = new THREE.PlaneGeometry(2, 2);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(4 * size).map((_, i) => (i % size === 3 ? (i >> 2) / 4 : 0.5)), size));
      return new THREE.Mesh(g, halo);
    };
    const g = new THREE.Group();
    g.add(quad(4), quad(4), quad(3), new THREE.Mesh(new THREE.PlaneGeometry(1, 1), halo));
    const f = flatten(g), sizes = f.leaves.map(l => l.geometry.getAttribute('color').itemSize).sort();
    expect(sizes).toEqual([3, 4]);
    const c = f.leaves.find(l => l.geometry.getAttribute('color').itemSize === 4)!.geometry.getAttribute('color');
    expect([...new Set(Array.from({ length: c.count }, (_, i) => c.getW(i)))].sort()).toEqual([0, 0.25, 0.5, 0.75]);
    // On the table: two meshes, one for each kind of colour.
    const d = design(newLog(), { build: () => { const x = new THREE.Group(); x.add(quad(4), quad(3)); return x; } });
    const look = new SolidLook(d, base());
    lay(look, gameOf([piece('e', 'blank', 0, 0)]));
    expect((look.root.children[0]!.children as THREE.BatchedMesh[]).map(m => m.geometry.getAttribute('color').itemSize).sort()).toEqual([3, 4]);
    // And in a ghost or preview.
    expect(look.copyPiece({ type: 'blank', id: 'e' }).parts.map(p => p.geometry.getAttribute('color').itemSize).sort()).toEqual([3, 4]);
    look.dispose();
  });

  it('a fading copy of a glow gives less light, not only less cover', () => {
    const halo = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthWrite: false });
    const shaderOf = (m: THREE.Material): string => { const s = { uniforms: {}, vertexShader: '', fragmentShader: '#include <premultiplied_alpha_fragment>' }; m.onBeforeCompile(s as never, null as never); return s.fragmentShader; };
    expect(shaderOf(seeThrough(halo, 0.5))).toContain('gl_FragColor.rgb *= opacity');
    expect(shaderOf(seeThrough(skin, 0.5))).not.toContain('opacity');
    expect(seeThrough(halo, 0.5).customProgramCacheKey()).not.toBe(halo.customProgramCacheKey());
  });

  it('equal materials count as one, different ones do not', () => {
    const a = new THREE.MeshStandardMaterial({ color: '#123456' }), b = new THREE.MeshStandardMaterial({ color: '#123456' });
    expect(materialKey(a)).toBe(materialKey(b));
    expect(materialKey(new THREE.MeshStandardMaterial({ color: '#123457' }))).not.toBe(materialKey(a));
    const c = new THREE.MeshStandardMaterial({ color: '#123456' });
    c.customProgramCacheKey = (): string => 'own';
    expect(materialKey(c)).not.toBe(materialKey(a));
  });

  it('walls cut for belts of different pieces are drawn with one material, each with openings of its own', () => {
    const at = (q: number): readonly PieceBelt[] => boardBelts([piece('p', 'plateFact', 0, 0)], [belt('b', 'p', 1, q)], undefined, design(newLog()), 0).byPiece.get('p')!;
    const a = tunnelMaterial(skin, at(6)), b = tunnelMaterial(skin, at(8));
    expect(materialKey(a)).toBe(materialKey(b));
    const before = tunnelLayers(), x = claimTunnel(tunnelOf(a)!), y = claimTunnel(tunnelOf(b)!);
    expect(x.first).not.toBe(y.first);
    expect(tunnelLayers()).toBe(before + 4);
    releaseTunnel(tunnelOf(a)!); releaseTunnel(tunnelOf(b)!);
    expect(tunnelLayers()).toBe(before);
  });
});

describe('the maps of openings on the graphics chip', () => {
  /** What Three.js does once the texture was sent. */
  const sent = (): void => { const t = tunnelTexture(); t.clearLayerUpdates(); t.onUpdate?.(t); };
  const cut = (n: number): NonNullable<ReturnType<typeof tunnelOf>> => {
    const ends = [[1, 5], [1, 6], [1, 8], [2, 6], [2, 8], [3, 9]][n % 6]!;
    return tunnelOf(tunnelMaterial(skin, boardBelts([piece('p', 'plateFact', 0, 0)], [belt('b', 'p', ends[0]!, ends[1]!)], undefined, design(newLog()), 0).byPiece.get('p')!))!;
  };

  it('a new map is sent alone; when the texture grows, all maps are sent again', () => {
    const t = tunnelTexture(), held: NonNullable<ReturnType<typeof tunnelOf>>[] = [];
    const claim = (): void => { const d = cut(held.length); claimTunnel(d); held.push(d); };
    claim(); sent(); claim();
    expect(t.layerUpdates.size).toBe(2);
    for (let grown = 0; grown < 2; grown++) {
      const depth = t.image.depth;
      while (t.image.depth === depth) { sent(); claim(); }
      // Nothing noted layer by layer means the whole of it.
      expect(t.layerUpdates.size).toBe(0);
      claim();
      expect(t.layerUpdates.size).toBe(0);
      const data = t.image.data as Uint16Array, layer = t.image.width * t.image.height * 4;
      expect(data.length).toBe(layer * t.image.depth);
      for (const d of held) { const at = claimTunnel(d); releaseTunnel(d); expect(data.slice(at.first * layer, (at.first + 1) * layer)).toEqual(d.maps[0]); }
      sent();
      claim();
      expect(t.layerUpdates.size).toBe(2);
    }
    // After the graphics context was lost too.
    sent(); claim(); tunnelsLost(); claim();
    expect(t.layerUpdates.size).toBe(0);
    for (const d of held) releaseTunnel(d);
  });

  it('materials cut alike for the same belts share their maps', () => {
    const on = boardBelts([piece('p', 'plateFact', 0, 0)], [belt('b', 'p', 1, 6)], undefined, design(newLog()), 0).byPiece.get('p')!;
    const a = tunnelOf(tunnelMaterial(skin, on))!, b = tunnelOf(tunnelMaterial(glow, on))!, before = tunnelLayers();
    expect(claimTunnel(a).first).toBe(claimTunnel(b).first);
    expect(tunnelLayers()).toBe(before + 2);
    releaseTunnel(a);
    expect(tunnelLayers()).toBe(before + 2);
    releaseTunnel(b);
    expect(tunnelLayers()).toBe(before);
  });
});

describe('taps on buildings', () => {
  const block = new THREE.BoxGeometry(20, 20, 20).translate(0, 13, 0), h = heightMap([{ position: block.getAttribute('position').array, index: block.index!.array }]);
  const down = { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 };

  it('a ray meets the body where it stands, and passes beside and over it', () => {
    const at = { x: 100, z: 50, yaw: 1 };
    const from = (x: number, z: number): { x: number; y: number; z: number } => ({ x, y: 100, z: z + 100 });
    expect(h.max).toBeCloseTo(23);
    expect(hitBody(h, at, from(100, 50), down, 8)).not.toBeNull();
    expect(hitBody(h, at, from(100, 35), down, 8)).not.toBeNull(); // the ground behind it, hidden by it
    expect(hitBody(h, at, from(100, 90), down, 8)).toBeNull();
    expect(hitBody(h, at, from(130, 50), down, 8)).toBeNull();
  });
});

describe('a 3D theme on the table', () => {
  const board = (): BoardPiece[] => [piece('f', 'plateFact', 0, 0, 0, claims.slice(0, 1)), piece('e1', 'blank', 1, 0), piece('e2', 'blank', 2, 0), piece('e3', 'blank', 3, 0), piece('e4', 'blank', 4, 0)];

  it('the variant follows from the piece\'s id, the same for everyone', () => {
    const look = new SolidLook(design(newLog()), base());
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) { const v = look.variantOf({ type: 'blank', id: `s0-blank-${i}` }); seen.add(v); expect(v).toBe(hashString(`s0-blank-${i}`) % 3); }
    expect([...seen].sort()).toEqual([0, 1, 2]);
    look.dispose();
  });

  it('everything of one material is one mesh, however many pieces and belts there are', () => {
    const look = new SolidLook(design(newLog()), base()), g = gameOf(board(), [belt('a', 'e1', 0, 6), belt('b', 'e2', 0, 6)]);
    lay(look, g); finish(look); lay(look, g);
    const meshes = look.root.children[0]!.children as THREE.BatchedMesh[];
    // Two materials; what throws no shadow is apart.
    expect(meshes.map(m => [m.material === skin, m.castShadow]).sort()).toEqual([[false, false], [false, true], [true, true]]);
    look.dispose();
  });

  it('blanks that do not look at their belts are shared, buildings are built for their belts', () => {
    const log = newLog(), look = new SolidLook(design(log), base()), b = board();
    // Twice: on a slow PC the shapes for the zoomed-out view are only noted by the second drawing.
    for (let i = 0; i < 2; i++) { lay(look, gameOf(b)); finish(look); }
    const n = log.builds.length;
    lay(look, gameOf(b, [belt('a', 'e1', 0, 6)])); finish(look);
    expect(log.builds.length).toBe(n);
    const on = gameOf(b, [belt('a', 'f', 1, 6)]);
    lay(look, on); finish(look); lay(look, on); finish(look);
    // Near, then far for when the view is zoomed out.
    expect(log.builds.slice(n).map(x => [x.kind, x.belts, x.detail])).toEqual([['plateFact', 1, 'near'], ['plateFact', 1, 'far']]);
    look.dispose();
  });

  it('a building is built for its owner: for nobody while it is unclaimed or only tried, again when it is claimed and when the claim changes hands', () => {
    const log = newLog(), look = new SolidLook(design(log), base()), at = (c: BoardPiece['claims']): GameState => gameOf([piece('f', 'plateFact', 0, 0, 0, c)]);
    const owners = (from: number): (string | null | undefined)[] => log.builds.slice(from).filter(x => x.kind === 'plateFact').map(x => x.owner);
    const show = (g: GameState): void => { for (let i = 0; i < 2; i++) { lay(look, g); finish(look); } };
    show(at([]));
    expect(owners(0)).toEqual([null, null]);
    // Claimed by the first player: built again, near and far, in that player's colour, the colour of its Control Modules.
    let n = log.builds.length;
    show(at(claims.slice(0, 1)));
    expect(owners(n)).toEqual([COLORS[0], COLORS[0]]);
    // A second Control Module of the same player: again (one more stands on it), the owner the same.
    n = log.builds.length;
    show(at([claims[0]!, claims[2]!]));
    expect(owners(n)).toEqual([COLORS[0], COLORS[0]]);
    // The claim changes hands with the number of Control Modules unchanged: a changed building.
    n = log.builds.length;
    show(at([{ ...claims[0]!, ownerId: 1 }, { ...claims[2]!, ownerId: 1 }] as unknown as BoardPiece['claims']));
    expect(owners(n)).toEqual([COLORS[1], COLORS[1]]);
    // Lost again: the unclaimed building is still there, nothing is built.
    n = log.builds.length;
    show(at([]));
    expect(owners(n)).toEqual([]);
    // A piece that is only tried somewhere (a ghost, the picture of the piece to place) is nobody's.
    n = log.builds.length;
    look.begin(frame(at(claims.slice(0, 1))));
    look.tile({ type: 'plateFact', id: 'f' }, new THREE.Matrix4(), null);
    look.end();
    look.copyPiece({ type: 'plateFact', id: 'f' }, 'near').dispose();
    expect(owners(n)).toEqual([null]);
    look.dispose();
  });

  it('a building whose belts changed keeps its shape until the new one is built', () => {
    const log = newLog(), look = new SolidLook(design(log), base()), b = board().slice(0, 1);
    lay(look, gameOf(b)); finish(look);
    const n = log.builds.length, g = gameOf(b, [belt('a', 'f', 1, 6)]);
    lay(look, g);
    expect([log.builds.length, look.waiting]).toEqual([n, 1]);
    const before = copies(look);
    expect(before).toBeGreaterThan(0);
    expect(look.work(1000)).toBe(true);
    lay(look, g);
    expect(look.waiting).toBe(0);
    expect(copies(look)).toBe(before);
    look.dispose();
  });

  it('getting ready builds nothing by itself, only notes what is missing', () => {
    const log = newLog(), look = new SolidLook(design(log), base()), g = gameOf(board(), [belt('a', 'e1', 0, 6)]);
    look.dry = true;
    lay(look, g);
    expect([log.builds.length, log.belts]).toEqual([0, 0]);
    while (look.waiting > 0) { look.work(1000); }
    lay(look, g);
    expect(look.waiting).toBe(0);
    look.dispose();
  });

  it('zoomed out it draws the far shapes, and near ones until those are there', () => {
    const log = newLog(), look = new SolidLook(design(log), base()), g = gameOf(board().slice(0, 1));
    lay(look, g);
    expect(log.builds.map(b => b.detail)).toEqual(['near']);
    expect(look.setFar(true)).toBe(true);
    expect(look.setFar(true)).toBe(false);
    lay(look, g);
    expect(copies(look)).toBeGreaterThan(0);
    finish(look);
    expect(log.builds.map(b => b.detail)).toEqual(['near', 'far']);
    look.dispose();
  });

  it('things that are gone are not drawn any more', () => {
    const look = new SolidLook(design(newLog()), base()), g = gameOf(board(), [belt('a', 'e1', 0, 6)]);
    lay(look, g); finish(look); lay(look, g);
    const all = copies(look);
    lay(look, { ...g, board: g.board.slice(0, 4) });
    expect(copies(look)).toBeLessThan(all);
    lay(look, gameOf([]));
    expect(copies(look)).toBe(0);
    look.dispose();
  });

  it('a tap finds the building whose body it hits, not blanks', () => {
    const look = new SolidLook(design(newLog()), base()), g = gameOf(board());
    lay(look, g);
    const at = pointWorld(g.board[0]!, 0);
    expect(look.bodyAt({ x: 0, y: 100, z: 85 }, { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 })).toBe('f');
    expect(look.bodyAt({ x: at.x, y: 100, z: at.z + 100 }, { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 })).toBeNull();
    look.dispose();
  });

  it('time moves the theme\'s shared materials once a frame, and not while it stands still', () => {
    const log = newLog(), look = new SolidLook(design(log), base());
    lay(look, gameOf(board()));
    expect(look.moving).toBeGreaterThan(0);
    look.setTime(1); look.setTime(1); look.setTime(2);
    expect(log.ticks).toEqual([1, 2]);
    look.dispose();
  });

  it('parts that `update` moves turn on the table without being built again', () => {
    const log = newLog();
    const d = design(log, { update: (root, t, what) => { if (what === 'piece') root.children[root.children.length - 1]!.rotation.y = t; } });
    const look = new SolidLook(d, base()), g = gameOf(board().slice(0, 1));
    lay(look, g);
    const lampBatch = (look.root.children[0]!.children as THREE.BatchedMesh[]).find(m => m.material === glow && !m.castShadow)!, m = new THREE.Matrix4();
    const angle = (): number => { lampBatch.getMatrixAt(0, m); return Math.atan2(m.elements[8]!, m.elements[10]!); };
    look.setTime(0.5);
    expect(angle()).toBeCloseTo(0.5);
    look.setTime(1.2);
    expect(angle()).toBeCloseTo(1.2);
    expect(log.builds).toHaveLength(1);
    look.dispose();
  });

  it('when the theme goes, its geometry, materials and openings are let go', () => {
    const cut = { ...design(newLog()) }, before = tunnelLayers();
    const walls: SolidDesign = { ...cut, build: (p, v, r, belts, filled, d) => { const g = cut.build(p, v, r, belts, filled, d); if (belts.length > 0) g.add(new THREE.Mesh(new THREE.BoxGeometry(9, 9, 9), tunnelMaterial(skin, belts))); return g; } };
    const look = new SolidLook(walls, base()), g = gameOf(board(), [belt('a', 'f', 1, 6)]);
    lay(look, g); finish(look);
    expect(tunnelLayers()).toBeGreaterThan(before);
    let geometries = 0, materials = 0;
    const meshes = look.root.children[0]!.children as THREE.BatchedMesh[], n = meshes.length;
    for (const m of meshes) m.geometry.addEventListener('dispose', () => { geometries++; });
    const count = (): void => { materials++; };
    skin.addEventListener('dispose', count);
    look.dispose();
    skin.removeEventListener('dispose', count);
    expect(geometries).toBe(n);
    expect(materials).toBe(1);
    expect(tunnelLayers()).toBe(before);
    expect(look.root.parent).toBeNull();
  });
});

describe('barriers and the conveyors of inputs and outputs', () => {
  const made: string[] = [], box = (n: number): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(n, 1, 1), skin);
  const own = (log: Log): SolidDesign => {
    const d = design(log);
    return { ...d, parts: { ...d.parts, barrier: (): THREE.Object3D => { made.push('barrier'); return box(7); }, way: (p, s, teleporter): THREE.Object3D => { made.push(`${p.kind} ${s.kind} ${s.slot}${teleporter ? ' cut' : ''}`); return box(3); } } };
  };
  /** Copies shown of the shape that is `w` wide. */
  const shown = (look: SolidLook, w: number): THREE.Vector3[] => (look.root.children[0]!.children as THREE.BatchedMesh[]).flatMap((m) => {
    const out: THREE.Vector3[] = [], b = new THREE.Box3(), at = new THREE.Matrix4();
    for (let i = 0; i < m.instanceCount; i++) if (m.getVisibleAt(i) && m.getBoundingBoxAt(m.getGeometryIdAt(i), b) && Math.abs(b.max.x - b.min.x - w) < 1e-6) { m.getMatrixAt(i, at); out.push(new THREE.Vector3().setFromMatrixPosition(at)); }
    return out;
  });

  it('barriers stand where they are asked for, and nowhere else, without another layout and after one', () => {
    made.length = 0;
    const log = newLog(), look = new SolidLook(own(log), base()), g = gameOf([piece('e', 'blank', 0, 0)]);
    lay(look, g);
    const at = (...xs: number[]): THREE.Matrix4[] => xs.map(x => new THREE.Matrix4().makeTranslation(x, 3, 0)), xs = (): number[] => shown(look, 7).map(v => v.x).sort((a, b) => a - b);
    look.barriers!(at(1, 2, 3));
    expect(xs()).toEqual([1, 2, 3]);
    look.barriers!(at(5));
    expect(xs()).toEqual([5]);
    lay(look, g);
    expect(xs()).toEqual([5]);
    look.setFar(true);
    lay(look, g);
    look.barriers!(at(6, 7));
    expect(xs()).toEqual([6, 7]);
    look.barriers!([]);
    expect(xs()).toEqual([]);
    expect(made.filter(m => m === 'barrier').length).toBeLessThanOrEqual(2);
    expect(new SolidLook(design(newLog()), base()).barriers).toBeUndefined();
    look.dispose();
  });

  it('a belt keeps its shape when only what it joins changes; a planned route has barriers at its loose ends', () => {
    const log = newLog(), look = new SolidLook(own(log), base()), e = piece('e', 'blank', 0, 0), one = gameOf([e], [belt('a', 'e', 0, 6)]);
    lay(look, one);
    const n = log.belts;
    // A Mine beside it: one of its ends may join it now, and the belt lies as it lay.
    for (let rot = 0; rot < 6; rot++) lay(look, gameOf([e, piece('mine-2', 'mine', 1, 0, rot)], one.belts as Belt[]));
    expect(log.belts - n).toBeLessThanOrEqual(2); // (another chain length is another shape)
    const vertices = (l: SolidLook): number => l.copyBelts(one, [{ pieceId: 'e', from: 3, to: 9 }], () => true, new THREE.Color('#2f6fd6')).parts.reduce((s, p) => s + p.geometry.getAttribute('position').count, 0);
    expect(vertices(look) - vertices(new SolidLook(design(newLog()), base()))).toBe(48);
    look.dispose();
  });

  it('an input or output with a Teleporter gets the short conveyor; the building is not built again', () => {
    made.length = 0;
    const log = newLog(), look = new SolidLook(own(log), base()), p = piece('p', 'plateFact', 0, 0);
    lay(look, gameOf([p]));
    const builds = log.builds.length;
    expect(made.sort()).toEqual(['plateFact input 0', 'plateFact output 0']);
    lay(look, gameOf([{ ...p, output: { ...p.output!, teleporters: [0] } } as BoardPiece]));
    expect(made).toContain('plateFact output 0 cut');
    expect(made).not.toContain('plateFact input 0 cut');
    expect(log.builds.length).toBe(builds);
    expect(shown(look, 3)).toHaveLength(2);
    // A copy of the piece (a preview, a ghost) has its conveyors as well.
    expect(look.copyPiece({ type: 'plateFact', id: 'p' }).parts.reduce((s, x) => s + x.geometry.getAttribute('position').count, 0)).toBe(new SolidLook(design(newLog()), base()).copyPiece({ type: 'plateFact', id: 'p' }).parts.reduce((s, x) => s + x.geometry.getAttribute('position').count, 0) + 24); // two equal boxes in one place are stored once
    look.dispose();
  });
});
