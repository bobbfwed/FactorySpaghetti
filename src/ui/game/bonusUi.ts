// The Bonus Tesseracts on the game screen: the card-shaped labels under each player's chip (and in
// your own area), the pip row as a button that opens them, the desktop strip with the three bonus
// cards, and the pop-over with the details: what earns the bonus, who holds it and where every
// player stands. Everything is read from the engine state through bonusInfo.ts.

import './tesseracts.css';
import { bonusesEnabled } from '../../engine/config';
import type { GameState } from '../../engine/state';
import { h } from '../dom';
import { icon } from '../icons';
import type { Ctx } from './context';
import { seatHex, seatName } from './context';
import type { BonusKey, Standing } from './bonusInfo';
import {
  BONUS_KEYS, BONUS_LETTER, BONUS_MEASURE, BONUS_NAME, bonusEarns, bonusHolder, bonusStandings, bonusThreshold,
  bonusUsed, heldBonuses, notUsedWords, tallyLabel, tessTally,
} from './bonusInfo';
import { tallyPips } from './pieces';

/** The control that opened the details, to give focus back when they close. */
let opener: HTMLElement | null = null;

function who(ctx: Ctx, seat: number | null): string {
  if (seat === null) return 'nobody yet';
  return seat === ctx.me ? 'you' : seatName(ctx.room, seat);
}

/** Open the details of these bonuses (one pop-over at a time: the others close). */
export function openBonus(ctx: Ctx, keys: readonly BonusKey[], from?: EventTarget | null): void {
  const same = ctx.ui.bonus !== null && ctx.ui.bonus.join() === keys.join();
  ctx.ui.bonus = same ? null : [...keys];
  ctx.ui.seat = null;
  ctx.ui.menuOpen = false;
  ctx.ui.card = null;
  opener = from && typeof (from as HTMLElement).focus === 'function' ? from as HTMLElement : null;
  ctx.redraw();
  if (!same && typeof requestAnimationFrame === 'function') {
    // After the redraw has put the pop-over on screen: focus its close button.
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>('.tg-bonuspop .x')?.focus()));
  }
}

/** The details were closed (close button, Escape, a tap on the table): focus goes back where it came from. */
export function bonusClosed(): void {
  const el = opener;
  opener = null;
  if (el?.isConnected) el.focus();
}

/**
 * The card-shaped labels of the bonuses a player holds: the full name, or only the first letter
 * where the chips are crowded (`letter`). Each one opens the details. `hang` puts them under a chip
 * or plate (they overlay the table edge; on a phone the things below the chips move down to leave
 * them a band, tesseracts.css), `inline` lays them out in a panel.
 */
export function bonusLabels(ctx: Ctx, seat: number, opts: { letter?: boolean; place: 'hang' | 'inline' }): HTMLElement | null {
  const held = heldBonuses(ctx.game, seat);
  if (held.length === 0) return null;
  const name = seat === ctx.me ? 'You' : seatName(ctx.room, seat);
  return h('div', { class: `tg-blabels ${opts.place}${opts.letter ? ' letter' : ''}`, attrs: { role: 'group', 'aria-label': `${name}: Bonus Tesseracts` } },
    held.map(k => h('button', {
      class: `tg-blabel${ctx.ui.bonus?.includes(k) ? ' on' : ''}`,
      title: `${BONUS_NAME[k]}: a Bonus Tesseract`,
      attrs: {
        'data-bonus-label': k, 'data-seat-of': String(seat),
        'aria-label': `${BONUS_NAME[k]}, a Bonus Tesseract held by ${seat === ctx.me ? 'you' : name}. Show details`,
        'aria-expanded': String(!!ctx.ui.bonus?.includes(k)),
      },
      onclick: (e) => { e.stopPropagation(); openBonus(ctx, [k], e.currentTarget); },
    // Both the name and the letter are drawn; the layout shows one (tesseracts.css).
    }, h('span', { class: 'cd', attrs: { 'aria-hidden': 'true' } }), h('span', { class: 'nm', text: BONUS_NAME[k] }), h('span', { class: 'lt', text: BONUS_LETTER[k] }))));
}

/**
 * A player's pip row where it is not inside another button (your area, the player details): with
 * Bonus Tesseracts it is a button (at least 44 px tall) that opens them; without, just the row.
 */
export function tallyRow(ctx: Ctx, seat: number, label = 'Tesseracts'): HTMLElement {
  const t = tessTally(ctx.game, seat);
  const row = tallyPips(t, label);
  if (t.bonuses.length === 0) return row;
  return h('button', {
    class: 'tg-pipbtn', title: 'Show the Bonus Tesseracts',
    attrs: { 'aria-label': `${tallyLabel(t, label)}. Show the Bonus Tesseracts`, 'data-pips-of': String(seat) },
    onclick: (e) => openBonus(ctx, t.bonuses, e.currentTarget),
  }, row);
}

