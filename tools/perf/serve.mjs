// A plain static server for the battery check (dev only): two builds side by side so they can be
// measured interleaved, and the saved games.
//   /before/...  tools/perf/out/before (a copy of a build of the unchanged game)
//   /main/...    tools/perf/out/main (a copy of a build of the branch the work goes onto, unchanged)
//   /after/...   dist (the build of the working copy)
//   /states/...  tools/perf/out (the save files written by states.ts)
// Usage: node tools/perf/serve.mjs [port=5185] [host=127.0.0.1]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const port = Number(process.argv[2] || 5185);
const host = process.argv[3] || '127.0.0.1';
const ROOTS = { before: resolve('tools/perf/out/before'), main: resolve('tools/perf/out/main'), after: resolve('dist'), states: resolve('tools/perf/out') };
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary',
  '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://x');
    const [, top, ...rest] = decodeURIComponent(url.pathname).split('/');
    const root = ROOTS[top];
    if (!root) { res.writeHead(404); res.end(); return; }
    let p = normalize(join(root, ...rest));
    if (!p.startsWith(root)) { res.writeHead(403); res.end(); return; }
    if ((await stat(p).catch(() => null))?.isDirectory()) p = join(p, 'index.html');
    const body = await readFile(p);
    res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404); res.end();
  }
}).listen(port, host, () => console.log(`perf server on http://${host}:${port}/ (pid ${process.pid})`));
