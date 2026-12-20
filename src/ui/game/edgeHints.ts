// Hints at the edge of the board's free area for lit things that are out of view (owner, after a
// game on a phone: "slightly highlight the edge of the screen to show there are things to the side
// that might need the player's attention", and at the round end "show upgrade and other symbols at
// the edge of the screen to show those things are in that direction").
//
// Two parts. The pure part turns screen points and the free area (the part of the screen where the
// board can be seen: the canvas less the bars, the sheet, the side panel and the floating panels;
// tableGameView.ts measures it) into hints: the side of the area each out-of-view point lies
// beyond, where the direction to it from the area's middle meets that edge, hints close together on
// one side merged into one, and a little hysteresis so a hint does not flicker at the border. The
// DOM part draws them: a soft glow in the player's highlight colour hugging the edge with a small
// arrow button, and at the round end the building's symbol as a chip. A tap on either glides the
// camera so the nearest such place comes well inside the free area.
//
// Updating is cheap: the free area and the layer's origin are measured when the interface redraws
// (tableGameView.ts render), not per frame; per table frame only the targets are projected and the
// few hint nodes (reused) get a new transform when they moved.

import './edgeHints.css';
import type { Target } from '../../table/types';
import type { TileSymbol } from '../../play/tileSymbols';
import { SYMBOL_ORDER, SYMBOL_WORDS } from '../../play/tileSymbols';
import { targetKey } from '../../play/controller';
import { h } from '../dom';
import { icon } from '../icons';
import type { Pt, Rect } from './anchors';
import type { Ctx } from './context';
import { chooserOpen } from './moduleChooser';
import { SYMBOL_ICON } from './symbolPills';

export type Side = 'left' | 'right' | 'top' | 'bottom';

/** The look and timing of the edge hints (CSS px, ms). */
export const EDGE = {
  /** A target's centre counts as in view once it is this far inside the free area. */
  marginPx: 6,
  /** A target in view counts as out of view only once it is this much further out (no flicker at the border). */
  hysteresisPx: 16,
  /** Glows on one side closer than this along the edge merge into one. */
  clusterPx: 100,
  /** Chips on one side closer than this along the edge merge into one with a count (left and right sides; chips are about 44 px tall). */
  chipGapSidePx: 50,
  /** The same along the top and bottom edges, where a chip's width (symbol and count) lies along the edge. */
  chipGapTopPx: 76,
  /** A hint's middle keeps this far from the ends of its edge, so its button stays inside the area. */
  endPadPx: 26,
  /** Where a glide puts the target: at least this far inside the free area's edge … */
  landInsetPx: 96,
  /** … or this share of the area's width or height, whichever is more (never past its middle). */
  landShare: 0.22,
  /** The glide's time: this long at least, longer for a longer way, at most glideMaxMs. */
  glideMinMs: 320,
  glideMaxMs: 700,
  /** How many CSS px of the way take one ms of the glide. */
  glidePxPerMs: 2.2,
} as const;

export interface EdgeOpts {
  marginPx: number;
  hysteresisPx: number;
  endPadPx: number;
}

const DEFAULT_OPTS: EdgeOpts = { marginPx: EDGE.marginPx, hysteresisPx: EDGE.hysteresisPx, endPadPx: EDGE.endPadPx };

// ── The pure part ─────────────────────────────────────────────────────────────────────────────────

function shrink(r: Rect, d: number): Rect {
  return { left: r.left + d, top: r.top + d, right: r.right - d, bottom: r.bottom - d };
}

/** How far point `p` lies outside `r` (0 inside or on its border). */
export function distanceOutside(p: Pt, r: Rect): number {
  const dx = Math.max(r.left - p.x, 0, p.x - r.right);
  const dy = Math.max(r.top - p.y, 0, p.y - r.bottom);
  return Math.hypot(dx, dy);
}

/**
 * Where the board can be seen. `base`: the canvas less the fixed bars, the sheet and the side panel;
 * the hints hug its edge. `panels`: the boxes of the panels floating over it (a target under one is
 * out of view too; a hint is pulled in past one that covers the edge where it would sit).
 * `keepClear`: more boxes a hint is pulled in past, though the board under them counts as seen (the
 * desktop's side tabs and turn order). `free`: `base` with the panels cut away (freeArea.ts carve),
 * a rectangle clear of every panel: the direction to a target is taken from its middle, and a glide
 * brings a target inside it.
 */
