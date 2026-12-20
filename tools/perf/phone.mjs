// Battery check on a real Android phone (December 2026), over USB: Chrome on the phone is driven
// through its DevTools socket. Dev only. Before: adb reverse tcp:5185 tcp:5185; adb forward tcp:9222
// localabstract:chrome_devtools_remote; a tab of http://localhost:5185/... open in Chrome; the perf
// server running (tools/perf/serve.mjs). The phone must be unlocked and awake (never unlock it from here).
//   node tools/perf/phone.mjs counters [--builds=main,after] [--scenes=...] [--secs=15] [--settle=6]
//   node tools/perf/phone.mjs frametime [--build=after]      (busiest board, per graphics setting, screenshots)
//   node tools/perf/phone.mjs sound [--build=after]          (does the audio wake without a tap; in the background)
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const mode = process.argv[2] || 'counters';
const ADB = `${process.env.LOCALAPPDATA}\\Android\\Sdk\\platform-tools\\adb.exe`;
const adb = (...a) => execFileSync(ADB, a, { encoding: 'utf8' });
const out = arg('out', 'c:/Apps/Factory Spaghetti/.claude/reports/2026-12-20-voice/battery/phone');
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const save = (name) => readFileSync(`tools/perf/out/${name}.json`, 'utf8');

/** The phone is awake, unlocked, with no call: else stop at once. */
function phoneOk() {
  const w = adb('shell', 'dumpsys window | grep -E "isKeyguardShowing"');
  const c = adb('shell', 'dumpsys telephony.registry | grep mCallState | head -1');
  if (/isKeyguardShowing=true/.test(w)) throw new Error('phone locked: stopping');
  if (!/mCallState=0/.test(c)) throw new Error('a call is active: stopping');
}

const INIT = `(() => {
  const q = new URLSearchParams(location.search);
  const pw = window.__pw = { raf: 0, frames: 0, shadow: 0, calls: 0, px: 0, timers: 0, ctxs: [], nodes: 0 };
  let inTask = false, fb = false;
  const onDraw = () => {
    pw.calls++;
    if (!inTask) { inTask = true; pw.frames++; const c = document.querySelector('canvas.shared-table'); if (c) pw.px += c.width * c.height;
      queueMicrotask(() => { if (fb) pw.shadow++; inTask = false; fb = false; }); }
  };
  const P = WebGL2RenderingContext.prototype;
  for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) {
    const f = P[k]; if (f) P[k] = function (...a) { onDraw(); return f.apply(this, a); };
  }
  const bf = P.bindFramebuffer; P.bindFramebuffer = function (t, f) { if (f) fb = true; return bf.call(this, t, f); };
  const pp = q.get('pp'), aa = q.get('aa'), dpr = q.get('dpr');
  if (pp || aa) {
    const gc = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, attrs) {
      if (kind === 'webgl2' && attrs) { attrs = { ...attrs }; if (pp) attrs.powerPreference = pp; if (aa) attrs.antialias = aa === '1'; }
      return gc.call(this, kind, attrs);
    };
  }
  if (dpr) Object.defineProperty(window, 'devicePixelRatio', { get: () => Number(dpr), configurable: true });
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((t) => { pw.raf++; cb(t); });
  const st = window.setTimeout, si = window.setInterval;
  window.setTimeout = function (fn, ms, ...a) { return st.call(window, typeof fn === 'function' ? (...b) => { pw.timers++; return fn(...b); } : fn, ms, ...a); };
  window.setInterval = function (fn, ms, ...a) { return si.call(window, typeof fn === 'function' ? (...b) => { pw.timers++; return fn(...b); } : fn, ms, ...a); };
  const AC = window.AudioContext;
  window.AudioContext = class extends AC { constructor(...a) { super(...a); pw.ctxs.push(this); } };
})()`;

const READ = `(() => { const c = document.querySelector('canvas.shared-table'); const x = __pw.ctxs[__pw.ctxs.length - 1];
  return { raf: __pw.raf, frames: __pw.frames, shadow: __pw.shadow, calls: __pw.calls, px: __pw.px, timers: __pw.timers,
    canvas: c ? c.width + 'x' + c.height : '-', audio: x ? x.state : 'none', vis: document.visibilityState, screen: window.__app ? __app.screen : '',
    anims: document.getAnimations().filter((a) => a.playState === 'running').length, dpr: devicePixelRatio }; })()`;

const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const context = browser.contexts()[0];
let page = context.pages().find((p) => p.url().includes('localhost:5185'));
if (!page) throw new Error('open a tab of http://localhost:5185/ in Chrome on the phone first');
await page.addInitScript(INIT);
page.on('dialog', (d) => d.accept().catch(() => {}));

