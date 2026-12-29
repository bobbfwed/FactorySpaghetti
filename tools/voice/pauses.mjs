// Pauses in a spoken line. A line's `say` is its text with marks: "with Ore, {0.4}2; {0.7}with a
// Plate" is silent for 0.4 s before "2". The line is spoken in one go (spoken word by word, "2" sounds
// like another speaker: Kokoro picks its voice style by the length of the text), and the silence is
// put in where the voice itself goes from one word to the next; the timed model says when that is.
import { PAD_MS, SAMPLE_RATE } from './rate.mjs';

const MARK = /\{(\d+(?:\.\d+)?)\}/;

/** `say` in parts: the text up to each mark, and the pause after it (ms; the last part has none). */
export function partsOf(say) {
  const bits = say.split(MARK), parts = [];
  for (let i = 0; i < bits.length; i += 2) parts.push({ text: bits[i].trim(), ms: bits[i + 1] === undefined ? null : Math.round(Number(bits[i + 1]) * 1000) });
  return parts;
}

/** The text without its marks. */
export const plainOf = say => say.split(MARK).filter((_, i) => i % 2 === 0).join('');

/**
 * What the model may be given at a pause, best first. The mark of the text comes first; where the voice runs
 * on over it ("2; with"), the others make it stop. Only the voice sees them.
 */
const JOINTS = {
  ',': [',', '. —', '; —', '."', '…', ' —', '.'], ';': [';', '."', '.', '. —', '; —'], ':': [':', '. —', '; —', '.'],
  '.': ['.', '."', '. —'], '!': ['!'], '?': ['?'], ')': [')', '),', ').', ') —'],
};

/** A part's phonemes without the mark they end with, and what may stand at the pause after it (a comma when the text has no mark). */
export function jointOf(phonemes) {
  const end = phonemes.at(-1);
  return JOINTS[end] ? { body: phonemes.slice(0, -1), joints: JOINTS[end] } : { body: phonemes, joints: JOINTS[','] };
}

const WINDOW_MS = 10;

/** How loud the clip is in each 10 ms, and what counts as quiet: well below the loud tenth of the speech (a breath may fill a pause). */
export function loudnessOf(samples, rate = SAMPLE_RATE) {
  const w = Math.round(rate * WINDOW_MS / 1000), levels = [];
  for (let i = 0; (i + 1) * w <= samples.length; i++) {
    let sum = 0;
    for (let j = i * w; j < (i + 1) * w; j++) sum += samples[j] ** 2;
    levels.push(Math.sqrt(sum / w));
  }
  return { levels, quiet: [...levels].sort((a, b) => b - a)[Math.floor(levels.length * .1)] * .1 };
}

/** The quiet stretch at a pause the voice makes between `from` and `to` (ms), up to `reach` ms beside it: [from, to] in ms, or null. */
export function gapNear({ levels, quiet }, from, to, reach = 60) {
  const first = Math.max(0, Math.floor((from - reach) / WINDOW_MS)), last = Math.min(levels.length - 1, Math.ceil((to + reach) / WINDOW_MS));
  let best = null;
  for (let i = first; i <= last; i++) {
    if (levels[i] >= quiet) continue;
    let a = i, b = i;
    while (a > 0 && levels[a - 1] < quiet) a--;
    while (b < levels.length - 1 && levels[b + 1] < quiet) b++;
    if (!best || b - a + 1 > (best[1] - best[0]) / WINDOW_MS) best = [a * WINDOW_MS, (b + 1) * WINDOW_MS];
    i = b;
  }
  return best;
}

/**
 * Makes each gap ([from, to], ms, in order) as long as wanted. The sound dies away and comes in within the old gap:
 * up to PAD_MS of it stays on each side, faded, with silence between. `at` gives where a moment of the old clip is in the new one.
 */
export function setPauses(samples, gaps, wanted, rate = SAMPLE_RATE) {
  const n = ms => Math.round(rate * ms / 1000), out = [], moved = [];
  let at = 0, length = 0;
  const put = part => { out.push(part); length += part.length; };
  gaps.forEach(([from, to], i) => {
    const keep = Math.min(n(PAD_MS), Math.floor((n(to) - n(from)) / 2), Math.floor(n(wanted[i]) / 2));
    const before = samples.slice(at, n(from) + keep), after = samples.slice(n(to) - keep, n(to));
    for (let k = 0; k < keep; k++) { before[before.length - 1 - k] *= k / keep; after[k] *= k / keep; }
    put(before);
    put(new Float32Array(n(wanted[i]) - 2 * keep));
    put(after);
    at = n(to);
    moved.push({ to, by: length / rate * 1000 - to });
  });
  put(samples.slice(at));
  const joined = new Float32Array(length);
  let p = 0;
  for (const part of out) { joined.set(part, p); p += part.length; }
  /** A word right after a gap begins where the gap now ends, also when the model starts it a little inside the gap. */
  const place = (ms, afterGap = -1) => {
    if (afterGap >= 0) return gaps[afterGap][1] + moved[afterGap].by;
    const last = moved.filter(m => m.to <= ms).at(-1);
    return ms + (last?.by ?? 0);
  };
  return { samples: joined, at: place };
}
