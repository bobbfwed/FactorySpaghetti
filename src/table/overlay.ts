// Things drawn over the table that are not pieces: the soft glow on legal targets, the translucent
// ghost of a tile about to be placed, and the debug markers on every connection point.

import * as THREE from 'three';
import type { GameState } from '../engine/state';
import type { PointRole } from '../engine/config';
import type { Ghost, Target } from './types';
import { printedCopies, seeThrough, type Copies } from './copies';
import { GlowParts } from './glow';
import { InstancedPart } from './instancedPart';
import { partsOf, type ModelLib } from './models';
import {
  CARD, TILE_TOP, beltCurve, ghostPlacement,
  pieceCells, pointCount, pointRole, pointWorld, revealedStack, sampleCurve, curveFrameAt, axialToWorld,
  type SideLayout,
} from './layout';
import type { SideHeights } from './pick';
import type { Tried } from './openEnds';
import { teleporterOn } from '../engine/rules/teleporters';
import { liftAtFraction } from './beltLift';
import type { MadeParts } from './look';
import { liftOf } from './places';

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

/** A lit belt in a look with rimmed glows: small dots along it, so that its own colour and arrows stay to be seen (mm). */
const PEARL = 3.2, PEARL_STEP = 9;

export class Overlay {
  readonly root = new THREE.Group();
  /** The glow of the look shown (glow.ts): one treatment at a time. */
  private glow: GlowParts;
  private readonly markers: InstancedPart;
  private ghostGroup: THREE.Group | null = null;
  /** What the ghost shows, and the id of the piece it looks like. */
  private ghost: Ghost | null = null;
  private ghostId = '';
  private ghostKey = '';
  private ghostMade: { parts: MadeParts; mats: THREE.Material[] } | null = null;
  /** Where things are and what a piece looks like in the look shown (Table.setTheme). */
  private copies: Copies;
  debug = false;

