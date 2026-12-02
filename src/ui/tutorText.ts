// Tutorial mode in the text view of a game (the fallback when the 3D table cannot start): the switch
// and, when it is on, the suggestion with its reasons. Instead of marks on the table it names the
// suggested option as the list of options words it.

import type { AppController } from '../app/controller';
import { operatePrompts, optionGroups } from '../app/gameText';
import { sameMove } from '../engine';
import type { PlayerId } from '../engine/state';
import type { Room } from '../session/room';
import { introPending } from '../session/room';
import { advise, deciding } from '../advice';
import { h } from './dom';
import { setTutorMode, tutorMode } from './tutorPref';

/** The option (or operate-or-skip button) that makes the suggested move, in the text view's words. */
function optionWords(room: Room, seat: number, action: Parameters<typeof sameMove>[0]): string | null {
  if (action.type === 'ROLL_DICE') return 'Roll the dice';
  for (const g of optionGroups(room, seat)) {
    const o = g.options.find(x => sameMove(x.action, action));
    if (o) return `${g.title}: ${o.label}`;
  }
  for (const p of operatePrompts(room)) {
    const o = p.seat === seat ? p.options.find(x => sameMove(x.action, action)) : undefined;
    if (o) return `${p.label}: ${o.label}`;
  }
  return null;
}

export function tutorTextBlock(ctrl: AppController, room: Room, redraw: () => void): HTMLElement | null {
  const g = room.game;
  const me = ctrl.mySeat;
  if (!g || g.gameOver || me === null) return null;
  const on = tutorMode();
  const sw = h('button', {
    class: `switch${on ? ' on' : ''}`, attrs: { role: 'switch', 'aria-checked': String(on), 'data-tutor': 'text' },
    onclick: () => { setTutorMode(!tutorMode()); redraw(); },
  }, h('span', { class: 'knob' }), 'Tutorial mode');
  // No tip while the game waits for the introduction (Room.introWait): nobody may move yet.
  if (!on || ctrl.state.autoplay || room.seats[me]?.autopilot || introPending(room)) return h('section', { class: 'tray panel tutor-text' }, sw);
  const who = deciding(g, [me as PlayerId]);
  const names = room.seats.map(s => s.name);
  const a = who === null ? null : advise(g, who, { names });
  const which = a ? optionWords(room, me, a.action) : null;
  return h('section', { class: 'tray panel tutor-text', attrs: { 'aria-live': 'polite' } }, sw,
    a
      ? [
        h('p', null, h('b', { text: `Tip: ${a.headline.replace(/ (on|between) the marked [a-z ]+$/, '')}` })),
        which ? h('p', { class: 'muted', text: `Choose: ${which}` }) : null,
        h('ul', null, a.reasons.map(r => h('li', { text: r }))),
        a.plan ? h('p', { class: 'muted', text: `Plan ahead: ${a.plan}` }) : null,
      ]
      : h('p', { class: 'muted', text: 'The tip appears when you have a decision to make.' }));
}
