// Popovers over the table: the building (or belt) menu anchored to its piece, the floating list of
// choices a flow needs (Scouting Drone's pile, exchange options, …), and the enlarged hand card.

import './routeCancel.css';
import type { Item, PlayView } from '../../play';
import { CARD_NAME, W } from '../../play/words';
import { ABOUT_ITEM } from '../../play/about';
import { h } from '../dom';
import { icon } from '../icons';
import type { Ctx } from './context';
import { seatHex } from './context';
import { cardFace } from './pieces';
import { supplyBlock, supplyButtons } from './supply';
import { symbolIcon } from './symbolPills';

/** A way to run the building (plain, supplied) or skip it: shown as supply buttons beside the chooser. */
function isRun(it: { id: string }): boolean {
  return /^(menu|op:[^:]+):(run|skip)(:|$)/.test(it.id);
}

/** The building menu: title, subtitle, a note, items with detail; greyed items show their reason. */
export function buildingMenu(ctx: Ctx): HTMLElement | null {
  const m = ctx.view.menu;
  if (!m) return null;
  return h('div', {
    class: 'tg-pop tray', attrs: { 'data-anchor': JSON.stringify(m.anchor), 'data-place': 'side', role: 'menu', 'aria-label': m.title },
  },
  h('span', { class: 'tg-ptr' }),
  h('div', { class: 'hd' },
    h('div', { class: 'tt' }, h('span', { class: 't', text: m.title }), m.subtitle ? h('span', { class: 'sub', text: m.subtitle }) : null),
    h('button', { class: 'x round small', title: 'Close', attrs: { 'aria-label': 'Close', 'data-close': 'menu' }, onclick: () => ctx.play.cancel() }, icon('cross'))),
  // A line about the building itself (a Control Module of mine on it that cannot be rolled).
  m.note ? h('div', { class: 'note', attrs: { role: 'note' }, text: m.note }) : null,
  // Running a building through my input teleporter: the supply chooser, then the menu's other items.
  m.supply ? supplyBlock(m.supply, ctx.phone) : null,
  m.supply ? supplyButtons(m.items.filter(isRun), id => ctx.play.choose(id), JSON.stringify(m.anchor), 'none') : null,
  (m.supply ? m.items.filter(it => !isRun(it)) : m.items).map(it => h('button', {
    class: `item${it.enabled ? '' : ' off'}${it.danger ? ' danger' : ''}`,
    title: it.enabled ? it.detail ?? it.label : it.reason ?? it.label,
    attrs: { role: 'menuitem', 'aria-disabled': String(!it.enabled), 'data-item': it.id, 'data-act': `${JSON.stringify(m.anchor)}|${it.id}` },
    onclick: () => ctx.play.choose(it.id),
  },
  // "About the …" (information card, src/play/about.ts) carries the information sign; at the end of the round an
  // entry starts with the symbol its tile shows (symbolPills.ts).
  it.id.startsWith(`${ABOUT_ITEM}:`) ? h('span', { class: 'lb' }, icon('info', undefined, 'ic small'), ` ${it.label}`)
    : it.symbol ? h('span', { class: 'lb' }, symbolIcon(it.symbol), it.label) : h('span', { class: 'lb', text: it.label }),
  it.enabled ? (it.detail ? h('span', { class: 'dt', text: it.detail }) : null) : h('span', { class: 'dt', text: it.reason ?? '' }),
  it.danger && it.enabled ? h('span', { class: 'warnline', text: 'You cannot take it back.' }) : null)));
}

/** The planned route's cancel item (play/controller.ts buildRoute). */
const ROUTE_CANCEL = 'route:cancel';

/**
 * The items the list of choices shows. Cancelling a planned route on a phone is the round ✕ under
 * the panel (turnBar.ts confirmBar), so the list has no cancel item there; on a desktop it stays.
 */
export function choiceItems(v: Pick<PlayView, 'choices' | 'route'>, phone: boolean): Item[] {
  const items = v.choices?.items ?? [];
  return phone && v.route ? items.filter(it => it.id !== ROUTE_CANCEL) : items;
}

/** What the three looks of a planned route mean, with how many belts each has. */
function routeLegend(ctx: Ctx): HTMLElement | null {
  const r = ctx.view.route;
  if (!r) return null;
  const n = (t: 'own' | 'buy' | 'cant'): number => r.filter(x => x.tier === t).length;
  const key = (t: 'own' | 'buy' | 'cant', text: string): HTMLElement | null => (n(t) > 0
    ? h('span', { class: `k ${t}` }, h('span', { class: 'sw' }), `${n(t)} ${text}`) : null);
  return h('div', { class: 'tg-routekey', style: `--seat:${seatHex(ctx.room, ctx.me ?? 0)}`, attrs: { 'aria-label': 'Route key' } },
    key('own', 'from your supply'), key('buy', 'to buy now'), key('cant', 'for a later turn'));
}

