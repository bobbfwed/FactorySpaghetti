// The Control Module tray on a phone shows where the Control Modules that can be chosen are (owner's
// to-do after 0.2.01: "scroll the tray to the nearest selectable control module" and, "just like the
// map highlighting the edge of the map window", show "that there are more control module options to
// one side or the other"). Held sideways the tray is one row that scrolls sideways; in the bar (held
// upright, and the side panel held sideways) the tab's body scrolls up and down.
//
// Two parts, as in edgeHints.ts. The pure part works on one scrolling box along one axis: from its
// scroll position, its visible size and where the lit (choosable) modules lie, it says which module
// is nearest when none is fully in view, where to scroll to bring it in (with a little of the next one
// showing), and on which side a glow belongs because a lit module lies beyond that edge. The DOM part
// finds the scrolling boxes after each redraw, scrolls once per new set of lit modules, and draws the
// glows with the board's edge-hint look (edgeHints.css: .tg-edgeglow) in a layer laid over the box;
// the player's scrolling only moves the glows (a passive scroll listener that reads the scroll
// position, nothing else).

import './edgeHints.css';
import './trayHints.css';
import { h } from '../dom';
import { icon } from '../icons';

export type Axis = 'x' | 'y';
export type TraySide = 'before' | 'after';

/** The look and feel of the tray's hints (CSS px). */
export const TRAY_HINT = {
  /** A module still counts as fully in view with this much of it cut off (the browser rounds scroll positions). */
  tolPx: 1,
  /** After a scroll, this much of the module's neighbour shows beyond it (the row goes on). */
  peekPx: 20,
  /** How far the arrow button reaches in from the edge (edgeHints.css: 2 px plus its 44 px target). */
  buttonDepthPx: 46,
  /** Half the arrow button's span along the edge (its 44 px target). */
  buttonHalfPx: 22,
  /** The arrow's middle keeps this far from the ends of its edge. */
  endPadPx: 22,
} as const;

/**
 * A lit module along the axis: `start` and `end` in the box's content (scroll) coordinates; `lo` and
 * `hi` across the axis, from the visible box's own edge.
 */
export interface Span { readonly key: string; readonly start: number; readonly end: number; readonly lo: number; readonly hi: number }

/** The scrolling box: its scroll position, visible size and largest scroll position along the axis, and its size across. */
export interface Port { readonly pos: number; readonly size: number; readonly max: number; readonly cross: number }

/** The whole of `s` is in view (give or take `tol`). */
export function fullyInView(s: Span, p: Port, tol: number = TRAY_HINT.tolPx): boolean {
  return s.start >= p.pos - tol && s.end <= p.pos + p.size + tol;
}

/** The side of the box a module lies beyond (also when it is only partly cut off there), or null when it is in view. */
export function sideOf(s: Span, p: Port, tol: number = TRAY_HINT.tolPx): TraySide | null {
  if (fullyInView(s, p, tol)) return null;
  const cutBefore = p.pos - s.start, cutAfter = s.end - (p.pos + p.size);
  return cutBefore >= cutAfter ? 'before' : 'after';
}

/** How far the box must scroll to bring `s` fully into view (0 when it is). */
export function distance(s: Span, p: Port): number {
  return Math.max(0, p.pos - s.start, s.end - (p.pos + p.size));
}

/** The lit module to bring into view: the nearest one, or null when one is in view already or none is lit. */
export function nearestOut(items: readonly Span[], p: Port): Span | null {
  if (items.length === 0 || items.some(s => fullyInView(s, p))) return null;
  let best: Span | null = null;
  for (const s of items) if (!best || distance(s, p) < distance(best, p)) best = s;
  return best;
}

/**
 * Where to scroll so `s` is fully in view: at the edge it came in from, with a little of its
 * neighbour showing beyond it (peekPx), or clear of the arrow button (buttonDepthPx) when another
 * lit module lies further that way (its glow stays, and its arrow must not cover `s`); never so far
 * that its other end is cut, and within the box's scroll range. The scroll position as it is when
 * `s` is in view.
 */
export function scrollTarget(s: Span, items: readonly Span[], p: Port, o = TRAY_HINT): number {
  const side = sideOf(s, p, o.tolPx);
  if (!side) return p.pos;
  const more = items.some(t => t !== s && (side === 'after' ? t.start >= s.end : t.end <= s.start));
  const pad = more ? o.buttonDepthPx : o.peekPx;
  const t = side === 'after' ? Math.min(s.end + pad - p.size, s.start) : Math.max(s.start - pad, s.end - p.size);
  return Math.round(Math.min(Math.max(0, p.max), Math.max(0, t)));
}

