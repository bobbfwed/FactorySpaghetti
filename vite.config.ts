import { defineConfig, type Plugin } from 'vite';
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { precacheEntries, themeEntries, totalBytes } from './src/app/precache';
import { fileURLToPath } from 'node:url';

// Version label shown in the app: "<package.json version>+<short git SHA>".
// Falls back to "dev" when git is unavailable (e.g. building from a source archive).
function appVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
  try {
    const sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return sha ? `${pkg.version}+${sha}` : 'dev';
  } catch {
    return 'dev';
  }
}

const APP_VERSION = appVersion();

// The set of recorded voice clips (src/ui/voice/voice-index.json, written by tools/voice): the
// service worker keeps the clips in a store named after it. Only letters, digits, dots and hyphens.
function voiceVersion(): string {
  try {
    const index = JSON.parse(readFileSync(new URL('./src/ui/voice/voice-index.json', import.meta.url), 'utf8')) as { version?: unknown };
    const v = typeof index.version === 'string' ? index.version.replace(/[^A-Za-z0-9.-]/g, '') : '';
    return v || '0';
  } catch {
    return '0';
  }
}

/**
 * Fills the placeholders in the copied public/sw.js: the app version (so every deploy changes the
 * worker and triggers the "Update ready" notice), the list of every built file to store for
 * offline play, each with a content revision (see src/app/precache.ts; the voice clips and
 * the pictures of the looks of the board are left out), the voice clips' version (their own store), and
 * the list of the looks' pictures (kept once loaded).
 */
function listFiles(dir: string, root = dir): { path: string; bytes: Uint8Array }[] {
  const out: { path: string; bytes: Uint8Array }[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p, root));
    else out.push({ path: relative(root, p), bytes: readFileSync(p) });
  }
  return out;
}

function serviceWorkerManifest(): Plugin {
  let outDir = 'dist';
  return {
    name: 'fs-service-worker-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    writeBundle() {
      const swPath = join(outDir, 'sw.js');
      if (!existsSync(swPath)) return;
      // Every file in the build folder (the public folder is copied there before this runs).
      const built = listFiles(outDir);
      const entries = precacheEntries(built);
      const files = entries.map((e) => [e.url, e.rev]);
      const themeFiles = themeEntries(built);
      // eslint-disable-next-line no-console
      console.log(`service worker: ${entries.length} files, ${(totalBytes(entries) / 1024 / 1024).toFixed(2)} MB stored for offline play; ${themeFiles.length} pictures of the looks of the board, ${(totalBytes(themeFiles) / 1024 / 1024).toFixed(2)} MB, stored once used`);
      const versionToken = "'__APP_VERSION__'";
      const listToken = '/* __PRECACHE_LIST__ */ []';
      const voiceToken = "'__VOICE_VERSION__'";
      const themeToken = '/* __THEME_FILES__ */ []';
      const source = readFileSync(swPath, 'utf8');
      if (![versionToken, listToken, voiceToken, themeToken].every((t) => source.includes(t))) {
        throw new Error('public/sw.js: build placeholders not found');
      }
      writeFileSync(swPath, source.replace(versionToken, JSON.stringify(APP_VERSION)).replace(listToken, JSON.stringify(files))
        .replace(voiceToken, JSON.stringify(voiceVersion()))
        .replace(themeToken, JSON.stringify(themeFiles.map((e) => [e.url, e.rev]))));
    },
  };
}

export default defineConfig({
  // The site is served from a sub-path on GitHub Pages, so every URL must be relative.
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  plugins: [serviceWorkerManifest()],
  server: {
    // Work in progress lives in copies of the repo under .claude/worktrees. The dev server must not
    // watch them: a build running in one of them locks files and the watcher stops the server.
    // The same happens while the browser is still writing a downloaded replay into the owner's
    // folder of replays, which is not part of the game either.
    watch: { ignored: ['**/.claude/**', '**/replays for troubleshooting/**'] },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      // net-check.html: the network check page, shipped so players can open it on their device.
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        netCheck: fileURLToPath(new URL('./net-check.html', import.meta.url)),
      },
    },
  },
});
