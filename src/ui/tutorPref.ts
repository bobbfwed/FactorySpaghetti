// "Tutorial mode", remembered on this device: off by default. It is never stored in the room or a
// save and never sent to the other players; each player turns it on or off on their own device, on
// the start menu, in the lobby, or with the button at the top right of the game. Also remembered:
// whether the tip card is folded to one line.

export const TUTOR_KEY = 'fs.tutor';
export const TUTOR_CARD_KEY = 'fs.tutor.card';

interface KeyValue { getItem(k: string): string | null; setItem(k: string, v: string): void }

/** The player's stored choice; off when there is none (or storage fails). */
export function loadTutorMode(storage: KeyValue | null | undefined): boolean {
  try { return storage?.getItem(TUTOR_KEY) === 'on'; } catch { return false; }
}

export function saveTutorMode(storage: KeyValue | null | undefined, on: boolean): void {
  try { storage?.setItem(TUTOR_KEY, on ? 'on' : 'off'); } catch { /* private mode, quota: this visit only */ }
}

/** Whether the tip card is folded to its headline (stored choice; open by default). */
export function loadCardFolded(storage: KeyValue | null | undefined): boolean {
  try { return storage?.getItem(TUTOR_CARD_KEY) === 'folded'; } catch { return false; }
}

export function saveCardFolded(storage: KeyValue | null | undefined, folded: boolean): void {
  try { storage?.setItem(TUTOR_CARD_KEY, folded ? 'folded' : 'open'); } catch { /* this visit only */ }
}

// ── This device ──────────────────────────────────────────────────────────────────────────────────

let chosen: boolean | null = null;
let folded: boolean | null = null;
const listeners = new Set<() => void>();

function storage(): KeyValue | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/** Whether tutorial mode is on on this device now. */
export function tutorMode(): boolean {
  return chosen ?? loadTutorMode(storage());
}

/** The player flipped the switch: remember it and tell every open screen at once. */
export function setTutorMode(on: boolean): void {
  chosen = on;
  saveTutorMode(storage(), on);
  notify();
}

export function tutorCardFolded(): boolean {
  return folded ?? loadCardFolded(storage());
}

export function setTutorCardFolded(on: boolean): void {
  folded = on;
  saveCardFolded(storage(), on);
  notify();
}

export function onTutorModeChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function notify(): void {
  for (const fn of [...listeners]) {
    try { fn(); } catch { /* one screen's redraw never stops another's */ }
  }
}

/** The line under the switch on the start menu and in the lobby. */
export const TUTOR_NOTE = 'At each of your decisions, suggests a good move and says why. Only on this device; switch it at any time.';