export interface FreeArea { readonly base: Rect; readonly panels: readonly Rect[]; readonly free: Rect; readonly keepClear?: readonly Rect[] }

/** A free area with no floating panels. */
export function plainArea(r: Rect): FreeArea {
  return { base: r, panels: [], free: r };
}

/** How far a hint reaches in from its edge (its button), and half its span along the edge (CSS px). */
const HINT_DEPTH_PX = 50;
const HINT_HALF_SPAN_PX = 24;
/** A hint pulled in past a panel keeps this far from it. */
const PANEL_GAP_PX = 6;

/**
 * Where the edge of the area lies at a hint's place (x for the left and right sides, y for the top
 * and bottom): the base's edge, pulled in past every box in `boxes` that covers the strip the hint
 * would take there (HINT_DEPTH_PX deep, 2 × HINT_HALF_SPAN_PX along the edge).
 */
export function edgeLine(side: Side, along: number, base: Rect, boxes: readonly Rect[]): number {
  const lo = along - HINT_HALF_SPAN_PX, hi = along + HINT_HALF_SPAN_PX;
  let line = side === 'left' ? base.left : side === 'right' ? base.right : side === 'top' ? base.top : base.bottom;
  // Each pull may bring the strip onto another box: repeat until it rests (at most once per box).
  for (let pass = 0; pass <= boxes.length; pass++) {
    let moved = false;
    for (const r of boxes) {
      const across = side === 'left' || side === 'right' ? r.top < hi && r.bottom > lo : r.left < hi && r.right > lo;
      if (!across) continue;
      if (side === 'left' && r.left < line + HINT_DEPTH_PX && r.right > line) { line = r.right + PANEL_GAP_PX; moved = true; }
      else if (side === 'right' && r.right > line - HINT_DEPTH_PX && r.left < line) { line = r.left - PANEL_GAP_PX; moved = true; }
      else if (side === 'top' && r.top < line + HINT_DEPTH_PX && r.bottom > line) { line = r.bottom + PANEL_GAP_PX; moved = true; }
      else if (side === 'bottom' && r.bottom > line - HINT_DEPTH_PX && r.top < line) { line = r.top - PANEL_GAP_PX; moved = true; }
    }
    if (!moved) break;
  }
  return line;
}

/** Where a hint's arrow button has its middle, from the hint's point on the edge (edgeHints.css). */
export function buttonCentre(side: Side, p: Pt): Pt {
  const d = HINT_DEPTH_PX / 2 - 1;
  switch (side) {
    case 'left': return { x: p.x + d, y: p.y };
    case 'right': return { x: p.x - d, y: p.y };
    case 'top': return { x: p.x, y: p.y + d };
    default: return { x: p.x, y: p.y - d };
  }
}

/** A hint's button keeps this far (CSS px, middle to middle) from a lit thing in view, so it never covers one. */
export const BUTTON_CLEAR_PX = 36;

/**
 * The place along the edge for a hint wanted at `along`: there, unless its button would lie on a
 * lit thing in view (`lit`, page points; owner, after a game on a phone: the arrow sat on a lit
 * piece at the edge and took its tap); then the nearest place along the edge, in steps, where it
 * would not, between `lo` and `hi`; if there is none, where it was wanted.
 */
export function clearAlong(side: Side, along: number, point: (along: number) => Pt, lit: readonly Pt[], lo: number, hi: number): number {
  if (lit.length === 0) return along;
  const clear = (a: number): boolean => {
    const c = buttonCentre(side, point(a));
    return lit.every(p => Math.hypot(p.x - c.x, p.y - c.y) >= BUTTON_CLEAR_PX);
  };
  if (clear(along)) return along;
  for (let k = 1; k <= 6; k++) {
    for (const a of [along + k * 20, along - k * 20]) if (a >= lo && a <= hi && clear(a)) return a;
  }
  return along;
}

