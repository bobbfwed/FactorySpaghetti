// The backdrop on the page (backdrop.ts): a fixed layer behind the screens holding the shared 3D
// table's canvas, a black layer for the fades and the shade that keeps the menu readable on a
// phone (none on a desktop, where the menu's glass column blurs the board behind it). The
// layer takes no input (CSS pointer-events none), so the camera cannot be moved there.
// While the board shows, <html> carries the class `bd-on` (backdrop.css: the menu's and the lobby's
// see-through look, fading in with the board); without it the menu looks exactly as it always did.
// It is set only once the board's first picture is on the screen (whenDrawn), after a few frames of
// `bd-warm` (the layer at 1 %), so the fade never shows an empty layer or skips ahead.
//
// Started after the menu's first paint, in idle time: the 3D code, the models and the reel (the
// bots) are loaded only then, as chunks of their own, all three side by side. Performance marks
// (bd:*, table:*) time the start-up steps for checks.

import './backdrop.css';
import { h } from '../dom';
import { borrowTable } from '../tableHost';
import { planTransition, isTableStep } from '../../table/transition';
import { moveFocus } from '../../table/focus';
import { deviceStorage, loadFeel, prefersReducedMotion } from '../game/feel';
import { isGuideOpen, onGuideOpen } from '../guide/open';
import { isIntroOpen, onIntroOpen } from '../intro/open';
import { movingPortals, onPortalMotionChange } from '../portalPref';
import { BackdropPlayer, type BackdropClock, type BackdropDeps, type BackdropTable, type BackdropView, type ReelApi } from './backdrop';
import type { Show, ShowPrep } from './reel';
import type { Table } from '../../table/types';

export interface Backdrop {
  /** The layer, to put behind the screens. */
  readonly el: HTMLElement;
  readonly player: BackdropPlayer;
  /** The screen shown now: the backdrop plays only behind the menu and the lobby. */
  setScreen(screen: string): void;
}

let instance: Backdrop | null = null;

/** A named moment of the backdrop's start (performance marks, read by the start-up checks). */
function mark(name: string): void {
  try { performance.mark(name); } catch { /* no performance marks here */ }
}

/** The page's backdrop, or null before mount.ts has made it (tests, other pages). */
export function pageBackdrop(): Backdrop | null {
  return instance;
}

const clock: BackdropClock = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (id) => { window.clearTimeout(id as number); },
  idle: (fn) => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback && w.cancelIdleCallback) {
      const id = w.requestIdleCallback(fn, { timeout: 120 });
      return () => w.cancelIdleCallback!(id);
    }
    const id = window.setTimeout(fn, 16);
    return () => window.clearTimeout(id);
  },
};

/**
 * `fn` once the table's next frame (the position or view just asked for) is on the screen: after the
 * frame is drawn, a GPU fence tells when the graphics card has finished it, shader compilation and
 * uploads included (on some devices that work comes well after the frame's own code returned, and a
 * fade started earlier shows an empty layer and then the board in one step); one more frame after
 * that, the picture is on the screen. Without a WebGL 2 context to ask, two frames after the draw.
 */
function whenDrawn(t: Table, stage: HTMLElement, fn: () => void): () => void {
  const root = document.documentElement;
  let done = false;
  let raf = 0;
  let gl: WebGL2RenderingContext | null = null;
  let fence: WebGLSync | null = null;
  const drop = (): void => {
    if (fence && gl) { try { gl.deleteSync(fence); } catch { /* the context is gone */ } }
    fence = null;
  };
  // Drawn: the layer is put on the screen almost invisibly (html.bd-warm, backdrop.css), so that the
  // browser's own first work on it (the blur behind the menu's glass, putting the canvas on the
  // screen) happens before the fade rather than during it: the fade starts once the frames come
  // steadily again (WARM_STEADY in a row no further apart than WARM_GAP_MS, WARM_MAX_FRAMES at most).
  const shown = (): void => {
    root.classList.add('bd-warm');
    let last = 0;
    let steady = 0;
    let frames = 0;
    const tick = (now: number): void => {
      raf = 0;
      if (done) return;
      frames++;
      steady = last && now - last <= WARM_GAP_MS ? steady + 1 : 0;
      last = now;
      if (steady >= WARM_STEADY || frames >= WARM_MAX_FRAMES) { done = true; fn(); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };
  const poll = (): void => {
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (done) return;
      let waiting = false;
      if (fence && gl) {
        try { waiting = gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED; } catch { waiting = false; }
      }
      if (waiting) { poll(); return; }
      drop();
      shown();
    });
  };
  const offFrame = t.onFrame(() => {
    offFrame();
    if (done) return;
    // The context the table draws with (asking a canvas again for the same kind returns it).
    try {
      gl = stage.querySelector('canvas')?.getContext('webgl2') ?? null;
      fence = gl?.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) ?? null;
      gl?.flush();
    } catch {
      gl = null;
      fence = null;
    }
    poll();
  });
  return () => {
    done = true;
    offFrame();
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    drop();
    root.classList.remove('bd-warm');
  };
}

