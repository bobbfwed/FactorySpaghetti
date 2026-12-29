// Pictures of a board-piece design from the design viewer (dev/designs.html). Development only.
//
//   node tools/designs/shoot.mjs <design-id> [options]
//     --views lineup,board,belts,parts,seams   which views (default these; also: late, joins, owners)
//     --out <dir>          where to (default docs/designs/<id>)
//     --size 1600x1000     window size;  --dsf 2 for twice the pixels
//     --extra "view=belts&focus=tesseractFact&zoom=3"   one more picture (may be given again);
//                          the file is named after it, or after &name=...
//     --only               only the --extra pictures (and --print), no views
//     --print <kind>[:variant]   flat designs: the bare face, 300 dpi, 3 mm bleed ("all": every one);
//     --dpi 300
//   <design-id>: a folder of dev/designs/designs, or `current` for today's models.
//
// Every run has its own Vite server on a free port with file watching off, and its own browser: runs
// do not disturb each other, and each serves the files as they are when it starts. It closes only
// what it started. Exit code 1 when the design raised an error.

import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { createServer as netServer } from 'node:net';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const FLAGS = new Set(['only']), opt = {}, extra = [], print = [];
let id = '';
for (let i = 0; i < args.length; i++) {
  const m = /^--([a-z]+)(?:=(.*))?$/.exec(args[i]);
  if (!m) { id = args[i]; continue; }
  const v = FLAGS.has(m[1]) ? true : m[2] ?? args[++i];
  if (m[1] === 'extra') extra.push(v); else if (m[1] === 'print') print.push(v); else opt[m[1]] = v;
}
if (!id) { console.error('usage: node tools/designs/shoot.mjs <design-id> [--views a,b] [--out dir] [--size 1600x1000] [--extra "view=..&focus=.."] [--only] [--print kind]'); process.exit(2); }
const [w, h] = String(opt.size ?? '1600x1000').split('x').map(Number);
const out = resolve(root, opt.out ?? `docs/designs/${id}`);
const views = opt.only ? [] : String(opt.views ?? 'lineup,board,belts,parts,seams').split(',').filter(Boolean);
mkdirSync(out, { recursive: true });

const freePort = () => new Promise((ok, no) => { const s = netServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const t0 = Date.now();
const cacheDir = join(root, 'node_modules', `.vite-designs-${process.pid}`);
let server, browser, bad = false;
try {
  server = await createServer({
    root, configFile: false, base: './', cacheDir, logLevel: 'error', clearScreen: false,
    define: { __APP_VERSION__: '"designs"' },
    // Nothing is searched for: a design somebody else is half way through writing cannot stop this
    // run, and the page never reloads for a newly found library (three/addons are served as they are).
    optimizeDeps: { noDiscovery: true, include: ['three'] },
    server: { port: await freePort(), host: '127.0.0.1', watch: null, hmr: false },
  });
  await server.listen();
  const url = `http://127.0.0.1:${server.config.server.port}/dev/designs.html`;
  const launch = { headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] };
  browser = await chromium.launch({ ...launch, channel: 'chrome' }).catch(() => chromium.launch(launch));
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: Number(opt.dsf ?? 1) });
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log(`  page ${m.type()}: ${m.text().slice(0, 1500)}`); });
  page.on('pageerror', e => { bad = true; console.log(`  page error: ${e.message}`); });

  const take = async (params, name) => {
    const { stats, error } = await page.evaluate(async p => ({ stats: await window.__designs.goto(p), error: window.__error }), { nohud: '1', design: id, ...params });
    if (error) { bad = true; console.log(`  ERROR ${name}: ${error.slice(0, 1500)}`); }
    const file = join(out, `${name}.png`);
    await page.screenshot({ path: file });
    const s = stats;
    console.log(`${relative(root, file)}  ${s.pieces ?? '-'} pieces, ${s.belts ?? '-'} belts, ${s.calls ?? '-'} draw calls, ${s.triangles ?? '-'} triangles (with shadows ${s.callsWithShadow ?? '-'} / ${s.trianglesWithShadow ?? '-'}), ${s.buildMs ?? '-'} ms`);
    return stats;
  };

  const first = new URLSearchParams({ nohud: '1', design: id, view: views[0] ?? 'lineup' });
  await page.goto(`${url}?${first}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  let seams = (await page.evaluate(() => window.__stats))?.seams;
  if (!opt.only) console.log(`renderer: ${await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'), x = g?.getExtension('WEBGL_debug_renderer_info'); return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : '?'; })}`);
  for (const v of views) {
    const s = await take({ view: v }, v);
    seams ??= s.seams;
    // A view with named sections gets a closer picture of each.
    for (const sec of await page.evaluate(() => window.__designs.sections())) await take({ view: v, focus: sec }, `${v}-${sec}`);
  }
  for (const [i, e] of extra.entries()) {
    const p = Object.fromEntries(new URLSearchParams(e)), name = p.name ?? (e.replace(/view=/, '').replace(/[^A-Za-z0-9.-]+/g, '-') || `extra-${i + 1}`);
    delete p.name;
    await take(p, name);
  }
  for (const what of print) {
    const kinds = ['blank', 'plateFact', 'sphereFact', 'tesseractFact', 'powerPlant', 'mine-1', 'mine-2', 'mine-3'], dpi = Number(opt.dpi ?? 300);
    const list = what === 'all' ? kinds.map(k => [k, null]) : [[what.split(':')[0], Number(what.split(':')[1] ?? 1) - 1]];
    for (const [k, v] of list) for (let n = v ?? 0; ; n++) {
      const r = await page.evaluate(([k, n, dpi]) => window.__designs.print(k, n, dpi).catch(e => ({ error: e.message })), [k, n, dpi]);
      if (r.error) { if (v !== null || n === 0) { bad = true; console.log(`  print ${k}: ${r.error}`); } break; }
      const file = join(out, `print-${k}-${n + 1}.png`);
      writeFileSync(file, withDpi(Buffer.from(r.url.split(',')[1], 'base64'), dpi));
      console.log(`${relative(root, file)}  ${r.w} x ${r.h} px at ${dpi} dpi (${(r.w / dpi * 25.4).toFixed(1)} x ${(r.h / dpi * 25.4).toFixed(1)} mm with 3 mm bleed)`);
      if (v !== null) break;
    }
  }
  if (seams) {
    console.log('Seams: colour difference (0-255) between each piece\'s edges and the average edge. "ground" leaves out inputs, outputs and mine exits; "mirror": an edge against its own mirror image.');
    console.log('  piece                mean  worst | ground mean  worst  mirror   worst at');
    for (const s of seams) console.log(`  ${s.piece.padEnd(18)} ${String(s.mean).padStart(6)} ${String(s.worst).padStart(6)} | ${String(s.groundMean).padStart(11)} ${String(s.groundWorst).padStart(6)} ${String(s.mirror).padStart(7)}   ${s.at}`);
    writeFileSync(join(out, 'seams.json'), JSON.stringify(seams, null, 1));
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

/** Says how large the picture is printed (PNG pHYs chunk). */
function withDpi(png, dpi) {
  const data = Buffer.alloc(21), ppm = Math.round(dpi / 0.0254);
  data.writeUInt32BE(9, 0); data.write('pHYs', 4, 'latin1'); data.writeUInt32BE(ppm, 8); data.writeUInt32BE(ppm, 12); data[16] = 1;
  let c = 0xffffffff;
  for (const b of data.subarray(4, 17)) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; }
  data.writeUInt32BE((c ^ 0xffffffff) >>> 0, 17);
  return Buffer.concat([png.subarray(0, 33), data, png.subarray(33)]);
}
