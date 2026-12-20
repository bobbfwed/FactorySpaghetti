// The page's audio sleeps only where that cannot cost a sound (battery, 2026-12-20): with Sound and
// Voice both off, and on a quiet screen (a solo game paused, a game over, the start menu) after
// AUDIO_IDLE_MS of silence. A sound or a voice line asked for while it sleeps wakes it first and is
// not lost; a tap wakes it too. Checked with a made-up audio context and clock.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUDIO_IDLE_MS, audioSleep, canSound } from '../audioSleep';
import { Sound } from '../sound';
import { WebVoiceBackend } from '../../voice/webAudio';
import type { VoiceIndex } from '../../voice/clips';
import type { VoiceSettings } from '../../voice/player';

class FakeNode {
  gain = { value: 1, setValueAtTime: (): void => undefined, exponentialRampToValueAtTime: (): void => undefined, linearRampToValueAtTime: (): void => undefined, cancelScheduledValues: (): void => undefined };
  frequency = { setValueAtTime: (): void => undefined, exponentialRampToValueAtTime: (): void => undefined, value: 0 };
  Q = { value: 0 };
  type = '';
  buffer: unknown = null;
  onended: (() => void) | null = null;
  connect<T>(n: T): T { return n; }
  disconnect(): void { /* nothing */ }
  start(): void { /* nothing */ }
  stop(): void { /* nothing */ }
}

class FakeContext {
  static made: FakeContext[] = [];
  state: 'running' | 'suspended' | 'closed' = 'running';
  currentTime = 0;
  sampleRate = 8000;
  destination = new FakeNode();
  nodes = 0;
  suspends = 0;
  resumes = 0;
  /** A resume the browser refuses (a phone that wants a tap). */
  refuse = false;
  private listeners = new Set<() => void>();
  constructor() { FakeContext.made.push(this); }
  createGain(): FakeNode { this.nodes++; return new FakeNode(); }
  createOscillator(): FakeNode { this.nodes++; return new FakeNode(); }
  createBufferSource(): FakeNode { this.nodes++; return new FakeNode(); }
  createBiquadFilter(): FakeNode { this.nodes++; return new FakeNode(); }
  createBuffer(_c: number, n: number): { getChannelData(): Float32Array; duration: number } { return { getChannelData: () => new Float32Array(n), duration: n / 8000 }; }
  decodeAudioData(): Promise<{ duration: number }> { return Promise.resolve({ duration: 0.8 }); }
  suspend(): Promise<void> { this.suspends++; this.state = 'suspended'; this.fire(); return Promise.resolve(); }
  resume(): Promise<void> {
    this.resumes++;
    if (this.refuse) return Promise.reject(new Error('needs a tap'));
    this.state = 'running'; this.fire(); return Promise.resolve();
  }
  close(): Promise<void> { this.state = 'closed'; return Promise.resolve(); }
  addEventListener(_t: string, fn: () => void): void { this.listeners.add(fn); }
  removeEventListener(_t: string, fn: () => void): void { this.listeners.delete(fn); }
  private fire(): void { for (const f of [...this.listeners]) f(); }
}

let now = 0;
beforeEach(() => {
  vi.useFakeTimers();
  now = 0;
  FakeContext.made = [];
  (globalThis as unknown as { window: unknown }).window = { AudioContext: FakeContext };
});
afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as unknown as { window?: unknown }).window;
});

/** Move the made-up clock and its timers on. */
async function advance(ms: number): Promise<void> {
  now += ms;
  await vi.advanceTimersByTimeAsync(ms);
}

function sound(opts: { sound?: boolean; voice?: boolean } = {}): { s: Sound; ctx: FakeContext } {
  const s = new Sound({ now: (): number => now });
  s.enabled = opts.sound ?? true;
  s.voiceOn = opts.voice ?? true;
  s.unlock();
  return { s, ctx: FakeContext.made[0]! };
}

describe('the rules (pure)', () => {
  const base = { soundOn: true, voiceOn: true, quiet: false, lastSoundAt: 0, now: 100_000 };
  it('never sleeps during a game, however long the silence', () => {
    expect(audioSleep(base)).toEqual({ sleep: false, lookAt: null });
  });
  it('sleeps at once when nothing can sound (Sound and Voice off), not with either on', () => {
    expect(audioSleep({ ...base, soundOn: false, voiceOn: false }).sleep).toBe(true);
    expect(audioSleep({ ...base, soundOn: false }).sleep).toBe(false);
    expect(audioSleep({ ...base, voiceOn: false }).sleep).toBe(false);
    expect(canSound({ soundOn: false, voiceOn: false })).toBe(false);
  });
  it('on a quiet screen, sleeps AUDIO_IDLE_MS after the last sound, and says when to look', () => {
    expect(audioSleep({ ...base, quiet: true, lastSoundAt: 99_000 })).toEqual({ sleep: false, lookAt: 99_000 + AUDIO_IDLE_MS });
    expect(audioSleep({ ...base, quiet: true, lastSoundAt: 100_000 - AUDIO_IDLE_MS }).sleep).toBe(true);
  });
});