  constructor(lib: ModelLib) {
    this.copies = printedCopies(lib, partsOf(lib, 'belt')[0]!.geometry);
    this.glow = new GlowParts(this.root, false);
    const disc = new THREE.CylinderGeometry(1, 1, 0.6, 16);
    this.markers = new InstancedPart(this.root, disc, new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, toneMapped: false }), { colors: true, order: 20 }, 256);
  }

  /** Another look: the ghost is made again; call setTargets afterwards. */
  setLook(copies: Copies, game: GameState | null, ghost: Ghost | null): void {
    this.setGhost(null, game);
    this.copies = copies;
    if (this.glow.rim !== !!copies.rim) { this.glow.dispose(); this.glow = new GlowParts(this.root, !!copies.rim); }
    this.setGhost(ghost, game);
  }

  setTargets(game: GameState | null, side: SideLayout, h: SideHeights, targets: readonly Target[], color: string): void {
    this.glow.begin(color);
    for (const t of targets) this.addGlow(game, side, h, t);
    this.glow.end();
  }

  private addGlow(game: GameState | null, side: SideLayout, h: SideHeights, t: Target): void {
    const { copies: { places }, glow } = this;
    const spot = (x: number, y: number, z: number, r: number): void => glow.spot.push(m4(x, y, z, r));
    const point = (x: number, y: number, z: number, r: number): void => (glow.rim ? glow.dot : glow.spot).push(m4(x, y, z, r));
    if (t.kind === 'cell') { const c = axialToWorld(t); glow.hex.push(m4(c.x, 0.35, c.z)); return; }
    if (t.kind === 'stack') {
      const s = side.stacks[t.index];
      if (!s) return;
      const top = Math.max(TILE_TOP, h.stackTop(t.index));
      glow.hex.push(m4(s.x, top + 0.3, s.z, 1.04));
      glow.band.push(m4(s.x, 0.3, s.z));
      glow.wall.push(_m.compose(_v.set(s.x, 0, s.z), _q.identity(), _s.set(1, top + 4, 1)));
      return;
    }
    if (t.kind === 'deck') { glow.rect.push(m4(side.deck.x, h.pile('deck') + 0.3, side.deck.z, CARD.w, CARD.d)); return; }
    if (t.kind === 'discard') { glow.rect.push(m4(side.discard.x, h.pile('discard') + 0.3, side.discard.z, CARD.w, CARD.d)); return; }
    if (!game) return;
    if (t.kind === 'belt') {
      const b = game.belts.find(x => x.id === t.beltId);
      const piece = b && game.board.find(p => p.id === b.pieceId);
      if (!b || !piece) return;
      const s = sampleCurve(beltCurve(piece, b.fromPoint, b.toPoint), 32);
      const len = s.len[s.len.length - 1]!, step = glow.rim ? PEARL_STEP : 3;
      const n = Math.max(2, Math.round(len / step));
      // On the chain's top, over its arches too (beltLift.ts).
      const lift = liftOf(places, game, b.id);
      for (let i = 0; i <= n; i++) { const f = curveFrameAt(s, i / n); point(f.p.x, TILE_TOP + places.beltTop + 0.2 + liftAtFraction(lift, i / n), f.p.z, glow.rim ? PEARL : 4.5); }
      return;
    }
    const piece = game.board.find(p => p.id === t.pieceId);
    if (!piece) return;
    switch (t.kind) {
      case 'piece':
        for (const c of pieceCells(piece)) { const w = axialToWorld(c); glow.hex.push(m4(w.x, TILE_TOP + 0.2, w.z)); }
        return;
      case 'point': {
        if (t.point < 0 || t.point >= pointCount(piece)) return;
        const p = pointWorld(piece, t.point);
        // (A Mine's ways out are lit in the introduction's pictures: in a 3D look on their conveyors, not under them.)
        point(p.x, TILE_TOP + 0.5 + (places.seated && piece.type === 'mine' ? places.beltTop : 0), p.z, 5);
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
    const id = ghost?.pieceType === 'mine' ? mineId : ghost?.pieceId ? ghost.pieceId : drawn && drawn.type === ghost?.pieceType ? drawn.id : 'ghost';
    const key = ghost ? `${ghost.pieceType}|${ghost.valid}|${id}|${this.ghostMade?.parts.standIn ? this.copies.newer ?? 0 : ''}` : '';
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
    this.ghost = ghost;
    this.ghostId = id;
    if (ghost && this.ghostGroup) {
      const pl = ghostPlacement(ghost.pieceType, ghost.q, ghost.r, ghost.rotation, mineId);
      this.ghostGroup.position.set(pl.x, 7, pl.z);
      this.ghostGroup.rotation.set(0, pl.yaw, 0);
    }
  }

  /** The ghost as a piece being tried, or none (a space where it cannot go is not judged). */
  tried(): Tried[] {
    const g = this.ghost, group = this.ghostGroup;
    if (!g?.valid || !group) return [];
    group.updateMatrix();
    return [{ type: g.pieceType, id: g.pieceType === 'mine' ? this.ghostId : 'tried', q: g.q, r: g.r, rotation: g.rotation, at: group.matrix }];
  }

  dispose(): void {
    this.setGhost(null, null);
    this.glow.dispose();
    this.markers.mesh.geometry.dispose();
    this.markers.material.dispose();
    this.markers.dispose();
    this.root.clear();
  }
}

function ghostMaterial(src: THREE.Material, valid: boolean): THREE.Material {
  const m = seeThrough(src, valid ? 0.88 : 0.75);
  const lit = m as THREE.MeshStandardMaterial;
  if (!valid) lit.color?.lerp(new THREE.Color(0xff2d2d), 0.65);
  if (lit.emissive) { lit.emissive = new THREE.Color(valid ? 0x2a3a2a : 0x550000); lit.emissiveMap = null; lit.emissiveIntensity = 1; }
  return m;
}
