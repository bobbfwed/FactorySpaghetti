// The pictures that follow the voice: every word a picture waits for is in its caption and was timed
// when the clip was rendered (tools/voice; voice-index.json), in order and inside the clip.

import { describe, expect, it } from 'vitest';
import { VOICE_INDEX } from '../../voice/clips';
import { voiceLines } from '../../voice/lines';
import { buildIntro } from '../build';
import { INTRO } from '../content';

describe('pictures that follow the voice', () => {
  it('every line has the time of each of its words, in the caption\'s order, inside the clip', () => {
    const timed = voiceLines().filter(l => l.cues);
    expect(timed.length).toBeGreaterThan(5);
    for (const l of timed) {
      const clip = VOICE_INDEX.clips[l.id]!;
      const words = [...l.cues!].sort((a, b) => l.text.indexOf(a) - l.text.indexOf(b));
      const ms = words.map(w => clip.cues?.[w]);
      expect(ms.every(x => typeof x === 'number'), `${l.id}: render it again (node generate.mjs in tools/voice)`).toBe(true);
      expect([...ms].sort((a, b) => a! - b!)).toEqual(ms);
      expect(ms[ms.length - 1]!).toBeLessThan(clip.ms);
    }
  });

  it('every part and row that waits for words has its time, in each version', () => {
    for (const g of ['any', 'few', 'many'] as const) {
      const b = buildIntro(INTRO, g);
      for (const st of b.steps) {
        const pic = st.picture;
        const scene = INTRO.find(s => s.id === st.sceneId)!;
        const step = scene.steps[b.steps.filter(x => x.sceneId === st.sceneId).indexOf(st)]!;
        if (pic.kind === 'flat') {
          expect(pic.rowsAt?.length).toBe(step.rowCues?.length);
          pic.rowsAt?.slice(1).forEach((ms, i) => expect(ms).toBeGreaterThan(pic.rowsAt![i]!));
          continue;
        }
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
