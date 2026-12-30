// The voice's queue, with a fake clock and a fake audio backend (no real audio): one line at a time,
// the pause between lines, no duplicates, stale lines dropped, the queue limit, the introduction's
// stop on navigation, kinds switched off, Voice off, missing clips and failed fetches, and nothing
// before the page's audio is unlocked.

import { describe, expect, it } from 'vitest';
import { VOICE_TIMING, VoicePlayer, type VoiceBackend, type VoiceClock, type VoiceSettings } from '../player';
import type { VoiceKind } from '../kinds';

class FakeClock implements VoiceClock {
  t = 0;
  private timers: { at: number; fn: () => void; id: number }[] = [];
  private ids = 0;
  now(): number { return this.t; }
  later(fn: () => void, ms: number): unknown { const id = ++this.ids; this.timers.push({ at: this.t + ms, fn, id }); return id; }
  cancel(h: unknown): void { this.timers = this.timers.filter(x => x.id !== h); }
  advance(ms: number): void {
    const end = this.t + ms;
    for (;;) {
      this.timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = this.timers[0];
      if (!next || next.at > end) break;
      this.timers.shift();
      this.t = next.at;
      next.fn();
    }
    this.t = end;
  }
}

/** Every clip lasts `ms` on the fake clock; `log` records starts and stops with their times. */
class FakeBackend implements VoiceBackend {
  unlockedNow = true;
  clips = new Set<string>();
  readyNow = new Set<string>();
  /** Clips whose load fails. */
  failing = new Set<string>();
  /** Clips whose load never answers. */
  hanging = new Set<string>();
  /** Clips whose end never comes (the audio was suspended mid-line). */
  endless = new Set<string>();
  /** The length the backend reports (null: unknown). */
  length: number | null;
  log: string[] = [];
  starts: { id: string; at: number }[] = [];
  constructor(private readonly clock: FakeClock, private readonly ms = 1000) { this.length = ms; }
  durationMs(): number | null { return this.length; }
  unlocked(): boolean { return this.unlockedNow; }
  has(id: string): boolean { return this.clips.has(id); }
  ready(id: string): boolean { return this.readyNow.has(id); }
  load(id: string): Promise<boolean> {
    if (this.hanging.has(id)) return new Promise(() => undefined);
    if (this.failing.has(id)) return Promise.resolve(false);
    this.readyNow.add(id);
    return Promise.resolve(true);
  }
  start(id: string, ended: () => void): { stop(fadeMs: number): void } {
    this.starts.push({ id, at: this.clock.now() });
    this.log.push(`start ${id}@${this.clock.now()}`);
    let done = false;
    const h = this.endless.has(id) ? null : this.clock.later(() => { if (!done) { done = true; this.log.push(`end ${id}@${this.clock.now()}`); ended(); } }, this.ms);
    return {
      stop: (fadeMs: number): void => {
        this.log.push(`stop ${id}@${this.clock.now()}`);
        if (h !== null) this.clock.cancel(h);
        this.clock.later(() => { if (!done) { done = true; ended(); } }, fadeMs);
      },
    };
  }
}

function setup(ids: string[], o: { ms?: number; ready?: boolean } = {}): { clock: FakeClock; backend: FakeBackend; player: VoicePlayer; settings: { on: boolean; off: Set<VoiceKind> } } {
  const clock = new FakeClock();
  const backend = new FakeBackend(clock, o.ms ?? 1000);
  for (const id of ids) { backend.clips.add(id); if (o.ready !== false) backend.readyNow.add(id); }
  const settings = { on: true, off: new Set<VoiceKind>() };
  const player = new VoicePlayer({ backend, clock, settings: (): VoiceSettings => settings });
  return { clock, backend, player, settings };
}

