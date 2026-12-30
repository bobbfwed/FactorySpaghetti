// The countdowns that press the big button by themselves (owner's request for 0.2.02): at my roll
// step the dice roll after 20 seconds, and once my meeple is down the turn ends after 10 seconds,
// which leaves time to move the meeple if it went to the wrong place (#75) or to play a Leverage card. The longer roll time leaves room to play a Leverage card or spend a
// Production Increase before the roll.
//
// It runs on this device only: when the countdown ends, the device presses the same button through
// the same code path as a tap, so every check of a tap applies. Nothing of it is in the room, a save
// or a message. The play controller says when the button is the only thing left to press
// (PlayView.autoStep); the screen says what holds the countdown back (a bot playing the seat, a
// question or panel open, Tutorial mode, the introduction, a held game, a hidden page). Anything that
// holds it back stops it, and it starts again from the full time once nothing does. "Wait" (at the
// roll only) stops it for that step; the next roll step counts down again.

import { isPaused, type Room } from '../session/room';
import type { AutoStep } from './types';

/** How long each countdown runs before the device presses the button, in ms. */
export const AUTO_CONTINUE = {
  /** The roll step: long enough to play a Leverage card or a Production Increase first. */
  rollMs: 20_000,
  /** The end of the turn, the meeple placed. */
  endTurnMs: 10_000,
} as const;

/** The full time of a step's countdown, in ms. */
export function autoContinueMs(step: AutoStep): number {
  return step === 'roll' ? AUTO_CONTINUE.rollMs : AUTO_CONTINUE.endTurnMs;
}

/** The game is held (a resumed game waiting for its host) or paused (a solo game): no countdown runs. */
export function autoContinueHeld(room: Pick<Room, 'hold' | 'paused'>): boolean {
  return room.hold || isPaused(room);
}

/** What the screen knows now: my step whose button the countdown would press, and whether anything holds it back. */
export interface AutoFacts {
  /** PlayView.autoStep of the newest state, or null when no such step of mine is on. */
  step: { step: AutoStep; key: string } | null;
  /** Something holds the countdown back now (it starts again from the full time once nothing does). */
  held: boolean;
}

/** What the big button shows of the countdown. */
export interface AutoView {
  step: AutoStep;
  /** Whole seconds left while the countdown runs; null while it is held back, after Wait, or once it pressed. */
  seconds: number | null;
  /** The full time in whole seconds (said once to screen readers). */
  total: number;
  /** "Wait" was pressed for this step. */
  waited: boolean;
}

export interface AutoContinueOptions {
  /** The facts now; read on every sync and again just before pressing. */
  facts(): AutoFacts;
  /** Press the step's button (the same path as a tap). */
  press(step: AutoStep): void;
  /** The shown number changed (once a second), or the countdown stopped: draw again. */
  changed(): void;
  /** The clock (ms). Default Date.now. */
  now?: () => number;
}

export class AutoContinue {
  private readonly opts: AutoContinueOptions;
  private readonly now: () => number;
  private step: AutoStep | null = null;
  private key: string | null = null;
  private endsAt: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The step "Wait" was pressed for. */
  private waitedKey: string | null = null;
  /** The step whose button the countdown pressed (never pressed twice). */
  private firedKey: string | null = null;
  private disposed = false;

  constructor(opts: AutoContinueOptions) {
    this.opts = opts;
    this.now = opts.now ?? ((): number => Date.now());
  }

  /** Look at the facts again: start, keep, stop or restart the countdown. Call after every change. */
  sync(): void {
    if (this.disposed) return;
    const f = this.opts.facts();
    const s = f.step;
    if (!s) {
      // The step is left (or something is picked up): the next time it comes, the full time again.
      this.stop();
      this.step = null;
      this.key = null;
      return;
    }
    if (s.key !== this.key || s.step !== this.step) {
      this.stop();
      this.step = s.step;
      this.key = s.key;
    }
    if (f.held || this.waitedKey === s.key || this.firedKey === s.key) { this.stop(); return; }
    if (this.endsAt === null) this.endsAt = this.now() + autoContinueMs(s.step);
    this.arm();
  }

  /** "Wait": no countdown for this step any more. */
  wait(): void {
    if (this.key === null) return;
    this.waitedKey = this.key;
    this.stop();
    this.opts.changed();
  }

  get view(): AutoView | null {
    if (this.step === null || this.key === null) return null;
    return {
      step: this.step,
      seconds: this.endsAt === null ? null : Math.max(0, Math.ceil((this.endsAt - this.now()) / 1000)),
      total: Math.round(autoContinueMs(this.step) / 1000),
      waited: this.waitedKey === this.key,
    };
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
  }

  private stop(): void {
    this.endsAt = null;
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
  }

  /** A timer to the next change of the whole seconds shown (or the end). */
  private arm(): void {
    if (this.timer !== null || this.endsAt === null) return;
    // Never pressed from inside sync() (which runs while the screen draws): always from a timer.
    const left = Math.max(0, this.endsAt - this.now());
    const toNextSecond = left % 1000 || 1000;
    this.timer = setTimeout(() => this.tick(), Math.min(left, toNextSecond));
  }

  private tick(): void {
    this.timer = null;
    if (this.disposed || this.endsAt === null) return;
    if (this.now() >= this.endsAt) { this.fire(); return; }
    this.opts.changed();
    this.arm();
  }

  private fire(): void {
    const step = this.step, key = this.key;
    this.stop();
    // The facts once more, just before pressing: anything that holds it back now restarts it later.
    const f = this.opts.facts();
    if (step === null || key === null || !f.step || f.step.key !== key || f.step.step !== step || f.held || this.waitedKey === key) {
      this.sync();
      this.opts.changed();
      return;
    }
    this.firedKey = key;
    this.opts.press(step);
    this.opts.changed();
  }
}
