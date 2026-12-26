// Which look (src/themes) the start menu's backdrop shows, and when it changes. On the menu the looks
// come in turn, always beginning with the look of new games; each stays a while (stayMs), then the
// next one is got ready out of sight and takes its place. One that cannot be loaded is left out
// without a word. In the lobby and the solo set-up the turn stops and the look chosen there shows
// (hold). The time stands still while the page is hidden or covered (pause).
//
// Free of the page and of the real clock, like backdrop.ts, which owns it and says how a look is shown.

import { NEW_GAME_THEME, type ThemeId } from '../../themes';

/** The turn on the menu: first the look of new games, then a 3D world and a chit board by turns, the printed pieces last. */
export const LOOK_ORDER: readonly ThemeId[] = [NEW_GAME_THEME, 'colony', 'mainboard', 'frost', 'printed'];

/** The look after `id` in the turn. */
export const lookAfter = (id: ThemeId): ThemeId => LOOK_ORDER[(LOOK_ORDER.indexOf(id) + 1) % LOOK_ORDER.length]!;

export interface LookDeps {
  clock: { now(): number; setTimeout(fn: () => void, ms: number): unknown; clearTimeout(id: unknown): void };
  /**
   * Get a look ready and show it; false when it could not be (the look before stays). The last call wins.
   * `inTurn`: its turn came (false: a player chose it, or the menu opens), so it may wait for a good moment.
   */
  show(id: ThemeId, inTurn: boolean): Promise<boolean>;
  /** Another look comes after this stay: its code may be fetched already. */
  next?(id: ThemeId): void;
  /** The looks may come in turn now (not with Animation Off, reduced motion, a slow device or data saving). */
  mayTurn(): boolean;
  /** The look the board opens with is shown, or none could be: the board may appear. */
  opened(): void;
}

export class LookTurn {
  /** The look shown last, or null: none since the menu opened. */
  shown: ThemeId | null = null;
  private on = false;
  private paused = false;
  private held: ThemeId | null = null;
  private asked: ThemeId | null = null;
  private ticket = 0;
  private waiting = false;
  /** The stay running (its timer and when it began), or what is left of one that stands still. */
  private timer: unknown = null;
  private since = 0;
  private left: number | null = null;

  constructor(private readonly deps: LookDeps, private readonly stayMs: () => number) {}

  /** A look is being got ready. */
  get busy(): boolean { return this.asked !== null; }

  /** The menu or the lobby opened with the table at hand: the first look of the turn, or the one held. */
  open(): void {
    this.on = true;
    this.waiting = true;
    this.shown = null;
    this.ask(this.held ?? LOOK_ORDER[0]!);
  }

  /** Another screen: nothing more is asked for. */
  close(): void {
    this.on = false;
    this.ticket++;
    this.asked = null;
    this.waiting = false;
    this.stop();
  }

  /** Show this look and stay with it (the lobby's), or go on in turn from the look shown (null). */
  hold(id: ThemeId | null): void {
    if (id === this.held) return;
    this.held = id;
    if (!this.on) return;
    if (id !== null) {
      this.stop();
      if (id !== (this.asked ?? this.shown)) this.ask(id);
    } else if (!this.busy) this.stay(this.stayMs());
  }

  pause(on: boolean): void {
    if (on === this.paused) return;
    this.paused = on;
    if (on && this.timer !== null) {
      const left = Math.max(0, this.left! - (this.deps.clock.now() - this.since));
      this.stop();
      this.left = left;
    } else if (!on && this.left !== null) this.stay(this.left);
  }

  private stop(): void {
    if (this.timer !== null) this.deps.clock.clearTimeout(this.timer);
    this.timer = null;
    this.left = null;
  }

  private stay(ms: number): void {
    this.stop();
    this.left = ms;
    if (this.paused) return;
    this.since = this.deps.clock.now();
    if (this.shown !== null && this.deps.mayTurn()) this.deps.next?.(lookAfter(this.shown));
    this.timer = this.deps.clock.setTimeout(() => {
      this.timer = null;
      this.left = null;
      if (!this.deps.mayTurn()) this.stay(this.stayMs());
      else this.ask(this.shown === null ? LOOK_ORDER[0]! : lookAfter(this.shown), true);
    }, ms);
  }

  private ask(id: ThemeId, inTurn = false): void {
    this.stop();
    this.asked = id;
    const mine = ++this.ticket;
    this.deps.show(id, inTurn).catch(() => false).then((ok) => {
      if (mine !== this.ticket) return;
      this.asked = null;
      if (ok) this.shown = id;
      else if (this.held === null) {
        // Left out: on to the next, until the turn is back at the look shown (or where it began).
        const next = lookAfter(id);
        if (next !== (this.shown ?? LOOK_ORDER[0])) { this.ask(next, inTurn); return; }
      }
      if (this.held === null) this.stay(this.stayMs());
      if (this.waiting) { this.waiting = false; this.deps.opened(); }
    });
  }
}
