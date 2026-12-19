// Operate-or-skip prompts: a card anchored to each activated building of mine (also on other
// players' turns), with what running it costs and makes and a countdown ring while another
// player's turn waits on me. A building with my teleporter on its input shows the supply chooser
// (supply.ts): what it needs, my materials and one button per way to run it. On a phone the
// building only gets a short tag and the decisions float in one card outside the bottom bar
// (askCard), so they are read in full and cannot be missed.

import './askCard.css';
import type { Prompt } from '../../play';
import type { Child } from '../dom';
import { h } from '../dom';
import type { Ctx } from './context';
import { activePlayer, seatHex, seatName } from './context';
import { countdownRing } from './pieces';
import { supplyBlock, supplyButtons } from './supply';

function ring(ctx: Ctx): Child {
  const d = ctx.room.opDeadline;
  const a = activePlayer(ctx.game);
  if (d === null || a === ctx.me) return null;
  return countdownRing(ctx.ctrl, d, ctx.room.settings.factoryOpTimeoutMs);
}

/** What happens when the time runs out, shown while the countdown runs. */
function timeoutLine(ctx: Ctx, p: Prompt): Child {
  if (!p.timeout || ctx.room.opDeadline === null || activePlayer(ctx.game) === ctx.me) return null;
  return h('p', { class: 'tg-timeout muted', text: p.timeout });
}

function buttons(ctx: Ctx, p: Prompt): HTMLElement {
  if (p.supply) {
    return h('div', { class: 'tg-supplyrow' }, supplyButtons(p.options, id => ctx.play.choose(id), p.id), ring(ctx));
  }
  return h('div', { class: 'tg-btnrow' },
    p.options.map((o, i) => h('button', {
      class: `btn ${i === 0 ? 'btn-gold' : 'btn-dark'}${o.enabled ? '' : ' is-disabled'}`,
      title: o.enabled ? o.detail ?? o.label : o.reason ?? o.label,
      attrs: { 'aria-disabled': String(!o.enabled), 'data-item': o.id, 'data-act': o.id, 'data-strict': '1' },
      onclick: () => ctx.play.choose(o.id),
    }, o.label)),
    ring(ctx));
}

function others(ctx: Ctx): Child {
  const ids = [...new Set(ctx.game.pendingFactoryOps.map(e => e.ownerId).filter(id => id !== ctx.me))];
  if (ids.length === 0) return null;
  return h('div', { class: 'tg-also' }, 'Also deciding:',
    ids.map(id => h('span', { class: 'tag', style: `--seat:${seatHex(ctx.room, id)}` }, h('span', { class: 'sw' }), seatName(ctx.room, id))));
}

/** Cards anchored to the activated buildings (hidden while the same building's menu is open). */
export function promptCards(ctx: Ctx): HTMLElement[] {
  const menuOn = ctx.view.menu ? JSON.stringify(ctx.view.menu.anchor) : null;
  const shown = ctx.view.prompts.filter(p => JSON.stringify(p.anchor) !== menuOn);
  // Phone: the question card (askCard below) holds the whole decision with its buttons and timer,
  // so the table only points at the building, with a short tag. Two full copies covered most of a
  // small screen, the top row included.
  if (ctx.phone) {
    return shown.map(p => h('div', {
      class: 'tg-prompt tray compact tg-asktag',
      attrs: { 'data-anchor': JSON.stringify(p.anchor), 'data-place': 'side', role: 'note', 'aria-label': p.title },
    },
    h('span', { class: 'tg-ptr' }),
    h('div', { class: 't', text: 'This building was activated' }),
    h('div', { class: 'where', text: PHONE_TAG_ASK })));
  }
  return shown.map(p => h('div', {
    class: `tg-prompt tray${ctx.phone ? ' compact' : ''}${p.supply ? ' has-supply' : ''}`,
    attrs: { 'data-anchor': JSON.stringify(p.anchor), 'data-place': 'side', role: 'alertdialog', 'aria-label': p.title },
  },
  h('span', { class: 'tg-ptr' }),
  h('div', { class: 't', text: p.title }),
  p.supply ? supplyBlock(p.supply, ctx.phone) : ctx.phone ? null : h('div', { class: 'recipe well', text: p.detail }),
  buttons(ctx, p),
  timeoutLine(ctx, p),
  ctx.phone ? null : others(ctx)));
}

