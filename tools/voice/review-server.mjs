// A local page to listen to every rendered clip with its text.
//
//   node review-server.mjs      then open http://127.0.0.1:4401 on this computer
//
// It lists src/ui/voice/voice-index.json and plays the files in public/voice,
// with the phonemes Kokoro was given, so a wrong word can be fixed in
// pronunciations.json (then: node generate.mjs --only <id>). It changes nothing.
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { paths } from './generate.mjs';
import { loadOverrides, phonemesFor, readJson } from './voice.mjs';

const port = 4401;
const rootAt = process.argv.indexOf('--root'); // only for trying the tool: the folder generate.mjs --root wrote
const out = paths(rootAt > 0 ? resolve(process.argv[rootAt + 1]) : undefined);
const CLIP = /^\/voice\/([a-z0-9.-]+\.mp3)$/;

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Factory Spaghetti voice clips</title>
<style>
  body { font: 16px/1.4 system-ui, sans-serif; margin: 1.5rem; color: #222; background: #faf8f4; }
  input { font: inherit; padding: .4rem; width: 20rem; }
  .clip { background: #fff; border: 1px solid #ddd; border-radius: 6px; padding: .6rem .8rem; margin: .5rem 0; max-width: 60rem; }
  .id { font-family: monospace; color: #666; } .ph { font-family: monospace; color: #357; font-size: .9rem; }
  audio { display: block; margin-top: .3rem; }
</style></head><body>
<h1>Factory Spaghetti voice clips</h1>
<p id="about"></p>
<p><input id="filter" placeholder="Filter by id or text" autofocus></p>
<div id="list"></div>
<script>
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  fetch('/api/clips').then(r => r.json()).then(({ voice, version, clips }) => {
    document.getElementById('about').textContent = clips.length + ' clips in voice ' + voice + ' (index version ' + version + ').';
    const list = document.getElementById('list');
    list.innerHTML = clips.map(c => '<div class="clip" data-key="' + esc((c.id + ' ' + c.text).toLowerCase()) + '">'
      + '<span class="id">' + esc(c.id) + ' &middot; ' + (c.ms / 1000).toFixed(1) + ' s</span><br>' + esc(c.text)
      + '<br><span class="ph">' + esc(c.phonemes) + '</span>'
      + '<audio controls preload="none" src="/voice/' + esc(c.file) + '"></audio></div>').join('');
    document.getElementById('filter').addEventListener('input', e => {
      const q = e.target.value.toLowerCase();
      for (const el of list.children) el.hidden = !el.dataset.key.includes(q);
    });
  });
</script></body></html>`;

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET') return send(res, 405, { error: 'Only GET' });
    if (url.pathname === '/') return send(res, 200, PAGE, 'text/html; charset=utf-8');
    if (url.pathname === '/api/clips') {
      const index = readJson(out.index, { voice: '?', version: '?', clips: {} }), overrides = loadOverrides();
      const clips = [];
      for (const [id, clip] of Object.entries(index.clips)) clips.push({ id, ...clip, phonemes: await phonemesFor(clip.text, index.voice, overrides) });
      return send(res, 200, { voice: index.voice, version: index.version, clips });
    }
    const match = CLIP.exec(url.pathname);
    if (match) {
      const file = join(out.clips, match[1]);
      return existsSync(file) ? send(res, 200, readFileSync(file), 'audio/mpeg') : send(res, 404, { error: 'No clip' });
    }
    send(res, 404, { error: 'Not found' });
  } catch (error) { send(res, 500, { error: error.message }); }
}).listen(port, '127.0.0.1', () => console.log(`Voice clips: http://127.0.0.1:${port}`));
