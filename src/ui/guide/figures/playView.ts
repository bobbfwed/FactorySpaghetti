// The live view of the animated examples of the guide and the introduction: the `live` scene of a
// board (src/table/studio.ts) with the game's own Animator and previews, drawn by the table's renderer
// and copied into the example's picture (a plain 2D canvas). Time comes in from the caller
// (draw(now)), so the example can be paused; nothing here runs a frame loop or a timer of its own.
// Everything that is pointed at is where the board's look draws it (Places). Part of the guide's
// Three.js chunk, loaded with import().

import * as THREE from 'three';
import { partsOf, type ModelLib } from '../../../table/models';
import { PreviewLayer } from '../../../table/preview';
import { settledAt } from '../../../table/openEnds';
import { Animator } from '../../../table/animator';
import { CameraRig } from '../../../table/camera';
import { PORTAL_STILL_TIME } from '../../../table/portal';
import { targetAnchor, type SideHeights } from '../../../table/pick';
import { MODULE_SIZE, TILE_TOP, axialToWorld, piecePlacement, pointWorld, beltCurve, sampleCurve, curveFrameAt, TELEPORTER_HEIGHT, TELEPORTER_SCALE } from '../../../table/layout';
import { liftAtFraction } from '../../../table/beltLift';
import { PRINTED_PLACES, liftOf, type ModuleAt, type Places } from '../../../table/places';
import type { Board } from '../../../table/studio';
import type { AnimStep } from '../../../table/transition';
import type { Target } from '../../../table/types';
import type { GameState } from '../../../engine/state';
import { FACE_VIEWER, type Design } from '../../../themes/lib/types';
import type { PlayLook, PlayOverlay, PlayView } from './jobs';
import type { CalloutAt } from './types';

/** The plate with a Control Module's number as it faces the viewer: its middle, width, height and depth (mm). */
export interface Plate { readonly x: number; readonly y: number; readonly z: number; readonly w: number; readonly h: number; readonly d: number }

/**
 * Where a look has the plate of a module that stands at `m`. A printed module lies flat; a 3D look's own
 * stands on its seat, and its number is the part of it that turns to the viewer (measured once).
 */
export function plates(design: Design | null): (m: ModuleAt) => Plate {
  const boxes = new Map<string, THREE.Box3>(), own = design?.type === 'solid' ? design.parts?.controlModule : undefined;
  return (m) => {
    if (!own || !m.seat) return { x: m.x, y: m.y, z: m.z, w: MODULE_SIZE * m.s, h: 0, d: MODULE_SIZE * m.s };
    const key = JSON.stringify(m.seat);
    let b = boxes.get(key);
    if (!b) {
      const o = own({ n: 1, color: '#888888', owner: 'blue' }, m.seat, 'far');
      o.updateMatrixWorld(true);
      boxes.set(key, b = new THREE.Box3().setFromObject(o.getObjectByName(FACE_VIEWER) ?? o));
      o.traverse((x) => { (x as THREE.Mesh).geometry?.dispose(); });
    }
    const mid = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3()), c = Math.cos(m.yaw), s = Math.sin(m.yaw);
    return { x: m.x + (mid.x * c + mid.z * s) * m.s, y: m.y + mid.y * m.s, z: m.z + (mid.z * c - mid.x * s) * m.s, w: size.x * m.s, h: size.y * m.s, d: size.z * m.s };
  };
}

/** What markers need to know of the look, and the direction it is seen from. */
export interface Spots { readonly places: Places; readonly plate: (m: ModuleAt) => Plate; readonly az: number }
const PRINTED_SPOTS: Spots = { places: PRINTED_PLACES, plate: plates(null), az: 0 };

