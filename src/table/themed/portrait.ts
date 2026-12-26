// A picture of one piece by itself in the look the table shows ("To place", ui/game/placePreview.ts):
// drawn by the table's own renderer into a target of its own, on the theme's table and in its
// light, so there is no second copy of the theme's code, pictures or shaders. The table's things are
// hidden for the moment it takes; its shadow map, its picture and its frames on demand stay as they are.

import * as THREE from 'three';
import type { PieceType } from '../../engine/state';
import { solidPart } from '../copies';
import { CameraRig, ISO_ELEVATION } from '../camera';
import { boardBounds, piecePlacement } from '../layout';
import type { Look, MadeParts } from '../look';
import type { Stage } from '../stage';

export interface PortraitPiece { readonly type: PieceType; readonly id: string; readonly rotation: number }
export interface PortraitView { readonly azimuth: number; readonly w: number; readonly h: number }

/** Room round the piece (mm), and the least height framed: as the guide's renderer frames the printed pieces. */
const PAD = 3, TOP = 12;
/** A chit-board piece whose picture does not come is given up after this long (ms). */
const PATIENCE_MS = 15_000;
const pause = (ms: number): Promise<void> => new Promise(resolve => { setTimeout(resolve, ms); });

/** Rows as WebGL reads them (bottom first) into a picture's (top first), every pixel solid. */
export function upright(from: Uint8Array, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * h * 4), row = w * 4;
  for (let y = 0; y < h; y++) out.set(from.subarray((h - 1 - y) * row, (h - y) * row), y * row);
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return out;
}

export class Portrait {
  /** The piece drawn last, for its next turn. */
  private last: { key: string; group: THREE.Group; made: MadeParts; top: number } | null = null;
  private target: THREE.WebGLRenderTarget | null = null;
  private readonly rig = new CameraRig();
  private over = false;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly look: Pick<Look, 'copyPiece' | 'newer' | 'setElevation'>, private readonly stage: Stage) {}

  /** Pictures are drawn one after another. */
  private queue: Promise<unknown> = Promise.resolve();

  /** The address of the picture, or null. `hide`: the table's own things. `lost`: the graphics context is gone. */
  draw(piece: PortraitPiece, view: PortraitView, hide: readonly THREE.Object3D[], lost: () => boolean, elevation: number): Promise<string | null> {
    const p = this.queue.then(() => (this.over ? null : this.make(piece, view, hide, lost, elevation)));
    this.queue = p;
    return p;
  }

  private async make(piece: PortraitPiece, view: PortraitView, hide: readonly THREE.Object3D[], lost: () => boolean, elevation: number): Promise<string | null> {
    try {
      if (!await this.have(piece) || lost()) return null;
      const { last, renderer, stage } = this, ratio = renderer.getPixelRatio();
      const at = { type: piece.type, id: piece.id, coord: { q: 0, r: 0 }, rotation: piece.rotation }, pl = piecePlacement(at), own = boardBounds([at]);
      const area = { minX: own.minX - PAD, maxX: own.maxX + PAD, minZ: own.minZ - PAD, maxZ: own.maxZ + PAD };
      last!.group.position.set(pl.x, 0, pl.z);
      last!.group.rotation.y = pl.yaw;
      this.rig.setSize(view.w, view.h);
      this.rig.turnTo(view.azimuth, false);
      this.rig.frame(area, false, last!.top, 1.04);
      const w = Math.round(view.w * ratio), h = Math.round(view.h * ratio), target = this.targetOf(w, h);
      /** Everything as the picture needs it, for the length of one call. */
      const staged = (act: () => void): void => {
        const were = hide.map(o => o.visible), before = renderer.getRenderTarget(), shadows = renderer.shadowMap.needsUpdate;
        for (const o of hide) o.visible = false;
        stage.scene.add(last!.group);
        this.look.setElevation?.(ISO_ELEVATION);
        renderer.setRenderTarget(target);
        try { stage.alone?.(area, act); } finally {
          renderer.setRenderTarget(before);
          renderer.shadowMap.needsUpdate = shadows;
          this.look.setElevation?.(elevation);
          last!.group.removeFromParent();
          hide.forEach((o, i) => { o.visible = were[i]!; });
        }
      };
      // Shaders this piece is the first to need are made beside the frames, not in one of them.
      let ready: Promise<unknown> = Promise.resolve();
      staged(() => { ready = renderer.compileAsync(stage.scene, this.rig.camera); });
      await Promise.race([ready, pause(3000)]);
      if (this.over || lost()) return null;
      staged(() => { renderer.shadowMap.needsUpdate = true; renderer.render(stage.scene, this.rig.camera); });
      const pixels = new Uint8Array(w * h * 4);
      await renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h, pixels);
      if (this.over) return null;
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d')!.putImageData(new ImageData(upright(pixels, w, h), w, h), 0, 0);
      const blob = await new Promise<Blob | null>(resolve => { canvas.toBlob(resolve, 'image/png'); });
      return blob && !this.over ? URL.createObjectURL(blob) : null;
    } catch {
      return null;
    }
  }

  /** Have the piece's shapes ready; a chit-board piece waits for its picture. */
  private async have(piece: PortraitPiece): Promise<boolean> {
    const key = `${piece.type}|${piece.id}`, until = performance.now() + PATIENCE_MS;
    if (this.last?.key === key) return true;
    this.letGo();
    let made = this.look.copyPiece(piece, 'near'), seen = this.look.newer;
    while (made.standIn) {
      await pause(40);
      if (this.over || performance.now() > until) { made.dispose(); return false; }
      if (this.look.newer === seen) continue;
      made.dispose();
      seen = this.look.newer;
      made = this.look.copyPiece(piece, 'near');
    }
    const group = new THREE.Group();
    let top = TOP;
    for (const p of made.parts) {
      const m = new THREE.Mesh(p.geometry, p.mat);
      m.castShadow = m.receiveShadow = solidPart(p.mat);
      if (!p.geometry.boundingBox) p.geometry.computeBoundingBox();
      top = Math.max(top, p.geometry.boundingBox!.max.y);
      group.add(m);
    }
    this.last = { key, group, made, top };
    return true;
  }

  private targetOf(w: number, h: number): THREE.WebGLRenderTarget {
    if (!this.target) {
      this.target = new THREE.WebGLRenderTarget(w, h, { samples: 4, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8', generateMipmaps: false });
      // Drawn exactly as on the screen (colours, tone mapping) and with the same shaders: Three.js does that for a headset's target.
      (this.target as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    } else this.target.setSize(w, h);
    return this.target;
  }

  private letGo(): void {
    this.last?.group.removeFromParent();
    this.last?.made.dispose();
    this.last = null;
  }

  dispose(): void {
    this.over = true;
    this.letGo();
    this.target?.dispose();
    this.target = null;
  }
}
