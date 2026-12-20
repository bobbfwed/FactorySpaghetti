// Table sounds, synthesized with the Web Audio API (no audio files). The audio context is only
// created after a user gesture (browser autoplay rules); until then, and wherever audio is
// unavailable, play() does nothing. Nothing here ever throws. The context is put to sleep where
// nothing can sound or on a quiet screen after a few seconds of silence (audioSleep.ts); a sound
// or a voice line asked for meanwhile wakes it first, and so does a tap.

import type { SoundName } from '../../table/transition';
import { deviceStorage, loadFeel, onFeelChange } from './feel';
import { audioSleep, canSound } from './audioSleep';

type Ctx = AudioContext;
/**
 * The table's sounds, the cue of the interface's Tesseract fanfare (tesseractFanfare.ts) and the
 * turn reminder's chime (ui/reminder).
 */
export type Cue = SoundName | 'tesseract' | 'lastRound' | 'reminder';

/** The same sound is not started again within this many milliseconds (a burst of ticks). */
const MIN_GAP_MS: Partial<Record<Cue, number>> = { tick: 70, belt: 60, place: 60, card: 90, dice: 300, tesseract: 400, reminder: 1500 };

/** The longest table sound (s): the audio is not put to sleep before one has finished. */
const LONGEST_CUE_MS = 1200;
/** A wake that takes longer than this (ms) counts as failed: the sound or line is dropped. */
const WAKE_TIMEOUT_MS = 1500;

export class Sound {
  enabled = true;
  /** The "Voice" switch: the voice plays through this context, so it must stay awake for it (audioSleep.ts). */
  voiceOn = false;
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private last = new Map<Cue, number>();
  /** The context is suspended by this page (audioSleep.ts), not by the browser: it may be woken without a tap. */
  private asleep = false;
  /** A quiet screen (a solo game paused, a game over, the start menu): the audio may sleep there. */
  private quiet = false;
  /** When the last sound ends, or the audio last woke (page clock, ms). */
  private lastSoundAt = -Infinity;
  private lookTimer: ReturnType<typeof setTimeout> | null = null;
  private waking: Promise<boolean> | null = null;
  /** A suspend() asked for by review() and not settled yet: the state still reads running meanwhile. */
  private suspending: Promise<void> | null = null;
  private readonly now: () => number;

  constructor(opts: { now?: () => number } = {}) {
    this.now = opts.now ?? ((): number => performance.now());
  }

  /** Call from a user gesture (pointerdown / keydown): creates or resumes the audio context. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const AC = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
        this.noteSound(0);
      }
      // A tap wakes the audio (iPhones may allow it only in a tap), unless nothing could sound. It
      // goes through wake(), so a sound or voice line asked for in the same tap waits for the
      // resume to settle instead of being dropped.
      const st = this.ctx.state;
      if (st !== 'closed' && canSound({ soundOn: this.enabled, voiceOn: this.voiceOn }) && (st !== 'running' || this.asleep || this.suspending)) {
        this.asleep = true;
        void this.wake();
      }
      this.review();
    } catch {
      this.ctx = null;
    }
  }

  /** Running and staying so: a sound can start at once (not while a sleep or a wake is under way). */
  get ready(): boolean { return !!this.ctx && this.ctx.state === 'running' && !this.asleep && !this.suspending && !this.waking; }

  /**
   * The audio may play: running, put to sleep by this page, or waking (wake() is waited on first).
   * False before the first tap, and while the browser holds it suspended.
   */
  get usable(): boolean { return !!this.ctx && (this.ctx.state === 'running' || this.asleep || !!this.suspending || !!this.waking); }

  /** The context is asleep by this page's own doing (for checks). */
  get sleeping(): boolean { return this.asleep; }

  /**
   * The audio context once a user gesture has created it (null before): the spoken voice
   * (ui/voice) plays its clips through it, independent of the "Sound" switch.
   */
  get context(): Ctx | null { return this.ctx; }

  play(name: Cue): void {
    if (!this.enabled || !this.ctx || !this.master || !this.usable) return;
    const now = this.now();
    const gap = MIN_GAP_MS[name] ?? 0;
    if (now - (this.last.get(name) ?? -1e9) < gap) return;
    this.last.set(name, now);
    this.noteSound(LONGEST_CUE_MS);
    const go = (): void => {
      if (!this.ctx || !this.master || this.ctx.state !== 'running') return;
      try {
        RECIPES[name](this.ctx, this.master, this);
      } catch { /* a node type missing in an old browser: stay silent */ }
    };
    if (this.ready) { go(); return; }
    // Asleep, falling asleep or waking by our own doing: woken first, then played (a little late).
    void this.wake().then(ok => { if (ok) go(); });
  }

  /**
   * Something will sound for `ms` from now (a voice line): the audio stays awake until then and
   * AUDIO_IDLE_MS after.
   */
  noteSound(ms: number): void {
    this.lastSoundAt = Math.max(this.lastSoundAt, this.now() + Math.max(0, ms));
    this.review();
  }

