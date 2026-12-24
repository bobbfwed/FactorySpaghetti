// Tutorial mode on the game screen: the tip card (what to do and why), the "suggested" marks on the
// table and in the interface (the next thing to tap for the suggested move), and the top-right
// button that turns the mode on and off. The advice comes from src/advice (the Smart Bot's move
// for this seat, explained from facts); nothing here decides what is legal: marks only land on
// what the play controller already offers. A line of belts is also drawn on the table (tutorRoute).

import './tutor.css';
import type { PlayGesture } from '../../play';
import { advise, deciding, hasMarks, othersDeciding, marksFor, type Advice, type Marks } from '../../advice';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import type { RouteSegment, Target } from '../../table/types';
import { introPending } from '../../session/room';
import { h } from '../dom';
import { icon } from '../icons';
import { setTutorCardFolded, setTutorMode, tutorCardFolded, tutorMode } from '../tutorPref';
import type { Ctx } from './context';
import { activePlayer, seatName } from './context';
import { freeSpot, markBoxes, panelBoxes, placeSpot, type Box } from './placePreview';
import { busyAtRoundEnd, cardDealFacts, namesOf, roundEndFacts } from '../../play/roundEnd';
import { hurriedBetweenRounds } from './aboutCard';

export interface TutorNow {
  /** Tutorial mode is on and this device has a seat in a running game. */
  readonly on: boolean;
  /** The suggestion for this device's seat, or null (no decision now, or none could be worked out). */
  readonly advice: Advice | null;
  /** Where the suggestion is marked now (null without a suggestion). */
  readonly marks: Marks | null;
  /** Whom the game waits for when there is no suggestion. */
  readonly waitingFor: string | null;
}

const OFF: TutorNow = { on: false, advice: null, marks: null, waitingFor: null };

let memo: { game: GameState; me: number; names: string; view: unknown; gesture: unknown; out: TutorNow } | null = null;

const isBeltMove = (a: Action): boolean => a.type === 'PLACE_BELT' || a.type === 'BUY_BELT';

/**
 * The tutor's state for this redraw. Advice is worked out once per game state (advise memoises on
 * the state object), marks once per change of the view or gesture; never per frame.
 * `layingBelts`: the play controller is still sending belt moves the player chose (a route): the
 * belt tip shown when they chose it stays, unmarked, and no new one is worked out until they are
 * all on the board (no tip for each belt on the way).
 */
export function tutorNow(ctx: Ctx, gesture: Readonly<PlayGesture>, layingBelts = false): TutorNow {
  seenGesture = gesture;
  if (!tutorMode() || ctx.me === null || ctx.game.gameOver) return OFF;
  const me = ctx.me as PlayerId;
  const seat = ctx.room.seats[me];
  // A bot plays this seat (autoplay, or the host's stand-in): nothing to suggest to anyone.
  if (ctx.ctrl.state.autoplay || seat?.autopilot) return OFF;
  if (layingBelts) {
    const held = memo && memo.me === me && memo.out.advice && isBeltMove(memo.out.advice.action) ? memo.out : null;
    return held ? { ...held, marks: null } : { on: true, advice: null, marks: null, waitingFor: null };
  }
  // While the picture catches up with the newest state, or the game waits for the introduction
  // (nobody may move yet), the tip waits.
  if (ctx.busy || introPending(ctx.room)) return { on: true, advice: null, marks: null, waitingFor: null };
  // Between the rounds while my own time runs (free Overstock pieces, a discard): no tip over the board.
  if (hurriedBetweenRounds(ctx)) return { on: true, advice: null, marks: null, waitingFor: null };
  const names = ctx.room.seats.map((s, i) => seatName(ctx.room, i) || s.name);
  const key = names.join('\u0001');
  if (memo && memo.game === ctx.game && memo.me === me && memo.names === key && memo.view === ctx.view && memo.gesture === gesture) return memo.out;
  const who = deciding(ctx.game, [me]);
  const advice = who === null ? null : advise(ctx.game, who, { names });
  const marks = advice ? marksFor(advice.action, gesture, ctx.view, advice.line) : null;
  const active = activePlayer(ctx.game);
  // A round end taken together (#61): while I take my steps nobody is waited for; once I have
  // finished, everyone still busy.
  const f = roundEndFacts(ctx.game, me);
  const busyOthers = f ? f.busy.filter(p => p !== me) : [];
  // Between the rounds (#63): the players choosing a discard, else the one placing free Overstock pieces.
  const deal = cardDealFacts(ctx.game);
  const dealOthers = deal ? (deal.discarding.length > 0 ? deal.discarding : deal.placing !== null ? [deal.placing] : []).filter(p => p !== me) : [];
  const waitingFor = advice ? null
    : deal ? (dealOthers.length === 0 ? null : namesOf(dealOthers, p => seatName(ctx.room, p)))
    : f ? (busyAtRoundEnd(ctx.game, me) || busyOthers.length === 0 ? null : namesOf(busyOthers, p => seatName(ctx.room, p)))
      // On my own turn: the players whose activated building waits for their answer (no tip until then).
      : active === me ? namesOf(othersDeciding(ctx.game, me), p => seatName(ctx.room, p)) || null
        : active === null ? null : seatName(ctx.room, active);
  const out: TutorNow = { on: true, advice, marks, waitingFor };
  memo = { game: ctx.game, me, names: key, view: ctx.view, gesture, out };
  return out;
}

