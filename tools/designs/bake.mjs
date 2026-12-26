// Bakes the faces of the chit-board themes (Orbital Survey, Mainboard) to pictures the game loads,
// and writes print files. Development only.
//
//   node tools/designs/bake.mjs [survey|mainboard|all]      (default: all)
//     writes public/themes/<theme>/<kind>-<variant>.webp (the face as the table shows it, with its
//     3 mm of bleed, 10 px/mm) and manifest.json (every face with its size, and a hash of the
//     drawing code: src/themes/__tests__/baked.test.ts says "bake again" when it no longer fits).
//     --quality 86     WebP quality (a theme should stay under 2.5 MB; the total is printed)
//     --px 10          pixels per mm
//   node tools/designs/bake.mjs <theme|all> --print [--out <dir>] [--dpi 300]
//     writes print files instead: the bare art of every face as PNG at 300 dpi with 3 mm of bleed
//     (no wear, the cut not moved), and the die line of every kind as SVG in millimetres (outline
//     and D-shaped belt holes). Default folder: <temp>/factory-spaghetti-print/<theme>.
//
// It runs its own Vite server and its own browser, as tools/designs/shoot.mjs does.

import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { createServer as netServer } from 'node:net';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), opt = {};
let which = 'all';
for (let i = 0; i < args.length; i++) {
  const m = /^--([a-z]+)(?:=(.*))?$/.exec(args[i]);
  if (!m) { which = args[i]; continue; }
  opt[m[1]] = m[1] === 'print' ? true : m[2] ?? args[++i];
}
const px = Number(opt.px ?? 10), quality = Number(opt.quality ?? 86), dpi = Number(opt.dpi ?? 300);

/** The files a theme's pictures are drawn from, relative to the repository, sorted. The test reads the same list. */
function sourceFiles(dir) {
  const walk = d => readdirSync(join(root, d)).flatMap(f => (statSync(join(root, d, f)).isDirectory() ? walk(`${d}/${f}`) : [`${d}/${f}`]));
  return [...walk(`src/themes/${dir}`), ...walk(`src/themes/shared-${dir}`), 'src/themes/lib/face.ts', 'src/themes/lib/flat.ts', 'src/themes/lib/noise.ts', 'src/themes/lib/pieceInfo.ts'].filter(f => !f.includes('__tests__')).sort();
}
/** One hash over those files, line endings left out of it. */
function sourceHash(files) {
  const h = createHash('sha256');
  for (const f of files) { h.update(f); h.update('\0'); h.update(readFileSync(join(root, f), 'utf8').replace(/\r\n/g, '\n')); h.update('\0'); }
  return h.digest('hex').slice(0, 16);
}

const freePort = () => new Promise((ok, no) => { const s = netServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const t0 = Date.now(), cacheDir = join(root, 'node_modules', `.vite-bake-${process.pid}`);
let server, browser, bad = false;
try {
  server = await createServer({
    root, configFile: false, base: './', cacheDir, logLevel: 'error', clearScreen: false,
    define: { __APP_VERSION__: '"bake"' },
    optimizeDeps: { noDiscovery: true, include: ['three'] },
    server: { port: await freePort(), host: '127.0.0.1', watch: null, hmr: false },
  });
  await server.listen();
  const launch = { headless: true, args: ['--disable-gpu', '--disable-accelerated-2d-canvas'] }; // painted by the processor: the same picture on every machine and run
  browser = await chromium.launch({ ...launch, channel: 'chrome' }).catch(() => chromium.launch(launch));
  const page = await browser.newPage();
  page.on('pageerror', e => { bad = true; console.log(`  page error: ${e.message}`); });
  await page.goto(`http://127.0.0.1:${server.config.server.port}/tools/designs/bake.html`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  const themes = which === 'all' ? await page.evaluate(() => window.__bake.themes()) : [which];
  const png = url => Buffer.from(url.split(',')[1], 'base64');

  for (const dir of themes) {
    const faces = await page.evaluate(d => window.__bake.faces(d), dir);
    if (opt.print) {
      const out = resolve(opt.out ? join(String(opt.out), themes.length > 1 ? dir : '') : join(tmpdir(), 'factory-spaghetti-print', dir));
      mkdirSync(out, { recursive: true });
      for (const f of faces) {
        const r = await page.evaluate(([d, k, v, p]) => window.__bake.face(d, k, v, p, false), [dir, f.kind, f.variant, dpi / 25.4]);
        await sharp(png(r.url)).withMetadata({ density: dpi }).png({ compressionLevel: 9 }).toFile(join(out, `${f.kind}-${f.variant + 1}.png`));
      }
      const kinds = [...new Set(faces.map(f => f.kind))];
      for (const k of kinds) writeFileSync(join(out, `die-${k}.svg`), await page.evaluate(kind => window.__bake.dieLine(kind), k));
      console.log(`${dir}: ${faces.length} faces at ${dpi} dpi with 3 mm of bleed and ${kinds.length} die lines in ${out}`);
      continue;
    }
    const out = join(root, 'public', 'themes', dir);
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    const list = [];
    let total = 0;
    for (const f of faces) {
      const r = await page.evaluate(([d, k, v, p]) => window.__bake.face(d, k, v, p, true), [dir, f.kind, f.variant, px]);
      const file = `${f.kind}-${f.variant}.webp`, data = await sharp(png(r.url)).webp({ quality, effort: 6, smartSubsample: true }).toBuffer();
      writeFileSync(join(out, file), data);
      total += data.length;
      list.push({ file, kind: f.kind, variant: f.variant, w: r.w, h: r.h, mmW: Math.round(f.mmW * 1000) / 1000, mmH: Math.round(f.mmH * 1000) / 1000 });
    }
    const files = sourceFiles(dir);
    const manifest = { design: await page.evaluate(d => window.__bake.design(d), dir), pxPerMm: px, bleed: 3, source: sourceHash(files), sourceFiles: files, faces: list };
    writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
    console.log(`${dir}: ${list.length} faces at ${px} px/mm, quality ${quality}, ${(total / 1048576).toFixed(2)} MB in ${relative(root, out)}${total > 2.5 * 1048576 ? '  (OVER 2.5 MB: lower --quality)' : ''}`);
  }
} catch (e) {
  bad = true;
  console.error(e);
} finally {
  await browser?.close().catch(() => {});
  await server?.close().catch(() => {});
  rmSync(cacheDir, { recursive: true, force: true });
}
console.log(`${bad ? 'FAILED' : 'done'} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(bad ? 1 : 0);
