// The printed set: the designer's models (public/models), every model part one InstancedMesh shared
// by all pieces of that type, so a full board stays well under the draw-call budget. The chit-board
// themes and the parts a 3D theme leaves out are drawn by this look too.

import * as THREE from 'three';
import type { Belt, BoardPiece, Material } from '../engine/state';
import type { Leaving } from './animator';
import { beltHeadMap } from './beltArrows';
import { bendBelts } from './beltModel';
import { printedCopies, type Copies } from './copies';
import { InstancedPart } from './instancedPart';
import { HEX_RADIUS, TELEPORTER_SCALE, TILE_MODEL, TILE_TOP, mineModel, type ModelName } from './layout';
import type { Look, LookFrame, MadeParts, Owner, PieceLike } from './look';
import { partsOf, type ModelLib } from './models';
import { moduleFace } from './moduleLook';
import { PRINTED_PLACES, type ModuleAt, type PlannedBelt } from './places';
import { PORTAL_STILL_TIME, portalGeometry, portalMaterial } from './portal';
import { numeralAtlas, numeralCell, NUMERAL_COLS, NUMERAL_ROWS } from './textures';

export const MATERIALS: readonly Material[] = ['ore', 'plate', 'sphere', 'tesseract'];
const TILE_MODELS = Object.values(TILE_MODEL) as ModelName[];
const MINE_MODELS: readonly ModelName[] = ['mine-1', 'mine-2', 'mine-3'];
const LAYER_SHADES = [new THREE.Color(0xd6d3d3), new THREE.Color(0xc9c5c4)] as const;

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function mat4(x: number, y: number, z: number, yaw: number, s: number): THREE.Matrix4 {
  return _m.compose(_p.set(x, y, z), _q.setFromAxisAngle(Y_AXIS, yaw), _s.set(s, s, s));
}

/**
 * Numeral decals on Control Modules: one instanced quad, each instance picks its atlas cell and
 * tints the white numeral with its own colour (near black, or dimmed for a module that cannot be rolled).
 */
class NumeralLayer {
  readonly part: InstancedPart;
  private cells: THREE.InstancedBufferAttribute;
  private readonly geometry: THREE.PlaneGeometry;

