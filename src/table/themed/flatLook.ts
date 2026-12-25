// A chit-board theme on the table: tiles cut from printed board with full-colour art (flat designs,
// src/themes/lib/face.ts); every other part is the printed set's. One picture for each kind and
// variant, made or loaded when a piece with it is first shown.

import * as THREE from 'three';
import type { Belt, BoardPiece, GameState, Material, PieceType } from '../../engine/state';
import { flatTile, variantsOf } from '../../themes/lib/face';
import { hashString } from '../../themes/lib/noise';
import { kindOf } from '../../themes/lib/pieceInfo';
import { PIECE_KINDS, type FlatDesign, type PieceKind } from '../../themes/lib/types';
import type { Leaving } from '../animator';
import { InstancedPart } from '../instancedPart';
import { APOTHEM, HEX_RADIUS, TILE_TOP } from '../layout';
import type { Look, LookFrame, MadeParts, Owner, PieceLike } from '../look';
import { PRINTED_PLACES, type ModuleAt, type PlannedBelt } from '../places';
import type { PrintedLook } from '../printedLook';
import { freeMaterial } from './batches';

interface Face { readonly parts: readonly { geometry: THREE.BufferGeometry; material: THREE.Material }[] }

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
  /** One mesh for each geometry and material: tiles that share both are drawn together. */
  private readonly drawn = new Map<string, InstancedPart>();
  private readonly slabs: InstancedPart;
  private readonly core: readonly [THREE.Color, THREE.Color];

  constructor(private readonly design: FlatDesign, private readonly base: PrintedLook, private readonly anisotropy: number) {
    const core = new THREE.Color(design.look?.core ?? '#cfc8ba');
    this.core = [core, core.clone().multiplyScalar(0.9)];
    const prism = new THREE.CylinderGeometry(HEX_RADIUS - 0.4, HEX_RADIUS - 0.4, TILE_TOP - 0.08, 6).translate(0, (TILE_TOP - 0.08) / 2, 0);
    this.slabs = new InstancedPart(this.root, prism, new THREE.MeshStandardMaterial({ roughness: 0.95 }), { cast: true, receive: true, colors: true }, 64);
    for (const kind of PIECE_KINDS) for (let v = 0; v < variantsOf(design, kind); v++) this.later.push(`${kind}|${v}`);
  }

  private keyOf(piece: PieceLike): string { const kind = kindOf(piece); return `${kind}|${hashString(piece.id) % variantsOf(this.design, kind)}`; }

  private make(key: string): Face {
    const hit = this.faces.get(key);
    if (hit) return hit;
    const [kind, v] = key.split('|') as [PieceKind, string], parts: Face['parts'][number][] = [];
    flatTile(this.design, kind, Number(v), this.anisotropy).traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) parts.push({ geometry: m.geometry, material: m.material as THREE.Material });
    });
    const f: Face = { parts };
    this.faces.set(key, f);
    return f;
  }

  get pending(): number { return this.wanted.size + this.later.length; }
  get waiting(): number { return this.wanted.size; }

  work(ms: number): boolean {
    const t0 = performance.now();
    let news = false;
    while (performance.now() - t0 < ms) {
      const next = this.wanted.values().next().value;
      if (next !== undefined) { this.wanted.delete(next); this.make(next); news = true; continue; }
      const more = this.later.shift();
      if (more === undefined) break;
      this.make(more);
    }
    return news;
  }

  setFar(far: boolean): boolean { return this.base.setFar(far); }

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
    for (const p of f.parts) {
      const k = `${p.geometry.uuid}|${p.material.uuid}`;
      let d = this.drawn.get(k);
      if (!d) { d = new InstancedPart(this.root, p.geometry, p.material, { receive: true }, 8); this.drawn.set(k, d); }
      d.push(m);
    }
  }

  layer(m: THREE.Matrix4, k: number): void { this.slabs.push(m, this.core[k % 2]!); }
  back(m: THREE.Matrix4): void { this.slabs.push(m, this.core[0]); }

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
    return { parts: this.make(this.keyOf(piece)).parts.map(p => ({ geometry: p.geometry, mat: p.material, player: false })), dispose: () => undefined };
  }
  copyMeeple(color: THREE.Color): MadeParts { return this.base.copyMeeple(color); }
  copyBelts(game: GameState | null, segs: readonly PlannedBelt[], which: (i: number) => boolean, color: THREE.Color): MadeParts { return this.base.copyBelts(game, segs, which, color); }

  /** Have the pictures of the starting pieces ready before any game is shown. */
  warm(): void { for (const t of ['blank', 'plateFact', 'powerPlant', 'mine'] as PieceType[]) for (const k of [...this.later]) if (k.startsWith(t === 'mine' ? 'mine-1' : t)) this.wanted.add(k); }

  dispose(): void {
    this.root.removeFromParent();
    for (const d of this.drawn.values()) d.dispose();
    this.drawn.clear();
    for (const f of this.faces.values()) for (const p of f.parts) { p.geometry.dispose(); freeMaterial(p.material); }
    this.faces.clear();
    this.slabs.dispose();
    this.slabs.material.dispose();
  }
}
