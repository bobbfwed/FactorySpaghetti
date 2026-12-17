// "Too many Leverage cards" (RULES_CHANGES.md #62): when I hold more cards than the limit, a prompt
// over the table that cannot be dismissed (no close button, no tap on the veil, no Escape). It shows
// every card of my hand with its name and effect, the card received last marked "New". A tap selects
// a card; the button below ("Discard Sink Hole") confirms it: two steps, so a slip of the finger
// throws nothing away. While the host's time limit runs, a countdown and what happens at zero. The cards are the discards the play controller offers (view.discard), which
// come from legalActions. Phone first: three cards a row on a 360 px wide screen, the list scrolls
// when the screen is short, every target at least 44 px.

import './discardPrompt.css';
import type { DiscardView } from '../../play';
import { h } from '../dom';
import type { Ctx } from './context';
import { seatHex } from './context';
import { cardFace, countdownRing } from './pieces';
import { DISCARD_TIMEOUT_MS } from '../../engine/config';
import { W } from '../../play/words';

/** The prompt, or null when I have nothing to discard. */
export function discardPrompt(ctx: Ctx): HTMLElement | null {
  const d: DiscardView | null | undefined = ctx.view.discard;
  if (!d || ctx.me === null) return null;
  // My time to choose (the host's timer, #62), shown as the operate prompt's countdown is.
  const deadline = ctx.room.discardDeadlines?.[ctx.me] ?? null;
  const choose = (id: string): void => ctx.play.choose(id);
  return h('div', { class: 'tg-veil tg-discardveil', attrs: { 'data-veil': 'discard' } },
    h('div', {
      class: 'tg-discard', style: `--seat:${seatHex(ctx.room, ctx.me)}`,
      attrs: { role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'tg-discard-title', 'aria-describedby': 'tg-discard-text', tabindex: '-1' },
    },
    h('div', { class: 'hd' },
      h('h2', { id: 'tg-discard-title', text: d.title }),
      deadline !== null ? countdownRing(ctx.ctrl, deadline, DISCARD_TIMEOUT_MS) : null),
    h('p', { id: 'tg-discard-text', class: 'ask', text: d.text }),
    deadline !== null ? h('p', { class: 'timeout muted', text: W.discardTimeout }) : null,
    d.also ? h('p', { class: 'also muted', text: d.also }) : null,
    h('div', { class: 'cards', attrs: { role: 'radiogroup', 'aria-label': d.title } }, d.cards.map(c => h('button', {
      class: `tg-dcard${c.selected ? ' on' : ''}`,
      attrs: {
        role: 'radio', 'aria-checked': String(c.selected), 'data-item': c.id, 'data-act': c.id,
        'aria-label': `${c.label}${c.isNew ? ', new' : ''}${(c.count ?? 1) > 1 ? `, ${c.count} copies` : ''}. ${c.text}`,
      },
      onclick: () => choose(c.id),
    },
    cardFace(c.card, { count: c.count ?? 1 }),
    c.isNew ? h('span', { class: 'new', text: 'New' }) : null))),
    h('div', { class: 'tg-btnrow' },
      h('button', {
        class: `btn btn-gold btn-lg tg-dconfirm${d.confirm.enabled ? '' : ' is-disabled'}`,
        title: d.confirm.enabled ? d.confirm.label : d.confirm.reason ?? d.confirm.label,
        attrs: { 'aria-disabled': String(!d.confirm.enabled), 'data-item': d.confirm.id, 'data-act': d.confirm.id, 'data-strict': '1' },
        onclick: () => choose(d.confirm.id),
      }, d.confirm.label))));
}

// Focus: into the prompt when it appears (once), so a keyboard or screen reader starts there.
const shownOn = new WeakMap<Element, boolean>();

/** Call after each redraw of `hud`. */
export function syncDiscardFocus(hud: Element): void {
  const el = hud.querySelector<HTMLElement>('.tg-discard');
  const was = shownOn.get(hud) ?? false;
  if (el && !was) el.focus({ preventScroll: true });
  shownOn.set(hud, !!el);
}
