// The compressed save file (file format 2, `fsgame.2.…`): every save of a real game, with its log
// and its journal of every move, reads back from the file as exactly the save the plain JSON file
// gives; plain JSON files (format 1, every file made up to app 0.1.05) keep opening; and a damaged,
// cut-off, oversized or made-up file gives a SaveError of a known kind, never another exception.

import { describe, it, expect } from 'vitest';
import { PLAYER_COUNTS } from '../../engine/config';
import { readFileSync } from 'node:fs';
import { LOG_CAP, LOG_TEXT_MAX, newLobbyRoom, type LogEntry, type Room } from '../room';
import {
  MAX_SAVE_BYTES, SaveError, compressedSaveJson, isCompressedSaveText, packSaveFile, parseSaveFile, readSaveFile,
  serializeSaveFile, toSave, type SaveEnvelope,
} from '../save';
import { greedyGame, journalOf, randomGame, roomAt, type Sample } from './sampledGames';
import { heaviestGame } from './heavyGame';
import { withTodaysPool } from './helpers';

const META = { savedAt: 1_764_000_000_000, app: '0.2.0+abc1234' };

/** A log of `n` lines as the host writes them (some by a seat, some for the table). */
const logOf = (seq: number, n: number): LogEntry[] => Array.from({ length: n }, (_, i) => ({
  seq: Math.max(0, seq - n + i), seat: i % 5 === 0 ? null : i % 4, text: `Line ${i}: Zoë claimed a Sphere Factory with Control Module ${i % 18 + 1} ✓`,
}));

const fileSave = (x: Sample, variant: number): SaveEnvelope =>
  toSave({ ...roomAt(x, variant), log: logOf(x.n, Math.min(60, x.n)) }, META, { journal: journalOf(x) });

async function expectExact(save: SaveEnvelope, what: string): Promise<{ plain: number; packed: number }> {
  const plain = serializeSaveFile(save);
  const packed = await packSaveFile(save);
  expect(packed, what).toMatch(/^fsgame\.2\.[A-Za-z0-9_-]+$/);
  expect(isCompressedSaveText(packed)).toBe(true);
  // The same JSON text inside, and the same save out as from the plain file.
  expect(await compressedSaveJson(packed), what).toBe(plain);
  const back = await readSaveFile(packed);
  expect(JSON.stringify(back), what).toBe(JSON.stringify(parseSaveFile(plain)));
  expect(JSON.stringify(back), what).toBe(JSON.stringify(save));
  return { plain: plain.length, packed: packed.length };
}

describe('the compressed save file round-trips exactly, log and journal included', () => {
  for (const pc of PLAYER_COUNTS) {
    it(`over seeded random and Smart Bot games of ${pc} players, at every kind of moment`, async () => {
      const samples = [
        ...[11, 12, 13].flatMap(seed => randomGame(pc, seed * pc, 1500, 100)),
        ...[21, 22].flatMap(seed => greedyGame(pc, seed, 40)),
      ];
      expect(samples.some(x => x.why === 'game over')).toBe(true);
      let i = 0;
      for (const x of samples) {
        const save = fileSave(x, i++);
        expect(save.journal?.moves.length).toBe(x.n);
        await expectExact(save, `${pc} players, move ${x.n} (${x.why})`);
      }
      expect(samples.length).toBeGreaterThan(50);
    }, 240_000);
  }

  it('a lobby, and a save without a journal', async () => {
    await expectExact(toSave(newLobbyRoom('LOBBY', 'Ann'), META), 'lobby');
    const x = randomGame(3, 5, 300, 300).at(-1)!;
    await expectExact(toSave(roomAt(x, 1), META), 'no journal');
  });
});

describe('reading save files of both forms', () => {
  it('a plain JSON file made by app 0.1.5 (kept as a file) is refused by its version; without it, the plain form still opens', async () => {
    const recorded = readFileSync(new URL('./fixtures/save-0.1.5.fsgame', import.meta.url), 'utf8');
    expect(recorded.startsWith('{"format":"factory-spaghetti-save"')).toBe(true);
    // Made by 0.1.14 or older (SAVES_BROKEN_THROUGH): refused with the old-saves statement.
    await expect(readSaveFile(recorded)).rejects.toMatchObject({ kind: 'old-version' });
    // The plain JSON form itself is still read (stored saves hold it): the same file with no released version.
    // (Its 2-player game cut to today's stacks, #67, which hold fewer pieces than those of 0.1.5.)
    const text = withTodaysPool(recorded.replace('"app":"0.1.5+abcdef0"', '"app":"dev"'));
    const save = await readSaveFile(text);
    expect(save.app).toBe('dev');
    expect(save.room.code).toBe('OLDFL');
    expect(save.room.log.map(e => e.text)).toEqual(['Ann placed a belt', 'Round 3 begins']);
    expect(save.journal?.moves.length).toBe(40);
    expect(save.room.seq).toBe(40);
    expect(JSON.stringify(save)).toBe(JSON.stringify(parseSaveFile(text)));
    // Written again, it is a compressed file that reads back the same.
    expect(JSON.stringify(await readSaveFile(await packSaveFile(save)))).toBe(JSON.stringify(save));
  });

  it('tells the form by the text, never by a name: surrounding whitespace and wrapped lines are fine', async () => {
    const save = fileSave(randomGame(2, 7, 200, 200).at(-1)!, 0);
    const packed = await packSaveFile(save);
    const wrapped = `\r\n  ${packed.replace(/(.{64})/g, '$1\n')}\n\n`;
    expect(JSON.stringify(await readSaveFile(wrapped))).toBe(JSON.stringify(save));
    expect(JSON.stringify(await readSaveFile(`  ${serializeSaveFile(save)}\n`))).toBe(JSON.stringify(save));
  });
});

