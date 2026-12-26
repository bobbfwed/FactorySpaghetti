// One 3D table for the whole page. The start menu's backdrop, the game screen and the replay viewer
// borrow it in turn instead of each making (and throwing away) its own WebGL context: the models
// stay loaded, and the start menu's Mine can stay on screen while a game takes over.
//
// Borrowing moves the table's canvas into the borrower's element and hands out a lease: a Table
// whose calls reach the shared table while the lease lasts. A later borrower ends the lease (its
// onLost is called, its listeners are removed, its calls do nothing from then on). Disposing the
// lease gives the table back: it is emptied (Table.reset) and waits for the next borrower. The
// shared table itself is never disposed while the page lives. The 3D code is loaded on the first
// borrow (dynamic import), so nothing here weighs on the start menu's first paint; the model files
// are fetched at the same moment, beside the code rather than after it.

import type { Table, TableRenderer } from '../table/types';
import { fetchModels } from '../table/modelFiles';

/** The folder of the piece models, relative to the page (the table's default). */
const MODELS_BASE = './models';

/** A named moment of the table's start (performance marks, read by the start-up checks). */
function mark(name: string): void {
  try { performance.mark(name); } catch { /* no performance marks here */ }
}

export interface BorrowOptions {
  /** The canvas's accessible name while this screen has it. */
  label: string;
  /**
   * Keep the picture and the camera the screen before left (a hand-over): the camera stays held
   * (Table.setAutoFrame off) until the borrower lets it go. Otherwise the table starts empty, as new.
   */
  keep?: boolean;
  /** Another screen took the table. */
  onLost?: () => void;
}

let canvas: HTMLCanvasElement | null = null;
let loading: Promise<Table> | null = null;
let current: Lease | null = null;
/** Each borrow's number: a borrow overtaken by a later one while the table loaded gets nothing. */
let ticket = 0;

let webgl = false;

/**
 * Whether the browser gives a WebGL 2 context (what the 3D library needs), tried on a canvas of its
 * own and given back at once: without it the 3D code is not even loaded (and logs no error). Asked
 * again on the next borrow until it once succeeds.
 */
function webglAvailable(): boolean {
  if (!webgl) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      webgl = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      webgl = false;
    }
  }
  return webgl;
}

function load(): Promise<Table> {
  if (!loading) {
    mark('table:probe');
    if (!webglAvailable()) return Promise.reject(new Error('This browser or device does not offer WebGL 2.'));
    mark('table:probed');
    const c = document.createElement('canvas');
    c.className = 'shared-table';
    canvas = c;
    // The model files and the 3D code are fetched side by side: the models do not wait for the code.
    const models = fetchModels(MODELS_BASE);
    loading = import('../table').then(m => m.createTable(c, { modelsBase: MODELS_BASE, models })).then(t => (ready = t)).catch((err: unknown) => {
      // Another try (a later borrow) starts over with a new canvas.
      loading = null;
      canvas = null;
      throw err;
    });
  }
  return loading;
}

/** Start loading the table without borrowing it (idle time on the start menu). */
export function preloadTable(): Promise<Table> {
  return load();
}

/**
 * Borrow the page's table: its canvas moves into `container` (to fill it) and the lease is
 * returned once the table is ready; null when a later borrow came first meanwhile. Rejects when the
 * table cannot be made (no WebGL, the models did not load); a later borrow tries again.
 */
export async function borrowTable(container: HTMLElement, opts: BorrowOptions): Promise<Table | null> {
  const mine = ++ticket;
  const t = await load();
  if (mine !== ticket || !canvas) return null;
  current?.revoke();
  canvas.setAttribute('aria-label', opts.label);
  if (canvas.parentElement !== container) container.append(canvas);
  t.reset(!!opts.keep);
  if (opts.keep) t.setAutoFrame(false);
  t.resize();
  const lease = new Lease(t, opts.onLost);
  current = lease;
  return lease.api;
}

/** The page's table once it is there, for `uncoverTable`. */
let ready: Table | null = null;

/**
 * The table's renderer, for the pictures of the guide and the introduction (table/studio.ts); null
 * where 3D cannot be drawn. The table is loaded for it when no screen has asked for it yet.
 */
export function tableStudio(): Promise<TableRenderer | null> {
  return load().then(t => t.share?.() ?? null, () => null);
}

