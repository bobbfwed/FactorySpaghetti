// Factory Spaghetti service worker (plain JS, served as-is from public/).
//
// At build time vite.config.ts replaces the two placeholders below with the app version and the
// list of every built file (src/app/precache.ts): the page, all script chunks (including the
// lazily loaded 3D table and Three.js), stylesheets, piece models, icons and the manifest, each
// with a content revision. Because the version is baked in, every deploy changes this file, so
// the browser installs the new worker and the page can show "Update ready — reload".
//
// Install stores every file of this version, so a solo game works offline after a single visit
// to the menu. Files whose revision did not change are copied from the previous version's store
// instead of being downloaded again. Install runs in the background after the page has loaded
// (the page registers the worker on 'load'), so it never delays the first paint.
//
// Strategies:
//   page navigations           network first, fall back to the stored page (offline play)
//   voice clips (voice/*.mp3)  stored copy first, else fetched and stored (their own store)
//   pictures of a look of the board (themes/<look>/...)  stored copy of this version first, else
//                              fetched and stored (their own store; an older copy when offline);
//                              the pictures of the look new games start with would be among the files
//                              of this version (Regolith Colony is drawn by code and has none)
//   files of this version      from this version's store (they match the running scripts)
//   other same-origin GETs     network first, stored copy when offline
//   anything cross-origin      never touched (the PeerJS broker, STUN/TURN, ...)

const VERSION = '__APP_VERSION__';
const PRECACHE = /* __PRECACHE_LIST__ */ [];
// The recorded voice clips' set (src/ui/voice/voice-index.json "version"), filled in at build time.
const VOICE_VERSION = '__VOICE_VERSION__';
// The pictures of the looks of the board, [url, revision], filled in at build time.
const THEME_FILES = /* __THEME_FILES__ */ [];

const PREFIX = 'factory-spaghetti-';
const SHELL_CACHE = `${PREFIX}shell-${VERSION}`; // every built file of this version
const RUNTIME_CACHE = `${PREFIX}runtime-v1`; // same-origin files outside the build list
// The voice clips (voice/*.mp3), stored as they are first fetched, never at install: they are named
// after their content, so a stored clip is never stale. A new set of clips gets a new store.
const VOICE_CACHE = `${PREFIX}voice-${VOICE_VERSION}`;
// The pictures of the looks of the board (some megabytes a look), stored as a look is first used, never
// at install (but for pictures of the look of new games, which would be in PRECACHE). Each copy carries its revision, so a new version fetches again only what changed.
const THEME_CACHE = `${PREFIX}themes-v1`;
const REV_HEADER = 'X-FS-Rev';

const SCOPE = self.registration.scope; // e.g. https://user.github.io/repo/
const PAGE_URL = new URL('./', SCOPE).href;
const VOICE_PREFIX = new URL('voice/', SCOPE).href;
const abs = (url) => new URL(url, SCOPE).href;
const LISTED = new Set(PRECACHE.map(([url]) => abs(url)));
const THEME_REVS = new Map(THEME_FILES.map(([url, rev]) => [abs(url), rev]));

/** A stored copy of `url` with revision `rev` in any of our older stores, or undefined. */
async function previousCopy(url, rev, older) {
  for (const name of older) {
    const cache = await caches.open(name);
    const hit = await cache.match(url);
    if (hit && hit.headers.get(REV_HEADER) === rev) return hit;
  }
  return undefined;
}

/** The response with its revision recorded, so the next version can reuse it. */
async function withRev(response, rev) {
  const headers = new Headers(response.headers);
  headers.set(REV_HEADER, rev);
  const body = await response.blob();
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}

async function precache() {
  const cache = await caches.open(SHELL_CACHE);
  const older = (await caches.keys()).filter((n) => n.startsWith(`${PREFIX}shell-`) && n !== SHELL_CACHE);
  // The page is always fetched fresh (it names this version's script files).
  const page = await fetch(new Request(PAGE_URL, { cache: 'reload' }));
  if (!page.ok) throw new Error(`precache: page ${page.status}`);
  await cache.put(PAGE_URL, page);
  // A few at a time: quick on a good connection, gentle on a phone.
  const queue = PRECACHE.filter(([url]) => abs(url) !== PAGE_URL);
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const [url, rev] = item;
      const href = abs(url);
      if (await cache.match(href)) continue;
      const reused = await previousCopy(href, rev, older);
      if (reused) { await cache.put(href, reused); continue; }
      // The page may just have loaded the pictures of its look (nearly 2 MB): the browser's own copy will
      // do when the server says it is still right.
      const response = await fetch(new Request(href, { cache: url.startsWith('themes/') ? 'no-cache' : 'reload' }));
      if (!response.ok) throw new Error(`precache: ${url} ${response.status}`);
      await cache.put(href, await withRev(response, rev));
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache());
  // No skipWaiting() here: a new version waits until the page asks for it (see 'message').
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then(async (names) => {
        await keepInstalledThemeFiles(names).catch(() => undefined);
        await Promise.all(
          names
            // Only our own caches: other sites on the same github.io origin share this storage.
            // (the stores of older voice clip sets go too; this set's stays)
            .filter((name) => name.startsWith(PREFIX) && name !== SHELL_CACHE && name !== RUNTIME_CACHE && name !== VOICE_CACHE && name !== THEME_CACHE)
            .map((name) => caches.delete(name)),
        );
      })
      .then(() => dropOldThemeFiles().catch(() => undefined))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') self.skipWaiting();
  // The page asks how much is stored for offline play (for checks and the network page).
  if (event.data.type === 'OFFLINE_STATUS' && event.ports[0]) {
    offlineStatus().then((status) => event.ports[0].postMessage(status));
  }
});

