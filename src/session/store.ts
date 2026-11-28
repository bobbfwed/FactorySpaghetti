// Where automatic saves live on a device. Saves are stored under `fs.save.<code>`, move journals
// under `fs.journal2.<code>` (older ones under `fs.journal.<code>`, see below); in the browser
// saves and new journals are packed (see packedStore below).

import type { Room } from './room';
import { MAX_SAVE_BYTES, parseSaveFile, saveSummary, serializeSaveFile, toSave } from './save';
import type { JournalData } from './journal';
import { journalSeed, parseJournal } from './journal';
import { isPackedText, packText, unpackText } from './textPack';

export interface SaveStore {
  get(key: string): string | null;
  /** Store a value; a store that cannot keep it durably may keep it for this page only. */
  set(key: string, value: string): void;
  remove(key: string): void;
  keys(): string[];
  /**
   * Store a value durably, or report that it could not be (a full browser store). Stores without
   * it (memory) always keep what is set.
   */
  tryPersist?(key: string, value: string): boolean;
}

/** How many saved games keep their move journals on this device (the newest ones). */
export const JOURNALS_KEPT = 5;

/** Store durably if the store can say so; true when stored. */
function persist(store: SaveStore, key: string, value: string): boolean {
  if (store.tryPersist) return store.tryPersist(key, value);
  store.set(key, value);
  return true;
}

export const SAVE_KEY_PREFIX = 'fs.save.';

export function saveKey(code: string): string {
  return SAVE_KEY_PREFIX + code;
}

export function memoryStore(): SaveStore {
  const data = new Map<string, string>();
  return {
    get: (k): string | null => data.get(k) ?? null,
    set: (k, v): void => { data.set(k, v); },
    remove: (k): void => { data.delete(k); },
    keys: (): string[] => [...data.keys()],
  };
}

// --- Packed entries -------------------------------------------------------------------
// Saves and move journals are stored packed (textPack.ts): a fifth to a tenth of the characters
// of their JSON text. Packing happens here only, between the store's users (who always see the
// JSON text) and the storage itself. Entries written before packing existed are plain JSON and
// stay readable; an entry becomes packed the next time the game writes it.

/** How text is packed for the store; replaceable in tests (a packer that misbehaves). */
export interface StoreCodec {
  pack(text: string): string;
  /** The text inside a packed entry, or null when it is damaged or longer than `maxLength`. */
  unpack(packed: string, maxLength: number): string | null;
}

export const textPackCodec: StoreCodec = { pack: packText, unpack: unpackText };

/**
 * Counters of the packed store since the page loaded. `verifyFailed` counts writes whose packed
 * form did not unpack to the text (it is then stored plain); it should stay 0. `damaged` counts
 * packed entries read that did not unpack (they are then treated as unreadable entries).
 */
export const packStats = { verifyFailed: 0, damaged: 0 };

/** The longest text a stored entry may unpack to: the limits the readers apply to plain text. */
function unpackLimit(key: string): number {
  return key.startsWith(JOURNAL_KEY_PREFIX) ? MAX_SAVE_BYTES * 2 : MAX_SAVE_BYTES;
}

const isPackedKey = (key: string): boolean => key.startsWith(SAVE_KEY_PREFIX) || key.startsWith(JOURNAL_KEY_PREFIX);

/**
 * A store that keeps saves and move journals packed in `inner`; other entries (the device's
 * settings) pass through untouched. Reading gives the text as it was written, from packed and
 * plain entries alike. A packed entry that does not unpack is given back as it is stored: no JSON
 * text starts like it, so every reader treats it as an unreadable entry.
 */
export function packedStore(inner: SaveStore, codec: StoreCodec = textPackCodec): SaveStore {
  // The last text packed and its packed form: writeSave tries the same text again when full.
  let lastText: string | null = null;
  let lastStored = '';
  const stored = (key: string, text: string): string => {
    if (!isPackedKey(key)) return text;
    if (text === lastText) return lastStored;
    let out = text;
    try {
      const packed = codec.pack(text);
      // Verify before writing: the packed form must give back exactly this text.
      if (typeof packed === 'string' && isPackedText(packed) && codec.unpack(packed, text.length) === text) {
        // Packed when shorter; and always when the text itself starts like packed text.
        if (packed.length < text.length || isPackedText(text)) out = packed;
      } else {
        packStats.verifyFailed++;
      }
    } catch {
      packStats.verifyFailed++;
    }
    lastText = text;
    lastStored = out;
    return out;
  };
  const store: SaveStore = {
    get(k): string | null {
      const raw = inner.get(k);
      if (raw === null || !isPackedKey(k) || !isPackedText(raw)) return raw;
      let text: string | null = null;
      try { text = codec.unpack(raw, unpackLimit(k)); } catch { text = null; }
      if (text === null) { packStats.damaged++; return raw; }
      return text;
    },
    set(k, v): void { inner.set(k, stored(k, v)); },
    remove(k): void { inner.remove(k); },
    keys(): string[] { return inner.keys(); },
  };
  const tryPersist = inner.tryPersist?.bind(inner);
  if (tryPersist) store.tryPersist = (k, v): boolean => tryPersist(k, stored(k, v));
  return store;
}

