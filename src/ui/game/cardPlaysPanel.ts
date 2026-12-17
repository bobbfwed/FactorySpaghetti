// The Leverage cards played: a tap on the discard pile (or "Leverage cards played" in the Rules tab)
// shows the last card played, large with its rules text, who played it and how it was used; below
// it the earlier plays of the game, newest first; a tap on one shows that card the same way. Also
// the short notice on the table when another player plays a card, and the block of the text view.
// Everything comes from the room's record of card plays (session/cardPlays.ts), built by the host.
// Looking never changes the game or what the player was doing: Close returns to exactly that.

import './cardPlays.css';
import type { CardType } from '../../engine/config';
import { PLAY_ON_DRAW_CARDS } from '../../engine/config';
import type { CardPlay } from '../../session/cardPlays';
import type { Room } from '../../session/room';
import { CARD_NAME } from '../../play/words';
import { h } from '../dom';
import { COLORS, icon } from '../icons';
import type { Ctx, UiState } from './context';
import { seatHex, seatName } from './context';
import { cardFace } from './pieces';

/** The words when the card on top of the pile has no entry in the record. */
export const NOT_RECORDED = 'How this card was used is not recorded: the game was continued from a save link or from a save of an older version.';
/** The longest notice text, in characters: about two rows of the notice on a phone. */
export const NOTICE_MAX = 130;
/** The text view lists this many plays. */
export const TEXT_VIEW_PLAYS = 5;

/** What the panel shows: a card, and its entry in the record when there is one. */
export interface Shown { card: CardType; play: CardPlay | null }

/**
 * The play to show: the one of move `seq` when it is in the record; otherwise the card on top of
 * the discard pile, with the newest entry when that entry is this card (a game continued from a
 * save link has no entry for it); with an empty pile (shuffled back into the deck), the newest
 * entry. Null when there is nothing at all.
 */
export function shownPlay(plays: readonly CardPlay[] | undefined, discard: readonly CardType[], seq: number | null): Shown | null {
  const list = plays ?? [];
  if (seq !== null) {
    const e = list.find(x => x.seq === seq);
    if (e) return { card: e.card, play: e };
  }
  const top = discard[discard.length - 1];
  const newest = list[list.length - 1];
  if (top !== undefined) return { card: top, play: newest && newest.card === top ? newest : null };
  return newest ? { card: newest.card, play: newest } : null;
}

/** Whether there is anything to show (a recorded play, or a card on the pile of the game shown). */
export function hasPlays(plays: readonly CardPlay[] | undefined, discard: readonly CardType[]): boolean {
  return (plays?.length ?? 0) > 0 || discard.length > 0;
}

/** Open the panel on the card on top of the pile (or on the play of move `seq`). */
export function openPlays(ui: UiState, seq: number | null = null): void {
  ui.plays = { seq };
}

