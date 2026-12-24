// The introduction at the start of a game (the host's lobby setting "Start with the introduction",
// RoomSettings.intro; the room waits in Room.introWait). Always loaded, small: the viewer itself is
// opened through open.ts.
//
// - On a device whose own seat is still on the room's list, the introduction opens by itself over
//   the game screen, once per game start (not again on a redraw; after a reload the seat is no
//   longer on the list, so nothing opens). Skip introduction and Start playing both report
//   `introDone`.
// - While others are still watching, a notice says whom the game waits for; the host (whoever is
//   the host at that moment) also gets "Start without waiting", in the notice and in the open overlay.
// - If the wait ends while the overlay is still open, it stays open with a line saying the game has
//   started, and closing it sends nothing (introDone does nothing once the room no longer waits).

import type { AppController } from '../../app/controller';
import { h } from '../dom';
import { askConfirm } from '../confirmDialog';
import { pageVoice } from '../voice/voice';
import { closeIntro, isIntroLoading, isIntroOpen, onIntroOpen, openIntro, refreshIntro, setIntroPlayers, type IntroGameStatus } from './open';

/** "Bea", "Bea and Cal", "Bea, Cal and Dan". */
export function nameList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "Waiting for Bea and Cal to finish the introduction". */
export function introWaitText(names: readonly string[]): string {
  return `Waiting for ${nameList(names)} to finish the introduction`;
}

/** The host's question before starting without waiting. */
export function startNowQuestion(names: readonly string[]): string {
  return names.length
    ? `Start the game now? ${nameList(names)} ${names.length === 1 ? 'is' : 'are'} still watching the introduction.`
    : START_ALONE_QUESTION;
}

/** The question when only the host is still watching: the others wait for the host. */
export const START_ALONE_QUESTION = 'Start the game now? Everyone else has finished the introduction; you can keep watching it.';

/** The line in the overlay once the game has started without this player. */
export const INTRO_STARTED_TEXT = 'The game has started. Close the introduction when you are ready.';

const isHost = (ctrl: AppController): boolean => ctrl.room !== null && ctrl.mySeat !== null && ctrl.mySeat === ctrl.room.hostSeat;

/** The others still watching (this device's own seat left out). */
function others(ctrl: AppController): string[] {
  const room = ctrl.room;
  if (!room?.introWait) return [];
  const me = ctrl.mySeat;
  return room.introWait.filter(i => i !== me).map(i => room.seats[i]?.name || `Seat ${i + 1}`);
}

/** Ask the host, then start the game for everyone still watching. */
export function askStartWithoutWaiting(ctrl: AppController): void {
  const names = others(ctrl);
  askConfirm({
    question: startNowQuestion(names),
    confirmLabel: 'Start now',
    danger: false,
    stillValid: () => ctrl.introPending && isHost(ctrl),
    onConfirm: () => ctrl.introSkipAll(),
  });
}

/** What the overlay opened at a game start shows about the wait. */
export function introStatus(ctrl: AppController): IntroGameStatus {
  const started = !ctrl.introPending;
  const waiting = others(ctrl);
  // Only while someone else is still watching: a host alone (a solo game) just finishes or skips.
  return { started, waitingFor: waiting, canStartNow: !started && isHost(ctrl) && waiting.length > 0 };
}


/** The toast when the introduction could not be opened at a game start (the game is not held up). */
export const INTRO_FAILED_TEXT = 'The introduction could not be opened. You can watch it later from the menu.';
/** The safety net: this player is still on the list, but nothing is open or loading. */
export const INTRO_YOURS_TEXT = 'The game is waiting for you to finish the introduction.';
/** The notice above is on screen (it is spoken once each time it appears). */
let yoursShown = false;

/** The app, as of the last redraw: the introduction reads the number of players of its game from it. */
let lastCtrl: AppController | null = null;
// Inside a game the introduction (opened at its start, from the game's menu or from the guide)
// follows that game's number of players; on the menu and in a lobby, whose count may still change, none.
setIntroPlayers(() => {
  const c = lastCtrl;
  return c && c.screen === 'game' && c.room?.game ? c.room.game.playerCount : null;
});

/** The game start the overlay was last opened for (room code and the game's seed). */
let openedFor: string | null = null;
/** The overlay open (or loading) now is the game start's. */
let openHere = false;
/** A game start whose opening failed: it is not opened again by itself (the safety net offers it). */
let failedFor: string | null = null;
// The overlay closed (finished, skipped or closed quietly): it is no longer the game start's.
onIntroOpen(open => { if (!open && !isIntroLoading()) openHere = false; });