/**
 * The browser's localStorage, with saves and journals packed (see packedStore). When it is
 * missing or refuses (private windows, blocked site data, a full quota), saves fall back to
 * memory for this page instead of failing.
 */
export function localStorageStore(): SaveStore {
  return packedStore(plainLocalStorageStore());
}

function plainLocalStorageStore(): SaveStore {
  const fallback = memoryStore();
  const ls = (): Storage | null => {
    try {
      const s = (globalThis as { localStorage?: Storage }).localStorage;
      return s ?? null;
    } catch {
      return null;
    }
  };
  return {
    get(k): string | null {
      try { const s = ls(); if (s) return s.getItem(k) ?? fallback.get(k); } catch { /* fall back */ }
      return fallback.get(k);
    },
    set(k, v): void {
      try { const s = ls(); if (s) { s.setItem(k, v); return; } } catch { /* fall back */ }
      fallback.set(k, v);
    },
    tryPersist(k, v): boolean {
      try {
        const s = ls();
        if (!s) return false;
        s.setItem(k, v);
        fallback.remove(k);
        return true;
      } catch {
        return false; // full, or storage blocked
      }
    },
    remove(k): void {
      try { ls()?.removeItem(k); } catch { /* ignore */ }
      fallback.remove(k);
    },
    keys(): string[] {
      const out = new Set(fallback.keys());
      try {
        const s = ls();
        if (s) for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k !== null) out.add(k); }
      } catch { /* ignore */ }
      return [...out];
    },
  };
}

/**
 * Write the room as this device's automatic save for its code. When the store is full, move
 * journals are given up for it (oldest games first, then all of them). Returns false when even
 * then the save could not be stored durably: it is kept for this page only, and the player
 * should be told to use a save link or file.
 */
export function writeSave(store: SaveStore, room: Room, meta: { savedAt: number; app: string }): boolean {
  try {
    const key = saveKey(room.code);
    const text = serializeSaveFile(toSave(room, meta));
    // First the room's journal, if an earlier version left it under the old key (see below).
    moveOldJournal(store, room.code);
    if (persist(store, key, text)) return true;
    for (const jk of journalKeysOldestFirst(store, room.code)) {
      store.remove(jk);
      if (persist(store, key, text)) return true;
    }
    store.set(key, text); // at least for this page
    return false;
  } catch {
    return false; // a broken store must never break the game
  }
}

/** Journal keys (both kinds), those of the oldest saved games first and this room's own last. */
function journalKeysOldestFirst(store: SaveStore, code: string): string[] {
  const savedAt = new Map(listSaves(store).map(s => [s.code, s.savedAt]));
  return store.keys()
    .filter(isJournalKey)
    .sort((a, b) => {
      const ca = journalKeyCode(a);
      const cb = journalKeyCode(b);
      const own = Number(ca === code) - Number(cb === code);
      return own || (savedAt.get(ca) ?? -Infinity) - (savedAt.get(cb) ?? -Infinity);
    });
}

/** Keep the journals of the JOURNALS_KEPT newest saved games (and of `code`); remove the rest. */
export function pruneJournals(store: SaveStore, code: string): void {
  try {
    const keep = new Set([code, ...listSaves(store).slice(0, JOURNALS_KEPT).map(s => s.code)]);
    for (const k of store.keys()) if (isJournalKey(k) && !keep.has(journalKeyCode(k))) store.remove(k);
  } catch {
    // ignore: pruning is housekeeping
  }
}

// --- The move journal, kept beside the automatic save --------------------------------
// It lives under its own key so listing the saved games stays quick: `fs.journal2.<code>`, packed.
//
// Versions up to 0.1.05 kept it plain under `fs.journal.<code>`, and such a version may still be
// open in another tab of the same browser. Its clean-up keeps a `fs.journal.` journal only when it
// can read the game's save, and it cannot read a packed save: a journal left under the old key
// beside a packed save would be removed by it. So journals are written under the new key, which
// that clean-up does not look at (it matches keys starting with "fs.journal.", dot included);
// journals under the old key are still read, and are moved to the new key before the game's save
// is first written packed. Saves keep their key: an older version must keep finding them.