/** The list a flow is waiting on; it floats, so the table stays usable around it. */
export function choicesPanel(ctx: Ctx): HTMLElement | null {
  const c = ctx.view.choices;
  if (!c) return null;
  // A planned belt route docks at the side, so it does not cover the route on the board.
  // On the phone a planned route keeps the panel to one row of buttons, so the route stays visible.
  const compact = !!ctx.view.route && ctx.phone;
  const items = choiceItems(ctx.view, ctx.phone);
  const cancelName = ctx.view.confirmBar?.cancelLabel ?? 'Cancel';
  return h('div', { class: `tg-choices tray${ctx.view.route ? ' route' : ''}${compact ? ' compact' : ''}`, attrs: { role: 'dialog', 'aria-label': c.title } },
    h('div', { class: 'hd' }, h('b', { text: c.title }),
      h('button', { class: 'x round small', title: cancelName, attrs: { 'aria-label': cancelName, 'data-close': 'choices' }, onclick: () => ctx.play.cancel() }, icon('cross'))),
    ctx.view.route ? routeLegend(ctx) : null,
    items.length === 0 ? null : h('div', { class: 'list' }, items.map(it => h('button', {
      class: `item well${it.enabled ? '' : ' off'}${it.danger ? ' danger' : ''}`,
      title: it.enabled ? it.detail ?? it.label : it.reason ?? it.label,
      attrs: { 'aria-disabled': String(!it.enabled), 'data-item': it.id, 'data-act': `${c.title}|${it.id}` },
      onclick: () => ctx.play.choose(it.id),
    },
    it.symbol ? h('span', { class: 'lb' }, symbolIcon(it.symbol), it.label) : h('span', { class: 'lb', text: it.label }),
    it.enabled ? (it.detail ? h('span', { class: 'dt', text: it.detail }) : null) : h('span', { class: 'dt', text: it.reason ?? '' })))));
}

/**
 * Why the opened card cannot be played now, in one short sentence; null when it can. The view says
 * it (the limit of a turn, nothing to choose, not my turn, …); while input is held up the view has no
 * reasons (lockedView.ts), so what holds it up is said here.
 */
export function cardWhyNot(it: Pick<Item, 'enabled' | 'reason'>, ctx: Pick<Ctx, 'busy' | 'lock'>): string | null {
  if (ctx.lock === 'sending') return W.cardSending;
  if (ctx.lock) return W.cardLocked;
  if (ctx.busy) return W.cardMoment;
  return it.enabled ? null : it.reason ?? W.cardNoTarget;
}

/** A hand card shown large, with its rules text and Play (or why it cannot be played now). */
export function cardModal(ctx: Ctx): HTMLElement | null {
  const card = ctx.ui.card;
  if (card === null) return null;
  const it = ctx.view.hand.find(c => c.card === card);
  const close = (): void => { ctx.ui.card = null; ctx.redraw(); };
  if (!it) { ctx.ui.card = null; return null; }
  const cnt = it.count ?? 1;
  const why = cardWhyNot(it, ctx);
  const veil = h('div', {
    class: 'tg-veil', attrs: { 'data-veil': 'card' },
    onclick: (e) => { if (e.target === veil) close(); },
  },
  h('div', { class: 'tg-cardmodal', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': CARD_NAME[card] } },
    cardFace(card, { big: true, count: cnt }),
    why === null ? null : h('p', { class: 'reason', attrs: { role: 'status' }, text: why }),
    h('div', { class: 'tg-btnrow' },
      h('button', { class: 'btn btn-dark btn-lg', attrs: { 'data-close': 'card' }, onclick: close }, 'Close'),
      h('button', {
        class: `btn btn-gold btn-lg${why === null ? '' : ' is-disabled'}`,
        attrs: { 'aria-disabled': String(why !== null), 'data-play': card, 'data-act': `play:${card}` },
        // The card stays open when the press cannot count (a move in flight): it never vanishes unplayed.
        onclick: () => { if (why === null) { ctx.ui.card = null; if (ctx.phone) ctx.ui.sheetOpen = false; } ctx.play.choose(it.id); },
      }, icon('play'), 'Play'))));
  return veil;
}
