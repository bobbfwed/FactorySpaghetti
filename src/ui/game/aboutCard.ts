// Information cards on the table (the owner's item 14): a tap on a part of the board that offers
// no move right now opens a short card about it — what it is doing right now, how it works, a small
// example picture for buildings, and a link into the game guide. A building's menu has "About the
// …" as its last entry for the same card. The words come from src/play/about.ts.
//
// The card never sends a move and never changes what the player was doing; it closes with its ✕,
// Escape, a second tap on the same part, or a tap elsewhere (which may open the next card). An
// operate-or-skip decision of the player and the Control Module chooser come first: no card then;
// nor while the player lays a belt (its start, its end, or a planned route shown).
// "Don't show these again" turns the tapped cards off for this game on this page only (never
// stored): taps then give the short notice with the reason, as before; the game menu turns them
// back on, and an "About" entry still opens a card.

import './aboutCard.css';
import type { GameState, PlayerId } from '../../engine/state';
import type { PlayView } from '../../play';
import type { AboutCard, DiagramStep, GuideLink } from '../../play/about';
import { aboutFor, hasAbout } from '../../play/about';
import { targetKey } from '../../table/pick';
import type { Target } from '../../table/types';
import { h } from '../dom';
import { icon } from '../icons';
import { openGuide } from '../guide/open';
import type { Ctx, UiState } from './context';
import type { Rect } from './anchors';
import { seatHex, seatName } from './context';
import { MATERIAL_ICON } from './pieces';
import { openPlays } from './cardPlaysPanel';
import { chooserOpen } from './moduleChooser';
import { W } from '../../play/words';
import { cardDealFacts } from '../../play/roundEnd';

/** The notice the first time the cards are turned off. */
export const CARDS_OFF_NOTE = 'Information cards are off for this game. Turn them back on in the game menu (Information cards).';

/** What the card needs of the play controller: whether a tap acts, and why it does not. */
export interface AboutPlay {
  acts(target: Target): boolean;
  reason(target: Target): string | null;
  readonly view: Pick<PlayView, 'prompts'>;
  /** The player is laying a belt (PlayController.beltMode): no card opens then. */
  readonly beltMode?: boolean;
}

/** Cards opened by a tap are on for this game (on unless turned off for this very game). */
export function cardsOn(ui: Pick<UiState, 'aboutOffSeed'>, game: Pick<GameState, 'seed'> | null): boolean {
  return !game || ui.aboutOffSeed !== game.seed;
}

/** One key per card: a tap near a hole or a plain buffer of a building is about the building. */
function cardKey(game: GameState | null, t: Target): string {
  if (t.kind === 'point') return targetKey({ kind: 'piece', pieceId: t.pieceId });
  if (t.kind === 'buffer' && game) {
    const card = aboutFor(game, t, { names: () => '', me: null });
    if (card?.kind !== 'teleporter') return targetKey({ kind: 'piece', pieceId: t.pieceId });
  }
  return targetKey(t);
}

/**
 * A tap on the table, before the play controller takes it. Returns true when the tap was the
 * card's (opened or closed one, nothing else to do); false when the play controller should take
 * it as before (a lit part, an empty space, no card wanted). Never changes the play controller.
 */
export function aboutTap(play: AboutPlay, ui: UiState, game: GameState | null, hit: Target | null): boolean {
  const open = ui.about;
  // While a belt is being laid, a tap is for its connection points only: no card, whatever is
  // tapped. Cards come back once the belt is placed or cancelled.
  if (play.beltMode) { ui.about = null; return false; }
  if (!hit || !hasAbout(hit) || play.acts(hit)) { ui.about = null; return false; }
  // A second tap on the same part closes its card.
  if (open && cardKey(game, open.target) === cardKey(game, hit)) { ui.about = null; return true; }
  // The player's own operate-or-skip decision comes first; so does a player who turned cards off.
  if (play.view.prompts.length > 0 || !cardsOn(ui, game) || !game) { ui.about = null; return false; }
  if (!aboutFor(game, hit, { names: () => '', me: null })) { ui.about = null; return false; }
  ui.about = { target: hit, reason: cardReason(play.reason(hit)), asked: false };
  return true;
}

/**
 * Reasons a tap gives that the card itself makes needless ("Nothing to do there right now.",
 * "That building is not yours.", "It is not your turn." …): they stay as the short notice when
 * the cards are off, but a card shows only a reason that says something about this very part.
 */
