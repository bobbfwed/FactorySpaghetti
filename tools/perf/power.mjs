// Battery check (December 2026): a phone's battery cannot be read from here, so this measures the
// stand-ins scene by scene, in headless Chrome made to look like a phone (390 x 844 CSS pixels, 3
// device pixels per CSS pixel, touch). Method after No Receipt, No Mercy's tools/perf/power.mjs.
// Nothing is touched while a scene is measured. Counters, a second:
//   frames     table pictures drawn (WebGL draw calls grouped by the task that made them)
//   shadow     of those, frames that also redrew the shadow map (drew into a framebuffer of its own)
//   calls, tris   WebGL draw calls and triangles
//   Mpx        canvas pixels drawn (backing size x frames; the shadow map not counted)
//   raf        requestAnimationFrame callbacks (each one wakes the page, drawn or not)
//   timers     setTimeout / setInterval callbacks that fired (by delay: --timers=1 lists them)
//   audio      the audio context's state at the end, and audio nodes made a second
//   net        messages this page sent: session messages and beats (the test transport's own pings
//              are counted apart: the internet transport has no such thing, it beats every 2 s)
//   comp       frames the compositor drew (from a 3 s trace after the measurement; the whole browser,
//              so CSS animations count too, and a two-page scene counts both pages)
//   busy       share of the main thread's time spent working (an indication only)
//   gpu        processor ms a second of the browser's graphics process (all pages; an indication)
//   util       processor ms a second of the browser's utility processes (the audio service among them)
//   anims      CSS / Web animations running at the end (a loop is marked (loop))
// Scenes (the app is driven through its debug hook, ?debug; games come from tools/perf/states.ts):
//   menu, lobby, onlineWait (a 2-person game, the other player's turn), onlineOwn (the same game, your
//   roll; measured at the same time), solo (a new solo game, your move, idle), drag (the same, a finger
//   panning the table for the whole time), bots (a solo game with a bot playing your seat too), teleporter
//   (a board with a Teleporter, your roll), heavy (the busiest board), intro (the introduction at a game
//   start), paused (a solo game paused), hiddenSolo / hiddenOnline (the page hidden: simulated, see
//   below), text (the text view, a solo game, your move), soloWide / teleporterWide (844 x 390).
// A hidden page: headless Chrome keeps every page visible, so the page is told it is hidden
// (document.visibilityState and the visibilitychange event) and its requestAnimationFrame callbacks
// are held back, as a real browser does; what the game's own code then does is what is measured.
//
// Usage: node tools/perf/power.mjs [--builds=before,after] [--scenes=a,b] [--reps=3] [--secs=20]
//          [--settle=6] [--port=5185] [--md=file] [--json=file] [--timers=1]
//   Needs the server: node tools/perf/serve.mjs 5185 (serves /before/ and /after/).
//   --pp=default|high-performance|low-power, --aa=0|1, --dpr=N override the table's WebGL context
//   and pixel ratio in the page (for comparisons; the game is not changed).
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const ALL = ['menu', 'lobby', 'onlineWait', 'solo', 'drag', 'bots', 'teleporter', 'heavy', 'intro', 'paused', 'hiddenSolo', 'hiddenOnline', 'text', 'soloWide', 'teleporterWide'];
const scenes = arg('scenes', ALL.join(',')).split(',').filter(Boolean);
const builds = arg('builds', 'before').split(',').filter(Boolean);
const reps = Number(arg('reps', 3));
const secs = Number(arg('secs', 20));
const settle = Number(arg('settle', 6));
const port = Number(arg('port', 5185));
const showTimers = arg('timers', '0') === '1';
const doTrace = arg('trace', '1') === '1';
const pp = arg('pp', null), aa = arg('aa', null), dprOverride = arg('dpr', null);
const base = (build) => `http://127.0.0.1:${port}/${build}/`;
const save = (name) => readFileSync(`tools/perf/out/${name}.json`, 'utf8');

