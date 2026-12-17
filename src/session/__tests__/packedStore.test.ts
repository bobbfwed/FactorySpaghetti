// Saves and journals kept packed on the device (store.ts, packedStore): new entries are packed and
// read back exactly as written; entries written plain by earlier versions keep working beside
// packed ones; a packer that misbehaves never costs a save (verify before write); a full store
// keeps the previous entry; a damaged packed entry is an unreadable save, never an exception.

import { afterEach, describe, expect, it } from 'vitest';
import { PLAYER_COUNTS } from '../../engine/config';
import {
  findJournals, isJournalKey, journalKey, listSaves, localStorageStore, memoryStore, packStats, packedStore, pruneJournals, readJournal,
  oldJournalKey, saveKey, writeJournal, writeSave, type SaveStore, type StoreCodec,
} from '../store';
import { SaveError, parseSaveFile, serializeSaveFile, toSave } from '../save';
import { PACK_MARKER, packText, unpackText } from '../textPack';
import type { Room } from '../room';
import { journalSeed, type JournalData } from '../journal';
import { greedyGame, journalOf, randomGame, roomAt, type Sample } from './sampledGames';

const meta = (savedAt: number): { savedAt: number; app: string } => ({ savedAt, app: '0.2.0+test' });
const logged = (room: Room): Room => ({
  ...room,
  log: Array.from({ length: Math.min(200, room.seq) }, (_, i) => ({ seq: i, seat: i % 4, text: `Ann placed a belt from the Power Plant (${i})` })),
});

/** A room and its journal at a sample, under its own code. */
function gameAt(x: Sample, variant: number, code: string): { room: Room; journal: JournalData } {
  return { room: { ...logged(roomAt(x, variant)), code }, journal: journalOf(x) };
}

const late = randomGame(3, 17, 600, 600);
const A = gameAt(late.at(-1)!, 0, 'AAAAA');
const B = gameAt(late.at(-1)!, 1, 'BBBBB');

/** A fake localStorage that throws (as browsers do) when its values would pass `quota` characters. */
function fakeLocalStorage(quota = Infinity): { data: Map<string, string>; quota: number; size(): number } {
  const data = new Map<string, string>();
  const box = { data, quota, size: (): number => [...data].reduce((n, [k, v]) => n + k.length + v.length, 0) };
  const fake = {
    getItem: (k: string): string | null => data.get(k) ?? null,
    setItem: (k: string, v: string): void => {
      const after = box.size() - (data.has(k) ? k.length + data.get(k)!.length : 0) + k.length + v.length;
      if (after > box.quota) throw new DOMException('full', 'QuotaExceededError');
      data.set(k, v);
    },
    removeItem: (k: string): void => { data.delete(k); },
    key: (i: number): string | null => [...data.keys()][i] ?? null,
    get length(): number { return data.size; },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: fake });
  return box;
}

