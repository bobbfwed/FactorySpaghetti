import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { listWords } from '../listWords';

describe('a list in words', () => {
  it('has the Oxford comma from three parts on', () => {
    expect([[], ['a'], ['a', 'b'], ['a', 'b', 'c'], ['a', 'b', 'c', 'd']].map(x => listWords(x))).toEqual(['', 'a', 'a and b', 'a, b, and c', 'a, b, c, and d']);
    expect(listWords(['a', 'b', 'c'], 'or')).toBe('a, b, or c');
  });
});

describe('the installed app', () => {
  it('has the whole name under its icon', () => {
    const m = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as { name: string; short_name: string };
    expect([m.name, m.short_name]).toEqual(['Factory Spaghetti', 'Factory Spaghetti']);
  });
});
