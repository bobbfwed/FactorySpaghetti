// A chit-board theme on the table: tiles cut from printed board with full-colour art (flat designs,
// src/themes/lib/face.ts); every other part is the printed set's. One picture for each kind and
// variant, made or loaded when a piece with it is first shown.

import * as THREE from 'three';
import type { Belt, BoardPiece, GameState, Material, PieceType } from '../../engine/state';
import * as faces from '../../themes/lib/face';
import { hashString } from '../../themes/lib/noise';
import { kindOf, pieceInfo } from '../../themes/lib/pieceInfo';
import { PIECE_KINDS, type Detail, type FlatDesign, type Look as DesignLook, type PieceInfo, type PieceKind } from '../../themes/lib/types';
import type { Leaving } from '../animator';
import { InstancedPart } from '../instancedPart';
import { APOTHEM, HEX_RADIUS, TILE_TOP } from '../layout';
import type { Look, LookFrame, MadeParts, Owner, PieceLike } from '../look';
import { PRINTED_PLACES, type ModuleAt, type PlannedBelt } from '../places';
import type { PrintedLook } from '../printedLook';
import { freeMaterial } from './batches';

/** The chit-board body and its pictures (src/themes/lib/face.ts), as this look uses them. */
interface Chit {
  chitBody(info: PieceInfo, detail?: Detail): { face: THREE.BufferGeometry; body: THREE.BufferGeometry };
  chitMaterials(look?: DesignLook, o?: { anisotropy?: number }): { body: THREE.Material; face(map: THREE.Texture): THREE.Material; dispose(): void };
  faceTexture(d: FlatDesign, kind: PieceKind, variant: number, o?: { anisotropy?: number }): Promise<THREE.Texture>;
  releaseChit(): void;
}
const lib: Partial<Chit> & Pick<typeof faces, 'flatTile' | 'variantsOf'> = faces;
const chit: Chit | null = lib.chitBody && lib.chitMaterials && lib.faceTexture && lib.releaseChit ? lib as Chit : null;
const { variantsOf } = lib;

interface FacePart { readonly geometry: THREE.BufferGeometry; readonly material: THREE.Material }
interface Face { readonly near: readonly FacePart[]; readonly far: readonly FacePart[]; dispose(): void }
/** Pictures loaded side by side. */
const AT_ONCE = 4;
/** Chit-board looks there are now (two while one takes over from the other): the paper textures are theirs together. */
let alive = 0;

const _m = new THREE.Matrix4(), _r = new THREE.Matrix4();

export class FlatLook implements Look {
  readonly root = new THREE.Group();
  readonly places = PRINTED_PLACES;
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
  private over = false;
  private far = false;
  private readonly mats: ReturnType<Chit['chitMaterials']> | null;
  private readonly backMaterial: THREE.MeshStandardMaterial;
  /** One mesh for each geometry and material: tiles that share both are drawn together. */
  private readonly drawn = new Map<string, InstancedPart>();
  private readonly slabs: InstancedPart;
  private readonly core: readonly [THREE.Color, THREE.Color];

  constructor(private readonly design: FlatDesign, private readonly base: PrintedLook, private readonly anisotropy: number) {
    alive++;
    this.mats = chit ? chit.chitMaterials(design.look, { anisotropy }) : null;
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
    this.news = true;
  }

  private load(key: string): void {
    if (this.faces.has(key) || this.loading.has(key)) return;
    const [kind, v] = key.split('|') as [PieceKind, string], variant = Number(v);
    if (!chit || !this.mats) {
      const parts: FacePart[] = [];
      lib.flatTile(this.design, kind, variant, this.anisotropy).traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) parts.push({ geometry: m.geometry, material: m.material as THREE.Material }); });
      this.store(key, { near: parts, far: parts, dispose: () => { for (const p of parts) { p.geometry.dispose(); freeMaterial(p.material); } } });
      return;
    }
    const c = chit, mats = this.mats;
    this.loading.add(key);
    c.faceTexture(this.design, kind, variant, { anisotropy: this.anisotropy }).then((map) => {
      const material = mats.face(map), info = pieceInfo(kind);
      const parts = (d: Detail): FacePart[] => { const b = c.chitBody(info, d); return [{ geometry: b.face, material }, { geometry: b.body, material: mats.body }]; };
      this.store(key, { near: parts('near'), far: parts('far'), dispose: () => { map.dispose(); material.dispose(); } });
    }, (e: unknown) => {
      // The bare board stays in its place; nothing else depends on the picture.
      this.failed.add(key);
      // eslint-disable-next-line no-console
      console.warn(`The picture of ${key} could not be loaded`, e);
    }).finally(() => { this.loading.delete(key); });
  }
  private readonly failed = new Set<string>();

  get pending(): number { return this.waiting + this.later.length + this.loading.size + (this.dry ? 0 : this.base.pending); }
  get waiting(): number { let n = 0; for (const k of this.wanted) if (!this.faces.has(k) && !this.failed.has(k)) n++; return n; }

  work(ms: number): boolean {
    const t0 = performance.now();
    while (this.loading.size < AT_ONCE && performance.now() - t0 < ms) {
      const next = [...this.wanted].find(k => !this.faces.has(k) && !this.loading.has(k) && !this.failed.has(k)) ?? this.later.shift();
      if (next === undefined) break;
      this.load(next);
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
  }

  layer(m: THREE.Matrix4, k: number): void { this.slabs.push(m, this.core[k % 2]!); }
  back(m: THREE.Matrix4): void {
    if (!chit || !this.mats) { this.slabs.push(m, this.core[0]); return; }
    // The unprinted side of a blank, with its holes: a blank is the same shape either way up.
    const b = chit.chitBody(pieceInfo('blank'), this.far ? 'far' : 'near');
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
    // Its picture is there as a rule (the piece lies on its pile, face up); else one of another variant.
    const key = this.keyOf(piece), kind = kindOf(piece);
    const f = this.faces.get(key) ?? [...this.faces].find(([k]) => k.startsWith(`${kind}|`))?.[1];
    if (!f) this.load(key);
    return { parts: (f ?? this.faces.get(key))?.near.map(p => ({ geometry: p.geometry, mat: p.material, player: false })) ?? [], dispose: () => undefined };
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
    this.slabs.dispose();
    this.slabs.material.dispose();
    this.backMaterial.dispose();
    this.mats?.dispose();
    if (--alive === 0) chit?.releaseChit();
  }
}
