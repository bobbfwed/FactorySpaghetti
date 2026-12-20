// The turn reminder: when an online game has waited REMINDER_MS (45 s) for the player on this
// device and they have not touched the game, the screen's edges glow twice in their colour, a soft
// chime plays (if Sound is on), the phone vibrates (if Vibration is on), "It's your turn" is said
// politely to screen readers, and the tab's title says so. It repeats every 45 s until the player
// does something or the game no longer waits for them. Only on this device; nothing is sent.
//
// Made once per page (mount.ts), like the chat dock, so the views' redraws never touch it. The
// timing is the pure model in timing.ts; whether the game waits is waiting.ts.

import './reminder.css';
import type { AppController } from '../../app/controller';
import { h } from '../dom';
import { COLORS } from '../icons';
import type { Feel } from '../game/feel';
import { deviceStorage, loadFeel, onFeelChange, prefersReducedMotion, vibrate } from '../game/feel';
import { pageSound } from '../game/sound';
import { pageVoice } from '../voice/voice';
import { IDLE, REMINDER_MS, check, dueAt, noteInput, setWaiting, type ReminderClock } from './timing';
import { factsOf, waitingForMe } from './waiting';

export const REMINDER_TEXT = "It's your turn";
export const REMINDER_TITLE = 'Your turn';

/** What the reminder reads from the app (the controller, or a stand-in on the dev page). */
export interface ReminderSource {
  /** The game waits for the player on this device now (waiting.ts). */
  waiting(): boolean;
  /** The player's colour (CSS), or null for the interface's accent colour. */
  color(): string | null;
  /** Called on every change of the app's state; returns a function that stops listening. */
  subscribe(fn: () => void): () => void;
}

export function reminderSource(ctrl: AppController): ReminderSource {
  return {
    waiting: () => waitingForMe(factsOf(ctrl)),
    color: (): string | null => {
      const seat = ctrl.mySeat === null ? undefined : ctrl.room?.seats[ctrl.mySeat];
      return seat ? COLORS[seat.color] : null;
    },
    subscribe: fn => ctrl.subscribe(fn),
  };
}

export interface TurnReminder {
  /** Look at the source again (it also listens by itself). */
  update(): void;
  readonly clock: ReminderClock;
  dispose(): void;
}

/** Input that counts as doing something. Plain mouse movement does not. */
const INPUTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

export function createTurnReminder(root: HTMLElement, src: ReminderSource, opts: { periodMs?: number } = {}): TurnReminder {
  const period = opts.periodMs ?? REMINDER_MS;
  const glow = h('div', { class: 'turn-reminder-glow' });
  const text = h('div', { class: 'turn-reminder-text', attrs: { role: 'status', 'aria-live': 'polite' } });
  const layer = h('div', { class: 'turn-reminder' }, glow, text);
  root.replaceChildren(layer);

  let feel: Feel = loadFeel(deviceStorage(), prefersReducedMotion());
  let clock: ReminderClock = IDLE;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** The title before "Your turn" was put in front of it. */
  let baseTitle: string | null = null;
  /** A reminder came while the tab was hidden: flash when it is seen. */
  let flashWhenSeen = false;
  const now = (): number => performance.now();

  const setTitle = (on: boolean): void => {
    try {
      if (on && baseTitle === null) {
        baseTitle = document.title;
        document.title = `${REMINDER_TITLE} · ${baseTitle}`;
      } else if (!on && baseTitle !== null) {
        // Only undo our own change (something else may have set a new title meanwhile).
        if (document.title === `${REMINDER_TITLE} · ${baseTitle}`) document.title = baseTitle;
        baseTitle = null;
      }
    } catch { /* no document title (tests) */ }
  };

  const flash = (): void => {
    layer.style.setProperty('--remind', src.color() ?? 'var(--gold)');
    layer.classList.remove('on');
    void layer.offsetWidth; // restart the animation
    layer.classList.add('on');
  };

  /** Clear what a reminder showed: the glow, the words, the title. */
  const clearShown = (): void => {
    layer.classList.remove('on');
    text.textContent = '';
    flashWhenSeen = false;
    setTitle(false);
  };

  const remind = (): void => {
    pageSound().play('reminder');
    // Spoken after the chime (ui/voice): the others are waiting.
    try { pageVoice().say('wait.you', { afterCue: true }); } catch { /* the voice is optional */ }
    vibrate('reminder', feel);
    setTitle(true);
    // Emptied first, so a repeat is announced again.
    text.textContent = '';
    setTimeout(() => { if (clock.waiting && clock.showing) text.textContent = REMINDER_TEXT; }, 50);
    if (document.hidden) flashWhenSeen = true;
    else flash();
  };

  const schedule = (): void => {
    if (timer) { clearTimeout(timer); timer = null; }
    const due = dueAt(clock, period);
    if (due === null) return;
    timer = setTimeout(tick, Math.max(0, due - now()) + 20);
  };

  const tick = (): void => {
    timer = null;
    const r = check(clock, now(), period);
    clock = r.clock;
    if (r.fire) remind();
    schedule();
  };

  const sync = (): void => {
    const was = clock.waiting;
    clock = setWaiting(clock, feel.reminder && src.waiting(), now());
    if (was && !clock.waiting) clearShown();
    if (was !== clock.waiting) schedule();
  };

  const onInput = (): void => {
    // The first touch also lets the page play sound (browser autoplay rules).
    pageSound().unlock();
    if (!clock.waiting) return;
    if (clock.showing) clearShown();
    clock = noteInput(clock, now());
    schedule();
  };

  const onVisibility = (): void => {
    if (document.hidden) return;
    if (flashWhenSeen && clock.waiting && clock.showing) flash();
    flashWhenSeen = false;
    tick();
  };

  const offFeel = onFeelChange(f => { feel = f; sync(); });
  const offSrc = src.subscribe(sync);
  for (const type of INPUTS) window.addEventListener(type, onInput, { capture: true, passive: true });
  document.addEventListener('visibilitychange', onVisibility);
  sync();

  return {
    update: sync,
    get clock(): ReminderClock { return clock; },
    dispose(): void {
      offFeel();
      offSrc();
      for (const type of INPUTS) window.removeEventListener(type, onInput, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
      if (timer) clearTimeout(timer);
      clearShown();
      layer.remove();
    },
  };
}
