// The packer for saves and journals kept on the device (textPack.ts): every text comes back exactly
// (the saves and journals of real games, every awkward kind of string, random JSON), the same text
// always packs the same, and damaged, cut-off or made-up packed text gives null, quickly, without
// an exception.

import { describe, expect, it } from 'vitest';
import { PACK_MARKER, isPackedText, packText, unpackText } from '../textPack';
import { MAX_SAVE_BYTES, serializeSaveFile, toSave } from '../save';
import type { LogEntry } from '../room';
import { greedyGame, journalOf, randomGame, roomAt, type Sample } from './sampledGames';

const META = { savedAt: 1_764_000_000_000, app: '0.1.6+abc1234' };
const LIMIT = MAX_SAVE_BYTES * 2;

/** A small seeded generator (mulberry32), for the random texts. */
function rngOf(seed: number): (n: number) => number {
  let a = seed >>> 0;
  return (n: number): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

function expectRoundTrip(text: string, what: string): string {
  const packed = packText(text);
  expect(packed.startsWith(PACK_MARKER), what).toBe(true);
  expect(isPackedText(packed)).toBe(true);
  // Payload characters are in U+0020..U+801F: no control characters, no surrogates.
  for (let i = PACK_MARKER.length; i < packed.length; i++) {
    const c = packed.charCodeAt(i);
    if (c < 0x20 || c > 0x801f) throw new Error(`${what}: payload character ${c.toString(16)} at ${i}`);
  }
  const back = unpackText(packed, Math.max(text.length, 1));
  if (back !== text) throw new Error(`${what}: did not round-trip (${text.length} characters)`);
  expect(packText(text), `${what}: deterministic`).toBe(packed);
  return packed;
}

const logOf = (seq: number, n: number): LogEntry[] => Array.from({ length: n }, (_, i) => ({
  seq: Math.max(0, seq - n + i), seat: i % 5 === 0 ? null : i % 4, text: `Line ${i}: Zoë claimed a Sphere Factory with Control Module ${i % 18 + 1} ✓`,
}));

describe('saves and journals of real games come back exactly', () => {
  for (const pc of [2, 3, 4] as const) {
    it(`over seeded random and Smart Bot games of ${pc} players, at every kind of moment`, () => {
      const samples: Sample[] = [
        ...[31, 32].flatMap(seed => randomGame(pc, seed * pc, 1500, 75)),
        ...[41, 42].flatMap(seed => greedyGame(pc, seed, 30)),
      ];
      expect(samples.some(x => x.why === 'game over')).toBe(true);
      let plain = 0;
      let packed = 0;
      samples.forEach((x, i) => {
        const save = serializeSaveFile(toSave({ ...roomAt(x, i), log: logOf(x.n, Math.min(200, x.n)) }, META));
        const journal = JSON.stringify(journalOf(x));
        plain += save.length + journal.length;
        packed += expectRoundTrip(save, `${pc}p save at move ${x.n} (${x.why})`).length;
        packed += expectRoundTrip(journal, `${pc}p journal at move ${x.n} (${x.why})`).length;
      });
      expect(samples.length).toBeGreaterThan(40);
      expect(packed).toBeLessThan(plain / 4);
    }, 120_000);
  }
});

describe('awkward text comes back exactly', () => {
  it('empty, one character of every kind, long runs and repeats', () => {
    expectRoundTrip('', 'empty');
    for (const c of ['a', '\0', 'ÿ', 'Ā', '\ud800', '\udfff', '', '￿', '😀', '{']) expectRoundTrip(c, `one ${c.charCodeAt(0)}`);
    expectRoundTrip(PACK_MARKER, 'the marker itself');
    expectRoundTrip(PACK_MARKER + 'abc', 'text that starts like packed text');
    for (const n of [2, 3, 4, 5, 100, 4096, 100_000]) expectRoundTrip('a'.repeat(n), `run of ${n}`);
    expectRoundTrip('ab'.repeat(50_000), 'alternating');
    expectRoundTrip('abcabcabd'.repeat(3000), 'near repeats');
    expectRoundTrip('￿'.repeat(70_000), 'a run of the top code unit');
    // Long runs push the dictionary past many code widths.
    let grow = '';
    for (let i = 0; i < 600; i++) grow += String.fromCharCode(0x4e00 + (i % 300)).repeat(1 + (i % 7));
    expectRoundTrip(grow, 'many widths');
  });

  it('every code unit 0..0xFFFF, lone surrogates included, in order and shuffled', () => {
    const all = Array.from({ length: 0x10000 }, (_, i) => i);
    expectRoundTrip(String.fromCharCode(...all.slice(0, 0x8000)) + String.fromCharCode(...all.slice(0x8000)), 'all in order');
    const r = rngOf(7);
    for (let i = all.length - 1; i > 0; i--) { const j = r(i + 1); [all[i], all[j]] = [all[j]!, all[i]!]; }
    let s = '';
    for (let i = 0; i < all.length; i += 8192) s += String.fromCharCode(...all.slice(i, i + 8192));
    expectRoundTrip(s, 'all shuffled');
    expectRoundTrip(s + s, 'all shuffled, twice');
    expectRoundTrip('\ud800𐀀\udc00x\ud83d', 'lone and paired surrogates');
  });

  it('emoji and long names in 3-byte characters', () => {
    expectRoundTrip('👩‍👩‍👧‍👦🏭🍝 Factory 🍝🏭 ✓✗', 'emoji');
    const names = ['工場スパゲッティ工場スパゲッティ工場スパ', '✓✗'.repeat(10),'€€€€€€€€€€€€€€€€€€€€', 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎㄱㄴㄷㄹㅁㅂ'];
    for (const n of names) {
      expect(n.length).toBe(20);
      expect(new TextEncoder().encode(n).length).toBe(60); // every character 3 bytes in UTF-8
    }
    expectRoundTrip(JSON.stringify({ seats: names.map(name => ({ name, kind: 'human' })) }), 'names');
  });

  it('random strings over small and large alphabets', () => {
    const r = rngOf(11);
    for (let k = 0; k < 300; k++) {
      const alphabet = [2, 3, 10, 95, 300, 0x10000][k % 6]!;
      const base = k % 6 === 3 ? 32 : 0;
      const len = r(k % 10 === 0 ? 20_000 : 600);
      const codes = Array.from({ length: len }, () => base + r(alphabet));
      let s = '';
      for (let i = 0; i < codes.length; i += 8192) s += String.fromCharCode(...codes.slice(i, i + 8192));
      expectRoundTrip(s, `random ${k}`);
    }
  });

  it('1,000 random JSON-like texts', () => {
    const r = rngOf(2026);
    const words = ['belt', 'mine', 'Tesseract', 'Zoë', '工場', '😀', 'PLACE_PIECE', '', 'a"b', 'line\nbreak', '\\'];
    const value = (depth: number): unknown => {
      const k = r(depth > 3 ? 4 : 7);
      if (k === 0) return r(1000) - 500;
      if (k === 1) return words[r(words.length)]! + (r(3) === 0 ? String(r(99)) : '');
      if (k === 2) return r(2) === 0 ? null : r(2) === 0;
      if (k === 3) return r(100000) / 7;
      if (k === 4 || k === 5) return Array.from({ length: r(8) }, () => value(depth + 1));
      return Object.fromEntries(Array.from({ length: r(6) }, () => [words[r(words.length)]! + r(5), value(depth + 1)]));
    };
    for (let i = 0; i < 1000; i++) expectRoundTrip(JSON.stringify(value(0)), `json ${i}`);
  });
});

// --- Damaged and made-up packed text --------------------------------------------------

/** Write codes as the packer does, from a list of [value, width] pairs. */
function bitsToText(fields: [number, number][]): string {
  const out: number[] = [];
  let acc = 0;
  let nbits = 0;
  for (const [v0, w0] of fields) {
    let v = v0;
    for (let w = w0; w > 0; w--) {
      acc |= (v & 1) << nbits;
      v = Math.floor(v / 2);
      if (++nbits === 15) { out.push(acc + 0x20); acc = 0; nbits = 0; }
    }
  }
  if (nbits > 0) out.push(acc + 0x20);
  let s = PACK_MARKER;
  for (let i = 0; i < out.length; i += 8192) s += String.fromCharCode(...out.slice(i, i + 8192));
  return s;
}

const widthFor = (m: number): number => 32 - Math.clz32(m - 1);

describe('damaged or made-up packed text gives null, never an exception', () => {
  const sample = serializeSaveFile(toSave(roomAt(randomGame(3, 9, 300, 300).at(-1)!, 0), META));
  const packed = packText(sample);

  it('cut off at every length', () => {
    expect(packed.length).toBeGreaterThan(200);
    for (let n = 0; n < packed.length; n++) expect(unpackText(packed.slice(0, n), LIMIT), `cut at ${n}`).toBeNull();
    expect(unpackText(packed, LIMIT)).toBe(sample);
  });

  it('with something after the end, another marker, or no marker', () => {
    expect(unpackText(packed + ' ', LIMIT)).toBeNull();
    expect(unpackText(packed + packed.slice(2), LIMIT)).toBeNull();
    expect(unpackText('2' + packed.slice(2), LIMIT)).toBeNull();
    expect(unpackText(packed.slice(1), LIMIT)).toBeNull();
    expect(unpackText(sample, LIMIT)).toBeNull();
    expect(unpackText('', LIMIT)).toBeNull();
    expect(unpackText(PACK_MARKER, LIMIT)).toBeNull();
  });

  it('with characters changed or out of range', () => {
    const r = rngOf(5);
    let changedButRead = 0;
    for (let k = 0; k < 2000; k++) {
      const i = 2 + r(packed.length - 2);
      const c = k % 4 === 0 ? [0x1f, 0x8020, 0xd800, 0xdfff, 0xffff][k % 5]! : 0x20 + r(0x8000);
      const bad = packed.slice(0, i) + String.fromCharCode(c) + packed.slice(i + 1);
      const out = unpackText(bad, sample.length * 2);
      // Either refused, or some text within the limit (the store's readers then check it as JSON).
      if (out !== null) { expect(out.length).toBeLessThanOrEqual(sample.length * 2); if (out !== sample) changedButRead++; }
    }
    expect(changedButRead).toBeLessThan(2000);
  });

  it('random characters behind the marker', () => {
    const r = rngOf(99);
    for (let k = 0; k < 3000; k++) {
      const len = r(k % 50 === 0 ? 5000 : 60);
      let s = PACK_MARKER;
      for (let i = 0; i < len; i++) s += String.fromCharCode(k % 3 === 0 ? r(0x10000) : 0x20 + r(0x8000));
      const out = unpackText(s, 10_000);
      if (out !== null) expect(out.length).toBeLessThanOrEqual(10_000);
    }
  });

  it('crafted to expand hugely: stopped at the length limit, quickly', () => {
    // A new code unit, then again and again the phrase being added (KwKwK): each token is one
    // longer than the last, so n tokens would make about n*n/2 characters.
    const kwk = (tokens: number): string => {
      const fields: [number, number][] = [[0, widthFor(3)], [97, 8]];
      let phrases = 1; // 'a'
      for (let t = 1; t < tokens; t++) {
        const m = 3 + phrases + 1;
        fields.push([3 + phrases, widthFor(m)]);
        phrases++;
      }
      fields.push([2, widthFor(3 + phrases + 1)]);
      return bitsToText(fields);
    };
    // A small one is read exactly.
    expect(unpackText(kwk(4), 100)).toBe('a'.repeat(1 + 2 + 3 + 4));
    // 200,000 tokens, under 500,000 characters of input, would make 20 billion characters.
    const bomb = kwk(200_000);
    expect(bomb.length).toBeLessThan(500_000);
    const t0 = performance.now();
    expect(unpackText(bomb, MAX_SAVE_BYTES)).toBeNull();
    expect(unpackText(bomb, LIMIT)).toBeNull();
    expect(performance.now() - t0).toBeLessThan(2000);
    // A code beyond the dictionary is refused.
    expect(unpackText(bitsToText([[0, 2], [97, 8], [9, 3], [2, 3]]), 100)).toBeNull();
    // The longest text allowed is still read.
    expect(unpackText(kwk(4), 10)).toBe('a'.repeat(10));
    expect(unpackText(kwk(4), 9)).toBeNull();
  });
});