const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('the voice queue', () => {
  it('plays one line at a time: the second starts after the first has ended plus the pause', () => {
    const { clock, backend, player } = setup(['turn.yours', 'wait.you']);
    expect(player.say('turn.yours')).toBe(true);
    expect(player.say('wait.you')).toBe(true);
    expect(backend.starts.map(s => s.id)).toEqual(['turn.yours']);
    expect(player.speaking).toBe('turn.yours');
    expect(player.waiting).toEqual(['wait.you']);
    clock.advance(1000); // the first ends
    expect(backend.starts).toHaveLength(1);
    clock.advance(VOICE_TIMING.pauseMs - 1);
    expect(backend.starts).toHaveLength(1);
    clock.advance(1);
    expect(backend.starts.map(s => s.id)).toEqual(['turn.yours', 'wait.you']);
    expect(backend.starts[1]!.at).toBe(1000 + VOICE_TIMING.pauseMs);
  });

  it('starts a line that belongs to a cue a moment after the cue', () => {
    const { clock, backend, player } = setup(['turn.yours']);
    player.say('turn.yours', { afterCue: true });
    expect(backend.starts).toHaveLength(0);
    clock.advance(VOICE_TIMING.afterCueMs);
    expect(backend.starts[0]).toEqual({ id: 'turn.yours', at: VOICE_TIMING.afterCueMs });
  });

  it('says whether a line is still to be heard: waiting, loading or playing; not once it ended, failed to load or was dropped', async () => {
    const { clock, backend, player } = setup(['wait.you', 'intro.01', 'intro.02'], { ready: false });
    backend.readyNow.add('wait.you');
    player.say('wait.you');
    player.say('intro.01');
    expect(player.expects('intro.01')).toBe(true); // waiting
    expect(player.expects('intro.02')).toBe(false);
    clock.advance(1000 + VOICE_TIMING.pauseMs);
    expect(player.expects('intro.01')).toBe(true); // loading
    await flush();
    expect(player.speaking).toBe('intro.01');
    expect(player.expects('intro.01')).toBe(true);
    clock.advance(1000);
    expect(player.expects('intro.01')).toBe(false);
    backend.failing.add('intro.02');
    player.say('intro.02');
    clock.advance(VOICE_TIMING.pauseMs);
    await flush();
    expect(player.expects('intro.02')).toBe(false);
  });

  it('never queues the same line twice', () => {
    const { clock, backend, player } = setup(['turn.yours', 'wait.you']);
    player.say('turn.yours');
    expect(player.say('turn.yours')).toBe(false); // it is playing
    player.say('wait.you');
    expect(player.say('wait.you')).toBe(false); // it is waiting
    clock.advance(5000);
    expect(backend.starts.map(s => s.id)).toEqual(['turn.yours', 'wait.you']);
  });

  it('drops a line that waited too long; "Ten seconds left" after 3 s, but never the game-over lines', () => {
    const { clock, backend, player } = setup(['intro.01', 'wait.you', 'time.ten', 'over.win'], { ms: 9000 });
    player.say('intro.01');
    player.say('wait.you');
    player.say('time.ten');
    player.say('over.win');
    clock.advance(9000 + VOICE_TIMING.pauseMs);
    // wait.you waited 9.5 s (> 8 s), time.ten too (> 3 s): both dropped; over.win plays.
    expect(backend.starts.map(s => s.id)).toEqual(['intro.01', 'over.win']);
  });

  it('keeps at most 4 lines waiting, dropping the oldest that is not a game-over line', () => {
    const { player } = setup(['intro.01', 'over', 'turn.yours', 'wait.you', 'time.ten', 'card.sink-hole', 'round.last']);
    player.say('intro.01'); // playing
    player.say('over');
    player.say('turn.yours');
    player.say('wait.you');
    player.say('time.ten');
    expect(player.waiting).toEqual(['over', 'turn.yours', 'wait.you', 'time.ten']);
    player.say('card.sink-hole');
    expect(player.waiting).toEqual(['over', 'wait.you', 'time.ten', 'card.sink-hole']);
  });

  it('stops the introduction caption at once when the player moves on, and removes waiting captions', () => {
    const { clock, backend, player } = setup(['intro.01', 'intro.02', 'turn.yours'], { ms: 5000 });
    player.say('intro.01');
    clock.advance(1000);
    player.stopIntro();
    expect(backend.log).toContain('stop intro.01@1000');
    expect(player.speaking).toBeNull();
    player.say('intro.02');
    // The next caption follows right after the quick fade, not after the usual pause.
    clock.advance(VOICE_TIMING.fadeMs);
    expect(backend.starts.map(s => s.id)).toEqual(['intro.01', 'intro.02']);
    expect(backend.starts[1]!.at).toBe(1000 + VOICE_TIMING.fadeMs);
  });

  it('gives a line of another kind the usual pause after a caption was cut off', () => {
    const { clock, backend, player } = setup(['intro.01', 'turn.yours'], { ms: 5000 });
    player.say('intro.01');
    clock.advance(1000);
    player.say('turn.yours');
    player.stopIntro();
    clock.advance(VOICE_TIMING.fadeMs + VOICE_TIMING.pauseMs - 1);
    expect(backend.starts.map(s => s.id)).toEqual(['intro.01']);
    clock.advance(1);
    expect(backend.starts[1]).toEqual({ id: 'turn.yours', at: 1000 + VOICE_TIMING.fadeMs + VOICE_TIMING.pauseMs });
  });

  it('ends a line whose end never comes (audio suspended mid-line) at its length plus the guard, stopped for good', () => {
    const clock = new FakeClock();
    const backend = new FakeBackend(clock, 1000);
    for (const id of ['turn.yours', 'wait.you']) { backend.clips.add(id); backend.readyNow.add(id); }
    backend.endless.add('turn.yours');
    const events: string[] = [];
    const player = new VoicePlayer({
      backend, clock, settings: (): VoiceSettings => ({ on: true, off: new Set() }),
      events: { started: (id): void => { events.push(`start ${id}@${clock.now()}`); }, ended: (id): void => { events.push(`end ${id}@${clock.now()}`); } },
    });
    player.say('turn.yours');
    player.say('wait.you');
    clock.advance(1000 + VOICE_TIMING.guardMs - 1);
    expect(player.speaking).toBe('turn.yours');
    clock.advance(1);
    const cutAt = 1000 + VOICE_TIMING.guardMs;
    // Stopped (so it cannot play its rest when the audio resumes), ended, and the queue moves on.
    expect(backend.log).toContain(`stop turn.yours@${cutAt}`);
    expect(events).toContain(`end turn.yours@${cutAt}`);
    expect(player.speaking).toBeNull();
    clock.advance(VOICE_TIMING.pauseMs);
    expect(backend.starts.map(s => s.id)).toEqual(['turn.yours', 'wait.you']);
    // The late stop answer of the cut line changes nothing.
    clock.advance(5000);
    expect(events.filter(e => e.startsWith('end turn.yours'))).toHaveLength(1);
  });

  it('guards a clip of unknown length too, and clears the guard of a line that ended normally', () => {
    const { clock, backend, player } = setup(['turn.yours', 'wait.you']);
    backend.length = null;
    backend.endless.add('turn.yours');
    player.say('turn.yours');
    clock.advance(VOICE_TIMING.unknownLengthMs + VOICE_TIMING.guardMs);
    expect(player.speaking).toBeNull();
    // A normal line: no stop from a guard after it ended.
    player.say('wait.you');
    clock.advance(VOICE_TIMING.pauseMs + 40_000);
    expect(backend.log.filter(l => l.startsWith('stop wait.you'))).toHaveLength(0);
  });

  it('does not cut a notification for the introduction; a waiting caption is removed on navigation', () => {
    const { clock, backend, player } = setup(['turn.yours', 'intro.03', 'intro.04']);
    player.say('turn.yours');
    player.say('intro.03');
    expect(player.waiting).toEqual(['intro.03']);
    player.stopIntro();
    player.say('intro.04');
    expect(player.speaking).toBe('turn.yours');
    expect(player.waiting).toEqual(['intro.04']);
    clock.advance(1000 + VOICE_TIMING.pauseMs);
    expect(backend.starts.map(s => s.id)).toEqual(['turn.yours', 'intro.04']);
  });

  it('does not speak kinds switched off, and removes them from the queue when switched off', () => {
    const { clock, backend, player, settings } = setup(['turn.yours', 'wait.you', 'card.sink-hole']);
    settings.off.add('card');
    expect(player.say('card.sink-hole')).toBe(false);
    player.say('turn.yours');
    player.say('wait.you');
    settings.off.add('waiting');
    player.switchOff('waiting');
    expect(player.waiting).toEqual([]);
    // Switching off the kind playing now stops it.
    settings.off.add('turn');
    player.switchOff('turn');
    expect(backend.log).toContain('stop turn.yours@0');
    clock.advance(5000);
    expect(backend.starts.map(s => s.id)).toEqual(['turn.yours']);
  });

  it('speaks nothing with Voice off, and stops what plays when Voice is switched off', () => {
    const { clock, backend, player, settings } = setup(['turn.yours', 'wait.you']);
    player.say('turn.yours');
    player.say('wait.you');
    settings.on = false;
    player.refresh();
    expect(player.speaking).toBeNull();
    expect(player.waiting).toEqual([]);
    expect(player.say('turn.yours')).toBe(false);
    clock.advance(5000);
    expect(backend.starts).toHaveLength(1);
  });

  it('skips a line without a clip and goes on with the queue', () => {
    const { clock, backend, player } = setup(['wait.you']);
    expect(player.say('turn.yours')).toBe(false);
    player.say('wait.you');
    clock.advance(0);
    expect(backend.starts.map(s => s.id)).toEqual(['wait.you']);
  });

  it('skips a line whose clip fails to load, and the queue moves on', async () => {
    const { clock, backend, player } = setup(['turn.yours', 'wait.you'], { ready: false });
    backend.failing.add('turn.yours');
    player.say('turn.yours');
    player.say('wait.you');
    await flush();
    clock.advance(0);
    await flush();
    expect(backend.starts.map(s => s.id)).toEqual(['wait.you']);
  });

  it('skips a clip not ready within 1.5 s (a slow device never waits)', async () => {
    const { clock, backend, player } = setup(['intro.01', 'intro.02'], { ready: false });
    backend.hanging.add('intro.01');
    player.say('intro.01');
    player.say('intro.02');
    clock.advance(VOICE_TIMING.readyMs - 1);
    await flush();
    expect(backend.starts).toHaveLength(0);
    clock.advance(1);
    await flush();
    expect(backend.starts.map(s => s.id)).toEqual(['intro.02']);
  });

  it('plays a clip once it has loaded in time', async () => {
    const { backend, player } = setup(['turn.yours'], { ready: false });
    player.say('turn.yours');
    await flush();
    expect(backend.starts.map(s => s.id)).toEqual(['turn.yours']);
  });

  it('drops a line asked for before the page audio was unlocked (not kept for later)', () => {
    const { clock, backend, player } = setup(['turn.yours']);
    backend.unlockedNow = false;
    expect(player.say('turn.yours')).toBe(false);
    backend.unlockedNow = true;
    clock.advance(5000);
    expect(backend.starts).toHaveLength(0);
  });

  it('tells its listener when a line starts and ends', () => {
    const clock = new FakeClock();
    const backend = new FakeBackend(clock);
    backend.clips.add('turn.yours'); backend.readyNow.add('turn.yours');
    const events: string[] = [];
    const player = new VoicePlayer({
      backend, clock, settings: (): VoiceSettings => ({ on: true, off: new Set() }),
      events: { started: (id): void => { events.push(`start ${id}`); }, ended: (id): void => { events.push(`end ${id}`); } },
    });
    player.say('turn.yours');
    clock.advance(1000);
    expect(events).toEqual(['start turn.yours', 'end turn.yours']);
  });
});
