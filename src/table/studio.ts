// Where the pictures of the game guide and the introduction are drawn: small boards beside the game's
// own table, in any look, with the table's renderer (Table.share). One graphics context for the whole
// page, and one copy of every look's materials, pictures and shaders on the graphics chip.
//
// A *board* is one look with its light and ground, and two scenes that lay it out in turn: `still` for
// pictures, `live` for the example that plays. A look can only lie one way at a time, so whoever draws
// takes it first (`take`) and the other lays its pieces out again before its next picture.
//   stills   go into a render target and are read back (`snapshot`): the visible canvas is not touched;
//   live     goes into the visible canvas, which the guide or the introduction covers, and is copied
//            from there in the same task (`film`). The table puts its own picture back when the cover
//            goes (TableRenderer.clean).
// Everything of the renderer that a picture changes is put back at once: the table draws whenever it likes.

import * as THREE from 'three';
import type { GameState } from '../engine/state';
import { loadTheme, type ThemeId } from '../themes';
import type { Design } from '../themes/lib/types';
import { CAMERA_DISTANCE } from './camera';
import { revealedStack, type Bounds } from './layout';
import type { Look, PieceLike } from './look';
import { Overlay } from './overlay';
import { TableScene } from './scene';
import type { Stage } from './stage';
import { woodTexture } from './textures';
import type { TableRenderer } from './types';

/** One slice of building shapes (ms): the page stays quick to the touch meanwhile. */
const SLICE_MS = 10;
/** A chit-board piece whose picture has not come after this long is given up (ms). */
const PATIENCE_MS = 12_000;
/** The longest wait for shaders before a picture is drawn all the same (ms). */
const SHADERS_MS = 3000;
/** Boards kept: the guide's look and the introduction's. */
const BOARDS = 2;
/** What is drawn when a look cannot be had (offline and never used): these in turn. The printed pieces are the table's own, so they are always there. */
const STAND_INS: readonly ThemeId[] = ['colony', 'printed'];
const pause = (ms = 0): Promise<void> => new Promise(resolve => { setTimeout(resolve, ms); });

/** A stage that can also show a thing by itself: no ground and no background, only a soft shadow under it. */
export interface StudioStage extends Stage {
  /** Aim the light at a small area with things up to `top` mm tall on it. */
  near(area: Bounds, top: number): void;
}

/** The 3D-printed look's: the guide's light and wood, as the table's but nearer. */
function printedStage(): StudioStage {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff1e0, 0x3a2a1e, 1.25));
  const sun = new THREE.DirectionalLight(0xfff8ee, 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.4;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.45);
  scene.add(fill);
  const wood = woodTexture();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshStandardMaterial({ map: wood, roughness: 0.82, metalness: 0 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  ground.receiveShadow = true;
  scene.add(ground);
  const near = (b: Bounds, top: number): void => {
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, top) * 0.6 + 60;
    sun.position.set(cx - span * 0.55, span * 1.6, cz + span * 0.7);
    sun.target.position.set(cx, 0, cz);
    const cam = sun.shadow.camera;
    cam.left = -span; cam.right = span; cam.top = span; cam.bottom = -span;
    cam.near = 1; cam.far = span * 5;
    cam.updateProjectionMatrix();
    sun.target.updateMatrixWorld();
    fill.position.set(cx + 400, 300, cz - 300);
  };
  return {
    scene, toneMapping: THREE.ACESFilmicToneMapping, exposure: 1.05, near, fit: b => near(b, 0),
    dispose(): void { wood.dispose(); ground.geometry.dispose(); ground.material.dispose(); sun.dispose(); scene.clear(); },
  };
}

/** One of a board's two scenes. */
export interface Kit { readonly table: TableScene; readonly overlay: Overlay }

export class Board {
  readonly still: Kit;
  readonly live: Kit;
  /** Who laid the look out last; the other lays its pieces out again first. */
  private holder: Kit | null = null;
  private compiled = false;
  private over = false;
  private readonly losses: number;