describe('the page\'s audio context', () => {
  it('keeps running through a long silent game', async () => {
    const { ctx } = sound();
    await advance(10 * 60_000);
    expect(ctx.state).toBe('running');
    expect(ctx.suspends).toBe(0);
  });

  it('sleeps when Sound and Voice are both off, and a tap does not wake it then', async () => {
    const { s, ctx } = sound();
    s.enabled = false; s.voiceOn = false; s.review();
    expect(ctx.state).toBe('suspended');
    s.unlock();
    expect(ctx.state).toBe('suspended');
    // Sound switched on again: the next tap or sound wakes it.
    s.enabled = true; s.review();
    s.play('turn');
    await advance(10);
    expect(ctx.state).toBe('running');
  });

  it('on a quiet screen sleeps after the idle time from the last sound, not before', async () => {
    const { s, ctx } = sound();
    s.setQuiet(true);
    await advance(AUDIO_IDLE_MS - 100);
    expect(ctx.state).toBe('running');
    s.play('over');
    await advance(AUDIO_IDLE_MS);
    expect(ctx.state).toBe('running'); // the sound's own length is counted too
    await advance(2000);
    expect(ctx.state).toBe('suspended');
    // Not quiet any more (Resume pressed: that tap wakes it).
    s.setQuiet(false);
    s.unlock();
    expect(ctx.state).toBe('running');
    await advance(60_000);
    expect(ctx.state).toBe('running');
  });

  it('a sound asked for while asleep wakes the audio and is played, not lost', async () => {
    const { s, ctx } = sound();
    s.setQuiet(true);
    await advance(AUDIO_IDLE_MS + 100);
    expect(ctx.state).toBe('suspended');
    const before = ctx.nodes;
    s.play('turn');
    await advance(5);
    expect(ctx.state).toBe('running');
    expect(ctx.nodes).toBeGreaterThan(before);
    // And sleeps again after the idle time.
    await advance(AUDIO_IDLE_MS + 2000);
    expect(ctx.state).toBe('suspended');
  });

  it('a context the browser suspended (not this page) is left alone, as before', async () => {
    const { s, ctx } = sound();
    ctx.state = 'suspended';
    expect(s.usable).toBe(false);
    const before = ctx.nodes;
    s.play('turn');
    await advance(5);
    expect(ctx.resumes).toBe(0);
    expect(ctx.nodes).toBe(before);
  });

  it('a wake the browser refuses fails quietly (the sound is dropped, nothing throws)', async () => {
    const { s, ctx } = sound();
    s.setQuiet(true);
    await advance(AUDIO_IDLE_MS + 100);
    ctx.refuse = true;
    let ok: boolean | null = null;
    void s.wake().then(v => { ok = v; });
    await advance(5);
    expect(ok).toBe(false);
  });
});

describe('the voice and a sleeping audio context', () => {
  const index = { version: 't', voice: 't', speed: 1, clips: { 'turn.you': { file: 'turn.you.ogg', ms: 800, text: 'Your turn.' } } } as unknown as VoiceIndex;
  const fetcher = (): Promise<Response> => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) } as Response);

  it('a line asked for while asleep counts as possible, loads by waking the audio, and starts', async () => {
    const { s, ctx } = sound();
    const b = new WebVoiceBackend(s, index, fetcher);
    s.setQuiet(true);
    await advance(AUDIO_IDLE_MS + 100);
    expect(ctx.state).toBe('suspended');
    expect(b.unlocked()).toBe(true);
    expect(b.ready('turn.you')).toBe(false);
    let loaded: boolean | null = null;
    void b.load('turn.you').then(v => { loaded = v; });
    await advance(5);
    expect(loaded).toBe(true);
    expect(ctx.state).toBe('running');
    expect(b.ready('turn.you')).toBe(true);
    let ended = false;
    const h = b.start('turn.you', () => { ended = true; });
    expect(h).not.toBeNull();
    // Awake for the whole line: no sleep in the middle of it.
    await advance(AUDIO_IDLE_MS - 1000);
    expect(ctx.state).toBe('running');
    expect(ended).toBe(false);
  });

  it('before the first tap there is still no audio at all: lines are dropped as before', () => {
    const s = new Sound({ now: (): number => now });
    const b = new WebVoiceBackend(s, index, fetcher);
    expect(b.unlocked()).toBe(false);
  });
});

/**
 * A context like a real one: suspend() and resume() are carried out in the order asked, and the state
 * changes only when each one settles, 30 ms later. Records the state each time a node is made.
 */