/** The phone's tag on the table says what to do; the question itself is in the card. */
export const PHONE_TAG_ASK = 'Run it or skip it?';

/**
 * Phone (upright or sideways): the decisions as one floating card outside the bottom bar, read in
 * full with their buttons and countdown (askCard.css places it: just above the closed bar, at the
 * bottom of the screen over the open bar, or at the bottom of the table area beside the side
 * panel). It slides in so it is noticed, and is not part of the board's free area, so the board
 * does not move when it comes.
 */
export function askCard(ctx: Ctx): HTMLElement | null {
  if (!ctx.phone || ctx.view.prompts.length === 0) return null;
  const still = ctx.feel?.settings.speed === 'off';
  // One decision (the usual case): its words scroll inside the card and its buttons stay in view
  // (askCard.css .one). Several: the whole card scrolls.
  const one = ctx.view.prompts.length === 1;
  return h('div', { class: `tg-ask tray${still ? ' still' : ''}${one ? ' one' : ''}`, attrs: { role: 'group', 'aria-label': 'Decisions', 'data-ask': '1' } },
    ctx.view.prompts.map(p => h('div', { class: `tg-askitem${p.supply ? ' has-supply' : ''}` },
      h('div', { class: 'tg-askbody' },
        h('div', { class: 't', text: p.title }),
        p.supply ? supplyBlock(p.supply, true) : h('div', { class: 'd', text: p.detail })),
      buttons(ctx, p),
      timeoutLine(ctx, p))),
    others(ctx));
}

/** How far (CSS px) the asked-about building's middle must clear the card to count as in view. */
export const ASK_CLEAR_PX = 30;

/**
 * Where the question card goes on the screen, by the screen height (y, CSS px) of the building it
 * asks about: 'bottom' (its place above the bar, `bottom` its lower edge) unless it would cover
 * the building there and the place at the top (from `top`, under the top row and the turn order)
 * would not. `h`: the card's height. The board never moves for the card.
 */
export function askSpot(y: number | null, h: number, top: number, bottom: number, clear = ASK_CLEAR_PX): 'top' | 'bottom' {
  if (y === null || !Number.isFinite(y)) return 'bottom';
  const coveredLow = y > bottom - h - clear && y < bottom + clear;
  if (!coveredLow) return 'bottom';
  return y > top + h + clear ? 'top' : 'bottom';
}

/**
 * After the layout: the question card's room and place. It never reaches above the top row and the
 * turn order (--ask-top, askCard.css caps its height to the room below that), and it goes to the
 * top of that room when it would otherwise cover the building it asks about and there it would not
 * (askSpot). `buildingY`: the building's screen height (page CSS px), null when not on the table.
 */
export function placeAskCard(hud: HTMLElement, buildingY: number | null): void {
  const el = hud.querySelector<HTMLElement>('.tg-ask');
  if (!el) return;
  const hr = hud.getBoundingClientRect();
  const below = (sel: string): number => {
    let y = hr.top + 8;
    for (const b of hud.querySelectorAll<HTMLElement>(sel)) {
      const r = b.getBoundingClientRect();
      if (r.height > 0) y = Math.max(y, r.bottom + 8);
    }
    return y;
  };
  // Its room starts below the turn order; when its buttons do not fit there (a phone held sideways
  // in the browser), below the top row; when they do not fit even then, the whole card scrolls.
  el.classList.remove('at-top', 'tight');
  let topLimit = 0;
  for (const limit of [below('.tg-toprow, .tg-queue'), below('.tg-toprow')]) {
    topLimit = limit;
    el.style.setProperty('--ask-top', `${Math.round(limit - hr.top)}px`);
    if (el.scrollHeight <= el.clientHeight + 1) break;
  }
  if (el.scrollHeight > el.clientHeight + 1) el.classList.add('tight');
  // Measured at its place above the bar (by its layout box: it may still be sliding in), then moved
  // if that covers the building.
  const parent = el.offsetParent instanceof HTMLElement ? el.offsetParent.getBoundingClientRect().top : hr.top;
  const bottom = parent + el.offsetTop + el.offsetHeight;
  if (askSpot(buildingY, el.offsetHeight, topLimit, bottom) === 'top') el.classList.add('at-top');
}
