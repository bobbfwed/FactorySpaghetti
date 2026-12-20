// Battery check (December 2026): what one picture of the busiest board costs under different
// graphics settings, with phone-sized screenshots to judge by eye. Dev only. The game is not
// changed: the WebGL context's settings and the pixel ratio the table reads are overridden in the
// page before it loads.
//   frame ms   a full redraw forced to finish (Table.renderNow: the shadow map and the picture,
//              twice; then one pixel read back, which waits for the graphics chip), median of N
//   cpu ms     the time renderNow's last draw call took on the processor (TableStats.frameMs)
//   canvas     the canvas's size in device pixels; Mpx/frame: the pixels of one picture
// Variants (by name): today (antialias on, ratio 2, high-performance), default (the same with
// powerPreference 'default'), low (with 'low-power'), noaa (antialias off, ratio 2), r15
// (antialias on, ratio 1.5).
// A desktop graphics card cannot stand in for a phone's: only the differences between variants mean
// something here, and only roughly.
//
// Usage: node tools/perf/frametime.mjs [--build=after] [--state=heavy] [--n=40] [--variants=a,b]
//          [--shots=dir] [--w=390] [--h=844] [--dpr=3] [--port=5185]
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync } from 'node:fs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const build = arg('build', 'after');
const state = arg('state', 'heavy');
const N = Number(arg('n', 40));
const port = Number(arg('port', 5185));
const shots = arg('shots', '');
const W = Number(arg('w', 390)), H = Number(arg('h', 844)), DPR = Number(arg('dpr', 3));
const VARIANTS = {
  today: { pp: 'high-performance', aa: true, ratio: null },
  default: { pp: 'default', aa: true, ratio: null },
  low: { pp: 'low-power', aa: true, ratio: null },
  noaa: { pp: 'high-performance', aa: false, ratio: null },
  r15: { pp: 'high-performance', aa: true, ratio: 1.5 },
};
const names = arg('variants', Object.keys(VARIANTS).join(',')).split(',');

const init = (v) => `(() => {
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, attrs) {
    if ((kind === 'webgl2' || kind === 'webgl') && attrs) attrs = { ...attrs, powerPreference: ${JSON.stringify(v.pp)}, antialias: ${v.aa} };
    return gc.call(this, kind, attrs);
  };
  ${v.ratio !== null ? `Object.defineProperty(window, 'devicePixelRatio', { get: () => ${v.ratio}, configurable: true });` : ''}
})()`;

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const rows = [];
try {
  for (let rep = 0; rep < 3; rep++) {
    for (const name of names) {
      const v = VARIANTS[name];
      const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      await page.addInitScript(init(v));
      await page.goto(`http://127.0.0.1:${port}/${build}/?debug`);
      await page.waitForFunction(() => window.__app);
      await page.evaluate(async (s) => { __app.setName('Me'); await __app.loadSaveText(s, 'file'); await __app.hostResume(); }, readFileSync(`tools/perf/out/${state}.json`, 'utf8'));
      await page.waitForFunction(() => __app.room && __app.room.hold, null, { timeout: 30000 });
      await page.evaluate(() => __app.continueGame());
      await page.waitForFunction(() => window.__game && __game.table && __game.drained, null, { timeout: 60000 });
      await page.waitForTimeout(2500);
      const r = await page.evaluate((n) => {
        const c = document.querySelector('canvas.shared-table');
        const gl = c.getContext('webgl2');
        const px = new Uint8Array(4);
        const times = [];
        for (let i = 0; i < n + 5; i++) {
          const t0 = performance.now();
          __game.table.renderNow();
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          if (i >= 5) times.push(performance.now() - t0);
        }
        times.sort((a, b) => a - b);
        const attrs = gl.getContextAttributes();
        return { ms: times[times.length >> 1], cpu: __game.table.stats().frameMs, w: c.width, h: c.height, aa: attrs.antialias, pp: attrs.powerPreference, calls: __game.table.stats().calls };
      }, N);
      rows.push({ name, rep, ...r });
      console.log(JSON.stringify({ name, rep, ...r }));
      if (shots && rep === 0) {
        mkdirSync(shots, { recursive: true });
        await page.screenshot({ path: `${shots}/${state}-${name}-${W}x${H}.png` });
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1]; };
console.log('\n| variant | antialias | powerPreference | canvas | Mpx/frame | frame ms (median of 3 runs) | cpu ms |');
console.log('|---|---|---|---|---:|---:|---:|');
for (const name of names) {
  const rs = rows.filter((r) => r.name === name);
  if (!rs.length) continue;
  const r = rs[0];
  console.log(`| ${name} | ${r.aa ? 'on' : 'off'} | ${r.pp} | ${r.w}x${r.h} | ${(r.w * r.h / 1e6).toFixed(2)} | ${med(rs.map((x) => x.ms)).toFixed(2)} | ${med(rs.map((x) => x.cpu)).toFixed(2)} |`);
}
