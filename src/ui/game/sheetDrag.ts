// The phone's bottom bar (the sheet held upright) and its side panel (held sideways) follow the
// finger, and both can be hidden (owner, 0.2.01: "a hidden state that comes back on a swipe up or
// when the game needs an answer", in either direction, "so a player can hide the menu ... if they
// want a (mostly) full-screen view of the board").
//
// Upright the bar has three resting positions: hidden (a slim strip with the handle), at rest (as
// tall as its content) and pulled up. A press on the handle, or on the bar's header while it is at
// rest (the step line, the instruction, the materials), or on the tab row while it is pulled up,
// becomes a drag once the finger has moved a few pixels: the bar's top edge follows the finger,
// without a transition, between the strip and the pulled-up height. On release it goes one position
// the way the finger went when it moved SHEET_DRAG.snapPx or more or was flicked, and on to the next
// one when the finger had already passed halfway to it; a shorter, slow move puts it back. So from
// rest a swipe down hides it, from hidden a swipe up brings it back to rest (a long drag on to
// pulled up), and from pulled up a swipe down goes back to rest (only a much longer drag hides it).
// Held sideways the panel on the right has a handle on its left edge and two positions, shown and
// hidden; the panel follows the finger sideways in the same way. A tap that never became a drag
// keeps its meaning (the handle's own click, a tab's click).
//
// One flag (UiState.sheetHidden) holds "hidden" for both, so turning the phone keeps it. The bar
// comes back by itself when the game needs the player (barNeeds/comesBack): a step of theirs
// begins, a question for them appears, or the game ends; not when other players move, nor after
// each action inside the same step.
//
// The drag lives here, not in the interface: the listeners sit on the window and the game screen's
// root, and the drag's extent is a property of the root (--sheet-drag with the class
// sheet-dragging), so a redraw of the interface mid-drag (bots move all the time) neither ends the
// drag nor resets it. The pure parts are exported for the tests.

import './sheet.css';
import type { PlayView } from '../../play';
import type { GameState } from '../../engine/state';

/** Numbers that tune the drag. */
export const SHEET_DRAG = {
  /** A press becomes a drag after this much movement (px); less is a tap. */
  slopPx: 8,
  /** Released after at least this far (px), the bar goes to the next position that way. */
  snapPx: 40,
  /** A release at least this fast (px per ms) goes the way the finger was moving, however short. */
  flickPxPerMs: 0.45,
  /** The finger's speed is measured over this last stretch of the drag (ms). */
  speedWindowMs: 100,
} as const;

/** The hidden bar's sizes (CSS px): the strip left in view, and its handle's touch target (it reaches over the board). */
export const BAR_HIDDEN = {
  /** Upright: the strip at the bottom. */
  stripH: 16,
  /** Sideways: the strip at the right edge. */
  stripW: 14,
  /** The handle's touch target across the strip (44 px: the phone's smallest target). */
  handlePx: 44,
  /** Sideways the handle hangs this far out of the panel's left edge, over the table. */
  handleOut: 22,
} as const;

/**
 * Where the bar goes on release. `stops`: the extents of its positions, smallest first (upright the
 * heights of hidden, at rest and pulled up; sideways the visible widths of hidden and shown); `from`:
 * the position it started at; `extent`: where the finger left it; `grow`: how far the finger moved
 * the bar outwards (negative: inwards); `vGrow`: the finger's speed the same way (px per ms). A flick
 * goes one position its way, as does a move of SHEET_DRAG.snapPx or more; it goes on while the
 * finger is past halfway to the next position; anything less leaves the bar where it was.
 */