/** What covered the table (the guide, the introduction) goes: the board's own picture is back before the page is painted. */
export function uncoverTable(): void {
  ready?.share?.().clean();
}

/** Whether a screen has the table now (for checks). */
export function tableBorrowed(): boolean {
  return current !== null;
}

class Lease {
  private active = true;
  private readonly offs = new Set<() => void>();
  readonly api: Table;

  constructor(private readonly t: Table, private readonly onLost?: () => void) {
    const live = (): boolean => this.active;
    const sub = <F>(add: (fn: F) => () => void, fn: F): (() => void) => {
      if (!this.active) return () => undefined;
      const off = add(fn);
      const wrapped = (): void => { off(); this.offs.delete(wrapped); };
      this.offs.add(wrapped);
      return wrapped;
    };
    const api: Table = {
      setGame: (g) => { if (live()) t.setGame(g); },
      animateTo: (g, steps, scale, o) => { if (live()) t.animateTo(g, steps, scale, o); },
      finishAnimation: () => { if (live()) t.finishAnimation(); },
      isAnimating: () => live() && t.isAnimating(),
      onAnimationEnd: (fn) => sub(f => t.onAnimationEnd(f), fn),
      // Always settles, also when another screen takes the table meanwhile (Table.setTheme never rejects).
      setTheme: (id) => (live() ? t.setTheme?.(id) ?? Promise.resolve(false) : Promise.resolve(false)),
      theme: () => t.theme?.() ?? 'printed',
      pictureOf: (piece, view) => (live() ? t.pictureOf?.(piece, view) ?? Promise.resolve(null) : Promise.resolve(null)),
      setPlayerColors: (c) => { if (live()) t.setPlayerColors(c); },
      setTargets: (ts, color, quiet) => { if (live()) t.setTargets(ts, color, quiet); },
      setTapSnap: (o) => { if (live()) t.setTapSnap(o); },
      setGhost: (g) => { if (live()) t.setGhost(g); },
      setRoute: (s, color, faint) => { if (live()) t.setRoute(s, color, faint); },
      setTipLine: (s, still) => { if (live()) t.setTipLine(s, still); },
      setRoutePreview: (id, p) => { if (live()) t.setRoutePreview(id, p); },
      setPreview: (id, p) => { if (live()) t.setPreview(id, p); },
      onPick: (fn) => sub(f => t.onPick(f), fn),
      onHover: (fn) => sub(f => t.onHover(f), fn),
      screenPosition: (of) => (live() ? t.screenPosition(of) : null),
      rotateBy: (n) => { if (live()) t.rotateBy(n); },
      recenter: () => { if (live()) t.recenter(); },
      keepInView: () => { if (live()) t.keepInView(); },
      setHomeView: (seat, n) => { if (live()) t.setHomeView(seat, n); },
      setTopDown: (on) => { if (live()) t.setTopDown(on); },
      pinView: (o) => live() && t.pinView(o),
      setAutoFrame: (on, o) => { if (live()) t.setAutoFrame(on, o); },
      followView: (o) => live() && t.followView(o),
      frameGame: (g, o) => (live() ? t.frameGame(g, o) : 0),
      reset: (keep) => { if (live()) t.reset(keep); },
      azimuth: () => t.azimuth?.() ?? 0,
      resize: () => { if (live()) t.resize(); },
      dispose: () => { this.release(); },
      setViewport: (ins, o) => { if (live()) t.setViewport(ins, o); },
      onFrame: (fn) => sub(f => t.onFrame(f), fn),
      setPortalMotion: (on) => { if (live()) t.setPortalMotion(on); },
      setCovered: (on) => { if (live()) t.setCovered(on); },
      setDebugPoints: (on) => { if (live()) t.setDebugPoints(on); },
      stats: () => t.stats(),
      look: () => t.look?.() ?? { pending: 0, waiting: 0 },
      renderNow: () => { if (live()) t.renderNow(); },
    };
    this.api = api;
  }

  private end(): void {
    this.active = false;
    for (const off of [...this.offs]) off();
    this.offs.clear();
    if (current === this) current = null;
  }

  /** Another screen takes the table. */
  revoke(): void {
    if (!this.active) return;
    this.end();
    this.onLost?.();
  }

  /** The borrower is done: the table is emptied and waits for the next one. */
  release(): void {
    if (!this.active) return;
    this.end();
    this.t.reset(false);
    canvas?.remove();
  }
}
