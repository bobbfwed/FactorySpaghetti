// The phone's bottom bar (the sheet held upright) follows the finger. A press on the handle strip,
// or on the bar's header while it is closed (the step line and the instruction), or on the tab row
// while it is open, becomes a drag once the finger has moved a few pixels: the bar's top edge
// follows the finger, without a transition, between its rest height and its open height. On
// release it snaps (game.css glides it) to open or closed: open when the finger went up by
// SHEET_DRAG.snapPx or more or was flicked up, closed likewise for down; a shorter, slow move puts it
// back. A tap that never became a drag keeps its meaning (the handle's own click toggles the bar, a
// tab's click picks the tab).
//
// The drag lives here, not in the interface: the listeners sit on the window and the game screen's
// root, and the height is a property of the root (--sheet-drag with the class sheet-dragging), so a
// redraw of the interface mid-drag (bots move all the time) neither ends the drag nor resets the
// height. Before 0.2.01 nothing moved until the finger lifted, only a 32 px strip took a swipe at
// all, and a swipe on the instruction was taken by the browser as a scroll (pointercancel).
//
// The pure parts (the height under the finger, the release decision, the flick speed) are exported
// for the tests.

import './sheet.css';

/** Numbers that tune the drag. */
export const SHEET_DRAG = {
  /** A press becomes a drag after this much movement (px); less is a tap. */
  slopPx: 8,
  /** Released after at least this far (px), the bar goes to the other state. */
  snapPx: 40,
  /** A release at least this fast (px per ms) goes the way the finger was moving, however short. */
  flickPxPerMs: 0.45,
  /** The finger's speed is measured over this last stretch of the drag (ms). */
  speedWindowMs: 100,
} as const;

/** The bar's height (px) while the finger is `y`, having pressed at `startY` on a bar `startH` high. */
export function dragHeight(startH: number, startY: number, y: number, minH: number, maxH: number): number {
  const h = startH + (startY - y);
  return Math.round(Math.max(minH, Math.min(maxH, h)));
}

/**
 * Where the bar goes on release: `dy` is the finger's movement since the press (negative: up),
 * `v` its speed at release (px per ms, negative: up). A flick goes by its direction; otherwise a
 * move of SHEET_DRAG.snapPx or more goes by its direction; anything less leaves the bar as it was.
 */
