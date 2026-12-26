// A chit-board theme on the table: tiles cut from printed board with full-colour art (flat designs,
// src/themes/lib/face.ts); every other part is the printed set's. One picture for each kind and
// variant, made or loaded when a piece with it is first shown.

import * as THREE from 'three';
import type { Belt, BoardPiece, GameState, Material, PieceType } from '../../engine/state';
import { chitBody, chitMaterials, faceTexture, releaseChit, variantsOf, type ChitMaterials } from '../../themes/lib/face';
import { hashString } from '../../themes/lib/noise';
import { kindOf, pieceInfo } from '../../themes/lib/pieceInfo';
import { PIECE_KINDS, type Detail, type FlatDesign, type PieceKind } from '../../themes/lib/types';
import type { Leaving } from '../animator';
import { InstancedPart } from '../instancedPart';
import { APOTHEM, HEX_RADIUS, TILE_TOP } from '../layout';
import type { Look, LookFrame, MadeParts, Owner, PieceLike } from '../look';
import type { ModuleAt, PlannedBelt } from '../places';
import type { PrintedLook } from '../printedLook';
import { tilted } from './shapes';
import { CHIT_PLACES } from './stubPlaces';

interface FacePart { readonly geometry: THREE.BufferGeometry; readonly material: THREE.Material }
interface Face { readonly near: readonly FacePart[]; readonly far: readonly FacePart[]; dispose(): void }
/** The view's height angle (radians) from which the printed sheet loses its sheen, and at which it has none. */
const MATT_FROM = (50 * Math.PI) / 180, MATT_FULL = (80 * Math.PI) / 180;
/** Pictures loaded side by side. */
const AT_ONCE = 4;
/** A picture that did not come is asked for again after this long (ms). */
const AGAIN_MS = 12_000;
/** Chit-board looks there are now (two while one takes over from the other): the paper textures are theirs together. */
let alive = 0;

const _m = new THREE.Matrix4(), _r = new THREE.Matrix4();

export class FlatLook implements Look {
  readonly root = new THREE.Group();
  readonly places = CHIT_PLACES;
  readonly rim: boolean;
  readonly castsShadow = false;
  readonly tall = false;
  readonly cardBack: THREE.Texture | null = null;
  dry = false;
  private readonly faces = new Map<string, Face>();
  private readonly wanted = new Set<string>();
  private readonly later: string[] = [];
  private readonly loading = new Set<string>();
  /** A picture came in since the last `work`. */
  private news = false;
  newer = 0;
  private over = false;
  private far = false;
  private readonly mats: ChitMaterials;
  private readonly backMaterial: THREE.MeshStandardMaterial;
  /** One mesh for each geometry and material: tiles that share both are drawn together. */
  private readonly drawn = new Map<string, InstancedPart>();
  private readonly slabs: InstancedPart;
  private readonly core: readonly [THREE.Color, THREE.Color];

  constructor(private readonly design: FlatDesign, private readonly base: PrintedLook, private readonly anisotropy: number, private readonly upload: (t: THREE.Texture) => void = () => undefined) {
    alive++;
    this.rim = design.look?.glow !== 'soft';
    this.mats = chitMaterials(design.look, { anisotropy });
    const core = new THREE.Color(design.look?.core ?? '#cfc8ba');
    this.core = [core, core.clone().multiplyScalar(0.9)];
    this.backMaterial = new THREE.MeshStandardMaterial({ color: core, roughness: 0.95 });
    const prism = new THREE.CylinderGeometry(HEX_RADIUS - 0.4, HEX_RADIUS - 0.4, TILE_TOP - 0.08, 6).translate(0, (TILE_TOP - 0.08) / 2, 0);
    this.slabs = new InstancedPart(this.root, prism, new THREE.MeshStandardMaterial({ roughness: 0.95 }), { cast: true, receive: true, colors: true }, 64);
    for (const kind of PIECE_KINDS) for (let v = 0; v < variantsOf(design, kind); v++) this.later.push(`${kind}|${v}`);
  }

  private keyOf(piece: PieceLike): string { const kind = kindOf(piece); return `${kind}|${hashString(piece.id) % variantsOf(this.design, kind)}`; }