/** Where a numbered marker sits on the table (world millimetres), as a look draws it. */
export function markAt(game: GameState, at: CalloutAt, { places, plate, az }: Spots = PRINTED_SPOTS): { x: number; y: number; z: number } {
  if ('q' in at) { const c = axialToWorld(at); return { x: c.x, y: 1, z: c.z }; }
  const piece = game.board.find(p => p.id === at.piece);
  if (!piece) return { x: 0, y: 0, z: 0 };
  const y = TILE_TOP + 1;
  // On the empty input or output; moved in towards the middle of the piece where material lies, so that the marker sits beside it.
  if ('buffer' in at) {
    const slots = (at.buffer === 'input' ? piece.input : piece.output)?.slots ?? [], all = slots.map((_, i) => places.material(piece, at.buffer, i));
    const c = { x: all.reduce((s, p) => s + p.x, 0) / (all.length || 1), z: all.reduce((s, p) => s + p.z, 0) / (all.length || 1) }, m = piecePlacement(piece);
    const d = Math.hypot(c.x - m.x, c.z - m.z) || 1, k = slots.some(s => s) ? Math.min(13, d * 0.5) / d : 0;
    return { x: c.x + (m.x - c.x) * k, y, z: c.z + (m.z - c.z) * k };
  }
  if ('teleporter' in at) {
    const t = places.teleporter(piece, at.teleporter, at.slot ?? 0);
    return { x: t.x, y: t.y + TELEPORTER_HEIGHT * TELEPORTER_SCALE + 6 + (at.up ?? 0), z: t.z };
  }
  if ('point' in at) { const c = pointWorld(piece, at.point); return { x: c.x, y, z: c.z }; }
  // At the upper edge of the spot, or above the meeple standing on it.
  if ('slot' in at) {
    const c = places.meeple(piece, at.slot), taken = game.players.some(p => p.meepleOnPieceId === piece.id && (p.meepleSlotIndex ?? 0) === at.slot);
    return { x: c.x, y: c.y + (taken ? 25 : 16), z: c.z };
  }
  if ('module' in at) {
    const p = plate(places.module(game, piece, at.module, az, Math.max(at.module + 1, piece.claims.length))), c = Math.cos(az), s = Math.sin(az);
    // Beside the corner, so that the number stays to be read.
    const right = p.w / 2 + 3, back = p.d / 2 + 1.5;
    return { x: p.x + c * right - s * back, y: p.y + p.h / 2, z: p.z - s * right - c * back };
  }
  if ('belt' in at) {
    const belt = game.belts.filter(b => b.pieceId === piece.id)[at.belt];
    if (!belt) return { x: 0, y: 0, z: 0 };
    const f = curveFrameAt(sampleCurve(beltCurve(piece, belt.fromPoint, belt.toPoint), 32), 0.5);
    return { x: f.p.x, y: y + places.beltTop + liftAtFraction(liftOf(places, game, belt.id), 0.5), z: f.p.z };
  }
  const c = piecePlacement(piece);
  return { x: c.x + (at.dx ?? 0), y: y + 2 + (at.dy ?? 0), z: c.z + (at.dz ?? 0) };
}

/** Buildings of a 3D look stand up: an example is framed with this much height over it (mm). */
const TALL_TOP = 26;

