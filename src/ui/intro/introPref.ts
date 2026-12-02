// Whether this device has seen the introduction for new players: finished or skipped it at least
// once. Remembered on the device only (never in the room or a save), like tutorPref.ts. The start
// menu makes its "Introduction for new players" button the more prominent one until then.

export const INTRO_SEEN_KEY = 'fs.intro.seen';

interface KeyValue { getItem(k: string): string | null; setItem(k: string, v: string): void }

/** The stored answer; not seen when there is none (or storage fails). */
export function loadIntroSeen(storage: KeyValue | null | undefined): boolean {
  try { return storage?.getItem(INTRO_SEEN_KEY) === '1'; } catch { return false; }
}

export function saveIntroSeen(storage: KeyValue | null | undefined): void {
  try { storage?.setItem(INTRO_SEEN_KEY, '1'); } catch { /* private mode, quota: this visit only */ }
}

// ── This device ──────────────────────────────────────────────────────────────────────────────────

let seen: boolean | null = null;
const listeners = new Set<() => void>();

function storage(): KeyValue | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/** Whether the introduction was finished or skipped on this device. */
export function introSeen(): boolean {
  return seen ?? loadIntroSeen(storage());
}

/** The introduction was finished or skipped: remember it and tell the screens. */
export function markIntroSeen(): void {
  if (seen === true) return;
  seen = true;
  saveIntroSeen(storage());
  for (const fn of [...listeners]) {
    try { fn(); } catch { /* one screen's redraw never stops another's */ }
  }
}

export function onIntroSeenChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** For tests: forget what this visit has cached. */
export function resetIntroSeenCache(): void {
  seen = null;
}