/** A real tap on the phone at a harmless spot of the start menu (the logo): it lets the page play sound. */
async function tapLogo() {
  const r = await page.evaluate(() => { const e = document.querySelector('.menu img, .menu svg, h1') || document.body; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + Math.min(b.height / 2, 40), sx: window.screenX, iw: innerWidth, ih: innerHeight, dpr: devicePixelRatio }; });
  // Page CSS px to screen px: the page fills the width; the address bar is above it (outerHeight - innerHeight).
  const top = await page.evaluate(() => (screen.height - innerHeight) * devicePixelRatio);
  const size = adb('shell', 'wm size').match(/(\d+)x(\d+)/);
  const scale = Number(size[1]) / r.iw;
  const y = Math.round(r.y * scale + Math.max(0, Math.min(top, Number(size[2]) - r.ih * scale)) - 0);
  adb('shell', 'input', 'tap', String(Math.round(r.x * scale)), String(y));
  await sleep(500);
}

async function open(build, query = '') {
  phoneOk();
  await page.goto(`http://localhost:5185/${build}/?debug${query}`);
  await page.waitForFunction(() => window.__app, null, { timeout: 30000 });
  await sleep(1500);
}
const waitScreen = (s) => page.waitForFunction((x) => __app.screen === x, s, { timeout: 60000 });
const waitTable = () => page.waitForFunction(() => window.__game && __game.table && __game.drained, null, { timeout: 90000 });

async function newSolo(intro = false) {
  await page.evaluate(async (i) => { __app.setName('Me'); await __app.solo(); await __app.configure({ intro: i }); await __app.start(); }, intro);
  await waitScreen('game');
  if (!intro) await waitTable();
}
async function fromSave(name) {
  await page.evaluate(async (s) => { __app.setName('Me'); await __app.loadSaveText(s, 'file'); await __app.hostResume(); }, save(name));
  await page.waitForFunction(() => __app.room && __app.room.hold, null, { timeout: 30000 });
  await page.evaluate(() => __app.continueGame());
  await waitScreen('game');
  await waitTable();
}

async function scene(name, build) {
  await open(build);
  await tapLogo();
  if (name === 'menu') await page.waitForFunction(() => document.documentElement.classList.contains('bd-on'), null, { timeout: 60000 }).catch(() => {});
  else if (name === 'solo') {
    await newSolo();
    await page.waitForFunction(() => { const g = __app.room.game; return __game.drained && g.turnOrder[g.activePlayerIndex] === __app.mySeat && g.pendingFactoryOps.length === 0; }, null, { timeout: 90000, polling: 250 });
  } else if (name === 'bots') { await newSolo(); await page.evaluate(() => __app.toggleAutoplay()); }
  else if (name === 'teleporter' || name === 'teleporterLong') await fromSave('teleporter');
  else if (name === 'intro') { await newSolo(true); await page.waitForFunction(() => document.querySelector('.intro-host *'), null, { timeout: 30000 }); }
}

async function measure(secs) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const m = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
  const a = await m(), ra = await page.evaluate(READ), t0 = Date.now();
  await sleep(secs * 1000);
  const b = await m(), rb = await page.evaluate(READ), dt = (Date.now() - t0) / 1000;
  await cdp.detach().catch(() => {});
  const per = (k) => +((rb[k] - ra[k]) / dt).toFixed(1);
  return { screen: rb.screen, vis: rb.vis, frames: per('frames'), shadow: per('shadow'), raf: per('raf'), calls: per('calls'),
    Mpx: +((rb.px - ra.px) / dt / 1e6).toFixed(1), timers: per('timers'), audio: rb.audio, anims: rb.anims, canvas: rb.canvas, dpr: rb.dpr,
    busy: +(((b.TaskDuration - a.TaskDuration) / dt) * 100).toFixed(1), cpu: +(((b.ThreadTime - a.ThreadTime) / dt) * 1000).toFixed(0) };
}

const median = (xs) => { const s = [...xs].sort((x, y) => x - y); return s[s.length >> 1]; };

