// The 3D table: draws any engine GameState as the physical game, read-only for now.
// Renders on demand: a frame is drawn only when something changed, while an animation runs, or
// while the user drags / zooms, and never more than about 60 times a second (frameCap.ts). The
// shadow map is redrawn only when something on the table moved or changed: a frame where only the
// camera moved (a drag, a pinch, a glide) reuses it, as the sun's view of the table is the same.
// The one exception to drawing on demand is the Teleporters' glowing portals (portal.ts): while at
// least one is on the board and the page is visible, they are redrawn a few times a second
// (PORTAL_FPS), without redrawing the shadow map, for a while after the last change or touch
// (portal.ts PORTAL_AWAKE_MS), then they slow to a stop until the next one; never when the player
// turned "Moving Teleporter portals" off (setPortalMotion) or, by default, with
// prefers-reduced-motion, nor while the game guide covers the table (setCovered). Tutorial mode's
// suggested line of belts (tipLine.ts) moves, and comes to rest, by the same slow redraw.

import * as THREE from 'three';
import type { GameState } from '../engine/state';
import { farDetail, loadModels, partsOf } from './models';
import type { ModelFetches } from './modelFiles';
import { CAMERA_DISTANCE, CameraRig, glideTime } from './camera';
import { TableScene } from './scene';
import { Animator, type PiecePose } from './animator';
import { Overlay } from './overlay';
import { PreviewLayer, placedBetween } from './preview';
import { settledAt } from './openEnds';
import { printedStage, type Stage } from './stage';
import { ThemeSwitch } from './themeSwitch';
import type { ThemedLook } from './themed';
import type { Portrait } from './themed/portrait';
import { ACROSS_FLATS, HEX_RADIUS, TILE_TOP, asideCandidates, axialToWorld, boardBounds, stackHeight, tableBounds, worldToAxial, type Bounds, type XZ } from './layout';
import type { AnimStep } from './transition';
import { FrameHold, frameAll, frameArea, framingTableOf, freshView, keepInView as keepAreaInView, shownGame, sideAnchor, turnPivot, turnRefitArea, type FramingTable, type ShownGame } from './framing';
import { seatAzimuth } from './seat';
import { BELT_PICK_Y, TELEPORTER_PICK_Y, boardCandidates, choose, pieceAt, rayBox, resolvePick, sideBoxes, snapToPoint, targetAnchor, targetKey, type SideHeights } from './pick';
import { PORTAL_STILL_TIME, portalAdvance, portalAwake, portalsRun } from './portal';
import { CanvasSize } from './canvasSize';
import { FrameCap } from './frameCap';
import { pileFadeAt, startPileFade, type PileFade } from './pileFade';
import { PLAYER_COLOR_IDS } from '../session/playerColors';
import { PLAYER_COLOR_HEX, type Ghost, type PlayerColor, type Table, type TableOptions, type TableRenderer, type TableStats, type Target } from './types';

const DEFAULT_COLORS: readonly PlayerColor[] = PLAYER_COLOR_IDS;
const TAP_SLOP_PX = 7;
/** Share of vertices kept in the far level of detail, per material (or model/material). */
const FAR_KEEP: Readonly<Record<string, number>> = { 'body': 0.3, 'mine-1/body': 0.35, 'belt/player': 0.35 };
/** Zoomed out past this many millimetres per CSS pixel (a tile under ~115 px wide), use far detail. */
const FAR_SCALE = 0.6;
/** How long one slice of building a theme's shapes takes (ms): with a frame to keep up, for a whole board at once, and ahead of need. */
const BUILD_MS = 8, BUILD_MANY_MS = 24, BUILD_IDLE_MS = 5;
/** How often the portals' swirl is redrawn while nothing else moves (frames a second). */
export const PORTAL_FPS = 15;
/** After the wheel last turned, the hovered target is picked again after this long (ms). */
const HOVER_WHEEL_REST_MS = 150;

/** A device whose main pointer is a finger (a phone or tablet). */
function touchDevice(): boolean {
  try { return window.matchMedia?.('(pointer: coarse)').matches ?? false; } catch { return false; }
}

/** A named moment of the table's start (performance marks, read by the start-up checks). */
function mark(name: string): void {
  try { performance.mark(name); } catch { /* no performance marks here */ }
}