  private store(key: string, f: Face): void {
    if (this.over) { f.dispose(); return; }
    this.faces.set(key, f);
    this.newer++;
    this.news = true;
  }

  private load(key: string): void {
    if (this.faces.has(key) || this.loading.has(key)) return;
    const [kind, v] = key.split('|') as [PieceKind, string], variant = Number(v);
    this.loading.add(key);
    faceTexture(this.design, kind, variant, { anisotropy: this.anisotropy }).then((map) => {
      const material = this.mats.face(map), info = pieceInfo(kind);
      const parts = (d: Detail): FacePart[] => { const b = chitBody(info, d); return [{ geometry: b.face, material }, { geometry: b.body, material: this.mats.body }]; };
      // To the graphics chip now, one by one, not all together with the first picture of the board.
      if (!this.over) this.upload(map);
      this.sheens.push({ material, roughness: material.roughness, bumps: material.normalScale.x });
      this.sheen();
      this.store(key, { near: parts('near'), far: parts('far'), dispose: () => { map.dispose(); material.dispose(); } });
    }, (e: unknown) => {
      // Offline, as a rule. Before the look is shown that ends it (table.ts); later the bare board
      // stays in the piece's place and the picture is asked for again.
      this.trouble = e instanceof Error ? e : new Error(String(e));
      this.again.set(key, performance.now() + AGAIN_MS);
    }).finally(() => { this.loading.delete(key); });
  }
  /** Pictures that did not come, and when to ask for them again (performance.now() ms). */
  private readonly again = new Map<string, number>();
  /** The last picture that could not be loaded, or null. */
  trouble: Error | null = null;

  /** The printed faces with the sheen they were made with. */
  private readonly sheens: { material: THREE.MeshStandardMaterial; roughness: number; bumps: number }[] = [];
  private above = 0;
  /**
   * Seen from straight above, the light would mirror in the whole sheet at once: a grey veil with the
   * paper's grain in it over a dark board. The sheet turns matt and smooth as the view goes up there.
   */
  setElevation(el: number): void {
    const t = Math.min(1, Math.max(0, (el - MATT_FROM) / (MATT_FULL - MATT_FROM))), k = t * t * (3 - 2 * t);
    if (k === this.above) return;
    this.above = k;
    this.sheen();
  }
  private sheen(): void {
    for (const x of this.sheens) {
      x.material.roughness = x.roughness + (1.6 - x.roughness) * this.above;
      x.material.normalScale.setScalar(x.bumps * (1 - this.above));
    }
  }

  get pending(): number { return this.waiting + this.later.length + this.loading.size + this.again.size + (this.dry ? 0 : this.base.pending); }
  get waiting(): number { let n = 0; for (const k of this.wanted) if (!this.faces.has(k)) n++; return n; }

  work(ms: number): boolean {
    const t0 = performance.now();
    for (const [k, at] of this.again) if (at <= t0) { this.again.delete(k); if (!this.wanted.has(k)) this.later.push(k); }
    while (this.loading.size < AT_ONCE && performance.now() - t0 < ms) {
      const next = [...this.wanted].find(k => !this.faces.has(k) && !this.loading.has(k) && !this.again.has(k)) ?? this.later.shift();
      if (next === undefined) break;
      if (!this.again.has(next)) this.load(next);
    }
    if (!this.dry && this.waiting === 0) this.base.work(Math.max(1, ms - (performance.now() - t0)));
    const news = this.news;
    this.news = false;
    return news;
  }

  setFar(far: boolean): boolean { this.far = far; return this.base.setFar(far); }

  /** The printed set, for the parts drawn with it. While getting ready they belong to the look shown, so they are left alone. */
  private get printed(): PrintedLook | null { return this.dry ? null : this.base; }

  begin(f: LookFrame): void {
    this.wanted.clear();
    for (const p of this.drawn.values()) p.begin();
    this.slabs.begin();
    this.printed?.begin(f);
  }
  end(): void {
    for (const p of this.drawn.values()) p.end();
    this.slabs.end();
    this.printed?.end();
  }

