// A 3D theme on the table: the pieces, belts and parts a design builds (src/themes/lib/types.ts
// SolidDesign), drawn through batches (batches.ts) so that a full board stays a handful of draw
// calls. A shape is known by everything it depends on; only missing ones are built, and while one is
// being built the thing it is for keeps the shape it had. What a design leaves out is drawn printed.

import * as THREE from 'three';
import type { Belt, BoardPiece, GameState, Material, PieceType } from '../../engine/state';
import { PLAYER_COLOR_HEX, PLAYER_COLOR_IDS } from '../../session/playerColors';
import type { BoardBelt } from '../../themes/lib/belts';
import { barrierAt } from '../../themes/lib/connect';
import { pieceRng, variantsOf } from '../../themes/lib/face';
import { hashString } from '../../themes/lib/noise';
import { kindOf, pieceInfo } from '../../themes/lib/pieceInfo';
import { releaseTunnel, restTunnels, type TunnelData } from '../../themes/lib/tunnels';
import { PIECE_KINDS, type Animated, type Detail, type Parts, type PieceBelt, type PieceInfo, type PlayerColor, type SolidDesign, type Stub } from '../../themes/lib/types';
import { teleporterOn } from '../../engine/rules/teleporters';
import type { Leaving } from '../animator';
import { DIE_SIZE, HEX_RADIUS, TILE_TOP, piecePlacement, type Placement } from '../layout';
import type { Look, LookFrame, LookPart, MadeParts, Owner, PieceLike } from '../look';
import { moduleFace } from '../moduleLook';
import { InstancedPart } from '../instancedPart';
import type { ModuleAt, Places, PlannedBelt } from '../places';
import type { PrintedLook } from '../printedLook';
import { Batches, type Batch } from './batches';
import { heightMap, hitBody, type HeightMap, type V3 } from './heightMap';
import { flatten, tilted } from './shapes';
import { DesignBelts, solidPlaces } from './solidPlaces';

/** Time one rebuild may spend on shapes for things that have none yet (ms); the rest follow in the next slices. */
const AT_ONCE_MS = 10;
/** A shape nothing on the table uses is kept this long (ms) in case it comes back. */
const KEEP_MS = 30_000;
/** Bodies count for taps only where they stand clearly over the ground (mm). */
const BODY_FLOOR = TILE_TOP + 5;

const UP = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _at = new THREE.Matrix4(), _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _inv = new THREE.Matrix4();
function placeAt(x: number, y: number, z: number, yaw: number, s: number): THREE.Matrix4 {
  return _at.compose(_p.set(x, y, z), _q.setFromAxisAngle(UP, yaw), _s.set(s, s, s));
}

interface Slot {
  readonly batch: Batch; readonly geo: number; readonly ids: number[];
  readonly mesh: THREE.Object3D | null; readonly pivot: THREE.Object3D | null;
  /** The place of a moving or turning leaf in the thing: above and below the node that turns to the viewer. */
  readonly pre: THREE.Matrix4; readonly post: THREE.Matrix4; shown: boolean;
}
interface Loose { readonly from: THREE.Object3D; readonly copies: THREE.Object3D[] }

/** One thing a design built, and the copies of it on the table. */
class Shape {
  readonly slots: Slot[];
  readonly loose: Loose[];
  readonly tunnels: readonly TunnelData[];
  readonly vertices: number;
  /** `update` moves something in it. */
  readonly moves: boolean;
  /** Where its copies are. */
  readonly places: THREE.Matrix4[] = [];
  n = 0;
  private shown = 0;
  seen = 0;
  height: HeightMap | null = null;
  gone = false;

