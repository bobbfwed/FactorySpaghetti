// "Feel" settings (animation speed, sound, vibration, turn reminder, voice), remembered per device, and the
// haptic patterns. Storage and the vibrate function are passed in, so this is testable without a browser.

import type { AnimSpeed } from '../../table/playback';
import { VOICE_KINDS, type VoiceKind } from '../voice/kinds';

export interface Feel {
  speed: AnimSpeed;
  sound: boolean;
  vibrate: boolean;
  /** The turn reminder (ui/reminder): a flash and a sound after 45 seconds without input, online only. */
  reminder: boolean;
  /** Spoken prompts (ui/voice), independent of `sound`. */
  voice: boolean;
  /** The kinds of spoken prompt switched off on this device (each has its own switch under Voice). */
  voiceOff: VoiceKind[];
}

export const FEEL_KEY = 'fs.feel';
const SPEEDS: readonly AnimSpeed[] = ['off', 'fast', 'normal'];

/** Normal speed, or no animation when the system asks for reduced motion. */
export function defaultFeel(reducedMotion: boolean): Feel {
  return { speed: reducedMotion ? 'off' : 'normal', sound: true, vibrate: true, reminder: true, voice: true, voiceOff: [] };
}

/** Known kinds only, each once, in the order of their switches. */
function voiceOffOf(v: unknown): VoiceKind[] {
  if (!Array.isArray(v)) return [];
  return VOICE_KINDS.filter(k => v.includes(k));
}

interface KeyValue { getItem(k: string): string | null; setItem(k: string, v: string): void }

export function loadFeel(storage: KeyValue | null | undefined, reducedMotion: boolean): Feel {
  const base = defaultFeel(reducedMotion);
  try {
    const raw = storage?.getItem(FEEL_KEY);
    if (!raw) return base;
    const v = JSON.parse(raw) as Partial<Record<keyof Feel, unknown>>;
    return {
      speed: SPEEDS.includes(v.speed as AnimSpeed) ? v.speed as AnimSpeed : base.speed,
      sound: typeof v.sound === 'boolean' ? v.sound : base.sound,
      vibrate: typeof v.vibrate === 'boolean' ? v.vibrate : base.vibrate,
      // Stored before the reminder existed: it is on.
      reminder: typeof v.reminder === 'boolean' ? v.reminder : base.reminder,
      // Stored before the voice existed: Voice on, nothing switched off.
      voice: typeof v.voice === 'boolean' ? v.voice : base.voice,
      voiceOff: voiceOffOf(v.voiceOff),
    };
  } catch {
    return base;
  }
}

const listeners = new Set<(feel: Feel) => void>();

/** Remember the settings, and tell every listener (the page's sound, the turn reminder) at once. */
export function saveFeel(storage: KeyValue | null | undefined, feel: Feel): void {
  try { storage?.setItem(FEEL_KEY, JSON.stringify(feel)); } catch { /* private mode, quota: not remembered */ }
  for (const fn of [...listeners]) {
    try { fn(feel); } catch { /* a listener's failure is its own */ }
  }
}

/** Called with the new settings whenever they are saved; the returned function stops listening. */
export function onFeelChange(fn: (feel: Feel) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Change some settings on this device (for views that keep no copy of their own, like the text view). */
export function setDeviceFeel(patch: Partial<Feel>): Feel {
  const next = { ...loadFeel(deviceStorage(), prefersReducedMotion()), ...patch };
  saveFeel(deviceStorage(), next);
  return next;
}

/** The browser's storage, or null where reading it throws (blocked cookies, some private modes). */
export function deviceStorage(): KeyValue | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

export function prefersReducedMotion(): boolean {
  try { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

// ── Haptics ─────────────────────────────────────────────────────────────────────────────────────
export type Haptic = 'turn' | 'prompt' | 'confirm' | 'refuse' | 'reminder';

export const HAPTIC_PATTERN: Readonly<Record<Haptic, number | number[]>> = {
  turn: [35, 70, 35],
  prompt: [60, 50, 60, 50, 60],
  confirm: 14,
  refuse: [45, 35, 45],
  // The turn reminder: two longer, softer pulses.
  reminder: [120, 140, 120],
};

/** Phones that can vibrate (Android browsers); iOS Safari has no navigator.vibrate. */
export function canVibrate(): boolean {
  try { return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'; } catch { return false; }
}

export function vibrate(kind: Haptic, feel: Feel): void {
  if (!feel.vibrate || !canVibrate()) return;
  try { navigator.vibrate(HAPTIC_PATTERN[kind]); } catch { /* not allowed before a user gesture, or not supported */ }
}