/** Counters set up in the page before any of its own code runs. */
const INIT = `(() => {
  const pw = window.__pw = { raf: 0, frames: 0, shadow: 0, calls: 0, tris: 0, nodes: 0, ctxs: [], timers: {}, net: { session: 0, beat: 0, ping: 0, bytes: 0, rtc: 0 }, px: 0, held: [] };
  let inTask = false, fbThisTask = false;
  const endTask = () => { inTask = false; fbThisTask = false; };
  const onDraw = (mode, count, inst) => {
    pw.calls++;
    if (mode === 4) pw.tris += Math.floor(count / 3) * (inst || 1);
    if (!inTask) {
      inTask = true; pw.frames++;
      const c = document.querySelector('canvas.shared-table');
      if (c) pw.px += c.width * c.height;
      queueMicrotask(() => { if (fbThisTask) pw.shadow++; endTask(); });
    }
  };
  for (const P of [window.WebGL2RenderingContext && WebGL2RenderingContext.prototype, window.WebGLRenderingContext && WebGLRenderingContext.prototype]) {
    if (!P) continue;
    const de = P.drawElements, da = P.drawArrays, dei = P.drawElementsInstanced, dai = P.drawArraysInstanced, dre = P.drawRangeElements, bf = P.bindFramebuffer;
    P.drawElements = function (m, c, t, o) { onDraw(m, c); return de.call(this, m, c, t, o); };
    P.drawArrays = function (m, f, c) { onDraw(m, c); return da.call(this, m, f, c); };
    if (dei) P.drawElementsInstanced = function (m, c, t, o, n) { onDraw(m, c, n); return dei.call(this, m, c, t, o, n); };
    if (dai) P.drawArraysInstanced = function (m, f, c, n) { onDraw(m, c, n); return dai.call(this, m, f, c, n); };
    if (dre) P.drawRangeElements = function (m, s, e, c, t, o) { onDraw(m, c); return dre.call(this, m, s, e, c, t, o); };
    P.bindFramebuffer = function (t, fb) { if (fb) fbThisTask = true; return bf.call(this, t, fb); };
  }
  // The WebGL context the table asks for, overridden for comparisons (--pp, --aa).
  const PP = ${JSON.stringify(pp)}, AA = ${JSON.stringify(aa)};
  if (PP !== null || AA !== null) {
    const gc = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, attrs) {
      if ((kind === 'webgl2' || kind === 'webgl') && attrs) {
        attrs = { ...attrs };
        if (PP !== null) attrs.powerPreference = PP;
        if (AA !== null) attrs.antialias = AA === '1';
      }
      return gc.call(this, kind, attrs);
    };
  }
  const DPR = ${JSON.stringify(dprOverride)};
  if (DPR !== null) Object.defineProperty(window, 'devicePixelRatio', { get: () => Number(DPR), configurable: true });
  // A hidden page: held animation frames, as a real browser holds them.
  let hidden = false;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    if (hidden) { pw.held.push(cb); return -1; }
    return raf((t) => { pw.raf++; cb(t); });
  };
  pw.hide = (on) => {
    hidden = on;
    Object.defineProperty(document, 'visibilityState', { get: () => (on ? 'hidden' : 'visible'), configurable: true });
    Object.defineProperty(document, 'hidden', { get: () => on, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    if (!on) { const h = pw.held.splice(0); for (const cb of h) window.requestAnimationFrame(cb); }
  };
  const STACKS = ${JSON.stringify(arg('stacks', '0') === '1')};
  const where = () => (STACKS ? ' @' + ((new Error().stack || '').split('\\n').slice(3, 6).map((x) => x.trim().replace(/^at /, '').replace(/https?:\\/\\/[^/]+\\/[^/]+\\/assets\\//, '')).join(' < ')) : '');
  const count = (k) => { pw.timers[k] = (pw.timers[k] || 0) + 1; };
  const st = window.setTimeout, si = window.setInterval;
  window.setTimeout = function (fn, ms, ...a) { const k = String(Math.round(Number(ms) || 0)) + where(); return st.call(window, typeof fn === 'function' ? (...b) => { count(k); return fn(...b); } : fn, ms, ...a); };
  window.setInterval = function (fn, ms, ...a) { const k = 'i' + Math.round(Number(ms) || 0) + where(); return si.call(window, typeof fn === 'function' ? (...b) => { count(k); return fn(...b); } : fn, ms, ...a); };
  const AC = window.AudioContext;
  if (AC) {
    window.AudioContext = class extends AC { constructor(...a) { super(...a); pw.ctxs.push(this); } };
    const P = (window.BaseAudioContext || AC).prototype;
    for (const k of Object.getOwnPropertyNames(P)) {
      if (!k.startsWith('create')) continue;
      const d = Object.getOwnPropertyDescriptor(P, k);
      if (!d || typeof d.value !== 'function') continue;
      const f = d.value;
      P[k] = function (...a) { pw.nodes++; return f.apply(this, a); };
    }
  }
  const pm = BroadcastChannel.prototype.postMessage;
  BroadcastChannel.prototype.postMessage = function (w) {
    try {
      const n = JSON.stringify(w).length;
      if (w && w.k === 'ping') pw.net.ping++;
      else if (w && w.k === 'msg' && w.d && w.d.t === '~beat') { pw.net.beat++; pw.net.bytes += n; }
      else { pw.net.session++; pw.net.bytes += n; }
    } catch {}
    return pm.call(this, w);
  };
  if (window.RTCDataChannel) {
    const s = RTCDataChannel.prototype.send;
    RTCDataChannel.prototype.send = function (d) { pw.net.rtc++; return s.call(this, d); };
  }
})()`;