  constructor(readonly root: THREE.Object3D, readonly what: Animated, design: SolidDesign, private readonly batches: Batches, tall: boolean) {
    const moving = movingParts(root, what, design);
    this.moves = moving.size > 0;
    const flat = flatten(root, o => moving.has(o));
    this.tunnels = flat.tunnels;
    this.slots = flat.leaves.map((l): Slot => {
      const batch = batches.of(l);
      return { batch, geo: batch.add(l.geometry), ids: [], mesh: l.mesh, pivot: l.pivot, pre: new THREE.Matrix4(), post: new THREE.Matrix4(), shown: true };
    });
    this.loose = flat.loose.map(from => ({ from, copies: [] }));
    for (const { from } of this.loose) { const m = (from as THREE.Mesh).material; for (const x of Array.isArray(m) ? m : m ? [m] : []) batches.materials.add(x); }
    this.vertices = flat.leaves.reduce((a, l) => a + l.geometry.index!.count, 0);
    if (tall) this.height = heightMap(flat.leaves.filter(l => !l.mesh).map(l => ({ position: l.geometry.getAttribute('position').array, index: l.geometry.index!.array })));
    this.pose();
  }

  /** Read the places of its moving parts. */
  pose(): void {
    this.root.updateMatrixWorld(true);
    _inv.copy(this.root.matrixWorld).invert();
    for (const s of this.slots) {
      if (!s.mesh) continue;
      s.shown = visible(s.mesh, this.root);
      if (s.pivot) {
        s.pre.multiplyMatrices(_inv, s.pivot.matrixWorld);
        s.post.copy(s.pivot.matrixWorld).invert().multiply(s.mesh.matrixWorld);
      } else s.post.multiplyMatrices(_inv, s.mesh.matrixWorld);
    }
  }

  begin(): void { this.n = 0; }

  push(at: THREE.Matrix4, az: number): void {
    const i = this.n++;
    (this.places[i] ??= new THREE.Matrix4()).copy(at);
    this.put(i, az);
  }

  private put(i: number, az: number): void {
    const at = this.places[i]!;
    for (const s of this.slots) {
      const id = s.ids[i] ?? (s.ids[i] = s.batch.instance(s.geo));
      const mesh = s.batch.mesh;
      if (!s.mesh) mesh.setMatrixAt(id, at);
      else {
        _m.copy(at);
        if (s.pivot) _m.multiply(s.pre).multiply(_r.makeRotationY(az - Math.atan2(at.elements[8]!, at.elements[10]!)));
        mesh.setMatrixAt(id, _m.multiply(s.post));
      }
      mesh.setVisibleAt(id, s.shown);
    }
    for (const l of this.loose) {
      let c = l.copies[i];
      if (!c) {
        c = l.copies[i] = l.from.clone(false);
        c.matrixAutoUpdate = false;
        c.castShadow = false;
        this.batches.root.add(c);
      }
      c.matrix.multiplyMatrices(at, _m.multiplyMatrices(_inv.copy(this.root.matrixWorld).invert(), l.from.matrixWorld));
      c.matrixWorldNeedsUpdate = true;
      c.visible = visible(l.from, this.root);
    }
  }

  /** Copies not wanted any more are hidden. */
  end(): void {
    for (let i = this.n; i < this.shown; i++) {
      for (const s of this.slots) if (s.ids[i] !== undefined) s.batch.mesh.setVisibleAt(s.ids[i]!, false);
      for (const l of this.loose) if (l.copies[i]) l.copies[i]!.visible = false;
    }
    this.shown = this.n;
  }

  /** Put every copy in its place again (its moving parts moved). */
  again(az: number): void { this.pose(); for (let i = 0; i < this.n; i++) this.put(i, az); }

  dispose(): void {
    this.gone = true;
    for (const s of this.slots) { for (const id of s.ids) s.batch.release(id); s.batch.remove(s.geo); }
    for (const l of this.loose) for (const c of l.copies) c.removeFromParent();
    for (const t of this.tunnels) releaseTunnel(t);
  }
}

function visible(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) { if (!p.visible) return false; if (p === root) break; }
  return true;
}

/** The meshes `update` moves, shows or hides, found by asking it for a few moments. */
function movingParts(root: THREE.Object3D, what: Animated, design: SolidDesign): Set<THREE.Object3D> {
  const out = new Set<THREE.Object3D>();
  if (!design.update) return out;
  const list: THREE.Object3D[] = [];
  root.traverse((o) => { if (o !== root) list.push(o); });
  const state = (): string[] => { root.updateMatrixWorld(true); return list.map(o => (visible(o, root) ? '' : 'hidden') + o.matrixWorld.elements.map(e => e.toFixed(4)).join()); };
  design.update(root, 0.31, what);
  const first = state();
  for (const t of [1.27, 2.9, 5.53]) {
    design.update(root, t, what);
    state().forEach((s, i) => { if (s !== first[i]) out.add(list[i]!); });
  }
  return out;
}

