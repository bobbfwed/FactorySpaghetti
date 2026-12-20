// When the page's audio context may sleep (battery, 2026-12-20). A running audio context keeps the
// phone's sound hardware awake even in silence, but a context the page suspended may not start
// again without a tap on some phones (iPhones were not tested), and the voice and the turn
// reminder must be able to sound with no tap, also in a background tab. So it sleeps only where
// that cannot matter:
//   - nothing can sound at all: Sound off and Voice off (the turn reminder's chime is a Sound);
//   - "quiet" screens, once nothing has sounded for AUDIO_IDLE_MS: a solo game paused, a game that
//     is over, the start menu. From each of them the next thing that sounds follows a tap on this
//     device (Resume, a new game, Join...), and a tap wakes the context.
// Everywhere else (a game under way, the lobby, a hidden page in a game with other people) it keeps
// running. Pure: the clock is passed in.

/** A quiet screen lets the audio sleep after this long without a sound (ms). */
export const AUDIO_IDLE_MS = 5000;

export interface AudioFacts {
  /** The "Sound" switch (table sounds and the turn reminder's chime). */
  readonly soundOn: boolean;
  /** The "Voice" switch. */
  readonly voiceOn: boolean;
  /** A quiet screen: a solo game paused, a game over, the start menu. */
  readonly quiet: boolean;
  /** When the last sound ends, or the audio last woke (page clock, ms). */
  readonly lastSoundAt: number;
  readonly now: number;
}

/** Whether anything could sound on this page now. A tap wakes the audio only then. */
export function canSound(f: Pick<AudioFacts, 'soundOn' | 'voiceOn'>): boolean {
  return f.soundOn || f.voiceOn;
}

/**
 * Whether the audio should sleep now, and when to look again (page clock, ms; null: only at the
 * next change).
 */
export function audioSleep(f: AudioFacts): { sleep: boolean; lookAt: number | null } {
  if (!canSound(f)) return { sleep: true, lookAt: null };
  if (!f.quiet) return { sleep: false, lookAt: null };
  const at = f.lastSoundAt + AUDIO_IDLE_MS;
  return f.now >= at ? { sleep: true, lookAt: null } : { sleep: false, lookAt: at };
}
