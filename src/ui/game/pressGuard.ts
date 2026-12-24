// Guard against a second tap landing on a control that has just changed under the finger.
//
// The interface redraws in place (morph keeps the same <button> at the same position and swaps
// its label and handler), so a quick double tap on "Roll" could press "Done with actions" with
// the second tap. Every control that sends or commits a move carries an action key (what
// pressing it means). A press is ignored when the key at that position changed less than
// PRESS_WINDOW_MS ago; for the strict controls (primary button, confirm, prompt answers) also
// when the displayed game state advanced less than PRESS_WINDOW_MS ago. Pressing the same,
// unchanged control twice (buying two belts) is allowed.
//
// A control that has just APPEARED where no control was (a menu entry of a menu the player opened,
// a module of the tray chooser) is not one that changed under the finger: a press on it goes
// through at once when it cannot be the second tap of a double tap, that is when it is farther
// than DOUBLE_TAP_PX from the player's previous press or that press was longer ago than the window
// (release 0.1.12: a practised player clicks a menu entry in under 350 ms). Strict controls keep
// the full wait.
//
// Two rules more (0.2.04), because a press acts only for what it was meant for:
//  - A click counts only on the control the finger went down on (startedOnControl): still showing the
//    same key, or, for a control without a key, the same element or one that looks the same. On a touch screen a tap on a building opens its menu before the browser
//    sends the click of that same tap, and the click lands on the menu entry now under the finger.
//  - The big button waits STEP_PAUSE_MS (StepWatch), greyed, when it can first be pressed in a new
//    step, and each time a button that ends the step (Done with actions, End turn, the round-end
//    Finish) comes live where another button was. It showed "Done with actions", greyed, from the
//    moment the dice started to tumble or the last belt to drop, so the other waits were over soon
//    after it went live, and an impatient second tap on "Roll" or "Place 1 belt" ended the actions.
//    Where no big button stood before (another player's move began the round end) it waits only the
//    PRESS_WINDOW_MS of any new control, greyed too, so no press is lost without a sign.
// clickCounts puts all of them together: the one decision of the table screen's click listener.
// Pure: time and positions are passed in.

export const PRESS_WINDOW_MS = 350;
/** A press this close to the previous one (CSS px), within the window, may be a double tap's second tap. */
export const DOUBLE_TAP_PX = 24;

/** The big button (and what ends the step beside it) takes no press this long after it changed its meaning. */
export const STEP_PAUSE_MS = 700;
/** The click of a tap follows the finger's lift within this; a later one has no finger of its own (a screen reader's press). */
export const CLICK_AFTER_UP_MS = 700;

/**
 * A control: its element and its name. `keyed`: the name is its action key, which says what a press
 * does. Without a key the name is only its look, which may change under the finger (a countdown on a
 * player's chip), so the same element counts as the same control.
 */
export interface Control { readonly el: unknown; readonly name: string; readonly keyed: boolean }

/** Where a press began: the control under the finger as it went down (null: none, the table), and when it lifted. */
export interface PressStart { readonly control: Control | null; readonly upAt: number | null }

/** Whether a click on `control` at `now` belongs to a press that began on that same control. */
export function startedOnControl(start: PressStart | null, control: Control, now: number): boolean {
  if (!start || (start.upAt !== null && now - start.upAt > CLICK_AFTER_UP_MS)) return true;
  if (!start.control) return false;
  if (!control.keyed && !start.control.keyed && start.control.el === control.el) return true;
  return start.control.name === control.name;
}

/** The big button as the screen offers it (turnBar.ts bigButtonOf). */
export interface BigButton {
  /** Its action key. */
  readonly key: string;
  /** It can be pressed. */
  readonly live: boolean;
  /** Pressing it ends the step: Done with actions, End turn, the round-end Finish. */
  readonly ends: boolean;
  /** The step's own standing button (one that ends it, or Roll), not one the player has called up (Place 2 belts). */
  readonly standing: boolean;
  /** It confirms a choice (a placement, a card's target): never held back. */
  readonly confirms: boolean;
}

/** When the big button waits because it has just taken another meaning. Told of the button on every redraw. */
export class StepWatch {
  private step: string | null = null;
  /** The step's standing button has been live in this step. */
  private begun = false;
  /** The key of the button that was last live, whatever it was. */
  private last: string | null = null;
  /** No big button was there since the last live one (another player's turn): nothing a second tap could have been meant for. */
  private vacant = false;
  private pausedTo: number | null = null;