type Make = (d: Detail) => THREE.Object3D;
interface Wanted { readonly what: Animated; readonly make: Make; readonly detail: Detail; readonly tall: boolean }

export class SolidLook implements Look {
  readonly root = new THREE.Group();
  readonly places: Places;
  readonly rim: boolean;
  readonly castsShadow = true;
  readonly tall = true;
  readonly cardBack: THREE.Texture | null;
  private readonly batches = new Batches();
  private readonly shapes = new Map<string, Shape>();
  private readonly belts_: DesignBelts;
  private detail: Detail = 'near';
  private frame: LookFrame | null = null;
  private live = new Set<Shape>();
  /** The shape each thing on the table was drawn with last: it stays until the wanted one is built. */
  private readonly last = new Map<string, Shape>();
  /** Shapes something on the table waits for, and ones worth having ready (the other detail). */
  private readonly wanted = new Map<string, Wanted>();
  private readonly later = new Map<string, Wanted>();
  /** Kinds of piece whose build looks at the belts on it. */
  private readonly beltless = new Map<string, boolean>();
  private readonly slabs: InstancedPart;
  private readonly slabColors: readonly [THREE.Color, THREE.Color];
  private readonly bodies = new Map<string, { shape: Shape; at: Placement }>();
  private colorIds: readonly PlayerColor[] = PLAYER_COLOR_IDS;
  private colorKey = '';
  private time = NaN;
  private rebuilds = 0;
  private spent = 0;
  /** Nothing is built while the state is laid out: everything missing is only noted (getting ready). */
  dry = false;
  private beltsDrawn = 0;
  /** One of each kind of thing, for designs that move shared materials in `update`. */
  private readonly samples = new Map<Animated, THREE.Object3D>();

  constructor(private readonly design: SolidDesign, private readonly base: PrintedLook) {
    this.rim = design.look?.glow !== 'soft';
    this.belts_ = new DesignBelts(design);
    this.places = solidPlaces(design, this.belts_);
    this.root.add(this.batches.root);
    const under = new THREE.Color(design.look?.underside ?? '#6c7078');
    this.slabColors = [under, under.clone().multiplyScalar(0.86)];
    const prism = new THREE.CylinderGeometry(HEX_RADIUS - 0.4, HEX_RADIUS - 0.4, TILE_TOP - 0.08, 6).translate(0, (TILE_TOP - 0.08) / 2, 0);
    this.slabs = new InstancedPart(this.root, prism, new THREE.MeshStandardMaterial({ roughness: 0.8 }), { cast: true, receive: true, colors: true }, 64);
    const barrier = design.parts?.barrier;
    if (barrier) this.barriers = (at): void => { this.putBarriers(barrier, at); };
    const paint = design.parts?.cardBack;
    this.cardBack = paint ? cardBack((c, w, h) => { paint(c, w, h); }) : null;
  }

  // ── Shapes ─────────────────────────────────────────────────────────────────────────────────────

  private build(key: string, w: Wanted): Shape {
    const t0 = performance.now(), root = w.make(w.detail), t1 = performance.now();
    const s = new Shape(root, w.what, this.design, this.batches, w.tall && w.detail === 'near');
    const c = this.costs[`${key.split('|').slice(0, 2).join(' ')} ${w.detail}`] ??= { n: 0, design: 0, table: 0, worst: 0, triangles: 0 };
    c.n++; c.design += t1 - t0; c.table += performance.now() - t1; c.worst = Math.max(c.worst, performance.now() - t0); c.triangles = Math.max(c.triangles, s.vertices / 3);
    // Nothing leaner in the design for the zoomed-out board: one shape does for both.
    const other = this.shapes.get(sibling(key, w.detail));
    if (other && !other.gone && other.vertices === s.vertices) { s.dispose(); this.shapes.set(key, other); return other; }
    s.seen = this.rebuilds;
    this.shapes.set(key, s);
    if (this.design.update && !this.design.tick && !this.samples.has(w.what)) this.samples.set(w.what, s.root);
    if (s.moves && !Number.isNaN(this.time)) { this.design.update!(s.root, this.time, w.what); s.pose(); }
    return s;
  }

