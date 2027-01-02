// The pauses written in the introduction's captions (pauses.ts): never shown, one after every
// sentence, and the owner's own places (2026-12-29).

import { describe, expect, it } from 'vitest';
import { listWords } from '../../guide/content/facts';
import { voiceLines } from '../../voice/lines';
import { buildIntro } from '../build';
import { INTRO } from '../content';
import { BRIEF, said, shown, spokenList } from '../pauses';

describe('the pauses in a caption', () => {
  it('are left out where the caption is shown, and follow every sentence where it is read', () => {
    expect(shown('With Ore, {0.4}2; {0.7}with a Plate, {0.4}5.')).toBe('With Ore, 2; with a Plate, 5.');
    expect(said('One. Two! {0.7}Three.')).toBe('One. {0.6}Two! {0.7}Three.');
    expect(said('One sentence.')).toBeNull();
    for (const n of [1, 2, 3, 4]) { const xs = ['a', 'b', 'c', 'd'].slice(0, n); expect(shown(spokenList(xs))).toBe(listWords(xs)); }
    expect(spokenList(['a', 'b', 'c'])).toBe(`a, ${BRIEF}b, ${BRIEF}and c`);
  });

  it('no version of the introduction shows a mark, in its captions or its descriptions', () => {
    for (const g of ['any', 'few', 'many'] as const) for (const st of buildIntro(INTRO, g).steps) expect(`${st.caption} ${st.alt}`).not.toMatch(/[{}]/);
  });

  it('every caption of more than one sentence pauses after each, and after every colon', () => {
    for (const l of voiceLines()) {
      if (l.kind !== 'intro') continue;
      const say = l.say ?? l.text;
      expect(say.match(/[.!?:;] (?!\{)/), say).toBeNull();
      expect(shown(say)).toBe(l.text);
    }
  });

  it('stand where the owner asked for them', () => {
    const say = (start: string): string => voiceLines().find(l => l.text.startsWith(start))!.say!;
    expect(say('A Sphere Factory needs')).toBe('A Sphere Factory needs two materials, {0.4}one on each input. {0.6}To generate a Sphere, {0.4}the factory needs an Ore and a Plate, {0.4}or two Plates. {0.6}The Plate usually comes from a Plate Factory\'s output. {0.5}As soon as the two buildings are properly connected, {0.4}the Plate moves immediately.');
    expect(say('When its number is rolled')).toBe('When its number is rolled, {0.5}the Ore and the Plate, {0.4}plus 2 Power Tokens from the player, {0.4}allow the building to generate the Sphere.');
    expect(say('Each factory needs')).toContain('takes Ore; {0.7}a Sphere Factory takes Ore {0.4}and a Plate; {0.7}and a Tesseract');
    expect(say('With nothing in')).toContain('with Ore, {0.4}2; {0.7}with a Plate, {0.4}5; {0.7}with a Sphere, {0.4}10.');
  });
});