  tile(piece: PieceLike, m: THREE.Matrix4, _on: BoardPiece | null): void {
    const key = this.keyOf(piece), f = this.faces.get(key);
    if (!f) {
      // Its picture is still to come: the bare board in its place.
      this.wanted.add(key);
      _m.copy(m);
      for (const x of piece.type === 'mine' ? [-APOTHEM, APOTHEM] : [0]) this.slabs.push(_r.makeTranslation(x, 0, 0).premultiply(_m), this.core[0]);
      return;
    }
    this.put(this.far ? f.far : f.near, m);
    // Turning over: the unprinted underside.
    if (tilted(m)) this.slabs.push(_m.copy(m).multiply(_r.makeScale(1, 0.1, 1)), this.core[0]);
  }

  layer(m: THREE.Matrix4, k: number): void { this.slabs.push(m, this.core[k % 2]!); }
  back(m: THREE.Matrix4): void {
    // The unprinted side of a blank, with its holes: a blank is the same shape either way up.
    const b = chitBody(pieceInfo('blank'), this.far ? 'far' : 'near');
    _m.copy(m).multiply(_r.makeTranslation(0, TILE_TOP, 0)).multiply(_r.makeRotationX(Math.PI));
    this.put([{ geometry: b.face, material: this.backMaterial }, { geometry: b.body, material: this.mats.body }], _m, true);
  }

  private put(parts: readonly FacePart[], m: THREE.Matrix4, cast = false): void {
    for (const p of parts) {
      const k = `${p.geometry.uuid}|${p.material.uuid}|${cast}`;
      let d = this.drawn.get(k);
      if (!d) { d = new InstancedPart(this.root, p.geometry, p.material, { receive: true, cast }, 8); this.drawn.set(k, d); d.begin(); }
      d.push(m);
    }
  }

  // ── Everything else is the printed set's ───────────────────────────────────────────────────────
  module(at: ModuleAt, n: number, owner: Owner, skipped: boolean): void { this.printed?.module(at, n, owner, skipped); }
  material(m: Material, at: THREE.Matrix4): void { this.printed?.material(m, at); }
  meeple(at: THREE.Matrix4, owner: Owner): void { this.printed?.meeple(at, owner); }
  teleporter(at: { x: number; y: number; z: number; yaw: number }, k: number, owner: Owner, buffer: 'input' | 'output'): void { this.printed?.teleporter(at, k, owner, buffer); }
  belts(laid: readonly Belt[], dropping: ReadonlyMap<string, number>, gone: Leaving['belts']): void { this.printed?.belts(laid, dropping, gone); }
  die(): boolean { return false; }
  get moving(): number { return this.base.moving; }
  setTime(t: number): void { this.base.setTime(t); }

  copyPiece(piece: PieceLike): MadeParts {
    // Its picture is there as a rule (the piece lies on its pile, face up); else the bare board until it is.
    const key = this.keyOf(piece), f = this.faces.get(key), plain = (parts: readonly FacePart[]): MadeParts['parts'] => parts.map(p => ({ geometry: p.geometry, mat: p.material, player: false }));
    if (f) return { parts: plain(f.near), dispose: () => undefined };
    if (!this.again.has(key)) this.load(key);
    const b = chitBody(pieceInfo(kindOf(piece)), 'near');
    return { parts: plain([{ geometry: b.face, material: this.backMaterial }, { geometry: b.body, material: this.mats.body }]), standIn: true, dispose: () => undefined };
  }
  copyMeeple(color: THREE.Color): MadeParts { return this.base.copyMeeple(color); }
  copyBelts(game: GameState | null, segs: readonly PlannedBelt[], which: (i: number) => boolean, color: THREE.Color): MadeParts { return this.base.copyBelts(game, segs, which, color); }

  /** Have the pictures of the starting pieces ready before any game is shown. */
  warm(): void { for (const t of ['blank', 'plateFact', 'powerPlant', 'mine'] as PieceType[]) for (const k of [...this.later]) if (k.startsWith(t === 'mine' ? 'mine-1' : t)) this.wanted.add(k); }

  dispose(): void {
    this.root.removeFromParent();
    for (const d of this.drawn.values()) d.dispose();
    this.drawn.clear();
    this.over = true;
    for (const f of this.faces.values()) f.dispose();
    this.faces.clear();
    this.slabs.mesh.geometry.dispose();
    this.slabs.dispose();
    this.slabs.material.dispose();
    this.backMaterial.dispose();
    this.mats.dispose();
    if (--alive === 0) releaseChit();
  }
}