  /**
   * The shape for something on the table, or the best there is until it is built: what the thing was
   * drawn with last, or the other detail; null when there is nothing yet. `id`: the thing.
   * `small`: quick to build, so never put off.
   */
  private shape(key0: string, id: string | null, what: Animated, make: Make, small = false): Shape | null {
    const d = this.detail, key = `${key0}|${d}`, tall = what === 'piece', other = `${key0}|${d === 'near' ? 'far' : 'near'}`;
    let s = this.shapes.get(key);
    if (!s) {
      const before = (id === null ? undefined : this.last.get(id)) ?? this.shapes.get(other), w: Wanted = { what, make, detail: d, tall };
      const usable = before && !before.gone ? before : null;
      if (!this.dry && (small ? !usable : !usable && this.spent < AT_ONCE_MS)) {
        const t0 = performance.now();
        s = this.build(key, w);
        this.spent += performance.now() - t0;
      } else {
        this.wanted.set(key, w);
        if (usable) usable.seen = this.rebuilds;
        return usable;
      }
    }
    s.seen = this.rebuilds;
    if (id !== null) this.last.set(id, s);
    const o = this.shapes.get(other);
    if (o) o.seen = this.rebuilds; else this.later.set(other, { what, make, detail: d === 'near' ? 'far' : 'near', tall });
    return s;
  }

  private draw(s: Shape | null, at: THREE.Matrix4): void {
    if (!s) return;
    if (!this.live.has(s)) { this.live.add(s); s.begin(); }
    s.push(at, this.frame!.az);
  }

  /** Have a piece of every kind and variant ready, before any game is shown (the first board is then drawn at once). */
  warm(): void {
    for (const kind of PIECE_KINDS) for (let v = 0; v < variantsOf(this.design, kind); v++) {
      const like: PieceLike = { type: kind.startsWith('mine') ? 'mine' : kind as PieceType, id: kind.startsWith('mine') ? kind : 'warm' };
      const { key, make } = this.pieceKey(like, [], 0, v);
      this.shape(key, null, 'piece', make);
    }
    const way = this.design.parts?.way;
    if (way) for (const kind of PIECE_KINDS) for (const s of pieceInfo(kind).stubs) for (const cut of [false, true]) this.way(way, pieceInfo(kind), s, cut);
  }

  get pending(): number { return this.wanted.size + this.later.size; }

  work(ms: number): boolean {
    const t0 = performance.now();
    let news = false;
    for (const list of [this.wanted, this.later]) for (const [key, w] of list) {
      if (performance.now() - t0 >= ms) return news;
      list.delete(key);
      if (this.shapes.has(key)) continue;
      this.build(key, w);
      if (list === this.wanted) news = true;
    }
    return news;
  }

  /** Something could not be loaded (never: everything is built here). */
  readonly trouble: Error | null = null;

  /** Only what is wanted now (the other detail can wait). */
  get waiting(): number { return this.wanted.size; }

  setFar(far: boolean): boolean {
    const d: Detail = far ? 'far' : 'near';
    if (d === this.detail) return false;
    this.detail = d;
    return true;
  }

  // ── One rebuild ────────────────────────────────────────────────────────────────────────────────

  /** The printed set, for the parts drawn with it. While getting ready they belong to the look shown, so they are left alone. */
  private get printed(): PrintedLook | null { return this.dry ? null : this.base; }

  begin(f: LookFrame): void {
    this.frame = f;
    this.rebuilds++;
    this.spent = 0;
    this.wanted.clear();
    this.later.clear();
    this.before = this.live;
    this.live = new Set();
    this.bodies.clear();
    this.slabs.begin();
    this.printed?.begin(f);
    if (f.colorKey !== this.colorKey) {
      this.colorKey = f.colorKey;
      this.colorIds = Array.from({ length: 6 }, (_, i) => colorId(f.colorOf(i)));
      this.belts_.colors = this.colorIds;
    }
  }
  private before: Set<Shape> = new Set();

