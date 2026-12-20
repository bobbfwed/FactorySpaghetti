// The switch of one kind of spoken line, under "Voice" in the game menus (the table's feelMenu.ts and
// the text view's reminder/textMenu.ts): indented, and greyed while Voice is off.

import { h } from '../dom';
import { VOICE_KIND_LABEL, type VoiceKind } from './kinds';

/** `cls`: the menu's own classes for a switch ("item switch-item" on the table, "menu-item menu-switch" in the text view). */
export function voiceKindSwitch(kind: VoiceKind, voiceOn: boolean, on: boolean, flip: (on: boolean) => void, cls: string): HTMLElement {
  return h('button', {
    class: `${cls} voice-kind${on ? ' on' : ''}`,
    disabled: !voiceOn,
    attrs: { role: 'switch', 'aria-checked': String(on), 'data-voice-kind': kind },
    onclick: () => flip(!on),
  }, h('span', { class: 'lb2', text: VOICE_KIND_LABEL[kind] }), h('span', { class: 'knob' }));
}
