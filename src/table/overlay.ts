// Things drawn over the table that are not pieces: the soft glow on legal targets, the translucent
// ghost of a tile about to be placed, and the debug markers on every connection point.

import * as THREE from 'three';
import type { GameState } from '../engine/state';
import type { PointRole } from '../engine/config';
import type { Ghost, Target } from './types';
import { cloneMaterial, printedCopies, type Copies } from './copies';
import { InstancedPart } from './instancedPart';
import { partsOf, type ModelLib } from './models';
import {
  CARD, HEX_RADIUS, TILE_TOP, beltCurve, ghostPlacement,
  pieceCells, pointCount, pointRole, pointWorld, revealedStack, sampleCurve, curveFrameAt, axialToWorld,
  type SideLayout,
} from './layout';
import type { SideHeights } from './pick';
import { teleporterOn } from '../engine/rules/teleporters';
import { liftAtFraction } from './beltLift';
import type { MadeParts } from './look';
import { liftOf } from './places';

/** Flat ring geometry with soft alpha: rings[i] = [radius factor, alpha]; `sides` 6 = pointy-top hex. */
export function softRing(sides: number, rings: ReadonlyArray<readonly [number, number]>, radius: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const offset = sides === 6 ? -Math.PI / 6 : 0;
  for (const [f, a] of rings) {
    for (let i = 0; i < sides; i++) {
      const ang = offset + (i / sides) * Math.PI * 2;
      pos.push(Math.cos(ang) * radius * f, 0, Math.sin(ang) * radius * f);
      col.push(1, 1, 1, a);
    }
  }
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < sides; i++) {
      const a = r * sides + i, b = r * sides + ((i + 1) % sides);
      const c = (r + 1) * sides + i, d = (r + 1) * sides + ((i + 1) % sides);
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  return g;
}

/** Rounded-rectangle-ish soft frame for the deck (unit square, scaled per instance). */
function softRect(): THREE.BufferGeometry {
  // [half-width factor, half-depth factor, alpha]: fill, bright edge just outside the card, fade.
  const rings: ReadonlyArray<readonly [number, number, number]> = [[0, 0, 0.22], [0.5, 0.5, 0.22], [0.53, 0.53, 1], [0.58, 0.56, 0]];
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [fx, fz, a] of rings) for (const [cx, cz] of corners) { pos.push(cx! * fx, 0, cz! * fz); col.push(1, 1, 1, a); }
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < 4; i++) {
    const a = r * 4 + i, b = r * 4 + ((i + 1) % 4), c = (r + 1) * 4 + i, d = (r + 1) * 4 + ((i + 1) % 4);
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  return g;
}

/**
 * Glowing wall around a pile: an open pointy-top hexagonal tube of unit height (scaled per pile),
 * brightest at the table and fading upwards, so the whole pile reads as outlined from any angle.
 */