/** One side's glow: how many lit modules lie beyond it, the nearest, where the arrow sits across the edge, and whether it has one. */
export interface SideHint { readonly side: TraySide; readonly count: number; readonly nearest: Span; readonly along: number; readonly button: boolean }

/**
 * The glows: one per side beyond which a lit module lies (partly cut off counts). The glow sits
 * across from the nearest of them (kept endPadPx from the ends of the edge). Its arrow button is
 * left out where it would lie on a lit module in full view, which must stay tappable (the glow
 * alone still says there is more that way).
 */
export function trayHintPlan(items: readonly Span[], p: Port, o = TRAY_HINT): { before: SideHint | null; after: SideHint | null } {
  const seen = items.filter(s => fullyInView(s, p, o.tolPx));
  const one = (side: TraySide): SideHint | null => {
    const out = items.filter(s => sideOf(s, p, o.tolPx) === side);
    if (out.length === 0) return null;
    let nearest = out[0]!;
    for (const s of out) if (distance(s, p) < distance(nearest, p)) nearest = s;
    const mid = (nearest.lo + nearest.hi) / 2;
    const along = p.cross <= o.endPadPx * 2 ? p.cross / 2 : Math.min(p.cross - o.endPadPx, Math.max(o.endPadPx, mid));
    const zoneLo = side === 'before' ? p.pos : p.pos + p.size - o.buttonDepthPx;
    const zoneHi = zoneLo + o.buttonDepthPx;
    const button = !seen.some(s => s.start < zoneHi && s.end > zoneLo && s.lo < along + o.buttonHalfPx && s.hi > along - o.buttonHalfPx);
    return { side, count: out.length, nearest, along, button };
  };
  return { before: one('before'), after: one('after') };
}

/** Which modules are lit, as one key (in any order). */
export function setKey(items: readonly Span[]): string {
  return items.map(s => s.key).sort().join(',');
}

/**
 * Once per change of the lit set: `handled` is the set last acted on. A new set (not empty)
 * scrolls to its nearest module when none is in view (`target`, null when nothing moves) and
 * becomes the handled one; the same set again does nothing, so the player's own scrolling is never
 * undone; no lit module clears it, so the same set lit again later counts as new.
 */
export function autoScroll(items: readonly Span[], p: Port, handled: string, o = TRAY_HINT): { target: number | null; handled: string } {
  const key = setKey(items);
  if (key === '' || key === handled) return { target: null, handled: key };
  const s = nearestOut(items, p);
  if (!s) return { target: null, handled: key };
  const t = scrollTarget(s, items, p, o);
  return { target: Math.abs(t - p.pos) < 1 ? null : t, handled: key };
}

const WORDS: Record<Axis, Record<TraySide, string>> = {
  x: { before: 'to the left', after: 'to the right' },
  y: { before: 'above', after: 'below' },
};

/** The accessible name of a glow's arrow button. */
export function trayHintLabel(axis: Axis, side: TraySide, count: number): string {
  return count > 1
    ? `Show the nearest of ${count} Control Modules you can choose ${WORDS[axis][side]}`
    : `Show the Control Module you can choose ${WORDS[axis][side]}`;
}

// ── The DOM part ──────────────────────────────────────────────────────────────────────────────────

/** While the bar is moving, the scroll to new lit modules is tried again after this long (ms). */
const SETTLE_RETRY_MS = 80;

/**
 * The places a tray scrolls on a phone, each with the empty layer the interface draws beside it
 * (trayHintLayer, kept by morph through its data-keep mark): the Control Module row (sideways it
 * scrolls left and right; upright it fits and nothing shows) and the bar's tab body (up and down).
 */
const SPOTS: readonly { axis: Axis; box: string; layer: string }[] = [
  { axis: 'x', box: '.tg-sheet .tg-modwrap.phone:not(.away) > .tg-modtray', layer: '.tg-sheet .tg-modwrap.phone:not(.away) > .tg-trayhints' },
  { axis: 'y', box: '.tg-sheet > .tg-sheetbody', layer: '.tg-sheet > .tg-trayhints' },
];

/** The empty layer for the hints of a scrolling box (filled by TrayHints after the redraw). */
export function trayHintLayer(axis: Axis): HTMLElement {
  return h('div', { class: 'tg-trayhints', attrs: { 'data-axis': axis, 'data-keep': `trayhints:${axis}`, role: 'group', 'aria-label': 'Control Modules you can choose, out of view' } });
}

interface Glow { readonly el: HTMLElement; readonly btn: HTMLButtonElement; key: string; pos: string; on: boolean; nearest: Span | null }

interface Track {
  readonly axis: Axis;
  readonly box: HTMLElement;
  readonly layer: HTMLElement;
  readonly glows: Record<TraySide, Glow>;
  spans: Span[];
  port: Port;
  /** Where the layer was last put (left, top, width, height), to write its style only when it moves. */
  placed: string;
}