  constructor(
    private readonly t: TableRenderer, readonly theme: ThemeId, readonly look: Look, readonly stage: StudioStage,
    /** The look's drawing code; null: the 3D-printed one. */
    readonly design: Design | null, scene: TableScene,
  ) {
    this.losses = t.losses();
    const kit = (table: TableScene): Kit => {
      table.setLook(look);
      const overlay = new Overlay(t.lib);
      if (design) overlay.setLook(look, null, null);
      return { table, overlay };
    };
    this.live = kit(scene);
    this.still = kit(new TableScene(t.lib, t.lib, scene.printed));
    look.setFar(false);
  }

  get lost(): boolean { return this.over || this.t.lost() || this.t.losses() !== this.losses; }
  /** The look needs something that could not be had (a chit board's pictures, offline). */
  get trouble(): boolean { return !!(this.look as { trouble?: Error | null }).trouble; }

  /** This scene is on the look's table now. True: it was the other's, so everything must be laid out again. */
  take(kit: Kit): boolean {
    const other = kit === this.live ? this.still : this.live, changed = this.holder !== kit;
    this.holder = kit;
    if (changed) {
      other.table.root.removeFromParent();
      other.overlay.root.removeFromParent();
      kit.table.claim();
      this.stage.scene.add(kit.table.root, kit.overlay.root);
    }
    return changed;
  }

  /** The scenes are off the stage: something else is shown on it for a moment (`release` afterwards by `take`). */
  clear(): void {
    for (const k of [this.still, this.live]) { k.table.root.removeFromParent(); k.overlay.root.removeFromParent(); }
    this.holder = null;
  }

  /**
   * Have every shape and picture these states need, in slices, so that a figure appears whole and an
   * example never waits. False: not to be had. `also`: pieces shown besides (one about to be placed).
   */
  async ready(states: readonly GameState[], colors: readonly string[], also: readonly PieceLike[] = []): Promise<boolean> {
    if (this.design?.type === 'flat') {
      if (!await this.pictures([...states.flatMap(piecesOf), ...also])) return false;
    } else if (this.design) {
      const seen = new Set<string>();
      for (const s of states) {
        const key = JSON.stringify([s.board, s.belts, s.players.map(p => [p.meepleOnPieceId, p.meepleSlotIndex]), s.stacks.map(x => x.pieces[0]?.id), s.lastRoll]);
        if (seen.has(key)) continue;
        seen.add(key);
        for (let round = 0; round < 200; round++) {
          if (this.lost) return false;
          this.lay(this.still, s, colors, true);
          if (this.look.waiting === 0) break;
          this.look.work(SLICE_MS);
          await pause();
        }
      }
    }
    if (!this.compiled && states[0]) {
      this.lay(this.still, states[0], colors, false);
      const camera = new THREE.OrthographicCamera();
      let shaders: Promise<unknown> = Promise.resolve();
      this.within(() => { shaders = this.t.renderer.compileAsync(this.stage.scene, camera); });
      await Promise.race([shaders, pause(SHADERS_MS)]);
      this.compiled = true;
    }
    return !this.lost;
  }

  /** The chit board's pictures of these pieces. */
  async pictures(pieces: readonly PieceLike[]): Promise<boolean> {
    const until = performance.now() + PATIENCE_MS;
    let missing = [...new Map(pieces.map(p => [`${p.type}|${p.id}`, p])).values()];
    for (;;) {
      missing = missing.filter((p) => { const made = this.look.copyPiece(p, 'near'); made.dispose(); return made.standIn; });
      if (missing.length === 0) return !this.lost;
      if (this.lost || this.trouble || performance.now() > until) return false;
      await pause(30);
    }
  }

  /** Lay a state out in this scene. `dry`: only find out what it needs. */
  lay(kit: Kit, game: GameState, colors: readonly string[], dry: boolean, az = 0): void {
    this.take(kit);
    const now = performance.now();
    kit.table.setColors(colors);
    kit.table.setTried([]);
    kit.table.setGame(null, now); // nothing drops in or turns over in a picture
    kit.table.setGame(game, now);
    kit.table.side = { stacks: [FAR, FAR, FAR], deck: FAR, discard: FAR, dice: [] };
    this.look.dry = dry;
    try { kit.table.rebuild(now, az); } finally { this.look.dry = false; }
  }

