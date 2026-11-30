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

/** A symbol row on screen: its piece and its box (page coordinates). */
export interface RowBox { readonly pieceId: string; readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** The smallest tap target a row counts as (a row is smaller; it is grown round its centre). */
export const ROW_TAP_MIN = { w: 44, h: 32 } as const;

/**
 * The piece whose symbol row a tap at (x, y) falls on, or null. Each row's box is grown to at least
 * ROW_TAP_MIN round its centre, plus `slack` pixels each way; where two grown boxes take the point,
 * the row whose centre is nearest wins. The rows never take pointer events themselves (the table
 * still pans, zooms and turns from anywhere): the game screen asks this when a tap hits no lit target.
 */
export function rowAt(x: number, y: number, rows: readonly RowBox[], slack = 4): string | null {
  let best: { id: string; d: number } | null = null;
  for (const r of rows) {
    const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    const hw = Math.max(r.right - r.left, ROW_TAP_MIN.w) / 2 + slack;
    const hh = Math.max(r.bottom - r.top, ROW_TAP_MIN.h) / 2 + slack;
    if (Math.abs(x - cx) > hw || Math.abs(y - cy) > hh) continue;
    const d = Math.hypot(x - cx, y - cy);
    if (!best || d < best.d) best = { id: r.pieceId, d };
  }
  return best?.id ?? null;
}

/** The visible symbol rows under `root`, with their boxes. */
export function rowBoxes(root: ParentNode): RowBox[] {
  const out: RowBox[] = [];
  for (const el of root.querySelectorAll<HTMLElement>('[data-syms]')) {
    if (el.style.visibility === 'hidden') continue;
    const b = el.getBoundingClientRect();
    if (b.width < 1 || b.height < 1) continue;
    out.push({ pieceId: el.dataset.syms ?? '', left: b.left, top: b.top, right: b.right, bottom: b.bottom });
  }
  return out;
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