const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'localStorage', original);
  else delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('new entries are packed and read back exactly as written', () => {
  for (const pc of PLAYER_COUNTS) {
    it(`over seeded games of ${pc} players, with the verify counter at 0`, () => {
      const before = { ...packStats };
      const inner = memoryStore();
      const store = packedStore(inner);
      const samples = [...randomGame(pc, 50 + pc, 1500, 150), ...greedyGame(pc, 60 + pc, 60)];
      let plain = 0;
      let packed = 0;
      samples.forEach((x, i) => {
        const code = `G${pc}${String(i).padStart(3, '0')}`;
        const { room, journal } = gameAt(x, i, code);
        expect(writeSave(store, room, meta(1000 + i))).toBe(true);
        expect(writeJournal(store, code, journal)).toBe(true);
        const text = serializeSaveFile(toSave(room, meta(1000 + i)));
        expect(inner.get(saveKey(code))!.startsWith(PACK_MARKER)).toBe(true);
        expect(inner.get(journalKey(code))!.startsWith(PACK_MARKER)).toBe(true);
        expect(store.get(saveKey(code))).toBe(text);
        expect(store.get(journalKey(code))).toBe(JSON.stringify(journal));
        expect(readJournal(store, code)?.moves.length).toBe(x.n);
        plain += text.length + JSON.stringify(journal).length;
        packed += inner.get(saveKey(code))!.length + inner.get(journalKey(code))!.length;
      });
      // Listing reads every save back.
      expect(listSaves(store).length).toBe(samples.length);
      expect(packStats.verifyFailed).toBe(before.verifyFailed);
      expect(packStats.damaged).toBe(before.damaged);
      expect(packed).toBeLessThan(plain / 4);
    }, 120_000);
  }

  it('the device settings are stored as they are', () => {
    const inner = memoryStore();
    const store = packedStore(inner);
    store.set('fs.name', 'Ann'.repeat(50));
    store.set('fs.token', 'tok-ann-0123456789');
    expect(inner.get('fs.name')).toBe('Ann'.repeat(50));
    expect(inner.get('fs.token')).toBe('tok-ann-0123456789');
    // A tiny entry that packing would not shorten stays plain too.
    store.set(saveKey('TINY1'), '1');
    expect(inner.get(saveKey('TINY1'))).toBe('1');
  });

  it('the browser store packs saves and journals', () => {
    const ls = fakeLocalStorage();
    const store = localStorageStore();
    expect(writeSave(store, A.room, meta(1))).toBe(true);
    expect(writeJournal(store, A.room.code, A.journal)).toBe(true);
    expect(ls.data.get(saveKey('AAAAA'))!.startsWith(PACK_MARKER)).toBe(true);
    expect(ls.data.get(journalKey('AAAAA'))!.startsWith(PACK_MARKER)).toBe(true);
    // A new page reads them.
    const again = localStorageStore();
    expect(listSaves(again).map(s => [s.code, s.hasMoves])).toEqual([['AAAAA', true]]);
    expect(readJournal(again, 'AAAAA')?.moves.length).toBe(A.journal.moves.length);
  });
});

describe('entries written plain by earlier versions', () => {
  /** A store as an earlier version left it: plain JSON saves and journals. */
  function oldDevice(): SaveStore {
    const inner = memoryStore();
    inner.set(saveKey('AAAAA'), serializeSaveFile(toSave(A.room, meta(1000))));
    inner.set(oldJournalKey('AAAAA'), JSON.stringify(A.journal));
    return inner;
  }

  it('still list and read, beside packed ones and damaged ones', () => {
    const inner = oldDevice();
    const store = packedStore(inner);
    expect(listSaves(store).map(s => [s.code, s.hasMoves])).toEqual([['AAAAA', true]]);
    expect(readJournal(store, 'AAAAA')?.moves.length).toBe(A.journal.moves.length);
    expect(parseSaveFile(store.get(saveKey('AAAAA'))!).room.code).toBe('AAAAA');
    // Reading does not rewrite them.
    expect(inner.get(saveKey('AAAAA'))!.startsWith('{')).toBe(true);

    writeSave(store, B.room, meta(2000));
    writeJournal(store, 'BBBBB', B.journal);
    expect(inner.get(saveKey('BBBBB'))!.startsWith(PACK_MARKER)).toBe(true);
    // Damaged entries: a packed save cut short, a packed journal with a changed character, plain garbage.
    const good = packText(serializeSaveFile(toSave({ ...A.room, code: 'CUTCC' }, meta(3000))));
    inner.set(saveKey('CUTCC'), good.slice(0, good.length - 3));
    inner.set(saveKey('JUNKJ'), 'garbage');
    const j = packText(JSON.stringify(A.journal));
    inner.set(journalKey('BBBBB'), j.slice(0, 40) + '翿' + j.slice(41));
    const damagedBefore = packStats.damaged;

    expect(listSaves(store).map(s => [s.code, s.hasMoves])).toEqual([['BBBBB', true], ['AAAAA', true]]);
    expect(packStats.damaged).toBeGreaterThan(damagedBefore);
    // A damaged entry reads as text no reader accepts: the same error as an unreadable save.
    expect(() => parseSaveFile(store.get(saveKey('CUTCC'))!)).toThrow(SaveError);
    expect(readJournal(store, 'BBBBB')).toBeNull();
    expect(findJournals(store, journalSeed(A.journal)).length).toBe(1); // A's plain journal only

    // When the old save is written again, it becomes packed.
    writeSave(store, { ...A.room, seq: A.room.seq }, meta(4000));
    expect(inner.get(saveKey('AAAAA'))!.startsWith(PACK_MARKER)).toBe(true);
    // ... and its journal moves to the new key, packed.
    expect(inner.get(oldJournalKey('AAAAA'))).toBeNull();
    expect(inner.get(journalKey('AAAAA'))!.startsWith(PACK_MARKER)).toBe(true);
    expect(readJournal(store, 'AAAAA')?.moves.length).toBe(A.journal.moves.length);
    expect(listSaves(store).map(s => s.code)).toEqual(['AAAAA', 'BBBBB']);

    // Deleting works on either kind.
    store.remove(saveKey('BBBBB'));
    store.remove(saveKey('CUTCC'));
    expect(listSaves(store).map(s => s.code)).toEqual(['AAAAA']);
  });

  it('journal clean-up keeps the five newest games, packed and plain alike', () => {
    const inner = memoryStore();
    const store = packedStore(inner);
    for (let i = 0; i < 8; i++) {
      const code = `OLD${String.fromCharCode(65 + i)}Q`;
      const save = serializeSaveFile(toSave({ ...A.room, code }, meta(100 + i)));
      const journal = JSON.stringify(A.journal);
      if (i % 2 === 0) { inner.set(saveKey(code), save); inner.set(oldJournalKey(code), journal); } // plain, as before
      else { store.set(saveKey(code), save); store.set(journalKey(code), journal); } // packed
    }
    expect(inner.get(journalKey('OLDBQ'))!.startsWith(PACK_MARKER)).toBe(true);
    pruneJournals(store, 'OLDAQ');
    const kept = store.keys().filter(isJournalKey).sort();
    // Plain journals (even games) under the old key, packed ones under the new key.
    expect(kept).toEqual(['OLDAQ', 'OLDDQ', 'OLDEQ', 'OLDFQ', 'OLDGQ', 'OLDHQ'].map((c, i) => ([0, 2, 4].includes(i) ? oldJournalKey(c) : journalKey(c))).sort());
  });
});