/** The point on the edge where a hint on `side` at `along` sits (page CSS px), clear of `boxes`; never past the middle of `free`. */
export function hintPoint(side: Side, along: number, area: FreeArea, boxes: readonly Rect[]): Pt {
  const f = area.free;
  const line = edgeLine(side, along, area.base, boxes);
  const mx = (f.left + f.right) / 2, my = (f.top + f.bottom) / 2;
  switch (side) {
    case 'left': return { x: Math.min(line, mx), y: along };
    case 'right': return { x: Math.max(line, mx), y: along };
    case 'top': return { x: along, y: Math.min(line, my) };
    default: return { x: along, y: Math.max(line, my) };
  }
}

const inside = (p: Pt, r: Rect): boolean => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;

/**
 * Whether point `p` counts as out of view: beyond the area's base, or under a floating panel. A
 * point whose hint is shown (`wasOut`) is in view again the moment it is `marginPx` inside the base
 * and clear of every panel; a point in view goes out of view only once it is `hysteresisPx` beyond
 * that (or as deep under a panel), so a point resting at a border does not flicker.
 */
export function isOut(p: Pt, area: FreeArea, wasOut: boolean, o: EdgeOpts = DEFAULT_OPTS): boolean {
  const inner = shrink(area.base, o.marginPx);
  if (distanceOutside(p, wasOut ? inner : shrink(inner, -o.hysteresisPx)) > 0) return true;
  const d = wasOut ? -o.marginPx : o.hysteresisPx;
  return area.panels.some(r => inside(p, shrink(r, d)));
}

/**
 * Where the direction from the middle of `free` to `p` meets the area's edge: the side, and the
 * position along that edge (x for the top and bottom edges, y for the left and right), kept
 * `endPadPx` from the ends of the edge (the middle of the edge when it is shorter than that).
 */
export function edgePoint(p: Pt, free: Rect, endPadPx: number = EDGE.endPadPx): { side: Side; along: number } {
  const cx = (free.left + free.right) / 2, cy = (free.top + free.bottom) / 2;
  const hw = Math.max(0, (free.right - free.left) / 2), hh = Math.max(0, (free.bottom - free.top) / 2);
  const dx = p.x - cx, dy = p.y - cy;
  const tx = dx !== 0 ? hw / Math.abs(dx) : Infinity;
  const ty = dy !== 0 ? hh / Math.abs(dy) : Infinity;
  if (tx === Infinity && ty === Infinity) return { side: 'bottom', along: cx };
  const clampAlong = (v: number, lo: number, hi: number): number =>
    hi - lo <= endPadPx * 2 ? (lo + hi) / 2 : Math.min(hi - endPadPx, Math.max(lo + endPadPx, v));
  if (tx <= ty) return { side: dx < 0 ? 'left' : 'right', along: clampAlong(cy + dy * tx, free.top, free.bottom) };
  return { side: dy < 0 ? 'top' : 'bottom', along: clampAlong(cx + dx * ty, free.left, free.right) };
}

/** One thing that may need a hint: its key, where it is on the screen (null: not on the table) and what it is. */
export interface EdgeInput<T> { readonly key: string; readonly p: Pt | null; readonly item: T }

/** One out-of-view thing placed on the edge; `dist`: how far it lies outside the free area. */
export interface EdgeEntry<T> { readonly key: string; readonly side: Side; readonly along: number; readonly dist: number; readonly p: Pt; readonly item: T }

/** Hints on one side merged into one: its place along the edge, its members, and the nearest of them. */
export interface EdgeCluster<T> {
  readonly side: Side;
  readonly along: number;
  readonly entries: readonly EdgeEntry<T>[];
  readonly nearest: EdgeEntry<T>;
}

const SIDES: readonly Side[] = ['left', 'right', 'top', 'bottom'];

/**
 * Hints on one side whose places along the edge are closer than `gap(side)` merge (in a chain: a
 * run of hints each close to the next is one); the merged hint sits in the middle of its run.
 */
export function cluster<T>(entries: readonly EdgeEntry<T>[], gap: (side: Side) => number): EdgeCluster<T>[] {
  const out: EdgeCluster<T>[] = [];
  for (const side of SIDES) {
    const list = entries.filter(e => e.side === side).sort((a, b) => a.along - b.along || a.key.localeCompare(b.key));
    let run: EdgeEntry<T>[] = [];
    const flush = (): void => {
      if (run.length === 0) return;
      const nearest = run.reduce((a, b) => (b.dist < a.dist ? b : a));
      out.push({ side, along: (run[0]!.along + run[run.length - 1]!.along) / 2, entries: run, nearest });
      run = [];
    };
    for (const e of list) {
      if (run.length > 0 && e.along - run[run.length - 1]!.along >= gap(side)) flush();
      run.push(e);
    }
    flush();
  }
  return out;
}