const READ = `(() => {
  const c = document.querySelector('canvas.shared-table');
  const ctx = __pw.ctxs[__pw.ctxs.length - 1];
  return {
    raf: __pw.raf, frames: __pw.frames, shadow: __pw.shadow, calls: __pw.calls, tris: __pw.tris, px: __pw.px, nodes: __pw.nodes,
    timers: { ...__pw.timers }, net: { ...__pw.net },
    canvas: c ? [c.width, c.height] : null, audio: ctx ? ctx.state : 'none',
    screen: window.__app ? __app.screen : '', vis: document.visibilityState,
    held: __pw.held.length,
    anims: document.getAnimations().filter((a) => a.playState === 'running').map((a) => {
      const t = a.effect && a.effect.target;
      const what = t ? (t.className && typeof t.className === 'string' ? t.className.split(' ')[0] : t.tagName) : '?';
      return (a.animationName || a.transitionProperty || 'anim') + '@' + what + (a.effect && a.effect.getTiming().iterations === Infinity ? '(loop)' : '');
    }),
  };
})()`;

const LAUNCH = { channel: 'chrome', headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newPage(ctx, build, query = '') {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { page.__errors = (page.__errors || []).concat(e.message); });
  page.on('dialog', (d) => d.accept().catch(() => {}));
  await page.addInitScript(INIT);
  await page.goto(`${base(build)}?debug${query}`);
  await page.waitForFunction(() => window.__app, null, { timeout: 30000 });
  await page.bringToFront();
  return page;
}

/** A synthetic press, so the page's audio may start (the browser is told no gesture is needed). */
const unlock = (page) => page.evaluate(() => { window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); });
const waitScreen = (page, s, ms = 30000) => page.waitForFunction((x) => __app.screen === x, s, { timeout: ms });
const waitTable = (page, ms = 60000) => page.waitForFunction(() => window.__game && __game.table && __game.drained, null, { timeout: ms });

async function soloFromSave(ctx, build, name, query = '') {
  const page = await newPage(ctx, build, query);
  await page.evaluate(async (s) => { __app.setName('Me'); await __app.loadSaveText(s, 'file'); await __app.hostResume(); }, save(name));
  await page.waitForFunction(() => __app.room && __app.room.hold, null, { timeout: 30000 });
  await page.evaluate(() => __app.continueGame());
  await waitScreen(page, 'game');
  if (!query.includes('view=text')) await waitTable(page);
  await unlock(page);
  return page;
}

async function newSolo(ctx, build, query = '', intro = false) {
  const page = await newPage(ctx, build, query);
  // The solo set-up waits in its lobby for Start; "Start with the introduction" is set there.
  await page.evaluate(async (i) => { __app.setName('Me'); await __app.solo(); await __app.configure({ intro: i }); await __app.start(); }, intro);
  await waitScreen(page, 'game');
  if (!query.includes('view=text') && !intro) await waitTable(page);
  await unlock(page);
  return page;
}