/** A text cut to `max` characters at a word, ending in "…" when cut. */
export function shorten(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const cut = chars.slice(0, max - 1).join('');
  const at = cut.lastIndexOf(' ');
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.]+$/, '')}…`;
}

/** "Ann played Sink Hole: removed the blank tile …", for the notice on the table. */
export function noticeText(name: string, play: CardPlay): string {
  const how = play.how.replace(/\.$/, '');
  return shorten(`${name} played ${CARD_NAME[play.card]}: ${how.charAt(0).toLowerCase()}${how.slice(1)}`, NOTICE_MAX);
}

/**
 * The notice to show when the picture moves from `prev` to `next`: another player (not `me`) played
 * a card from their hand in the moves between them (a `cardPlayed` event of the newest moves, with
 * its entry in the record). Cards played as soon as they are bought keep their own notice. Only a
 * play newer than `lastSeq` (the last one announced), so each play is announced once: not again on
 * a redraw, a reconnection or a loaded save (which has no events). Null when there is none.
 */
export function playNotice(prev: Room, next: Room, me: number | null, lastSeq: number): { seq: number; seat: number; text: string } | null {
  if (next.seq === prev.seq) return null;
  const events = next.lastEvents.filter(e => e.kind === 'cardPlayed');
  if (events.length === 0) return null;
  const plays = next.cardPlays ?? [];
  for (let i = plays.length - 1; i >= 0; i--) {
    const e = plays[i]!;
    if (e.seq <= Math.max(prev.seq, lastSeq) || e.seq > next.seq) continue;
    if (e.seat === null || e.seat === me || e.discarded || PLAY_ON_DRAW_CARDS.has(e.card)) continue;
    if (!events.some(ev => ev.kind === 'cardPlayed' && ev.seat === e.seat && ev.card === e.card)) continue;
    return { seq: e.seq, seat: e.seat, text: noticeText(seatName(next, e.seat), e) };
  }
  return null;
}

function who(ctx: Ctx, seat: number | null): string {
  if (seat === null) return 'a player';
  return seat === ctx.me ? 'you' : seatName(ctx.room, seat);
}

/** The panel, or null while it is closed. */
export function cardPlaysPanel(ctx: Ctx): HTMLElement | null {
  const open = ctx.ui.plays;
  if (!open) return null;
  const close = (): void => { ctx.ui.plays = null; ctx.redraw(); };
  const plays = ctx.room.cardPlays ?? [];
  const shown = shownPlay(plays, ctx.game.cardDiscard, open.seq);
  const others = [...plays].reverse().filter(e => e !== shown?.play);
  const veil = h('div', {
    class: 'tg-veil tg-playsveil', attrs: { 'data-veil': 'plays' },
    onclick: (e) => { if (e.target === veil) close(); },
  },
  h('div', { class: 'tg-plays', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tg-plays-title', tabindex: '-1' } },
    h('div', { class: 'hd' },
      h('h2', { id: 'tg-plays-title', text: 'Leverage cards played' }),
      h('button', { class: 'x round', title: 'Close', attrs: { 'aria-label': 'Close', 'data-close': 'plays' }, onclick: close }, icon('cross'))),
    h('div', { class: 'body' },
      shown ? h('div', { class: 'shown' },
        cardFace(shown.card, { big: true }),
        h('div', { class: 'use' },
          shown.play
            ? [
              h('p', { class: 'by', style: `--seat:${seatHex(ctx.room, shown.play.seat)}` },
                h('span', { class: 'sw' }), `${shown.play.discarded ? 'Discarded' : 'Played'} by ${who(ctx, shown.play.seat)}`),
              h('p', { class: 'how', text: shown.play.how }),
            ]
            : h('p', { class: 'how muted', text: NOT_RECORDED })))
        : h('p', { class: 'muted', text: 'No Leverage card has been played yet.' }),
      others.length > 0 ? h('div', { class: 'earlier' },
        h('h3', { text: 'Earlier' }),
        h('ol', null, others.map(e => h('li', null, h('button', {
          class: 'row well', style: `--seat:${seatHex(ctx.room, e.seat)}`,
          attrs: { 'data-play-seq': String(e.seq), 'aria-label': `${CARD_NAME[e.card]}, ${e.discarded ? 'discarded' : 'played'} by ${who(ctx, e.seat)}: ${e.how}` },
          onclick: () => { ctx.ui.plays = { seq: e.seq }; ctx.redraw(); },
        },
        h('span', { class: 'sw' }),
        h('span', { class: 'tx' },
          h('span', { class: 'nm' }, h('b', { text: CARD_NAME[e.card] }), h('span', { class: 'pl', text: ` · ${who(ctx, e.seat)}` })),
          h('span', { class: 'st', text: e.how })))))))
        : null),
    h('div', { class: 'tg-btnrow' },
      h('button', { class: 'btn btn-dark btn-lg', attrs: { 'data-close': 'plays' }, onclick: close }, 'Close'))));
  return veil;
}

// Focus: moved into the panel when it opens, and back to what had it when it closes.
const focusState = new WeakMap<Element, { open: boolean; back: Element | null }>();

/** Call after each redraw of `hud`: moves the focus into the panel when it has just opened, back when it has closed. */
export function syncPlaysFocus(hud: Element): void {
  const panel = hud.querySelector<HTMLElement>('.tg-plays');
  const st = focusState.get(hud) ?? { open: false, back: null };
  if (panel && !st.open) {
    st.back = document.activeElement;
    st.open = true;
    panel.focus({ preventScroll: true });
  } else if (!panel && st.open) {
    st.open = false;
    const back = st.back;
    st.back = null;
    if (back instanceof HTMLElement && back.isConnected && back !== document.body) back.focus({ preventScroll: true });
  }
  focusState.set(hud, st);
}

/** The Rules tab's way in: a button "Leverage cards played", while there is anything to show. */
export function playsButton(ctx: Ctx): HTMLElement | null {
  if (!hasPlays(ctx.room.cardPlays, ctx.game.cardDiscard)) return null;
  return h('button', {
    class: 'btn btn-dark tg-playsbtn', attrs: { 'data-open': 'plays' },
    onclick: () => { openPlays(ctx.ui); ctx.redraw(); },
  }, icon('card'), 'Leverage cards played');
}

/** The text view's block: the last few plays (card, player, how it was used), newest first. */
export function cardPlaysBlock(room: Room): HTMLElement | null {
  const plays = (room.cardPlays ?? []).slice(-TEXT_VIEW_PLAYS).reverse();
  if (plays.length === 0) return null;
  return h('section', { class: 'tray panel cardplays' },
    h('h2', { text: 'Leverage cards played' }),
    h('ol', { class: 'log-lines' }, plays.map(e => {
      const s = e.seat === null ? undefined : room.seats[e.seat];
      return h('li', null,
        h('span', { class: 'sw', style: s ? `background:${COLORS[s.color]}` : 'background:#5d5a55' }),
        h('span', null, h('b', { text: CARD_NAME[e.card] }), ` · ${s?.name || 'A player'}: ${e.how}`));
    })));
}