const GENERIC_REASONS: ReadonlySet<string> = new Set([
  W.nothingHere, W.notYourTurn, W.notYourBuilding, W.notYourBelt, W.notLit, W.pileNotNow, W.stackLocked, W.stackEmpty, W.noBeltEndsHere,
]);

/** The reason for the card's first line, or null when it is one of the general ones. */
export function cardReason(reason: string | null): string | null {
  return reason && !GENERIC_REASONS.has(reason) ? reason : null;
}

/** A menu's "About the …" entry: the card, whatever the switch says (the player asked for it). */
export function askAbout(ui: UiState, target: Target): void {
  ui.about = { target, reason: null, asked: true };
}

/** "Don't show these again": the card closes and tapped cards stay off for this game. True the first time (say where to turn them on). */
export function cardsOff(ui: UiState, game: Pick<GameState, 'seed'>): boolean {
  ui.about = null;
  ui.aboutOffSeed = game.seed;
  if (ui.aboutOffTold) return false;
  ui.aboutOffTold = true;
  return true;
}

/** The game menu's switch: on or off for this game. */
export function setCardsOn(ui: UiState, game: Pick<GameState, 'seed'>, on: boolean): void {
  ui.aboutOffSeed = on ? null : game.seed;
}

/**
 * Between the rounds (#63) while my own time limit runs: placing the pieces of my free Overstock
 * Supplies (the round-end time limit) or choosing a card to discard. Nothing opens over the board
 * then on its own (no information card from a tap, no tip of the tutorial mode), so the time is
 * not lost behind a card (browser check E14).
 */
export function hurriedBetweenRounds(ctx: Pick<Ctx, 'game' | 'room' | 'me'>): boolean {
  const f = cardDealFacts(ctx.game);
  if (!f || ctx.me === null) return false;
  const placing = f.placing === ctx.me && ctx.room.roundEndDeadline !== null;
  const discarding = (ctx.room.discardDeadlines?.[ctx.me] ?? null) !== null;
  return placing || discarding;
}

/** What the card shows now, or null (none open, or hidden while a decision or the chooser is up). */
export function shownAbout(ctx: Pick<Ctx, 'ui' | 'game' | 'room' | 'me' | 'view'>): AboutCard | null {
  const a = ctx.ui.about;
  if (!a || chooserOpen(ctx.view) || (!a.asked && ctx.view.prompts.length > 0)) return null;
  // A card from a tap waits while my time runs between the rounds (one asked for from a menu shows).
  if (!a.asked && hurriedBetweenRounds(ctx)) return null;
  return aboutFor(ctx.game, a.target, { names: (id: PlayerId) => seatName(ctx.room, id), me: ctx.me as PlayerId | null, reason: a.reason });
}

function guideTarget(l: GuideLink): string {
  return l.anchor ? `${l.topic}#${l.anchor}` : l.topic;
}

/** The small example picture: rows of pieces with what flows between them. */
function diagram(rows: readonly (readonly DiagramStep[])[]): HTMLElement | null {
  if (rows.length === 0) return null;
  return h('div', { class: 'tg-about-fig', attrs: { role: 'img', 'aria-label': rows.map(r => r.map(s => s.label).join(' → ')).join('; ') } },
    rows.map(r => h('div', { class: 'row' }, r.map(s => (s.k === 'piece'
      ? h('span', { class: `pc ${s.type}${s.focus ? ' focus' : ''}`, text: s.label })
      : h('span', { class: 'fl' }, icon(s.item === 'power' ? 'power' : MATERIAL_ICON[s.item], undefined, 'ic small'), h('span', { class: 'fw', text: s.label }), h('span', { class: 'ar', text: '→' })))))));
}