/**
 * The hints for `items` in `area`: which keys are out of view now (pass it back as `wasOut` next
 * time, for the hysteresis) and the merged hints, on the edge of `area.free`.
 */
export function edgeHints<T>(
  items: readonly EdgeInput<T>[], area: FreeArea, wasOut: ReadonlySet<string>, gap: (side: Side) => number, o: EdgeOpts = DEFAULT_OPTS,
): { out: Set<string>; clusters: EdgeCluster<T>[] } {
  const out = new Set<string>();
  const entries: EdgeEntry<T>[] = [];
  const free = area.free;
  if (free.right - free.left < 1 || free.bottom - free.top < 1) return { out, clusters: [] };
  for (const it of items) {
    if (!it.p || !Number.isFinite(it.p.x) || !Number.isFinite(it.p.y)) continue;
    if (!isOut(it.p, area, wasOut.has(it.key), o)) continue;
    // Under a panel that is too big to cut away (freeArea.ts keeps it): no edge points that way.
    if (inside(it.p, free)) continue;
    out.add(it.key);
    const e = edgePoint(it.p, free, o.endPadPx);
    entries.push({ key: it.key, side: e.side, along: e.along, dist: distanceOutside(it.p, free), p: it.p, item: it.item });
  }
  return { out, clusters: cluster(entries, gap) };
}

/**
 * Where a glide puts a target now at `p`: the nearest point at least `landInsetPx` (or `landShare`
 * of the area's size, whichever is more, never past its middle) inside the free area, so the view
 * moves as little as it can and the target ends up well inside.
 */
export function landingPoint(p: Pt, free: Rect, inset: number = EDGE.landInsetPx, share: number = EDGE.landShare): Pt {
  const w = Math.max(0, free.right - free.left), hh = Math.max(0, free.bottom - free.top);
  const mx = Math.min(Math.max(inset, w * share), w / 2), my = Math.min(Math.max(inset, hh * share), hh / 2);
  return { x: Math.min(free.right - mx, Math.max(free.left + mx, p.x)), y: Math.min(free.bottom - my, Math.max(free.top + my, p.y)) };
}

/** How long the glide from `a` to `b` (screen points) takes. */
export function glideTime(a: Pt, b: Pt): number {
  return Math.round(Math.min(EDGE.glideMaxMs, Math.max(EDGE.glideMinMs, Math.hypot(b.x - a.x, b.y - a.y) / EDGE.glidePxPerMs)));
}

/**
 * The glow's colour: the board's highlight colour, lightened (mixed with white) when it is dark,
 * so a blue glow still shows against the dark wood. `#rrggbb` in, `#rrggbb` out.
 */
export function glowColor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const lin = (c: number): number => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const lum = 0.2126 * lin(rgb[0]!) + 0.7152 * lin(rgb[1]!) + 0.0722 * lin(rgb[2]!);
  // Dark colours (blue, purple, green, red) get up to 45 % white; light ones stay as they are.
  const t = lum >= 0.3 ? 0 : Math.min(0.45, (0.3 - lum) * 2);
  const mix = rgb.map(c => Math.round(c + (255 - c) * t));
  return `#${mix.map(c => c.toString(16).padStart(2, '0')).join('')}`;
}

/** The most important of these symbols (SYMBOL_ORDER). */
export function topSymbol(list: readonly TileSymbol[]): TileSymbol | null {
  let best: TileSymbol | null = null;
  for (const s of list) if (best === null || SYMBOL_ORDER.indexOf(s) < SYMBOL_ORDER.indexOf(best)) best = s;
  return best;
}

const DIR_WORDS: Record<Side, string> = { left: 'to the left', right: 'to the right', top: 'above', bottom: 'below' };

/** Replay a glow's pulse from its first beat: a fresh bar starts the CSS animation again. */
export function restartPulse(glow: Element): void {
  const bar = glow.querySelector('.bar');
  if (!bar || typeof (bar as { replaceWith?: unknown }).replaceWith !== 'function') return;
  bar.replaceWith(h('span', { class: 'bar' }));
}