// ── The card ──────────────────────────────────────────────────────────────────

/**
 * Phone: the Tip card starts folded for every new tip (the badge, the headline and a "Why" button),
 * so it never hides what it marks. Unfolded by the player, it stays open for that tip and that step
 * of their move only: it folds again when they tap the board, take a step (the play controller's
 * gesture changes) or a new tip comes. Nothing is remembered between tips. The desktop card keeps
 * the player's own choice (tutorPref).
 */
export class PhoneFold {
  private open: { key: string; gesture: unknown } | null = null;
  /** Whether the tip `key` is folded now, in step `gesture` of the player's move. */
  folded(key: string, gesture: unknown): boolean {
    if (this.open && (this.open.key !== key || this.open.gesture !== gesture)) this.open = null;
    return this.open === null;
  }
  unfold(key: string, gesture: unknown): void { this.open = { key, gesture }; }
  fold(): void { this.open = null; }
}

const phoneFold = new PhoneFold();
/** The step of the player's move at the last redraw (tutorNow), for the phone card's fold. */
let seenGesture: unknown = null;

/** What makes a tip a new one: its headline and its move. */
export const tipKey = (a: Advice): string => `${a.headline}\u0001${JSON.stringify(a.action)}`;

/** The player tapped the board: an unfolded Tip card on a phone folds again. */
export function foldPhoneTip(): void { phoneFold.fold(); }

const BULB = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.8a6.6 6.6 0 0 0-3.9 11.9c.7.5 1.1 1.3 1.1 2.1v.7h5.6v-.7c0-.8.4-1.6 1.1-2.1A6.6 6.6 0 0 0 12 2.8z" fill="currentColor"/><path d="M9.4 19.3h5.2M10.2 21.3h3.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const BULB_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.6a5.8 5.8 0 0 0-3.4 10.5c.9.6 1.4 1.6 1.4 2.6v.2h4v-.2c0-1 .5-2 1.4-2.6A5.8 5.8 0 0 0 12 3.6z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M9.4 19.3h5.2M10.2 21.3h3.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

function bulb(on = true): HTMLElement {
  const el = h('i', { class: 'ic tip-ic' });
  el.innerHTML = on ? BULB : BULB_OFF; // constant markup of this file
  return el;
}

/** The tutorial mode bulb, as the button at the top right of the game shows it (the introduction's last picture). */
export const tutorBulb = (): HTMLElement => bulb(true);