// --- Damaged files ---------------------------------------------------------------------

const ALLOWED = new Set(['truncated', 'corrupt', 'unsupported-version', 'invalid', 'shared-building', 'old-version']);

async function kindOf(text: string): Promise<string> {
  try {
    await readSaveFile(text);
    return 'opened';
  } catch (e) {
    if (!(e instanceof SaveError)) throw new Error(`not a SaveError: ${String(e)}`);
    return e.kind;
  }
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const toB64 = (bytes: Uint8Array): string => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const zlib = async (bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

/** A file of format `format` around compressed `body`, with a correct length. */
function fileOf(body: Uint8Array, format = 2): string {
  const out = new Uint8Array(4 + body.length);
  new DataView(out.buffer).setUint32(0, body.length);
  out.set(body, 4);
  return `fsgame.${format}.${toB64(out)}`;
}

describe('a damaged save file', () => {
  const sample = async (): Promise<string> => packSaveFile(fileSave(randomGame(4, 9, 400, 400).at(-1)!, 0));

  it('cut off anywhere says it is incomplete', async () => {
    const packed = await sample();
    for (const keep of [1, 3, 6, 7, 9, 10, 12, 14]) expect(await kindOf(packed.slice(0, keep)), `kept ${keep}`).toBe('truncated');
    for (let keep = 15; keep < packed.length; keep += 7) {
      expect(await kindOf(packed.slice(0, keep)), `kept ${keep} of ${packed.length}`).toBe('truncated');
    }
    expect(await kindOf(packed.slice(0, -1))).toBe('truncated');
  }, 120_000); // many inflate attempts: slow when the machine is busy

  it('with one character changed is refused (the checksum of the compressed data), never opened as another game', async () => {
    const packed = await sample();
    let x = 99;
    for (let at = 9; at < packed.length - 1; at += 11) {
      x = (x * 1103515245 + 12345) >>> 0;
      let c = B64[x % 64]!;
      if (c === packed[at]) c = B64[(x + 1) % 64]!;
      const kind = await kindOf(packed.slice(0, at) + c + packed.slice(at + 1));
      expect(ALLOWED.has(kind), `changed at ${at}: ${kind}`).toBe(true); // ('opened' is not among them)
    }
  }, 120_000);

  it('made of random characters or random bytes is refused', async () => {
    let x = 12345;
    const rand = (): number => { x = (x * 1103515245 + 12345) >>> 0; return x; };
    for (let t = 0; t < 150; t++) {
      const junk = Array.from({ length: 1 + (rand() % 900) }, () => B64[rand() % 64]).join('');
      expect(ALLOWED.has(await kindOf(`fsgame.2.${junk}`)), junk).toBe(true);
      const body = Uint8Array.from({ length: rand() % 1200 }, () => rand() % 256);
      expect(['corrupt', 'invalid', 'truncated'], `random body ${t}`).toContain(await kindOf(fileOf(body)));
    }
    expect(await kindOf('fsgame.2.this is not base64!')).toBe('corrupt');
    expect(await kindOf('hello there')).toBe('corrupt');
    expect(await kindOf('fsgame.')).toBe('truncated');
    expect(await kindOf('fsgame.x.abc')).toBe('corrupt');
    // Compressed text that is not a save, or not even JSON.
    expect(await kindOf(fileOf(await zlib(new TextEncoder().encode('{"hello": 1}'))))).toBe('corrupt');
    expect(await kindOf(fileOf(await zlib(new TextEncoder().encode('not json'))))).toBe('corrupt');
    expect(await kindOf(fileOf(await zlib(Uint8Array.from([0xff, 0xfe, 0x00]))))).toBe('corrupt');
  });

  it('that is valid JSON but a broken save goes through the same checks as a plain file', async () => {
    const packed = await sample();
    const json = JSON.parse(await compressedSaveJson(packed)) as { room: { seats: unknown[]; game: { players: unknown[] } } };
    json.room.game.players = [];
    expect(await kindOf(fileOf(await zlib(new TextEncoder().encode(JSON.stringify(json)))))).toBe('invalid');
    const newer = { ...json, v: 2 };
    expect(await kindOf(fileOf(await zlib(new TextEncoder().encode(JSON.stringify(newer)))))).toBe('unsupported-version');
  });

  it('of a newer format number says "made by a newer version"; a wrong old number is not a save', async () => {
    const packed = await sample();
    expect(await kindOf(packed.replace(/^fsgame\.2\./, 'fsgame.3.'))).toBe('unsupported-version');
    expect(await kindOf(packed.replace(/^fsgame\.2\./, 'fsgame.12345.'))).toBe('unsupported-version');
    expect(await kindOf(packed.replace(/^fsgame\.2\./, 'fsgame.9999999999.'))).toBe('unsupported-version');
    expect(await kindOf(packed.replace(/^fsgame\.2\./, `fsgame.${'9'.repeat(400)}.`))).toBe('unsupported-version');
    expect(await kindOf(packed.replace(/^fsgame\.2\./, 'fsgame.1.'))).toBe('corrupt');
    expect(await kindOf(packed.replace(/^fsgame\.2\./, 'fsgame.0.'))).toBe('corrupt');
  });

  it('with a damaged length says it is damaged, not incomplete, when all the data is there', async () => {
    const packed = await sample();
    const bytes = Uint8Array.from(atob(packed.slice('fsgame.2.'.length).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const data = bytes.subarray(4);
    const withLength = (n: number, body: Uint8Array = data): string => {
      const out = new Uint8Array(4 + body.length);
      new DataView(out.buffer).setUint32(0, n);
      out.set(body, 4);
      return `fsgame.2.${toB64(out)}`;
    };
    expect(await kindOf(withLength(data.length))).toBe('opened');
    expect(await kindOf(withLength(data.length + 1))).toBe('corrupt');     // complete data, longer length
    expect(await kindOf(withLength(data.length + 5000))).toBe('corrupt');
    expect(await kindOf(withLength(0xffffffff))).toBe('corrupt');           // an absurd length
    expect(await kindOf(withLength(MAX_SAVE_BYTES + 1))).toBe('corrupt');
    expect(await kindOf(withLength(data.length - 1))).toBe('corrupt');     // data after the save
    // Really cut off: the data is shorter than its (right) length and does not inflate to the end.
    expect(await kindOf(withLength(data.length, data.subarray(0, data.length - 1)))).toBe('truncated');
    expect(await kindOf(withLength(data.length, data.subarray(0, 20)))).toBe('truncated');
    expect(await kindOf(withLength(data.length).slice(0, -3))).toBe('truncated');
  });

  it('that inflates past the size limit, or is too large itself, is refused without reading it all', async () => {
    const bomb = await zlib(new Uint8Array(8 * 1024 * 1024).fill(0x20));
    const file = fileOf(bomb);
    expect(file.length).toBeLessThan(MAX_SAVE_BYTES);
    expect(await kindOf(file)).toBe('invalid');
    expect(await kindOf(`fsgame.2.${'A'.repeat(MAX_SAVE_BYTES)}`)).toBe('invalid');
    expect(await kindOf(fileOf(new Uint8Array(0)))).toBe('corrupt');
  });
});

describe('sizes', () => {
  it('of save files: plain JSON against compressed', async () => {
    const rows: string[] = [];
    const row = async (label: string, save: SaveEnvelope): Promise<void> => {
      const { plain, packed } = await expectExact(save, label);
      rows.push(`${label}: plain ${plain.toLocaleString('en-US')}, compressed ${packed.toLocaleString('en-US')} characters (${Math.round(100 * packed / plain)}%)`);
      expect(packed).toBeLessThan(plain / 3);
    };
    const fresh = greedyGame(4, 3, 1)[0]!;
    await row('fresh 4-player game', fileSave(fresh, 0));
    const smart = greedyGame(4, 21, 1);
    await row('4-player Smart Bot game, round 6', fileSave(smart.find(x => x.s.round >= 6)!, 0));
    await row('4-player Smart Bot game, finished', fileSave(smart.at(-1)!, 0));
    // The heaviest game (heavyLink.test.ts) with a journal of 3,000 moves and a full log of the
    // longest lines (a journal of moves from a long random game: the file checks only its shape).
    const heavy = heaviestGame();
    const all = [];
    for (let seed = 44; all.length < 3000; seed++) all.push(...randomGame(4, seed, 3000, 3000)[0]!.moves);
    const moves = all.slice(0, 3000);
    expect(moves.length).toBe(3000);
    const room: Room = {
      ...roomAt({ s: heavy, n: 3000, why: 'heaviest', moves }, 0),
      log: Array.from({ length: LOG_CAP }, (_, i) => ({ seq: 2940 + i, seat: i % 4, text: `${i} ${'Zoë bought a Leverage card and placed a belt. '.repeat(5)}`.slice(0, LOG_TEXT_MAX) })),
    };
    await row('heaviest 4-player game, 3,000-move journal', toSave(room, META, { journal: { start: { seed: heavy.seed, playerCount: 4 }, moves } }));
    // eslint-disable-next-line no-console
    console.log(rows.join('\n'));
  }, 120_000);
});
