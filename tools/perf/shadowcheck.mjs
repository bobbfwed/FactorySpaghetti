// Battery check (December 2026): a frame where only the camera moved reuses the shadow map (table.ts).
// This checks that the picture is the same as with a freshly drawn shadow map: the busiest board is
// panned and zoomed with a finger (those frames reuse it), screenshotted, then redrawn with a new
// shadow map (Table.renderNow) and screenshotted again; the two pictures are compared pixel by pixel
// in the page. Dev only. Usage: node tools/perf/shadowcheck.mjs [--build=after] [--state=heavy] [--port=5185]
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const build = arg('build', 'after'), state = arg('state', 'heavy'), port = Number(arg('port', 5185));
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${port}/${build}/?debug`);
  await page.waitForFunction(() => window.__app);
  await page.evaluate(async (s) => { __app.setName('Me'); await __app.loadSaveText(s, 'file'); await __app.hostResume(); }, readFileSync(`tools/perf/out/${state}.json`, 'utf8'));
  await page.waitForFunction(() => __app.room && __app.room.hold, null, { timeout: 30000 });
  await page.evaluate(() => __app.continueGame());
  await page.waitForFunction(() => window.__game && __game.table && __game.drained, null, { timeout: 60000 });
  await page.waitForTimeout(2000);
  // The portals stand still for the comparison (their swirl moves with the clock).
  await page.evaluate(() => __game.table.setPortalMotion(false));
  await page.waitForTimeout(300);
  const cdp = await ctx.newCDPSession(page);
  const box = await page.evaluate(() => { const r = document.querySelector('canvas.shared-table').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.4 }; });
  // A pan, then a pinch: camera-only frames.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y }] });
  for (let i = 1; i <= 20; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + i * 4, y: box.y + i * 2 }] }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(100);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x - 40, y: box.y }, { x: box.x + 40, y: box.y }] });
  for (let i = 1; i <= 15; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x - 40 - i * 3, y: box.y }, { x: box.x + 40 + i * 3, y: box.y }] }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(600);
  // The picture on the screen as the camera-only frames left it, then after a redraw with a fresh
  // shadow map from the same camera; compared in the page (decoded, pixel by pixel).
  const shot = async () => (await page.screenshot({ clip: { x: 0, y: 0, width: 390, height: 844 } })).toString('base64');
  const reused = await shot();
  await page.evaluate(() => __game.table.renderNow());
  await page.waitForTimeout(200);
  const fresh = await shot();
  const diff = await page.evaluate(async ([a, b]) => {
    const load = async (s) => {
      const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
      const c = new OffscreenCanvas(bm.width, bm.height);
      const g = c.getContext('2d');
      g.drawImage(bm, 0, 0);
      return g.getImageData(0, 0, bm.width, bm.height).data;
    };
    const x = await load(a), y = await load(b);
    let n = 0, max = 0;
    for (let i = 0; i < x.length; i += 4) {
      const d = Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2]));
      if (d > 0) n++;
      if (d > max) max = d;
    }
    return { pixels: x.length / 4, differing: n, maxDiff: max };
  }, [reused, fresh]);
  console.log(JSON.stringify({ build, ...diff }));
} finally {
  await browser.close();
}