/** The tip card: the suggestion with its reasons, or a quiet line while others play. */
export function tutorCard(ctx: Ctx, t: TutorNow): HTMLElement | null {
  if (!t.on) return null;
  const a = t.advice;
  if (!a) {
    if (!t.waitingFor) return null;
    return h('div', { class: 'tg-tutor tray quiet', attrs: { role: 'status', 'data-tutor-card': 'waiting' } },
      bulb(), h('span', { class: 'tx', text: `Tutorial mode: waiting for ${t.waitingFor}.` }));
  }
  const phone = ctx.phone;
  const key = tipKey(a);
  const gesture = seenGesture;
  const folded = phone ? phoneFold.folded(key, gesture) : tutorCardFolded();
  // Phone, folded: a labelled "Why" button (the reasons are behind it); otherwise the round chevron.
  const label = folded ? (phone ? 'Show why: the reasons for this tip' : 'Show the whole tip') : phone ? 'Fold the tip' : 'Fold the tip to one line';
  const fold = h('button', {
    class: `${phone && folded ? 'tg-tutorwhy' : 'round small'} tg-tutorfold`,
    title: label,
    attrs: { 'aria-expanded': String(!folded), 'aria-label': label, 'data-tutor-fold': '1' },
    onclick: () => {
      if (phone) { if (folded) phoneFold.unfold(key, gesture); else phoneFold.fold(); } else setTutorCardFolded(!folded);
      ctx.redraw();
    },
  }, phone && folded ? h('span', { class: 'lb', text: 'Why' }) : null, icon('chevron', undefined, `ic chev${folded ? '' : ' up'}`));
  const next = t.marks && !t.marks.offPath && hasMarks(t.marks) ? t.marks.next : t.marks?.offPath ? t.marks.next : null;
  return h('section', {
    class: `tg-tutor tray${folded ? ' folded' : ''}${phone && folded ? ' compact' : ''}`,
    attrs: { role: 'region', 'aria-label': 'Tutorial mode tip', 'aria-live': 'polite', 'data-tutor-card': 'tip' },
  },
  h('div', { class: 'hd' },
    h('span', { class: 'tip-badge' }, bulb(), h('span', { text: 'Tip' })),
    h('b', { class: 'headline', text: a.headline }),
    fold),
  folded ? null : [
    h('ul', { class: 'why' }, a.reasons.map(r => h('li', { text: r }))),
    a.plan ? h('p', { class: 'plan' }, h('b', { text: 'Plan ahead: ' }), a.plan) : null,
    next ? h('p', { class: `next${t.marks?.offPath ? ' off' : ''}`, text: next }) : null,
  ]);
}

/**
 * Desktop: the Tip card goes to the free spot nearest the bottom-right corner, clear of every other
 * panel and button (the edge tabs, the side panel when it is open, the bank, the turn bar, your area,
 * the bonus cards, the player chips and their labels, the camera buttons) and, where it can, of the
 * lit spaces and the marked spot. The same search as the piece/dice panel (placePreview.ts), which is
 * placed after the card and keeps clear of it, so the two never take the same spot. On a phone the
 * card keeps its place above the bottom sheet (tutor.css).
 */
export function placeTutorCard(hud: HTMLElement, phone: boolean, lit: readonly Box[] = []): void {
  const el = hud.querySelector<HTMLElement>('.tg-tutor');
  if (!el || phone) return;
  const hr = hud.getBoundingClientRect();
  const area: Box = { left: hr.left + 16, top: hr.top + 16, right: hr.right - 16, bottom: hr.bottom - 16 };
  const place = hud.querySelector('.tg-place');
  const panels = panelBoxes(hud, el, place ? [place] : []);
  const rings = markBoxes(hud);
  const size = (w: number, mh: number): { w: number; h: number } => {
    el.style.width = w ? `${w}px` : '';
    el.style.maxHeight = mh ? `${mh}px` : '';
    return { w: el.offsetWidth, h: el.offsetHeight };
  };
  // The marked spot (ring and label) is kept clear like a panel whenever there is room for that.
  let spot = tutorCardSpot(size, area, [...panels, ...rings], lit);
  if (!spot.fits) spot = tutorCardSpot(size, area, panels, [...lit, ...rings]);
  size(spot.w, spot.mh);
  el.style.transform = `translate(${Math.round(spot.x - hr.left)}px, ${Math.round(spot.y - hr.top)}px)`;
}

