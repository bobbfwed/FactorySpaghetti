// The page's one voice: the queue (player.ts) on the page's audio (webAudio.ts), following the
// "Voice" switch and the switch of each kind (feel.ts, remembered per device). Made on first use and
// never disposed, like the page's Sound. Nothing about it goes into the room, a save or the network.
//
// Who asks for lines: the game screens (gameEvents.ts, through tableGameView.ts and gameView.ts),
// the turn reminder, the "Ten seconds left" watcher (tenSeconds.ts), the game start's notice and
// the introduction. The start menu's backdrop game never does: it makes no sound.

import { deviceStorage, loadFeel, onFeelChange, prefersReducedMotion, setDeviceFeel, type Feel } from '../game/feel';
import { pageSound } from '../game/sound';
import { VOICE_INDEX } from './clips';
import { FIXED_LINES } from './fixedLines';
import { kindOf, type VoiceKind } from './kinds';
import { VoicePlayer, type SayOptions, type VoiceClock, type VoiceSettings } from './player';
import { WebVoiceBackend } from './webAudio';

/** Warming up waits this long after a screen opens, so it never competes with the screen's own loading. */
const SETTLE_MS = 2000;

export type VoiceEvent = { readonly id: string; readonly state: 'start' | 'end' };

const realClock: VoiceClock = {
  now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  later: (fn, ms) => setTimeout(fn, ms),
  cancel: h => clearTimeout(h as ReturnType<typeof setTimeout>),
};

function settingsOf(f: Feel): VoiceSettings {
  return { on: f.voice, off: new Set(f.voiceOff) };
}

export class PageVoice {
  private settings: VoiceSettings;
  readonly backend: WebVoiceBackend;
  readonly player: VoicePlayer;
  private readonly listeners = new Set<(e: VoiceEvent) => void>();
  /** The last lines heard (for checks: the debug hook). */
  readonly heard: string[] = [];

  constructor() {
    this.settings = settingsOf(loadFeel(deviceStorage(), prefersReducedMotion()));
    this.backend = new WebVoiceBackend(pageSound(), VOICE_INDEX);
    this.player = new VoicePlayer({
      backend: this.backend,
      clock: realClock,
      settings: (): VoiceSettings => this.settings,
      events: {
        started: (id): void => { this.heard.push(id); if (this.heard.length > 50) this.heard.shift(); this.emit({ id, state: 'start' }); },
        ended: (id): void => this.emit({ id, state: 'end' }),
      },
    });
    onFeelChange((f): void => { this.settings = settingsOf(f); this.player.refresh(); });
  }

  /** Ask for a line (see VoicePlayer.say). */
  say(id: string, opts?: SayOptions): boolean {
    return this.player.say(id, opts);
  }

  /** Whether this line is being spoken or still will be. */
  expects(id: string): boolean {
    return this.player.expects(id);
  }

  /** The introduction moved to another step or closed: stop its reading now. */
  stopIntro(): void {
    this.player.stopIntro();
  }

  /** Whether lines of this kind are spoken now. */
  allowed(kind: VoiceKind): boolean {
    return this.settings.on && !this.settings.off.has(kind);
  }

  /** Switch a kind on or off on this device ("Don't say this again", the menu's switches, the introduction's speaker). */
  setKind(kind: VoiceKind, on: boolean): void {
    const f = loadFeel(deviceStorage(), prefersReducedMotion());
    const off = new Set(f.voiceOff);
    if (on) off.delete(kind); else off.add(kind);
    setDeviceFeel({ voiceOff: [...off], ...(on && !f.voice ? { voice: true } : {}) });
    if (!on) this.player.switchOff(kind);
  }

  /** Be told when a line starts and ends; returns the way to stop. */
  onLine(fn: (e: VoiceEvent) => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** Fetch these lines' clips in the background after the screen has settled (only kinds that are on). */
  warm(ids: readonly string[], delayMs = SETTLE_MS): void {
    const go = (): void => {
      const wanted = ids.filter(id => { const k = kindOf(id); return k !== null && this.allowed(k); });
      if (wanted.length) this.backend.warm(wanted);
    };
    if (delayMs <= 0) go(); else setTimeout(go, delayMs);
  }

  /** The game's lines (a game screen opened). */
  warmGame(): void {
    this.warm(FIXED_LINES.map(l => l.id));
  }

  /**
   * The introduction's captions of the version in use (`ids`, one per step, in order), the step
   * shown and the next first (the introduction opened).
   */
  warmIntro(ids: readonly string[], step: number): void {
    const first = [step, step + 1].filter(i => i >= 0 && i < ids.length).map(i => ids[i]!);
    this.warm(first, 0);
    this.warm(ids);
  }

  private emit(e: VoiceEvent): void {
    for (const fn of [...this.listeners]) {
      try { fn(e); } catch { /* one listener never stops another */ }
    }
  }
}

let shared: PageVoice | null = null;

/** The page's voice, made on first use. */
export function pageVoice(): PageVoice {
  if (!shared) {
    shared = new PageVoice();
    exposeForChecks(shared);
  }
  return shared;
}

/**
 * For development checks (the dev server, or ?debug): window.__voice with what was heard and a way
 * to give every line a made-up clip (a tone) before the real clips exist. Never in normal play.
 */
function exposeForChecks(v: PageVoice): void {
  try {
    if (!(import.meta.env.DEV || new URLSearchParams(location.search).has('debug'))) return;
    const params = new URLSearchParams(location.search);
    const fake = params.get('voicefake');
    if (fake !== null) v.backend.fakeMs = Number(fake) > 0 ? Number(fake) : 900;
    // When each line started and ended (ms, page clock), to compare with the clips' lengths.
    const log: { id: string; start: number; end: number | null }[] = [];
    v.onLine((e) => {
      const now = Math.round(performance.now());
      if (e.state === 'start') log.push({ id: e.id, start: now, end: null });
      else { const open = [...log].reverse().find(x => x.id === e.id && x.end === null); if (open) open.end = now; }
      if (log.length > 100) log.shift();
    });
    (window as unknown as { __voice?: unknown }).__voice = {
      heard: v.heard,
      log,
      stored: (): number => v.backend.stored,
      get speaking(): string | null { return v.player.speaking; },
      get waiting(): string[] { return v.player.waiting; },
      fake: (ms: number | null): void => { v.backend.fakeMs = ms; },
      say: (id: string): boolean => v.say(id),
    };
  } catch { /* no window (tests) */ }
}
