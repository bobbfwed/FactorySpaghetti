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

export const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
export const SAMPLE_RATE = 24000;
const BITRATE = 48;
/** Silence left before the first and after the last sound of a clip. */
export const PAD_MS = 60;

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
  const window = Math.round(rate * .01), count = Math.ceil(samples.length / window), envelope = new Float32Array(count);
  let peak = 0;
  for (let w = 0; w < count; w++) {
    let m = 0;
    for (let j = w * window; j < Math.min(samples.length, (w + 1) * window); j++) m = Math.max(m, Math.abs(samples[j]));
    envelope[w] = m; peak = Math.max(peak, m);
  }
  if (peak === 0) return samples.slice(0, 0);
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
  const from = Math.max(0, start * window - pad), to = Math.min(samples.length, (end + 1) * window + pad);
  const out = samples.slice(from, to), fade = Math.min(Math.round(rate * .008), Math.floor(out.length / 4));
  for (let i = 0; i < fade; i++) { out[i] *= i / fade; out[out.length - 1 - i] *= i / fade; }
  return out;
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

/** The parts of a line read with longer pauses: after each sentence and semicolon. A piece that ends in a semicolon is
 * spoken as a sentence. */
export const splitSentences = phonemes => phonemes.split(/(?<=[.!?…;])\s+/).filter(Boolean).map(part => part.replace(/;$/, '.'));

// A line with a pause after each comma as well ("with Ore, 2; with a Plate, 5") is spoken in one go and its pauses are
// lengthened afterwards. Spoken word by word, "2" sounds like another speaker: Kokoro picks its voice style by the
// length of the text. Left alone, the voice runs such a list together, so it is given marks it does pause at.
const COMMA_MARK = '. —', SENTENCE_MARK = '."';

/** The last sound before a mark is drawn out by about this many symbols. */
const DRAWN_OUT = 3;

/**
 * A line's phonemes with marks the voice pauses at, and those pauses in order: the silence wanted (ms) and `at`, the
 * share of the speech (0 to 1) that comes before it, estimated from the number of sounds.
 */
export function markPauses(phonemes, pauseMs, commaPauseMs) {
  const found = [];
  let sounds = 0;
  const marked = phonemes.split(/(?<=[,.;])\s+/).map((part, i, all) => {
    sounds += part.replace(/[^\p{L}]/gu, '').length + DRAWN_OUT;
    if (i === all.length - 1) return part;
    const comma = part.endsWith(',');
    found.push({ ms: comma ? commaPauseMs : pauseMs, sounds });
    return part.slice(0, -1) + (comma ? COMMA_MARK : SENTENCE_MARK);
  }).join(' ');
  return { marked, wanted: found.map(p => ({ ms: p.ms, at: p.sounds / sounds })) };
}

/** The gaps between the words of a clip (first and last sample), without the silence at its two ends. */
export function gapsOf(samples, rate = SAMPLE_RATE) {
  const window = Math.round(rate * .01), count = Math.floor(samples.length / window), loudness = [];
  for (let w = 0; w < count; w++) {
    let sum = 0;
    for (let j = w * window; j < (w + 1) * window; j++) sum += samples[j] ** 2;
    loudness.push(Math.sqrt(sum / window));
  }
  // A breath may fill a gap, so quiet means well below the loud tenth of the speech, not silent.
  const quiet = [...loudness].sort((a, b) => b - a)[Math.floor(count * .1)] * .1, gaps = [];
  let from = -1;
  for (let w = 0; w < count; w++) {
    if (loudness[w] < quiet) { if (from < 0) from = w; }
    else { if (from > 0) gaps.push([from * window, w * window]); from = -1; }
  }
  return gaps;
}

/** How far (share of the speech) a pause may be from its estimated place, and the shortest gap (ms) that counts as one. */
const PLACE_TOLERANCE = .05, SHORTEST_GAP_MS = 60;

/**
 * The gap that belongs to each wanted pause: in order, near its estimated place, and the longest there. Length alone is not
 * enough: the stop before a t ("up to 10") can be longer than a pause. Throws when a pause has no gap or two alike.
 */
