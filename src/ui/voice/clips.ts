// The recorded clips: which lines have one and where its file is. The index (voice-index.json) is
// written by the clip generator (tools/voice); a line without a clip in it is simply not spoken.
// Clip files are named after their content (a hash in the name), so a stored copy is never stale.

import index from './voice-index.json';

export interface VoiceClip {
  readonly file: string;
  readonly text: string;
  readonly ms: number;
  /** When some of its words begin (ms), for the pictures that follow the voice. */
  readonly cues?: Readonly<Record<string, number>>;
}

export interface VoiceIndex {
  readonly version: string;
  readonly voice: string;
  readonly clips: Readonly<Record<string, VoiceClip>>;
}

/** A clip file name the page will fetch: plain, inside voice/, an .mp3. */
const SAFE_FILE = /^[A-Za-z0-9._-]+\.mp3$/;

/** The index as shipped, read defensively (a damaged entry is left out, never an error). */
export function readIndex(x: unknown): VoiceIndex {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const clips: Record<string, VoiceClip> = {};
  const raw = o.clips && typeof o.clips === 'object' ? o.clips as Record<string, unknown> : {};
  for (const [id, c] of Object.entries(raw)) {
    if (!c || typeof c !== 'object') continue;
    const { file, text, ms, cues } = c as Record<string, unknown>;
    if (typeof file !== 'string' || !SAFE_FILE.test(file)) continue;
    clips[id] = { file, text: typeof text === 'string' ? text : '', ms: typeof ms === 'number' && Number.isFinite(ms) ? ms : 0 };
    if (cues && typeof cues === 'object') {
      clips[id] = { ...clips[id]!, cues: Object.fromEntries(Object.entries(cues).filter((e): e is [string, number] => Number.isFinite(e[1]))) };
    }
  }
  return { version: typeof o.version === 'string' ? o.version : '0', voice: typeof o.voice === 'string' ? o.voice : '', clips };
}

export const VOICE_INDEX: VoiceIndex = readIndex(index);

/** The site's base (a sub-path on GitHub Pages; './' in the build). */
function base(): string {
  try { return import.meta.env.BASE_URL ?? './'; } catch { return './'; }
}

/** The URL of a clip file. */
export function clipUrl(file: string): string {
  return `${base()}voice/${file}`;
}
