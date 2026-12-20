// "Sound", "Voice" (with a switch per kind of spoken line) and "Turn reminder" switches for the text
// view's game menu (gameView.ts). The table view has its own (game/feelMenu.ts); both change the
// same per-device settings (fs.feel).

import { h } from '../dom';
import { deviceStorage, loadFeel, prefersReducedMotion, setDeviceFeel } from '../game/feel';
import { VOICE_KINDS, VOICE_NOTE } from '../voice/kinds';
import { voiceKindSwitch } from '../voice/menuSwitches';
import { REMINDER_NOTE } from './timing';

function menuSwitch(label: string, note: string | null, on: boolean, attr: string, flip: () => void): HTMLElement {
  return h('button', {
    class: `menu-item menu-switch${on ? ' on' : ''}`, attrs: { role: 'switch', 'aria-checked': String(on), [attr]: '1' },
    onclick: flip,
  }, h('span', { class: 'lb2' }, label, note ? h('small', { text: note }) : null), h('span', { class: 'knob' }));
}

/** Sound, Voice with its kinds, and in an online game (`solo` false) the turn reminder. */
export function textFeelItems(solo: boolean, redraw: () => void): HTMLElement[] {
  const f = loadFeel(deviceStorage(), prefersReducedMotion());
  const items = [
    menuSwitch('Sound', null, f.sound, 'data-sound', () => { setDeviceFeel({ sound: !f.sound }); redraw(); }),
    // Spoken prompts (ui/voice), and one switch per kind of line, greyed while Voice is off.
    menuSwitch('Voice', VOICE_NOTE, f.voice, 'data-voice', () => { setDeviceFeel({ voice: !f.voice }); redraw(); }),
    ...VOICE_KINDS.map(k => voiceKindSwitch(k, f.voice, !f.voiceOff.includes(k), (on) => {
      setDeviceFeel({ voiceOff: on ? f.voiceOff.filter(x => x !== k) : [...f.voiceOff, k] });
      redraw();
    }, 'menu-item menu-switch')),
  ];
  // The reminder only ever comes in online games.
  if (!solo) {
    items.push(menuSwitch('Turn reminder', REMINDER_NOTE, f.reminder, 'data-reminder', () => { setDeviceFeel({ reminder: !f.reminder }); redraw(); }));
  }
  return items;
}