  end(): void {
    for (const s of this.before) if (!this.live.has(s) && !s.gone) { s.begin(); s.end(); }
    for (const s of this.live) s.end();
    this.slabs.end();
    this.printed?.end();
    if (this.rebuilds % 64 === 0) this.tidy();
  }

  private stale = new Map<Shape, number>();
  /** Lets go of shapes nothing has used for a while. */
  private tidy(): void {
    const now = performance.now();
    for (const [key, s] of this.shapes) {
      if (s.seen >= this.rebuilds - 1) { this.stale.delete(s); continue; }
      const since = this.stale.get(s);
      if (since === undefined) { this.stale.set(s, now); continue; }
      if (now - since < KEEP_MS || [...this.samples.values()].includes(s.root)) continue;
      this.stale.delete(s);
      this.shapes.delete(key);
      if (!s.gone && ![...this.shapes.values()].includes(s)) s.dispose();
    }
    const here = new Set(this.frame?.game ? [...this.frame.game.board.map(p => p.id), ...this.frame.game.belts.map(b => b.id)] : []);
    for (const id of this.last.keys()) if (!here.has(id)) this.last.delete(id);
  }

  variantOf(piece: PieceLike): number { return hashString(piece.id) % variantsOf(this.design, kindOf(piece)); }

  /**
   * A piece's shape: its kind and variant, how many Control Modules stand on it and whose they are
   * (`owner`: that player's colour, null on a building nobody has claimed), and (if the design looks
   * at them) the belts lying on it.
   */
  private pieceKey(piece: PieceLike, belts: readonly BoardBelt[], filled: number, variant = this.variantOf(piece), owner: string | null = null): { key: string; make: Make } {
    const kind = kindOf(piece), face = `${kind}|${variant}`, info = pieceInfo(kind);
    const on = this.beltless.get(face) ? [] : belts;
    const key = `piece|${face}|${filled}${owner ?? ''}|${on.map(b => `${b.from}>${b.to}${b.owner}${this.endsOf(b)}`).join(',')}`;
    return {
      key,
      make: (d): THREE.Object3D => {
        // Told by whether it is looked at at all: a blank without belts in its art is shared.
        let looked = false;
        const seen = new Proxy<readonly PieceBelt[]>(on, { get: (t, k, r): unknown => { looked = true; return Reflect.get(t, k, r) as unknown; } });
        const root = this.design.build(info, variant, pieceRng(kind, variant), seen, filled, d, owner);
        if (!looked && kind === 'blank') this.beltless.set(face, true);
        return root;
      },
    };
  }

  tile(piece: PieceLike, m: THREE.Matrix4, on: BoardPiece | null): void {
    const at = _tile.copy(m), game = this.frame?.game ?? null;
    const belts = on && game ? this.belts_.of(game).byPiece.get(piece.id) ?? [] : [];
    const { key, make } = this.pieceKey(piece, belts, on?.claims.length ?? 0, undefined, this.ownerOf(on));
    const s = this.shape(key, on ? piece.id : null, 'piece', make);
    if (!s) {
      // Not built yet: a plain slab in its place.
      if (piece.type === 'mine') for (const x of [-HEX_RADIUS * 0.866, HEX_RADIUS * 0.866]) this.slabs.push(_m.copy(at).multiply(_r.makeTranslation(x, 0, 0)), this.slabColors[0]);
      else this.slabs.push(at, this.slabColors[0]);
      return;
    }
    this.draw(s, at);
    this.ways(piece, on, at);
    // Turning over: the plain underside closes it (a design builds nothing there).
    if (!on && tilted(at)) this.slabs.push(_m.copy(at).multiply(_r.makeScale(1, 0.1, 1)), this.slabColors[0]);
    if (on) this.bodies.set(piece.id, { shape: s, at: piecePlacement(on) });
  }

  /** The colour of the player who has claimed a building (all its Control Modules are one player's), as that player's Control Modules and meeple have it; null: nobody has, or it does not lie on the board. */
  private ownerOf(on: BoardPiece | null): string | null {
    const claim = on?.claims[0];
    return claim && this.frame ? `#${this.frame.colorOf(claim.ownerId).getHexString()}` : null;
  }

