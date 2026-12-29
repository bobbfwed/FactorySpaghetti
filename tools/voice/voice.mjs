// Shared Kokoro rendering for the sample page, the clip generator and the
// review page. Adapted from WordShip's voice tool (same model, settings and
// MP3 encoding).
import { KokoroTTS } from 'kokoro-js';
import { phonemize } from 'phonemizer';
import { Mp3Encoder } from '@breezystack/lamejs';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { lineToPhonemes } from './phonemes.mjs';
import { gapNear, jointOf, loudnessOf, partsOf, setPauses } from './pauses.mjs';
import { PAD_MS, SAMPLE_RATE } from './rate.mjs';

/** Kokoro 82M in the version that also says how long each symbol takes (the sound is the same, sample for sample). */
export const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX-timestamped';
export { SAMPLE_RATE };
const BITRATE = 48;

export const here = path => fileURLToPath(new URL(path, import.meta.url));
export const readJson = (path, fallback) => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback;
export const loadOverrides = () => readJson(here('./pronunciations.json'), { words: {} }).words ?? {};

/** The English voices kokoro-js 1.2.1 offers, with the grades its authors gave them. */
export const VOICES = {
  af_heart: { name: 'Heart', accent: 'American', gender: 'female', grade: 'A' },
  af_bella: { name: 'Bella', accent: 'American', gender: 'female', grade: 'A-' },
  af_nicole: { name: 'Nicole', accent: 'American', gender: 'female', grade: 'B-' },
  af_aoede: { name: 'Aoede', accent: 'American', gender: 'female', grade: 'C+' },
  af_kore: { name: 'Kore', accent: 'American', gender: 'female', grade: 'C+' },
  af_sarah: { name: 'Sarah', accent: 'American', gender: 'female', grade: 'C+' },
  af_alloy: { name: 'Alloy', accent: 'American', gender: 'female', grade: 'C' },
  af_nova: { name: 'Nova', accent: 'American', gender: 'female', grade: 'C' },
  af_sky: { name: 'Sky', accent: 'American', gender: 'female', grade: 'C-' },
  af_jessica: { name: 'Jessica', accent: 'American', gender: 'female', grade: 'D' },
  af_river: { name: 'River', accent: 'American', gender: 'female', grade: 'D' },
  am_fenrir: { name: 'Fenrir', accent: 'American', gender: 'male', grade: 'C+' },
  am_michael: { name: 'Michael', accent: 'American', gender: 'male', grade: 'C+' },
  am_puck: { name: 'Puck', accent: 'American', gender: 'male', grade: 'C+' },
  am_echo: { name: 'Echo', accent: 'American', gender: 'male', grade: 'D' },
  am_eric: { name: 'Eric', accent: 'American', gender: 'male', grade: 'D' },
  am_liam: { name: 'Liam', accent: 'American', gender: 'male', grade: 'D' },
  am_onyx: { name: 'Onyx', accent: 'American', gender: 'male', grade: 'D' },
  am_santa: { name: 'Santa', accent: 'American', gender: 'male', grade: 'D-' },
  am_adam: { name: 'Adam', accent: 'American', gender: 'male', grade: 'F+' },
  bf_emma: { name: 'Emma', accent: 'British', gender: 'female', grade: 'B-' },
  bf_isabella: { name: 'Isabella', accent: 'British', gender: 'female', grade: 'C' },
  bf_alice: { name: 'Alice', accent: 'British', gender: 'female', grade: 'D' },
  bf_lily: { name: 'Lily', accent: 'British', gender: 'female', grade: 'D' },
  bm_fable: { name: 'Fable', accent: 'British', gender: 'male', grade: 'C' },
  bm_george: { name: 'George', accent: 'British', gender: 'male', grade: 'C' },
  bm_lewis: { name: 'Lewis', accent: 'British', gender: 'male', grade: 'D+' },
  bm_daniel: { name: 'Daniel', accent: 'British', gender: 'male', grade: 'D' },
};

export function checkVoice(voice) {
  if (!VOICES[voice]) throw new Error(`Unknown voice "${voice}". English voices: ${Object.keys(VOICES).join(', ')}.`);
  return voice;
}

/** Speaking speeds the tool accepts (1 is Kokoro's normal speed). */
export const SPEED_RANGE = [0.7, 1.4];