describe('a packer that misbehaves never costs a save', () => {
  const cases: [string, StoreCodec][] = [
    ['packs to something else', { pack: (t: string): string => packText(`${t} `), unpack: unpackText }],
    ['packs without the marker', { pack: (t: string): string => packText(t).slice(1), unpack: unpackText }],
    ['throws when packing', { pack: (): string => { throw new Error('no'); }, unpack: unpackText }],
    ['throws when unpacking', { pack: packText, unpack: (): string => { throw new Error('no'); } }],
    ['unpacks to nothing', { pack: packText, unpack: (): null => null }],
  ];
  for (const [what, codec] of cases) {
    it(`one that ${what}: the save is stored plain, and counted`, () => {
      const before = packStats.verifyFailed;
      const inner = memoryStore();
      const store = packedStore(inner, codec);
      expect(writeSave(store, A.room, meta(1))).toBe(true);
      expect(writeJournal(store, 'AAAAA', A.journal)).toBe(true);
      expect(inner.get(saveKey('AAAAA'))).toBe(serializeSaveFile(toSave(A.room, meta(1))));
      expect(inner.get(journalKey('AAAAA'))).toBe(JSON.stringify(A.journal));
      expect(packStats.verifyFailed).toBe(before + 2);
      expect(listSaves(store).map(s => s.code)).toEqual(['AAAAA']);
      expect(readJournal(store, 'AAAAA')?.moves.length).toBe(A.journal.moves.length);
    });
  }

  it('a reader whose unpacking throws treats a packed entry as unreadable, without an exception', () => {
    const inner = memoryStore();
    writeSave(packedStore(inner), A.room, meta(1));
    const broken = packedStore(inner, { pack: packText, unpack: (): string => { throw new Error('no'); } });
    expect(listSaves(broken)).toEqual([]);
    expect(() => parseSaveFile(broken.get(saveKey('AAAAA'))!)).toThrow(SaveError);
  });
});