export interface TrayHintOpts {
  /** Animation is off (the player's speed setting or the device's reduced motion): scrolls jump. */
  readonly still: boolean;
  /** The glow's colour (edgeHints.ts glowColor of the player's colour). */
  readonly color: string;
}

/** The tray's hints on a phone: call sync after every redraw of the interface. */
export class TrayHints {
  private readonly tracks = new Map<Axis, Track>();
  private readonly handled: Record<Axis, string> = { x: '', y: '' };
  private readonly listening = new WeakSet<HTMLElement>();
  private readonly ro: ResizeObserver | null;
  private opts: TrayHintOpts = { still: false, color: '#8fb1ea' };
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Where the player last left the sideways row while modules are lit (restore). */
  private lastX = 0;

  constructor() {
    // A box that changes size without a redraw (the bar gliding to a new height, the phone turned)
    // is measured again.
    this.ro = typeof ResizeObserver === 'function'
      ? new ResizeObserver((entries) => {
        for (const e of entries) for (const t of this.tracks.values()) if (t.box === e.target) { this.measure(t); this.paint(t); }
      })
      : null;
  }

  sync(hud: HTMLElement, o: TrayHintOpts): void {
    this.opts = o;
    for (const spot of SPOTS) {
      const box = hud.querySelector<HTMLElement>(spot.box);
      const layer = hud.querySelector<HTMLElement>(spot.layer);
      let t = this.tracks.get(spot.axis);
      if (!box || !layer) { if (t) this.drop(t); continue; }
      const fresh = !t || t.box !== box || t.layer !== layer;
      if (fresh) {
        if (t) this.drop(t);
        t = this.track(spot.axis, box, layer);
      }
      const track = t!;
      layer.classList.toggle('still', o.still);
      if (layer.style.getPropertyValue('--hint') !== o.color) layer.style.setProperty('--hint', o.color);
      this.measure(track);
      if (fresh) this.restore(track);
      this.tryAuto(track);
      this.paint(track);
    }
  }

