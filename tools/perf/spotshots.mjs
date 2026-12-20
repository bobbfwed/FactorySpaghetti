// Battery check (December 2026): phone-sized screenshots of moving screens, to look at by eye after
// changes to the drawing (the start menu's backdrop, a solo game with bots playing every seat:
// pieces placed, belts, dice, the camera). Dev only.
// Usage: node tools/perf/spotshots.mjs [--build=after] [--out=dir] [--port=5185]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const build = arg('build', 'after'), out = arg('out', 'tools/perf/out/shots'), port = Number(arg('port', 5185));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${port}/${build}/?debug`);
  await page.waitForFunction(() => window.__app);
  await page.waitForFunction(() => document.documentElement.classList.contains('bd-on'), null, { timeout: 60000 }).catch(() => {});
  for (let i = 0; i < 3; i++) { await page.waitForTimeout(2500); await page.screenshot({ path: `${out}/${build}-menu-${i}.png` }); }
  await page.evaluate(async () => { __app.setName('Me'); await __app.solo(); await __app.configure({ intro: false }); await __app.start(); });
  await page.waitForFunction(() => __app.screen === 'game' && window.__game && __game.table, null, { timeout: 60000 });
  await page.evaluate(() => __app.toggleAutoplay());
  for (let i = 0; i < 8; i++) { await page.waitForTimeout(1500); await page.screenshot({ path: `${out}/${build}-bots-${i}.png` }); }
} finally {
  await browser.close();
}