export function snapOpen(wasOpen: boolean, dy: number, v: number): boolean {
  if (v <= -SHEET_DRAG.flickPxPerMs) return true;
  if (v >= SHEET_DRAG.flickPxPerMs) return false;
  if (dy <= -SHEET_DRAG.snapPx) return true;
  if (dy >= SHEET_DRAG.snapPx) return false;
  return wasOpen;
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
 * One drag of the bar, as plain numbers (no page): press, moves, release. `move` says the height to
 * show and which state the bar would go to if released now (the content shown follows that);
 * `end` says whether it was a tap and, if not, where the bar goes.
 */
export class SheetDrag {
  private samples: Sample[] = [];
  private dragging = false;
  constructor(
    readonly startY: number, readonly startH: number, readonly wasOpen: boolean,
    readonly minH: number, readonly maxH: number, t: number,
  ) {
    this.samples.push({ y: startY, t });
  }

  get active(): boolean { return this.dragging; }

  /** The finger moved: null while it is still a tap, else the height and the state it would snap to. */
  move(y: number, t: number): { height: number; open: boolean } | null {
    this.samples.push({ y, t });
    if (this.samples.length > 32) this.samples.splice(0, this.samples.length - 32);
    if (!this.dragging && Math.abs(y - this.startY) < SHEET_DRAG.slopPx) return null;
    this.dragging = true;
    return { height: dragHeight(this.startH, this.startY, y, this.minH, this.maxH), open: snapOpen(this.wasOpen, y - this.startY, 0) };
  }

  /** The finger lifted at `y` (or the press was cancelled: no flick then). */
  end(y: number, t: number, cancelled = false): { tap: true } | { tap: false; open: boolean } {
    if (!this.dragging) return { tap: true };
    this.samples.push({ y, t });
    return { tap: false, open: snapOpen(this.wasOpen, y - this.startY, cancelled ? 0 : fingerSpeed(this.samples)) };
  }
}

/**
 * Whether a press on `target` may start a drag of the bar: it lies in a part marked
 * data-sheetdrag (the handle, the header, the tab row), not on a button inside it (except the
 * handle itself and the tabs, whose taps still work), and not in a part that scrolls now.
 */
export function startsDrag(target: Element | null): boolean {
  const zone = target?.closest<HTMLElement>('[data-sheetdrag]');
  if (!target || !zone || zone.classList.contains('scrolls')) return false;
  const pressable = target.closest('button, a, input, select, textarea, [role="button"]');
  if (!pressable || pressable === zone) return true;
  return zone.dataset.sheetdrag === 'tabs' && zone.contains(pressable);
}

export interface SheetDragHost {
  /** The game screen's root (never redrawn): it carries the drag's class and height. */
  readonly root: HTMLElement;
  /** Drags are possible now (a phone held upright). */
  enabled(): boolean;
  /** The bar now. */
  sheet(): HTMLElement | null;
  open(): boolean;
  /** The bar's rest and open heights (px). */
  heights(): { rest: number; open: number };
  /** Show the content of this state while the finger moves (the bar's height stays the finger's). */
  preview(open: boolean): void;
  /** The finger lifted: put the bar in this state now (a synchronous redraw). */
  settle(open: boolean, wasOpen: boolean): void;
}

/** A click this soon after a drag ended is the drag's own, not a tap (ms). */
const CLICK_AFTER_DRAG_MS = 400;

/** Listen for drags of the bar; returns the function that stops listening. */
export function attachSheetDrag(host: SheetDragHost): () => void {
  const { root } = host;
  let drag: SheetDrag | null = null;
  let pointerId = -1;
  let shown: boolean | null = null;
  /** A click right after a drag is not a tap (the handle would toggle the bar back). */
  let swallowUntil = 0;

  const finish = (): void => {
    drag = null;
    pointerId = -1;
    shown = null;
    root.classList.remove('sheet-dragging');
  };

  const onDown = (e: PointerEvent): void => {
    if (drag || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (!host.enabled() || !(e.target instanceof Element) || !startsDrag(e.target)) return;
    const sheet = host.sheet();
    if (!sheet || !sheet.contains(e.target)) return;
    const { rest, open } = host.heights();
    drag = new SheetDrag(e.clientY, sheet.getBoundingClientRect().height, host.open(), rest, open, e.timeStamp);
    pointerId = e.pointerId;
    shown = drag.wasOpen;
  };

  const onMove = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== pointerId) return;
    const was = drag.active;
    const step = drag.move(e.clientY, e.timeStamp);
    if (!step) return;
    if (!was) {
      // The drag starts: the root holds the pointer from now on (it is never redrawn).
      try { root.setPointerCapture(pointerId); } catch { /* the pointer may be gone already */ }
      root.classList.add('sheet-dragging');
    }
    root.style.setProperty('--sheet-drag', `${step.height}px`);
    if (step.open !== shown) { shown = step.open; host.preview(step.open); }
    e.preventDefault();
  };

  const onUp = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== pointerId) return;
    const res = drag.end(e.clientY, e.timeStamp, e.type === 'pointercancel');
    const wasOpen = drag.wasOpen;
    finish();
    if (res.tap) return;
    swallowUntil = performance.now() + CLICK_AFTER_DRAG_MS;
    // The drag's height goes and the new state is drawn in the same frame: the bar glides from
    // where the finger left it to its new height (game.css).
    host.settle(res.open, wasOpen);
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
function contentHeight(box: HTMLElement): number {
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
