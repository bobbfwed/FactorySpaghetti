// The times at which words are spoken (cues.ts) belong to the clips the game ships: rendered again,
// they must be measured again (tools/voice/cues.mjs).

import { describe, expect, it } from 'vitest';
import { VOICE_INDEX } from '../../voice/clips';
import { buildIntro } from '../build';
import { INTRO } from '../content';
import { CUES } from '../cues';

describe('pictures that follow the voice', () => {
  it('every measured clip is the one shipped, and its words are in the caption, in order, inside the clip', () => {
    for (const [id, c] of Object.entries(CUES)) {
      const clip = VOICE_INDEX.clips[id]!;
      expect(clip.file, `${id} was recorded again: measure its words again (node tools/voice/cues.mjs)`).toBe(c.file);
      const at = Object.keys(c.at).map(w => clip.text.indexOf(w));
      expect(at.every(i => i >= 0), id).toBe(true);
      expect([...at].sort((a, b) => a - b)).toEqual(at);
      const ms = Object.values(c.at);
      expect([...ms].sort((a, b) => a - b)).toEqual(ms);
      expect(ms[ms.length - 1]!).toBeLessThan(clip.ms);
    }
  });

  it('every part that waits for words has its time, in each version', () => {
    for (const g of ['any', 'few', 'many'] as const) {
      const b = buildIntro(INTRO, g);
      for (const st of b.steps) {
        const pic = st.picture;
        if (pic.kind !== 'board') continue;
        const scene = INTRO.find(s => s.id === st.sceneId)!;
        const step = scene.steps[b.steps.filter(x => x.sceneId === st.sceneId).indexOf(st)]!;
        const parts = step.partsFor?.(g) ?? step.parts ?? [];
        parts.forEach((p, i) => {
          const ms = b.boards[pic.board]!.cues[pic.first + i];
          if (p.cue === undefined) expect(ms).toBeNull();
          else { expect(st.caption).toContain(p.cue); expect(ms, `${st.lineId}: ${p.cue}`).toBeGreaterThan(0); }
        });
      }
    }
  });
});
