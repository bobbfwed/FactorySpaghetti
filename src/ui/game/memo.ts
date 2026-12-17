// Panels that are costly to build and rarely change (the 60-line log, the rules sheet, the bonus
// sheet) are built once per key and handed out as copies. The copy carries `data-keep="<key>"`,
// and morph leaves an element alone when its data-keep matches, so a redraw with unchanged
// inputs touches nothing. The content holds no event handlers (copies would not keep them).

import type { Ctx } from './context';
import { bonusSheet, logList, rulesSheet } from './rules';
import { playsButton } from './cardPlaysPanel';
import { h } from '../dom';

const cache = new Map<string, { key: string; el: HTMLElement }>();

/** A copy of what `build` made for `key` (built again only when the key changes). */
export function cached(name: string, key: string, build: () => HTMLElement): HTMLElement {
  let c = cache.get(name);
  if (!c || c.key !== key) {
    c = { key, el: build() };
    cache.set(name, c);
  }
  const copy = c.el.cloneNode(true) as HTMLElement;
  copy.setAttribute('data-keep', `${name}:${key}`);
  return copy;
}

const seatsKey = (ctx: Ctx): string => ctx.room.seats.map(s => `${s.name}/${s.color}`).join(',');

export function cachedLog(ctx: Ctx): HTMLElement {
  const log = ctx.room.log;
  const last = log[log.length - 1];
  const notes = Object.entries(ctx.ui.rollNotes).map(([k, v]) => `${k}=${v}`).join('|');
  return cached('log', `${log.length}:${last?.seq ?? -1}:${last?.text ?? ''}:${seatsKey(ctx)}:${notes}`, () => logList(ctx));
}

/**
 * The Rules tab: the button "Leverage cards played" (cardPlaysPanel.ts), made fresh on every
 * redraw because it has a handler (a cached copy would lose it), then the cached rules sheet. The
 * sheet's key includes the number of players (the Tesseracts to win and the bonuses not used
 * depend on it) and the deck and discard pile counts, which it states.
 */
export function cachedRules(ctx: Ctx): HTMLElement {
  const g = ctx.game;
  const out = g.board.find(p => p.output && p.type !== 'mine')?.output?.slots.length ?? -1;
  const sheet = cached('rules', `${g.playerCount}:${g.mineCount}:${g.globalTeleporterCount}:${out}:${ctx.room.settings.roundEndTimeoutMs}:${g.cardDeck.length}:${g.cardDiscard.length}`, () => rulesSheet(ctx));
  return h('div', { class: 'tg-rulesbox' }, playsButton(ctx), sheet);
}

export function cachedBonuses(ctx: Ctx): HTMLElement {
  const holders = ctx.game.players.map(p => Object.values(p.bonusTesseracts).map(Number).join('')).join('|');
  return cached('bonuses', `${ctx.game.playerCount}:${holders}:${ctx.me}:${seatsKey(ctx)}`, () => bonusSheet(ctx));
}
