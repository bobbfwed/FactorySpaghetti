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
import { closeIntro, isIntroOpen, onIntroOpen, openIntro, refreshIntro, type IntroGameStatus } from './open';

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

/**
 * The notice over the game screen while the game waits and this player is done (or was never on
 * the list): whom it waits for, and for the host "Start without waiting". Null otherwise.
 */
export function introWaitNotice(ctrl: AppController, cls = ''): HTMLElement | null {
  if (!ctrl.introPending || ctrl.introWaitingForMe) return null;
  const names = ctrl.introWaitingNames;
  if (!names.length) return null;
  return h('div', { class: `intro-wait${cls ? ` ${cls}` : ''}`, attrs: { role: 'status', 'data-intro-wait': '1' } },
    h('span', { class: 'spinner' }),
    h('span', { class: 'tx', text: introWaitText(names) }),
    isHost(ctrl) ? h('button', { class: 'btn btn-gold intro-startnow', attrs: { 'data-intro-startnow': '1' }, onclick: () => askStartWithoutWaiting(ctrl) }, 'Start without waiting') : null);
}

/** What the overlay opened at a game start shows about the wait. */
export function introStatus(ctrl: AppController): IntroGameStatus {
  const started = !ctrl.introPending;
  const waiting = others(ctrl);
  return { started, waitingFor: waiting, canStartNow: !started && isHost(ctrl) };
}

/** The game start the overlay was last opened for (room code and the game's seed). */
let openedFor: string | null = null;
let openHere = false;
// The overlay closed (finished, skipped or closed quietly): it is no longer the game start's.
onIntroOpen(open => { if (!open) openHere = false; });

/** For tests: forget which game start the introduction was opened for. */
export function resetIntroAtStart(): void {
  openedFor = null;
  openHere = false;
}

/**
 * Called on every redraw of the app (mount.ts): opens the introduction when this device's seat is
 * waiting for it, keeps the open overlay's wait line up to date, and closes it quietly when the
 * player leaves the game.
 */
export function syncIntroAtStart(ctrl: AppController): void {
  const room = ctrl.room;
  const inGame = ctrl.screen === 'game' && !!room?.game;
  if (openHere && isIntroOpen()) {
    if (!inGame) { openHere = false; closeIntro(); return; }
    refreshIntro();
  }
  if (!inGame || !ctrl.introWaitingForMe) return;
  const key = `${room!.code}:${room!.game!.seed}`;
  if (openedFor === key) return;
  openedFor = key;
  openHere = true;
  openIntro({
    atGameStart: true,
    onClose: () => ctrl.introDone(),
    status: () => introStatus(ctrl),
    onStartNow: () => askStartWithoutWaiting(ctrl),
  });
}
