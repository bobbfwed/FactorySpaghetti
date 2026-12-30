// The countdown on the big button (src/play/autoContinue.ts) on the table screen: what holds it back
// here, and how the button shows it. "Roll 1 die · 20" counts down each second (tabular figures,
// so the button never changes size); a small "Wait" beside the roll stops its countdown for that
// step. Beside "End turn · 10" stands "Move meeple" instead (turnBar.ts, #75).
// Screen readers hear once, in the button's name, that it acts by itself; never each second.

import type { PlayView } from '../../play';
import { autoContinueHeld, type AutoFacts, type AutoView } from '../../play/autoContinue';
import { W } from '../../play/words';
import { introPending, type Room } from '../../session/room';
import { h } from '../dom';
import type { UiState } from './context';
import './autoContinue.css';

/** Everything the table screen knows that may hold the countdown back. */
export interface AutoInputs {
  /** The play controller's view of the newest state (not the picture that may lag behind it). */
  view: Pick<PlayView, 'autoStep' | 'prompts' | 'discard' | 'choices' | 'menu' | 'confirmBar' | 'selection'>;
  room: Pick<Room, 'hold' | 'introWait'>;
  gameOver: boolean;
  ui: Pick<UiState, 'menuOpen' | 'card' | 'handOpen' | 'seat' | 'bonus' | 'plays' | 'about' | 'sheetOpen' | 'queueOpen'>;
  /** A phone held upright (its bar can be pulled up over the table). */
  uprightPhone: boolean;
  /** The picture is still catching up with the newest state. */
  busy: boolean;
  /** Input is locked: a bot plays this seat (autoplay or the host's stand-in), a move is in flight, the introduction waits, the connection is closed. */
  locked: boolean;
  /** Tutorial mode is on (a learner reading a tip is not hurried). */
  tutor: boolean;
  /** The page is hidden (another app or tab, the screen off). */
  hidden: boolean;
  /** The guide or the introduction covers the table. */
  covered: boolean;
}

/** The facts for the countdown: my step whose button it would press, and whether anything holds it back. */
export function autoFacts(i: AutoInputs): AutoFacts {
  const step = i.view.autoStep ?? null;
  if (!step || i.gameOver) return { step: null, held: false };
  const v = i.view, ui = i.ui;
  const held = i.busy || i.locked || i.tutor || i.hidden || i.covered || autoContinueHeld(i.room) || introPending(i.room)
    // A question for me, or something I have started (a menu, a choice, a confirm bar).
    || v.prompts.length > 0 || !!v.discard || !!v.choices || !!v.menu || !!v.confirmBar || !!v.selection
    // A panel open on the screen: the game menu, a Leverage card, the hand, a player's details,
    // the bonuses, the cards played, an information card; on a phone held upright the pulled-up
    // bar (the bank and the cards are there) or the turn order.
    || ui.menuOpen || ui.card !== null || ui.handOpen || ui.seat !== null || ui.bonus !== null || ui.plays !== null || ui.about !== null
    || (i.uprightPhone && (ui.sheetOpen || ui.queueOpen));
  return { step, held };
}

/** The countdown shown now on the big button, or null when none runs (held back, after Wait, or not this step). */
export function runningAuto(auto: { view: AutoView | null } | null | undefined, v: Pick<PlayView, 'autoStep'>): AutoView | null {
  const a = auto?.view ?? null;
  if (!a || a.seconds === null || v.autoStep?.step !== a.step) return null;
  return a;
}

/** "· 20" after the button's label (the button's gap stands before it): the seconds left, in figures of one width. */
export function autoCount(a: AutoView): HTMLElement {
  return h('span', { class: 'tg-autocount', attrs: { 'aria-hidden': 'true', 'data-auto': a.step } }, '·\u00a0', h('span', { class: 'n', text: String(a.seconds) }));
}

/** The button's name for screen readers while the countdown runs: its label, and once that it acts by itself. */
export function autoName(label: string, a: AutoView): string {
  return `${label}. ${W.autoSoon(a.step, a.total)}`;
}

/** "Wait" beside the big button of the roll step: stops the countdown for this step. None at the end of the turn. */
export function autoWaitButton(a: AutoView, wait: () => void): HTMLElement | null {
  if (a.step !== 'roll') return null;
  return h('button', {
    class: 'btn btn-dark tg-autowait', title: W.autoWaitDetail,
    attrs: { 'aria-label': W.autoWaitDetail, 'data-autowait': a.step },
    onclick: () => wait(),
  }, W.autoWait);
}