/** The Tip card's sizes to try, in order: [width, max height] in px (0: as the stylesheet says). */
export const TUTOR_CARD_SIZES: readonly (readonly [number, number])[] = [[0, 0], [280, 0], [240, 0], [240, 150]];

/**
 * Where the Tip card goes and at which size: the first size of TUTOR_CARD_SIZES with a free spot
 * (clear of every panel), at the spot nearest the bottom-right corner (keeping clear of the lit
 * spaces where that is not much further); with no room at any size, the smallest size in the corner.
 * `size` sets a size on the card and says how big it then is.
 */
export function tutorCardSpot(
  size: (w: number, mh: number) => { w: number; h: number }, area: Box, panels: readonly Box[], lit: readonly Box[],
): { x: number; y: number; w: number; mh: number; fits: boolean } {
  for (const [w, mh] of TUTOR_CARD_SIZES) {
    const s = size(w, mh);
    if (freeSpot(s.w, s.h, area, panels)) return { ...placeSpot(s.w, s.h, area, panels, lit), w, mh, fits: true };
  }
  const [w, mh] = TUTOR_CARD_SIZES[TUTOR_CARD_SIZES.length - 1]!;
  const s = size(w, mh);
  return { ...placeSpot(s.w, s.h, area, panels, []), w, mh, fits: false };
}

/** Markers on the table things to tap (placed by the screen's anchor code, like the roll markers). */
export function tutorMarkers(t: TutorNow): HTMLElement[] {
  const m = t.marks;
  if (!m || m.offPath) return [];
  return m.targets.map((target: Target) => h('div', {
    class: `tg-tipmark k-${target.kind}`,
    attrs: { 'data-anchor': JSON.stringify(target), 'data-place': 'center', 'aria-hidden': 'true' },
  }, h('span', { class: 'ring' }), h('span', { class: 'lbl' }, bulb(), 'Tip'),
  // Shown instead when the marked thing is off the screen: an arrow at the edge pointing to it.
  h('span', { class: 'edge', hidden: true }, h('span', { class: 'arr' }), h('span', { class: 'elbl' }, bulb(), 'Drag the table'))));
}

/**
 * The suggested line of belts, to draw on the table as an outline in the tip's colour (Table.setTipLine),
 * so the player sees where it will run and never takes it for laid belts. Null without a line, or
 * while the player is in the middle of another move.
 */
export function tutorRoute(t: TutorNow | null): RouteSegment[] | null {
  const line = t?.advice?.line;
  if (!line || !t.marks || t.marks.offPath) return null;
  return line.belts.map(b => ({ pieceId: b.pieceId, from: b.from, to: b.to, tier: b.tier }));
}

// ── The phone's folded card: clear of what it marks ───────────────────────────

/** Where the phone's folded Tip card stands: at the top or the bottom of the free board area. */
export interface PhoneTipSpot { readonly side: 'top' | 'bottom'; readonly left: number; readonly top: number; readonly width: number }

/** The folded card keeps this far from the panels round it (px). */
const PHONE_TIP_GAP = 8;
/** A mark this close to the middle of the board area leaves the card on the side it is on (no flip back and forth while the board is dragged; px). */
const PHONE_TIP_HYSTERESIS = 24;

const overlaps = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * Where the folded Tip card of height `h` goes on a phone (all boxes in the same coordinates).
 * `area`: the board's room (the screen less the bottom bar or side panel). `bands`: panels across
 * the top or bottom of it (the turn order row, the roll line, a floating question card, a list of
 * choices, a docked confirm bar): the card keeps below those in the upper half and above those in
 * the lower half. `columns`: panels at a side (the camera buttons, the side panel when sideways): the
 * card is narrowed beside each that reaches its height. `marks`: what the tip marks (its rings and
 * labels on the table, its marked buttons), the first deciding: in the lower half of the room the
 * card goes to the top, otherwise to the bottom (with no mark, where it was, else the bottom). A
 * side where the card would cover a mark gives way to the other side when that one covers none.
 */
