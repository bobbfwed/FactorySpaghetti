// When words of a caption are spoken, for the pictures that follow the voice (BoardPart.cue): ms from
// the start of the clip, measured with tools/voice/cues.mjs. The times belong to one recording: each
// entry names the clip file it was measured for, and __tests__/cues.test.ts fails when the clip was
// rendered again (measure again then). Without the voice the pictures keep these times.

export interface LineCues {
  /** The clip measured (voice-index.json). */
  readonly file: string;
  readonly at: Readonly<Record<string, number>>;
}

export const CUES: Readonly<Record<string, LineCues>> = {
  // (4550: the end of the pause between the two sentences; rendered alone, the first one is shorter.)
  'intro.10': { file: 'intro.10-ac6fe310.mp3', at: { 'What a building makes': 4550 } },
  'intro.29': { file: 'intro.29-f2f74691.mp3', at: { 'you may collect it': 9300, 'run the building once': 10570 } },
  'intro.38': { file: 'intro.38-61238da0.mp3', at: { 'two Plate Factories': 2610, 'a Sphere Factory': 3610, 'a Tesseract Factory': 4860, 'Belts bring Ore': 7470 } },
  'intro.41': { file: 'intro.41-bd193028.mp3', at: { 'join 8 belts': 2740, 'claim 6 buildings': 7850 } },
  'intro.41.few': { file: 'intro.41.few-07f5b87d.mp3', at: { 'join 8 belts': 2740, 'claim 6 buildings': 5400 } },
  'intro.41.many': { file: 'intro.41.many-7a817e0b.mp3', at: { 'claim 6 buildings': 2800 } },
};

/** When the words `words` begin in line `line` (null: not measured; the part then starts at once). */
export function cueMs(line: string, words: string): number | null {
  return CUES[line]?.at[words] ?? null;
}