/**
 * Pictures of a look that an older version stored at install (its look of new games then) and this one
 * does not: kept with the other used looks before the older store goes, so the look still works offline
 * after the update. Each keeps its revision, so a changed picture is fetched again when next used.
 */
async function keepInstalledThemeFiles(names) {
  const cache = await caches.open(THEME_CACHE);
  for (const name of names.filter((n) => n.startsWith(`${PREFIX}shell-`) && n !== SHELL_CACHE)) {
    const old = await caches.open(name);
    for (const request of await old.keys()) {
      if (!THEME_REVS.has(request.url) || (await cache.match(request.url))) continue;
      const hit = await old.match(request.url);
      if (hit) await cache.put(request.url, hit);
    }
  }
}

/**
 * Stored pictures of looks that this version no longer has (or has in its own store), and the copies an
 * older worker made of this version's files while it still served the page.
 */
async function dropOldThemeFiles() {
  const cache = await caches.open(THEME_CACHE);
  for (const request of await cache.keys()) if (!THEME_REVS.has(request.url)) await cache.delete(request);
  const other = await caches.open(RUNTIME_CACHE);
  for (const request of await other.keys()) {
    const url = new URL(request.url);
    const href = url.origin + url.pathname;
    if (href !== PAGE_URL && (LISTED.has(href) || THEME_REVS.has(href))) await other.delete(request);
  }
}

async function offlineStatus() {
  const cache = await caches.open(SHELL_CACHE);
  const keys = await cache.keys();
  const stored = new Set(keys.map((r) => r.url));
  const missing = [...LISTED].filter((u) => !stored.has(u));
  return { version: VERSION, files: LISTED.size, missing: missing.length };
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstPage(request));
  } else if (url.href.startsWith(VOICE_PREFIX) && url.pathname.endsWith('.mp3')) {
    event.respondWith(voiceClip(request, url.origin + url.pathname));
  } else if (THEME_REVS.has(url.origin + url.pathname)) {
    event.respondWith(themeFile(request, url.origin + url.pathname));
  } else if (LISTED.has(url.origin + url.pathname)) {
    event.respondWith(fromThisVersion(request, url.origin + url.pathname));
  } else {
    event.respondWith(networkFirst(request));
  }
});

async function networkFirstPage(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && !response.redirected) {
      // Store under the page URL without the query (?join=CODE) so any link to the app works offline.
      const url = new URL(request.url);
      url.search = '';
      url.hash = '';
      // Only the page of this version: a page of a newer deploy would name scripts this worker lacks.
      if (url.href !== PAGE_URL) await cache.put(url.href, response.clone());
    }
    return response;
  } catch (err) {
    const cached = (await cache.match(request, { ignoreSearch: true })) || (await cache.match(PAGE_URL));
    if (cached) return cached;
    throw err;
  }
}

async function fromThisVersion(request, href) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(href);
  if (cached) return cached;
  // Not stored yet (install still running): from the network, stored on the way.
  const response = await fetch(request);
  if (response.ok && response.type === 'basic') await cache.put(href, response.clone());
  return response;
}

/** A voice clip: the stored copy when there is one (clips never change under a name), else fetched and stored. */
async function voiceClip(request, href) {
  let cache = null;
  try {
    cache = await caches.open(VOICE_CACHE);
    const cached = await cache.match(href);
    if (cached) return cached;
  } catch { /* storage unavailable: the network answers */ }
  const response = await fetch(request);
  // Only a whole file is stored (not a 206 partial answer), and a failed write (storage full)
  // never fails a request the network answered.
  if (cache && response.status === 200 && response.type === 'basic') {
    try { await cache.put(href, response.clone()); } catch { /* not stored this time */ }
  }
  return response;
}

/**
 * A picture of a look of the board: this version's stored copy, else fetched and stored. Offline with
 * only an older version's copy stored, that one.
 */
async function themeFile(request, href) {
  const rev = THEME_REVS.get(href);
  let cache = null;
  let cached;
  try {
    cache = await caches.open(THEME_CACHE);
    cached = await cache.match(href);
    if (cached && cached.headers.get(REV_HEADER) === rev) return cached;
  } catch { /* storage unavailable: the network answers */ }
  let response;
  try {
    // Asked of the server, not of the browser's own cache, which may still hold the older picture.
    response = await fetch(new Request(href, { cache: 'no-cache' }));
  } catch (err) {
    if (cached) return cached;
    throw err;
  }
  if (cache && response.status === 200 && response.type === 'basic') {
    try {
      const copy = await withRev(response.clone(), rev);
      // The revision starts with the size: another version's file (a deploy going on) is not stored as this one's.
      const size = (await copy.clone().blob()).size;
      if (size === parseInt(rev, 36)) await cache.put(href, copy);
    } catch { /* not stored this time */ }
  }
  return response;
}

async function networkFirst(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}