/** Desktop: the three Bonus Tesseract cards, always on screen, each with its holder. */
export function bonusStrip(ctx: Ctx): HTMLElement | null {
  if (ctx.phone || !bonusesEnabled) return null;
  return h('div', { class: 'tg-bstrip', attrs: { role: 'group', 'aria-label': 'Bonus Tesseracts' } }, BONUS_KEYS.map((k) => {
    const used = bonusUsed(ctx.game, k);
    const holder = bonusHolder(ctx.game, k);
    const open = !!ctx.ui.bonus?.includes(k);
    // A bonus not used in this game (Belt Weaver with 5 or 6 players) keeps its place in the strip, greyed.
    const holderText = !used ? 'not used' : holder === null ? 'none' : holder === ctx.me ? 'You' : seatName(ctx.room, holder);
    const state = !used ? notUsedWords(k).toLowerCase() : holder === null ? 'not held yet' : `held by ${who(ctx, holder)}`;
    return h('button', {
      class: `tg-bscard${holder === null ? ' free' : ''}${used ? '' : ' unused'}${open ? ' on' : ''}`,
      style: holder === null ? '' : `--seat:${seatHex(ctx.room, holder)}`,
      title: `${BONUS_NAME[k]}: ${state}`,
      attrs: {
        'data-bonus-card': k, 'aria-expanded': String(open),
        'aria-label': `${BONUS_NAME[k]}, a Bonus Tesseract: ${state}. Show details`,
      },
      onclick: (e) => openBonus(ctx, [k], e.currentTarget),
    },
    h('span', { class: 'nm', text: BONUS_NAME[k] }),
    h('span', { class: 'lt', text: BONUS_LETTER[k] }),
    h('span', { class: 'who' }, holder === null ? null : h('span', { class: 'sw' }), h('span', { class: 'wn', text: holderText })));
  }));
}

/** Standings are worked out once per displayed state (the belt chain search is not free). */
const standingsCache = new WeakMap<GameState, Map<BonusKey, Standing[]>>();
function standings(g: GameState, k: BonusKey): Standing[] {
  let m = standingsCache.get(g);
  if (!m) { m = new Map(); standingsCache.set(g, m); }
  let s = m.get(k);
  if (!s) { s = bonusStandings(g, k); m.set(k, s); }
  return s;
}

function section(ctx: Ctx, k: BonusKey): HTMLElement {
  const holder = bonusHolder(ctx.game, k);
  const m = BONUS_MEASURE[k];
  const need = bonusThreshold(k);
  const card = h('div', { class: 'tg-bpcard' },
    h('span', { class: 'top', text: 'BONUS TESSERACT' }),
    h('span', { class: 'band' }, icon('pipOn', undefined, 'tg-pip on'), h('b', { text: BONUS_NAME[k] })));
  if (!bonusUsed(ctx.game, k)) {
    return h('section', { class: 'tg-bpsec unused', attrs: { 'data-bonus-sec': k } }, card,
      h('p', { class: 'held', text: `${notUsedWords(k)}: nobody can hold it in this game.` }));
  }
  return h('section', { class: 'tg-bpsec', attrs: { 'data-bonus-sec': k } },
    card,
    h('p', { class: 'earns', text: bonusEarns(k) }),
    h('p', { class: 'held', style: holder === null ? '' : `--seat:${seatHex(ctx.room, holder)}` },
      holder === null
        ? `Not held yet: the first player to reach ${need} takes it.`
        : [h('span', { class: 'sw' }), `Held by ${who(ctx, holder)}. It counts as one Tesseract toward winning, and moves the moment another player beats ${holder === ctx.me ? 'you' : 'them'}.`]),
    h('div', { class: 'tg-bstand', attrs: { role: 'table', 'aria-label': `${m.title}, by player` } },
      h('div', { class: 'cap', attrs: { role: 'row' } }, h('span', { attrs: { role: 'columnheader' }, text: m.title }), h('span', { attrs: { role: 'columnheader' }, text: `needs ${need}` })),
      standings(ctx.game, k).map(s => h('div', { class: `r${s.holds ? ' holds' : ''}`, style: `--seat:${seatHex(ctx.room, s.player)}`, attrs: { role: 'row' } },
        h('span', { class: 'p', attrs: { role: 'cell' } }, h('span', { class: 'sw' }), s.player === ctx.me ? 'You' : seatName(ctx.room, s.player),
          s.holds ? h('span', { class: 'hold', text: 'holds it' }) : null),
        h('span', { class: 'v', attrs: { role: 'cell' }, text: m.value(s.value) })))));
}

/** The details of the bonuses in ui.bonus (from a label, a pip row or the desktop strip). */
export function bonusPopover(ctx: Ctx): HTMLElement | null {
  const keys = ctx.ui.bonus;
  if (!keys || keys.length === 0) return null;
  // One panel at a time: the game menu or a player's details opened since.
  if (ctx.ui.menuOpen || ctx.ui.seat !== null || ctx.game.gameOver) { ctx.ui.bonus = null; return null; }
  const close = (): void => { ctx.ui.bonus = null; ctx.redraw(); bonusClosed(); };
  const title = keys.length === 1 ? BONUS_NAME[keys[0]!] : 'Bonus Tesseracts';
  return h('div', { class: 'tg-bonuspop tray', attrs: { role: 'dialog', 'aria-label': title } },
    h('div', { class: 'hd' }, h('b', { text: keys.length === 1 ? 'Bonus Tesseract' : `${keys.length} Bonus Tesseracts` }),
      h('button', { class: 'x round small', title: 'Close', attrs: { 'aria-label': 'Close' }, onclick: close }, icon('cross'))),
    h('div', { class: 'body' }, keys.map(k => section(ctx, k))),
    h('div', { class: 'ft' },
      h('button', {
        class: 'btn btn-dark tg-ball', attrs: { 'data-bonus-all': '1' },
        onclick: () => {
          ctx.ui.bonus = null;
          if (ctx.phone) { ctx.ui.sheetOpen = true; ctx.ui.sheetTab = 'rules'; } else ctx.ui.side = 'bonuses';
          ctx.redraw();
        },
      }, 'All Bonus Tesseracts')));
}