export const JOURNAL_KEY_PREFIX = 'fs.journal2.';
/** Where versions up to 0.1.05 kept journals (plain JSON); read, moved, never written. */
export const OLD_JOURNAL_KEY_PREFIX = 'fs.journal.';

export function journalKey(code: string): string {
  return JOURNAL_KEY_PREFIX + code;
}

/** The key under which versions up to 0.1.05 kept a room's journal. */
export function oldJournalKey(code: string): string {
  return OLD_JOURNAL_KEY_PREFIX + code;
}

/** True for the key of a stored journal, of either kind. */
export function isJournalKey(key: string): boolean {
  return key.startsWith(JOURNAL_KEY_PREFIX) || key.startsWith(OLD_JOURNAL_KEY_PREFIX);
}

/** The room code a journal key (of either kind) belongs to. */
function journalKeyCode(key: string): string {
  return key.slice(key.startsWith(JOURNAL_KEY_PREFIX) ? JOURNAL_KEY_PREFIX.length : OLD_JOURNAL_KEY_PREFIX.length);
}

/** The journal key that belongs to a save key. */
export function journalKeyForSave(saveKeyText: string): string {
  return JOURNAL_KEY_PREFIX + saveKeyText.slice(SAVE_KEY_PREFIX.length);
}

/**
 * Move a room's journal from the old key to the new one. The old one is removed only once the
 * new one is stored (a full store keeps it where it was); when both exist, the new one is kept
 * and the old one left alone. Cheap when there is nothing to move: one read of a missing key.
 */
function moveOldJournal(store: SaveStore, code: string): void {
  const old = oldJournalKey(code);
  const text = store.get(old);
  if (text === null || store.keys().includes(journalKey(code))) return;
  if (persist(store, journalKey(code), text)) store.remove(old);
}

/**
 * Store this device's journal for a room. A full store loses the journal, never the game: the
 * journal is never kept at a save's expense. Returns whether it was stored. Once it is, a journal
 * of the room under the old key is removed (in that order, so a failed write loses nothing).
 */
export function writeJournal(store: SaveStore, code: string, journal: JournalData): boolean {
  try {
    if (!persist(store, journalKey(code), JSON.stringify(journal))) return false;
    store.remove(oldJournalKey(code));
    return true;
  } catch {
    return false; // ignore: the journal is a playtest aid
  }
}

/** Remove a room's journal, under either key. */
export function removeJournals(store: SaveStore, code: string): void {
  store.remove(journalKey(code));
  store.remove(oldJournalKey(code));
}

/** This device's journal for a room, checked; null when there is none or it is unreadable. */
export function readJournal(store: SaveStore, code: string): JournalData | null {
  return parseStoredJournal(store.get(journalKey(code))) ?? parseStoredJournal(store.get(oldJournalKey(code)));
}

function parseStoredJournal(text: string | null): JournalData | null {
  if (text === null || text.length > MAX_SAVE_BYTES * 2) return null;
  try {
    return parseJournal(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Every stored journal of the game with this seed (a save link carries no journal; this device may have one). */
export function findJournals(store: SaveStore, seed: number): JournalData[] {
  const out: JournalData[] = [];
  for (const key of store.keys()) {
    if (!isJournalKey(key)) continue;
    const j = parseStoredJournal(store.get(key));
    if (j && journalSeed(j) === seed) out.push(j);
  }
  return out;
}

/** A saved game as the start menu lists it; `hasMoves` when its move journal is kept too (for a replay). */
export type SaveListing = ReturnType<typeof saveSummary> & { key: string; hasMoves: boolean };

/** Every readable save in the store, newest first. Damaged entries are skipped. */
export function listSaves(store: SaveStore): SaveListing[] {
  const out: SaveListing[] = [];
  const keys = store.keys();
  const present = new Set(keys); // whether a journal is kept, without unpacking it
  for (const key of keys) {
    if (!key.startsWith(SAVE_KEY_PREFIX)) continue;
    const text = store.get(key);
    if (text === null) continue;
    try {
      const summary = saveSummary(parseSaveFile(text));
      out.push({ ...summary, key, hasMoves: present.has(journalKey(summary.code)) || present.has(oldJournalKey(summary.code)) });
    } catch {
      // skip unreadable saves
    }
  }
  return out.sort((a, b) => b.savedAt - a.savedAt);
}