export function snapStop(stops: readonly number[], from: number, extent: number, grow: number, vGrow: number): number {
  const dir = vGrow >= SHEET_DRAG.flickPxPerMs ? 1 : vGrow <= -SHEET_DRAG.flickPxPerMs ? -1
    : grow >= SHEET_DRAG.snapPx ? 1 : grow <= -SHEET_DRAG.snapPx ? -1 : 0;
  if (dir === 0) return from;
  const last = stops.length - 1;
  let at = Math.max(0, Math.min(last, from + dir));
  while (at + dir >= 0 && at + dir <= last) {
    const half = (stops[at]! + stops[at + dir]!) / 2;
    if (dir > 0 ? extent > half : extent < half) at += dir;
    else break;
  }
  return at;
}

export interface Sample { y: number; t: number }

/** The finger's speed (px per ms) over the last SHEET_DRAG.speedWindowMs of `samples` (oldest first). */
export function fingerSpeed(samples: readonly Sample[]): number {
  const last = samples[samples.length - 1];
  if (!last) return 0;
  let first = last;
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i]!;
    if (last.t - s.t > SHEET_DRAG.speedWindowMs) break;
    first = s;
  }
  const dt = last.t - first.t;
  return dt >= 8 ? (last.y - first.y) / dt : 0;
}

/**
 * One drag of the bar, as plain numbers (no page): press, moves, release, along one axis whose
 * coordinate falls as the bar grows (upright the finger's y: up grows the bar; sideways its x: left
 * shows more of the panel). `move` says the extent to show and the position the bar would go to if
 * released now (the content shown follows that); `end` says whether it was a tap and, if not,
 * where the bar goes.
 */
export class BarDrag {
  private samples: Sample[] = [];
  private dragging = false;
  readonly startExtent: number;
  constructor(readonly start: number, readonly stops: readonly number[], readonly from: number, t: number, startExtent?: number) {
    this.startExtent = startExtent ?? stops[from]!;
    this.samples.push({ y: start, t });
  }

  get active(): boolean { return this.dragging; }

  private extentAt(c: number): number {
    const lo = this.stops[0]!, hi = this.stops[this.stops.length - 1]!;
    return Math.round(Math.max(lo, Math.min(hi, this.startExtent + (this.start - c))));
  }

  /** The finger moved: null while it is still a tap, else the extent and the position it would snap to. */
  move(c: number, t: number): { extent: number; at: number } | null {
    this.samples.push({ y: c, t });
    if (this.samples.length > 32) this.samples.splice(0, this.samples.length - 32);
    if (!this.dragging && Math.abs(c - this.start) < SHEET_DRAG.slopPx) return null;
    this.dragging = true;
    const extent = this.extentAt(c);
    return { extent, at: snapStop(this.stops, this.from, extent, this.start - c, 0) };
  }

  /** The finger lifted at `c` (or the press was cancelled: no flick then). */
  end(c: number, t: number, cancelled = false): { tap: true } | { tap: false; at: number } {
    if (!this.dragging) return { tap: true };
    this.samples.push({ y: c, t });
    const v = cancelled ? 0 : -fingerSpeed(this.samples);
    return { tap: false, at: snapStop(this.stops, this.from, this.extentAt(c), this.start - c, v) };
  }
}

/**
 * Whether a press on `target` may start a drag of the bar: it lies in a part marked
 * data-sheetdrag (the handle, the header, the tab row; sideways only the side handle), not on a
 * button inside it (except the handle itself and the tabs, whose taps still work), and not in a part
 * that scrolls now.
 */
export function startsDrag(target: Element | null, sideways = false): boolean {
  const zone = target?.closest<HTMLElement>('[data-sheetdrag]');
  if (!target || !zone || zone.classList.contains('scrolls')) return false;
  if ((zone.dataset.sheetdrag === 'side') !== sideways) return false;
  const pressable = target.closest('button, a, input, select, textarea, [role="button"]');
  if (!pressable || pressable === zone) return true;
  return zone.dataset.sheetdrag === 'tabs' && zone.contains(pressable);
}

export type BarMode = 'upright' | 'sideways';