/** Your move in a new solo game (the bots before you have played and their animations ended). */
async function waitOwnMove(page, ms = 60000) {
  await page.waitForFunction(() => {
    const r = __app.room, g = r && r.game;
    if (!g) return false;
    return (!window.__game || (__game.drained && !__game.table?.isAnimating())) && g.turnOrder[g.activePlayerIndex] === __app.mySeat && g.pendingFactoryOps.length === 0;
  }, null, { timeout: ms, polling: 250 });
}

async function onlinePair(ctx, build) {
  const host = await newPage(ctx, build, '&t=local');
  await host.evaluate(async (s) => { __app.setName('Me'); await __app.loadSaveText(s, 'file'); await __app.hostResume(); }, save('online'));
  await host.waitForFunction(() => __app.room && __app.room.code, null, { timeout: 30000 });
  const code = await host.evaluate(() => __app.room.code);
  const guest = await newPage(ctx, build, '&t=local');
  await guest.evaluate(async (c) => { __app.setName('Friend1'); await __app.join(c); }, code);
  await guest.waitForFunction(() => __app.mySeat === 1, null, { timeout: 30000 });
  await host.evaluate(() => __app.continueGame());
  await waitScreen(host, 'game'); await waitScreen(guest, 'game');
  await waitTable(host); await waitTable(guest);
  await unlock(host); await unlock(guest);
  return { host, guest };
}