function hexWall(radius: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rows: ReadonlyArray<readonly [number, number]> = [[0, 0.62], [0.6, 0.3], [1, 0.16]];
  for (const [y, a] of rows) {
    for (let i = 0; i < 6; i++) {
      const ang = -Math.PI / 6 + (i / 6) * Math.PI * 2;
      pos.push(Math.cos(ang) * radius, y, Math.sin(ang) * radius);
      col.push(1, 1, 1, a);
    }
  }
  for (let r = 0; r < rows.length - 1; r++) {
    for (let i = 0; i < 6; i++) {
      const a = r * 6 + i, b = r * 6 + ((i + 1) % 6), c = (r + 1) * 6 + i, d = (r + 1) * 6 + ((i + 1) % 6);
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  return g;
}

const ROLE_COLOR: Readonly<Record<PointRole, number>> = {
  input_buffer: 0x2196f3,
  output_buffer: 0x22c55e,
  belt: 0xf5f5f5,
  ore_output: 0xff9800,
  disabled: 0x8b1d1d,
};

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
function m4(x: number, y: number, z: number, sx = 1, sz = sx, yaw = 0): THREE.Matrix4 {
  return _m.compose(_v.set(x, y, z), _q.setFromAxisAngle(Y, yaw), _s.set(sx, 1, sz));
}

export class Overlay {
  readonly root = new THREE.Group();
  private readonly glowMaterial: THREE.MeshBasicMaterial;
  private readonly hexGlow: InstancedPart;
  private readonly spotGlow: InstancedPart;
  private readonly rectGlow: InstancedPart;
  private readonly pileBand: InstancedPart;
  private readonly pileWall: InstancedPart;
  private readonly markers: InstancedPart;
  private ghostGroup: THREE.Group | null = null;
  private ghostKey = '';
  private ghostMade: { parts: MadeParts; mats: THREE.Material[] } | null = null;
  /** Where things are and what a piece looks like in the look shown (Table.setTheme). */
  private copies: Copies;
  debug = false;

  constructor(lib: ModelLib) {
    this.copies = printedCopies(lib, partsOf(lib, 'belt')[0]!.geometry);
    this.glowMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -4, side: THREE.DoubleSide,
    });
    // Hex: faint fill, bright band at the edge, soft fade outside.
    const hex = softRing(6, [[0, 0.07], [0.8, 0.1], [0.91, 0.5], [0.97, 0.5], [1.08, 0]], HEX_RADIUS);
    this.hexGlow = new InstancedPart(this.root, hex, this.glowMaterial, { order: 5 }, 32);
    const spot = softRing(28, [[0, 0.35], [0.55, 0.45], [0.75, 0.75], [1, 0]], 1);
    this.spotGlow = new InstancedPart(this.root, spot, this.glowMaterial, { order: 6 }, 32);
    this.rectGlow = new InstancedPart(this.root, softRect(), this.glowMaterial, { order: 5 }, 4);
    // A pile to choose: a bright band on the table around it, a glowing wall up its sides, and the usual glow on top.
    const band = softRing(6, [[0.98, 0], [1.05, 0.95], [1.2, 0.95], [1.42, 0]], HEX_RADIUS);
    this.pileBand = new InstancedPart(this.root, band, this.glowMaterial, { order: 5 }, 3);
    this.pileWall = new InstancedPart(this.root, hexWall(HEX_RADIUS + 1.6), this.glowMaterial, { order: 7 }, 3);
    const disc = new THREE.CylinderGeometry(1, 1, 0.6, 16);
    this.markers = new InstancedPart(this.root, disc, new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, toneMapped: false }), { colors: true, order: 20 }, 256);
  }

  /** Another look: the ghost is made again; call setTargets afterwards. */
  setLook(copies: Copies, game: GameState | null, ghost: Ghost | null): void {
    this.setGhost(null, game);
    this.copies = copies;
    this.setGhost(ghost, game);
  }

  setTargets(game: GameState | null, side: SideLayout, h: SideHeights, targets: readonly Target[], color: string): void {
    this.glowMaterial.color.set(color);
    this.hexGlow.begin(); this.spotGlow.begin(); this.rectGlow.begin(); this.pileBand.begin(); this.pileWall.begin();
    for (const t of targets) this.addGlow(game, side, h, t);
    this.hexGlow.end(); this.spotGlow.end(); this.rectGlow.end(); this.pileBand.end(); this.pileWall.end();
  }

  private addGlow(game: GameState | null, side: SideLayout, h: SideHeights, t: Target): void {
    const places = this.copies.places;
    const spot = (x: number, y: number, z: number, r: number): void => this.spotGlow.push(m4(x, y, z, r));
    if (t.kind === 'cell') { const c = axialToWorld(t); this.hexGlow.push(m4(c.x, 0.35, c.z)); return; }
    if (t.kind === 'stack') {
      const s = side.stacks[t.index];
      if (!s) return;
      const top = Math.max(TILE_TOP, h.stackTop(t.index));
      this.hexGlow.push(m4(s.x, top + 0.3, s.z, 1.04));
      this.pileBand.push(m4(s.x, 0.3, s.z));
      this.pileWall.push(_m.compose(_v.set(s.x, 0, s.z), _q.identity(), _s.set(1, top + 4, 1)));
      return;
    }
    if (t.kind === 'deck') { this.rectGlow.push(m4(side.deck.x, h.pile('deck') + 0.3, side.deck.z, CARD.w, CARD.d)); return; }
    if (t.kind === 'discard') { this.rectGlow.push(m4(side.discard.x, h.pile('discard') + 0.3, side.discard.z, CARD.w, CARD.d)); return; }
    if (!game) return;
    if (t.kind === 'belt') {
      const b = game.belts.find(x => x.id === t.beltId);
      const piece = b && game.board.find(p => p.id === b.pieceId);
      if (!b || !piece) return;
      const s = sampleCurve(beltCurve(piece, b.fromPoint, b.toPoint), 32);
      const len = s.len[s.len.length - 1]!;
      const n = Math.max(2, Math.round(len / 3));
      // On the chain's top, over its arches too (beltLift.ts).
      const lift = liftOf(places, game, b.id);
      for (let i = 0; i <= n; i++) { const f = curveFrameAt(s, i / n); spot(f.p.x, TILE_TOP + places.beltTop + 0.2 + liftAtFraction(lift, i / n), f.p.z, 4.5); }
      return;
    }
    const piece = game.board.find(p => p.id === t.pieceId);
    if (!piece) return;
    switch (t.kind) {
      case 'piece':
        for (const c of pieceCells(piece)) { const w = axialToWorld(c); this.hexGlow.push(m4(w.x, TILE_TOP + 0.2, w.z)); }
        return;
      case 'point': {
        if (t.point < 0 || t.point >= pointCount(piece)) return;
        const p = pointWorld(piece, t.point);
        spot(p.x, TILE_TOP + 0.5, p.z, 5);
        return;
      }
      case 'buffer': {
        const buf = t.buffer === 'input' ? piece.input : piece.output;
        if (!buf) return;
        // The whole buffer, or one input of it (t.slot, #55). A teleporter already on an input or
        // the output is part of it (tapping it picks it): light it too.
        for (let i = 0; i < buf.slots.length; i++) {
          if (t.slot !== undefined && i !== t.slot) continue;
          const p = places.material(piece, t.buffer, i); spot(p.x, p.y + 0.45, p.z, 8);
          if (teleporterOn(buf, i) !== null) { const q = places.teleporter(piece, t.buffer, i); spot(q.x, q.y + 0.5, q.z, 8); }
        }
        return;
      }
      case 'mineSlot': {
        if (piece.type !== 'mine') return;
        const p = places.meeple(piece, t.slot);
        spot(p.x, p.y + 0.45, p.z, 13);
        return;
      }
    }
  }

  /** Markers on every connection point: blue input, green output, white belt, orange ore, small dark red disabled. */
  updateDebug(game: GameState | null): void {
    this.markers.begin();
    if (this.debug && game) {
      const c = new THREE.Color();
      for (const piece of game.board) {
        for (let pos = 0; pos < pointCount(piece); pos++) {
          const role = pointRole(piece, pos);
          const p = pointWorld(piece, pos);
          const r = role === 'disabled' ? 1.1 : 2.3;
          this.markers.push(m4(p.x, TILE_TOP + 0.6, p.z, r), c.setHex(ROLE_COLOR[role]));
        }
      }
    }
    this.markers.end();
  }

  setGhost(ghost: Ghost | null, game: GameState | null): void {
    // The piece it stands for, so that it looks the same once it is placed.
    const mineId = game?.pendingMineIds[0] ?? game?.unplacedMines[0]?.id ?? 'mine-2';
    const pile = game ? revealedStack(game) : null, drawn = pile === null ? undefined : game!.stacks[pile].pieces[0];
    const id = ghost?.pieceType === 'mine' ? mineId : drawn && drawn.type === ghost?.pieceType ? drawn.id : 'ghost';
    const key = ghost ? `${ghost.pieceType}|${ghost.valid}|${id}` : '';
    if (key !== this.ghostKey) {
      if (this.ghostGroup) { this.root.remove(this.ghostGroup); this.ghostGroup = null; }
      for (const m of this.ghostMade?.mats ?? []) m.dispose();
      this.ghostMade?.parts.dispose();
      this.ghostMade = null;
      this.ghostKey = key;
      if (ghost) {
        const g = new THREE.Group(), parts = this.copies.copyPiece({ type: ghost.pieceType, id });
        // Translucent copy of the piece, red-tinted when the placement is not legal.
        const mats = parts.parts.map((part) => {
          const m = ghostMaterial(part.mat, ghost.valid), mesh = new THREE.Mesh(part.geometry, m);
          mesh.renderOrder = 10; // after the target glow, which lies underneath
          g.add(mesh);
          return m;
        });
        this.ghostMade = { parts, mats };
        this.ghostGroup = g;
        this.root.add(g);
      }
    }
    if (ghost && this.ghostGroup) {
      const pl = ghostPlacement(ghost.pieceType, ghost.q, ghost.r, ghost.rotation, mineId);
      this.ghostGroup.position.set(pl.x, 7, pl.z);
      this.ghostGroup.rotation.set(0, pl.yaw, 0);
    }
  }

  dispose(): void {
    this.setGhost(null, null);
    this.root.clear();
  }
}

function ghostMaterial(src: THREE.Material, valid: boolean): THREE.Material {
  const m = cloneMaterial(src);
  m.transparent = true;
  m.opacity = valid ? 0.88 : 0.75;
  m.depthWrite = false;
  const lit = m as THREE.MeshStandardMaterial;
  if (!valid) lit.color?.lerp(new THREE.Color(0xff2d2d), 0.65);
  if (lit.emissive) { lit.emissive = new THREE.Color(valid ? 0x2a3a2a : 0x550000); lit.emissiveMap = null; lit.emissiveIntensity = 1; }
  const glass = m as THREE.MeshPhysicalMaterial;
  if (glass.isMeshPhysicalMaterial) glass.transmission = 0;
  return m;
}
