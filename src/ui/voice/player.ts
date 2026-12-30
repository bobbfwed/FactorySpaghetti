// The voice's queue: one spoken line at a time, never overlapping and never cut off by another
// notification. A line asked for while another plays waits; it starts once the previous line has
// ended and a short pause has passed, so two notifications are heard as two (the owner's words of
// 20 December 2026). The one exception is the introduction: the player moves on, so the caption
// being read stops at once (a quick fade) when another step is shown.
//
// Pure: the clock, the audio (VoiceBackend) and the settings are passed in, so the tests drive it
// with a fake clock and a fake backend. Nothing here throws to its caller.

import { kindOf, type VoiceKind } from './kinds';

export interface VoiceClock {
  now(): number;
  later(fn: () => void, ms: number): unknown;
  cancel(handle: unknown): void;
}

/** A line being played: it can be stopped with a short fade. */
export interface VoicePlaying {
  stop(fadeMs: number): void;
}

/** The audio side: the clips and the page's audio context. */
export interface VoiceBackend {
  /** The page's audio may play (the browser allowed it after the player's first tap or key). */
  unlocked(): boolean;
  /** A clip exists for this line. */
  has(id: string): boolean;
  /** The clip is ready to start at once. */
  ready(id: string): boolean;
  /** Get the clip ready (fetch and decode); true when it is, false when it cannot be. Never rejects. */
  load(id: string): Promise<boolean>;
  /** Start a ready clip; `ended` is called once when it has finished. Null when it cannot start. */
  start(id: string, ended: () => void): VoicePlaying | null;
  /** The clip's length (ms), or null when it is not known. */
  durationMs?(id: string): number | null;
}

export interface VoiceSettings {
  /** The "Voice" switch. */
  readonly on: boolean;
  /** The kinds switched off. */
  readonly off: ReadonlySet<VoiceKind>;
}

export interface VoiceEvents {
  /** A line started to be heard. */
  started?(id: string): void;
  /** A line ended (finished, or stopped). */
  ended?(id: string): void;
}

export const VOICE_TIMING = {
  /** Between the end of one line and the start of the next. */
  pauseMs: 500,
  /** A line that belongs to a sound-effect cue starts this long after the cue. */
  afterCueMs: 400,
  /** A line that waited longer than this is dropped when its turn comes (not the game-over lines). */
  staleMs: 8000,
  /** "Ten seconds left" is dropped after this (it would be wrong by then). */
  timeStaleMs: 3000,
  /** A clip not ready this long after its moment is skipped (a slow or offline device never waits). */
  readyMs: 1500,
  /** The fade of a line stopped early (no click). */
  fadeMs: 80,
  /** At most this many lines wait. */
  maxWaiting: 4,
  /**
   * A line whose end never comes (the audio was suspended mid-line: the screen locked, another app
   * came to the front) is ended this long after its clip's length, so it never blocks the lines after it.
   */
  guardMs: 1500,
  /** The guard for a clip of unknown length. */
  unknownLengthMs: 30_000,
} as const;

export interface SayOptions {
  /** The line follows a sound-effect cue played just now: start it VOICE_TIMING.afterCueMs later. */
  readonly afterCue?: boolean;
}

interface Waiting {
  readonly id: string;
  readonly kind: VoiceKind;
  /** When it may start (asked for, plus the gap after its cue). */
  readonly at: number;
}

type Current =
  | { readonly id: string; readonly kind: VoiceKind; readonly token: number; readonly state: 'loading'; readonly timer: unknown }
  | { readonly id: string; readonly kind: VoiceKind; readonly token: number; readonly state: 'playing'; handle: VoicePlaying | null; guard: unknown };

const isOver = (id: string): boolean => id === 'over' || id.startsWith('over.');

export class VoicePlayer {
  private queue: Waiting[] = [];
  private cur: Current | null = null;
  private lastEnd = -1e12;
  /** The last line was an introduction caption cut off by navigation: the next caption needs no pause. */
  private quickNext = false;
  private timer: unknown = null;
  private tokens = 0;
  private disposed = false;

  constructor(private readonly o: {
    readonly backend: VoiceBackend;
    readonly clock: VoiceClock;
    readonly settings: () => VoiceSettings;
    readonly events?: VoiceEvents;
  }) {}

  /** The line being heard now, or null. */
  get speaking(): string | null {
    return this.cur?.state === 'playing' ? this.cur.id : null;
  }

  /** The lines waiting, in order. */
  get waiting(): string[] {
    return this.queue.map(q => q.id);
  }

  /** Whether this line is being heard, is loading, or waits for its turn (false: it is not going to be spoken). */
  expects(id: string): boolean {
    return this.cur?.id === id || this.queue.some(q => q.id === id);
  }

  /**
   * Ask for a line. It is dropped (false) when Voice or its kind is off, before the page's audio was
   * unlocked, when it has no clip, or when the same line is already playing or waiting.
   */
  say(id: string, opts: SayOptions = {}): boolean {
    if (this.disposed) return false;
    const kind = kindOf(id);
    if (!kind || !this.allowed(kind)) return false;
    try {
      if (!this.o.backend.unlocked() || !this.o.backend.has(id)) return false;
    } catch { return false; }
    if (this.cur?.id === id || this.queue.some(q => q.id === id)) return false;
    if (this.queue.length >= VOICE_TIMING.maxWaiting) {
      // Make room: the oldest waiting line that is not a game-over line goes.
      const i = this.queue.findIndex(q => !isOver(q.id));
      if (i < 0) return false;
      this.queue.splice(i, 1);
    }
    this.queue.push({ id, kind, at: this.o.clock.now() + (opts.afterCue ? VOICE_TIMING.afterCueMs : 0) });
    this.pump();
    return true;
  }