export function phoneTipSpot(
  area: Box, h: number, bands: readonly Box[], columns: readonly Box[], marks: readonly Box[], prev: 'top' | 'bottom' | null = null,
): PhoneTipSpot {
  const mid0 = (area.top + area.bottom) / 2;
  let top = area.top, bottom = area.bottom;
  for (const b of bands) {
    if (b.right <= area.left || b.left >= area.right || b.bottom <= area.top || b.top >= area.bottom) continue;
    if ((b.top + b.bottom) / 2 < mid0) top = Math.max(top, b.bottom + PHONE_TIP_GAP);
    else bottom = Math.min(bottom, b.top - PHONE_TIP_GAP);
  }
  const midX = (area.left + area.right) / 2, midY = (top + bottom) / 2;
  const at = (side: 'top' | 'bottom'): PhoneTipSpot => {
    const y = side === 'top' ? top : Math.max(top, bottom - h);
    let left = area.left, right = area.right;
    for (const c of columns) {
      if (c.bottom <= y || c.top >= y + h) continue;
      if ((c.left + c.right) / 2 >= midX) right = Math.min(right, c.left - PHONE_TIP_GAP);
      else left = Math.max(left, c.right + PHONE_TIP_GAP);
    }
    return { side, left, top: y, width: Math.max(0, right - left) };
  };
  const box = (s: PhoneTipSpot): Box => ({ left: s.left, top: s.top, right: s.left + s.width, bottom: s.top + h });
  const first = marks[0];
  let side: 'top' | 'bottom';
  if (!first) side = prev ?? 'bottom';
  else {
    const y = (first.top + first.bottom) / 2;
    side = prev && Math.abs(y - midY) < PHONE_TIP_HYSTERESIS ? prev : y > midY ? 'top' : 'bottom';
  }
  const want = at(side);
  if (!marks.some(m => overlaps(box(want), m))) return want;
  const other = at(side === 'top' ? 'bottom' : 'top');
  return marks.some(m => overlaps(box(other), m)) ? want : other;
}

/** The side the phone's folded card took last (for the hysteresis). */
let phoneTipSide: 'top' | 'bottom' | null = null;

/**
 * Phone: put the folded Tip card where phoneTipSpot says (the stylesheet's place is for the unfolded
 * card, which may cover the board, and for the quiet line). Reads the boxes on the screen; writes
 * the card's place only when it changed. Called after every redraw and every table frame.
 */