export function checkSpeed(speed) {
  if (typeof speed !== 'number' || !Number.isFinite(speed) || speed < SPEED_RANGE[0] || speed > SPEED_RANGE[1])
    throw new Error(`Speed "${String(speed)}" is not allowed; use a number from ${SPEED_RANGE[0]} to ${SPEED_RANGE[1]} (1 is normal).`);
  return speed;
}

/** Kokoro phonemes for a line in a voice, with the pronunciation overrides applied. */
export function phonemesFor(text, voice, overrides = loadOverrides()) {
  return lineToPhonemes(text, { voice, overrides, phonemize });
}

// Remove the long silences Kokoro adds around a clip. Speech is found at 2 %
// of the peak (as in WordShip); from there the clip reaches out to the faint
// edges of the first and last sounds (0.5 % of the peak, at most 250 ms, so
// soft onsets and final stops such as the t in "left" survive) and then keeps
// PAD_MS of silence on each side, with short fades. A lone click well away
// from the speech (Kokoro sometimes leaves one in the trailing silence) is not
// speech and is cut off.
export function trimSilence(samples, rate = SAMPLE_RATE) {
  const [from, to] = speechBounds(samples, rate);
  const out = samples.slice(from, to), fade = Math.min(Math.round(rate * .008), Math.floor(out.length / 4));
  for (let i = 0; i < fade; i++) { out[i] *= i / fade; out[out.length - 1 - i] *= i / fade; }
  return out;
}

/** The first and last sample trimSilence keeps. */
export function speechBounds(samples, rate = SAMPLE_RATE) {
  const window = Math.round(rate * .01), count = Math.ceil(samples.length / window), envelope = new Float32Array(count);
  let peak = 0;
  for (let w = 0; w < count; w++) {
    let m = 0;
    for (let j = w * window; j < Math.min(samples.length, (w + 1) * window); j++) m = Math.max(m, Math.abs(samples[j]));
    envelope[w] = m; peak = Math.max(peak, m);
  }
  if (peak === 0) return [0, 0];
  const loud = peak * .02, faint = peak * .005, reach = 25, blip = 4, gap = 15; // in 10 ms windows
  let first = envelope.findIndex(m => m > loud), last = count - 1;
  while (last > first && envelope[last] <= loud) last--;
  // Drop short isolated sounds at either end.
  const runStart = w => { while (w > 0 && envelope[w - 1] > faint) w--; return w; };
  const runEnd = w => { while (w < count - 1 && envelope[w + 1] > faint) w++; return w; };
  for (;;) {
    const from = runStart(last);
    let quiet = 0; for (let w = from - 1; w >= 0 && envelope[w] <= faint; w--) quiet++;
    if (last - from + 1 >= blip || quiet < gap || from - quiet <= first) break;
    last = from - quiet - 1; while (last > first && envelope[last] <= loud) last--;
  }
  for (;;) {
    const to = runEnd(first);
    let quiet = 0; for (let w = to + 1; w < count && envelope[w] <= faint; w++) quiet++;
    if (to - first + 1 >= blip || quiet < gap || to + quiet >= last) break;
    first = to + quiet + 1; while (first < last && envelope[first] <= loud) first++;
  }
  // Reach out to the faint edges of the first and last sounds.
  let start = first, end = last;
  for (let n = 0; n < reach && start > 0 && envelope[start - 1] > faint; n++) start--;
  for (let n = 0; n < reach && end < count - 1 && envelope[end + 1] > faint; n++) end++;
  const pad = Math.round(rate * PAD_MS / 1000);
  return [Math.max(0, start * window - pad), Math.min(samples.length, (end + 1) * window + pad)];
}

/** Scales a clip down when its loudest sample would clip in the MP3 (Kokoro can exceed 1.0). */
export function limitPeak(samples, ceiling = .95) {
  let peak = 0;
  for (const value of samples) peak = Math.max(peak, Math.abs(value));
  if (peak <= ceiling) return samples;
  const gain = ceiling / peak;
  return samples.map(value => value * gain);
}