describe('a full store keeps the previous entry', () => {
  it('gives up journals first, and when even that is not enough leaves the stored save as it was', () => {
    const ls = fakeLocalStorage();
    const store = localStorageStore();
    expect(writeSave(store, A.room, meta(1000))).toBe(true);
    for (let i = 0; i < 4; i++) writeJournal(store, `OLD${i}X`, { ...A.journal, moves: A.journal.moves.slice(0, 100 + i) });
    writeJournal(store, 'AAAAA', A.journal);
    const previous = ls.data.get(saveKey('AAAAA'))!;

    // Room for the save only once some journals are gone.
    const more = Array.from({ length: 100 }, (_, i) => ({ seq: A.room.seq, seat: i % 3, text: `Bea bought Leverage card ${(i * 7919) % 1009}` }));
    const next = { ...A.room, seq: A.room.seq + 1, log: [...A.room.log, ...more] };
    ls.quota = ls.size() + 50;
    const bigger = packText(serializeSaveFile(toSave(next, meta(2000))));
    expect(bigger.length).toBeGreaterThan(previous.length + 50);
    expect(writeSave(store, next, meta(2000))).toBe(true);
    expect(ls.data.get(saveKey('AAAAA'))).toBe(bigger);
    expect([...ls.data.keys()].filter(isJournalKey).length).toBeLessThan(5);

    // No room at all: false, and localStorage still holds the last save written.
    const stored = ls.data.get(saveKey('AAAAA'))!;
    ls.quota = 10;
    expect(writeSave(store, { ...A.room, seq: A.room.seq + 2 }, meta(3000))).toBe(false);
    expect(ls.data.get(saveKey('AAAAA'))).toBe(stored);
    expect(parseSaveFile(unpackText(stored, 1e7)!).savedAt).toBe(2000);
    // A journal that does not fit is not stored, and the one before stays.
    const oldJournal = ls.data.get(journalKey('AAAAA')) ?? null;
    expect(writeJournal(store, 'AAAAA', { ...A.journal, moves: [...A.journal.moves, ...A.journal.moves] })).toBe(false);
    expect(ls.data.get(journalKey('AAAAA')) ?? null).toBe(oldJournal);
  });

  it('packing lets a save fit where the plain text would not', () => {
    const plainLength = serializeSaveFile(toSave(A.room, meta(1))).length;
    const ls = fakeLocalStorage(Math.floor(plainLength / 2));
    expect(writeSave(localStorageStore(), A.room, meta(1))).toBe(true);
    expect(ls.data.has(saveKey('AAAAA'))).toBe(true);
  });
});

// --- A tab still running version 0.1.05 -------------------------------------------------
// Its clean-up, taken from that version (git show 1e70cf0:src/session/store.ts): it works on the
// browser store as it is (it knows nothing of packing), lists only the saves it can read, keeps
// `fs.journal.` journals only for the five newest of those (and its own room), and when full gives
// up every `fs.journal.` journal. It never removes a save.
const OLD_PREFIX = 'fs.journal.';
function oldListSaves(raw: SaveStore): { code: string; savedAt: number }[] {
  const out: { code: string; savedAt: number }[] = [];
  for (const key of raw.keys()) {
    if (!key.startsWith('fs.save.')) continue;
    const text = raw.get(key);
    if (text === null) continue;
    try { const s = parseSaveFile(text); out.push({ code: s.room.code, savedAt: s.savedAt }); } catch { /* skip */ }
  }
  return out.sort((a, b) => b.savedAt - a.savedAt);
}
function oldPruneJournals(raw: SaveStore, code: string): void {
  const keep = new Set([OLD_PREFIX + code, ...oldListSaves(raw).slice(0, 5).map(s => OLD_PREFIX + s.code)]);
  for (const k of raw.keys()) if (k.startsWith(OLD_PREFIX) && !keep.has(k)) raw.remove(k);
}
function oldGiveUpJournals(raw: SaveStore): void {
  for (const k of raw.keys()) if (k.startsWith(OLD_PREFIX)) raw.remove(k);
}