/** The card, or null. `notice` shows the table's short notice (turning cards off says where they went). */
export function aboutPanel(ctx: Ctx, notice: (text: string) => void): HTMLElement | null {
  const a = ctx.ui.about;
  const card = shownAbout(ctx);
  if (!a || !card) return null;
  const close = (): void => { ctx.ui.about = null; ctx.redraw(); };
  const link = (l: GuideLink, main: boolean): HTMLElement => h('button', {
    class: `lnk${main ? ' main' : ''}`, attrs: { 'data-guide-link': guideTarget(l) },
    onclick: () => openGuide(guideTarget(l)),
  }, main ? icon('book', undefined, 'ic small') : null, h('span', { class: 'lt', text: main ? `Game guide: ${l.label}` : l.label }));
  const also = card.also === 'plays'
    ? h('button', { class: 'lnk', attrs: { 'data-open': 'plays' }, onclick: () => { ctx.ui.about = null; openPlays(ctx.ui); ctx.redraw(); } }, 'Leverage cards played')
    : card.also ? link(card.also, false) : null;
  const anchored = !ctx.phone;
  // Order: title; the one-line lead (what it does); the example picture; "Right now" and "How it
  // works" (only this part scrolls, and only when the card meets the edge of the room it has; on a
  // phone also when the card leaves room above it for the part tapped); the footer with the guide
  // link and a quiet "Don't show these again", always in view.
  const offer = !a.asked && cardsOn(ctx.ui, ctx.game);
  // On a phone the card may have room for a line or two only: why nothing can be done here now stands
  // in the lead's place then (the lead goes to "How it works"), without the picture.
  const why = ctx.phone ? a.reason : null;
  const now = why ? card.now.slice(1) : card.now;
  return h('div', {
    class: `tg-about tray ${ctx.phone ? 'phone' : 'desk'}`,
    style: card.seat !== null ? `--seat:${seatHex(ctx.room, card.seat)}` : '',
    attrs: {
      role: 'dialog', 'aria-labelledby': 'tg-about-title', tabindex: '-1', 'data-about': card.kind,
      ...(anchored ? { 'data-anchor': JSON.stringify(a.target), 'data-place': 'aside' } : {}),
    },
  },
  h('div', { class: 'hd' },
    card.seat !== null ? h('span', { class: 'sw' }) : icon('info', undefined, 'ic'),
    h('h2', { id: 'tg-about-title', text: card.seat !== null ? `${card.title} · ${card.seat === ctx.me ? 'yours' : seatName(ctx.room, card.seat)}` : card.title }),
    h('button', { class: 'x round', title: 'Close', attrs: { 'aria-label': 'Close', 'data-close': 'about' }, onclick: close }, icon('cross'))),
  // What it does, in one line, before anything else (leadLines.ts): on a phone this is all a glance reads.
  h('p', { class: 'lead', attrs: { [why ? 'data-why' : 'data-lead']: '1' }, text: why ?? card.lead }),
  why ? null : diagram(card.diagram),
  h('div', { class: 'body' },
    now.length > 0 ? h('section', { class: 'now' }, h('h3', { text: 'Right now' }), now.map(t => h('p', { text: t.replace(/^Right now: /, '') }))) : null,
    h('section', { class: 'how' }, h('h3', { text: 'How it works' }), h('p', { text: (why ? [card.lead, ...card.how] : card.how).join(' ') }))),
  // Footer: the main guide link, and with a second way on, two rows (main link; second link and the control).
  h('div', { class: `ft${also ? ' two' : ''}${card.also === 'plays' ? ' plays' : ''}` },
    h('div', { class: 'links' }, link(card.guide, true), also),
    offer
      ? h('button', {
        class: 'tg-about-off', attrs: { 'data-about-off': '1' },
        onclick: () => { if (cardsOff(ctx.ui, ctx.game)) notice(CARDS_OFF_NOTE); ctx.redraw(); },
      }, "Don't show these again")
      : null));
}

/**
 * Phone: which half of the room (`top`..`bottom`, page px) the card goes in so it does not hide the
 * part tapped (at `py`, or null when not on screen): the half without it, when the card (`h` px)
 * fits in half the room; null to leave it where it stands (just above the sheet).
 */
export function phoneCardHalf(room: { top: number; bottom: number }, h: number, py: number | null): 'top' | 'bottom' | null {
  const half = (room.bottom - room.top) / 2;
  if (py === null || h > half - 4) return null;
  return py > room.top + half ? 'top' : 'bottom';
}

/** Upright, a card taller than half the room still leaves at least this much board above it (px): its middle scrolls. */
export const ABOUT_PEEK_PX = 130;
/** Sideways, the card is at most this wide and leaves at least ABOUT_PEEK_W_PX of board beside it (px). */
export const ABOUT_SIDE_MAX_W = 400;
export const ABOUT_SIDE_MIN_W = 300;
export const ABOUT_PEEK_W_PX = 170;
/** A tapped part counts as in view when it is this far inside the board left beside the card (px; about half a tile). */
export const ABOUT_KEEP_IN_PX = 28;

