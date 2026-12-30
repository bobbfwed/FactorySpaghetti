// Opening the introduction for new players. This small module is all the menu, the lobby, the
// guide and (later) the game screens import; the introduction itself (its scenes, the player and
// its styles) is a separate chunk, loaded the first time it is opened. Like every built file, that
// chunk is stored by the service worker for offline play (src/app/precache.ts lists every file).

export type IntroCloseHow = 'finished' | 'skipped';

/** What the overlay opened at a game start shows about the room's wait (gameStart.ts). */
export interface IntroGameStatus {
  /** The wait has ended (the host started without waiting): closing sends nothing. */
  readonly started: boolean;
  /** The others still watching. */
  readonly waitingFor: readonly string[];
  /** This player is the host and the game still waits: offer "Start without waiting". */
  readonly canStartNow: boolean;
}

export interface IntroOptions {
  /** Opened by itself at the start of a game: the last button reads "Start playing". */
  readonly atGameStart?: boolean;
  /** Called once when the player finishes or skips it (not when closeIntro() closes it). */
  readonly onClose?: (how: IntroCloseHow) => void;
  /** Open at this step (0-based; for the development page and scripted checks). */
  readonly step?: number;
  /** At a game start: the room's wait, read again on every refreshIntro(). */
  readonly status?: () => IntroGameStatus;
  /** At a game start, for the host: "Start without waiting" was pressed (ask, then start). */
  readonly onStartNow?: () => void;
  /** It could not be opened (the chunk did not load, or building it failed). */
  readonly onFailed?: (err: unknown) => void;
  /**
   * The number of players of the game it is opened in, for the pages that depend on it (winning.ts);
   * null: no game (the start menu, a lobby). Missing: the game on screen now, if any (setIntroPlayers).
   */
  readonly players?: number | null;
}

/** The number of players of the game on screen now, or null (set by gameStart.ts from the app). */
let playersNow: () => number | null = () => null;

/** The number of players of the game on screen now, or null (for the tests and checks). */
export function introPlayersNow(): number | null {
  try { return playersNow(); } catch { return null; }
}

/** Tell the introduction where to read the number of players of the game on screen. */
export function setIntroPlayers(fn: () => number | null): void {
  playersNow = fn;
}

let host: HTMLElement | null = null;
let introOpen = false;
const watchers = new Set<(open: boolean) => void>();
/** closeIntro() arrived while the chunk was still loading: do not show it. */
let cancelled = false;

/** Whether the introduction is open (it covers the whole screen). */
export function isIntroOpen(): boolean {
  return introOpen;
}

/** Be told when the introduction opens or closes. Returns the way to stop. */
export function onIntroOpen(fn: (open: boolean) => void): () => void {
  watchers.add(fn);
  return () => { watchers.delete(fn); };
}

/** The viewer says it opened or closed. */
export function setIntroOpen(open: boolean): void {
  if (open === introOpen) return;
  introOpen = open;
  for (const fn of [...watchers]) {
    try { fn(open); } catch { /* one watcher never stops another */ }
  }
}

// ── Autoplay ────────────────────────────────────────────────────────────────────────────────────
// While the introduction plays itself nobody touches the screen: the app keeps it on (app/main.ts).

let autoplaying = false;
const autoplayWatchers = new Set<() => void>();

/** Whether the introduction is open and going from page to page by itself. */
export function isIntroAutoplaying(): boolean {
  return autoplaying;
}

/** Be told when Autoplay starts or stops. Returns the way to stop. */
export function onIntroAutoplay(fn: () => void): () => void {
  autoplayWatchers.add(fn);
  return () => { autoplayWatchers.delete(fn); };
}

/** The viewer says Autoplay started or stopped. */
export function setIntroAutoplaying(on: boolean): void {
  if (on === autoplaying) return;
  autoplaying = on;
  for (const fn of [...autoplayWatchers]) {
    try { fn(); } catch { /* one watcher never stops another */ }
  }
}

/** Where the overlay goes (mount.ts gives it its own element beside the screens and the guide). */
export function setIntroHost(el: HTMLElement): void {
  host = el;
}

/** The introduction's chunk is being loaded for an open that has not been cancelled. */
let loading = false;

/** Whether an open is on its way (the chunk is loading). */
export function isIntroLoading(): boolean {
  return loading;
}

/**
 * Open the introduction on this device (nothing is sent to anyone), or bring it up if it is open.
 * When it cannot be opened (the chunk fails to load, for example after a new version was deployed
 * while this page stayed open, or building it throws), `onFailed` is called.
 */
export function openIntro(opts: IntroOptions = {}): void {
  cancelled = false;
  loading = true;
  const fail = (err: unknown): void => {
    loading = false;
    // eslint-disable-next-line no-console
    console.warn('The introduction could not be opened', err);
    try { opts.onFailed?.(err); } catch { /* the caller's problem */ }
    for (const fn of [...watchers]) { try { fn(introOpen); } catch { /* ignore */ } }
  };
  void import('./viewer')
    .then(m => {
      if (cancelled) { loading = false; return; }
      // The version for the game on screen now (read when it opens, so another game gets its own).
      let players: number | null = null;
      try { players = opts.players !== undefined ? opts.players : playersNow(); } catch { players = null; }
      try { m.showIntro(host ?? document.body, { ...opts, players }); } catch (err) { fail(err); return; }
      loading = false;
    })
    .catch(fail);
}

// ── History entries owed by a closing overlay ───────────────────────────────────────────────────
// Closing gives back the overlay's history entry with history.back(); the popstate it causes may
// arrive late (after the overlay gave up waiting for it). Until it does, it is the introduction's:
// neither a new overlay nor the guide underneath may take it for the phone's Back button.

let owedPops = 0;
const claimed = new WeakSet<object>();

/** A history.back() was sent for an introduction entry. */
export function owePop(): void {
  owedPops++;
}

/**
 * Whether this popstate event answers a history.back() of the introduction. Every listener may
 * ask about the same event: the first to ask claims it, the others get the same answer.
 */
export function claimIntroPop(e: object | null | undefined): boolean {
  const key = e ?? {};
  if (claimed.has(key)) return true;
  if (owedPops <= 0) return false;
  owedPops--;
  claimed.add(key);
  return true;
}

/** Draw the open overlay's wait line again (the room changed). */
export function refreshIntro(): void {
  if (!introOpen) return;
  void import('./viewer').then(m => m.refreshIntroView()).catch(() => undefined);
}

/** Close it without counting it as finished or skipped (the screen it belongs to went away). */
export function closeIntro(): void {
  cancelled = true;
  if (loading) {
    loading = false;
    for (const fn of [...watchers]) { try { fn(introOpen); } catch { /* ignore */ } }
  }
  if (!introOpen) return;
  void import('./viewer').then(m => m.hideIntro()).catch(() => undefined);
}