function placePhoneTip(hud: HTMLElement): void {
  const el = hud.querySelector<HTMLElement>('.tg-tutor');
  if (!el) return;
  const placed = el.dataset.at !== undefined;
  const compact = el.classList.contains('compact');
  // Unfolded, the card may cover the board: from the stylesheet's place above the bar, or, when the
  // folded card stood at the top (the mark is low), from the same place at the top, so it covers
  // the mark only when it has to.
  const openAtTop = !compact && !el.classList.contains('quiet') && phoneTipSide === 'top';
  if ((!compact && !openAtTop) || el.offsetParent === null) {
    if (placed) { el.style.left = ''; el.style.top = ''; el.style.right = ''; el.style.bottom = ''; el.style.width = ''; delete el.dataset.at; }
    if (el.classList.contains('quiet')) phoneTipSide = null;
    return;
  }
  const hr = hud.getBoundingClientRect();
  const rel = (r: DOMRect): Box => ({ left: r.left - hr.left, top: r.top - hr.top, right: r.right - hr.left, bottom: r.bottom - hr.top });
  const boxes = (sel: string): Box[] => [...hud.querySelectorAll<HTMLElement>(sel)]
    .filter(e => !el.contains(e)).map(e => e.getBoundingClientRect()).filter(r => r.width > 1 && r.height > 1).map(rel);
  const landscape = !!hud.closest('.tg.landscape');
  const bottomH = parseFloat(getComputedStyle(hud).getPropertyValue('--bottom-h')) || 0;
  const area: Box = { left: PHONE_TIP_GAP, top: PHONE_TIP_GAP, right: hr.width - PHONE_TIP_GAP, bottom: landscape ? hr.height - PHONE_TIP_GAP : hr.height - bottomH - 10 };
  const bands = boxes('.tg-toprow, .tg-queue.phone, .tg-roll, .tg-ask, .tg-choices, .tg-confirm.docked, .tg-notes');
  const columns = boxes(landscape ? '.tg-cam, .tg-sheet' : '.tg-cam');
  if (openAtTop) {
    const top = Math.round(phoneTipSpot(area, 0, bands, [], [], 'top').top);
    if (el.dataset.at === `open:${top}`) return;
    el.style.top = `${top}px`; el.style.bottom = 'auto';
    el.dataset.at = `open:${top}`;
    return;
  }
  // The marks: rings and labels on the table that are in view, then the marked buttons.
  const marks: Box[] = [];
  for (const m of hud.querySelectorAll<HTMLElement>('.tg-tipmark')) {
    if (m.style.visibility === 'hidden') continue;
    const parts = [...m.querySelectorAll<HTMLElement>(':scope > .ring, :scope > .lbl')].map(e => e.getBoundingClientRect()).filter(r => r.width > 0).map(rel);
    if (parts.length) marks.push({ left: Math.min(...parts.map(p => p.left)), top: Math.min(...parts.map(p => p.top)), right: Math.max(...parts.map(p => p.right)), bottom: Math.max(...parts.map(p => p.bottom)) });
  }
  marks.push(...boxes('.tutor-pick'));
  // The card's height at its narrowest (beside every column; its headline wraps to two lines at
  // most), measured once per width and card (a redraw puts a new card in, a table frame does not).
  const narrow = Math.max(160, Math.round(columns.reduce((w, c) => Math.min(w, c.left - PHONE_TIP_GAP - area.left), area.right - area.left)));
  let h = Number(el.dataset.h);
  if (el.dataset.hw !== String(narrow) || !Number.isFinite(h) || h <= 0) {
    el.style.width = `${narrow}px`; el.style.right = 'auto'; el.style.left = `${area.left}px`;
    h = el.offsetHeight;
    el.dataset.hw = String(narrow); el.dataset.h = String(h);
    delete el.dataset.at;
  }
  const spot = phoneTipSpot(area, h, bands, columns, marks, phoneTipSide);
  phoneTipSide = spot.side;
  const at = `${Math.round(spot.left)},${Math.round(spot.top)},${Math.round(spot.width)}`;
  if (el.dataset.at === at) return;
  el.style.left = `${Math.round(spot.left)}px`;
  el.style.top = `${Math.round(spot.top)}px`;
  el.style.right = 'auto';
  el.style.bottom = 'auto';
  el.style.width = `${Math.round(spot.width)}px`;
  el.dataset.at = at;
  el.dataset.side = spot.side;
}

/** Offset of the "Tip" label above a mark's centre (tutor.css: top -54 px, -42 px for small rings). */
export const TIP_LABEL_ABOVE = { ring: 54, small: 42 } as const;

/** The "Tip" label above a mark at height `y` would reach above `topLimit` (the table area's top): put it below. */
export function tipLabelFlips(y: number, small: boolean, topLimit: number): boolean {
  return y - (small ? TIP_LABEL_ABOVE.small : TIP_LABEL_ABOVE.ring) < topLimit + 4;
}

/**
 * After the screen has placed its anchored markers (every frame the camera moves): a marker whose
 * table spot lies outside the visible table shows an arrow at the edge of the table area instead,
 * pointing to it, so the player can drag the table there.
 */