class SlowContext extends FakeContext {
  private queue: Promise<void> = Promise.resolve();
  statesAtNodes: string[] = [];
  override createOscillator(): FakeNode { this.statesAtNodes.push(this.state); return super.createOscillator(); }
  override createBufferSource(): FakeNode { this.statesAtNodes.push(this.state); return super.createBufferSource(); }
  private later(to: 'running' | 'suspended'): Promise<void> {
    this.queue = this.queue.then(() => new Promise<void>(ok => setTimeout(() => { this.state = to; ok(); }, 30)));
    return this.queue;
  }
  override suspend(): Promise<void> { this.suspends++; return this.later('suspended'); }
  override resume(): Promise<void> { this.resumes++; return this.later('running'); }
}

describe('a real context changes its state only when suspend() or resume() settles', () => {
  const index = { version: 't', voice: 't', speed: 1, clips: { 'turn.yours': { file: 'turn.yours.ogg', ms: 800, text: 'Your turn.' } } } as unknown as VoiceIndex;
  const fetcher = (): Promise<Response> => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) } as Response);

  async function asleepSlow(opts: { sound?: boolean; voice?: boolean } = {}): Promise<{ s: Sound; ctx: SlowContext }> {
    (globalThis as unknown as { window: unknown }).window = { AudioContext: SlowContext };
    const s = new Sound({ now: (): number => now });
    s.enabled = opts.sound ?? true;
    s.voiceOn = opts.voice ?? true;
    s.unlock();
    const ctx = FakeContext.made[0] as SlowContext;
    s.setQuiet(true);
    await advance(AUDIO_IDLE_MS + 100);
    expect(ctx.state).toBe('suspended');
    expect(s.sleeping).toBe(true);
    return { s, ctx };
  }

  it('a tap that wakes the audio does not lose the sound asked for in the same tap', async () => {
    const { s, ctx } = await asleepSlow();
    const made = ctx.nodes;
    s.unlock();
    s.play('turn');
    expect(ctx.state).toBe('suspended'); // the resume has not settled yet
    await advance(40);
    expect(ctx.state).toBe('running');
    expect(ctx.nodes).toBeGreaterThan(made);
    expect(ctx.statesAtNodes.every(st => st === 'running')).toBe(true);
  });

  it('a tap that wakes the audio does not lose the voice line asked for in the same tap', async () => {
    const { VoicePlayer } = await import('../../voice/player');
    const { s, ctx } = await asleepSlow();
    const b = new WebVoiceBackend(s, index, fetcher);
    const heard: string[] = [];
    const player = new VoicePlayer({
      backend: b,
      clock: { now: (): number => now, later: (fn, ms): unknown => setTimeout(fn, ms), cancel: (h): void => clearTimeout(h as ReturnType<typeof setTimeout>) },
      settings: (): VoiceSettings => ({ on: true, off: new Set() }),
      events: { started: (id): void => { heard.push(id); } },
    });
    // The next step's caption, asked for in the tap or key press that wakes the audio.
    s.unlock();
    expect(player.say('turn.yours')).toBe(true);
    await advance(200);
    expect(ctx.state).toBe('running');
    expect(heard).toEqual(['turn.yours']);
    expect(ctx.statesAtNodes.at(-1)).toBe('running');
  });

  it('a sound asked for while a suspend is still pending plays once the audio runs again, and the audio stays awake', async () => {
    (globalThis as unknown as { window: unknown }).window = { AudioContext: SlowContext };
    const s = new Sound({ now: (): number => now });
    s.enabled = true; s.voiceOn = true;
    s.unlock();
    const ctx = FakeContext.made[0] as SlowContext;
    s.setQuiet(true);
    await advance(AUDIO_IDLE_MS + 25); // the suspend was asked for: still pending
    expect(ctx.suspends).toBe(1);
    expect(ctx.state).toBe('running');
    s.play('turn');
    await advance(100);
    expect(ctx.state).toBe('running');
    expect(ctx.resumes).toBeGreaterThanOrEqual(1);
    expect(ctx.statesAtNodes.length).toBeGreaterThan(0);
    expect(ctx.statesAtNodes.every(st => st === 'running')).toBe(true);
    // And falls asleep again only after the idle time.
    await advance(AUDIO_IDLE_MS + 1500);
    expect(ctx.state).toBe('suspended');
  });

  it('turning Voice on after Sound and Voice were both off wakes the audio in that click (resume asked at once)', async () => {
    (globalThis as unknown as { window: unknown }).window = { AudioContext: SlowContext };
    const s = new Sound({ now: (): number => now });
    s.enabled = true; s.voiceOn = true;
    s.unlock();
    const ctx = FakeContext.made[0] as SlowContext;
    s.enabled = false; s.voiceOn = false; s.review();
    await advance(40);
    expect(ctx.state).toBe('suspended');
    // The tap on the switch: unlock() first (nothing can sound yet), then the switch's change.
    s.unlock();
    expect(ctx.resumes).toBe(0);
    const before = ctx.resumes;
    s.voiceOn = true; s.review(); // what the feel-change handler does
    expect(ctx.resumes).toBe(before + 1); // asked inside the click, not later
    expect(s.usable).toBe(true);
    await advance(40);
    expect(ctx.state).toBe('running');
  });
});