/** The accessible name of a glow's arrow button. */
export function glowLabel(side: Side, count: number): string {
  return count > 1 ? `Show the nearest of ${count} highlighted places ${DIR_WORDS[side]}` : `Show the highlighted place ${DIR_WORDS[side]}`;
}

/** The accessible name of a round-end chip. */
export function chipLabel(side: Side, symbols: readonly TileSymbol[], count: number): string {
  const kinds = SYMBOL_ORDER.filter(s => symbols.includes(s)).map(s => SYMBOL_WORDS[s]);
  const what = kinds.length > 0 ? ` where you can ${kinds.join(' or ')}` : '';
  return count > 1 ? `Show the nearest of ${count} buildings ${DIR_WORDS[side]}${what}` : `Show the building ${DIR_WORDS[side]}${what}`;
}

// ── What to hint at, from the game screen's context ──────────────────────────────────────────────

/** A round-end symbol row to show as a chip: its building and the symbols lit for the player. */
export interface ChipSource { readonly pieceId: string; readonly symbols: readonly TileSymbol[] }

/** What the hints are about: the lit targets (glows), the round-end symbols (chips), and the glow's colour. */
export interface EdgeFeed { readonly glows: readonly Target[]; readonly chips: readonly ChipSource[]; readonly color: string }

/**
 * The hints' sources now: nothing while the picture catches up; round-end symbols lit for the
 * player when their pills are shown (symbolPills.ts: not while a menu, a list of choices or the
 * tray chooser is open), and every other lit target as a glow (a building with a chip gets no glow).
 */
export function edgeFeed(ctx: Ctx, seatHex: string): EdgeFeed | null {
  const v = ctx.view;
  if (ctx.busy) return null;
  const lit = (v.tileSymbols ?? []).filter(r => r.symbols.length > 0);
  const rows = v.menu || v.choices || chooserOpen(v) ? [] : lit;
  // A building with symbols never glows at the edge, also while its chip is put away (a menu open).
  const chipIds = new Set(lit.map(r => r.pieceId));
  const glows = v.targets.filter(t => !('pieceId' in t) || !chipIds.has(t.pieceId));
  if (glows.length === 0 && rows.length === 0) return null;
  return { glows, chips: rows.map(r => ({ pieceId: r.pieceId, symbols: r.symbols })), color: glowColor(seatHex) };
}

/**
 * While the player chooses a belt's start or end point (`choosingPoints`: Lay a belt, or a planned
 * route, whose taps on points plan another), every free connection point is lit, so glows for them
 * would mean little: none is shown, nor one for the Leverage deck (lit then only so that buying a
 * card keeps the belt tool open), except for what Tutorial mode marks (`marked`: its line's start
 * or far end, a single belt's point), which keeps its hint when it is out of view. Outside those
 * steps nothing changes.
 */
export function withoutPointGlows(feed: EdgeFeed | null, choosingPoints: boolean, marked: readonly Target[]): EdgeFeed | null {
  if (!feed || !choosingPoints) return feed;
  const keep = new Set(marked.map(targetKey));
  const glows = feed.glows.filter(t => keep.has(targetKey(t)));
  if (glows.length === feed.glows.length) return feed;
  return glows.length === 0 && feed.chips.length === 0 ? null : { ...feed, glows };
}

// ── The DOM part ──────────────────────────────────────────────────────────────────────────────────

export interface EdgeDeps {
  /** Where a target is on the page (CSS px, also when off the screen), or null when it is not on the table. */
  point(t: Target): Pt | null;
  /** Glide the camera so target `t` comes to page point `to`; returns the glide's time (ms), 0 for a jump. */
  glide(t: Target, to: Pt, ms: number): number;
  /** Animation is off (the player's speed setting or the device's reduced motion). */
  still(): boolean;
  /** A glide started by a hint has ended (the interface places its floating panels again). */
  settled?(): void;
}

interface Node {
  readonly el: HTMLElement;
  readonly btn: HTMLButtonElement;
  /** What the hint shows now, to write the DOM only when it changes. */
  key: string;
  /** Where it is now. */
  pos: string;
  on: boolean;
  target: Target | null;
  p: Pt | null;
}

interface GlowItem { readonly t: Target }
interface ChipItem { readonly t: Target; readonly symbols: readonly TileSymbol[] }
/** Where a hint on a side at a place along it sits on the page. */
type EdgeAt = (side: Side, along: number) => Pt;