/** `models`: the model files, already being fetched by the page (modelFiles.ts fetchModels, from the same `modelsBase`). */
export async function createTable(canvas: HTMLCanvasElement, opts?: TableOptions & { models?: ModelFetches }): Promise<Table> {
  const lib = await loadModels(opts?.modelsBase ?? './models', undefined, opts?.models);
  mark('table:models');
  // Zoomed out, a finished board (~97 tiles x 2,500 triangles + ~55 belts x 1,500) would exceed the
  // 300,000-triangle budget, so tile/mine bodies and belts switch to lighter copies.
  const farLib = await farDetail(lib, FAR_KEEP);
  mark('table:far');

  // A phone or tablet asks for its ordinary graphics mode, not its fastest: a board game drawn on
  // demand does not need it (battery, 2026-12-20); a computer keeps asking for its faster chip.
  const size = new CanvasSize(canvas, (w, h) => { renderer.setSize(w, h, false); });
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: touchDevice() ? 'default' : 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // The shadow map is redrawn with every frame except the portal-only ones (see draw).
  renderer.shadowMap.autoUpdate = false;

  // What the pieces stand in: light, table, background. A theme has its own (setTheme).
  const woodStage = printedStage();
  let stage: Stage = woodStage;
  function useStage(next: Stage): void {
    stage = next;
    renderer.toneMapping = next.toneMapping;
    renderer.toneMappingExposure = next.exposure;
  }
  useStage(woodStage);

  const rig = new CameraRig();
  const table = new TableScene(lib, farLib);
  stage.scene.add(table.root);
  const overlay = new Overlay(lib);
  stage.scene.add(overlay.root);
  const previews = new PreviewLayer(lib, partsOf(lib, 'belt')[0]!.geometry);
  stage.scene.add(previews.root);
  /** Set when the piles must be redrawn on the next frame (a preview picked up or put back a piece). */
  let pilesDirty = false;
  const animator = new Animator(table.root, (id) => table.colorOf(id));
  const animEndListeners = new Set<() => void>();

  let colors: readonly PlayerColor[] = DEFAULT_COLORS;
  table.setColors(colors.map(c => PLAYER_COLOR_HEX[c]));
  let game: GameState | null = null;
  let targets: readonly Target[] = [];
  let targetColor: PlayerColor = 'blue';
  let targetKeys = new Set<string>();
  /** Things that answer a tap without glowing (setTargets `quiet`). */
  let quietKeys = new Set<string>();
  /** Snapping to lit connection points (setTapSnap), or null. */
  let snap: { touchPx: number; mousePx: number } | null = null;
  let ghost: Ghost | null = null;
  let framedOnce = false;
  /** The game shown last (framing.ts freshView). */
  let lastShown: ShownGame | null = null;
  /** The table area the camera was last framed to (framing.ts). */
  let framedArea: Bounds | null = null;
  /** The player has dragged, pinched, scrolled, turned or tilted the view. */
  let touched = false;
  /** The player has panned or zoomed since the camera was last framed (turning by the button does not count). */
  let userMoved = false;
  /** A turn by the round button is under way: check the board is still in view when it ends. */
  let turnPending = false;
  /** The default view's azimuth (the player's side of the table). */
  let homeAz = 0;
  /**
   * The camera moves by itself (setAutoFrame). While off, framing asked for (a new game shown,
   * recenter, a turn to the home view) is only remembered, and done when it is switched on again.
   */
  const frameHold = new FrameHold();
  const pickers = new Set<(hit: Target | null, ev: { x: number; y: number }) => void>();
  const frameListeners = new Set<() => void>();
  let disposed = false;

  const heights: SideHeights = {
    stackTop: (i) => table.stackTopY(i),
    pile: (w) => table.deckHeight(w),
  };

  // ── Rendering on demand ──────────────────────────────────────────────────────────────────────
  let frameRequested = false;
  let lastAz = NaN;
  /** The camera was moving at the last frame (hover is picked again when it comes to rest). */
  let camWasMoving = false;
  let stats: TableStats = { calls: 0, triangles: 0, frameMs: 0, frames: 0 };

  /** The WebGL context is gone (Android may take it when the app goes to the background). */
  let contextLost = false;

  /** Something on the table changed since the last frame: redraw the shadow map too. */
  let shadowDirty = true;
  /** When the table last changed or the player last touched the page (performance.now() ms): the portals rest some time after. */
  let activeAt = performance.now();

  function invalidate(): void {
    shadowDirty = true;
    viewChanged();
  }

  /** Only the camera moved (a drag, a pinch, a glide): a new picture, with the shadow map as it is. */
  function viewChanged(): void {
    noteActive();
    requestFrame();
  }

  /** The frame limit (frameCap.ts): about 60 frames a second at most. */
  const cap = new FrameCap();
  /** The frame limit's wait before asking for the next animation frame. */
  let capTimer: number | undefined;

  function requestFrame(): void {
    if (frameRequested || disposed || contextLost) return;
    frameRequested = true;
    const wait = cap.wait(performance.now());
    if (wait <= 0) { requestAnimationFrame(frame); return; }
    capTimer = window.setTimeout(() => {
      capTimer = undefined;
      if (frameRequested && !disposed && !contextLost) requestAnimationFrame(frame);
    }, wait);
  }

  function stopCapTimer(): void {
    if (capTimer !== undefined) window.clearTimeout(capTimer);
    capTimer = undefined;
  }

  // ── The portals' swirl: a slow redraw while a Teleporter is on the board ──
  const reducedMotion = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  /** The player's "Moving Teleporter portals" setting (setPortalMotion); null: follow the device (still with reduced motion). */
  let portalMotion: boolean | null = null;
  const portalsSwirl = (): boolean => portalMotion ?? !reducedMotion?.matches;
  let portalTimer: number | undefined;
  /** When the last frame was drawn (performance.now() ms). */
  let lastFrameAt = 0;
  /** Something covers the whole table (the guide): the portals rest (setCovered). */
  let covered = false;
  /** The suggested line of belts stands still (setTipLine: animation off or reduced motion), and its own clock (seconds). */
  let tipStill = true;
  let tipTime = 0;
  /** The swirl's own clock (seconds) and when it was last moved on (performance.now() ms): it slows and rests when nothing happens. */
  let portalTime = (performance.now() / 1000) % 3600;
  let portalClockAt = performance.now();
  const portalsMove = (): boolean => portalsRun({
    portals: table.movingCount, visible: document.visibilityState === 'visible', swirl: portalsSwirl(), disposed, contextLost, covered,
    awake: portalAwake(performance.now() - activeAt),
  });
  /** The same for Tutorial mode's suggested line of belts (tipLine.ts): it moves, and rests, with the portals. */
  const tipMoves = (): boolean => portalsRun({
    portals: previews.tipShown ? 1 : 0, visible: document.visibilityState === 'visible', swirl: !tipStill, disposed, contextLost, covered,
    awake: portalAwake(performance.now() - activeAt),
  });
  const slowMoves = (): boolean => portalsMove() || tipMoves();
  /** Move the slow clocks on to `now` (portal.ts portalAdvance: slowing, then still, when nothing happens). */
  function advanceSlow(now: number): void {
    const s = portalAdvance(portalClockAt, now, activeAt) / 1000;
    if (portalsSwirl()) portalTime = (portalTime + s) % 3600;
    if (!tipStill) tipTime = (tipTime + s) % 3600;
    portalClockAt = now;
  }
  /** A change on the table or a touch: the portals turn again if they had come to rest. */
  function noteActive(): void {
    const now = performance.now();
    const resting = !portalAwake(now - activeAt);
    // The swirl's clock is moved on to now with the activity before (it may have been slowing or
    // at rest), so the new activity counts only from now.
    advanceSlow(now);
    activeAt = now;
    if (resting && slowMoves()) requestFrame();
  }
  /**
   * Ask for the next portal frame 1/PORTAL_FPS s after the last frame, if the portals are to move
   * at all (the frame itself then waits for the screen's next refresh, about half a refresh on average).
   */
  function schedulePortals(): void {
    if (portalTimer !== undefined || !slowMoves()) return;
    const wait = Math.max(0, 1000 / PORTAL_FPS - (performance.now() - lastFrameAt) - 8);
    portalTimer = window.setTimeout(() => {
      portalTimer = undefined;
      if (slowMoves()) requestFrame();
    }, wait);
  }
  function stopPortals(): void {
    if (portalTimer !== undefined) window.clearTimeout(portalTimer);
    portalTimer = undefined;
  }
  const onVisibility = (): void => { if (document.visibilityState === 'visible') invalidate(); else stopPortals(); };
  const onMotionPref = (): void => { invalidate(); };
  document.addEventListener('visibilitychange', onVisibility);
  reducedMotion?.addEventListener?.('change', onMotionPref);
  // Any touch, key or wheel on the page (the table's own canvas or the interface over it) counts
  // as the player looking: the portals turn again. So does a mouse moving (a phone has none).
  const onActivity = (e: Event): void => {
    if (e.type === 'pointermove' && (e as PointerEvent).pointerType === 'touch') return;
    noteActive();
  };
  const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;
  for (const type of ACTIVITY) window.addEventListener(type, onActivity, { capture: true, passive: true });

  /** What a drawn frame leaves to do: nothing, a camera still moving, or pieces still moving. */
  type After = 'rest' | 'view' | 'pieces';

  function draw(now: number): After {
    let camMoving = rig.update(now);
    if (!camMoving && turnPending) {
      turnPending = false;
      afterTurn();
      camMoving = rig.animating;
    }
    // A switch between near and far detail changes the pieces' shapes, and so their shadows.
    if (table.setFar(rig.scale > FAR_SCALE)) pilesDirty = true;
    table.look.setElevation?.(rig.elevation);
    const wasAnimating = animator.active;
    animator.update(now);
    table.fx = animator.active ? animator : null;
    const pilesMoving = stepPileFade(now);
    if (pilesMoving) pilesDirty = true;
    // Previews first: they tell the piles whether the drawn piece (or a waiting mine) is elsewhere.
    const hid = `${table.hidePileTop}|${table.hideMineId}`;
    previews.update(now, rig.azimuth, table);
    if (hid !== `${table.hidePileTop}|${table.hideMineId}`) pilesDirty = true;
    // The frame after a transition ends draws everything where the state says, once more.
    const settling = table.animating || wasAnimating;
    // Pieces only need rebuilding while they settle or while the view turns (modules face the viewer).
    const trying = table.setTried([...previews.tried(table), ...overlay.tried()]);
    if (settling || pilesDirty || rig.azimuth !== lastAz) {
      table.rebuild(now, rig.azimuth);
      lastAz = rig.azimuth;
      pilesDirty = false;
      shadowDirty = true;
    } else if (trying) {
      // A piece being tried (or no longer): what connects to nothing now is closed off, all else stays.
      table.placeBarriers(now);
      // Their shadows once the piece is where it goes.
      if (!previews.animating(now)) shadowDirty = true;
    }
    // A still swirl when portals are not to move (the setting, or reduced motion); otherwise it turns
    // with the clock, slowing to rest a while after the last change or touch (portal.ts).
    advanceSlow(performance.now());
    previews.setTipTime(tipTime);
    table.setPortalTime(portalsSwirl() ? portalTime : PORTAL_STILL_TIME);
    renderer.shadowMap.needsUpdate = shadowDirty;
    shadowDirty = false;
    const t0 = performance.now();
    renderer.render(stage.scene, rig.camera);
    stats = {
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      frameMs: performance.now() - t0,
      frames: stats.frames + 1,
    };
    if (stats.frames === 1) mark('table:first-frame');
    if (table.look.pending > 0) buildOn();
    for (const fn of [...frameListeners]) fn();
    if (wasAnimating && !animator.active) for (const fn of [...animEndListeners]) fn();
    // The camera came to rest (a turn, a re-centre): what is under a resting pointer may have changed.
    if (camWasMoving && !camMoving) scheduleHover();
    camWasMoving = camMoving;
    if (table.animating || previews.animating(now) || pilesMoving) return 'pieces';
    return camMoving ? 'view' : 'rest';
  }

  function frame(now: number): void {
    frameRequested = false;
    if (disposed || contextLost) return;
    lastFrameAt = performance.now();
    cap.frame(now);
    const after = draw(now);
    if (after === 'pieces') invalidate();
    else if (after === 'view') viewChanged();
    else schedulePortals();
  }

  // ── A theme's shapes, made in slices between the frames ──
  let buildTimer: number | undefined;
  /** Slices in a row that got nothing done (pictures still on their way, or not to be had now): the next ones come further apart. */
  let stuck = 0;
  /** Go on building what the look still lacks: what the table waits for first, the other level of detail when nothing moves. */
  function buildOn(): void {
    if (table.look.pending === 0) stuck = 0;
    if (buildTimer !== undefined || disposed || contextLost || table.look.pending === 0) return;
    const moving = table.animating || rig.animating || pointers.size > 0, urgent = table.look.waiting > 0;
    if (!urgent && document.visibilityState !== 'visible') return;
    buildTimer = window.setTimeout(() => {
      buildTimer = undefined;
      if (disposed || contextLost) return;
      // Many pieces at once (a game just opened): larger slices, so they are all there soon.
      const ms = urgent ? (table.look.waiting > 12 && !moving ? BUILD_MANY_MS : BUILD_MS) : BUILD_IDLE_MS;
      const before = table.look.pending, news = table.look.work(ms);
      stuck = news || table.look.pending < before ? 0 : stuck + 1;
      if (news) {
        pilesDirty = true;
        // A ghost made before its picture came is made again (previews see to it themselves).
        overlay.setGhost(ghost, game);
        invalidate();
      }
      buildOn();
    }, Math.max(stuck > 0 ? Math.min(500, 8 * 2 ** stuck) : 0, urgent ? 0 : moving ? 250 : 20));
  }

  // ── The look (setTheme) ──
  /** `losses`: how often the graphics context had been lost when its stage was made. */
  type Themed = { look: ThemedLook; stage: Stage; portrait: Portrait; losses: number };
  let losses = 0;
  let themed: Themed | null = null;
  const dropThemed = (t: Themed | null): void => { t?.portrait.dispose(); t?.look.dispose(); t?.stage.dispose(); };
  const pause = (ms: number): Promise<void> => new Promise(resolve => { window.setTimeout(resolve, ms); });
  const themes = new ThemeSwitch<Themed | null>({
    async prepare(id, alive): Promise<Themed | null> {
      const { loadLook } = await import('./themed');
      if (!alive()) return null;
      const lost = contextLost ? losses - 1 : losses;
      const made = await loadLook(id, renderer, table.printed, { shadowSize: touchDevice() ? 2048 : 4096, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()), cameraDistance: CAMERA_DISTANCE }, alive);
      if (!made) return null;
      const next: Themed = { ...made, losses: lost }, { look } = next;
      try {
        look.setFar(rig.scale > FAR_SCALE);
        look.dry = true;
        // Everything the table shows now, in slices; again when the state changed meanwhile.
        for (let round = 0; round < 20 && alive(); round++) {
          if (game) table.layOut(look, performance.now(), rig.azimuth); else look.warm();
          if (look.waiting === 0) break;
          while (look.waiting > 0 && alive()) {
            await pause(look.work(BUILD_MANY_MS) ? 0 : 10);
            // A picture that cannot be had (offline): the look the table has stays.
            if (look.trouble) throw look.trouble;
          }
        }
        look.dry = false;
        if (alive() && !contextLost) {
          // The shaders too, so that the first picture does not wait for them.
          next.stage.scene.add(look.root);
          const [tone, exposure] = [renderer.toneMapping, renderer.toneMappingExposure];
          renderer.toneMapping = next.stage.toneMapping;
          renderer.toneMappingExposure = next.stage.exposure;
          const ready = renderer.compileAsync(next.stage.scene, rig.camera);
          renderer.toneMapping = tone;
          renderer.toneMappingExposure = exposure;
          await Promise.race([ready, new Promise(resolve => { window.setTimeout(resolve, 3000); })]);
        }
      } catch (e) {
        dropThemed(next);
        throw e;
      }
      return next;
    },
    show(_id, next): void {
      const old = themed;
      themed = next;
      const look = next?.look ?? table.printed;
      // What the new stage keeps on the graphics chip was lost while it was being made ready.
      if (next && next.losses !== losses && !contextLost) next.stage.restored?.();
      useStage(next?.stage ?? woodStage);
      stage.scene.add(table.root, overlay.root, previews.root);
      table.setLook(look);
      animator.setPlaces(look.places);
      overlay.setLook(look, game, ghost);
      previews.setLook(look, id => table.colorOf(id));
      dropThemed(old);
      if (disposed) return;
      table.setFar(rig.scale > FAR_SCALE);
      table.rebuild(performance.now(), rig.azimuth);
      refreshTargets();
      fitShadow();
      invalidate();
    },
    drop: dropThemed,
    failed(id, error): void {
      // eslint-disable-next-line no-console
      console.warn(`The look "${id}" could not be loaded; the table keeps the one it has.`, error);
    },
  });

  /** The board and everything beside it (piles laid out round the scene's growing pile area). */
  function neededArea(): Bounds {
    return game ? tableBounds(game, table.portrait, table.anchor ?? undefined) : boardBounds([]);
  }

  function fitShadow(): void {
    stage.fit(neededArea());
  }

  // ── Input: drag to pan, wheel / pinch to zoom, tap to pick ───────────────────────────────────
  canvas.style.touchAction = 'none';
  const pointers = new Map<number, { x: number; y: number; sx: number; sy: number }>();
  let dragged = false;
  let pinch: { d: number; mx: number; my: number } | null = null;

  const local = (e: PointerEvent | WheelEvent): { x: number; y: number } => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function onDown(e: PointerEvent): void {
    canvas.setPointerCapture(e.pointerId);
    const p = local(e);
    pointers.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y });
    if (pointers.size === 1) dragged = false;
    if (pointers.size === 2) {
      dragged = true;
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), mx: (a!.x + b!.x) / 2, my: (a!.y + b!.y) / 2 };
    }
  }

  function onMove(e: PointerEvent): void {
    const cur = pointers.get(e.pointerId);
    if (!cur) return;
    const p = local(e);
    if (pointers.size === 1) {
      if (!dragged && Math.hypot(p.x - cur.sx, p.y - cur.sy) > TAP_SLOP_PX) dragged = true;
      if (dragged) { touched = true; userMoved = true; rig.panPixels(cur.x, cur.y, p.x, p.y); viewChanged(); }
      cur.x = p.x; cur.y = p.y;
      return;
    }
    cur.x = p.x; cur.y = p.y;
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const mx = (a!.x + b!.x) / 2, my = (a!.y + b!.y) / 2;
      touched = true;
      userMoved = true;
      rig.panPixels(pinch.mx, pinch.my, mx, my);
      if (pinch.d > 0 && d > 0) rig.zoomAt(mx, my, d / pinch.d);
      pinch = { d, mx, my };
      viewChanged();
    }
  }

  function onUp(e: PointerEvent): void {
    const cur = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!cur || e.type === 'pointercancel') return;
    if (pointers.size === 0 && !dragged) {
      const p = local(e);
      const hit = snapped(pickAt(p.x, p.y), p, e.pointerType === 'touch');
      for (const fn of [...pickers]) fn(hit, p);
    }
  }

  function onWheel(e: WheelEvent): void {
    e.preventDefault();
    const p = local(e);
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    touched = true;
    userMoved = true;
    rig.zoomAt(p.x, p.y, Math.exp(-dy * 0.0015));
    viewChanged();
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  // ── Hover (mouse and pen only): the lit target under the pointer, picked as a tap would be ──
  const hoverers = new Set<(hit: Target | null) => void>();
  /** Where a hovering pointer is (canvas CSS pixels), or null. */
  let hoverAt: { x: number; y: number } | null = null;
  let hoverKey = 'null';
  let hoverFrame = 0;
  function tellHover(hit: Target | null): void {
    const k = hit ? targetKey(hit) : 'null';
    if (k === hoverKey) return;
    hoverKey = k;
    for (const fn of [...hoverers]) fn(hit);
  }
  function hoverNone(): void {
    hoverAt = null;
    if (hoverFrame) { cancelAnimationFrame(hoverFrame); hoverFrame = 0; }
    tellHover(null);
  }
  function hoverPick(): void {
    hoverFrame = 0;
    if (disposed || !hoverAt || pointers.size > 0) return;
    const hit = snapped(pickAt(hoverAt.x, hoverAt.y), hoverAt, false);
    // Only what is lit counts: hovering never offers anything a tap would not.
    tellHover(hit && targetKeys.has(targetKey(hit)) ? hit : null);
  }
  /** At most one pick per frame, however fast the pointer moves. */
  function scheduleHover(): void {
    if (hoverFrame || hoverers.size === 0 || !hoverAt || disposed) return;
    hoverFrame = requestAnimationFrame(hoverPick);
  }
  function onHoverMove(e: PointerEvent): void {
    if (e.pointerType === 'touch') return;
    if (e.buttons !== 0 || pointers.size > 0) { hoverNone(); return; }
    hoverAt = local(e);
    scheduleHover();
  }
  const onHoverEnd = (): void => { hoverNone(); };
  /** A button released over the canvas (a tap, or the end of a drag): pick again where the pointer rests. */
  function onHoverUp(e: PointerEvent): void {
    if (e.pointerType === 'touch' || pointers.size > 0) return;
    hoverAt = local(e);
    scheduleHover();
  }
  /** Zooming: nothing while the wheel turns; picked again once it has rested a moment. */
  let wheelTimer: number | undefined;
  function onHoverWheel(e: WheelEvent): void {
    tellHover(null);
    hoverAt = local(e);
    if (wheelTimer !== undefined) window.clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => { wheelTimer = undefined; scheduleHover(); }, HOVER_WHEEL_REST_MS);
  }
  canvas.addEventListener('pointermove', onHoverMove);
  canvas.addEventListener('pointerleave', onHoverEnd);
  canvas.addEventListener('pointerdown', onHoverEnd);
  canvas.addEventListener('pointerup', onHoverUp);
  canvas.addEventListener('wheel', onHoverWheel, { passive: true });

  // Context loss: keep the page (prevent the default), stop drawing; once the browser gives the
  // context back, Three.js uploads everything again on the next draw, so rebuild and draw the
  // current state (the table only draws on demand and would otherwise stay blank).
  function onContextLost(e: Event): void {
    e.preventDefault();
    contextLost = true;
    losses++;
    frameRequested = false;
    stopCapTimer();
  }
  function onContextRestored(): void {
    contextLost = false;
    stage.restored?.();
    lastAz = NaN;
    table.rebuild(performance.now(), rig.azimuth);
    fitShadow();
    invalidate();
  }
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  function pickAt(px: number, py: number): Target | null {
    // Things standing beside the board first (they stand up off the table), then the board.
    const ray = rig.ray(px, py);
    const hits: { t: number; target: Target }[] = [];
    for (const box of sideBoxes(table.side, heights, game ?? { stacks: [] as unknown as GameState['stacks'] })) {
      const t = rayBox(ray.origin, ray.direction, box.min, box.max);
      if (t !== null) hits.push({ t, target: box.target });
    }
    return resolvePick(hits, () => {
      const hit = boardPick(px, py);
      // A building of a 3D theme stands up in front of what is behind it: a tap on its body means it,
      // but never when the tap is on something lit on the board's own plane.
      const body = table.look.bodyAt && !(hit && targetKeys.has(targetKey(hit))) ? table.look.bodyAt(ray.origin, ray.direction) : null;
      return body === null || (hit && 'pieceId' in hit && hit.pieceId === body) ? hit : { kind: 'piece', pieceId: body };
    }, targetKeys);
  }

  /** With snapping on (setTapSnap): a miss goes to the nearest lit connection point in reach on screen. */
  function snapped(hit: Target | null, at: { x: number; y: number }, touch: boolean): Target | null {
    if (!snap) return hit;
    const points: { target: Target; x: number; y: number }[] = [];
    for (const t of targets) {
      if (t.kind !== 'point') continue;
      const a = targetAnchor(game, table.side, heights, t, table.look.places);
      if (a) points.push({ target: t, ...rig.project(a.x, a.y, a.z) });
    }
    // The middle of the board space under the tap, when a piece is there.
    const g = rig.groundAt(at.x, at.y, TILE_TOP);
    const cell = g && game ? worldToAxial(g.x, g.z) : null;
    const mid = cell && game && pieceAt(game.board, cell.q, cell.r) ? axialToWorld(cell) : null;
    return snapToPoint(hit, targetKeys, points, at, touch ? snap.touchPx : snap.mousePx, mid ? rig.project(mid.x, TILE_TOP, mid.z) : null);
  }

  function boardPick(px: number, py: number): Target | null {
    const g = rig.groundAt(px, py, TILE_TOP);
    if (!g) return null;
    const places = table.look.places;
    const b = rig.groundAt(px, py, BELT_PICK_Y) ?? g;
    const t = rig.groundAt(px, py, TELEPORTER_PICK_Y) ?? g;
    // A Mine's meeple points are finger-sized on screen (pick.ts SLOT_PX).
    const screenDist = (wx: number, wz: number): number => { const s = rig.project(wx, TILE_TOP, wz); return Math.hypot(s.x - px, s.y - py); };
    return choose(boardCandidates(game ?? { board: [], belts: [] }, g.x, g.z, { x: b.x, z: b.z }, { x: t.x, z: t.z }, screenDist, rig.azimuth, places), targetKeys, quietKeys);
  }

  // ── Public interface ─────────────────────────────────────────────────────────────────────────
  function resize(): void {
    const { w, h } = size.fit();
    rig.setSize(w, h);
    const portrait = h > w * 1.15;
    if (portrait !== table.portrait) {
      table.portrait = portrait;
      table.updateSide();
      table.rebuild(performance.now(), rig.azimuth);
      refreshTargets();
      fitShadow();
    }
    invalidate();
  }

  function framingTable(): FramingTable {
    return framingTableOf(game, table.portrait, table.anchor);
  }

  function recenter(animate = true, durMs?: number): void {
    if (!frameHold.ask()) return;
    framedArea = frameAll(rig, framingTable(), animate, durMs);
    userMoved = false;
    invalidate();
  }

  /** Re-frame only when something that must be seen would be out of view (framing.ts). */
  function keepInView(): void {
    if (!game || frameHold.holding) return;
    const area = keepAreaInView(rig, framingTable(), framedArea);
    if (!area) return;
    framedArea = area;
    userMoved = false;
    invalidate();
  }

  /** A turn by the round button has ended: frame again if the board left the free area (framing.ts). */
  function afterTurn(): void {
    if (!game || frameHold.holding) return;
    const t = framingTable();
    const area = turnRefitArea({ framed: framedArea, needed: t.needed, userMoved, boardVisible: rig.boxVisible(t.board, TILE_TOP) });
    if (!area) return;
    frameArea(rig, t, area, true, true);
    framedArea = area;
  }

  function refreshTargets(): void {
    overlay.setTargets(game, table.side, heights, targets, PLAYER_COLOR_HEX[targetColor]);
  }

  resize();
  table.rebuild(performance.now(), rig.azimuth);
  recenter(false);

  function showGame(next: GameState | null, keepLayout = false): void {
    game = next;
    table.setGame(next, performance.now(), keepLayout);
    table.rebuild(performance.now(), rig.azimuth);
    overlay.updateDebug(game);
    refreshTargets();
    overlay.setGhost(ghost, game);
    fitShadow();
    // Frame the table the first time a game appears, and again for another game or a jump back
    // (framing.ts freshView; not for a Sink Hole); otherwise the camera moves only when asked
    // (recenter, keepInView).
    if (next && (!framedOnce || freshView(lastShown, next))) { recenter(framedOnce); framedOnce = true; }
    if (next) lastShown = shownGame(next);
    invalidate();
  }

  /**
   * The setup (setup.ts): the set-aside pile stands at the first of its spots that is in view
   * (layout.ts asideCandidates; a phone held upright may frame little more than the board), or,
   * when none is wholly in view, the one that reaches out of view least.
   */
  function asideSpot(next: GameState, steps: readonly AnimStep[]): { aside?: XZ } {
    const n = steps.filter(s => s.kind === 'setAside').length;
    if (n === 0) return {};
    const top = stackHeight(n) + TILE_TOP;
    let best: XZ | null = null, bestOut = Infinity;
    for (const p of asideCandidates(table.side, next.board)) {
      const out = rig.boxOutside({ minX: p.x - HEX_RADIUS, maxX: p.x + HEX_RADIUS, minZ: p.z - HEX_RADIUS, maxZ: p.z + HEX_RADIUS }, top);
      if (out === 0) return { aside: p };
      if (out < bestOut) { best = p; bestOut = out; }
    }
    return best ? { aside: best } : {};
  }

  function stopAnimation(): void {
    if (!animator.active) return;
    animator.finish();
    table.fx = null;
    for (const fn of [...animEndListeners]) fn();
  }

  /** The piles going away or growing in (animateTo opts.piles), or null. */
  let pileFade: PileFade | null = null;
  function setPileFade(opt: { dir: 'out' | 'in'; ms: number } | undefined, now: number): void {
    if (!opt) { pileFade = null; table.sideOut = 0; return; }
    pileFade = startPileFade(opt.dir, opt.ms, now);
    stepPileFade(now);
  }
  /** Advance the piles' fade; true while it goes on. */
  function stepPileFade(now: number): boolean {
    const f = pileFade;
    if (!f) return false;
    const at = pileFadeAt(f, now);
    table.sideOut = at.out;
    if (at.done) { pileFade = null; pilesDirty = true; return false; }
    return true;
  }

  // ── The studio (studio.ts) draws with this renderer too ──
  let soiled = false;
  const shared: TableRenderer = {
    renderer, lib, modelsBase: opts?.modelsBase ?? './models',
    lost: () => contextLost || disposed,
    losses: () => losses,
    theme: () => themes.shown,
    soil() { soiled = true; },
    clean() {
      if (!soiled) return;
      soiled = false;
      if (disposed || contextLost) return;
      // The studio may have needed a larger canvas than the page shows. Off the page (the text view)
      // there is nothing to draw: the next screen that borrows the table sizes it again.
      if (size.putAway()) return;
      resize();
      draw(performance.now());
    },
  };

  const api: Table = {
    setGame(next) {
      stopAnimation();
      setPileFade(undefined, performance.now());
      // Shown at once (animation off, a hidden tab, a resync, Skip): a piece placed in between
      // still takes over its preview, which neither stays nor flies back to the pile.
      previews.handOver(placedBetween(game, next), performance.now(), table);
      showGame(next);
    },
    animateTo(next, steps, scale = 1, opts) {
      stopAnimation();
      const prev = opts?.from ?? game;
      const now = performance.now();
      const placed = steps.filter(s => s.kind === 'place').map(s => (s as { pieceId: string }).pieceId);
      // A placed piece that a player was previewing replaces that preview (wherever it was drawn, even
      // on its way back to the pile) and starts from it, not from its pile (preview.ts handOver).
      const from = new Map<string, PiecePose>(), settled = settledAt(next, placed, [...previews.tried(table), ...overlay.tried()]);
      for (const [id, pose] of previews.handOver(placed, now, table)) from.set(id, { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw });
      for (const s of steps) if (s.kind === 'meeple') previews.consume({ kind: 'meeple', playerId: s.player });
      // Belts laid: they leave the other players' previewed routes (the real belts drop in instead).
      const laid = new Set(steps.filter(s => s.kind === 'belt').map(s => (s as { beltId: string }).beltId));
      previews.consumeBelts(next.belts.filter(b => laid.has(b.id)));
      setPileFade(opts?.piles, now);
      table.settle(settled);
      showGame(next, !!opts?.keepLayout);
      table.clearAppear(placed);
      animator.start(prev, next, steps, scale, now, table.side, from, { hold: !!opts?.hold, ...asideSpot(next, steps) });
      table.fx = animator.active ? animator : null;
      if (animator.active) table.rebuild(now, rig.azimuth);
      invalidate();
    },
    finishAnimation() {
      if (pileFade) { table.sideOut = pileFade.to; pileFade = null; pilesDirty = true; invalidate(); }
      if (!animator.active) return;
      stopAnimation();
      table.rebuild(performance.now(), rig.azimuth);
      invalidate();
    },
    isAnimating() { return animator.active; },
    onAnimationEnd(fn) {
      animEndListeners.add(fn);
      return () => { animEndListeners.delete(fn); };
    },
    share: () => shared,
    setTheme: (id) => themes.set(id),
    theme: () => themes.shown,
    pictureOf(piece, view) {
      return themed?.portrait.draw(piece, view, [table.root, overlay.root, previews.root], () => contextLost, rig.elevation) ?? Promise.resolve(null);
    },
    setPlayerColors(next) {
      colors = next.length > 0 ? next : DEFAULT_COLORS;
      table.setColors(colors.map(c => PLAYER_COLOR_HEX[c]));
      table.rebuild(performance.now(), rig.azimuth);
      invalidate();
    },
    setTargets(next, color, quiet) {
      targets = [...next];
      targetColor = color;
      targetKeys = new Set(targets.map(targetKey));
      quietKeys = new Set((quiet ?? []).map(targetKey));
      refreshTargets();
      invalidate();
      // What is lit changed under a hovering pointer: pick again.
      scheduleHover();
    },
    setTapSnap(opts) {
      snap = opts ? { ...opts } : null;
      scheduleHover();
    },
    setGhost(next) {
      ghost = next ? { ...next } : null;
      overlay.setGhost(ghost, game);
      invalidate();
    },
    setRoute(segments, color, faint) {
      previews.setRoute(segments, PLAYER_COLOR_HEX[color] ?? PLAYER_COLOR_HEX.blue, !!faint);
      invalidate();
    },
    setTipLine(segments, still) {
      previews.setTipLine(segments);
      tipStill = still;
      invalidate();
    },
    setRoutePreview(playerId, preview) {
      previews.setRoutePreview(playerId, preview, table.colorOf(playerId));
      invalidate();
    },
    setPreview(playerId, preview) {
      previews.setPreview(playerId, preview ? { ...preview } : null, performance.now(), table, (id) => table.colorOf(id));
      pilesDirty = true;
      invalidate();
    },
    onPick(fn) {
      pickers.add(fn);
      return () => { pickers.delete(fn); };
    },
    onHover(fn) {
      hoverers.add(fn);
      return () => { hoverers.delete(fn); };
    },
    screenPosition(of) {
      const a = targetAnchor(game, table.side, heights, of, table.look.places);
      if (!a) return null;
      return rig.project(a.x, a.y, a.z);
    },
    rotateBy(steps) {
      if (steps === 0) return;
      touched = true;
      // Turn about the framed content (or, after a pan or zoom, the middle of the free area), so
      // it stays where it is on the screen; when the turn ends, the board is checked (afterTurn).
      rig.rotateBy(steps, turnPivot(framedArea, userMoved));
      turnPending = true;
      invalidate();
    },
    recenter() { recenter(true); },
    keepInView,
    pinView(opts) {
      const at = 'kind' in opts.at ? targetAnchor(game, table.side, heights, opts.at, table.look.places) : opts.at;
      // No size given: the view keeps its scale (the edge hints' glide, edgeHints.ts).
      const scale = opts.pxPerSpace === undefined ? rig.scale : ACROSS_FLATS / opts.pxPerSpace;
      if (!at || !(scale > 0)) return false;
      rig.pin(at, opts.screen, scale, opts.glideMs ?? 0);
      invalidate();
      return true;
    },
    followView(opts) {
      if (!opts) { rig.follow(null); return true; }
      const at = 'kind' in opts.at ? targetAnchor(game, table.side, heights, opts.at, table.look.places) : opts.at;
      if (!at) return false;
      rig.follow({ world: at, screen: opts.screen, smoothMs: opts.smoothMs, maxSpeedPx: opts.maxSpeedPx, deadPx: opts.deadPx });
      invalidate();
      return true;
    },
    frameGame(next, opts) {
      // The view `next` gets when shown afresh: from the player's side, framed round it and its piles
      // laid out afresh (as recenter frames it), whatever the table shows now.
      const t = framingTableOf(next, table.portrait, sideAnchor(null, boardBounds(next.board)));
      // How far the view travels on the screen decides the time: Mine 1's way from here to there,
      // against the screen's diagonal.
      const ms = glideTime(rig, (probe) => {
        if (!touched) probe.turnTo(homeAz, false);
        frameAll(probe, t, false);
      }, opts.minMs, opts.maxMs);
      const animate = ms > 0;
      rig.follow(null);
      if (!touched && Math.abs(rig.targetAzimuth - homeAz) > 1e-9) rig.turnTo(homeAz, animate, ms);
      framedArea = frameAll(rig, t, animate, ms);
      framedOnce = true;
      userMoved = false;
      invalidate();
      return ms;
    },
    setAutoFrame(on, opts) {
      if (!on) { frameHold.hold(); return; }
      const ms = Math.max(0, opts?.glideMs ?? 0);
      // What was asked for meanwhile: the turn to the player's side, and the framing of the game.
      const todo = frameHold.release({ hasGame: !!game, touched, azimuth: rig.targetAzimuth, homeAz });
      if (todo.turn) rig.turnTo(homeAz, ms > 0, ms);
      if (todo.frame) { framedOnce = true; recenter(ms > 0, ms); }
      invalidate();
    },
    reset(keepPicture) {
      stopAnimation();
      rig.follow(null);
      setPileFade(undefined, performance.now());
      targets = [];
      targetKeys = new Set();
      quietKeys = new Set();
      snap = null;
      ghost = null;
      previews.clear();
      pilesDirty = true;
      overlay.debug = false;
      hoverNone();
      pointers.clear();
      pinch = null;
      dragged = false;
      touched = false;
      userMoved = false;
      turnPending = false;
      covered = false;
      portalMotion = null;
      rig.setInsets({ top: 0, right: 0, bottom: 0, left: 0 });
      if (keepPicture) {
        // The picture and the camera stay; the player's side is wherever the camera looks from now.
        homeAz = rig.targetAzimuth;
      } else {
        frameHold.clear();
        colors = DEFAULT_COLORS;
        table.setColors(colors.map(c => PLAYER_COLOR_HEX[c]));
        game = null;
        table.setGame(null, performance.now());
        lastShown = null;
        framedOnce = false;
        framedArea = null;
        homeAz = 0;
        rig.resetAngles();
        fitShadow();
      }
      table.rebuild(performance.now(), rig.azimuth);
      overlay.updateDebug(game);
      refreshTargets();
      overlay.setGhost(null, game);
      if (!keepPicture) recenter(false);
      invalidate();
    },
    setHomeView(seat, seatCount) {
      const az = seat === null ? 0 : seatAzimuth(seat, seatCount);
      if (Math.abs(az - homeAz) < 1e-9) return;
      homeAz = az;
      // Never turn the view away from where the player has put it. While the camera is held
      // (setAutoFrame), the turn waits until it is let go.
      if (touched || frameHold.holding) return;
      rig.turnTo(az, framedOnce);
      if (framedOnce) recenter(true);
      invalidate();
    },
    setTopDown(on) {
      touched = true;
      rig.setTopDown(on);
      invalidate();
    },
    azimuth: () => rig.azimuth,
    resize,
    setViewport(insets, opts) {
      const minTile = opts?.minTilePx;
      // ACROSS_FLATS millimetres must span at least minTile CSS pixels.
      rig.setInsets(insets, minTile && minTile > 0 ? ACROSS_FLATS / minTile : undefined);
    },
    onFrame(fn) {
      frameListeners.add(fn);
      return () => { frameListeners.delete(fn); };
    },
    dispose() {
      disposed = true;
      stopPortals();
      stopCapTimer();
      for (const type of ACTIVITY) window.removeEventListener(type, onActivity, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
      reducedMotion?.removeEventListener?.('change', onMotionPref);
      frameListeners.clear();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointermove', onHoverMove);
      canvas.removeEventListener('pointerleave', onHoverEnd);
      canvas.removeEventListener('pointerdown', onHoverEnd);
      canvas.removeEventListener('pointerup', onHoverUp);
      canvas.removeEventListener('wheel', onHoverWheel);
      if (hoverFrame) cancelAnimationFrame(hoverFrame);
      if (wheelTimer !== undefined) window.clearTimeout(wheelTimer);
      hoverers.clear();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      pickers.clear();
      animEndListeners.clear();
      animator.dispose();
      themes.dispose();
      if (buildTimer !== undefined) window.clearTimeout(buildTimer);
      previews.dispose();
      themed?.portrait.dispose();
      table.dispose();
      themed?.stage.dispose();
      themed = null;
      overlay.dispose();
      woodStage.dispose();
      for (const parts of farLib.values()) for (const p of parts) p.geometry.dispose();
      for (const parts of lib.values()) for (const p of parts) { p.geometry.dispose(); p.mat.dispose(); }
      renderer.dispose();
      // Give the WebGL context back now: browsers allow only a few at once, and a player may leave
      // and open games many times in one visit.
      renderer.forceContextLoss();
    },
    setDebugPoints(on) {
      overlay.debug = on;
      overlay.updateDebug(game);
      invalidate();
    },
    stats() { return stats; },
    look: () => table.look,
    setPortalMotion(on) {
      portalMotion = on;
      if (!slowMoves()) stopPortals();
      invalidate();
    },
    setCovered(on) {
      if (on === covered) return;
      covered = on;
      // Covered: the slow portal redraw stops; uncovered: one frame, and it carries on from there.
      if (on) stopPortals(); else invalidate();
    },
    renderNow() {
      if (contextLost) return;
      frameRequested = false;
      shadowDirty = true;
      draw(performance.now());
      // Same frame again without redrawing the shadow map: the visible pass on its own.
      renderer.shadowMap.needsUpdate = false;
      renderer.render(stage.scene, rig.camera);
      stats = { ...stats, mainCalls: renderer.info.render.calls, mainTriangles: renderer.info.render.triangles };
    },
  };
  return api;
}
