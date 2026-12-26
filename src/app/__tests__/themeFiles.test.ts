// The pictures of the looks of the board and the service worker (public/sw.js, run here with a small
// stand-in for the browser's stores): not stored at install, kept once loaded, fetched again only when
// they changed, and usable offline. The small pictures of the choice are stored at install.

import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NEW_GAME_THEME } from '../../themes';
import { INSTALLED_LOOK, fileRev, isPrecached, isThemePicture, precacheEntries, themeEntries } from '../precache';

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const SITE = 'https://example.test/fs/';

type Files = Record<string, string>;
class FakeCache {
  readonly data = new Map<string, Response>();
  private key(r: Request | string): string { return typeof r === 'string' ? r : r.url; }
  match(r: Request | string): Promise<Response | undefined> { return Promise.resolve(this.data.get(this.key(r))?.clone()); }
  put(r: Request | string, res: Response): Promise<void> { this.data.set(this.key(r), res); return Promise.resolve(); }
  delete(r: Request | string): Promise<boolean> { return Promise.resolve(this.data.delete(this.key(r))); }
  keys(): Promise<Request[]> { return Promise.resolve([...this.data.keys()].map(u => new Request(u))); }
}
class Stores {
  readonly all = new Map<string, FakeCache>();
  open(n: string): Promise<FakeCache> { if (!this.all.has(n)) this.all.set(n, new FakeCache()); return Promise.resolve(this.all.get(n)!); }
  keys(): Promise<string[]> { return Promise.resolve([...this.all.keys()]); }
  delete(n: string): Promise<boolean> { return Promise.resolve(this.all.delete(n)); }
}

