// The offline file list for the service worker, built at build time (vite.config.ts) from every
// file in the build folder: the page, every script chunk (also the lazily loaded 3D table and
// Three.js), the stylesheets, the piece models, the icons and the manifest. With all of them
// stored, a solo game works offline after one visit to the menu.
//
// Each entry carries a short content revision, so a new version of the app downloads only the
// files that changed (the service worker copies unchanged files from the previous version's
// store). Pure: no file system or Node APIs, so it is tested in Vitest.

/** The look stored at install: NEW_GAME_THEME of src/themes (by name here, as the build script reads this file; a test compares them). */
export const INSTALLED_LOOK = 'colony';

export interface BuiltFile {
  /** Path inside the build folder, with either slash. */
  path: string;
  bytes: Uint8Array;
}

export interface PrecacheEntry {
  /** URL relative to the site root (the service worker's scope), e.g. "models/belt.glb". */
  url: string;
  /** Content revision: size and a 32-bit hash. Equal revisions mean equal files. */
  rev: string;
  bytes: number;
}

/**
 * Files never stored by the worker at install: the worker itself, source maps, hidden files, and the
 * recorded voice clips (voice/): those are stored one by one as they are first played or warmed up,
 * in a store of their own (public/sw.js), so the install stays small. The pictures of the looks of
 * the board (themes/, a megabyte or two a look) likewise, except the look of new games: see isThemePicture.
 */
export function isPrecached(path: string): boolean {
  const p = normalPath(path);
  const name = p.split('/').pop() ?? '';
  if (p === 'sw.js') return false;
  if (p.startsWith('voice/')) return false;
  if (isThemePicture(p)) return false;
  if (name.endsWith('.map')) return false;
  if (p.split('/').some(part => part.startsWith('.'))) return false;
  return p.length > 0;
}

/**
 * A file of one look of the board (themes/<theme id>/…): never stored at install, but kept once it has
 * been loaded (public/sw.js themeFile), so only the looks a player has used take room on the device
 * and those work offline. Stored at install like the rest of the page: the small pictures of the
 * lobby's choice (themes/thumbs/), and any pictures of the look new games start with (INSTALLED_LOOK),
 * so that a first game offline has its look. Regolith Colony is drawn by code alone and has none.
 */
export function isThemePicture(path: string): boolean {
  const p = normalPath(path);
  return p.startsWith('themes/') && !p.startsWith('themes/thumbs/') && !p.startsWith(`themes/${INSTALLED_LOOK}/`) && !p.endsWith('.map') && !p.split('/').some(part => part.startsWith('.'));
}

const normalPath = (path: string): string => path.replace(/\\/g, '/').replace(/^\.?\//, '');

/** FNV-1a over the bytes, with the size: enough to tell versions of one file apart. */
export function fileRev(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i]!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${bytes.length.toString(36)}-${h.toString(16).padStart(8, '0')}`;
}

/** The sorted precache list. "index.html" is listed as "./" (the page itself). */
export function precacheEntries(files: readonly BuiltFile[]): PrecacheEntry[] {
  return entriesOf(files, isPrecached);
}

/** The sorted list of the files kept once they have been loaded (isThemePicture), with their revisions. */
export function themeEntries(files: readonly BuiltFile[]): PrecacheEntry[] {
  return entriesOf(files, isThemePicture);
}

function entriesOf(files: readonly BuiltFile[], wanted: (path: string) => boolean): PrecacheEntry[] {
  const out: PrecacheEntry[] = [];
  for (const f of files) {
    if (!wanted(f.path)) continue;
    const p = normalPath(f.path);
    out.push({ url: p === 'index.html' ? './' : p, rev: fileRev(f.bytes), bytes: f.bytes.length });
  }
  return out.sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
}

export function totalBytes(entries: readonly PrecacheEntry[]): number {
  return entries.reduce((n, e) => n + e.bytes, 0);
}