  /** `step` names the step of the turn on screen; `b`: its big button now, or null for none. */
  see(step: string, b: BigButton | null, now: number): void {
    if (step !== this.step) { this.step = step; this.begun = false; this.pausedTo = null; }
    if (!b) { this.vacant = true; return; }
    if (!b.live) return;
    const vacant = this.vacant;
    this.vacant = false;
    const first = b.standing && !this.begun;
    if (b.standing) this.begun = true;
    // The same button that was live before (greyed meanwhile, or not): a pause running goes on, none starts.
    if (b.key === this.last && !first) return;
    this.last = b.key;
    // Where no button stood (another player's move began the round end) only the wait of every new strict
    // control applies, shown here as greyed instead of a press lost without a sign.
    this.pausedTo = first || b.ends ? now + (vacant ? PRESS_WINDOW_MS : STEP_PAUSE_MS) : null;
  }

  /** How long the button still waits (ms); 0 when it takes a press. */
  left(now: number): number {
    return this.pausedTo === null ? 0 : Math.max(0, this.pausedTo - now);
  }
}

/**
 * What a position last showed, and since when. `appeared`: the control was new there (nothing was
 * observed at that element before), rather than an existing control whose key changed in place.
 */
export interface Seen { readonly key: string; readonly since: number; readonly appeared?: boolean }

/** After a redraw: the control at a position now shows `key`. Keeps the old record if unchanged. */
export function observe(prev: Seen | undefined, key: string, now: number): Seen {
  if (prev && prev.key === key) return prev;
  return { key, since: now, appeared: prev === undefined };
}

/** Where and when a press happened (page coordinates, ms). */
export interface Press { readonly x: number; readonly y: number; readonly t: number }

export interface PressContext {
  /** Primary button, confirm, prompt answers: also wait out a change of the displayed state. */
  strict: boolean;
  /** When the displayed game state last changed. */
  stateChangedAt: number;
  windowMs?: number;
  /** Where this press is (page coordinates); without it a new control waits out the window as before. */
  at?: { readonly x: number; readonly y: number };
  /** The player's previous press (before this one), or null when there was none. */
  prev?: Press | null;
}

/** This press cannot be the second tap of a double tap: far from the previous press, or long after it. */
export function deliberatePress(now: number, ctx: PressContext): boolean {
  const w = ctx.windowMs ?? PRESS_WINDOW_MS;
  if (!ctx.at) return false;
  const p = ctx.prev;
  if (!p || now - p.t >= w) return true;
  return Math.hypot(ctx.at.x - p.x, ctx.at.y - p.y) > DOUBLE_TAP_PX;
}

/** May a press on the control showing `key` (last observed as `seen`) go through at `now`? */
export function allowPress(seen: Seen | undefined, key: string, now: number, ctx: PressContext): boolean {
  const w = ctx.windowMs ?? PRESS_WINDOW_MS;
  if (!seen || seen.key !== key) return false;
  if (now - seen.since < w) {
    // Just appeared (not changed in place), not strict, and not a double tap's second tap: fine.
    if (ctx.strict || !seen.appeared || !deliberatePress(now, ctx)) return false;
  }
  if (ctx.strict && now - ctx.stateChangedAt < w) return false;
  return true;
}

/** A click on a control of the game screen, as the listener finds it. */
export interface ClickFacts {
  readonly now: number;
  /** The control under the click, and where the press began (null: no finger, or none any more). */
  readonly control: Control;
  readonly start: PressStart | null;
  /** The action key it stands for (its own, or that of the control it is part of); null for none. */
  readonly act: string | null;
  /** From the keyboard or a screen reader's activation: it has no finger and no place. */
  readonly keyboard: boolean;
  /** The big button or one that ends the step beside it, and how long it still waits (StepWatch.left). */
  readonly big: boolean;
  readonly pauseLeft: number;
  /** What the control last showed (observe), whether it is a strict one, and when the picture last changed. */
  readonly seen: Seen | undefined;
  readonly strict: boolean;
  readonly stateChangedAt: number;
  readonly at: { readonly x: number; readonly y: number };
  readonly prev: Press | null;
}

/** Whether the click goes through. A control without an action key is held only to where its press began. */
export function clickCounts(f: ClickFacts): boolean {
  // A tap that began on something else (the table, the button that was here before) never presses this.
  if (!f.keyboard && !startedOnControl(f.start, f.control, f.now)) return false;
  if (f.act === null) return true;
  if (f.big && f.pauseLeft > 0) return false;
  // Without a place the guard waits out the window as for a control that changed.
  return allowPress(f.seen, f.act, f.now, { strict: f.strict, stateChangedAt: f.stateChangedAt, ...(f.keyboard ? {} : { at: f.at, prev: f.prev }) });
}