export interface SheetDragHost {
  /** The game screen's root (never redrawn): it carries the drag's class and extent. */
  readonly root: HTMLElement;
  /** How the bar is dragged now, or null when it is not (desktop). */
  mode(): BarMode | null;
  /** The bar now. */
  sheet(): HTMLElement | null;
  /** The extents of the bar's positions (smallest first) and the position it is at now. */
  stops(mode: BarMode): { stops: number[]; at: number };
  /** Show the content of this position while the finger moves (the extent stays the finger's). */
  preview(at: number, mode: BarMode): void;
  /** The finger lifted: put the bar at this position now (a synchronous redraw). */
  settle(at: number, from: number, mode: BarMode): void;
}

/** A click this soon after a drag ended is the drag's own, not a tap (ms). */
const CLICK_AFTER_DRAG_MS = 400;

/** Listen for drags of the bar; returns the function that stops listening. */
export function attachSheetDrag(host: SheetDragHost): () => void {
  const { root } = host;
  let drag: BarDrag | null = null;
  let mode: BarMode = 'upright';
  let pointerId = -1;
  let shown = -1;
  /** A click right after a drag is not a tap (the handle would toggle the bar back). */
  let swallowUntil = 0;
  const coord = (e: PointerEvent): number => (mode === 'sideways' ? e.clientX : e.clientY);

  const finish = (): void => {
    drag = null;
    pointerId = -1;
    shown = -1;
    root.classList.remove('sheet-dragging');
  };

  const onDown = (e: PointerEvent): void => {
    if (drag || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const m = host.mode();
    if (!m || !(e.target instanceof Element) || !startsDrag(e.target, m === 'sideways')) return;
    const sheet = host.sheet();
    if (!sheet || !sheet.contains(e.target)) return;
    mode = m;
    const { stops, at } = host.stops(m);
    const r = sheet.getBoundingClientRect();
    // Upright the bar's height; sideways how much of the panel is in view (it slides off to the right).
    const extent = m === 'sideways' ? Math.max(0, window.innerWidth - r.left) : r.height;
    drag = new BarDrag(coord(e), stops, at, e.timeStamp, extent);
    pointerId = e.pointerId;
  };

  const onMove = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== pointerId) return;
    const was = drag.active;
    const step = drag.move(coord(e), e.timeStamp);
    if (!step) return;
    if (!was) {
      // The drag starts: the root holds the pointer from now on (it is never redrawn).
      try { root.setPointerCapture(pointerId); } catch { /* the pointer may be gone already */ }
      root.classList.add('sheet-dragging');
    }
    root.style.setProperty('--sheet-drag', `${step.extent}px`);
    if (step.at !== shown) { shown = step.at; host.preview(step.at, mode); }
    e.preventDefault();
  };

  const onUp = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== pointerId) return;
    const res = drag.end(coord(e), e.timeStamp, e.type === 'pointercancel');
    const from = drag.from;
    finish();
    if (res.tap) return;
    swallowUntil = performance.now() + CLICK_AFTER_DRAG_MS;
    // The drag's extent goes and the new position is drawn in the same frame: the bar glides from
    // where the finger left it to its new place (sheet.css).
    host.settle(res.at, from, mode);
  };

  const onClick = (e: MouseEvent): void => {
    if (performance.now() > swallowUntil) return;
    swallowUntil = 0;
    if (e.target instanceof Element && e.target.closest('.tg-sheet')) { e.stopPropagation(); e.preventDefault(); }
  };

  root.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onUp, true);
  window.addEventListener('click', onClick, true);
  return () => {
    root.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onUp, true);
    window.removeEventListener('click', onClick, true);
    finish();
  };
}

/**
 * What the game wants of this player now, to bring a hidden bar back: the step they owe (null when
 * it is not their move; the end of the turn, once the big button counts down, counts as a step of
 * its own), the questions for them (run it or skip it, the supply choice, a discard, Ore instead of
 * the free card, finishing the round end with something left), and whether the game is over.
 */