  /** Run `act` with the renderer set for this board's stage; everything is put back afterwards. */
  within<T>(act: () => T): T {
    const r = this.t.renderer, tone = r.toneMapping, exposure = r.toneMappingExposure, shadows = r.shadowMap.needsUpdate;
    const target = r.getRenderTarget(), alpha = r.getClearAlpha(), clear = r.getClearColor(new THREE.Color());
    r.toneMapping = this.stage.toneMapping;
    r.toneMappingExposure = this.stage.exposure;
    try { return act(); } finally {
      r.toneMapping = tone;
      r.toneMappingExposure = exposure;
      r.setRenderTarget(target);
      r.setClearColor(clear, alpha);
      r.shadowMap.needsUpdate = shadows;
    }
  }

  /** Draw the stage as it is now into a picture of its own: its address, or null. `alone`: on nothing (see-through), without ground and background. */
  async snapshot(camera: THREE.Camera, w: number, h: number, alone = false): Promise<string | null> {
    if (this.lost) return null;
    const r = this.t.renderer, ratio = r.getPixelRatio(), pw = Math.round(w * ratio), ph = Math.round(h * ratio), { scene } = this.stage;
    const target = new THREE.WebGLRenderTarget(pw, ph, { samples: 4, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8', generateMipmaps: false });
    // Drawn exactly as on the screen (colours, tone mapping) and with the same shaders: Three.js does that for a headset's target.
    (target as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    try {
      const pixels = new Uint8Array(pw * ph * 4), background = scene.background;
      this.within(() => {
        r.setRenderTarget(target);
        r.shadowMap.needsUpdate = true;
        if (alone) { scene.background = null; r.setClearColor(0x000000, 0); }
        try { r.render(scene, camera); } finally { scene.background = background; }
      });
      await r.readRenderTargetPixelsAsync(target, 0, 0, pw, ph, pixels);
      const canvas = document.createElement('canvas');
      canvas.width = pw; canvas.height = ph;
      canvas.getContext('2d')!.putImageData(new ImageData(picture(pixels, pw, ph, alone), pw, ph), 0, 0);
      const blob = await new Promise<Blob | null>(resolve => { canvas.toBlob(resolve, 'image/png'); });
      return blob ? URL.createObjectURL(blob) : null;
    } finally {
      target.dispose();
    }
  }

  /** Draw the stage as it is now, w x h CSS pixels, into `out` by way of the (covered) visible canvas. */
  film(camera: THREE.Camera, w: number, h: number, out: CanvasRenderingContext2D): void {
    const r = this.t.renderer, size = r.getSize(new THREE.Vector2()), ratio = r.getPixelRatio();
    // A larger canvas where the page's is too small; the table takes its own size again afterwards.
    if (size.x < w || size.y < h) { size.set(Math.max(size.x, w), Math.max(size.y, h)); r.setSize(size.x, size.y, false); }
    this.t.soil();
    this.within(() => {
      r.setRenderTarget(null);
      r.setViewport(0, 0, w, h);
      r.setScissor(0, 0, w, h);
      r.setScissorTest(true);
      r.shadowMap.needsUpdate = true;
      try { r.render(this.stage.scene, camera); } finally {
        r.setScissorTest(false);
        r.setViewport(0, 0, size.x, size.y);
        r.setScissor(0, 0, size.x, size.y);
      }
    });
    const pw = Math.floor(w * ratio), ph = Math.floor(h * ratio), canvas = r.domElement;
    out.clearRect(0, 0, out.canvas.width, out.canvas.height);
    out.drawImage(canvas, 0, canvas.height - ph, pw, ph, 0, 0, out.canvas.width, out.canvas.height);
  }

  dispose(): void {
    if (this.over) return;
    this.over = true;
    this.clear();
    const go = (): void => {
      this.still.table.dispose(true);
      this.live.table.dispose();
    };
    // A 3D look lets go of its design's materials with itself. The table draws with the same ones when
    // it shows this look: they stay on the graphics chip then, or its next picture would wait for them.
    // (A chit board's pictures are each look's own.)
    if (this.design?.type === 'solid' && this.t.theme() === this.theme) keeping(this.look.root, go); else go();
    this.still.overlay.dispose();
    this.live.overlay.dispose();
    this.stage.dispose();
  }
}

const FAR = { x: 1e6, z: 1e6 };

/** The pieces a state shows, on the board and beside it. */
function piecesOf(s: GameState): PieceLike[] {
  const i = revealedStack(s), top = i === null ? undefined : s.stacks[i].pieces[0];
  return [...s.board, ...(top && top.type !== 'mine' ? [top] : []), ...[...s.unplacedMines.map(m => m.id), ...s.pendingMineIds].map((id): PieceLike => ({ type: 'mine', id }))];
}

/** Run `act` while the materials under `root`, and their pictures, cannot be freed. */
function keeping(root: THREE.Object3D, act: () => void): void {
  const keep = new Set<{ dispose?: () => void }>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    for (const x of Array.isArray(m) ? m : m ? [m] : []) {
      keep.add(x);
      for (const v of Object.values(x)) if (v && typeof v === 'object' && (v as THREE.Texture).isTexture) keep.add(v as THREE.Texture);
    }
  });
  for (const x of keep) Object.defineProperty(x, 'dispose', { value: () => undefined, configurable: true, writable: true });
  try { act(); } finally { for (const x of keep) delete x.dispose; }
}

/** What WebGL read (bottom row first, colours multiplied by their cover) as a picture's pixels. */
export function picture(from: Uint8Array, w: number, h: number, clear: boolean): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * h * 4), row = w * 4;
  for (let y = 0; y < h; y++) out.set(from.subarray((h - 1 - y) * row, (h - y) * row), y * row);
  for (let i = 3; i < out.length; i += 4) {
    const a = out[i]!;
    if (!clear) { out[i] = 255; continue; }
    if (a === 0 || a === 255) continue;
    for (let k = 1; k <= 3; k++) out[i - k] = Math.min(255, (out[i - k]! * 255) / a);
  }
  return out;
}

