// The catalogue of every spoken line: the introduction's captions, word for word as shown (one per
// step, in order; a step that depends on the number of players also has its 2 to 4 and its 5 or 6
// player words, each read by its own line unless equal to another version's: intro/build.ts
// stepLineId), then the fixed lines (fixedLines.ts). The clip generator (tools/voice) reads the
// same list from tools/voice/lines.json, which a test keeps equal to this catalogue.
//
// Not imported by the game screens: it pulls in the introduction's content, which lives in the
// introduction's own chunk.

import { INTRO } from '../intro/content';
import type { IntroGroup, IntroScene, IntroStep } from '../intro/types';
import { FIXED_LINES, type VoiceLine } from './fixedLines';
import { stepLineId } from '../intro/build';

export type { VoiceLine };

/** The words of a step a picture waits for, in a version. */
const cuesOf = (st: IntroStep, g: IntroGroup): string[] => [
  ...(st.partsFor?.(g) ?? st.parts ?? []).flatMap(p => (p.cue === undefined ? [] : [p.cue])), ...(st.rowCues ?? []),
];

/** One line per introduction step (and per other version of a step's caption), in the order the introduction shows them. */
export function introLines(scenes: readonly IntroScene[] = INTRO): VoiceLine[] {
  const out: VoiceLine[] = [];
  const seen = new Set<string>();
  scenes.flatMap(s => s.steps).forEach((st, i) => {
    for (const g of ['any', 'few', 'many'] as const) {
      const id = stepLineId(st, i, g);
      if (seen.has(id)) continue;
      seen.add(id);
      const { caption, say } = g === 'any' || !st.variants ? st : st.variants[g];
      const cues = cuesOf(st, g);
      out.push({ id, text: caption, kind: 'intro', ...(say ? { say } : {}), ...(cues.length ? { cues } : {}) });
    }
  });
  return out;
}

/** The whole catalogue, in the order the generator renders it. */
export function voiceLines(): VoiceLine[] {
  return [...introLines(), ...FIXED_LINES];
}

/** The catalogue as tools/voice/lines.json holds it: id, text, and where there are any the text with its pauses and the words to time, 2-space JSON with a final newline. */
export function linesJson(lines: readonly VoiceLine[] = voiceLines()): string {
  return `${JSON.stringify(lines.map(l => ({ id: l.id, text: l.text, ...(l.say ? { say: l.say } : {}), ...(l.cues ? { cues: l.cues } : {}) })), null, 2)}\n`;
}