export function placeTipEdges(hud: HTMLElement): void {
  // The phone's folded Tip card moves clear of what it marks (here: after the marks have moved).
  if (hud.classList.contains('phone')) placePhoneTip(hud);
  const marks = hud.querySelectorAll<HTMLElement>('.tg-tipmark');
  if (marks.length === 0) return;
  const hr = hud.getBoundingClientRect();
  const bottomH = parseFloat(getComputedStyle(hud).getPropertyValue('--bottom-h')) || 0;
  const minX = 80, maxX = hr.width - 80, minY = 120, maxY = Math.max(minY + 40, hr.height - bottomH - 40);
  // The top of the table area: below the players at the top and, on a phone, the turn order strip.
  let topLimit = 0;
  for (const el of hud.querySelectorAll<HTMLElement>('.tg-toprow, .tg-queue.phone, .tg-seats')) {
    const r = el.getBoundingClientRect();
    if (r.height > 0) topLimit = Math.max(topLimit, r.bottom - hr.top);
  }
  for (const m of marks) {
    const edge = m.querySelector<HTMLElement>(':scope > .edge');
    if (!edge) continue;
    const t = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(m.style.transform);
    // The "Tip" label goes below the ring when there is no room for it above (inside the table area).
    if (t) m.classList.toggle('flip', tipLabelFlips(Number(t[2]), m.classList.contains('k-point') || m.classList.contains('k-buffer') || m.classList.contains('k-mineSlot'), topLimit));
    // A marked connection point out of view has the board's own edge hint, which slides the board
    // there when tapped (edgeHints.ts; while belt points are chosen it is the only one shown).
    if (m.style.visibility !== 'hidden' || !t || m.classList.contains('k-point')) { edge.hidden = true; continue; }
    const x = Number(t[1]), y = Number(t[2]);
    const cx = Math.min(maxX, Math.max(minX, x)), cy = Math.min(maxY, Math.max(minY, y));
    edge.hidden = false;
    edge.style.transform = `translate(${Math.round(cx - x)}px, ${Math.round(cy - y)}px)`;
    const arr = edge.querySelector<HTMLElement>('.arr');
    if (arr) arr.style.transform = `rotate(${Math.round((Math.atan2(y - cy, x - cx) * 180) / Math.PI)}deg)`;
  }
}

const q = (v: string): string => `"${v.replace(/["\\]/g, '\\$&')}"`;

/** CSS selectors of the interface controls the marks point at. */
export function markSelectors(m: Marks): string[] {
  const out: string[] = [];
  for (const id of m.items) {
    out.push(`[data-item=${q(id)}]`);
    if (id.startsWith('card:')) { const c = id.slice(5); out.push(`[data-card=${q(c)}]`, `[data-play=${q(c)}]`); }
  }
  for (const n of m.modules) out.push(`[data-module=${q(String(n))}]`);
  if (m.primary) out.push('[data-primary="1"]');
  if (m.confirm) out.push('[data-confirm="ok"]', '[data-primary="confirm"]');
  if (m.rotate) out.push('[data-confirm="rotate"]');
  return out;
}

/**
 * Put the "suggested" mark on the interface controls (after each redraw: the redraw rebuilds the
 * classes). On a phone, a control inside the folded-down sheet is reached through the sheet: its
 * handle (or "Tray & bank") is marked instead.
 */
export function applyTutorMarks(root: HTMLElement, t: TutorNow, phone: boolean): void {
  for (const el of root.querySelectorAll('.tutor-pick')) el.classList.remove('tutor-pick', 'tutor-rel');
  const m = t.marks;
  if (!m || m.offPath) return;
  const sels = markSelectors(m);
  if (sels.length === 0) return;
  const els = [...root.querySelectorAll<HTMLElement>(sels.join(', '))];
  let shown = false;
  for (const el of els) {
    el.classList.add('tutor-pick');
    if (getComputedStyle(el).position === 'static') el.classList.add('tutor-rel');
    if (el.getClientRects().length > 0) shown = true;
  }
  if (!shown && phone) {
    const way = root.querySelector<HTMLElement>('[data-quicktray]') ?? root.querySelector<HTMLElement>('[data-grab]');
    if (way) { way.classList.add('tutor-pick'); if (getComputedStyle(way).position === 'static') way.classList.add('tutor-rel'); }
  }
}

// ── The top-right button ──────────────────────────────────────────────────────

/** Turns tutorial mode on and off at any time; shows whether it is on (icon, gold ring, pressed state). */
export function tutorButton(ctx: Ctx): HTMLElement {
  const on = tutorMode();
  return h('button', {
    class: `round tg-tutorbtn${on ? ' on' : ''}`,
    title: on ? 'Tutorial mode is on: tap to turn it off' : 'Tutorial mode is off: tap to turn it on',
    attrs: { 'aria-label': 'Tutorial mode', 'aria-pressed': String(on), 'data-tutor': '1' },
    onclick: () => { setTutorMode(!tutorMode()); ctx.redraw(); },
  }, bulb(on));
}
