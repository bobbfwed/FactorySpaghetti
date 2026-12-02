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
  /** This player is the host and others are still watching: offer "Start without waiting". */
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

/** Where the overlay goes (mount.ts gives it its own element beside the screens and the guide). */
export function setIntroHost(el: HTMLElement): void {
  host = el;
}

/** Open the introduction on this device (nothing is sent to anyone), or bring it up if it is open. */
export function openIntro(opts: IntroOptions = {}): void {
  cancelled = false;
  void import('./viewer')
    .then(m => { if (!cancelled) m.showIntro(host ?? document.body, opts); })
    .catch((err: unknown) => {
      // eslint-disable-next-line no-console
      console.warn('The introduction could not be loaded', err);
    });
}

/** Draw the open overlay's wait line again (the room changed). */
export function refreshIntro(): void {
  if (!introOpen) return;
  void import('./viewer').then(m => m.refreshIntroView()).catch(() => undefined);
}

/** Close it without counting it as finished or skipped (the screen it belongs to went away). */
export function closeIntro(): void {
  cancelled = true;
  if (!introOpen) return;
  void import('./viewer').then(m => m.hideIntro()).catch(() => undefined);
}
