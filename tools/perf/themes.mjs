// Pictures and numbers of the game's own table (src/table) in each look. Dev only.
//
//   node tools/perf/themes.mjs --out <dir> [--themes printed,colony] [--shots late,near,mid,ghost,...]
//     [--size 1600x1000] [--dsf 1] [--numbers] [--root <another copy of the repository>]
// Shots: late (whole late board), near (its densest part), mid, end (a game of dev/table.html), ghost,
//   bad (a ghost that is not allowed), route, targets, reveal, flip, transition, preview, turn, tele.
// --numbers: draw calls and triangles of the late board far and near, and the longest frame when a
//   belt is laid and a piece is placed.
// Its own server and browser, like tools/designs/shoot.mjs.

import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { createServer as netServer } from 'node:net';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const root = resolve(arg('root', '.')), out = resolve(arg('out', '.')), numbers = process.argv.includes('--numbers');
const themes = arg('themes', 'printed,survey,mainboard,colony,frost').split(','), shots = arg('shots', numbers ? '' : 'late,near,mid,ghost,route,targets,reveal,transition').split(',').filter(Boolean);
const [w, h] = arg('size', '1600x1000').split('x').map(Number);
mkdirSync(out, { recursive: true });
const freePort = () => new Promise((ok) => { const s = netServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const cacheDir = join(tmpdir(), `vite-themes-${process.pid}`);
const server = await createServer({ root, configFile: false, base: './', cacheDir, logLevel: 'error', define: { __APP_VERSION__: '"dev"' }, optimizeDeps: { noDiscovery: true, include: ['three'] }, server: { port: await freePort(), host: '127.0.0.1', watch: null, hmr: false } });
await server.listen();
const url = `http://127.0.0.1:${server.config.server.port}/dev`;
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
let bad = false;
const open = async (address, ready) => {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: Number(arg('dsf', 1)) });
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log(`  page ${m.type()}: ${m.text().slice(0, 900)}`); });
  page.on('pageerror', e => { bad = true; console.log(`  page error: ${e.stack?.slice(0, 900)}`); });
  await page.goto(`${url}/${address}`);
  await page.waitForFunction(ready, null, { timeout: 120000 });
  return page;
};
/** Waits until nothing is left to build and two frames have passed. */
const settle = (page) => page.evaluate(async () => { const t = window.__shot?.table ?? window.__harness.table; for (let i = 0; i < 400 && (t.look?.().waiting ?? 0) > 0; i++) await new Promise(r => setTimeout(r, 25)); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); });
const snap = async (page, name) => { await settle(page); await page.screenshot({ path: join(out, `${name}.png`) }); console.log(`${name}.png`); };

