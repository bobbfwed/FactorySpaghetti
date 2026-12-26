// Mounts the views into the page: picks the view for the controller's screen, redraws on
// change (at most once per frame), keeps countdowns ticking, and shows the notice toast and
// the "copy this by hand" link box. The chat has its own layer, made once (chat/chatDock.ts).

import type { AppController, LinkBox, ReportDialog, Screen } from '../app/controller';
import { h } from './dom';
import { icon } from './icons';
import { gameView } from './gameView';
import { tableGameView } from './game/tableGameView';
import { lobbyView } from './lobbyView';
import type { View } from './menuView';
import { menuView } from './menuView';
import { resumeView } from './resumeView';
import { replayView } from './replayView';
import { reportDialogView } from './reportDialog';
import { closeConfirm, refreshConfirm } from './confirmDialog';
import { onViewChange, preferredView } from './viewPref';
import { setGuideHost, setGuideLook } from './guide/open';
import { lookOnScreen } from './guide/look';
import { onIntroOpen, setIntroHost } from './intro/open';
import { syncIntroAtStart } from './intro/gameStart';
import { createChatDock } from './chat/chatDock';
import { createTurnReminder, reminderSource } from './reminder/turnReminder';
import { createBackdrop } from './backdrop/backdropMount';
import { themeOf } from '../themes';
import { createVoiceNotice } from './voice/notice';
import { pageVoice } from './voice/voice';
import { createTenSecondsWatch } from './voice/watch';
import { intervalWhile } from './intervalWhile';
import { pageSound } from './game/sound';

type ViewKey = Exclude<Screen, 'game'> | 'game-table' | 'game-text';

