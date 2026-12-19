// Pausing a solo game: the "Game paused" panel over the dimmed board (the table and the text view)
// and the game menu's "Pause game" / "Resume game" entry. The pause itself is the host's
// (Room.paused, HostSession.setPaused); the controller says when it is offered (canPause, paused).

import type { AppController } from '../../app/controller';
import { h } from '../dom';
import { icon } from '../icons';
import { PAUSED_TITLE } from './lockedView';
import './pausePanel.css';

/** The line under the heading: what a pause means, and that the game menu is still there. */
export const PAUSED_TEXT = 'Nothing moves until you press Resume: the bots wait and no timer runs. The game menu still works (save, guide, leave).';

/**
 * The "Game paused" panel, while the solo game on screen is paused (null otherwise): a dim veil over
 * the board that takes every tap meant for it, and one large Resume button. The game menu's button
 * stays above the veil (pausePanel.css).
 */
export function pausePanel(ctrl: AppController, place: 'table' | 'text'): HTMLElement | null {
  if (!ctrl.paused) return null;
  return h('div', { class: `pause-veil ${place}`, attrs: { 'data-paused': '1' } },
    h('section', { class: 'pause-card tray', attrs: { role: 'dialog', 'aria-labelledby': 'pause-title', 'aria-describedby': 'pause-text' } },
      icon('pause', undefined, 'ic pause-ic'),
      h('h2', { attrs: { id: 'pause-title' }, text: PAUSED_TITLE }),      h('p', { attrs: { id: 'pause-text' }, text: PAUSED_TEXT }),
      h('button', { class: 'btn btn-gold btn-xl pause-resume', attrs: { 'data-resume': '1' }, onclick: () => ctrl.resume() }, icon('play'), 'Resume')));
}

/**
 * The game menu's entry: "Pause game" in a solo game under way, "Resume game" while it is paused;
 * nothing in any other game. `close` shuts the menu after the choice.
 */
export function pauseMenuItem(ctrl: AppController, close: () => void, cls: string): HTMLElement | null {
  if (ctrl.paused) {
    return h('button', { class: cls, attrs: { 'data-pause-item': 'resume' }, onclick: () => { close(); ctrl.resume(); } }, icon('play'), 'Resume game');
  }
  if (!ctrl.canPause) return null;
  return h('button', { class: cls, attrs: { 'data-pause-item': 'pause' }, onclick: () => { close(); ctrl.pause(); } }, icon('pause'), 'Pause game');
}
