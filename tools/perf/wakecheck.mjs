// Battery check (December 2026): the page's audio, put to sleep on a quiet screen, wakes in the tap or
// key press that asks for a sound or a voice line, and nothing asked for in that tap is lost. Real
// (trusted) input in headless Chrome at phone size, with no autoplay exemption: the browser lets the
// audio start only after a tap, as on a phone. Dev only. Voice lines are counted through
// window.__voice (?debug).
//   1. The introduction opened from the start menu: wait 15 s after a caption ended (the audio
//      sleeps), then ArrowRight; the same again, then a tap on Next. Each next caption must be heard.
//   2. A paused solo game (the audio sleeps): a tap on Resume that also asks for a line at once.
//   3. Sound and Voice both off (the audio sleeps), then Voice switched on in a tap, then
//      "Your turn." 3 s later with no tap.
// Usage: node tools/perf/wakecheck.mjs [--build=after] [--port=5185]
import { chromium } from 'playwright-core';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const build = arg('build', 'after'), port = Number(arg('port', 5185));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const INIT = `(() => {
  const AC = window.AudioContext; const pw = window.__aw = { ctxs: [], nodes: [] };
  window.AudioContext = class extends AC { constructor(...a) { super(...a); pw.ctxs.push(this); } };
  const P = BaseAudioContext.prototype;
  for (const k of ['createOscillator', 'createBufferSource']) { const f = P[k]; P[k] = function (...a) { pw.nodes.push(this.state); return f.apply(this, a); }; }
})()`;

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const results = {};
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.addInitScript(INIT);
  const audio = () => page.evaluate(() => (window.__aw.ctxs.at(-1) || { state: 'none' }).state);
  const heard = () => page.evaluate(() => (window.__voice ? window.__voice.log.map((l) => l.id) : []));
  const tapAt = async (sel) => { const b = await page.locator(sel).first().boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };

  // 1. The introduction from the start menu.
  await page.goto(`http://127.0.0.1:${port}/${build}/?debug`);
  await page.waitForFunction(() => window.__app && window.__voice);
  await sleep(1500);
  await tapAt('text=Introduction for new players');
  await page.waitForFunction(() => window.__voice.log.length > 0, null, { timeout: 30000 });
  // Until 5 s after the caption ended (captions run up to about 10 s), then 10 s more.
  await page.waitForFunction(() => window.__voice.log.length > 0 && window.__voice.log[0].end !== null, null, { timeout: 30000 });
  await sleep(15_000);
  const r1 = { asleepBefore: await audio(), heardBefore: await heard() };
  await page.keyboard.press('ArrowRight');
  await sleep(4000);
  r1.afterArrow = { audio: await audio(), heard: await heard() };
  await sleep(15_000);
  r1.asleepBeforeNext = await audio();
  await tapAt('button:has-text("Next")');
  await sleep(4000);
  r1.afterNext = { audio: await audio(), heard: await heard() };
  r1.ok = r1.afterArrow.heard.length === r1.heardBefore.length + 1 && r1.afterNext.heard.length === r1.heardBefore.length + 2;
  results.introduction = r1;
  await page.keyboard.press('Escape').catch(() => {});

  // 2. Resume on a paused solo game, with a line asked for in the same tap.
  await page.goto(`http://127.0.0.1:${port}/${build}/?debug`);
  await page.waitForFunction(() => window.__app && window.__voice);
  await sleep(1000);
  await tapAt('h1, .menu');
  await page.evaluate(async () => { __app.setName('Me'); await __app.solo(); await __app.configure({ intro: false }); await __app.start(); });
  await page.waitForFunction(() => __app.screen === 'game' && window.__game && __game.table && __game.drained, null, { timeout: 60000 });
  await page.evaluate(() => __app.pause());
  await sleep(8000);
  const r2 = { asleepBefore: await audio() };
  await page.evaluate(() => {
    window.__aw.n0 = window.__aw.nodes.length; window.__aw.h0 = window.__voice.log.length;
    // In the same tap as Resume: a line, as the game would ask for one.
    document.addEventListener('click', () => { window.__aw.asked = window.__voice.say('turn.yours'); }, { capture: true, once: true });
  });
  await tapAt('button:has-text("Resume")');
  await sleep(3000);
  r2.after = await page.evaluate(() => ({ asked: window.__aw.asked, lines: window.__voice.log.slice(window.__aw.h0).map((l) => l.id), nodeStates: window.__aw.nodes.slice(window.__aw.n0), paused: __app.paused }));
  r2.audio = await audio();
  r2.ok = r2.after.lines.includes('turn.yours') && r2.after.nodeStates.every((s) => s === 'running');
  results.resume = r2;

  // 3. Sound and Voice off, then Voice on in a tap, then "Your turn." with no tap.
  await page.evaluate(() => __game.feel.set({ sound: false, voice: false }));
  await sleep(1500);
  const r3 = { asleepBefore: await audio() };
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.id = 'wk-switch';
    d.style.cssText = 'position:fixed;left:150px;top:400px;width:90px;height:60px;z-index:99999;';
    d.addEventListener('click', () => { __game.feel.set({ voice: true }); });
    document.body.append(d);
  });
  await tapAt('#wk-switch');
  await sleep(500);
  r3.afterSwitch = await audio();
  await page.evaluate(() => { document.getElementById('wk-switch').remove(); window.__aw.h1 = window.__voice.log.length; });
  await sleep(3000);
  r3.asked = await page.evaluate(() => window.__voice.say('turn.yours'));
  await sleep(3000);
  r3.lines = await page.evaluate(() => window.__voice.log.slice(window.__aw.h1).map((l) => l.id));
  r3.ok = r3.afterSwitch === 'running' && r3.lines.includes('turn.yours');
  results.voiceOn = r3;
  await page.evaluate(() => __game.feel.set({ sound: true, voice: true }));
} finally {
  await browser.close();
}
console.log(JSON.stringify(results, null, 1));