  /** The conveyors of a building's inputs and outputs. One with a Teleporter on it goes no further than that. */
  private ways(piece: PieceLike, on: BoardPiece | null, at: THREE.Matrix4): void {
    const own = this.design.parts?.way;
    if (!own) return;
    const info = pieceInfo(kindOf(piece));
    for (const s of info.stubs) this.draw(this.way(own, info, s, !!on && teleporterOn(on[s.kind], s.slot) !== null), at);
  }
  private way(own: NonNullable<Parts['way']>, info: PieceInfo, s: Stub, teleporter: boolean): Shape | null {
    return this.part('way', `${info.kind}|${s.kind}|${s.slot}|${teleporter ? 'cut' : ''}`, d => own(info, s, teleporter, d));
  }

  private part(what: Exclude<Animated, 'piece'>, key: string, make: Make): Shape | null { return this.shape(`${what}|${key}`, null, what, make, true); }

  module(at: ModuleAt, n: number, owner: Owner, skipped: boolean): void {
    const own = this.design.parts?.controlModule;
    if (!own) { this.printed?.module(at, n, owner, skipped); return; }
    const color = `#${moduleFace(owner.color, skipped).face.getHexString()}`, face = { n, color, owner: this.colorIds[owner.id] ?? 'blue' };
    const s = this.part('controlModule', `${n}|${color}|${at.seat ? JSON.stringify(at.seat) : ''}`, d => own(face, at.seat, d));
    const m = placeAt(at.x, at.y, at.z, at.yaw, at.s);
    this.draw(s, at.tilt ? m.multiply(_r.makeRotationX(at.tilt)) : m);
  }

  material(m: Material, at: THREE.Matrix4): void {
    const own = this.design.parts?.material;
    if (own) this.draw(this.part('material', m, d => own(m, d)), at); else this.printed?.material(m, at);
  }

  buried(m: Material, at: THREE.Matrix4): void {
    const own = this.design.parts?.buried;
    if (own) this.draw(this.part('buried', m, d => own(m, d)), at);
  }

  meeple(at: THREE.Matrix4, owner: Owner): void {
    const own = this.design.parts?.meeple, color = `#${owner.color.getHexString()}`;
    if (own) this.draw(this.part('meeple', color, d => own(color, d)), at); else this.printed?.meeple(at, owner);
  }

  teleporter(at: { x: number; y: number; z: number; yaw: number }, k: number, owner: Owner, buffer: 'input' | 'output'): void {
    const own = this.design.parts?.teleporter, color = `#${owner.color.getHexString()}`;
    if (!own) { this.printed?.teleporter(at, k, owner, buffer); return; }
    this.draw(this.part('teleporter', `${color}|${buffer}`, d => own(color, buffer, d)), placeAt(at.x, at.y, at.z, at.yaw, k));
  }

  die(value: number, m: THREE.Matrix4): boolean {
    const own = this.design.parts?.die;
    if (!own) return false;
    // The design's stands on the table; the game turns it about its middle.
    this.draw(this.part('die', String(value), d => own(value, d)), _tile.copy(m).multiply(_r.makeTranslation(0, -DIE_SIZE / 2, 0)));
    return true;
  }

  layer(m: THREE.Matrix4, k: number): void { this.slabs.push(m, this.slabColors[k % 2]!); }
  back(m: THREE.Matrix4): void { this.slabs.push(m, this.slabColors[0]); }

  // ── Belts ──────────────────────────────────────────────────────────────────────────────────────

  /** What a belt's ends join, where its shape shows it: not with barriers of their own. */
  private endsOf(b: BoardBelt): string { return this.barriers ? '' : `${b.prev.joins}|${b.next.joins}`; }

  private beltShape(b: BoardBelt, piece: BoardPiece): Shape | null {
    const own = this.design.parts!.belt!, kind = kindOf(piece), info = pieceInfo(kind);
    const lift = Math.max(...b.lift) > 1e-6 ? hashString(b.lift.map(v => v.toFixed(2)).join()) : 0;
    const key = `belt|${kind}|${b.from}>${b.to}|${b.color}|${this.endsOf(b)}|${b.chainStart.toFixed(1)}/${b.chainLength.toFixed(1)}|${lift}`;
    return this.shape(key, b.id, 'belt', d => own(b, info, d));
  }

