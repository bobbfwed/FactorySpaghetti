// "Sound" and "Turn reminder" switches for the text view's game menu (gameView.ts). The table view
// has its own (game/feelMenu.ts); both change the same per-device settings (fs.feel).

import type { AppController } from '../../app/controller';
import { h } from '../dom';
import { deviceStorage, loadFeel, prefersReducedMotion, setDeviceFeel } from '../game/feel';
import { REMINDER_NOTE } from './timing';

function menuSwitch(label: string, note: string | null, on: boolean, attr: string, flip: () => void): HTMLElement {
  return h('button', {
    class: `menu-item menu-switch${on ? ' on' : ''}`, attrs: { role: 'switch', 'aria-checked': String(on), [attr]: '1' },
    onclick: flip,
  }, h('span', { class: 'lb2' }, label, note ? h('small', { text: note }) : null), h('span', { class: 'knob' }));
}

export function textFeelItems(ctrl: AppController, redraw: () => void): HTMLElement[] {
  const f = loadFeel(deviceStorage(), prefersReducedMotion());
  const items = [menuSwitch('Sound', null, f.sound, 'data-sound', () => { setDeviceFeel({ sound: !f.sound }); redraw(); })];
  // The reminder only ever comes in online games.
  if (!ctrl.state.solo) {
    items.push(menuSwitch('Turn reminder', REMINDER_NOTE, f.reminder, 'data-reminder', () => { setDeviceFeel({ reminder: !f.reminder }); redraw(); }));
  }
  return items;
}