  constructor(parent: THREE.Object3D, texture: THREE.Texture) {
    this.geometry = new THREE.PlaneGeometry(13, 13);
    this.geometry.rotateX(-Math.PI / 2); // lie flat, numeral top towards -Z
    const material = new THREE.MeshStandardMaterial({ map: texture, alphaTest: 0.45, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
    material.onBeforeCompile = (shader): void => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aCell;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = (vMapUv + aCell) * vec2(${(1 / NUMERAL_COLS).toFixed(6)}, ${(1 / NUMERAL_ROWS).toFixed(6)});\n#endif`);
    };
    this.cells = new THREE.InstancedBufferAttribute(new Float32Array(32), 2);
    this.geometry.setAttribute('aCell', this.cells);
    this.part = new InstancedPart(parent, this.geometry, material, { colors: true }, 16);
  }

  begin(): void { this.part.begin(); }

  push(matrix: THREE.Matrix4, numeral: number, color: THREE.Color): void {
    const i = this.part.count;
    if (i * 2 + 2 > this.cells.array.length) {
      const next = new THREE.InstancedBufferAttribute(new Float32Array(this.cells.array.length * 2), 2);
      (next.array as Float32Array).set(this.cells.array as Float32Array);
      this.cells = next;
      this.geometry.setAttribute('aCell', next);
    }
    const [cx, cy] = numeralCell(numeral);
    this.cells.setXY(i, cx, cy);
    this.part.push(matrix, color);
  }

  end(): void {
    this.cells.needsUpdate = true;
    this.part.end();
  }

  dispose(): void {
    this.part.dispose();
    this.part.material.dispose();
    this.geometry.dispose();
  }
}

/** Bent belts as one geometry. */
function joinBent(gs: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const verts = gs.reduce((a, g) => a + g.getAttribute('position').count, 0), count = gs.reduce((a, g) => a + g.getIndex()!.count, 0);
  for (const name of ['position', 'normal', 'color']) {
    const v = new Float32Array(verts * 3);
    let at = 0;
    for (const g of gs) { const a = g.getAttribute(name).array as Float32Array; v.set(a, at); at += a.length; }
    out.setAttribute(name, new THREE.BufferAttribute(v, 3));
  }
  const index = new Uint32Array(count);
  let at = 0, base = 0;
  for (const g of gs) {
    const i = g.getIndex()!.array;
    for (let k = 0; k < i.length; k++) index[at + k] = i[k]! + base;
    at += i.length; base += g.getAttribute('position').count;
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  return out;
}

export class PrintedLook implements Look {
  readonly root = new THREE.Group();
  readonly places = PRINTED_PLACES;
  readonly castsShadow: boolean = false;
  readonly tall: boolean = false;
  readonly cardBack: THREE.Texture | null = null;
  get pending(): number { return this.unbent.size; }
  readonly waiting: number = 0;
  dry = false;

  private readonly tileParts = new Map<ModelName, InstancedPart[]>();
  private readonly mineGroups = new Map<ModelName, THREE.Group>();
  private readonly modules: InstancedPart;
  private readonly numerals: NumeralLayer;
  private readonly atlas: THREE.Texture;
  private readonly materialParts = new Map<Material, InstancedPart>();
  private readonly meeples: InstancedPart;
  private readonly teleporters: InstancedPart[];
  /** The glowing portal on each Teleporter's end (portal.ts): one instanced quad, the Teleporters' own matrices. */
  private readonly portals: InstancedPart;
  private readonly portalMat: THREE.ShaderMaterial;
  private readonly portalGeo: THREE.BufferGeometry;
  private readonly stackLayers: InstancedPart;
  private readonly stackTops: InstancedPart[] = [];
  private readonly beltBase: THREE.BufferGeometry;
  private readonly beltFar: THREE.BufferGeometry;
  private readonly beltMaterial: THREE.MeshStandardMaterial;
  private beltMesh: THREE.Mesh | null = null;
  private beltKey = '';
  /** Belts dropping into place, drawn on their own until they lie (then merged with the rest). */
  private readonly dropBelts = new Map<string, THREE.Mesh>();
  /** Belts leaving the table (picked up, or with their piece), drawn on their own until they are gone. */
  private readonly goneBelts = new Map<string, THREE.Mesh>();
  private readonly copies: Copies;
  private far = false;
  private frame: LookFrame | null = null;
  /** True once something was drawn that has to be taken away when this look rests. */
  private used = false;

  /** `farLib`: the same models with lighter geometry, used when zoomed out (see models.ts farDetail). */
  constructor(private readonly lib: ModelLib, private readonly farLib: ModelLib = lib) {
    for (const name of TILE_MODELS) {
      this.tileParts.set(name, partsOf(lib, name).map(p => new InstancedPart(this.root, p.geometry, p.mat, { receive: true }, 32)));
    }
    for (const name of MINE_MODELS) {
      const g = new THREE.Group();
      g.name = name;
      g.matrixAutoUpdate = false;
      for (const p of partsOf(lib, name)) {
        const m = new THREE.Mesh(p.geometry, p.mat);
        m.receiveShadow = true;
        g.add(m);
      }
      g.visible = false;
      this.root.add(g);
      this.mineGroups.set(name, g);
    }
    const cm = partsOf(lib, 'control-module')[0]!;
    this.modules = new InstancedPart(this.root, cm.geometry, cm.mat, { cast: true, receive: true, colors: true });
    this.atlas = numeralAtlas();
    this.numerals = new NumeralLayer(this.root, this.atlas);
    for (const m of MATERIALS) {
      const p = partsOf(lib, m)[0]!;
      this.materialParts.set(m, new InstancedPart(this.root, p.geometry, p.mat, { cast: true, receive: true }));
    }
    const meeple = partsOf(lib, 'meeple')[0]!;
    this.meeples = new InstancedPart(this.root, meeple.geometry, meeple.mat, { cast: true, receive: true, colors: true }, 4);

    // Teleporters: the designer's model, tinted with the owner's colour like the meeples (one
    // instanced mesh per colour part; the model has a single 'player' part).
    this.teleporters = partsOf(lib, 'teleporter').map(p => new InstancedPart(this.root, p.geometry, p.mat, { cast: true, receive: true, colors: p.material === 'player' }, 8));
    this.portalGeo = portalGeometry();
    this.portalMat = portalMaterial(PORTAL_STILL_TIME);
    this.portals = new InstancedPart(this.root, this.portalGeo, this.portalMat, {}, 8);

    // Face-down stacks: plain hexagonal layers, with a real (flipped) blank tile on top so the
    // holes of the tile back show.
    const prism = new THREE.CylinderGeometry(HEX_RADIUS - 0.4, HEX_RADIUS - 0.4, TILE_TOP - 0.08, 6);
    prism.translate(0, (TILE_TOP - 0.08) / 2, 0);
    this.stackLayers = new InstancedPart(this.root, prism, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), { cast: true, receive: true, colors: true }, 64);
    for (const p of partsOf(lib, 'tile-blank')) this.stackTops.push(new InstancedPart(this.root, p.geometry, p.mat, { cast: true, receive: true }, 4));

    this.beltBase = partsOf(lib, 'belt')[0]!.geometry;
    this.beltBase.computeBoundingBox();
    this.copies = printedCopies(lib, this.beltBase);
    this.beltFar = partsOf(farLib, 'belt')[0]!.geometry;
    this.beltMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 });
  }

  /** Every part whose instances are written afresh in each rebuild. */
  private *instanced(): Iterable<{ begin(): void; end(): void }> {
    for (const parts of this.tileParts.values()) yield* parts;
    yield this.modules; yield this.numerals; yield this.meeples;
    yield* this.teleporters;
    yield this.portals;
    yield* this.materialParts.values();
    yield this.stackLayers;
    yield* this.stackTops;
  }

  setFar(far: boolean): boolean {
    if (far === this.far) return false;
    this.far = far;
    const src = far ? this.farLib : this.lib;
    for (const [name, parts] of this.tileParts) {
      const geo = partsOf(src, name);
      parts.forEach((p, i) => p.setGeometry(geo[i]!.geometry));
    }
    for (const [name, g] of this.mineGroups) {
      const geo = partsOf(src, name);
      g.children.forEach((m, i) => { (m as THREE.Mesh).geometry = geo[i]!.geometry; });
    }
    this.beltKey = '';
    return true;
  }

  begin(f: LookFrame): void {
    this.frame = f;
    this.used = true;
    for (const p of this.instanced()) p.begin();
    for (const g of this.mineGroups.values()) g.visible = false;
  }

  end(): void {
    for (const p of this.instanced()) p.end();
  }

  /** Draw nothing (another look draws the table now), and let go of what was made for the state shown. */
  rest(): void {
    if (!this.used || !this.frame) return;
    this.begin({ ...this.frame, game: null });
    this.end();
    this.belts([], new Map(), []);
    this.used = false;
  }

  tile(piece: PieceLike, m: THREE.Matrix4, _on: BoardPiece | null = null): void {
    if (piece.type !== 'mine') {
      for (const part of this.tileParts.get(TILE_MODEL[piece.type])!) part.push(m);
      return;
    }
    const g = this.mineGroups.get(mineModel(piece.id));
    if (!g || g.visible) return;
    g.visible = true;
    g.matrix.copy(m);
    g.matrixWorldNeedsUpdate = true;
  }

  module(at: ModuleAt, n: number, owner: Owner, skipped: boolean): void {
    // A module below the number of Mines in play can never be rolled: greyed out.
    const look = moduleFace(owner.color, skipped);
    this.modules.push(mat4(at.x, at.y, at.z, at.yaw, at.s), look.face);
    this.numerals.push(mat4(at.x, at.y + 2 * at.s + 0.04, at.z, at.yaw, at.s), n, look.numeral);
  }

  material(m: Material, at: THREE.Matrix4): void { this.materialParts.get(m)!.push(at); }

  meeple(at: THREE.Matrix4, owner: Owner): void { this.meeples.push(at, owner.color); }

  teleporter(at: { x: number; y: number; z: number; yaw: number }, k: number, owner: Owner, _buffer: 'input' | 'output' = 'input'): void {
    const m = mat4(at.x, at.y, at.z, at.yaw, TELEPORTER_SCALE * k);
    for (const part of this.teleporters) part.push(m, owner.color);
    this.portals.push(m);
  }

  layer(m: THREE.Matrix4, k: number): void { this.stackLayers.push(m, LAYER_SHADES[k % 2]); }
  back(m: THREE.Matrix4): void { for (const t of this.stackTops) t.push(m); }
  die(_value: number, _m: THREE.Matrix4): boolean { return false; }

  // ── Belts ──────────────────────────────────────────────────────────────────────────────────────

  private bend(game: NonNullable<LookFrame['game']>, belts: readonly Belt[]): THREE.Mesh {
    const g = bendBelts(this.far ? this.beltFar : this.beltBase, game, b => this.frame!.colorOf(b), belts, beltHeadMap(game));
    const mesh = new THREE.Mesh(g, this.beltMaterial);
    mesh.castShadow = true;
    return mesh;
  }

  /** Bend the whole-belt model along each belt's curve and merge them all into one mesh. */
  belts(laid: readonly Belt[], dropping: ReadonlyMap<string, number>, gone: Leaving['belts']): void {
    const f = this.frame, game = f?.game ?? null;
    this.updateGone(gone);
    for (const [id, mesh] of this.dropBelts) if (!dropping.has(id)) this.away(this.dropBelts, id, mesh);
    if (game) for (const [id, y] of dropping) {
      let mesh = this.dropBelts.get(id);
      if (!mesh) {
        const belt = game.belts.find(b => b.id === id);
        if (!belt) continue;
        mesh = this.bend(game, [belt]);
        this.root.add(mesh);
        this.dropBelts.set(id, mesh);
      }
      mesh.position.y = y;
    }
    // A belt turns round when a later piece decides which way its chain runs, so its head is in the key.
    const heads = game && laid.length > 0 ? this.beltHeads(game) : null;
    const key = laid.map(b => `${b.id}/${b.ownerId}/${heads?.get(b.id) ?? ''}`).join('|') + '#' + (f?.colorKey ?? '');
    if (key === this.beltKey) return;
    this.beltKey = key;
    this.unbent.clear();
    if (this.beltMesh) {
      this.root.remove(this.beltMesh);
      this.beltMesh.geometry.dispose();
      this.beltMesh = null;
    }
    if (!game || laid.length === 0) return;
    this.beltMesh = new THREE.Mesh(this.bentTogether(game, laid, heads!), this.beltMaterial);
    this.beltMesh.castShadow = true;
    this.beltMesh.receiveShadow = true;
    this.root.add(this.beltMesh);
  }

  /** Each belt as it was bent last, near and far, so that laying one belt does not bend all the others again. */
  private readonly bent = new Map<string, { key: string; near?: THREE.BufferGeometry; far?: THREE.BufferGeometry }>();
  /** How to bend the belts of the state shown whose other level of detail is still missing (done in `work`). */
  private readonly unbent = new Map<string, () => void>();

  private bentTogether(game: NonNullable<LookFrame['game']>, laid: readonly Belt[], heads: ReadonlyMap<string, number>): THREE.BufferGeometry {
    const f = this.frame!, lifts = this.places.lifts(game), pieces = new Map(game.board.map(p => [p.id, p])), all = new Set(laid.map(b => b.id));
    for (const id of this.bent.keys()) if (!all.has(id)) this.bent.delete(id);
    const now = this.far ? 'far' : 'near', other = this.far ? 'near' : 'far';
    return joinBent(laid.map((belt) => {
      const p = pieces.get(belt.pieceId), lift = lifts.get(belt.id), color = f.colorOf(belt.ownerId);
      const key = `${p ? `${p.type}|${p.coord.q},${p.coord.r},${p.rotation ?? 0}` : ''}|${belt.fromPoint}>${belt.toPoint}|${heads.get(belt.id) ?? ''}|${color.getHexString()}|${lift?.max ? lift.lift.map(v => v.toFixed(3)).join() : ''}`;
      let b = this.bent.get(belt.id);
      if (b?.key !== key) this.bent.set(belt.id, b = { key });
      const entry = b, bend = (d: 'near' | 'far'): THREE.BufferGeometry => entry[d] ??= bendBelts(d === 'far' ? this.beltFar : this.beltBase, { board: p ? [p] : [], belts: game.belts }, () => color, [belt], heads, lifts);
      if (!entry[other]) this.unbent.set(belt.id, () => { bend(other); });
      return bend(now);
    }));
  }

  private away(from: Map<string, THREE.Mesh>, id: string, mesh: THREE.Mesh): void {
    this.root.remove(mesh);
    mesh.geometry.dispose();
    from.delete(id);
  }

  /** Belts leaving the table, each drawn on its own, lifted and shrunk about its middle. */
  private updateGone(gone: Leaving['belts']): void {
    const keep = new Set(gone.map(g => g.beltId));
    for (const [id, mesh] of this.goneBelts) if (!keep.has(id)) this.away(this.goneBelts, id, mesh);
    for (const g of gone) {
      let mesh = this.goneBelts.get(g.beltId);
      if (!mesh) {
        const belt = g.game.belts.find(b => b.id === g.beltId);
        if (!belt) continue;
        mesh = this.bend(g.game, [belt]);
        mesh.geometry.computeBoundingBox();
        this.root.add(mesh);
        this.goneBelts.set(g.beltId, mesh);
      }
      const c = mesh.geometry.boundingBox!.getCenter(new THREE.Vector3());
      mesh.scale.setScalar(g.s);
      mesh.position.set(c.x * (1 - g.s), g.y + c.y * (1 - g.s), c.z * (1 - g.s));
    }
  }

  private headsFor: LookFrame['game'] = null;
  private heads: ReadonlyMap<string, number> = new Map();

  /** The head (the end material leaves by) of every belt in `game`, worked out once per state. */
  private beltHeads(game: NonNullable<LookFrame['game']>): ReadonlyMap<string, number> {
    if (game !== this.headsFor) {
      this.headsFor = game;
      this.heads = beltHeadMap(game);
    }
    return this.heads;
  }

  // ── Copies ─────────────────────────────────────────────────────────────────────────────────────

  copyPiece(piece: PieceLike): MadeParts { return this.copies.copyPiece(piece); }
  copyMeeple(color: THREE.Color): MadeParts { return this.copies.copyMeeple(color); }
  copyBelts(game: LookFrame['game'], segs: readonly PlannedBelt[], which: (i: number) => boolean, color: THREE.Color): MadeParts {
    return this.copies.copyBelts(game, segs, which, color);
  }

  // ── Motion ─────────────────────────────────────────────────────────────────────────────────────

  /** How many Teleporters (and so portals) the last rebuild drew. */
  get moving(): number { return this.portals.count; }
  /** Set the portals' swirl time (seconds); a fixed value gives a still frame. */
  setTime(t: number): void { this.portalMat.uniforms['uTime']!.value = t; }
  work(ms: number): boolean {
    const t0 = performance.now();
    for (const [id, bend] of this.unbent) {
      if (performance.now() - t0 >= ms) break;
      this.unbent.delete(id);
      bend();
    }
    return false;
  }

  dispose(): void {
    for (const [id, mesh] of this.dropBelts) this.away(this.dropBelts, id, mesh);
    for (const [id, mesh] of this.goneBelts) this.away(this.goneBelts, id, mesh);
    this.portals.dispose();
    this.portalGeo.dispose();
    this.portalMat.dispose();
    // (Their geometries and materials are the models', which the table and the studio share.)
    for (const parts of this.tileParts.values()) for (const p of parts) p.dispose();
    for (const p of [this.modules, this.meeples, ...this.teleporters, ...this.materialParts.values(), ...this.stackTops]) p.dispose();
    this.stackLayers.mesh.geometry.dispose();
    this.stackLayers.material.dispose();
    this.stackLayers.dispose();
    this.beltMaterial.dispose();
    this.numerals.dispose();
    this.atlas.dispose();
    this.beltMesh?.geometry.dispose();
    this.bent.clear();
    this.unbent.clear();
    this.root.clear();
  }
}