/** The worker of a deploy with these files, over the device's stores; `net` is the server now (null: offline). */
function worker(version: string, files: Files, stores: Stores, net: { files: Files | null }): {
  run(type: 'install' | 'activate'): Promise<void>; get(path: string): Promise<string>; asked: string[];
} {
  const built = Object.entries(files).map(([path, text]) => ({ path, bytes: bytes(text) }));
  const list = (es: { url: string; rev: string }[]): string => JSON.stringify(es.map(e => [e.url, e.rev]));
  const source = readFileSync(new URL('../../../public/sw.js', import.meta.url), 'utf8')
    .replace("'__APP_VERSION__'", JSON.stringify(version)).replace('/* __PRECACHE_LIST__ */ []', list(precacheEntries(built)))
    .replace('/* __THEME_FILES__ */ []', list(themeEntries(built)));
  const asked: string[] = [];
  const handlers = new Map<string, (ev: unknown) => void>();
  const self = {
    registration: { scope: SITE }, location: { origin: 'https://example.test' }, clients: { claim: (): Promise<void> => Promise.resolve() },
    addEventListener: (t: string, fn: (ev: unknown) => void): void => { handlers.set(t, fn); },
  };
  const fetch = (r: Request): Promise<Response> => {
    const path = r.url.slice(SITE.length) || 'index.html';
    if (!net.files) return Promise.reject(new TypeError('offline'));
    asked.push(path);
    const text = net.files[path];
    const res = new Response(text ?? 'not found', { status: text === undefined ? 404 : 200 });
    Object.defineProperty(res, 'type', { value: 'basic' });
    return Promise.resolve(res);
  };
  new Function('self', 'caches', 'fetch', source)(self, stores, fetch);
  return {
    asked,
    run: async (type): Promise<void> => {
      const waits: Promise<unknown>[] = [];
      handlers.get(type)!({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
      await Promise.all(waits);
    },
    get: async (path): Promise<string> => {
      let answer: Promise<Response> | null = null;
      handlers.get('fetch')!({ request: new Request(SITE + path), respondWith: (p: Promise<Response>) => { answer = p; } });
      return (await answer!).text();
    },
  };
}

const V1: Files = {
  'index.html': '<html>', 'assets/main.js': 'main', 'themes/thumbs/frost.webp': 'small',
  'themes/colony/mine.webp': 'colony mine', 'themes/survey/mine.webp': 'survey mine 1', 'themes/survey/blank.webp': 'survey blank', 'themes/frost/mine.webp': 'frost mine',
};
const themeStore = (s: Stores): string[] => [...s.all.get('factory-spaghetti-themes-v1')?.data.keys() ?? []].map(u => u.slice(SITE.length)).sort();

describe('the files of the looks of the board', () => {
  it('the pictures of a look are left out of the offline list, in a list of their own; the small ones are in', () => {
    const files = Object.entries(V1).map(([path, t]) => ({ path: path.replace(/\//g, '\\'), bytes: bytes(t) }));
    expect(precacheEntries(files).map(e => e.url)).toEqual(['./', 'assets/main.js', 'themes/colony/mine.webp', 'themes/thumbs/frost.webp']);
    expect(themeEntries(files).map(e => e.url)).toEqual(['themes/frost/mine.webp', 'themes/survey/blank.webp', 'themes/survey/mine.webp']);
    expect(themeEntries(files)[0]!.rev).toBe(fileRev(bytes('frost mine')));
    // The look a first game needs.
    expect(INSTALLED_LOOK).toBe(NEW_GAME_THEME);
    expect(isPrecached('./themes/thumbs/printed.webp')).toBe(true);
    expect(isPrecached('themes/survey/ground.webp')).toBe(false);
    expect(isThemePicture('assets/themes.js')).toBe(false);
    expect(isThemePicture('themes/survey/.DS_Store')).toBe(false);
  });

  it('are not fetched at install, are kept once loaded, and then work offline', async () => {
    const stores = new Stores(), net = { files: V1 as Files | null };
    const w = worker('1', V1, stores, net);
    await w.run('install');
    await w.run('activate');
    expect(w.asked.sort()).toEqual(['assets/main.js', 'index.html', 'themes/colony/mine.webp', 'themes/thumbs/frost.webp']);
    expect(await w.get('themes/survey/mine.webp')).toBe('survey mine 1');
    expect(await w.get('themes/survey/mine.webp?x=1')).toBe('survey mine 1');
    expect(w.asked.filter(p => p === 'themes/survey/mine.webp')).toHaveLength(1);
    expect(themeStore(stores)).toEqual(['themes/survey/mine.webp']);
    net.files = null;
    expect(await w.get('themes/survey/mine.webp')).toBe('survey mine 1');
    expect(await w.get('themes/thumbs/frost.webp')).toBe('small');
    // Never shown, but installed: a first game works offline in its look.
    expect(await w.get('themes/colony/mine.webp')).toBe('colony mine');
    await expect(w.get('themes/survey/blank.webp')).rejects.toThrow('offline');
  });

  it('a new version fetches again only what changed, and drops what it no longer has', async () => {
    const stores = new Stores(), net = { files: V1 as Files | null };
    const one = worker('1', V1, stores, net);
    for (const p of ['themes/survey/mine.webp', 'themes/survey/blank.webp', 'themes/frost/mine.webp']) await one.get(p);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- left out
    const { 'themes/frost/mine.webp': _gone, ...kept } = V1;
    const V2 = { ...kept, 'themes/survey/mine.webp': 'survey mine, new' };
    net.files = V2;
    const two = worker('2', V2, stores, net);
    await two.run('install');
    await two.run('activate');
    expect(themeStore(stores)).toEqual(['themes/survey/blank.webp', 'themes/survey/mine.webp']);
    two.asked.length = 0;
    // Offline before the new picture was fetched: the older one is better than none.
    net.files = null;
    expect(await two.get('themes/survey/mine.webp')).toBe('survey mine 1');
    net.files = V2;
    expect(await two.get('themes/survey/blank.webp')).toBe('survey blank');
    expect(await two.get('themes/survey/mine.webp')).toBe('survey mine, new');
    expect(await two.get('themes/survey/mine.webp')).toBe('survey mine, new');
    expect(two.asked).toEqual(['themes/survey/mine.webp']);
  });

  it('from a version without looks: the look of new games is installed, and copies its worker made of the new files go', async () => {
    const stores = new Stores(), net = { files: { ...V1, 'elsewhere.json': '{}' } as Files | null };
    const old = worker('0', { 'index.html': '<html> 0', 'assets/main.js': 'main' }, stores, net);
    await old.run('install');
    await old.run('activate');
    // The new page runs under the old worker until it is closed or reloaded.
    for (const p of ['themes/colony/mine.webp', 'themes/survey/mine.webp', 'elsewhere.json']) await old.get(p);
    const runtime = (): number => stores.all.get('factory-spaghetti-runtime-v1')!.data.size;
    expect(runtime()).toBe(3);
    const w = worker('1', V1, stores, net);
    await w.run('install');
    // Unchanged files are taken over, not fetched again.
    expect(w.asked.sort()).toEqual(['index.html', 'themes/colony/mine.webp', 'themes/thumbs/frost.webp']);
    await w.run('activate');
    expect(runtime()).toBe(1);
    net.files = null;
    expect(await w.get('themes/colony/mine.webp')).toBe('colony mine');
  });

  it('from a version that installed another look: its pictures stay usable offline, and are refreshed once used', async () => {
    const stores = new Stores(), net = { files: V1 as Files | null };
    // What the older worker stored at install: among its files, a look that this version keeps only once used.
    const shell = await stores.open('factory-spaghetti-shell-0');
    await shell.put(`${SITE}themes/survey/mine.webp`, new Response('survey mine, old', { headers: { 'X-FS-Rev': fileRev(bytes('survey mine, old')) } }));
    const w = worker('1', V1, stores, net);
    await w.run('install');
    await w.run('activate');
    expect(await stores.keys()).not.toContain('factory-spaghetti-shell-0');
    expect(themeStore(stores)).toEqual(['themes/survey/mine.webp']);
    net.files = null;
    expect(await w.get('themes/survey/mine.webp')).toBe('survey mine, old');
    net.files = V1;
    expect(await w.get('themes/survey/mine.webp')).toBe('survey mine 1');
  });

  it('the pictures of a look that left the game (Mainboard) are dropped by the next version, and nothing of them is shipped', async () => {
    const stores = new Stores(), had = { ...V1, 'themes/mainboard/manifest.json': '{}', 'themes/mainboard/mine-1-0.webp': 'board' };
    const one = worker('1', had, stores, { files: had });
    for (const p of ['themes/mainboard/manifest.json', 'themes/mainboard/mine-1-0.webp', 'themes/survey/mine.webp']) await one.get(p);
    const two = worker('2', V1, stores, { files: V1 });
    await two.run('install');
    await two.run('activate');
    expect(themeStore(stores)).toEqual(['themes/survey/mine.webp']);
    for (const p of ['../../../public/themes/mainboard', '../../../public/themes/thumbs/mainboard.webp']) expect(existsSync(new URL(p, import.meta.url))).toBe(false);
  });

  it('a file of another deploy, or an error page, is passed on but not kept', async () => {
    const stores = new Stores();
    const w = worker('1', V1, stores, { files: { ...V1, 'themes/survey/mine.webp': 'from a newer deploy' } });
    expect(await w.get('themes/survey/mine.webp')).toBe('from a newer deploy');
    const gone = worker('1', V1, stores, { files: {} });
    expect(await gone.get('themes/survey/blank.webp')).toBe('not found');
    expect(themeStore(stores)).toEqual([]);
  });
});
