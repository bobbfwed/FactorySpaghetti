// The voice's audio: the recorded clips fetched, decoded and played through Web Audio on the page's
// one audio context (game/sound.ts). Once a tap has unlocked that context, a line can start with no
// new tap, also in a background tab (an <audio> element could not). The clip files (a few kilobytes
// each) are kept once fetched; decoded clips take far more memory, so only the last few are kept.
// A fetch or decode that fails is answered "not ready", and the line is skipped.

import type { Sound } from '../game/sound';
import { clipUrl, type VoiceIndex } from './clips';
import type { VoiceBackend, VoicePlaying } from './player';

/**
 * The voice's volume: a little above the sound effects. Measured on the recorded clips (2026-12-20):
 * at 0.55 a line's speech ran about 6 dB above the "Your turn" chime (RMS of the sounding part,
 * -22 against -28 dBFS); at 0.4 it is about 3 dB above (-24.7 dBFS, peaks near -10 dBFS).
 */
export const VOICE_GAIN = 0.4;
/** Decoded clips kept at once. */
const DECODED_KEEP = 8;
/** Clip files fetched at once while warming up. */
const WARM_PARALLEL = 3;

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export class WebVoiceBackend implements VoiceBackend {
  private readonly bytes = new Map<string, ArrayBuffer>();
  private readonly fetching = new Map<string, Promise<ArrayBuffer | null>>();
  /** Decoded clips, the most recently used last. */
  private readonly decoded = new Map<string, AudioBuffer>();
  private readonly warmQueue: string[] = [];
  private warmActive = 0;
  /** For development checks only: every line has a made-up clip of this length (a tone), no file. */
  fakeMs: number | null = null;

  constructor(private readonly sound: Sound, private readonly index: VoiceIndex, private readonly fetcher: Fetcher = (u, i) => fetch(u, i)) {}

  /**
   * Running, or asleep by the page's own doing (game/audioSleep.ts): a line is never lost because
   * the page put the audio to sleep; load() wakes it first.
   */
  unlocked(): boolean {
    return this.sound.usable;
  }

  has(id: string): boolean {
    return this.fakeMs !== null || !!this.index.clips[id];
  }

  private fileOf(id: string): string | null {
    if (this.fakeMs !== null) return `fake:${id}`;
    return this.index.clips[id]?.file ?? null;
  }

  durationMs(id: string): number | null {
    const f = this.fileOf(id);
    const b = f ? this.decoded.get(f) : undefined;
    if (b) return Math.round(b.duration * 1000);
    if (this.fakeMs !== null) return this.fakeMs;
    const ms = this.index.clips[id]?.ms;
    return ms && ms > 0 ? ms : null;
  }

  /** Decoded and the audio running: it can start at once (asleep: load() wakes it). */
  ready(id: string): boolean {
    const f = this.fileOf(id);
    return f !== null && this.decoded.has(f) && this.sound.ready;
  }

  async load(id: string): Promise<boolean> {
    try {
      const file = this.fileOf(id);
      const ctx = this.sound.context;
      if (!file || !ctx) return false;
      // The page may have put the audio to sleep (game/audioSleep.ts): wake it for the line.
      if (!(await this.sound.wake())) return false;
      if (this.decoded.has(file)) return true;
      let buffer: AudioBuffer;
      if (this.fakeMs !== null) buffer = fakeClip(ctx, this.fakeMs);
      else {
        const raw = await this.fetchFile(file, false);
        if (!raw) return false;
        // decodeAudioData takes the bytes over: give it a copy, so the stored file stays usable.
        buffer = await ctx.decodeAudioData(raw.slice(0));
      }
      this.keep(file, buffer);
      return true;
    } catch {
      return false;
    }
  }

  start(id: string, ended: () => void): VoicePlaying | null {
    const file = this.fileOf(id);
    const ctx = this.sound.context;
    const buffer = file ? this.decoded.get(file) : undefined;
    if (!ctx || !buffer || !file || ctx.state !== 'running') return null;
    this.keep(file, buffer);
    // The audio stays awake for the whole line (and a few seconds after).
    this.sound.noteSound(buffer.duration * 1000);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = VOICE_GAIN;
    src.connect(gain).connect(ctx.destination);
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      ctx.removeEventListener('statechange', onState);
      try { src.disconnect(); gain.disconnect(); } catch { /* already disconnected */ }
      ended();
    };
    /** Cut off for good: silent at once, and it cannot play its rest when the audio resumes. */
    const kill = (): void => {
      try { gain.disconnect(); } catch { /* already disconnected */ }
      try { src.stop(); } catch { /* not started, or stopped */ }
      finish();
    };
    // The audio was suspended or interrupted mid-line (the screen locked, another app came to the
    // front): the line ends now instead of finishing late when the audio resumes.
    const onState = (): void => { if (ctx.state !== 'running') kill(); };
    ctx.addEventListener('statechange', onState);
    src.onended = finish;
    src.start();
    return {
      stop: (fadeMs: number): void => {
        if (fadeMs <= 0 || ctx.state !== 'running') { kill(); return; }
        try {
          const t = ctx.currentTime;
          const end = t + Math.max(0.01, fadeMs / 1000);
          gain.gain.cancelScheduledValues(t);
          gain.gain.setValueAtTime(gain.gain.value, t);
          gain.gain.linearRampToValueAtTime(0, end);
          src.stop(end + 0.01);
        } catch { finish(); }
      },
    };
  }

  /**
   * Fetch these clips in the background, a few at a time and at low priority, the first ones first.
   * Clips already stored or on their way are skipped. Without Voice nothing is asked for (the caller checks).
   */
  warm(ids: readonly string[]): void {
    if (this.fakeMs !== null) return;
    for (const id of ids) {
      const f = this.index.clips[id]?.file;
      if (!f || this.bytes.has(f) || this.fetching.has(f) || this.warmQueue.includes(f)) continue;
      this.warmQueue.push(f);
    }
    this.drainWarm();
  }

  /** Clip files stored (for checks). */
  get stored(): number {
    return this.bytes.size;
  }

  private drainWarm(): void {
    while (this.warmActive < WARM_PARALLEL && this.warmQueue.length > 0) {
      const f = this.warmQueue.shift()!;
      this.warmActive++;
      void this.fetchFile(f, true).finally(() => { this.warmActive--; this.drainWarm(); });
    }
  }

  private fetchFile(file: string, low: boolean): Promise<ArrayBuffer | null> {
    const have = this.bytes.get(file);
    if (have) return Promise.resolve(have);
    const on = this.fetching.get(file);
    if (on) return on;
    const init = (low ? { priority: 'low' } : {}) as RequestInit;
    const p = this.fetcher(clipUrl(file), init)
      .then(r => (r.ok ? r.arrayBuffer() : null))
      .then(b => { if (b) this.bytes.set(file, b); return b; }, () => null)
      .finally(() => { this.fetching.delete(file); });
    this.fetching.set(file, p);
    return p;
  }

  private keep(file: string, buffer: AudioBuffer): void {
    this.decoded.delete(file);
    this.decoded.set(file, buffer);
    while (this.decoded.size > DECODED_KEEP) {
      const oldest = this.decoded.keys().next().value as string;
      this.decoded.delete(oldest);
    }
  }
}

/** A made-up clip for development checks: a soft tone of `ms`, fading in and out. */
function fakeClip(ctx: AudioContext, ms: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const n = Math.max(1, Math.round((rate * ms) / 1000));
  const b = ctx.createBuffer(1, n, rate);
  const d = b.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, i / (rate * 0.02), (n - i) / (rate * 0.02));
    d[i] = Math.sin((2 * Math.PI * 330 * i) / rate) * 0.2 * env;
  }
  return b;
}
