// The looks of the table ("themes"): one is chosen by the host for everyone at the table
// (RoomSettings.theme). Display only: a theme never changes a rule, a legal move or where a
// connection point is. No 3D library here, so the session, the lobby and the saves can import it;
// a theme's drawing code is loaded only when it is used (loadTheme).

import type { FlatDesign, SolidDesign } from './lib/types';

export type ThemeId = 'printed' | 'survey' | 'colony' | 'frost';

/**
 * printed: the designer's 3D-printed pieces (public/models). flat: the printed set's parts on chit
 * board tiles with full-colour art. solid: a digital-only 3D world, with parts of its own.
 */
export type ThemeKind = 'printed' | 'flat' | 'solid';

export interface ThemeInfo {
  readonly id: ThemeId;
  readonly kind: ThemeKind;
  /** The name players see. */
  readonly name: string;
  /** One short line for the lobby. */
  readonly blurb: string;
}

/** In the order the lobby shows them. The order may change; the ids are in saves and must not. */
export const THEMES: readonly ThemeInfo[] = [
  { id: 'colony', kind: 'solid', name: 'Regolith Colony', blurb: '3D: a moon base with real conveyors.' },
  { id: 'survey', kind: 'flat', name: 'Orbital Survey', blurb: 'Chit board: the asteroid photographed from above.' },
  { id: 'printed', kind: 'printed', name: '3D-printed', blurb: 'The original printed pieces.' },
  { id: 'frost', kind: 'solid', name: 'Frost Moon', blurb: '3D: an ice moon at night, with belts of light.' },
];

/** The look a new room starts with (unless its host chose another one before on this device). What it needs is stored at install (app/precache.ts). */
export const NEW_GAME_THEME: ThemeId = 'colony';
/** The look of a game that says none: a save, link or replay from before the looks (app 0.2.4 or older), which were played with it. */
export const UNSAID_THEME: ThemeId = 'printed';

/**
 * Looks that have left the game, each with the look shown instead: rooms, saves, links and reports made
 * with app 0.2.5 as first released can name one. Their ids are never used again (linkCodec THEME_CODES).
 */
export const RETIRED_THEMES = { mainboard: 'survey' } as const satisfies Readonly<Record<string, ThemeId>>;
export type RetiredThemeId = keyof typeof RETIRED_THEMES;
/** The look shown instead of a retired one; undefined for any other value. */
export const successorOf = (x: unknown): ThemeId | undefined => (typeof x === 'string' && Object.hasOwn(RETIRED_THEMES, x) ? RETIRED_THEMES[x as RetiredThemeId] : undefined);

export const isThemeId = (x: unknown): x is ThemeId => typeof x === 'string' && THEMES.some(t => t.id === x);
/** The theme a stored or received value names; a retired one is its successor, anything unknown (an older save, a newer theme) is UNSAID_THEME. */
export const themeOf = (x: unknown): ThemeId => (isThemeId(x) ? x : successorOf(x) ?? UNSAID_THEME);
export const themeInfo = (id: ThemeId): ThemeInfo => THEMES.find(t => t.id === id) ?? THEMES.find(t => t.id === UNSAID_THEME)!;

/** The drawing code of a theme (null: the printed set, which the table draws by itself). */
export async function loadTheme(id: ThemeId): Promise<FlatDesign | SolidDesign | null> {
  switch (id) {
    case 'printed': return null;
    case 'survey': return (await import('./survey')).default;
    case 'colony': return (await import('./colony')).default;
    case 'frost': return (await import('./frost')).default;
  }
}