export function mountApp(root: HTMLElement, ctrl: AppController, version: string): void {
  const screenHost = h('div', { class: 'screen-host' });
  const toast = h('div', { class: 'toast', attrs: { role: 'status', 'aria-live': 'polite' }, hidden: true });
  const overlay = h('div', { class: 'overlay-host' });
  // The game guide gets its own host, which no redraw touches, so it stays open across screens.
  const guide = h('div', { class: 'guide-host' });
  setGuideHost(guide);
  // The introduction for new players likewise, above the guide (it can be opened from the guide).
  const intro = h('div', { class: 'intro-host' });
  setIntroHost(intro);
  // The chat's panel and feed of recent lines are never rebuilt with the views (a redraw would lose the draft,
  // the focus and the phone keyboard); the dock updates them in place.
  const chatRoot = h('div', { class: 'chat-root', id: 'chat-root' });
  // A game played by bots behind the menu and the lobby (backdrop/), made once, behind every screen.
  const backdrop = createBackdrop();
  root.replaceChildren(backdrop.el, screenHost, toast, chatRoot, overlay, guide, intro);
  const chat = createChatDock(chatRoot, ctrl);
  // The turn reminder's flash layer (reminder/turnReminder.ts), also made once; it follows the controller by itself.
  const reminderRoot = h('div', { class: 'turn-reminder-root' });
  chatRoot.after(reminderRoot);
  createTurnReminder(reminderRoot, reminderSource(ctrl));
  // The spoken voice's notice ("Don't say this again") and its "Ten seconds left" watcher (ui/voice),
  // made once for every screen.
  reminderRoot.after(createVoiceNotice(pageVoice()).el);
  createTenSecondsWatch(ctrl);

  let key: ViewKey | null = null;
  let view: View | null = null;
  let frame = 0;
  let lastBox: LinkBox | null = null;
  let lastReport: ReportDialog | null = null;

  const keyFor = (s: Screen): ViewKey => (s === 'game' ? (preferredView() === 'table' ? 'game-table' : 'game-text') : s);

  const draw = (): void => {
    frame = 0;
    // The introduction at a game start opens over the game screen (never a screen of its own); first,
    // so the views below already know whether it is open or loading.
    syncIntroAtStart(ctrl);
    const screen = ctrl.screen;
    const next = keyFor(screen);
    // Behind the lobby and the solo set-up, the board in the look chosen there.
    backdrop.setLook(screen === 'lobby' ? themeOf(ctrl.room?.settings.theme) : null);
    // The game guide's pictures: the look of the game this screen is about.
    setGuideLook(lookOnScreen(ctrl));
    if (next !== key || !view) {
      // A question belongs to the screen it was asked on.
      closeConfirm();
      view?.unmounted?.();
      key = next;
      view = next === 'menu' ? menuView(ctrl, version)
        : next === 'lobby' ? lobbyView(ctrl)
          : next === 'game-table' ? tableGameView(ctrl)
            : next === 'game-text' ? gameView(ctrl)
              : next === 'replay' ? replayView(ctrl)
                : resumeView(ctrl);
      view.update();
      screenHost.replaceChildren(view.el);
      document.body.dataset.screen = screen;
      window.scrollTo(0, 0);
      // Told before the new screen borrows the table (asynchronously), so a game screen can take
      // over the board the menu showed (backdropMount.ts takeBackdrop).
      backdrop.setScreen(screen);
      view.mounted?.();
    } else {
      view.update();
    }
    refreshConfirm();
    chat.update();
    const notice = ctrl.state.notice;
    toast.hidden = !notice;
    toast.textContent = notice ?? '';
    if (ctrl.state.linkBox !== lastBox || ctrl.state.report !== lastReport) {
      lastBox = ctrl.state.linkBox;
      lastReport = ctrl.state.report;
      // The rules-problem dialog, and over it the copy-by-hand box (which can come from it).
      overlay.replaceChildren(
        ...(lastReport ? [reportDialogView(ctrl, lastReport)] : []),
        ...(lastBox ? [linkBoxView(ctrl, lastBox)] : []),
      );
    }
  };

  // A redraw between press and release would swallow the click, so wait for the release.
  let pressed = false;
  let deferred = false;
  const schedule = (): void => {
    if (pressed) { deferred = true; return; }
    if (frame) return;
    frame = requestAnimationFrame(draw);
  };
  document.addEventListener('pointerdown', () => { pressed = true; }, true);
  const release = (): void => {
    pressed = false;
    if (deferred) { deferred = false; setTimeout(schedule, 0); }
  };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);

  ctrl.subscribe(schedule);
  onViewChange(schedule);
  // The page's audio may sleep on a quiet screen after a few seconds of silence (game/audioSleep.ts):
  // the start menu, a solo game paused, a game that is over. From each the next sound follows a tap.
  const quietScreen = (): boolean => ctrl.screen === 'menu' || ctrl.paused || (ctrl.screen === 'game' && !!ctrl.room?.game?.gameOver);
  ctrl.subscribe(() => pageSound().setQuiet(quietScreen()));
  pageSound().setQuiet(quietScreen());
  // The introduction opened, closed or failed to load: the notices over the game change.
  onIntroOpen(schedule);
  draw();
  // Countdowns (operate prompts, round-end turns, away grace) are drawn from the clock: once a
  // second on the text view and the lobby while one runs (the 3D table's screen keeps its own).
  // No timer at all otherwise.
  intervalWhile({
    subscribe: (fn) => { const a = ctrl.subscribe(fn); const b = onViewChange(fn); return (): void => { a(); b(); }; },
    wanted: () => {
      const room = ctrl.room;
      const k = keyFor(ctrl.screen);
      if (!room || (k !== 'game-text' && k !== 'lobby')) return false;
      return room.opDeadline !== null || room.roundEndDeadline !== null || room.stepDeadline !== undefined
        || room.seats.some(s => s.awaySince !== null && !s.connected);
    },
    tick: schedule,
    ms: 1000,
  });
}

function linkBoxView(ctrl: AppController, box: LinkBox): HTMLElement {
  const area = h('textarea', { class: 'linkbox-text', value: box.text, attrs: { readonly: '', rows: '5', spellcheck: 'false', 'aria-label': box.title } });
  const panel = h('div', { class: 'linkbox tray', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': box.title } },
    h('div', { class: 'linkbox-head' }, h('b', { text: box.title }),
      h('button', { class: 'x', title: 'Close', attrs: { 'aria-label': 'Close' }, onclick: () => ctrl.dismissLinkBox() }, icon('cross'))),
    h('p', { class: 'muted', text: box.hint }),
    area,
    h('div', { class: 'row end' },
      h('button', { class: 'btn btn-dark', onclick: () => { area.focus(); area.select(); } }, 'Select all'),
      h('button', { class: 'btn btn-gold', onclick: () => ctrl.dismissLinkBox() }, 'Done')));
  const veil = h('div', { class: 'veil', onclick: (e) => { if (e.target === veil) ctrl.dismissLinkBox(); } }, panel);
  queueMicrotask(() => { area.focus(); area.select(); });
  return veil;
}