describe('an older version open in another tab', () => {
  /** Six other games an older version left plain, newer than the ones under test, so its clean-up has work to do. */
  function crowded(): SaveStore {
    const inner = memoryStore();
    for (let i = 0; i < 6; i++) {
      const code = `NEW${String.fromCharCode(65 + i)}X`;
      inner.set(saveKey(code), serializeSaveFile(toSave({ ...A.room, code }, meta(9000 + i))));
      inner.set(oldJournalKey(code), JSON.stringify(A.journal));
    }
    return inner;
  }

  it('(a) its clean-up leaves a packed save and its journal alone', () => {
    const inner = crowded();
    const store = packedStore(inner);
    writeSave(store, B.room, meta(5000));
    writeJournal(store, 'BBBBB', B.journal);
    expect(oldListSaves(inner).map(s => s.code)).not.toContain('BBBBB'); // it cannot read the packed save
    oldPruneJournals(inner, 'ZZZZZ');
    oldGiveUpJournals(inner);
    expect(inner.get(saveKey('BBBBB'))!.startsWith(PACK_MARKER)).toBe(true);
    expect(inner.get(journalKey('BBBBB'))!.startsWith(PACK_MARKER)).toBe(true);
    expect(listSaves(store).find(s => s.code === 'BBBBB')?.hasMoves).toBe(true);
    expect(readJournal(store, 'BBBBB')?.moves.length).toBe(B.journal.moves.length);
  });

  it('(b) a plain save with its journal under the old key, untouched by this version, is kept by both', () => {
    const inner = memoryStore();
    inner.set(saveKey('AAAAA'), serializeSaveFile(toSave(A.room, meta(1000))));
    inner.set(oldJournalKey('AAAAA'), JSON.stringify(A.journal));
    const store = packedStore(inner);
    // This version lists it with its moves, reads the journal, and its own clean-up keeps it.
    expect(listSaves(store).map(s => [s.code, s.hasMoves])).toEqual([['AAAAA', true]]);
    expect(readJournal(store, 'AAAAA')?.moves.length).toBe(A.journal.moves.length);
    expect(findJournals(store, journalSeed(A.journal)).length).toBe(1);
    pruneJournals(store, 'ZZZZZ');
    // The older version's clean-up keeps it too, and nothing was rewritten.
    oldPruneJournals(inner, 'ZZZZZ');
    expect(inner.get(saveKey('AAAAA'))!.startsWith('{')).toBe(true);
    expect(inner.get(oldJournalKey('AAAAA'))).toBe(JSON.stringify(A.journal));
    expect(inner.keys().sort()).toEqual([oldJournalKey('AAAAA'), saveKey('AAAAA')].sort());
  });

  it('(c) a game continued in this version: its journal moves to the new key before the save is packed', () => {
    const inner = crowded();
    // The game as the older version left it on this device.
    inner.set(saveKey('AAAAA'), serializeSaveFile(toSave(A.room, meta(1000))));
    inner.set(oldJournalKey('AAAAA'), JSON.stringify(A.journal));
    const store = packedStore(inner);
    // The next move: this version writes the save (packed) ...
    const next = { ...A.room, seq: A.room.seq + 1 };
    expect(writeSave(store, next, meta(2000))).toBe(true);
    expect(inner.get(saveKey('AAAAA'))!.startsWith(PACK_MARKER)).toBe(true);
    expect(inner.get(oldJournalKey('AAAAA'))).toBeNull();
    expect(inner.get(journalKey('AAAAA'))!.startsWith(PACK_MARKER)).toBe(true);
    // ... the older tab cleans up before this version's next journal write ...
    oldPruneJournals(inner, 'ZZZZZ');
    oldGiveUpJournals(inner);
    expect(readJournal(store, 'AAAAA')?.moves.length).toBe(A.journal.moves.length);
    // ... and the journal write replaces it under the new key.
    const longer = { ...A.journal, moves: [...A.journal.moves, A.journal.moves[0]!] };
    expect(writeJournal(store, 'AAAAA', longer)).toBe(true);
    expect(store.get(journalKey('AAAAA'))).toBe(JSON.stringify(longer));
    expect(listSaves(store).find(s => s.code === 'AAAAA')?.hasMoves).toBe(true);
  });

  it('a journal write removes the old key only once the new one is stored', () => {
    const ls = fakeLocalStorage();
    const store = localStorageStore();
    ls.data.set(oldJournalKey('AAAAA'), JSON.stringify(A.journal));
    ls.quota = ls.size(); // full
    expect(writeJournal(store, 'AAAAA', A.journal)).toBe(false);
    expect(ls.data.get(oldJournalKey('AAAAA'))).toBe(JSON.stringify(A.journal));
    expect(readJournal(store, 'AAAAA')?.moves.length).toBe(A.journal.moves.length);
    ls.quota = Infinity;
    expect(writeJournal(store, 'AAAAA', A.journal)).toBe(true);
    expect(ls.data.has(oldJournalKey('AAAAA'))).toBe(false);
    expect(ls.data.get(journalKey('AAAAA'))!.startsWith(PACK_MARKER)).toBe(true);
  });
});