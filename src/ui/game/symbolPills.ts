// The end of the round (owner's item 13): over each lit tile a small pill of symbols saying what
// can be done there (claim, upgrade, run, collect, run and collect, load), from the play
// controller's view (PlayView.tileSymbols, made from the listed moves). The pills never take a tap
// (the tap goes to the tile, which opens its menu); each has an accessible name in words, and the
// menu entries carry the same symbols, so nothing is said by a symbol alone.

import type { TileSymbol, TileSymbolRow } from '../../play/tileSymbols';
import { symbolRowWords } from '../../play/tileSymbols';
import { pieceName } from '../../play/words';
import { h } from '../dom';
import type { IconName } from '../icons';
import { icon } from '../icons';
import type { Ctx } from './context';
import { chooserOpen } from './moduleChooser';

export const SYMBOL_ICON: Record<TileSymbol, IconName> = {
  claim: 'symClaim', upgrade: 'symUpgrade', run: 'symRun', collect: 'symCollect', runCollect: 'symRunCollect', load: 'symLoad',
};

/** The symbol of a menu entry, at the left of its words. */
export function symbolIcon(s: TileSymbol | undefined): HTMLElement | null {
  return s ? icon(SYMBOL_ICON[s], undefined, 'ic tg-sym') : null;
}

/** The pills over the lit tiles; none while a menu, a list of choices or the tray chooser is open. */
export function symbolPills(ctx: Ctx): HTMLElement[] {
  const v = ctx.view;
  const rows = v.tileSymbols ?? [];
  if (rows.length === 0 || ctx.busy || v.menu || v.choices || chooserOpen(v)) return [];
  return rows.map(r => pill(ctx, r));
}

function pill(ctx: Ctx, r: TileSymbolRow): HTMLElement {
  const piece = ctx.game.board.find(b => b.id === r.pieceId);
  const label = symbolRowWords(piece ? pieceName(piece.type) : 'Building', r);
  return h('div', {
    class: `tg-syms${r.symbols.length === 0 ? ' only-wait' : ''}`,
    attrs: { 'data-anchor': JSON.stringify({ kind: 'piece', pieceId: r.pieceId }), 'data-place': 'over', role: 'img', 'aria-label': label, 'data-syms': r.pieceId },
  },
  r.symbols.map(s => icon(SYMBOL_ICON[s], undefined, `ic tg-sym s-${s}`)),
  r.waiting.map(s => h('span', { class: 'wait' }, icon(SYMBOL_ICON[s], undefined, `ic tg-sym s-${s}`), icon('hourglass', undefined, 'ic tg-sym hg'))),
  r.more ? h('span', { class: 'more', text: '+' }) : null);
}