/** The warm-up before the fade (whenDrawn): frames in a row... */
const WARM_STEADY = 2;
/** ... no further apart than this (ms)... */
const WARM_GAP_MS = 40;
/** ... or this many frames at most. */
const WARM_MAX_FRAMES = 12;

export function createBackdrop(): Backdrop {
  const stage = h('div', { class: 'bd-stage' });
  const black = h('div', { class: 'bd-black' });
  const el = h('div', { class: 'bd-layer', attrs: { 'aria-hidden': 'true' } }, stage, black, h('div', { class: 'bd-scrim' }));
  const root = document.documentElement;

  const view: BackdropView = {
    showBoard: (on, fadeMs) => {
      if (on) {
        mark('bd:on');
        // The board and the menu's see-through look fade in over this long (backdrop.css --bd-k).
        if (fadeMs !== undefined) root.style.setProperty('--bd-show', `${fadeMs}ms`);
      }
      root.classList.toggle('bd-on', on);
      // The warm-up before the fade (whenDrawn) is over either way.
      root.classList.remove('bd-warm');
    },
    black: (on) => { black.classList.toggle('on', on); },
    size: () => ({ w: stage.clientWidth || window.innerWidth, h: stage.clientHeight || window.innerHeight }),
  };
  const deps: BackdropDeps = {
    clock,
    view,
    borrow: (onLost) => {
      mark('bd:borrow');
      return borrowTable(stage, { label: '', onLost }).then((t): BackdropTable | null => {
        mark('bd:table');
        return t && { ...t, whenDrawn: (fn) => whenDrawn(t, stage, fn) };
      });
    },
    loadReel: () => {
      mark('bd:reel-load');
      return import('./reel').then((r): ReelApi => {
        mark('bd:reel');
        return {
          createSpecPicker: r.createSpecPicker,
          startShow: (seed): Show => { mark('bd:start-show'); return r.startShow(seed); },
          prepareShow: (spec): ShowPrep => {
            mark('bd:prep');
            const p = r.prepareShow(spec);
            return { step: (ms): Show | null => { const s = p.step(ms); if (s) mark('bd:prep-done'); return s; } };
          },
        };
      });
    },
    plan: (prev, next, events) => planTransition(prev, next, events).steps.filter(isTableStep),
    speed: () => loadFeel(deviceStorage(), prefersReducedMotion()).speed,
    portals: () => movingPortals(),
    reducedMotion: () => prefersReducedMotion(),
    focus: (prev, next, steps) => moveFocus(prev, next, steps),
    seed: (Date.now() ^ Math.round(performance.now() * 1000)) >>> 0,
  };
  const player = new BackdropPlayer(deps);
  // The fades take their times from the player's numbers (backdrop.ts BACKDROP); the board's fade in
  // is set on <html> each time it shows (view.showBoard), as the menu's look fades with it.
  el.style.setProperty('--bd-fade', `${player.cfg.fadeMs}ms`);
  root.style.setProperty('--bd-show', `${player.cfg.showMs}ms`);

  document.addEventListener('visibilitychange', () => player.setHidden(document.hidden));
  player.setHidden(document.hidden);
  const covered = (): void => player.setCovered(isGuideOpen() || isIntroOpen());
  onGuideOpen(covered);
  onIntroOpen(covered);
  covered();
  window.addEventListener('resize', () => player.resize());
  onPortalMotionChange(() => player.portalsChanged());

  // After the menu's first paint, when the page is idle.
  requestAnimationFrame(() => { window.setTimeout(() => { clock.idle(() => { mark('bd:start'); player.start(); }); }, 0); });

  const b: Backdrop = {
    el,
    player,
    setScreen: (screen) => { player.setActive(screen === 'menu' || screen === 'lobby'); },
  };
  instance = b;
  if (import.meta.env.DEV) {
    (window as unknown as { __backdrop?: unknown }).__backdrop = {
      player,
      /** Shorter clips for checks: the clip time and its hard limit (ms). */
      setClipMs: (ms: number, hard = ms * 1.7): void => { player.cfg.clipMs = ms; player.cfg.hardMs = hard; },
      /** Switch the "too slow" check off (a software-rendered browser in checks). */
      noSlowCheck: (): void => { player.cfg.slowFrameMs = Infinity; },
    };
  }
  return b;
}

/** A game screen opens: the board the menu showed, to clear away around Mine 1 (see BackdropPlayer.handOver). */
export function takeBackdrop(): ReturnType<BackdropPlayer['handOver']> {
  return instance?.player.handOver() ?? null;
}
