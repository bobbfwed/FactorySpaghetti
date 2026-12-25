// The look of the board (src/themes) on the page's 3D table (tableHost.ts). Every screen that
// borrows the table says which look it wants, because the table keeps the last one: the start menu's
// backdrop the 3D-printed one, a game its room's, a replay its game's when the file says it.

import type { Table } from '../table/types';
import type { ThemeId } from '../themes';
import { DEFAULT_THEME, loadTheme } from '../themes';

/** The longest a screen waits for its look before it shows the board in the look the table has. */
export const THEME_WAIT_MS = 5000;

/** Ask the table for a look. Resolves when it is shown, or when it could not be (the table keeps the one it has). */
export async function showTheme(table: Pick<Table, 'setTheme'>, id: ThemeId): Promise<void> {
  try {
    await table.setTheme?.(id);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(`The look "${id}" could not be shown`, err);
  }
}

/** showTheme, waited for at most `ms`. The 3D-printed look is always loaded and never waited for. */
export function showThemeFirst(table: Pick<Table, 'setTheme'>, id: ThemeId, ms = THEME_WAIT_MS): Promise<void> {
  const shown = showTheme(table, id);
  if (id === DEFAULT_THEME) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    void shown.then(() => { clearTimeout(timer); resolve(); });
  });
}

const warmed = new Set<ThemeId>();

/** Load a look's drawing code ahead of time (the lobby), so the game opens sooner. Never throws. */
export function warmTheme(id: ThemeId): void {
  if (warmed.has(id)) return;
  warmed.add(id);
  loadTheme(id).catch(() => { warmed.delete(id); });
}