  /**
   * The player moved to another introduction step (or closed it): the caption being read stops at
   * once and the captions waiting are removed. Other lines are not touched.
   */
  stopIntro(): void {
    this.queue = this.queue.filter(q => q.kind !== 'intro');
    if (this.cur?.kind === 'intro') this.cut(true);
    this.pump();
  }

  /** A kind was just switched off (the settings already say so): stop it and drop what waits of it. */
  switchOff(kind: VoiceKind): void {
    this.queue = this.queue.filter(q => q.kind !== kind);
    if (this.cur?.kind === kind) this.cut(false);
    this.pump();
  }

  /** The settings changed: drop what is no longer allowed, and stop the line playing if it is not. */
  refresh(): void {
    this.queue = this.queue.filter(q => this.allowed(q.kind));
    if (this.cur && !this.allowed(this.cur.kind)) this.cut(false);
    this.pump();
  }

  dispose(): void {
    this.queue = [];
    if (this.cur) this.cut(false);
    this.clearTimer();
    this.disposed = true;
  }

  private allowed(kind: VoiceKind): boolean {
    const s = this.o.settings();
    return s.on && !s.off.has(kind);
  }

  private stale(w: Waiting, now: number): boolean {
    if (isOver(w.id)) return false;
    const limit = w.id === 'time.ten' ? VOICE_TIMING.timeStaleMs : VOICE_TIMING.staleMs;
    return now - w.at > limit;
  }

  private clearTimer(): void {
    if (this.timer !== null) { this.o.clock.cancel(this.timer); this.timer = null; }
  }

  /** Start the next line when its time has come (or set a timer for it). */
  private pump(): void {
    if (this.disposed || this.cur) return;
    this.clearTimer();
    while (this.queue.length > 0) {
      const head = this.queue[0]!;
      const now = this.o.clock.now();
      // After a caption cut off by the player's navigation, the next caption follows at once; any
      // other line still gets the usual pause, so it is heard as a notification of its own.
      const gap = this.quickNext && head.kind === 'intro' ? 0 : VOICE_TIMING.pauseMs;
      const startAt = Math.max(head.at, this.lastEnd + gap);
      if (now < startAt) {
        this.timer = this.o.clock.later(() => { this.timer = null; this.pump(); }, startAt - now);
        return;
      }
      this.queue.shift();
      if (this.stale(head, now) || !this.allowed(head.kind)) continue;
      let has = false;
      try { has = this.o.backend.has(head.id); } catch { has = false; }
      if (!has) continue;
      this.begin(head);
      return;
    }
  }

  private begin(w: Waiting): void {
    let ready = false;
    try { ready = this.o.backend.ready(w.id); } catch { ready = false; }
    if (ready) { this.play(w); return; }
    const token = ++this.tokens;
    // Not ready in time: skipped, and the queue moves on (a later answer is kept for next time).
    const timer = this.o.clock.later(() => { if (this.cur?.token === token) { this.cur = null; this.pump(); } }, VOICE_TIMING.readyMs);
    this.cur = { id: w.id, kind: w.kind, token, state: 'loading', timer };
    const settle = (ok: boolean): void => {
      if (this.cur?.token !== token) return;
      this.o.clock.cancel(timer);
      if (!ok) { this.cur = null; this.pump(); return; }
      this.play(w);
    };
    let p: Promise<boolean>;
    try { p = this.o.backend.load(w.id); } catch { p = Promise.resolve(false); }
    p.then(settle, () => settle(false));
  }

  private play(w: Waiting): void {
    const token = ++this.tokens;
    const cur: Current = { id: w.id, kind: w.kind, token, state: 'playing', handle: null, guard: null };
    this.cur = cur;
    let handle: VoicePlaying | null = null;
    try { handle = this.o.backend.start(w.id, () => this.ended(token)); } catch { handle = null; }
    if (this.cur !== cur) return; // ended already
    if (!handle) { this.cur = null; this.pump(); return; }
    cur.handle = handle;
    // The end never came (the audio was suspended mid-line): the line is stopped for good (it never
    // plays its rest late, when the audio resumes) and the queue moves on.
    let length: number | null = null;
    try { length = this.o.backend.durationMs?.(w.id) ?? null; } catch { length = null; }
    cur.guard = this.o.clock.later(() => {
      if (this.cur !== cur) return;
      cur.guard = null;
      try { handle?.stop(0); } catch { /* already stopped */ }
      this.ended(token);
    }, (length !== null && length > 0 ? length : VOICE_TIMING.unknownLengthMs) + VOICE_TIMING.guardMs);
    try { this.o.events?.started?.(w.id); } catch { /* the listener's problem */ }
  }

  private ended(token: number): void {
    const c = this.cur;
    if (!c || c.token !== token) return;
    this.cur = null;
    if (c.state === 'playing' && c.guard !== null) this.o.clock.cancel(c.guard);
    this.lastEnd = this.o.clock.now();
    this.quickNext = false;
    try { this.o.events?.ended?.(c.id); } catch { /* the listener's problem */ }
    this.pump();
  }

  /**
   * Stop the current line now. `quick`: the introduction moved on, so the next caption may follow
   * right after the fade; otherwise the usual pause follows.
   */
  private cut(quick: boolean): void {
    const c = this.cur;
    if (!c) return;
    this.cur = null;
    const now = this.o.clock.now();
    if (c.state === 'loading') { this.o.clock.cancel(c.timer); return; }
    if (c.guard !== null) this.o.clock.cancel(c.guard);
    try { c.handle?.stop(VOICE_TIMING.fadeMs); } catch { /* already stopped */ }
    this.lastEnd = now + VOICE_TIMING.fadeMs;
    this.quickNext = quick;
    try { this.o.events?.ended?.(c.id); } catch { /* the listener's problem */ }
  }
}
