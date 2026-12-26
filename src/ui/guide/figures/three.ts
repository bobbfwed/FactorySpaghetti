// Draws the pictures of the guide and the introduction with the game's own table: its renderer, its
// models and looks (src/table/studio.ts), the same scene builder (TableScene), glow and preview
// (overlay.ts) and camera (camera.ts). A picture is drawn beside the table's own frames and read back
// as an image, one at a time. Loaded with import() the first time a 3D picture is wanted, so Three.js
// stays out of the first-load bundle.

import * as THREE from 'three';
import { loadModels, type ModelPart } from '../../../table/models';
import { MODEL_NAMES } from '../../../table/modelFiles';
import { CameraRig } from '../../../table/camera';
import { numeralAtlas, numeralCell, NUMERAL_COLS, NUMERAL_ROWS } from '../../../table/textures';
import { NUMERAL_LIVE } from '../../../table/moduleLook';
import { PORTAL_STILL_TIME, portalGeometry, portalMaterial } from '../../../table/portal';
import { boardBounds, type Bounds } from '../../../table/layout';
import type { PieceLike } from '../../../table/look';
import { Studio, type Board } from '../../../table/studio';
import type { TableRenderer, Target } from '../../../table/types';
import { PLAYER_COLOR_HEX } from '../../../table/types';
import type { GameState } from '../../../engine/state';
import type { ThemeId } from '../../../themes';
import type { FigureJob, FigureRenderer, PlayView, Rendered } from './jobs';
import { createPlayView, markAt, plates } from './playView';
import { modelPlan } from './jobs';
import { DEFAULT_COLORS, sceneState } from './scene';
import type { CalloutAt, FigModel, GlowAt, SceneSpec } from './types';

type ModelJob = Extract<FigureJob, { t: 'model' }>;
/** The board piece a model is, by itself. */
const PIECE: Partial<Record<FigModel, PieceLike>> = {
  'tile-blank': { type: 'blank', id: 'figure' }, 'tile-plate-factory': { type: 'plateFact', id: 'figure' }, 'tile-sphere-factory': { type: 'sphereFact', id: 'figure' },
  'tile-tesseract-factory': { type: 'tesseractFact', id: 'figure' }, 'tile-power-plant': { type: 'powerPlant', id: 'figure' },
  'mine-1': { type: 'mine', id: 'mine-1' }, 'mine-2': { type: 'mine', id: 'mine-2' }, 'mine-3': { type: 'mine', id: 'mine-3' },
};
/** Buildings of a 3D look stand up: a whole board is framed with this much height over it (mm). */
const TALL_TOP = 26;