export function createPlayView(board: Board, lib: ModelLib, ratio: number): PlayView & { dispose(): void } {
  const { look: skin, stage } = board, { table, overlay } = board.live;
  const animator = new Animator(table.root, id => table.colorOf(id));
  animator.setPlaces(skin.places);
  // A belt being tried (PlayStep.belt), drawn as the game draws a route before it is confirmed.
  const previews = new PreviewLayer(lib, partsOf(lib, 'belt')[0]!.geometry);
  if (board.design) previews.setLook(skin, id => table.colorOf(id));
  overlay.root.add(previews.root);
  const heights: SideHeights = { stackTop: i => table.stackTopY(i), pile: w => table.deckHeight(w) };

  let look: PlayLook | null = null;
  let rig = new CameraRig();
  let az = 0;
  let alive = true;
  /** Something changed since the last frame that the scene must rebuild for. */
  let dirty = true;
  const plate = plates(board.design);

  function placeSide(): void {
    if (look) table.side = look.layout.side;
  }

  const view: PlayView = {
    get alive() { return alive && !board.lost; },
    ratio,
    use(next) {
      look = next;
      table.setColors(next.colors);
      rig = new CameraRig();
      rig.setSize(next.w, next.h);
      az = -next.layout.turn * Math.PI / 3;
      rig.turnTo(az, false);
      rig.frame(next.layout.bounds, false, skin.tall ? Math.max(TALL_TOP, next.layout.top) : next.layout.top, 1.04);
      animator.finish();
      table.fx = null;
      table.setGame(null, performance.now());
      previews.setRoute(null, '#2f6fd6');
      dirty = true;
    },
    show(game, o: PlayOverlay, now, settle = false) {
      animator.finish();
      table.fx = null;
      // A fresh start (no drop-in, no turning over) unless the caller wants pieces to settle.
      if (!settle) table.setGame(null, now);
      table.setGame(game, now);
      placeSide();
      overlay.setTargets(game, table.side, heights, o.glow ?? [], o.glowColor ?? '#e8b730');
      overlay.setGhost(o.ghost ?? null, game);
      previews.setRoute(o.route?.length ? o.route.map(r => ({ ...r, tier: 'own' as const })) : null, o.glowColor ?? '#2f6fd6');
      dirty = true;
    },
    animate(next, steps: readonly AnimStep[], scale, now) {
      const prev = table.game;
      const placed = steps.filter(s => s.kind === 'place').map(s => (s as { pieceId: string }).pieceId), settled = settledAt(next, placed, overlay.tried());
      overlay.setTargets(next, table.side, heights, [], '#e8b730');
      overlay.setGhost(null, next);
      previews.setRoute(null, '#2f6fd6');
      table.settle(settled);
      table.setGame(next, now);
      placeSide();
      table.clearAppear(placed);
      animator.start(prev, next, steps, scale, now, table.side);
      table.fx = animator.active ? animator : null;
      dirty = true;
    },
    draw(now, out) {
      if (!view.alive || !look) return false;
      const wasAnimating = animator.active;
      animator.update(now);
      table.fx = animator.active ? animator : null;
      const moving = table.animating || wasAnimating;
      if (table.setTried(overlay.tried())) dirty = true;
      // Laid out again when something moves, or a still was drawn with the look meanwhile.
      if (board.take(board.live) || moving || dirty) {
        table.rebuild(now, az);
        // Shapes let go of since the example was got ready.
        for (let i = 0; i < 4 && skin.waiting > 0 && board.design?.type === 'solid'; i++) { skin.work(60); table.rebuild(now, az); }
        dirty = false;
      }
      skin.setTime(PORTAL_STILL_TIME);
      previews.update(now, az, table);
      stage.fit(look.layout.bounds);
      try { board.film(rig.camera, look.w, look.h, out); } catch { /* the picture keeps its last frame */ }
      return table.animating || animator.active;
    },
    where(at, game) {
      if (!look) return null;
      let p: { x: number; y: number; z: number } | null;
      if ('kind' in at) p = targetAnchor(game, table.side, heights, at as Target, skin.places);
      else p = markAt(game, at, { places: skin.places, plate, az });
      if (!p) return null;
      const s = rig.project(p.x, p.y, p.z);
      return { x: s.x / look.w, y: s.y / look.h };
    },
    module(pieceId, game) {
      const piece = game.board.find(b => b.id === pieceId);
      if (!look || !piece) return null;
      const f = plate(skin.places.module(game, piece, 0, az, Math.max(1, piece.claims.length)));
      const at = (x: number, y: number, z: number): { x: number; y: number } => { const s = rig.project(x, y, z); return { x: s.x / look!.w, y: s.y / look!.h }; };
      // Across the picture and up it: the corners of the number's plate as it faces the viewer.
      const c = Math.cos(az), s = Math.sin(az), mid = at(f.x, f.y, f.z);
      const right = at(f.x + (c * f.w) / 2, f.y, f.z - (s * f.w) / 2), low = at(f.x + (s * f.d) / 2, f.y - f.h / 2, f.z + (c * f.d) / 2);
      return { ...mid, w: Math.abs(right.x - mid.x) * 2, h: Math.abs(low.y - mid.y) * 2, mm: (Math.abs(right.x - mid.x) * 2) / f.w };
    },
  };

  return Object.assign(view, {
    dispose(): void {
      alive = false;
      try {
        animator.dispose();
        previews.dispose();
      } catch { /* already gone */ }
    },
  });
}
