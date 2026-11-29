// The "Tutorial mode" switch of the start menu and the lobby: a labelled switch with one line saying
// what it does. Per device (tutorPref.ts); flipping it here or in a game changes it everywhere.

import './tutorSwitch.css';
import { h } from './dom';
import { TUTOR_NOTE, onTutorModeChange, setTutorMode, tutorMode } from './tutorPref';

function paint(btn: Element, on: boolean): void {
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-checked', String(on));
}

/**
 * The switch. `place` names where it stands (for styling and scripted checks). The start menu
 * builds it once, so it follows the setting when it changes elsewhere; the lobby redraws itself
 * and reads the setting each time.
 */
export function tutorSwitch(place: 'menu' | 'lobby'): HTMLElement {
  const on = tutorMode();
  const noteId = `tutor-note-${place}`;
  const btn = h('button', {
    class: `switch tutor-switch${on ? ' on' : ''}`,
    attrs: { role: 'switch', 'aria-checked': String(on), 'aria-describedby': noteId, 'data-tutor-switch': place },
    onclick: (ev) => {
      const next = !tutorMode();
      setTutorMode(next);
      paint(ev.currentTarget as Element, next);
    },
  }, h('span', { class: 'knob' }), 'Tutorial mode');
  // "in-menu" / "in-lobby", never the bare place name: `.menu` and `.lobby` are the page classes of
  // those screens (app.css), and `.menu` would make this row a full screen tall.
  const wrap = h('div', { class: `tutor-row in-${place}` }, btn, h('p', { class: 'hint tutor-note', id: noteId, text: TUTOR_NOTE }));
  if (place === 'menu') {
    let seen = false;
    const off = onTutorModeChange(() => {
      if (wrap.isConnected) seen = true;
      else if (seen) { off(); return; }
      paint(btn, tutorMode());
    });
  }
  return wrap;
}