/** The layer of edge hints over the table (under the interface panels). */
export class EdgeHints {
  readonly el: HTMLElement = h('div', { class: 'tg-edge', attrs: { 'aria-label': 'Highlighted places out of view', role: 'group' } });
  private feed: EdgeFeed | null = null;
  private glowItems: { key: string; item: GlowItem }[] = [];
  private chipItems: { key: string; item: ChipItem }[] = [];
  private area: FreeArea | null = null;
  private origin: Pt = { x: 0, y: 0 };
  private wasOut: Set<string> = new Set();
  private readonly glows: Node[] = [];
  private readonly chips: Node[] = [];
  /** A glide started by a hint runs until then (performance.now ms): no hints meanwhile. */
  private quietUntil = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly deps: EdgeDeps) {}

  /**
   * What to hint at and where the free area is (page CSS px), with the layer's own top-left corner
   * on the page; called when the interface redraws or the window changes, not per frame.
   */
  set(feed: EdgeFeed | null, area: FreeArea, origin: Pt): void {
    if (feed !== this.feed) {
      const prevG = this.feed?.glows, prevC = this.feed?.chips;
      this.feed = feed;
      if (feed?.glows !== prevG) this.glowItems = (feed?.glows ?? []).map(t => ({ key: targetKey(t), item: { t } }));
      if (feed?.chips !== prevC) {
        this.chipItems = (feed?.chips ?? []).map(c => ({ key: `sym:${c.pieceId}`, item: { t: { kind: 'piece', pieceId: c.pieceId }, symbols: c.symbols } }));
      }
      if (feed) this.el.style.setProperty('--hint', feed.color);
    }
    this.area = area;
    this.origin = origin;
    this.el.classList.toggle('still', this.deps.still());
    this.frame();
  }

  /** Follow the camera: called after every table frame (and by set). */
  frame(): void {
    const feed = this.feed, area = this.area;
    const quiet = performance.now() < this.quietUntil;
    if (!feed || !area || quiet) {
      if (!quiet) this.wasOut = new Set();
      this.hideFrom(this.glows, 0);
      this.hideFrom(this.chips, 0);
      return;
    }
    const glowIn = this.glowItems.map(g => ({ key: g.key, p: this.deps.point(g.item.t), item: g.item }));
    const chipIn = this.chipItems.map(c => ({ key: c.key, p: this.deps.point(c.item.t), item: c.item }));
    const g = edgeHints(glowIn, area, this.wasOut, () => EDGE.clusterPx);
    const c = edgeHints(chipIn, area, this.wasOut, (s) => (s === 'top' || s === 'bottom' ? EDGE.chipGapTopPx : EDGE.chipGapSidePx));
    this.wasOut = new Set([...g.out, ...c.out]);
    const boxes = area.keepClear ? [...area.panels, ...area.keepClear] : area.panels;
    // Lit things in view: a hint's button moves along its edge rather than lie on one (clearAlong).
    const seen: Pt[] = [];
    for (const i of glowIn) if (i.p && !g.out.has(i.key)) seen.push(i.p);
    for (const i of chipIn) if (i.p && !c.out.has(i.key)) seen.push(i.p);
    const f = area.free;
    const at = (side: Side, along: number): Pt => {
      const across = side === 'top' || side === 'bottom';
      const lo = (across ? f.left : f.top) + EDGE.endPadPx, hi = (across ? f.right : f.bottom) - EDGE.endPadPx;
      const a = clearAlong(side, along, x => hintPoint(side, x, area, boxes), seen, lo, hi);
      return hintPoint(side, a, area, boxes);
    };
    g.clusters.forEach((cl, i) => this.showGlow(i, cl, at));
    this.hideFrom(this.glows, g.clusters.length);
    c.clusters.forEach((cl, i) => this.showChip(i, cl, at));
    this.hideFrom(this.chips, c.clusters.length);
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.el.remove();
  }

  private node(list: Node[], make: () => { el: HTMLElement; btn: HTMLButtonElement }, i: number): Node {
    let n = list[i];
    if (!n) {
      const m = make();
      n = { el: m.el, btn: m.btn, key: '', pos: '', on: false, target: null, p: null };
      const node = n;
      m.btn.addEventListener('click', (e) => { e.stopPropagation(); this.go(node); });
      list.push(n);
      this.el.append(n.el);
    }
    return n;
  }

  /** Put hint `n` at its point on the edge (`at` gives page px; written relative to the layer) and show it. */
  private place(n: Node, side: Side, along: number, at: EdgeAt): void {
    const xy = at(side, along);
    const pos = `translate(${Math.round(xy.x - this.origin.x)}px, ${Math.round(xy.y - this.origin.y)}px)`;
    if (pos !== n.pos) { n.pos = pos; n.el.style.transform = pos; }
    if (!n.on) { n.on = true; n.el.classList.add('on'); n.btn.tabIndex = 0; }
  }

  private showGlow(i: number, cl: EdgeCluster<GlowItem>, at: EdgeAt): void {
    const n = this.node(this.glows, () => {
      const btn = h('button', { class: 'tg-edgebtn', attrs: { type: 'button', tabindex: '-1' } }, h('span', { class: 'dot' }, icon('chevron'))) as HTMLButtonElement;
      return { el: h('div', { class: 'tg-edgeglow' }, h('span', { class: 'bar' }), btn), btn };
    }, i);
    const key = `${cl.side}|${cl.entries.length}`;
    if (key !== n.key) {
      // A glow that stays on while it moves to another edge or another count pulses again from the
      // start: its pulse is a CSS animation of a few beats (edgeHints.css), which a new bar replays.
      if (n.on && n.key !== '') restartPulse(n.el);
      n.key = key;
      n.el.dataset.side = cl.side;
      const label = glowLabel(cl.side, cl.entries.length);
      n.btn.setAttribute('aria-label', label);
      n.btn.title = label;
    }
    n.target = cl.nearest.item.t;
    n.p = cl.nearest.p;
    this.place(n, cl.side, cl.along, at);
  }

  private showChip(i: number, cl: EdgeCluster<ChipItem>, at: EdgeAt): void {
    const n = this.node(this.chips, () => {
      const btn = h('button', { class: 'tg-edgechip', attrs: { type: 'button', tabindex: '-1' } }) as HTMLButtonElement;
      return { el: h('div', { class: 'tg-edgechipw' }, btn), btn };
    }, i);
    const symbols = [...new Set(cl.entries.flatMap(e => e.item.symbols))];
    const top = topSymbol(symbols);
    const key = `${cl.side}|${cl.entries.length}|${top ?? ''}|${symbols.join(',')}`;
    if (key !== n.key) {
      n.key = key;
      n.el.dataset.side = cl.side;
      const label = chipLabel(cl.side, symbols, cl.entries.length);
      n.btn.setAttribute('aria-label', label);
      n.btn.title = label;
      n.btn.replaceChildren(h('span', { class: 'pill' },
        top ? icon(SYMBOL_ICON[top], undefined, `ic tg-sym s-${top}`) : null,
        cl.entries.length > 1 ? h('span', { class: 'n', text: `×${cl.entries.length}` }) : null,
        h('span', { class: 'caret' })));
    }
    n.target = cl.nearest.item.t;
    n.p = cl.nearest.p;
    this.place(n, cl.side, cl.along, at);
  }

  private hideFrom(list: Node[], from: number): void {
    for (let i = from; i < list.length; i++) {
      const n = list[i]!;
      if (!n.on) continue;
      n.on = false;
      n.el.classList.remove('on');
      n.btn.tabIndex = -1;
      // Keyboard focus on a hint that goes would be lost: it goes back to the page.
      if (document.activeElement === n.btn) n.btn.blur();
    }
  }

  /** A hint tapped: glide to its nearest place; no hints until the glide has ended. */
  private go(n: Node): void {
    const area = this.area;
    if (!n.on || !n.target || !n.p || !area) return;
    const to = landingPoint(n.p, area.free);
    const ms = this.deps.glide(n.target, to, this.deps.still() ? 0 : glideTime(n.p, to));
    this.quietUntil = performance.now() + ms;
    this.wasOut = new Set();
    this.frame();
    if (this.timer) clearTimeout(this.timer);
    // The table draws no frames once the camera rests: look again just after the glide.
    this.timer = setTimeout(() => { this.timer = null; this.frame(); this.deps.settled?.(); }, ms + 40);
  }
}