try {
  if (mode === 'counters') {
    const builds = arg('builds', 'main,after').split(',');
    const scenes = arg('scenes', 'menu,solo,bots,teleporter,intro,teleporterLong').split(',');
    const reps = Number(arg('reps', 2)), secs = Number(arg('secs', 15));
    const rows = [];
    for (let rep = 0; rep < reps; rep++) for (const s of scenes) for (const b of builds) {
      try {
        await scene(s, b);
        await sleep((s === 'teleporterLong' ? 40 : Number(arg('settle', 6))) * 1000);
        phoneOk();
        const r = await measure(secs);
        rows.push({ scene: s, build: b, rep, ...r });
        console.log(JSON.stringify({ scene: s, build: b, rep, ...r }));
      } catch (e) { console.log(JSON.stringify({ scene: s, build: b, rep, error: String(e.message || e).slice(0, 200) })); if (/locked|call/.test(String(e))) throw e; }
    }
    const cols = ['frames', 'shadow', 'raf', 'Mpx', 'timers', 'busy', 'cpu'];
    let md = `| screen | build | ${cols.join(' | ')} | audio | canvas |\n|---|---|${cols.map(() => '---:').join('|')}|---|---|\n`;
    for (const s of scenes) for (const b of builds) {
      const rs = rows.filter((r) => r.scene === s && r.build === b);
      if (rs.length) md += `| ${s} | ${b} | ${cols.map((c) => median(rs.map((r) => r[c]))).join(' | ')} | ${[...new Set(rs.map((r) => r.audio))].join('/')} | ${rs[0].canvas} |\n`;
    }
    console.log('\n' + md);
    writeFileSync(`${out}/phone-counters.md`, md);
    writeFileSync(`${out}/phone-counters.json`, JSON.stringify(rows, null, 1));
  } else if (mode === 'frametime') {
    const build = arg('build', 'after');
    const variants = { today: '&pp=high-performance&aa=1', default: '&pp=default&aa=1', noaa: '&pp=high-performance&aa=0', r15: '&pp=high-performance&aa=1&dpr=1.5' };
    const rows = [];
    for (let rep = 0; rep < 3; rep++) for (const [name, q] of Object.entries(variants)) {
      await open(build, q);
      await fromSave('heavy');
      await page.evaluate(() => __game.table.setPortalMotion(false));
      await sleep(2500);
      const r = await page.evaluate(() => {
        const c = document.querySelector('canvas.shared-table'); const gl = c.getContext('webgl2'); const px = new Uint8Array(4); const t = [];
        for (let i = 0; i < 25; i++) { const t0 = performance.now(); __game.table.renderNow(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i >= 5) t.push(performance.now() - t0); }
        t.sort((a, b) => a - b); const at = gl.getContextAttributes();
        return { ms: +t[t.length >> 1].toFixed(1), w: c.width, h: c.height, aa: at.antialias, pp: at.powerPreference };
      });
      rows.push({ name, rep, ...r });
      console.log(JSON.stringify({ name, rep, ...r }));
      if (rep === 0) {
        phoneOk();
        const top = adb('shell', 'dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity"');
        if (!/com\.android\.chrome/.test(top)) throw new Error('Chrome is not in front: no screenshot');
        const png = execFileSync(ADB, ['exec-out', 'screencap', '-p']);
        writeFileSync(`${out}/phone-heavy-${name}.png`, png);
      }
    }
    let md = '| variant | antialias | powerPreference | canvas | frame ms (median of 3 runs) |\n|---|---|---|---|---:|\n';
    for (const name of Object.keys(variants)) { const rs = rows.filter((r) => r.name === name); md += `| ${name} | ${rs[0].aa ? 'on' : 'off'} | ${rs[0].pp} | ${rs[0].w}x${rs[0].h} | ${median(rs.map((r) => r.ms))} |\n`; }
    console.log('\n' + md);
    writeFileSync(`${out}/phone-frametime.md`, md);
  } else if (mode === 'sound') {
    const build = arg('build', 'after');
    const res = { build };
    // 1. Wake without a tap after the page suspended the context (foreground).
    await open(build);
    await tapLogo();
    res.afterTap = await page.evaluate(() => (__pw.ctxs.at(-1) || { state: 'none' }).state);
    res.foreground = await page.evaluate(async () => {
      const c = __pw.ctxs.at(-1); if (!c) return 'no context';
      await c.suspend(); await new Promise((r) => setTimeout(r, 6000));
      const before = c.state; const t0 = performance.now();
      try { await Promise.race([c.resume(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 3000))]); } catch (e) { return { before, error: String(e) }; }
      return { before, after: c.state, ms: Math.round(performance.now() - t0) };
    });
    // 2. A voice line with the page in the background: a solo game (the game pauses itself when hidden).
    await newSolo();
    await page.waitForFunction(() => { const g = __app.room.game; return __game.drained && g.turnOrder[g.activePlayerIndex] === __app.mySeat; }, null, { timeout: 90000, polling: 250 });
    // Paused first (as a hidden page pauses a solo game by itself): a quiet screen, where the changed
    // game lets the audio sleep after 5 s; the line must wake it with no tap, from the background.
    await page.evaluate(() => { window.__voice.fake(null); __app.pause(); });
    adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
    await sleep(8000);
    res.topAfterHome = (adb('shell', 'dumpsys activity activities | grep -m1 topResumedActivity').match(/u0 ([^ ]+)/) || [])[1];
    res.background = await page.evaluate(async () => {
      const c = __pw.ctxs.at(-1);
      const before = { vis: document.visibilityState, audio: c ? c.state : 'none', paused: __app.paused };
      const n = __voice.log.length;
      const asked = __voice.say('turn.yours');
      await new Promise((r) => setTimeout(r, 4000));
      const line = __voice.log.slice(n);
      return { before, asked, line, audioAfter: c ? c.state : 'none' };
    }).catch((e) => ({ error: String(e.message || e) }));
    adb('shell', 'am', 'start', '-n', 'com.android.chrome/com.google.android.apps.chrome.Main');
    await sleep(2000);
    console.log(JSON.stringify(res, null, 1));
    writeFileSync(`${out}/phone-sound-${build}.json`, JSON.stringify(res, null, 1));
  }
} finally {
  await browser.close().catch(() => {});
}