export function choosePauses(gaps, total, wanted, rate = SAMPLE_RATE) {
  const speech = total - gaps.reduce((n, [from, to]) => n + to - from, 0);
  let silence = 0;
  const all = gaps.map(([from, to]) => {
    const gap = { from, to, length: to - from, at: (from - silence) / speech };
    silence += to - from;
    return gap;
  });
  const near = (gap, pause) => Math.abs(gap.at - pause.at) <= PLACE_TOLERANCE && gap.length >= rate * SHORTEST_GAP_MS / 1000;
  // best[i]: the best choice for the first i pauses among the gaps looked at so far.
  const best = [{ sum: 0, picks: [] }, ...wanted.map(() => null)];
  all.forEach((gap, g) => {
    for (let i = wanted.length; i >= 1; i--) {
      const before = best[i - 1];
      if (!before || !near(gap, wanted[i - 1])) continue;
      const sum = before.sum + gap.length;
      if (!best[i] || sum > best[i].sum) best[i] = { sum, picks: [...before.picks, g] };
    }
  });
  const picks = best[wanted.length]?.picks;
  const unclear = i => new Error(`The voice does not pause clearly at pause ${i + 1} of ${wanted.length} of this line; change its wording or its marks (markPauses).`);
  if (!picks) throw unclear(best.findIndex(b => !b) - 1);
  picks.forEach((pick, i) => {
    const rival = all.slice((picks[i - 1] ?? -1) + 1, picks[i + 1]).some(gap => gap !== all[pick] && near(gap, wanted[i]) && gap.length > all[pick].length * .9);
    if (rival) throw unclear(i);
  });
  return picks.map(pick => gaps[pick]);
}

/** Makes the pauses of a clip as long as wanted (see markPauses). */
export function stretchPauses(samples, wanted, rate = SAMPLE_RATE) {
  const chosen = choosePauses(gapsOf(samples, rate), samples.length, wanted, rate);
  // The sound dies away and comes in within the old gap: up to PAD_MS of it stays on each side, faded; silence goes between.
  const parts = [];
  let at = 0;
  chosen.forEach(([from, to], i) => {
    const keep = Math.min(Math.round(rate * PAD_MS / 1000), Math.floor((to - from) / 2));
    const before = samples.slice(at, from + keep), after = to - keep;
    for (let n = 0; n < keep; n++) before[before.length - 1 - n] *= n / keep;
    parts.push(before, new Float32Array(Math.max(0, Math.round(rate * wanted[i].ms / 1000) - 2 * keep)));
    samples = samples.slice(); // the caller's clip stays as it is
    for (let n = 0; n < keep; n++) samples[after + n] *= n / keep;
    at = after;
  });
  parts.push(samples.slice(at));
  return join(parts);
}

function join(parts) {
  const joined = new Float32Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) { joined.set(part, at); at += part.length; }
  return joined;
}

let model;
/**
 * A line's sound in a voice, trimmed and joined, before it is packed as an MP3. `pauseMs`: read
 * sentence by sentence, with this much silence between them (null: the model's own short pauses); `commaPauseMs`: also
 * this much silence at each comma, and the line is spoken in one go (see markPauses).
 */
export async function samplesOf(text, voice, overrides = loadOverrides(), speed = 1, pauseMs = null, commaPauseMs = null) {
  checkVoice(voice);
  checkSpeed(speed);
  const phonemes = await phonemesFor(text, voice, overrides);
  model ??= await KokoroTTS.from_pretrained(MODEL, { dtype: 'fp32', device: 'cpu' });
  const speak = async part => {
    const { input_ids } = model.tokenizer(part, { truncation: true });
    const audio = await model.generate_from_ids(input_ids, { voice, speed });
    return { samples: trimSilence(audio.audio, audio.sampling_rate), rate: audio.sampling_rate };
  };
  if (commaPauseMs !== null) {
    const { marked, wanted } = markPauses(phonemes, pauseMs, commaPauseMs);
    if (marked.length > MAX_SYMBOLS) throw new Error(`A line with commaPauseMs is spoken in one go and is too long for that (${marked.length} symbols, at most ${MAX_SYMBOLS}).`);
    const { samples, rate } = await speak(marked);
    return { samples: limitPeak(stretchPauses(samples, wanted, rate)), rate, phonemes, parts: 1 };
  }
  const pieces = [];
  let rate = SAMPLE_RATE;
  const parts = pauseMs === null ? splitPhonemes(phonemes) : splitSentences(phonemes).flatMap(s => splitPhonemes(s));
  // The pause between parts shortens with the speed, as Kokoro's own pauses do; the 60 ms pads do not.
  const gap = pauseMs ?? SENTENCE_GAP_MS / speed;
  for (const part of parts) {
    const spoken = await speak(part);
    rate = spoken.rate;
    if (pieces.length) pieces.push(new Float32Array(Math.round(rate * (gap - 2 * PAD_MS) / 1000)));
    pieces.push(spoken.samples);
  }
  return { samples: limitPeak(join(pieces)), rate, phonemes, parts: parts.length };
}

/**
 * Renders a line of text in a voice; returns the MP3 bytes and facts about the
 * clip. `speed` goes to Kokoro's own speed input (the model speaks faster; the
 * audio is not stretched afterwards).
 */
export async function render(text, voice, overrides = loadOverrides(), speed = 1, pauseMs = null, commaPauseMs = null) {
  const { samples, rate, phonemes, parts } = await samplesOf(text, voice, overrides, speed, pauseMs, commaPauseMs);
  const mp3 = encodeMp3(samples, rate);
  return { mp3, phonemes, parts, sha256: sha256(mp3), ms: Math.round(samples.length / rate * 1000), ...levels(samples) };
}