/** Make the renderer of the pictures, or null when this device cannot draw 3D (the pictures then fall back). */
export function createFigureRenderer(t: TableRenderer): FigureRenderer {
  const studio = new Studio(t);
  const ratio = t.renderer.getPixelRatio();
  let available: Promise<Set<string>> | null = null;
  const parts = new Map<string, Promise<readonly ModelPart[] | null>>();
  let atlas: THREE.CanvasTexture | null = null;

  /** The models there are files for (public/models/manifest.json). */
  async function readManifest(): Promise<Set<string>> {
    try {
      const res = await fetch(`${t.modelsBase}/manifest.json`);
      if (!res.ok) return new Set(MODEL_NAMES);
      const m = (await res.json()) as { models?: { readonly name: string }[] };
      return new Set((m.models ?? []).map(x => x.name));
    } catch {
      return new Set(MODEL_NAMES);
    }
  }
  /** A model as printed: the table's, or one the table has no use for, loaded here. */
  const model = (name: string): Promise<readonly ModelPart[] | null> => {
    const own = t.lib.get(name);
    if (own) return Promise.resolve(own);
    let p = parts.get(name);
    if (!p) parts.set(name, p = loadModels(t.modelsBase, [name]).then(lib => lib.get(name) ?? null).catch(() => null));
    return p;
  };

  function camera(w: number, h: number, b: Bounds, top: number, turn: number, margin: number): CameraRig {
    const rig = new CameraRig();
    rig.setSize(w, h);
    rig.turnTo(-turn * Math.PI / 3, false);
    rig.frame(b, false, top, margin);
    return rig;
  }

  // ── One model on its own ──

  /** The thing itself in the board's look, and what was made for it. Null: there is no such model. */
  async function thing(board: Board, job: ModelJob): Promise<{ object: THREE.Object3D; done(): void } | null> {
    const like = PIECE[job.model], color = PLAYER_COLOR_HEX[job.color ?? 'blue'];
    if (like && board.design) {
      const made = board.look.copyPiece(like, 'near'), group = new THREE.Group();
      for (const p of made.parts) group.add(new THREE.Mesh(p.geometry, p.mat));
      return { object: group, done: () => made.dispose() };
    }
    const own = board.design?.type === 'solid' ? board.design.parts : undefined;
    const object = ((): THREE.Object3D | undefined => {
      switch (job.model) {
        case 'ore': case 'plate': case 'sphere': case 'tesseract': return own?.material?.(job.model);
        case 'power-token': return own?.powerToken?.();
        case 'starting-player': return own?.startingPlayer?.();
        case 'meeple': return own?.meeple?.(color);
        case 'teleporter': return own?.teleporter?.(color, 'output');
        case 'control-module': return own?.controlModule?.({ n: job.numeral ?? 1, color, owner: job.color ?? 'blue' }, null);
        case 'control-module-tray': return own?.moduleTray?.(color, Array.from({ length: 18 }, (_, i) => i + 1));
        default: return undefined;
      }
    })();
    if (object) {
      return { object, done: (): void => { object.traverse((o) => { (o as THREE.Mesh).geometry?.dispose(); }); } };
    }
    return printed(job, color);
  }

  async function printed(job: ModelJob, color: string): Promise<{ object: THREE.Object3D; done(): void } | null> {
    const p = await model(job.model);
    if (!p) return null;
    const group = new THREE.Group();
    const made: { dispose(): void }[] = [];
    for (const part of p) {
      let mat: THREE.Material = part.mat;
      if (part.material === 'player') {
        const m = part.mat.clone();
        m.color.set(color);
        made.push(m);
        mat = m;
      }
      group.add(new THREE.Mesh(part.geometry, mat));
    }
    if (job.numeral !== undefined && job.model === 'control-module') {
      atlas ??= numeralAtlas();
      const g = new THREE.PlaneGeometry(13, 13);
      g.rotateX(-Math.PI / 2);
      const [cx, cy] = numeralCell(job.numeral);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + cx) / NUMERAL_COLS, (uv.getY(i) + cy) / NUMERAL_ROWS);
      // The numeral atlas is white (the table tints each numeral): tint it the live numeral colour.
      const m = new THREE.MeshStandardMaterial({ map: atlas, color: NUMERAL_LIVE, alphaTest: 0.45, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
      const box = new THREE.Box3().setFromObject(group);
      const n = new THREE.Mesh(g, m);
      n.position.y = box.max.y + 0.04;
      n.userData['shadow'] = false;
      group.add(n);
      made.push(g, m);
    }
    // The Teleporter's glowing portal, as the table draws it, still (a fixed time: pictures are deterministic).
    if (job.model === 'teleporter') {
      const g = portalGeometry(), m = portalMaterial(PORTAL_STILL_TIME);
      const glow = new THREE.Mesh(g, m);
      glow.userData['shadow'] = false;
      group.add(glow);
      made.push(g, m);
    }
    return { object: group, done: (): void => { for (const m of made) m.dispose(); } };
  }

  async function drawModel(job: ModelJob, theme: ThemeId, drawn: () => void): Promise<Rendered | null> {
    const like = PIECE[job.model];
    const board = await studio.board(theme, async b => (like && b.design?.type === 'flat' ? b.pictures([like]) : !b.lost));
    if (!board) return null;
    available ??= readManifest();
    const plan = modelPlan(job, await available);
    if (plan === 'orElse') return job.orElse ? drawScene(job.orElse, [], job.w, job.h, theme, drawn) : null;
    const it = plan === 'model' ? await thing(board, job) : null;
    if (!it) return null;
    const { stage } = board, { scene } = stage;
    // A 3D look's sun may stand low: its long shadow would only be cut off at the picture's edge.
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.ShadowMaterial({ opacity: 0.35 }));
    shadow.visible = board.design?.type !== 'solid';
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -0.05;
    shadow.receiveShadow = true;
    it.object.traverse((o) => {
      const mesh = o as THREE.Mesh, m = mesh.material as THREE.Material | undefined;
      if (mesh.isMesh && mesh.userData['shadow'] !== false && m?.depthWrite !== false) mesh.castShadow = mesh.receiveShadow = true;
    });
    if (job.yaw !== undefined) it.object.rotation.y = job.yaw;
    const box = new THREE.Box3().setFromObject(it.object);
    const b: Bounds = { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z };
    const rig = camera(job.w, job.h, b, box.max.y, 0, 1.12);
    let picture: Promise<string | null> = Promise.resolve(null);
    const draw = (): void => { picture = board.snapshot(rig.camera, job.w, job.h, true); };
    // By itself: the ground and what else stands on the stage is away for the moment, the light stays.
    board.clear();
    const away = scene.children.filter(o => o.visible && !(o as THREE.Light).isLight);
    for (const o of away) o.visible = false;
    scene.add(it.object, shadow);
    try {
      if (stage.alone) stage.alone(b, draw); else { stage.near(b, box.max.y); draw(); }
    } finally {
      scene.remove(it.object, shadow);
      for (const o of away) o.visible = true;
      it.done();
      shadow.geometry.dispose();
      shadow.material.dispose();
    }
    drawn();
    const url = await picture;
    return url ? { url, marks: [], look: board.theme } : null;
  }

  // ── A staged scene, drawn by the table's scene code ──
  function glowTarget(g: GlowAt): Target {
    if ('q' in g) return { kind: 'cell', q: g.q, r: g.r };
    if ('point' in g) return { kind: 'point', pieceId: g.piece, point: g.point };
    if ('buffer' in g) return { kind: 'buffer', pieceId: g.piece, buffer: g.buffer };
    return { kind: 'mineSlot', pieceId: g.piece, slot: g.slot };
  }

  async function drawScene(spec: SceneSpec, marks: readonly CalloutAt[], w: number, h: number, theme: ThemeId, drawn: () => void): Promise<Rendered | null> {
    const game = sceneState(spec);
    // The table draws one die per Mine beside the board: none in a picture.
    const shown: GameState = { ...game, mineCount: 0 };
    const colors = (spec.colors ?? DEFAULT_COLORS).map(c => PLAYER_COLOR_HEX[c]);
    const ghost = spec.ghost;
    const board = await studio.board(theme, b => b.ready([shown], colors, ghost ? [{ type: ghost.type, id: 'ghost' }] : []));
    if (!board) return null;
    const kit = board.still, { overlay } = kit;
    board.lay(kit, shown, colors, false, -(spec.turn ?? 0) * Math.PI / 3);
    board.look.setTime(PORTAL_STILL_TIME);
    overlay.setTargets(shown, kit.table.side, { stackTop: () => 0, pile: () => 0 }, (spec.glow?.at ?? []).map(glowTarget), PLAYER_COLOR_HEX[spec.glow?.color ?? 'blue']);
    overlay.setGhost(ghost ? { pieceType: ghost.type, q: ghost.q, r: ghost.r, rotation: ghost.rot ?? 0, valid: true, pieceId: 'ghost' } : null, shown);
    // What it would connect to there, and what not.
    if (kit.table.setTried(overlay.tried())) kit.table.placeBarriers(performance.now());
    const framed = spec.frame ? game.board.filter(p => spec.frame!.pieces.includes(p.id)) : [];
    let b = boardBounds(framed.length ? framed : game.board);
    if (framed.length) {
      const pad = spec.frame?.pad ?? 0;
      b = { minX: b.minX - pad, maxX: b.maxX + pad, minZ: b.minZ - pad, maxZ: b.maxZ + pad };
    }
    for (const g of spec.glow?.at ?? []) if ('q' in g) b = unite(b, boardBounds([{ type: 'blank', coord: { q: g.q, r: g.r } }]));
    if (ghost) b = unite(b, boardBounds([{ type: ghost.type, coord: { q: ghost.q, r: ghost.r }, rotation: ghost.rot ?? 0 }]));
    const spots = { places: board.look.places, plate: plates(board.design), az: -(spec.turn ?? 0) * Math.PI / 3 };
    const points = marks.map(m => markAt(game, m, spots));
    // Frame the markers too (they stand above the pieces), so none falls off the picture; a
    // close-up (spec.frame) is cropped tight to its pieces instead.
    const least = board.look.tall ? TALL_TOP : 0;
    const top = Math.max(least, spec.frame ? 12 : Math.max(10, ...points.map(p => p.y + 6)));
    const rig = camera(w, h, b, top, spec.turn ?? 0, 1.04);
    let picture: Promise<string | null> = Promise.resolve(null);
    const draw = (): void => { picture = board.snapshot(rig.camera, w, h); };
    if (board.stage.alone) board.stage.alone(b, draw); else { board.stage.near(b, 20); draw(); }
    drawn();
    const url = await picture;
    return url ? { url, marks: points.map((m) => { const p = rig.project(m.x, m.y, m.z); return { x: p.x / w, y: p.y / h }; }), look: board.theme } : null;
  }

  // The live views of the animated examples: one for each board.
  const views = new Map<Board, PlayView & { dispose(): void }>();

  return {
    async stage(theme, states, colors): Promise<PlayView | null> {
      const board = await studio.board(theme, b => b.ready(states, colors));
      if (!board) return null;
      for (const [b, v] of views) if (b.lost) { v.dispose(); views.delete(b); }
      let v = views.get(board);
      if (!v) views.set(board, v = createPlayView(board, t.lib, ratio));
      return v;
    },
    async render(job, theme, drawn = (): void => undefined): Promise<Rendered | null> {
      try {
        return job.t === 'model' ? await drawModel(job, theme, drawn) : await drawScene(job.scene, job.marks ?? [], job.w, job.h, theme, drawn);
      } catch {
        return null;
      }
    },
    dispose(): void {
      for (const v of views.values()) v.dispose();
      views.clear();
      studio.dispose();
      atlas?.dispose();
      void Promise.all(parts.values()).then(all => {
        for (const p of all) for (const part of p ?? []) { part.geometry.dispose(); part.mat.dispose(); }
      });
    },
  };
}

function unite(a: Bounds, b: Bounds): Bounds {
  return { minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX), minZ: Math.min(a.minZ, b.minZ), maxZ: Math.max(a.maxZ, b.maxZ) };
}
