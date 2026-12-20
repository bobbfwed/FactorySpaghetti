// Turns a line of text into the phoneme string Kokoro-82M reads.
//
// Adapted from WordShip's voice tool. espeak-ng (through the phonemizer package)
// gives IPA; Kokoro was trained on the symbols of its own text tools (misaki),
// which spell some sounds as single letters: "ch" must reach the model as ʧ,
// not t+ʃ, or it says something close to "sh". Longer sequences are replaced
// first, so the order of the rules matters.
//
// Unlike WordShip (single words and short phrases), Factory Spaghetti speaks
// whole sentences, so the punctuation is kept: phonemizer drops it, and without
// it Kokoro runs sentences together with no pause.

const SHARED_FIRST = [
  [/ʔˌn̩|ʔn̩|ʔn/g, 'tᵊn'], [/ʔ/g, 't'],
  [/aɪ/g, 'I'], [/aʊ/g, 'W'], [/eɪ/g, 'A'], [/ɔɪ/g, 'Y'],
  [/dʒ/g, 'ʤ'], [/tʃ/g, 'ʧ'], [/əl/g, 'ᵊl'],
];
// American English (the "a" voices).
const US = [
  ...SHARED_FIRST,
  [/oʊ/g, 'O'], [/ɚɹ/g, 'əɹ'], [/ɚ/g, 'əɹ'], [/ɜːɹ/g, 'ɜɹ'], [/ɜː/g, 'ɜɹ'], [/ɪə/g, 'iə'],
  [/r/g, 'ɹ'], [/x|ç/g, 'k'], [/ɐ/g, 'ə'], [/ɬ/g, 'l'], [/ʲ/g, ''], [/e/g, 'A'],
  [/ɾ/g, 'T'], [/ː/g, ''], [/̃/g, ''],
];
// British English (the "b" voices): long vowels keep their length mark, and
// the "oh" glide is Q, as in misaki's British rules.
const GB = [
  [/eə/g, 'ɛː'], [/əʊ/g, 'Q'], [/iə/g, 'ɪə'],
  ...SHARED_FIRST,
  [/ɚɹ/g, 'əɹ'], [/ɚ/g, 'əɹ'], [/r/g, 'ɹ'], [/x|ç/g, 'k'], [/ɐ/g, 'ə'], [/ɬ/g, 'l'], [/ʲ/g, ''], [/e/g, 'A'],
  [/̃/g, ''],
];

export function toKokoro(espeak, { british = false } = {}) {
  return (british ? GB : US).reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), espeak).trim();
}

/** True for the British English voices (bf_*, bm_*). */
export const isBritish = voice => voice.startsWith('b');

// The punctuation Kokoro knows (the same set kokoro-js splits on).
export const PUNCTUATION = /((?:\s*[;:,.!?—…"()]+\s*)+)/;

/** Straight quotes, plain spaces; the text the tool phonemizes. */
export function normalise(text) {
  return String(text).normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
}

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Splits a stretch of text (no punctuation) into plain parts and parts covered
 * by a pronunciation override (whole words, any case, longest first).
 */
export function splitOverrides(text, overrides) {
  const keys = Object.keys(overrides).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!keys.length) return [{ text }];
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}'])(${keys.map(escape).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  const parts = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    const key = keys.find(k => k.toLowerCase() === match[0].toLowerCase());
    parts.push({ text: match[0], override: overrides[key] });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/**
 * The Kokoro phoneme string for a line. `phonemize(text, lang)` is the
 * phonemizer package's function (passed in so tests need no espeak).
 * Overrides: { "word or phrase": { phonemes, phonemesGb? } } in Kokoro symbols.
 */
export async function lineToPhonemes(text, { voice, overrides = {}, phonemize }) {
  const british = isBritish(voice), lang = british ? 'en' : 'en-us';
  const pieces = normalise(text).split(PUNCTUATION);
  let out = '';
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    if (!piece) continue;
    if (i % 2 === 1) { out += piece; continue; } // punctuation, kept as it is
    const words = [];
    for (const part of splitOverrides(piece, overrides)) {
      if (part.override) words.push((british && part.override.phonemesGb) || part.override.phonemes);
      else if (part.text.trim()) words.push(toKokoro((await phonemize(part.text.trim(), lang)).join(' '), { british }));
    }
    out += words.join(' ');
  }
  return out.replace(/ +/g, ' ').trim();
}