export function encodeMp3(samples, rate = SAMPLE_RATE) {
  const pcm = Int16Array.from(samples, value => Math.max(-32768, Math.min(32767, Math.round(value * 32767))));
  const encoder = new Mp3Encoder(1, rate, BITRATE), parts = [];
  for (let i = 0; i < pcm.length; i += 1152) { const chunk = encoder.encodeBuffer(pcm.subarray(i, i + 1152)); if (chunk.length) parts.push(Buffer.from(chunk)); }
  const tail = encoder.flush(); if (tail.length) parts.push(Buffer.from(tail));
  return Buffer.concat(parts);
}

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** Loudness facts of a clip, used to catch a broken (silent) render. */
export function levels(samples) {
  let peak = 0, sum = 0;
  for (const value of samples) { peak = Math.max(peak, Math.abs(value)); sum += value * value; }
  return { peak, rms: Math.sqrt(sum / Math.max(1, samples.length)) };
}

// Kokoro reads at most 510 symbols at once and silently cuts the rest, so a
// long line is rendered in parts, split after sentences (or, for one very long
// sentence, after commas), and the parts are joined with a sentence pause.
export const MAX_SYMBOLS = 480;
const SENTENCE_GAP_MS = 250;

export function splitPhonemes(phonemes, max = MAX_SYMBOLS) {
  if (phonemes.length <= max) return [phonemes];
  const pack = (pieces, joiner) => {
    const out = [];
    for (const piece of pieces) {
      const last = out.at(-1);
      if (last !== undefined && last.length + joiner.length + piece.length <= max) out[out.length - 1] = `${last}${joiner}${piece}`;
      else out.push(piece);
    }
    return out;
  };
  const sentences = phonemes.split(/(?<=[.!?…])\s+/).flatMap(sentence => (sentence.length <= max
    ? [sentence] : pack(sentence.split(/(?<=[,;:—])\s+/), ' ')));
  const parts = pack(sentences, ' ');
  const tooLong = parts.find(part => part.length > max);
  if (tooLong) throw new Error(`A sentence is too long for Kokoro (${tooLong.length} symbols, at most ${max}); add a comma or split the line.`);
  return parts;
}

let model, durations = null;

/** The sound of phonemes, untrimmed, and when each symbol begins (ms). */
async function speak(phonemes, voice, speed) {
  if (!model) {
    model = await KokoroTTS.from_pretrained(MODEL, { dtype: 'fp32', device: 'cpu' });
    // kokoro-js hands on only the sound: keep the durations as they come by.
    const run = model.model;
    model.model = async input => { const out = await run(input); durations = out.durations?.data ?? null; return out; };
  }
  const { input_ids } = model.tokenizer(phonemes, { truncation: true });
  const audio = await model.generate_from_ids(input_ids, { voice, speed }), rate = audio.sampling_rate;
  if (!durations) throw new Error(`${MODEL} gave no durations.`);
  // Whole frames, as the model rounds them; the first symbol is its own start mark.
  const frames = [...durations].map(d => Math.max(1, Math.round(Number(d)))), all = frames.reduce((n, d) => n + d, 0);
  if (frames.length !== phonemes.length + 2) throw new Error(`The model does not know every symbol of "${phonemes}".`);
  let at = 0;
  const starts = frames.map(d => { const ms = at / all * audio.audio.length / rate * 1000; at += d; return ms; }).slice(1);
  return { samples: audio.audio, rate, starts };
}

/** A pause shorter than this (ms) in the voice's own speech means it ran on; the words would sound cut off. */
const CLEAR_GAP = 80, LEAST_GAP = 40, TRIES = 7;

/** Speaks the parts of a line in one go, trying other marks at the pauses the voice runs over; returns the best attempt. */
async function speakParts(parts, voice, speed, name) {
  const joints = parts.map(p => jointOf(p.phonemes)), pick = parts.map(() => 0);
  let best = null;
  for (let n = 0; n < TRIES; n++) {
    const begins = [], marks = [];
    let phonemes = '';
    parts.forEach((p, i) => {
      begins.push(phonemes.length);
      if (i === parts.length - 1) { phonemes += p.phonemes; return; }
      phonemes += joints[i].body;
      marks.push(phonemes.length);
      phonemes += `${joints[i].joints[pick[i]]} `;
    });
    if (phonemes.length > MAX_SYMBOLS) throw new Error(`${name}: a line with pauses is spoken in one go and is too long for that (${phonemes.length} symbols, at most ${MAX_SYMBOLS}).`);
    const spoken = await speak(phonemes, voice, speed), loudness = loudnessOf(spoken.samples, spoken.rate);
    const gaps = marks.map((at, i) => gapNear(loudness, spoken.starts[at], spoken.starts[begins[i + 1]]));
    const lengths = gaps.map((g, i) => (g && (i === 0 || !gaps[i - 1] || g[0] >= gaps[i - 1][1]) ? g[1] - g[0] : 0)), least = Math.min(...lengths);
    const score = lengths.reduce((sum, l) => sum + Math.min(l, CLEAR_GAP), 0) + (least >= CLEAR_GAP ? 1000 : least);
    if (!best || score > best.score) best = { ...spoken, gaps, begins, least, score };
    if (least >= CLEAR_GAP) break;
    lengths.forEach((l, i) => { if (l < CLEAR_GAP) pick[i] = (pick[i] + 1) % joints[i].joints.length; });
  }
  if (best.least < LEAST_GAP) throw new Error(`${name}: the voice does not pause at every mark (the shortest gap is ${best.least} ms). Move a mark or change the words.`);
  return best;
}

