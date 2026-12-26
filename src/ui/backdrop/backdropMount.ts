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
import { showTheme, warmTheme } from '../tableTheme';
import type { ThemeId } from '../../themes';
import { NEW_GAME_THEME } from '../../themes';
import { planTransition, isTableStep } from '../../table/transition';
import { moveFocus } from '../../table/focus';
import { deviceStorage, loadFeel, prefersReducedMotion } from '../game/feel';
import { isGuideOpen, onGuideOpen } from '../guide/open';
import { isIntroOpen, onIntroOpen } from '../intro/open';
import { movingPortals, onPortalMotionChange } from '../portalPref';
import { BackdropPlayer, type BackdropClock, type BackdropDeps, type BackdropTable, type BackdropView, type ReelApi } from './backdrop';
import { Dissolve } from './dissolve';
import type { Show, ShowPrep } from './reel';
import { showBoardClasses, whenDrawn, type DrawnPage } from './drawn';

export interface Backdrop {
  /** The layer, to put behind the screens. */
  readonly el: HTMLElement;
  readonly player: BackdropPlayer;
  /** The screen shown now: the backdrop plays only behind the menu and the lobby. */
  setScreen(screen: string): void;
  /** The look chosen in the lobby or the solo set-up, or null: the looks in turn. Told before setScreen. */
  setLook(id: ThemeId | null): void;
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

export function createBackdrop(): Backdrop {
  const stage = h('div', { class: 'bd-stage' });
  // The picture of the look before, while it fades (dissolve.ts).
  const old = h('canvas', { class: 'bd-old', attrs: { width: '1', height: '1' } });
  const black = h('div', { class: 'bd-black' });
  const el = h('div', { class: 'bd-layer', attrs: { 'aria-hidden': 'true' } }, stage, old, black, h('div', { class: 'bd-scrim' }));
  const root = document.documentElement;
  const drawnPage: DrawnPage = {
    raf: (fn) => requestAnimationFrame(fn),
    cancelRaf: (id) => cancelAnimationFrame(id),
    classes: root.classList,
    // The context the table draws with (asking a canvas again for the same kind returns it).
    gl: () => stage.querySelector('canvas')?.getContext('webgl2') ?? null,
  };

  const view: BackdropView = {
    showBoard: (on, fadeMs) => {
      if (on) {
        mark('bd:on');
        // The board and the menu's see-through look fade in over this long (backdrop.css).
        if (fadeMs !== undefined) root.style.setProperty('--bd-show', `${fadeMs}ms`);
      }
      // From the warm-up's look (drawn.ts); reading a size makes the browser work the style out.
      showBoardClasses(root.classList, on, () => { void document.body.offsetWidth; });
    },
    black: (on) => { black.classList.toggle('on', on); },
    size: () => ({ w: stage.clientWidth || window.innerWidth, h: stage.clientHeight || window.innerHeight }),
  };
  const deps: BackdropDeps = {
    clock,
    view,
    borrow: (onLost) => {
      mark('bd:borrow');
      // Its code comes beside the table's, not after it.
      warmTheme(NEW_GAME_THEME);
      return borrowTable(stage, { label: '', onLost }).then((t): BackdropTable | null => {
        mark('bd:table');
        if (!t) return null;
        const d = new Dissolve({
          show: (id): Promise<boolean> => showTheme(t, id),
          onFrame: (fn): (() => void) => t.onFrame(fn),
          renderNow: (): void => t.renderNow(),
          whenDrawn: (fn): (() => void) => whenDrawn((f) => t.onFrame(f), drawnPage, fn, false),
          picture: oldPicture(old, () => stage.querySelector('canvas')),
        });
        return {
          ...t,
          whenDrawn: (fn) => whenDrawn((f) => t.onFrame(f), drawnPage, fn),
          changeLook: (id, fadeMs) => d.change(id, fadeMs),
          lookFading: () => d.fading,
          dropPicture: () => d.drop(),
          dispose: (): void => { d.stop(); t.dispose(); },
        };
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
    warmLook: (id) => warmTheme(id),
    saveData: () => (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true,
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
    setLook: (id) => { player.setLook(id); },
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

/** The copy of the table's picture that fades away over a new look (dissolve.ts). */
function oldPicture(el: HTMLCanvasElement, table: () => HTMLCanvasElement | null): ConstructorParameters<typeof Dissolve>[0]['picture'] {
  let ctx: CanvasRenderingContext2D | null = null;
  return {
    copy: (): void => {
      const from = table();
      if (!from || from.width === 0) return;
      if (el.width !== from.width || el.height !== from.height) { el.width = from.width; el.height = from.height; }
      ctx ??= el.getContext('2d', { alpha: false });
      try { ctx?.drawImage(from, 0, 0); } catch { /* the graphics context is lost: no picture, no fade */ }
    },
    cover: (): void => { if (el.width > 1) { el.style.transition = 'none'; el.style.opacity = '1'; } },
    fade: (ms, done): (() => void) => {
      el.style.transition = `opacity ${ms}ms ease-in-out`;
      el.style.opacity = '0';
      const id = window.setTimeout(done, ms + 50);
      return () => window.clearTimeout(id);
    },
    drop: (): void => { el.style.transition = 'none'; el.style.opacity = '0'; if (el.width > 1) { el.width = 1; el.height = 1; } },
  };
}

/** A game screen opens: the board the menu showed, to clear away around Mine 1 (see BackdropPlayer.handOver). */
export function takeBackdrop(): ReturnType<BackdropPlayer['handOver']> {
  return instance?.player.handOver() ?? null;
}
