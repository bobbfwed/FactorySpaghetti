// Renders the sample lines in several voices so the owner can choose one by ear.
//
//   node samples.mjs                      every line in every default voice
//   node samples.mjs --voices af_sky,bm_fable,am_fenrir@1.1   other voices (@ sets a speed)
//
// Writes samples/<voice>/<n>.mp3 (samples/<voice>-<speed>x/ for another speed)
// and samples/index.html (opens from the disk).
// The samples folder is not committed.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VOICES, checkSpeed, checkVoice, here, readJson, render } from './voice.mjs';

// am_fenrir at 1.1x is the owner's choice (2026-12-20), kept beside the others to confirm by ear.
const DEFAULT_VOICES = ['af_bella', 'af_heart', 'af_nicole', 'am_michael', 'am_fenrir', 'am_fenrir@1.1', 'bf_emma', 'bm_george'];
const NOTES = {
  af_bella: 'the narrator of WordShip',
  af_nicole: 'soft, close to the microphone',
};

const escapeHtml = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** "am_fenrir@1.1" -> one column: a voice at a speed, with its folder name and heading. */
export function take(spec) {
  const [voice, speedText] = spec.split('@');
  const speed = checkSpeed(speedText === undefined ? 1 : Number(speedText));
  checkVoice(voice);
  return { voice, speed, key: speed === 1 ? voice : `${voice}-${speed}x`, id: speed === 1 ? voice : `${voice} at ${speed}x`,
    name: speed === 1 ? VOICES[voice].name : `${VOICES[voice].name} at ${speed}x` };
}
const describe = voice => {
  const v = VOICES[voice];
  return `${v.accent}, ${v.gender}${NOTES[voice] ? `, ${NOTES[voice]}` : ''}`;
};

function page(lines, takes, results) {
  const head = takes.map(t => `<th>${escapeHtml(t.name)}<br><small>${escapeHtml(describe(t.voice))}</small><br><small class="id">${escapeHtml(t.id)}</small></th>`).join('');
  const rows = lines.map((line, i) => `<tr><td class="line">${i + 1}. ${escapeHtml(line)}</td>${takes.map(t => {
    const r = results[t.key][i];
    return `<td><audio controls preload="none" src="${t.key}/${i + 1}.mp3"></audio><br><small>${(r.ms / 1000).toFixed(1)} s</small></td>`;
  }).join('')}</tr>`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Factory Spaghetti: choose the voice</title>
<style>
  body { font: 16px/1.4 system-ui, sans-serif; margin: 1.5rem; color: #222; background: #faf8f4; }
  .note { font-size: 1.15rem; background: #fff3c4; border: 1px solid #e0c96a; padding: .75rem 1rem; border-radius: 6px; max-width: 60rem; }
  table { border-collapse: collapse; margin-top: 1rem; }
  th, td { border: 1px solid #ddd; padding: .5rem; vertical-align: top; text-align: left; background: #fff; }
  th { position: sticky; top: 0; background: #f0ece4; }
  td.line { min-width: 16rem; max-width: 28rem; }
  audio { width: 12rem; }
  small { color: #666; } .id { font-family: monospace; }
</style></head><body>
<h1>Factory Spaghetti: choose the voice</h1>
<p class="note">Tell Claude which voice you want; the game's clips are then rendered in that voice.</p>
<p>Each column is one voice (made on this computer with the Kokoro speech model). Press play on any line to hear it.</p>
<table><thead><tr><th>Line</th>${head}</tr></thead><tbody>
${rows}
</tbody></table>
</body></html>
`;
}

async function main(args) {
  const lines = readJson(here('./sample-lines.json'));
  const takes = (args.includes('--voices') ? args[args.indexOf('--voices') + 1].split(',') : DEFAULT_VOICES).map(take);
  const results = {};
  console.log('voice'.padEnd(16), 'line', 'ms'.padStart(6), 'bytes'.padStart(7), 'chars/s'.padStart(8), 'peak'.padStart(6), 'rms'.padStart(6));
  for (const t of takes) {
    mkdirSync(here(`./samples/${t.key}`), { recursive: true });
    results[t.key] = [];
    for (const [i, line] of lines.entries()) {
      const clip = await render(line, t.voice, undefined, t.speed);
      writeFileSync(here(`./samples/${t.key}/${i + 1}.mp3`), clip.mp3);
      results[t.key].push(clip);
      const warn = [];
      if (!clip.mp3.length || clip.ms < 300) warn.push('TOO SHORT');
      if (clip.rms < 0.01) warn.push('NEARLY SILENT');
      const cps = line.length / (clip.ms / 1000);
      if (cps < 7 || cps > 26) warn.push('ODD SPEED');
      console.log(t.key.padEnd(16), String(i + 1).padStart(4), String(clip.ms).padStart(6), String(clip.mp3.length).padStart(7),
        cps.toFixed(1).padStart(8), clip.peak.toFixed(2).padStart(6), clip.rms.toFixed(3).padStart(6), warn.join(' '));
    }
  }
  writeFileSync(here('./samples/index.html'), page(lines, takes, results));
  console.log(`\nOpen ${here('./samples/index.html')}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main(process.argv.slice(2));