  /**
   * Wake the audio if this page put it to sleep. Resolves true once it runs (at once when it
   * already does), false when it cannot (no context, the browser refused, too slow).
   */
  wake(): Promise<boolean> {
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(false);
    if (this.waking) return this.waking;
    if (!this.asleep && !this.suspending) return Promise.resolve(ctx.state === 'running');
    this.asleep = false;
    const pendingSuspend = this.suspending;
    // resume() is asked for at once (still inside the tap when a tap asked: iPhones may allow it only
    // there); the browser carries out suspend and resume in the order asked. A suspend still pending
    // is waited for, and resume() asked again if the audio does not run after it.
    let first: Promise<void>;
    try { first = ctx.resume(); } catch (e) { first = Promise.reject(e); }
    first.catch(() => undefined);
    const p: Promise<boolean> = new Promise<boolean>(resolve => {
      const timer = setTimeout(() => resolve(false), WAKE_TIMEOUT_MS);
      void (async (): Promise<void> => {
        try {
          await first;
          if (pendingSuspend) {
            await pendingSuspend;
            if (ctx.state !== 'running') await ctx.resume();
          }
          clearTimeout(timer);
          resolve(ctx.state === 'running');
        } catch {
          clearTimeout(timer);
          resolve(false);
        }
      })();
    }).finally(() => { if (this.waking === p) this.waking = null; });
    this.waking = p;
    this.noteSound(0);
    return p;
  }

  /** The screen became quiet or not (audioSleep.ts). */
  setQuiet(quiet: boolean): void {
    if (quiet === this.quiet) return;
    this.quiet = quiet;
    // Quiet from now: the idle time counts from here, not from a sound long ago.
    if (quiet) this.lastSoundAt = Math.max(this.lastSoundAt, this.now());
    this.review();
  }

  /** Look at the rules again (audioSleep.ts): sleep now, or later, or wake for the switches. */
  review(): void {
    if (this.lookTimer) { clearTimeout(this.lookTimer); this.lookTimer = null; }
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    const r = audioSleep({ soundOn: this.enabled, voiceOn: this.voiceOn, quiet: this.quiet, lastSoundAt: this.lastSoundAt, now: this.now() });
    if (r.sleep) {
      if (ctx.state === 'running' && !this.waking && !this.asleep && !this.suspending) {
        this.asleep = true;
        const sp: Promise<void> = ctx.suspend()
          .catch(() => { if (!this.waking) this.asleep = false; })
          .finally(() => { if (this.suspending === sp) this.suspending = null; });
        this.suspending = sp;
      }
      return;
    }
    // Something can sound again while the audio sleeps or is falling asleep: wake it.
    if ((this.asleep || this.suspending) && !this.waking) void this.wake();
    if (r.lookAt !== null) this.lookTimer = setTimeout(() => { this.lookTimer = null; this.review(); }, Math.max(0, r.lookAt - this.now()) + 20);
  }

  /** One second of white noise, made once. */
  noiseBuffer(ctx: Ctx): AudioBuffer {
    if (!this.noise) {
      const n = ctx.sampleRate;
      const b = ctx.createBuffer(1, n, n);
      const d = b.getChannelData(0);
      let seed = 1;
      for (let i = 0; i < n; i++) { seed = (seed * 16807) % 2147483647; d[i] = (seed / 2147483647) * 2 - 1; }
      this.noise = b;
    }
    return this.noise;
  }

  dispose(): void {
    if (this.lookTimer) clearTimeout(this.lookTimer);
    this.lookTimer = null;
    try { void this.ctx?.close(); } catch { /* already closed */ }
    this.ctx = null;
    this.master = null;
  }
}

let shared: Sound | null = null;

/**
 * The page's one Sound (one audio context per page): the table view plays through it and the turn
 * reminder, which outlives the views, too. It follows the "Sound" and "Voice" switches by itself
 * (both off: the audio sleeps, audioSleep.ts). Never disposed.
 */
export function pageSound(): Sound {
  if (!shared) {
    const s = new Sound();
    const f = loadFeel(deviceStorage(), false);
    s.enabled = f.sound;
    s.voiceOn = f.voice;
    // A switch turned on while the audio slept (Sound and Voice both off): this runs inside the
    // click, so the audio is woken now, while a tap allows it (review() wakes it).
    onFeelChange(next => { s.enabled = next.sound; s.voiceOn = next.voice; s.review(); });
    shared = s;
  }
  return shared;
}

// ── Recipes ─────────────────────────────────────────────────────────────────────────────────────

