// Pauses in the introduction's captions, for the voice (the owner, 2026-12-29: "It's hard for a human
// to take in all of these new ideas without clearly breaking up each separate idea with pausing").
//
// A caption is written with its pauses in it: "{0.4}" right before the words that follow the pause, in
// seconds. The marks are never shown. After every sentence there is a pause without a mark; the
// others are written where they belong:
//   BRIEF  around words set off by commas, and before the second half of a sentence;
//   ITEM   between the parts of a list;
//   LONG   between the parts of a list that have pauses of their own.
// Where the caption has no punctuation before a mark ("a Plate {0.4}and an Ore"), the voice reads a
// comma there.

/** Silence after a sentence, in seconds, where the caption does not give it. */
export const SENTENCE = 0.6;
export const BRIEF = '{0.4}';
export const ITEM = '{0.5}';
export const LONG = '{0.7}';

const MARK = /\{(\d+(?:\.\d+)?)\}/g;

/** The caption as shown: without its marks. */
export const shown = (caption: string): string => caption.replace(MARK, '');

/** The caption as read aloud: with a pause after each sentence too. Null when it has no pause at all. */
export function said(caption: string): string | null {
  const all = caption.replace(/([.!?]) (?=[^{\s])/g, `$1 {${SENTENCE}}`);
  return all === shown(caption) ? null : all;
}

/** "a, {p}b, {p}and c" (two: "a {p}and b"): a list with a pause between its parts; shown() gives what listWords gives. */
export function spokenList(items: readonly string[], pause: string = BRIEF): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(`, ${pause}`)}${items.length > 2 ? ',' : ''} ${pause}and ${items[items.length - 1]}`;
}