/** Sets a scene up; returns the pages to measure (name -> page) and the pages to close. */
async function setUp(scene, build, browser) {
  const wide = scene.endsWith('Wide');
  const ctx = await browser.newContext({ viewport: wide ? { width: 844, height: 390 } : { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const out = { ctx, measure: {}, during: null };
  switch (scene) {
    case 'menu': {
      const p = await newPage(ctx, build);
      await unlock(p);
      await p.waitForFunction(() => document.documentElement.classList.contains('bd-on'), null, { timeout: 60000 }).catch(() => {});
      out.measure.menu = p; break;
    }
    case 'lobby': {
      const p = await newPage(ctx, build, '&t=local');
      await p.evaluate(async () => { __app.setName('Me'); await __app.host(); });
      await waitScreen(p, 'lobby');
      await unlock(p);
      out.measure.lobby = p; break;
    }
    case 'onlineWait': case 'hiddenOnline': {
      const { host, guest } = await onlinePair(ctx, build);
      if (scene === 'hiddenOnline') { await guest.evaluate(() => __pw.hide(true)); out.measure.hiddenOnline = guest; out.extra = host; break; }
      out.measure.onlineWait = guest; out.measure.onlineOwn = host; break;
    }
    case 'solo': case 'soloWide': case 'paused': case 'hiddenSolo': case 'drag': case 'text': {
      const p = await newSolo(ctx, build, scene === 'text' ? '&view=text' : '');
      await waitOwnMove(p);
      if (scene === 'paused') await p.evaluate(() => __app.pause());
      if (scene === 'hiddenSolo') await p.evaluate(() => __pw.hide(true));
      if (scene === 'drag') out.during = (stop) => drag(p, stop);
      out.measure[scene] = p; break;
    }
    case 'bots': {
      const p = await newSolo(ctx, build);
      await p.evaluate(() => __app.toggleAutoplay());
      out.measure.bots = p; break;
    }
    case 'teleporter': case 'teleporterWide': case 'heavy': {
      const p = await soloFromSave(ctx, build, scene === 'heavy' ? 'heavy' : 'teleporter');
      out.measure[scene] = p; break;
    }
    case 'intro': {
      const p = await newSolo(ctx, build, '', true);
      await p.waitForFunction(() => document.querySelector('.intro-host *'), null, { timeout: 30000 });
      out.measure.intro = p; break;
    }
    default: throw new Error(`unknown scene ${scene}`);
  }
  return out;
}

/** A finger panning the table to and fro, about 60 moves a second, until stop() is true. */
async function drag(page, stop) {
  const cdp = await page.context().newCDPSession(page);
  const box = await page.evaluate(() => { const r = document.querySelector('canvas.shared-table').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.4 }; });
  const at = (t) => ({ x: Math.round(box.x + Math.sin(t / 400) * 80), y: Math.round(box.y + Math.cos(t / 530) * 40) });
  const t0 = Date.now();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0)] });
  while (!stop()) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(Date.now() - t0)] });
    await sleep(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

let browserCdp = null;
/** Processor time (s) the browser's processes of one type have used ('GPU': drawing and compositing for every page; 'utility': among others the audio service). */
async function procTime(type) {
  try {
    const r = await browserCdp.send('SystemInfo.getProcessInfo');
    return r.processInfo.filter((p) => p.type === type).reduce((s, p) => s + p.cpuTime, 0);
  } catch { return null; }
}
const gpuTime = () => procTime('GPU');

async function compositorFrames(cdp) {
  let n = 0;
  const names = {};
  const onData = (m) => { for (const e of m.value) { if (e.name === 'DrawFrame' && e.ph !== 'E') n++; names[e.name] = (names[e.name] || 0) + 1; } };
  cdp.on('Tracing.dataCollected', onData);
  const done = new Promise((ok) => { cdp.on('Tracing.tracingComplete', ok); setTimeout(ok, 15000); });
  await cdp.send('Tracing.start', { traceConfig: { includedCategories: ['disabled-by-default-devtools.timeline.frame'] }, transferMode: 'ReportEvents' });
  const t = Date.now();
  await sleep(3000);
  await cdp.send('Tracing.end');
  await done;
  cdp.off('Tracing.dataCollected', onData);
  if (process.env.PWDEBUG) console.log(JSON.stringify(names));
  return +(n / ((Date.now() - t) / 1000)).toFixed(1);
}

async function measure(pages, during) {
  const names = Object.keys(pages);
  const cdps = {};
  for (const n of names) { cdps[n] = await pages[n].context().newCDPSession(pages[n]); await cdps[n].send('Performance.enable'); }
  const metric = async (n) => Object.fromEntries((await cdps[n].send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const a = {}, ra = {};
  const ga = await gpuTime(), ua = await procTime('utility');
  for (const n of names) { a[n] = await metric(n); ra[n] = await pages[n].evaluate(READ); }
  const t0 = Date.now();
  let stopped = false;
  const bg = during ? during(() => stopped) : null;
  await sleep(secs * 1000);
  stopped = true;
  if (bg) await bg;
  const dt = (Date.now() - t0) / 1000;
  const b0 = {}, rb0 = {};
  for (const n of names) { b0[n] = await metric(n); rb0[n] = await pages[n].evaluate(READ); }
  const gb = await gpuTime(), ub = await procTime('utility');
  const gpu = ga !== null && gb !== null ? +(((gb - ga) / ((Date.now() - t0) / 1000)) * 1000).toFixed(0) : '';
  const util = ua !== null && ub !== null ? +(((ub - ua) / ((Date.now() - t0) / 1000)) * 1000).toFixed(1) : '';
  // Frames the compositor drew (CSS animations included): a short trace afterwards. The trace covers
  // the whole browser, so a scene of two pages gets the two pages' frames together.
  const comp = {};
  if (doTrace) { const c = await compositorFrames(cdps[names[0]]); for (const n of names) comp[n] = c; }
  const rows = {};
  for (const n of names) {
    const b = b0[n], rb = rb0[n];
    const per = (x, y) => (y - x) / dt;
    const timers = {};
    for (const k of Object.keys(rb.timers)) { const d = (rb.timers[k] - (ra[n].timers[k] || 0)) / dt; if (d > 0) timers[k] = +d.toFixed(2); }
    rows[n] = {
      screen: rb.screen, vis: rb.vis,
      frames: +per(ra[n].frames, rb.frames).toFixed(1),
      shadow: +per(ra[n].shadow, rb.shadow).toFixed(1),
      raf: +per(ra[n].raf, rb.raf).toFixed(1),
      comp: comp[n] ?? '',
      calls: Math.round(per(ra[n].calls, rb.calls)),
      ktris: +(per(ra[n].tris, rb.tris) / 1000).toFixed(0),
      Mpx: +(per(ra[n].px, rb.px) / 1e6).toFixed(1),
      canvas: rb.canvas ? `${rb.canvas[0]}x${rb.canvas[1]}` : '-',
      timers: +Object.values(timers).reduce((s, v) => s + v, 0).toFixed(1),
      timerList: timers,
      audio: rb.audio,
      nodes: +per(ra[n].nodes, rb.nodes).toFixed(1),
      net: +per(ra[n].net.session, rb.net.session).toFixed(2),
      beats: +per(ra[n].net.beat + ra[n].net.rtc, rb.net.beat + rb.net.rtc).toFixed(2),
      pings: +per(ra[n].net.ping, rb.net.ping).toFixed(2),
      netB: Math.round(per(ra[n].net.bytes, rb.net.bytes)),
      busy: +(per(a[n].TaskDuration, b.TaskDuration) * 100).toFixed(1),
      gpu,
      util,
      script: +(per(a[n].ScriptDuration, b.ScriptDuration) * 1000).toFixed(0),
      errors: (pages[n].__errors || []).length,
      anims: [...new Set(rb.anims)].join(' '),
    };
  }
  return rows;
}

const COLS = ['frames', 'shadow', 'raf', 'comp', 'calls', 'ktris', 'Mpx', 'timers', 'nodes', 'net', 'beats', 'pings', 'busy', 'gpu', 'util', 'script'];
const median = (xs) => { const s = [...xs].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

const browser = await chromium.launch(LAUNCH);
browserCdp = await browser.newBrowserCDPSession();
const all = []; // { build, rep, name, row }
try {
  for (let rep = 0; rep < reps; rep++) {
    for (const scene of scenes) {
      for (const build of builds) {
        let s = null;
        try {
          s = await setUp(scene, build, browser);
          await sleep(settle * 1000);
          const rows = await measure(s.measure, s.during);
          for (const [name, row] of Object.entries(rows)) {
            all.push({ build, rep, name, row });
            console.log(JSON.stringify({ build, rep, name, ...row, timerList: showTimers ? row.timerList : undefined }));
          }
        } catch (e) {
          console.log(JSON.stringify({ build, rep, scene, error: String(e && e.message || e).slice(0, 300) }));
        } finally {
          if (s) await s.ctx.close().catch(() => {});
        }
      }
    }
  }
} finally {
  await browser.close();
}

// Medians per scene and build.
const names = [...new Set(all.map((x) => x.name))];
const lines = [`| scene | build | ${COLS.join(' | ')} | canvas | audio | timer delays (/s) | animations |`, `|---|---|${COLS.map(() => '---:').join('|')}|---|---|---|---|`];
const summary = [];
for (const name of names) {
  for (const build of builds) {
    const rs = all.filter((x) => x.name === name && x.build === build).map((x) => x.row);
    if (!rs.length) continue;
    const med = Object.fromEntries(COLS.map((c) => { const v = median(rs.map((r) => r[c])); return [c, typeof v === "number" ? +v.toFixed(2) : v]; }));
    const tl = {};
    for (const r of rs) for (const [k, v] of Object.entries(r.timerList)) (tl[k] = tl[k] || []).push(v);
    const tlm = Object.entries(tl).map(([k, v]) => [k, median([...v, ...Array(rs.length - v.length).fill(0)])]).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]);
    summary.push({ name, build, n: rs.length, ...med, canvas: rs[0].canvas, audio: [...new Set(rs.map((r) => r.audio))].join('/'), timerList: Object.fromEntries(tlm) });
    lines.push(`| ${name} | ${build} | ${COLS.map((c) => med[c]).join(' | ')} | ${rs[0].canvas} | ${[...new Set(rs.map((r) => r.audio))].join('/')} | ${tlm.slice(0, 6).map(([k, v]) => `${k}ms:${v}`).join(' ')} | ${[...new Set(rs.map((r) => r.anims).filter(Boolean))].join(' / ')} |`);
  }
}
console.log('\n' + lines.join('\n'));
if (arg('md', '')) writeFileSync(arg('md'), lines.join('\n') + '\n');
if (arg('json', '')) writeFileSync(arg('json'), JSON.stringify({ summary, all }, null, 1));