/**
 * Where the phone's information card stands so the part tapped is not hidden under it (work
 * package E, point 10), and the strip of board it leaves in view (null: nothing to keep in view).
 * `room`: where the card may stand (page px); `h`: its height as drawn; `p`: the part tapped (null
 * when it is not on screen). Upright: a card that fits in half the room goes to the half without
 * the part (phoneCardHalf); a taller one stands above the bar as before, capped (`maxH`) so that
 * ABOUT_PEEK_PX of board stays above it. Sideways: a narrower card (`width`) on the side away from
 * the part (`left`), full height. `top`/`left` null: where the stylesheet puts it.
 */
export function phoneCardPlace(room: Rect, h: number, p: { x: number; y: number } | null, sideways: boolean):
  { top: number | null; left: number | null; width: number | null; maxH: number | null; strip: Rect | null } {
  const none = { top: null, left: null, width: null, maxH: null, strip: null };
  if (sideways) {
    const roomW = room.right - room.left;
    const width = Math.min(ABOUT_SIDE_MAX_W, roomW - ABOUT_PEEK_W_PX);
    if (width < ABOUT_SIDE_MIN_W || !p) return none;
    const right = p.x < (room.left + room.right) / 2;
    const left = right ? room.right - width : room.left;
    const strip = right ? { left: room.left, right: left - 8, top: room.top, bottom: room.bottom } : { left: left + width + 8, right: room.right, top: room.top, bottom: room.bottom };
    return { top: null, left, width, maxH: null, strip };
  }
  const half = phoneCardHalf(room, h, p ? p.y : null);
  if (!p) return none;
  if (half === 'top') return { ...none, top: room.top, strip: { left: room.left, right: room.right, top: room.top + h + 8, bottom: room.bottom } };
  if (half === 'bottom') return { ...none, strip: { left: room.left, right: room.right, top: room.top, bottom: room.bottom - h - 8 } };
  const maxH = Math.min(h, Math.max(160, room.bottom - room.top - ABOUT_PEEK_PX));
  return { ...none, maxH: maxH < h ? maxH : null, strip: { left: room.left, right: room.right, top: room.top, bottom: room.bottom - maxH - 8 } };
}

/**
 * Where to glide the part tapped (at `p`) so it shows in `strip`, or null when it already does:
 * its middle, at the part's own height or across, as near to where it is as the strip allows.
 */
export function aboutGlideTo(p: { x: number; y: number }, strip: Rect): { x: number; y: number } | null {
  const k = ABOUT_KEEP_IN_PX;
  if (strip.right - strip.left < 2 * k || strip.bottom - strip.top < 2 * k) return null;
  const inside = p.x >= strip.left + k && p.x <= strip.right - k && p.y >= strip.top + k && p.y <= strip.bottom - k;
  if (inside) return null;
  const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
  const ix = Math.min(2 * k, (strip.right - strip.left) / 2), iy = Math.min(2 * k, (strip.bottom - strip.top) / 2);
  return { x: clamp(p.x, strip.left + ix, strip.right - ix), y: clamp(p.y, strip.top + iy, strip.bottom - iy) };
}

// Focus: moved into the card when it opens, and back to what had it when it closes.
const focusState = new WeakMap<Element, { open: string | null; back: Element | null }>();

/** Call after each redraw of `hud`. */
export function syncAboutFocus(hud: Element): void {
  const card = hud.querySelector<HTMLElement>('.tg-about');
  const st = focusState.get(hud) ?? { open: null, back: null };
  const key = card ? `${card.dataset.about ?? ''}|${card.dataset.anchor ?? ''}|${card.querySelector('h2')?.textContent ?? ''}` : null;
  if (card && key !== st.open) {
    if (st.open === null) st.back = document.activeElement;
    st.open = key;
    card.focus({ preventScroll: true });
  } else if (!card && st.open !== null) {
    st.open = null;
    const back = st.back;
    st.back = null;
    if (back instanceof HTMLElement && back.isConnected && back !== document.body) back.focus({ preventScroll: true });
  }
  focusState.set(hud, st);
}