export class Studio {
  private readonly boards = new Map<ThemeId, Promise<Board>>();
  /** Looks that could not be drawn since the studio opened: others stand in. */
  private readonly bad = new Set<ThemeId>();
  private over = false;

  constructor(readonly t: TableRenderer) {}

  /**
   * The board of a look with everything `prepare` asks of it, or of the look that stands in for it
   * (STAND_INS) when its code or its pictures cannot be had. Null: no 3D now.
   */
  async board(id: ThemeId, prepare: (b: Board) => Promise<boolean>): Promise<Board | null> {
    for (const theme of [id, ...STAND_INS.filter(x => x !== id)]) {
      if (this.bad.has(theme)) continue;
      for (let again = 0; again < 2; again++) {
        if (this.over || this.t.lost()) return null;
        try {
          const b = await this.get(theme);
          if (await prepare(b)) return b;
          // The graphics context was lost meanwhile and is back: once more with a new board.
          if (b.lost && !this.over && !this.t.lost()) { this.boards.delete(theme); b.dispose(); continue; }
          if (b.lost) return null;
        } catch { this.boards.delete(theme); }
        break;
      }
      this.bad.add(theme);
    }
    return null;
  }

  private get(id: ThemeId): Promise<Board> {
    let b = this.boards.get(id);
    this.boards.delete(id);
    b ??= this.make(id);
    this.boards.set(id, b);
    for (const [old, x] of this.boards) {
      if (this.boards.size <= BOARDS) break;
      this.boards.delete(old);
      void x.then(y => y.dispose(), () => undefined);
    }
    return b;
  }

  private async make(id: ThemeId): Promise<Board> {
    const scene = new TableScene(this.t.lib);
    if (id === 'printed') return new Board(this.t, id, scene.printed, printedStage(), null, scene);
    const [{ loadLook }, design] = await Promise.all([import('./themed'), loadTheme(id)]);
    const { renderer } = this.t;
    const made = await loadLook(id, renderer, scene.printed, { shadowSize: 2048, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()), cameraDistance: CAMERA_DISTANCE }, () => !this.over);
    if (!made || !design) throw new Error('The studio has closed');
    // A picture of one piece by itself is drawn here, not by the look's own means.
    made.portrait.dispose();
    const { stage } = made;
    return new Board(this.t, id, made.look, { ...stage, near: b => stage.fit(b) }, design, scene);
  }

  dispose(): void {
    this.over = true;
    for (const b of this.boards.values()) void b.then(x => x.dispose(), () => undefined);
    this.boards.clear();
  }
}
