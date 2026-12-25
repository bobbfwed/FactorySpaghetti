// The look of the board (src/themes) on the page's 3D table (tableHost.ts). Every screen that
// borrows the table says which look it wants, because the table keeps the last one: the start menu's
// backdrop the 3D-printed one, a game its room's, a replay its game's when the file says it.

import type { Table } from '../table/types';
import type { ThemeId } from '../themes';
import { DEFAULT_THEME, loadTheme } from '../themes';

/** The longest a screen waits for its look before it shows the board in the look the table has. */
export const THEME_WAIT_MS = 5000;

/**
 * Ask the table for a look. Resolves when it is shown, or when it could not be (the table keeps the
 * one it has): true when it is shown.
 */
export async function showTheme(table: Pick<Table, 'setTheme'>, id: ThemeId): Promise<boolean> {
  try {
    return await table.setTheme?.(id) ?? id === DEFAULT_THEME;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(`The look "${id}" could not be shown`, err);
    return false;
  }
}

/** showTheme, waited for at most `ms`. The 3D-printed look is always loaded and never waited for. */
export function showThemeFirst(table: Pick<Table, 'setTheme'>, id: ThemeId, ms = THEME_WAIT_MS): Promise<void> {
  return waitFor(showTheme(table, id), id, ms);
}

function waitFor(shown: Promise<unknown>, id: ThemeId, ms: number): Promise<void> {
  if (id === DEFAULT_THEME) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    void shown.then(() => { clearTimeout(timer); resolve(); });
  });
}

/** Said to the host when the look they chose cannot be loaded on this device. */
export const THEME_FAILED = 'This look could not be loaded. The board stays as it is.';

/** How long after a failure a look is asked for again (ms); after the last one only when the device comes online, or somebody asks. */
export const THEME_RETRY_MS: readonly number[] = [10_000, 20_000, 40_000, 80_000, 160_000];

/**
 * Keeps a screen's table at the look its game has. A look that could not be loaded (offline, as a
 * rule) is asked for again when the device comes online, and a few times at a slowing pace.
 */
export class ThemeKeeper {
  private table: Pick<Table, 'setTheme'> | null = null;
  private id: ThemeId | null = null;
  private bad = false;
  private tries = 0;
  private asked = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly online = (): void => { if (this.bad) this.again(); };

  /** `changed`: called when `failed` changes. */
  constructor(private readonly changed: () => void = () => undefined, private readonly net: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> = window) {
    net.addEventListener('online', this.online);
  }

  /** The look asked for last could not be loaded; the table shows another one. */
  get failed(): boolean { return this.bad; }

  /** Ask `table` for a look, once. Resolves as showTheme does. */
  ask(table: Pick<Table, 'setTheme'>, id: ThemeId): Promise<void> {
    if (this.table === table && this.id === id) return Promise.resolve();
    this.table = table;
    this.id = id;
    this.tries = 0;
    return this.go();
  }

  /** The same, waited for at most `ms` (showThemeFirst). */
  askFirst(table: Pick<Table, 'setTheme'>, id: ThemeId, ms = THEME_WAIT_MS): Promise<void> { return waitFor(this.ask(table, id), id, ms); }

  /** Try the look that failed again now. */
  again(): void {
    if (!this.bad) return;
    this.tries = 0;
    void this.go();
  }

  private async go(): Promise<void> {
    clearTimeout(this.timer);
    const mine = ++this.asked, ok = await showTheme(this.table!, this.id!);
    if (mine !== this.asked) return;
    const wait = ok ? undefined : THEME_RETRY_MS[this.tries++];
    if (wait !== undefined) this.timer = setTimeout(() => { void this.go(); }, wait);
    if (this.bad !== !ok) { this.bad = !ok; this.changed(); }
  }

  dispose(): void {
    this.asked++;
    clearTimeout(this.timer);
    this.net.removeEventListener('online', this.online);
  }
}

const warmed = new Set<ThemeId>();

/** Load a look's drawing code ahead of time (the lobby), so the game opens sooner. Never throws. */
export function warmTheme(id: ThemeId): void {
  if (warmed.has(id)) return;
  warmed.add(id);
  loadTheme(id).catch(() => { warmed.delete(id); });
}