try {
  for (const theme of themes) {
    if (numbers || shots.includes('late') || shots.includes('near') || shots.includes('turn')) {
      const page = await open(`spaghetti.html?show=table&theme=${theme}`, () => window.__ready === true);
      await settle(page);
      if (numbers) {
        const r = await page.evaluate(async () => {
          const s = window.__shot; if (!s.game) { const m = await import('/src/play/__tests__/spaghettiFixture.ts'); s.game = m.buildSpaghetti(m.RECIPE).room.game; }
          const t = s.table, frame = () => new Promise(r => requestAnimationFrame(r));
          const idle = async () => { for (let i = 0; i < 800 && (t.look?.().pending ?? 0) > 0; i++) await new Promise(r => setTimeout(r, 25)); };
          const count = () => { t.renderNow(); const x = t.stats(); return `${x.mainCalls} calls, ${x.mainTriangles} triangles (with shadow ${x.calls} / ${x.triangles})`; };
          await idle();
          const far = count();
          const whole = await (async () => { const g = s.game; return `${g.board.length} pieces, ${g.belts.length} belts`; })();
          // The longest stretch the page was busy after each of these.
          const busy = async (act, ms = 900) => {
            let last = performance.now(), worst = 0, on = true;
            const c = new MessageChannel();
            c.port1.onmessage = () => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; if (on) c.port2.postMessage(0); };
            await frame(); last = performance.now(); c.port2.postMessage(0);
            act();
            await new Promise(r => setTimeout(r, ms));
            on = false;
            return Math.round(worst);
          };
          const lay = async () => {
            const g = s.game, out = [];
            for (let k = 0; k < 5; k++) {
              const belt = g.belts[g.belts.length - 1 - k * 7];
              t.setGame({ ...g, belts: g.belts.filter(b => b !== belt) }); await new Promise(r => setTimeout(r, 500)); await idle();
              out.push(await busy(() => t.animateTo(g, [{ kind: 'belt', beltId: belt.id, at: 0, dur: 260 }])));
            }
            return out.join(' ');
          };
          const place = async () => {
            const g = s.game, p = [...g.board].reverse().find(x => x.type !== 'mine' && x.type !== 'blank' && !g.belts.some(b => b.pieceId === x.id)) ?? g.board[g.board.length - 1];
            t.setGame({ ...g, board: g.board.filter(b => b !== p), belts: g.belts.filter(b => b.pieceId !== p.id) }); await new Promise(r => setTimeout(r, 500)); await idle();
            return busy(() => t.animateTo(g, [{ kind: 'place', pieceId: p.id, stack: null, at: 0, dur: 520 }]));
          };
          const layFar = await lay(), placeFar = await place();
          await s.frame({ piece: s.areas()[0].pieceId, tiles: 12 }); await idle();
          const near = count(), layNear = await lay(), placeNear = await place();
          await s.whole(); await idle();
          const again = await busy(() => { s.zoom(3); }, 1500);
          return { whole, themeMs: s.themeMs, far, near, 'lay a belt, far (ms, 5 times)': layFar, near2: layNear, 'place a piece far, near': `${placeFar}, ${placeNear}`, 'zoom far to near': again, look: (() => { const x = t.look?.().report?.(); return x && { ...x, costs: undefined }; })(), costs: t.look?.().report?.()?.costs };
        });
        console.log(`\n${theme}`); for (const [k, v] of Object.entries(r)) if (k !== 'costs') console.log(`  ${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);
        if (r.costs) { console.log('  built                          n   design ms   table ms  slowest  triangles (most)'); for (const [k, c] of Object.entries(r.costs).sort()) console.log(`  ${k.padEnd(28)}${String(c.n).padStart(4)}${(c.design / c.n).toFixed(1).padStart(12)}${(c.table / c.n).toFixed(1).padStart(11)}${c.worst.toFixed(1).padStart(9)}${String(c.triangles).padStart(11)}`); }
      }
      if (shots.includes('late')) { await page.evaluate(() => window.__shot.whole()); await snap(page, `${theme}-late`); }
      if (shots.includes('near')) { await page.evaluate(() => { const s = window.__shot; return s.frame({ piece: s.areas()[0].pieceId, tiles: 12 }); }); await snap(page, `${theme}-near`); }
      if (shots.includes('turn')) { await page.evaluate(async () => { await window.__shot.turn(2); }); await snap(page, `${theme}-turn`); }
      await page.close();
    }
    const game = async (name, query, act) => {
      if (!shots.includes(name)) return;
      const page = await open(`table.html?hud=0&theme=${theme}&bot=greedy&seed=7&${query}`, () => window.__ready === true);
      if (act) await page.evaluate(act);
      await snap(page, `${theme}-${name}`);
      await page.close();
    };
    await game('mid', 'round=9');
    await game('end', 'end=1');
    await game('ghost', 'round=6&stop=place&ghost=1&targets=1&zoom=2.2&focus=ghost');
    await game('bad', 'round=6&stop=place&zoom=2', () => { const x = window.__harness, g = x.game.state, r = x.revealedStack(g), p = g.board.find(q => q.type === 'blank'); x.table.setGhost({ pieceType: g.stacks[r].pieces[0].type, q: p.coord.q, r: p.coord.r, rotation: 1, valid: false }); });
    await game('route', 'round=9&zoom=1.6', () => { window.__harness.showRoute(4); });
    await game('targets', 'round=9&targets=1&zoom=1.6');
    await game('tele', 'round=9&teleporters=1&materials=1&zoom=2.4');
    await game('reveal', 'round=8&stop=place');
    await game('preview', 'round=8&stop=place&zoom=1.6', () => { const x = window.__harness; x.previewPiece(1); const b = x.game.state.board.find(p => p.type !== 'mine' && p.type !== 'blank'); x.previewMeeple(2, b.id, null); x.previewMeeple(3, 'mine-1', 1); return new Promise(r => setTimeout(r, 900)); });
    await game('transition', 'round=9&zoom=1.6', async () => {
      const x = window.__harness, t = x.table;
      for (let i = 0; i < 60; i++) {
        const before = x.game.state; if (!x.game.step()) break;
        const plan = x.planTransition(before, x.game.state, []);
        if (!plan.steps.some(s => s.kind === 'flow' || s.kind === 'belt' || s.kind === 'place')) { t.setGame(x.game.state); continue; }
        t.animateTo(x.game.state, plan.steps, 6);
        await new Promise(r => setTimeout(r, plan.baseMs * 3));
        return;
      }
    });
    await game('flip', 'round=8', async () => {
      const x = window.__harness, t = x.table;
      for (let i = 0; i < 80; i++) { const had = x.revealedStack(x.game.state); if (!x.game.step()) break; t.setGame(x.game.state); if (had === null && x.revealedStack(x.game.state) !== null) { await new Promise(r => setTimeout(r, 200)); return; } }
    });
  }
} catch (e) { bad = true; console.error(e); } finally {
  await browser.close().catch(() => {});
  await server.close().catch(() => {});
  rmSync(cacheDir, { recursive: true, force: true });
}
process.exit(bad ? 1 : 0);
