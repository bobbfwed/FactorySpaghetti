// Plays the parts of one board step of the introduction on the guide's example stage
// (figures/playMount.ts DomStage): each part with moves is animated as the game animates it,
// a part without moves (something lights up) rests for its hold time, then the step rests on its
// last part. Pure: the clock and the stage are passed in, so the tests drive it with a fake clock.
// All its times (the parts, the rests, the gaps) are scaled by the introduction's time scale
// (speed.ts): the guide's for the motion setting times `slowdown`.

import type { Clock, Motion } from '../guide/figures/player';
import { stepTiming } from '../guide/figures/play';
import type { BuiltBoard } from './build';
import { introTimeScale } from './speed';

/** What the runner draws with (the guide's DomStage has these). */
export interface PartStage {
  rest(i: number): void;
  begin(i: number, k: number): void;
  tick(i: number, t: number): void;
  running(on: boolean): void;
}

export interface RunnerOptions {
  readonly stage: PartStage;
  readonly clock: Clock;
  readonly motion: Motion;
  /** Length of part i at speed factor k (ms). */
  readonly duration: (i: number, k: number) => number;
  /** Whether part i has moves to animate (false: it only rests). */
  readonly moves: (i: number) => boolean;
  /** Part i follows the one before without a gap (a board that grows piece by piece). */
  readonly joined?: (i: number) => boolean;
  /** How long a part without moves rests, or one with moves stays once it has played (ms at Normal speed; null: STILL_PART_MS). */
  readonly hold: (i: number) => number | null;
  /** When part i may start, in ms from the start of the caption's reading (null: as soon as its turn comes). */
  readonly cue?: (i: number) => number | null;
  /** How long the caption has been read (ms); null: its reading is about to start. Without it, the time since play(). */
  readonly reading?: () => number | null;
  /** Part i's share of the usual animation time (default 1). */
  readonly pace?: (i: number) => number;
  /** How many times slower than the guide's examples it plays (the introduction: INTRO_SLOWDOWN; default 1). */
  readonly slowdown?: number;
}

/** The part timings of a built board, as the guide's stage plays them (`tray`: the example shows a Control Module tray). */
export function boardParts(b: BuiltBoard): Pick<RunnerOptions, 'duration' | 'moves' | 'hold' | 'cue' | 'pace' | 'joined'> {
  const tray = !!b.example.side?.tray;
  return {
    duration: (i, k): number => stepTiming(b.timeline.steps[i]!, k, tray, !!b.example.side?.travel).total,
    moves: (i): boolean => (b.timeline.steps[i]?.moves.length ?? 0) > 0 || !!b.timeline.steps[i]?.grow,
    hold: (i): number | null => b.holds[i] ?? null,
    cue: (i): number | null => b.cues[i] ?? null,
    pace: (i): number => b.paces[i] ?? 1,
    joined: (i): boolean => !!b.timeline.steps[i - 1]?.grow && (b.paces[i] ?? 1) < 1,
  };
}

/** A part without moves rests this long (Normal speed) unless it says otherwise. */
export const STILL_PART_MS = 700;
/** Between two parts with moves. */
export const PART_GAP_MS = 220;
/** While a part waits for its words, the reading is looked at again at least this often (it may start late, or again). */
const CUE_LOOK_MS = 100;

export class PartRunner {
  private frameH: unknown = null;
  private timerH: unknown = null;
  private active = false;
  private readonly k: number;

  constructor(private readonly o: RunnerOptions) {
    this.k = introTimeScale(o.motion, o.slowdown ?? 1);
  }

  /** The time scale it plays at (0 without motion). */
  get scale(): number { return this.k; }

  /** Something is being animated now. */
  get playing(): boolean { return this.active; }

  /** Show the picture after part i at once (nothing moves). */
  rest(i: number): void {
    this.stop();
    this.o.stage.rest(i);
  }

  /**
   * Play parts first..last, then rest on the last; `done` is called at the end (not when stopped).
   * Without motion the last part's picture is shown at once.
   */
  play(first: number, last: number, done?: () => void): void {
    this.stop();
    if (this.o.motion === 'stills') { this.o.stage.rest(last); done?.(); return; }
    this.active = true;
    this.o.stage.running(true);
    const begun = this.o.clock.now();
    const next = (j: number): void => {
      if (!this.active) return;
      if (j > last) { this.finish(last, done); return; }
      const cue = this.o.cue?.(j) ?? null;
      if (cue === null) { part(j); return; }
      // Its words come later: until then the picture shows what the parts before it left.
      if (j === first) this.o.stage.rest(j - 1);
      const look = (): void => {
        const read = this.o.reading ? this.o.reading() : this.o.clock.now() - begun;
        const left = read === null ? CUE_LOOK_MS : cue - read;
        if (left <= 0) part(j); else this.wait(Math.min(left, CUE_LOOK_MS), look);
      };
      look();
    };
    const part = (j: number): void => {
      if (!this.o.moves(j)) {
        this.o.stage.rest(j);
        this.wait((this.o.hold(j) ?? STILL_PART_MS) * this.k, () => next(j + 1));
        return;
      }
      this.animate(j, () => {
        // A part that says so stays on screen a moment once it has played.
        const stay = j < last ? this.o.hold(j) : null;
        if (stay !== null) { this.wait(stay * this.k, () => next(j + 1)); return; }
        if (j < last && this.o.moves(j + 1) && (this.o.cue?.(j + 1) ?? null) === null && !this.o.joined?.(j + 1)) this.wait(PART_GAP_MS * this.k, () => next(j + 1));
        else next(j + 1);
      });
    };
    next(first);
  }

  /** Stop at once: no frame or timer is left; the picture stays as it was. */
  stop(): void {
    if (this.frameH !== null) { this.o.clock.cancelFrame(this.frameH); this.frameH = null; }
    if (this.timerH !== null) { this.o.clock.cancel(this.timerH); this.timerH = null; }
    if (this.active) { this.active = false; this.o.stage.running(false); }
  }

  private finish(last: number, done?: () => void): void {
    this.o.stage.rest(last);
    this.active = false;
    this.o.stage.running(false);
    done?.();
  }

  private wait(ms: number, then: () => void): void {
    this.timerH = this.o.clock.later(() => { this.timerH = null; if (this.active) then(); }, Math.max(0, ms));
  }

  private animate(j: number, then: () => void): void {
    const k = this.k * (this.o.pace?.(j) ?? 1);
    const dur = this.o.duration(j, k);
    this.o.stage.begin(j, k);
    this.o.stage.tick(j, 0);
    let elapsed = 0;
    let last = this.o.clock.now();
    const step = (t: number): void => {
      this.frameH = null;
      if (!this.active) return;
      elapsed += Math.max(0, t - last);
      last = t;
      if (elapsed >= dur) { this.o.stage.rest(j); then(); return; }
      this.o.stage.tick(j, elapsed);
      this.frameH = this.o.clock.frame(step);
    };
    this.frameH = this.o.clock.frame(step);
  }
}