  /**
   * A row drawn anew (back on the Tray tab, the phone turned back, a redraw that rebuilt it) while
   * the same modules are lit starts where the player left it, not at its start.
   */
  private restore(t: Track): void {
    if (t.axis !== 'x' || this.lastX <= 0) return;
    const key = setKey(t.spans);
    if (key === '' || key !== this.handled.x || Math.abs(t.port.pos - this.lastX) < 1) return;
    t.box.scrollLeft = this.lastX;
    t.port = { ...t.port, pos: t.box.scrollLeft };
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const t of [...this.tracks.values()]) this.drop(t);
    this.ro?.disconnect();
  }

  /**
   * The scroll to a new set of lit modules. It waits while the bar glides to a new height or slides
   * in or out (what is in view is only known once it rests), and while the box is not laid out (a
   * box of no size); its set stays new meanwhile.
   */
  private tryAuto(t: Track): void {
    if (t.port.size < 1 || t.port.cross < 1) return;
    const sheet = t.box.closest<HTMLElement>('.tg-sheet');
    if (sheet?.getAnimations?.().some(a => a.playState === 'running')) { this.later(); return; }
    const a = autoScroll(t.spans, t.port, this.handled[t.axis]);
    this.handled[t.axis] = a.handled;
    if (t.axis === 'x' && a.handled === '') this.lastX = 0;
    if (a.target !== null) this.scroll(t, a.target);
  }

  /** Look again shortly (the bar is still moving). */
  private later(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      for (const t of [...this.tracks.values()]) {
        if (!t.box.isConnected) continue;
        this.measure(t); this.tryAuto(t); this.paint(t);
      }
    }, SETTLE_RETRY_MS);
  }

  private track(axis: Axis, box: HTMLElement, layer: HTMLElement): Track {
    const glows = { before: this.glow(axis, 'before', layer), after: this.glow(axis, 'after', layer) };
    const t: Track = { axis, box, layer, glows, spans: [], port: { pos: 0, size: 0, max: 0, cross: 0 }, placed: '' };
    this.tracks.set(axis, t);
    if (!this.listening.has(box)) {
      this.listening.add(box);
      box.addEventListener('scroll', () => {
        const now = this.tracks.get(axis);
        if (!now || now.box !== box) return;
        // Only the scroll position is read; the glows move with it.
        now.port = { ...now.port, pos: axis === 'x' ? box.scrollLeft : box.scrollTop };
        if (axis === 'x') this.lastX = now.port.pos;
        this.paint(now);
      }, { passive: true });
    }
    this.ro?.observe(box);
    return t;
  }

  private drop(t: Track): void {
    this.ro?.unobserve(t.box);
    if (this.tracks.get(t.axis) === t) this.tracks.delete(t.axis);
  }

  private glow(axis: Axis, side: TraySide, layer: HTMLElement): Glow {
    // The layer may hold the glows of an earlier track (the same element kept by morph).
    const found = layer.querySelector<HTMLElement>(`:scope > .tg-edgeglow[data-at="${side}"]`);
    if (found) found.remove();
    const btn = h('button', { class: 'tg-edgebtn', attrs: { type: 'button', tabindex: '-1' } }, h('span', { class: 'dot' }, icon('chevron'))) as HTMLButtonElement;
    const el = h('div', { class: 'tg-edgeglow', attrs: { 'data-at': side, 'data-side': domSide(axis, side) } }, h('span', { class: 'bar' }), btn);
    const g: Glow = { el, btn, key: '', pos: '', on: false, nearest: null };
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const t = this.tracks.get(axis);
      if (!t || !g.on || !g.nearest || t.layer !== layer) return;
      this.scroll(t, scrollTarget(g.nearest, t.spans, t.port));
    });
    layer.append(el);
    return g;
  }

  /** The layer over the box's visible part, and where the lit modules are: layout is read here, not on a scroll. */
  private measure(t: Track): void {
    const { box, layer, axis } = t;
    const host = layer.offsetParent as HTMLElement | null;
    const br = box.getBoundingClientRect();
    const x0 = br.left + box.clientLeft, y0 = br.top + box.clientTop;
    if (host) {
      const hr = host.getBoundingClientRect();
      const pos = `${Math.round(x0 - hr.left - host.clientLeft + host.scrollLeft)},${Math.round(y0 - hr.top - host.clientTop + host.scrollTop)},${box.clientWidth},${box.clientHeight}`;
      if (pos !== t.placed) {
        t.placed = pos;
        const [l, tp, w, hh] = pos.split(',');
        layer.style.left = `${l}px`; layer.style.top = `${tp}px`; layer.style.width = `${w}px`; layer.style.height = `${hh}px`;
      }
    }
    const x = axis === 'x';
    const sl = box.scrollLeft, st = box.scrollTop;
    t.spans = [...box.querySelectorAll<HTMLElement>('button.tg-mod.lit')].map((el) => {
      const r = el.getBoundingClientRect();
      return x
        ? { key: el.dataset.module ?? '', start: r.left - x0 + sl, end: r.right - x0 + sl, lo: r.top - y0, hi: r.bottom - y0 }
        : { key: el.dataset.module ?? '', start: r.top - y0 + st, end: r.bottom - y0 + st, lo: r.left - x0, hi: r.right - x0 };
    });
    t.port = x
      ? { pos: sl, size: box.clientWidth, max: box.scrollWidth - box.clientWidth, cross: box.clientHeight }
      : { pos: st, size: box.clientHeight, max: box.scrollHeight - box.clientHeight, cross: box.clientWidth };
  }

  private scroll(t: Track, to: number): void {
    const behavior: ScrollBehavior = this.opts.still ? 'auto' : 'smooth';
    t.box.scrollTo(t.axis === 'x' ? { left: to, behavior } : { top: to, behavior });
  }

  /** Show, move or hide the two glows: only writes what changed. */
  private paint(t: Track): void {
    const plan = trayHintPlan(t.spans, t.port);
    for (const side of ['before', 'after'] as const) {
      const g = t.glows[side];
      const hint = plan[side];
      if (!hint || t.port.size < 1) {
        if (g.on) {
          g.on = false; g.nearest = null;
          g.el.classList.remove('on'); g.btn.tabIndex = -1;
          if (document.activeElement === g.btn) g.btn.blur();
        }
        continue;
      }
      g.nearest = hint.nearest;
      const edge = side === 'before' ? 0 : t.port.size;
      const [px, py] = t.axis === 'x' ? [edge, hint.along] : [hint.along, edge];
      const pos = `translate(${Math.round(px)}px, ${Math.round(py)}px)`;
      if (pos !== g.pos) { g.pos = pos; g.el.style.transform = pos; }
      const key = `${hint.count}|${hint.button ? 1 : 0}`;
      if (key !== g.key) {
        g.key = key;
        g.el.classList.toggle('nobtn', !hint.button);
        const label = trayHintLabel(t.axis, side, hint.count);
        g.btn.setAttribute('aria-label', label);
        g.btn.title = label;
      }
      if (!g.on) { g.on = true; g.el.classList.add('on'); }
      g.btn.tabIndex = hint.button ? 0 : -1;
    }
  }
}

function domSide(axis: Axis, side: TraySide): 'left' | 'right' | 'top' | 'bottom' {
  return axis === 'x' ? (side === 'before' ? 'left' : 'right') : (side === 'before' ? 'top' : 'bottom');
}
