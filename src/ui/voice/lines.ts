// The catalogue of every spoken line: the introduction's captions, word for word as shown (one per
// step, in order), then the fixed lines (fixedLines.ts). The clip generator (tools/voice) reads the
// same list from tools/voice/lines.json, which a test keeps equal to this catalogue.
//
// Not imported by the game screens: it pulls in the introduction's content, which lives in the
// introduction's own chunk.

import { INTRO } from '../intro/content';
import type { IntroScene } from '../intro/types';
import { FIXED_LINES, type VoiceLine } from './fixedLines';
import { introLineId } from './kinds';

export type { VoiceLine };

/** One line per introduction step, in the order the introduction shows them. */
export function introLines(scenes: readonly IntroScene[] = INTRO): VoiceLine[] {
  return scenes.flatMap(s => s.steps.map(st => st.caption)).map((text, i) => ({ id: introLineId(i), text, kind: 'intro' as const }));
}

/** The whole catalogue, in the order the generator renders it. */
export function voiceLines(): VoiceLine[] {
  return [...introLines(), ...FIXED_LINES];
}

/** The catalogue as tools/voice/lines.json holds it: id and text only, 2-space JSON with a final newline. */
export function linesJson(lines: readonly VoiceLine[] = voiceLines()): string {
  return `${JSON.stringify(lines.map(l => ({ id: l.id, text: l.text })), null, 2)}\n`;
}