  belts(laid: readonly Belt[], dropping: ReadonlyMap<string, number>, gone: Leaving['belts']): void {
    if (!this.design.parts?.belt) { this.printed?.belts(laid, dropping, gone); return; }
    this.printed?.belts([], NONE, []);
    this.beltsDrawn = laid.length;
    const game = this.frame?.game;
    const put = (g: Pick<GameState, 'board' | 'belts'>, id: string, y: number, s: number): void => {
      const i = g.belts.findIndex(b => b.id === id), piece = i < 0 ? undefined : g.board.find(p => p.id === g.belts[i]!.pieceId);
      if (!piece) return;
      const b = this.belts_.of(g).all[i]!, shape = this.beltShape(b, piece);
      if (!shape) return;
      const pl = piecePlacement(piece), at = _tile.copy(placeAt(pl.x, y, pl.z, pl.yaw, 1));
      if (s !== 1) {
        // Shrinking about its own middle.
        const f = b.at(b.length / 2);
        at.multiply(_r.makeTranslation(f.x, f.y, f.z)).multiply(_r.makeScale(s, s, s)).multiply(_r.makeTranslation(-f.x, -f.y, -f.z));
      }
      this.draw(shape, at);
    };
    if (game) {
      const at = new Map(game.belts.map((b, i) => [b.id, i])), all = laid.length > 0 ? this.belts_.of(game).all : [], pieces = new Map(game.board.map(p => [p.id, p]));
      for (const b of laid) {
        const piece = pieces.get(b.pieceId), s = piece && this.beltShape(all[at.get(b.id)!]!, piece);
        if (!s) continue;
        const pl = piecePlacement(piece);
        this.draw(s, placeAt(pl.x, 0, pl.z, pl.yaw, 1));
      }
      for (const [id, y] of dropping) put(game, id, y, 1);
    }
    for (const g of gone) put(g.game, g.beltId, g.y, g.s);
  }

  // ── Barriers ───────────────────────────────────────────────────────────────────────────────────

  readonly barriers?: (at: readonly THREE.Matrix4[]) => void;
  /** The barrier drawn now, in the detail shown. */
  private barrier: Shape | null = null;

  private putBarriers(make: Make, at: readonly THREE.Matrix4[]): void {
    const s = this.part('barrier', '', make);
    if (this.barrier && this.barrier !== s && !this.barrier.gone) { this.barrier.begin(); this.barrier.end(); }
    this.barrier = s;
    if (!s) return;
    // It is not one of a rebuild's things: kept whether a rebuild has come by or not.
    s.seen = Infinity;
    s.begin();
    for (const m of at) s.push(m, this.frame?.az ?? 0);
    s.end();
  }

  // ── Taps ───────────────────────────────────────────────────────────────────────────────────────

  /** The piece whose building a ray meets first, or null. */
  bodyAt(o: V3, d: V3): string | null {
    let best: string | null = null, near = Infinity;
    for (const [id, { shape, at }] of this.bodies) {
      const t = shape.height && hitBody(shape.height, at, o, d, BODY_FLOOR);
      if (t !== null && t < near) { near = t; best = id; }
    }
    return best;
  }

  // ── Copies ─────────────────────────────────────────────────────────────────────────────────────

  private copy(roots: readonly { root: THREE.Object3D; at?: THREE.Matrix4 }[]): MadeParts {
    const parts: LookPart[] = [], tunnels: TunnelData[] = [];
    for (const { root, at } of roots) {
      const f = flatten(root);
      tunnels.push(...f.tunnels);
      for (const l of f.leaves) {
        if (l.mesh) l.geometry.applyMatrix4(l.mesh.matrixWorld);
        if (at) l.geometry.applyMatrix4(at);
        parts.push({ geometry: l.geometry, mat: l.material, player: false });
      }
    }
    return { parts, dispose: (): void => { for (const p of parts) p.geometry.dispose(); for (const t of tunnels) releaseTunnel(t); } };
  }

  copyPiece(piece: PieceLike, detail: Detail = this.detail): MadeParts {
    const root = new THREE.Group(), info = pieceInfo(kindOf(piece)), way = this.design.parts?.way;
    root.add(this.pieceKey(piece, [], 0).make(detail));
    if (way) for (const s of info.stubs) root.add(way(info, s, false, detail));
    return this.copy([{ root }]);
  }