/**
 * A line's sound in a voice, trimmed, before it is packed as an MP3. `say`: the text with its pauses (pauses.mjs), when
 * it has any. `cues`: words of the text whose beginning is wanted; `times` has it for each (ms from the start of the clip).
 */
export async function samplesOf(text, voice, overrides = loadOverrides(), speed = 1, say = null, cues = []) {
  checkVoice(voice);
  checkSpeed(speed);
  if (say !== null || cues.length) return pausedSamples(text, voice, overrides, speed, say ?? text, cues);
  const phonemes = await phonemesFor(text, voice, overrides), pieces = [], parts = splitPhonemes(phonemes);
  let rate = SAMPLE_RATE;
  for (const part of parts) {
    const spoken = await speak(part, voice, speed);
    rate = spoken.rate;
    // The pause between parts shortens with the speed, as Kokoro's own pauses do; the 60 ms pads do not.
    if (pieces.length) pieces.push(new Float32Array(Math.round(rate * (SENTENCE_GAP_MS / speed - 2 * PAD_MS) / 1000)));
    pieces.push(trimSilence(spoken.samples, rate));
  }
  const joined = new Float32Array(pieces.reduce((n, piece) => n + piece.length, 0));
  let at = 0; for (const piece of pieces) { joined.set(piece, at); at += piece.length; }
  return { samples: limitPeak(joined), rate, phonemes, parts: parts.length, times: {} };
}

async function pausedSamples(text, voice, overrides, speed, say, cues) {
  const parts = partsOf(say);
  for (const p of parts) p.phonemes = await phonemesFor(p.text, voice, overrides);
  const spoken = await speakParts(parts, voice, speed, `"${text.slice(0, 40)}…"`), { rate } = spoken;
  const paused = setPauses(spoken.samples, spoken.gaps, parts.slice(0, -1).map(p => p.ms), rate);
  const [from] = speechBounds(paused.samples, rate), times = {};
  for (const words of cues) {
    const i = parts.findIndex(p => p.text.includes(words));
    if (i < 0) throw new Error(`"${words}" is not in one part of "${say}".`);
    // The words before it in its part, counted in phonemes (one word may be two there: "23").
    const before = parts[i].text.slice(0, parts[i].text.indexOf(words)).trim();
    const skip = before ? (await phonemesFor(before, voice, overrides)).split(' ').length : 0;
    const word = [...parts[i].phonemes.matchAll(/\S+/g)][skip];
    const ms = before ? paused.at(spoken.starts[spoken.begins[i] + word.index]) : i > 0 ? paused.at(0, i - 1) : 0;
    times[words] = Math.max(0, Math.round((ms - from / rate * 1000) / 10) * 10);
  }
  return { samples: limitPeak(trimSilence(paused.samples, rate)), rate, phonemes: parts.map(p => p.phonemes).join(' '), parts: 1, times };
}

/**
 * Renders a line of text in a voice; returns the MP3 bytes and facts about the
 * clip. `speed` goes to Kokoro's own speed input (the model speaks faster; the
 * audio is not stretched afterwards).
 */
export async function render(text, voice, overrides = loadOverrides(), speed = 1, say = null, cues = []) {
  const { samples, rate, phonemes, parts, times } = await samplesOf(text, voice, overrides, speed, say, cues);
  const mp3 = encodeMp3(samples, rate);
  return { mp3, phonemes, parts, times, sha256: sha256(mp3), ms: Math.round(samples.length / rate * 1000), ...levels(samples) };
}