export interface BarNeeds { step: string | null; asks: readonly string[]; over: boolean }

export function barNeeds(v: Pick<PlayView, 'myTurn' | 'step' | 'prompts' | 'discard' | 'oreInstead' | 'autoStep' | 'choices'>, g: Pick<GameState, 'round' | 'phase' | 'gameOver'>): BarNeeds {
  const asks = v.prompts.map(p => p.id);
  if (v.discard) asks.push('discard');
  if (v.oreInstead?.enabled) asks.push('ore');
  if (v.choices?.items.some(i => i.id === 'finish:yes')) asks.push('finish');
  const auto = v.autoStep ? `|${v.autoStep.step}` : '';
  return { step: v.myTurn && !g.gameOver ? `${g.round}|${g.phase}|${v.step}${auto}` : null, asks, over: g.gameOver };
}

/**
 * The hidden bar comes back: a step of this player's begins (the step changed and it is their
 * move), a question for them appears, or the game ends. Not when only other players moved, nor
 * after an action inside the same step; nothing on the first look.
 */
export function comesBack(prev: BarNeeds | null, next: BarNeeds): boolean {
  if (!prev) return false;
  if (next.over && !prev.over) return true;
  if (next.step !== null && next.step !== prev.step) return true;
  return next.asks.some(a => !prev.asks.includes(a));
}

/**
 * The height (px) the closed bar's content needs, whatever height it has now: its padding, every
 * row at its own size and, for the middle part that can grow and scroll (.tg-sheetmid), the height
 * of what it holds.
 */
export function naturalSheetHeight(sheet: HTMLElement): number {
  const cs = getComputedStyle(sheet);
  let h = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  for (const el of sheet.children) {
    if (!(el instanceof HTMLElement)) continue;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.position === 'absolute') continue;
    const margins = parseFloat(s.marginTop) + parseFloat(s.marginBottom);
    h += margins + (el.classList.contains('tg-sheetmid') ? contentHeight(el) : el.offsetHeight);
  }
  return Math.ceil(h);
}

/** What a scrolling box holds, top to bottom (its first child's top margin to its last child's bottom margin). */
export function contentHeight(box: HTMLElement): number {
  const kids = [...box.children].filter((c): c is HTMLElement => c instanceof HTMLElement && getComputedStyle(c).display !== 'none');
  const last = kids[kids.length - 1];
  if (!last) return 0;
  const b = box.getBoundingClientRect();
  const s = getComputedStyle(box);
  const end = last.getBoundingClientRect().bottom + parseFloat(getComputedStyle(last).marginBottom);
  return Math.max(0, end - b.top + box.scrollTop + parseFloat(s.paddingBottom) - parseFloat(s.borderTopWidth));
}

/**
 * The bottom inset the camera frames to: the new one only when it differs from the one in use by
 * more than `tolPx`, so the bar's small changes of height do not move the board.
 */
export function settledInset(inUse: number | null, next: number, tolPx = 24): number {
  return inUse === null || Math.abs(next - inUse) > tolPx ? next : inUse;
}

export interface Insets { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }

/**
 * What the camera does when the board's free area changed (`prev`: the insets framed to before,
 * null the first time or after the screen turned): 'frame' the first time; 'stay' when no side
 * lost room (the phone's closed bar got smaller, a panel went: more room never moves the board);
 * otherwise 'keep' (keepInView: move only if the board would now be hidden). The phone's bar follows
 * the same rule as every other panel; before 0.2.01 a change of its height framed the board afresh,
 * so the board moved at every change of turn (the bar is taller in the player's own actions step).
 */
export function insetsReframe(prev: Insets | null, next: Insets): 'frame' | 'keep' | 'stay' {
  if (!prev) return 'frame';
  const roomOnly = next.top <= prev.top && next.right <= prev.right && next.bottom <= prev.bottom && next.left <= prev.left;
  return roomOnly ? 'stay' : 'keep';
}