/** For tests: forget which game start the introduction was opened for. */
export function resetIntroAtStart(): void {
  openedFor = null;
  openHere = false;
  failedFor = null;
}

/** For tests and checks: the game start the introduction was opened for. */
export function introOpenedFor(): string | null {
  return openedFor;
}

const startKey = (ctrl: AppController): string | null =>
  (ctrl.room?.game ? `${ctrl.room.code}:${ctrl.room.game.seed}` : null);

/** Open the introduction as at a game start (by itself, or from the safety net's button). */
function openAtStart(ctrl: AppController): void {
  const key = startKey(ctrl);
  openedFor = key;
  openHere = true;
  openIntro({
    atGameStart: true,
    onClose: () => ctrl.introDone(),
    status: () => introStatus(ctrl),
    onStartNow: () => askStartWithoutWaiting(ctrl),
    // It could not be opened: the game must not wait for it. This player counts as done, and may
    // watch it later from the menu.
    onFailed: () => {
      openHere = false;
      if (openedFor === key) openedFor = null;
      failedFor = key;
      ctrl.introDone();
      ctrl.showNotice(INTRO_FAILED_TEXT);
    },
  });
}

/**
 * The notice over the game screen (table and text view) while the game waits:
 * - this player is done (or was never on the list): whom it waits for, and for the host "Start
 *   without waiting";
 * - this player is still on the list but the introduction is neither open nor loading (it could
 *   not be opened and the "done" did not get through, or it was closed quietly when the screen
 *   left the game for a moment): "The game is waiting for you…", with "Open the introduction" and
 *   "Skip it".
 * Null otherwise.
 */
export function introWaitNotice(ctrl: AppController, cls = ''): HTMLElement | null {
  const mine = ctrl.introPending && ctrl.introWaitingForMe && !isIntroOpen() && !isIntroLoading();
  // Spoken once each time "The game is waiting for you…" appears (ui/voice).
  if (mine && !yoursShown) { try { pageVoice().say('wait.intro'); } catch { /* the voice is optional */ } }
  yoursShown = mine;
  if (!ctrl.introPending) return null;
  const c = `intro-wait${cls ? ` ${cls}` : ''}`;
  if (ctrl.introWaitingForMe) {
    if (isIntroOpen() || isIntroLoading()) return null;
    return h('div', { class: `${c} mine`, attrs: { role: 'status', 'data-intro-wait': 'me' } },
      h('span', { class: 'tx', text: INTRO_YOURS_TEXT }),
      h('div', { class: 'btns' },
        h('button', { class: 'btn btn-gold', attrs: { 'data-intro-reopen': '1' }, onclick: () => openAtStart(ctrl) }, 'Open the introduction'),
        h('button', { class: 'btn btn-dark', attrs: { 'data-intro-skipme': '1' }, onclick: () => ctrl.introDone() }, 'Skip it')));
  }
  const names = ctrl.introWaitingNames;
  if (!names.length) return null;
  return h('div', { class: c, attrs: { role: 'status', 'data-intro-wait': '1' } },
    h('span', { class: 'spinner' }),
    h('span', { class: 'tx', text: introWaitText(names) }),
    isHost(ctrl) ? h('button', { class: 'btn btn-gold intro-startnow', attrs: { 'data-intro-startnow': '1' }, onclick: () => askStartWithoutWaiting(ctrl) }, 'Start without waiting') : null);
}

/**
 * Called on every redraw of the app (mount.ts): opens the introduction when this device's seat is
 * waiting for it, keeps the open overlay's wait line up to date, and closes it quietly (or cancels
 * an open still loading) when the player leaves the game.
 */
export function syncIntroAtStart(ctrl: AppController): void {
  lastCtrl = ctrl;
  const room = ctrl.room;
  const inGame = ctrl.screen === 'game' && !!room?.game;
  if (openHere && !inGame) { openHere = false; closeIntro(); return; }
  if (openHere && isIntroOpen()) refreshIntro();
  if (!inGame || !ctrl.introWaitingForMe) return;
  const key = startKey(ctrl);
  if (openedFor === key || failedFor === key) return;
  openAtStart(ctrl);
}
