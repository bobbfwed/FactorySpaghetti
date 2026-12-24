// The catalogue of spoken lines: ids unique and well formed, every introduction caption word for
// word, a line for every Leverage card that can be played on another player, nothing empty, and
// tools/voice/lines.json (what the clip generator reads) equal to it.
//
// When this file and the catalogue disagree, rewrite the file with:
//   VOICE_WRITE_LINES=1 npx vitest run src/ui/voice/__tests__/lines.test.ts
// (in PowerShell: $env:VOICE_WRITE_LINES=1; npx vitest run src/ui/voice/__tests__/lines.test.ts)

import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INTRO } from '../../intro/content';
import { buildIntro } from '../../intro/build';
import { INTRO_YOURS_TEXT } from '../../intro/gameStart';
import { CARD_COUNTS, type CardType } from '../../../engine/config';
import { CARD_NAME } from '../../../session/describe';
import { CARDS_PLAYED_ON_YOU, FIXED_LINES, fixedLine } from '../fixedLines';
import { LINE_ID, VOICE_KINDS, cardLineId, introLineId, kindOf } from '../kinds';
import { linesJson, voiceLines } from '../lines';
import { readIndex, clipUrl } from '../clips';

const LINES_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../tools/voice/lines.json');
const REWRITE = 'VOICE_WRITE_LINES=1 npx vitest run src/ui/voice/__tests__/lines.test.ts';

describe('the catalogue of spoken lines', () => {
  const lines = voiceLines();

  it('has unique, well-formed ids, each of the kind its id says', () => {
    const ids = lines.map(l => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const l of lines) {
      expect(l.id, l.id).toMatch(LINE_ID);
      expect(kindOf(l.id), l.id).toBe(l.kind);
      expect(VOICE_KINDS).toContain(l.kind);
    }
  });

  it('has no empty line', () => {
    for (const l of lines) expect(l.text.trim().length, l.id).toBeGreaterThan(0);
  });

  it('reads every introduction caption word for word, in order', () => {
    const captions = INTRO.flatMap(s => s.steps.map(st => st.caption));
    captions.forEach((caption, i) => {
      const line = lines.find(l => l.id === introLineId(i));
      expect(line?.text, introLineId(i)).toBe(caption);
    });
    // Every version of the introduction (the number of players: intro/winning.ts) reads each of
    // its captions word for word, and no other introduction line exists.
    const used = new Set<string>();
    for (const g of ['any', 'few', 'many'] as const) {
      for (const st of buildIntro(INTRO, g).steps) {
        used.add(st.lineId);
        expect(lines.find(l => l.id === st.lineId)?.text, `${g} ${st.lineId}`).toBe(st.caption);
      }
    }
    expect(lines.filter(l => l.kind === 'intro').map(l => l.id).sort()).toEqual([...used].sort());
  });

  it('has a line for every Leverage card that can be played on another player, with the card\'s own name', () => {
    expect(CARDS_PLAYED_ON_YOU.length).toBeGreaterThan(0);
    for (const card of CARDS_PLAYED_ON_YOU) {
      expect(Object.keys(CARD_COUNTS)).toContain(card);
      expect(fixedLine(cardLineId(card))?.text).toBe(`${CARD_NAME[card as CardType]} was played on you.`);
    }
    expect(cardLineId('netSurplusSellOff')).toBe('card.net-surplus-sell-off');
  });

  it('says the game start\'s notice in the game\'s own words', () => {
    expect(fixedLine('wait.intro')?.text).toBe(INTRO_YOURS_TEXT);
  });

  it('never names a player (the clips are recorded once)', () => {
    for (const l of FIXED_LINES) expect(l.text).not.toMatch(/\$\{|Blue|Red/);
  });

  it('matches tools/voice/lines.json (the clip generator reads it)', () => {
    const want = linesJson(lines);
    if (process.env.VOICE_WRITE_LINES === '1') {
      if (!existsSync(dirname(LINES_FILE))) mkdirSync(dirname(LINES_FILE), { recursive: true });
      writeFileSync(LINES_FILE, want);
    }
    const have = existsSync(LINES_FILE) ? readFileSync(LINES_FILE, 'utf8').replace(/\r\n/g, '\n') : '';
    expect(have === want, `tools/voice/lines.json differs from the catalogue (src/ui/voice/lines.ts). Rewrite it with: ${REWRITE}`).toBe(true);
  });
});

describe('the clip index', () => {
  it('reads the placeholder and leaves out damaged or unsafe entries', () => {
    expect(readIndex({ version: '0', voice: '', clips: {} })).toEqual({ version: '0', voice: '', clips: {} });
    const idx = readIndex({
      version: 'abc', voice: 'af_bella',
      clips: {
        'turn.yours': { file: 'turn.yours-1a2b3c4d.mp3', text: 'Your turn.', ms: 640 },
        'bad.path': { file: '../evil.mp3', text: 'x', ms: 1 },
        'not.mp3': { file: 'x.wav', text: 'x', ms: 1 },
        'nonsense': 3,
      },
    });
    expect(Object.keys(idx.clips)).toEqual(['turn.yours']);
    expect(readIndex(null)).toEqual({ version: '0', voice: '', clips: {} });
    expect(clipUrl('turn.yours-1a2b3c4d.mp3')).toMatch(/voice\/turn\.yours-1a2b3c4d\.mp3$/);
  });
});