/** A tone with an attack/decay envelope, optionally gliding to `to` Hz. */
function tone(ctx: Ctx, out: AudioNode, o: { type: OscillatorType; from: number; to?: number; at?: number; dur: number; gain: number }): void {
  const t = ctx.currentTime + (o.at ?? 0);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = o.type;
  osc.frequency.setValueAtTime(o.from, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.gain, t + Math.min(0.012, o.dur / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + o.dur + 0.02);
}

/** A burst of filtered noise. */
function hiss(ctx: Ctx, out: AudioNode, s: Sound, o: { at?: number; dur: number; gain: number; freq: number; q?: number; sweepTo?: number }): void {
  const t = ctx.currentTime + (o.at ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = s.noiseBuffer(ctx);
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.setValueAtTime(o.freq, t);
  if (o.sweepTo) f.frequency.exponentialRampToValueAtTime(o.sweepTo, t + o.dur);
  f.Q.value = o.q ?? 1.2;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.gain, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(f).connect(g).connect(out);
  src.start(t, Math.random() * 0.5);
  src.stop(t + o.dur + 0.02);
}

const RECIPES: Record<Cue, (ctx: Ctx, out: AudioNode, s: Sound) => void> = {
  // A Tesseract or Bonus Tesseract gained: a short bright chime, two notes a fifth apart with a shimmer.
  tesseract: (ctx, out) => {
    tone(ctx, out, { type: 'triangle', from: 784, dur: 0.22, gain: 0.26 });
    tone(ctx, out, { type: 'triangle', from: 1175, at: 0.09, dur: 0.45, gain: 0.26 });
    tone(ctx, out, { type: 'sine', from: 2350, at: 0.09, dur: 0.35, gain: 0.05 });
  },
  // The last round: a low bell and a higher one, like a clock about to strike.
  lastRound: (ctx, out) => {
    tone(ctx, out, { type: 'triangle', from: 392, dur: 0.4, gain: 0.3 });
    tone(ctx, out, { type: 'triangle', from: 587, at: 0.22, dur: 0.6, gain: 0.3 });
    tone(ctx, out, { type: 'sine', from: 1174, at: 0.22, dur: 0.45, gain: 0.06 });
  },
  // Dice rattling on wood: a handful of short knocks, closer together as they settle.
  dice: (ctx, out, s) => {
    const hits = [0, 0.09, 0.16, 0.25, 0.31, 0.4, 0.46, 0.55];
    hits.forEach((at, i) => {
      hiss(ctx, out, s, { at, dur: 0.05, gain: 0.5 - i * 0.04, freq: 1800 + (i % 3) * 700, q: 3 });
      tone(ctx, out, { type: 'triangle', from: 520 + (i % 2) * 140, at, dur: 0.05, gain: 0.12 });
    });
  },
  // A tile set down: a soft low thump and a click.
  place: (ctx, out, s) => {
    tone(ctx, out, { type: 'sine', from: 170, to: 70, dur: 0.16, gain: 0.55 });
    hiss(ctx, out, s, { dur: 0.04, gain: 0.22, freq: 2600, q: 2 });
  },
  // A belt link clicking into a hole.
  belt: (ctx, out, s) => {
    hiss(ctx, out, s, { dur: 0.03, gain: 0.3, freq: 3200, q: 4 });
    tone(ctx, out, { type: 'square', from: 1400, to: 900, dur: 0.035, gain: 0.05 });
  },
  // A material arriving: a short bright tick.
  tick: (ctx, out) => {
    tone(ctx, out, { type: 'sine', from: 1250, to: 1600, dur: 0.06, gain: 0.16 });
  },
  // A card sliding: a swish.
  card: (ctx, out, s) => {
    hiss(ctx, out, s, { dur: 0.18, gain: 0.32, freq: 900, q: 0.8, sweepTo: 3800 });
  },
  // Your turn: two rising bell notes.
  turn: (ctx, out) => {
    tone(ctx, out, { type: 'triangle', from: 659, dur: 0.35, gain: 0.32 });
    tone(ctx, out, { type: 'sine', from: 1318, dur: 0.3, gain: 0.08 });
    tone(ctx, out, { type: 'triangle', from: 988, at: 0.13, dur: 0.5, gain: 0.32 });
    tone(ctx, out, { type: 'sine', from: 1976, at: 0.13, dur: 0.4, gain: 0.06 });
  },
  // A decision is waiting for you: three quick beeps.
  alert: (ctx, out) => {
    for (const at of [0, 0.13, 0.26]) tone(ctx, out, { type: 'square', from: 880, at, dur: 0.08, gain: 0.1 });
  },
  // Not allowed: a low buzz.
  refuse: (ctx, out) => {
    tone(ctx, out, { type: 'sawtooth', from: 190, to: 120, dur: 0.2, gain: 0.12 });
  },
  // The turn reminder: a soft three-note chime, high-low-high like a doorbell, about a second long
  // (gentler than `alert`'s beeps, and unlike `turn` it falls before it rises).
  reminder: (ctx, out) => {
    const notes: readonly [hz: number, at: number, dur: number][] = [[1047, 0, 0.4], [784, 0.3, 0.4], [1047, 0.6, 0.45]];
    for (const [hz, at, dur] of notes) {
      tone(ctx, out, { type: 'sine', from: hz, at, dur, gain: 0.3 });
      tone(ctx, out, { type: 'sine', from: hz * 2, at, dur: dur * 0.6, gain: 0.04 });
    }
  },
  // Game over: a little rising arpeggio.
  over: (ctx, out) => {
    [523, 659, 784, 1047].forEach((f, i) => tone(ctx, out, { type: 'triangle', from: f, at: i * 0.12, dur: i === 3 ? 0.7 : 0.25, gain: 0.28 }));
  },
};
