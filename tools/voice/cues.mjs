// Measures when words are spoken in a clip, for the introduction's pictures that follow the voice
// (src/ui/intro/cues.ts). Changes no file.
//
//   node cues.mjs --text "The simplest way ... " "two Plate Factories" "a Sphere Factory" ...
//
// Kokoro gives no word times, so each is worked out twice: the line is rendered up to the words
// (its speech ends where they begin), and the pauses in the whole line are listed, because a comma
// before the words leaves one. The time printed is the end of the pause nearest to the first
// figure when one lies within 550 ms, else that figure itself.
import { checkSpeed, checkVoice, here, loadOverrides, readJson, samplesOf } from './voice.mjs';

/** Stretches quieter than 2 % of the peak that last at least `minMs`, as [from, to] in ms (shorter ones are only the stop inside a word, such as the "ct" in "Factory"). */
export function pauses(samples, rate, minMs = 120) {
  const w = Math.round(rate * .01), out = [];
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  let from = -1;
  const n = Math.floor(samples.length / w);
  for (let i = 0; i <= n; i++) {
    let m = i < n ? 0 : 1;
    if (i < n) for (let j = i * w; j < (i + 1) * w; j++) m = Math.max(m, Math.abs(samples[j]));
    const quiet = i < n && m < peak * .02;
    if (quiet && from < 0) from = i;
    if (!quiet && from >= 0) { if ((i - from) * 10 >= minMs) out.push([from * 10, i * 10]); from = -1; }
  }
  return out;
}

/** The time (ms) words begin: the end of the pause nearest to `guess` within `reach`, else `guess`. */
export function snap(guess, gaps, reach = 550) {
  const near = gaps.map(g => g[1]).sort((a, b) => Math.abs(a - guess) - Math.abs(b - guess))[0];
  return near !== undefined && Math.abs(near - guess) <= reach ? near : Math.round(guess);
}

if (process.argv[1] && process.argv[1].endsWith('cues.mjs')) {
  const [, , flag, text, ...words] = process.argv;
  if (flag !== '--text' || !text || !words.length) { console.error('node cues.mjs --text "<the line>" "<words>" ...'); process.exit(2); }
  const set = readJson(here('./voice.json'), { voice: 'af_bella' });
  const voice = checkVoice(set.voice), speed = checkSpeed(set.speed ?? 1), over = loadOverrides();
  const whole = await samplesOf(text, voice, over, speed);
  const gaps = pauses(whole.samples, whole.rate);
  console.log(`${Math.round(whole.samples.length / whole.rate * 1000)} ms; pauses ${JSON.stringify(gaps)}`);
  for (const w of words) {
    const at = text.indexOf(w);
    if (at < 0) { console.error(`"${w}" is not in the line`); process.exitCode = 1; continue; }
    let guess = 0;
    if (at > 0) { const part = await samplesOf(text.slice(0, at).trim(), voice, over, speed); guess = part.samples.length / part.rate * 1000; }
    console.log(`${w}: ${snap(guess, gaps)} ms (the line up to it lasts ${Math.round(guess)} ms)`);
  }
}
