// "Look of the board": the host's choice of the theme every table in the room draws (src/themes),
// with a small picture of each (public/themes/thumbs, tools/designs/thumbs.mjs). In the lobby, the
// solo set-up, a saved game before it continues, and the game menu. Everyone else in the lobby sees
// the chosen look with its picture (themeShown).

import type { AppController } from '../app/controller';
import type { ThemeId, ThemeInfo } from '../themes';
import { THEMES, themeInfo, themeOf } from '../themes';
import type { RoomSettings } from '../session/room';
import { h } from './dom';
import { icon } from './icons';

export const THEME_SETTING_NAME = 'Look of the board';
/** The note under the setting's name, for the host of a room with other people. */
export const THEME_SETTING_NOTE = 'Every player sees the board this way. You can change it during the game too';
/** The same in a solo game. */
export const THEME_SETTING_NOTE_SOLO = 'You can change it during the game too';

/** A look's small picture (320 x 200). */
export const themePictureUrl = (id: ThemeId): string => `${import.meta.env.BASE_URL}themes/thumbs/${id}.webp`;

/** The picture says nothing the name beside it does not, so it has no text of its own. */
function picture(id: ThemeId): HTMLElement {
  return h('span', { class: 'theme-pic' }, h('img', { attrs: { src: themePictureUrl(id), alt: '', width: '320', height: '200', decoding: 'async', draggable: 'false' } }));
}

const words = (t: ThemeInfo): HTMLElement =>
  h('span', { class: 'theme-words' }, h('b', { text: t.name }), h('small', { text: t.blurb }));

/** Which look a key moves to from `at` (the arrows go round; Home and End), or null for another key. */
export function themeKeyMove(key: string, at: number, count = THEMES.length): number | null {
  switch (key) {
    case 'ArrowRight': case 'ArrowDown': return (at + 1) % count;
    case 'ArrowLeft': case 'ArrowUp': return (at + count - 1) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

/**
 * The looks as one radio group: a tap chooses; Tab reaches the chosen one, and the arrow keys, Home
 * and End choose from there. The chosen one has a tick and a border, not only another colour.
 * `again`: a tap on the chosen one (it could not be loaded: try again).
 */
export function themePicker(value: ThemeId, pick: (id: ThemeId) => void, again?: () => void): HTMLElement {
  return h('div', {
    class: 'theme-row', attrs: { role: 'radiogroup', 'aria-label': THEME_SETTING_NAME, 'data-theme-row': '1' },
    onkeydown: (ev) => {
      const cards = [...(ev.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-theme]')];
      const at = cards.findIndex(c => c === (ev.target as Element).closest('[data-theme]'));
      const to = at < 0 || ev.ctrlKey || ev.altKey || ev.metaKey ? null : themeKeyMove(ev.key, at, cards.length);
      if (to === null) return;
      ev.preventDefault();
      ev.stopPropagation(); // the game screen has keys of its own
      cards[to]!.focus();
      const id = themeOf(cards[to]!.getAttribute('data-theme'));
      if (to !== at) pick(id);
    },
  }, THEMES.map(t => h('button', {
    class: `theme-card${t.id === value ? ' on' : ''}`,
    attrs: { role: 'radio', 'aria-checked': String(t.id === value), tabindex: t.id === value ? '0' : '-1', 'data-theme': t.id },
    onclick: () => { if (t.id !== value) pick(t.id); else again?.(); },
  }, picture(t.id), words(t), h('span', { class: 'theme-tick' }, t.id === value ? icon('check') : null))));
}

/** The host's setting in a list of settings (the lobby, a saved game before it continues, the solo set-up). */
export function themeSetting(ctrl: AppController, st: RoomSettings, solo: boolean): HTMLElement {
  return h('div', { class: 'set wide theme-set' },
    h('div', { class: 'k' }, THEME_SETTING_NAME, h('small', { text: solo ? THEME_SETTING_NOTE_SOLO : THEME_SETTING_NOTE })),
    themePicker(themeOf(st.theme), id => { void ctrl.setTheme(id); }));
}

/** The chosen look for someone who cannot change it: its picture, name and line, nothing that looks pressable. */
export function themeShown(st: RoomSettings): HTMLElement {
  const t = themeInfo(themeOf(st.theme));
  return h('div', { class: 'theme-shown', attrs: { 'data-theme-shown': t.id } },
    picture(t.id),
    h('span', { class: 'theme-words' }, h('span', { class: 'theme-k', text: THEME_SETTING_NAME }), h('b', { text: t.name }), h('small', { text: t.blurb })));
}

/** The look each row last scrolled to. */
const scrolledTo = new WeakMap<HTMLElement, string>();

/**
 * On a phone the looks are a row that scrolls sideways: call after a redraw to bring a newly chosen
 * look (the one remembered from last time, for example) into view. A row the player scrolls stays put.
 */
export function revealChosenTheme(root: ParentNode): void {
  for (const row of root.querySelectorAll<HTMLElement>('[data-theme-row]')) {
    const on = row.querySelector<HTMLElement>('.theme-card.on');
    const id = on?.getAttribute('data-theme');
    if (!on || !id || row.clientWidth === 0 || scrolledTo.get(row) === id) continue;
    scrolledTo.set(row, id);
    const r = row.getBoundingClientRect(), c = on.getBoundingClientRect();
    if (c.left < r.left || c.right > r.right) row.scrollLeft += c.left - r.left - (r.width - c.width) / 2;
  }
}