  copyMeeple(color: THREE.Color): MadeParts {
    const own = this.design.parts?.meeple;
    return own ? this.copy([{ root: own(`#${color.getHexString()}`, this.detail) }]) : this.base.copyMeeple(color);
  }

  copyBelts(game: GameState | null, segs: readonly PlannedBelt[], which: (i: number) => boolean, color: THREE.Color): MadeParts {
    const own = this.design.parts?.belt;
    if (!own) return this.base.copyBelts(game, segs, which, color);
    const hex = `#${color.getHexString()}`, owner = colorId(color);
    return this.copy(this.belts_.planned(game, segs, Math.max(0, this.colorIds.indexOf(owner))).flatMap((b, i) => {
      const piece = b && which(i) ? game!.board.find(p => p.id === segs[i]!.pieceId) : undefined;
      if (!b || !piece) return [];
      const pl = piecePlacement(piece), kind = kindOf(piece), at = placeAt(pl.x, 0, pl.z, pl.yaw, 1).clone(), barrier = this.design.parts?.barrier;
      const ends = barrier ? [b.prev, b.next].filter(e => e.joins === 'none').map(e => barrierAt(kind, e.pos)!) : [];
      return [
        { root: own({ ...b, color: hex, owner, planned: true }, pieceInfo(kind), this.detail), at },
        ...ends.map(e => ({ root: barrier!(this.detail), at: at.clone().multiply(placeAt(e.x, TILE_TOP, e.z, e.yaw, 1)) })),
      ];
    }));
  }

  // ── Motion ─────────────────────────────────────────────────────────────────────────────────────

  get moving(): number {
    if (!this.frame?.game) return this.base.moving;
    let n = this.base.moving + (this.design.tick || (this.design.update && this.beltsDrawn > 0) ? 1 : 0);
    if (n === 0) for (const s of this.live) if (s.moves) { n = 1; break; }
    return n;
  }

  setTime(t: number): void {
    this.base.setTime(t);
    if (t === this.time) return;
    this.time = t;
    this.design.tick?.(t);
    if (!this.design.update) return;
    if (!this.design.tick) for (const [what, root] of this.samples) this.design.update(root, t, what);
    for (const s of this.shapes.values()) if (s.moves) {
      this.design.update(s.root, t, s.what);
      if (this.live.has(s)) s.again(this.frame?.az ?? 0); else s.pose();
    }
  }

  /** What building took so far, by kind of thing and detail: the design's own time and the table's (ms, all together), the slowest, the most triangles. */
  private readonly costs: Record<string, { n: number; design: number; table: number; worst: number; triangles: number }> = {};
  /** Numbers for checks (tools/perf/themes.mjs). */
  report(): { shapes: number; materials: number; live: number; pending: number; costs: SolidLook['costs'] } {
    return { shapes: this.shapes.size, materials: this.batches.size, live: this.live.size, pending: this.pending, costs: this.costs };
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const s of new Set(this.shapes.values())) if (!s.gone) s.dispose();
    this.shapes.clear(); this.last.clear(); this.live.clear(); this.bodies.clear(); this.wanted.clear(); this.later.clear();
    this.batches.dispose();
    this.slabs.mesh.geometry.dispose();
    this.slabs.dispose();
    this.slabs.material.dispose();
    this.cardBack?.dispose();
    restTunnels();
  }
}

const _tile = new THREE.Matrix4();
const NONE: ReadonlyMap<string, number> = new Map();
const sibling = (key: string, d: Detail): string => key.slice(0, key.length - d.length) + (d === 'near' ? 'far' : 'near');

/** The player colour nearest to a colour (a planned belt may be gold or grey: any). */
function colorId(c: THREE.Color): PlayerColor {
  const hex = `#${c.getHexString()}`;
  return PLAYER_COLOR_IDS.find(id => PLAYER_COLOR_HEX[id].toLowerCase() === hex) ?? PLAYER_COLOR_IDS[0]!;
}

function cardBack(paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 630; c.height = 880;
  paint(c.getContext('2d')!, c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
