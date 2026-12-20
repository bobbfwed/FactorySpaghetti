// The notice shown while a spoken notification is heard (your turn, round calls, the waits, ten
// seconds left, a Leverage card played on you): a speaker, the words, and "Don't say this again",
// which switches that kind of line off on this device. It stays about 4 seconds after the line ends,
// or until closed; when another line follows, the notice changes with it. The game-over lines show
// none (the game-over card takes the screen), and it is hidden while a game menu is open
// (voice.css). Made once per page (mount.ts), like the turn reminder; it never takes the keyboard
// focus (role="status").
//
// It sits where the game's own notices sit (game.css .tg-notes: below the top row, clear of the
// round buttons, never over the big button or the middle of the board) and pushes them down while
// it shows; on the text view it floats at the top of the page.

import './voice.css';
import { h } from '../dom';
import { icon } from '../icons';
import { fixedLine } from './fixedLines';
import { NOTICE_KINDS, VOICE_BACK_ON_TEXT, kindOf, type VoiceKind } from './kinds';
import type { PageVoice } from './voice';

/** The notice stays this long after its line ends. */
export const NOTICE_LINGER_MS = 4000;
/** The confirmation after "Don't say this again" stays this long. */
const CONFIRM_MS = 4000;

export const DONT_SAY_AGAIN = "Don't say this again";

const isOverLine = (id: string): boolean => id === 'over' || id.startsWith('over.');

export interface VoiceNotice {
  readonly el: HTMLElement;
  dispose(): void;
}

export function createVoiceNotice(voice: PageVoice): VoiceNotice {
  const text = h('span', { class: 'vn-text' });
  const actions = h('div', { class: 'vn-actions' });
  const el = h('div', { class: 'voice-notice', hidden: true, attrs: { role: 'status', 'data-voice-notice': '1' } },
    h('span', { class: 'vn-icon', attrs: { 'aria-hidden': 'true' } }, icon('speaker')), text, actions);
  let shownId: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = (): void => { if (timer) { clearTimeout(timer); timer = null; } };
  const hide = (): void => {
    clearTimer();
    shownId = null;
    el.hidden = true;
    document.documentElement.classList.remove('voice-notice-on');
  };
  const later = (ms: number): void => { clearTimer(); timer = setTimeout(hide, ms); };

  /** Where the notice goes: under the table's top row (computer, phone upright or sideways), or the page's top. */
  const place = (): void => {
    const hud = document.querySelector('.tg-hud');
    const where = !hud ? 'page' : !hud.classList.contains('phone') ? 'desk' : document.querySelector('.tg.landscape') ? 'side' : 'phone';
    el.dataset.place = where;
    // Sideways: it ends short of the round buttons beside the side panel (their place depends on the panel's width).
    const cam = where === 'side' ? document.querySelector('.tg-cam')?.getBoundingClientRect() : undefined;
    el.style.right = cam && cam.width > 0 ? `${Math.max(8, Math.round(window.innerWidth - cam.left + 8))}px` : '';
    // The game's own notices move down below this one while it shows.
    requestAnimationFrame(() => {
      document.documentElement.style.setProperty('--voice-notice-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    });
    document.documentElement.classList.add('voice-notice-on');
  };

  const closeBtn = (): HTMLElement => h('button', {
    class: 'x vn-close', title: 'Close', attrs: { 'aria-label': 'Close this notice', 'data-voice-close': '1' }, onclick: hide,
  }, icon('cross'));

  const show = (id: string, kind: VoiceKind): void => {
    clearTimer();
    shownId = id;
    el.classList.remove('vn-confirm');
    text.textContent = fixedLine(id)?.text ?? '';
    actions.replaceChildren(
      h('button', {
        class: 'btn btn-dark vn-off', attrs: { 'data-voice-off': kind },
        onclick: () => {
          voice.setKind(kind, false);
          shownId = null;
          el.classList.add('vn-confirm');
          text.textContent = VOICE_BACK_ON_TEXT;
          actions.replaceChildren(closeBtn());
          place();
          later(CONFIRM_MS);
        },
      }, DONT_SAY_AGAIN),
      closeBtn());
    el.hidden = false;
    place();
  };

  const off = voice.onLine(e => {
    const kind = kindOf(e.id);
    if (!kind || !NOTICE_KINDS.has(kind)) return;
    // The game-over lines get no notice: the game-over card (and its dim backdrop) takes the
    // screen, and a notice there could not be pressed. "End of the round." and "Last round." carry
    // the switch of the same kind, and so does the game menu.
    if (isOverLine(e.id)) { if (e.state === 'start') hide(); return; }
    if (e.state === 'start') show(e.id, kind);
    else if (e.id === shownId) later(NOTICE_LINGER_MS);
  });

  return {
    el,
    dispose(): void { off(); hide(); el.remove(); },
  };
}
