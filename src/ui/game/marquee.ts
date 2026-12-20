// Text that does not fit its box (a crowded phone chip's name or status line) scrolls sideways
// so all of it can be read: there and back at about 35 px a second, with a pause at each end,
// MARQUEE_PASSES times, then it rests at its start. New text (other
// than a countdown's digits) gets its full passes from the start, also mid-scroll; rested text
// scrolls again after the player's next tap or key: a phone left waiting does not
// keep its screen redrawing for ever (battery, 2026-12-20). Only text that is actually cut moves;
// text that fits stays still. Without motion
// (the device's reduced-motion setting, or the game's Animation setting off) nothing moves: the
// text wraps onto a second line when its chip has room for one, and stays cut otherwise (the
// full text is in the player's details).
//
// Markup: an outer box `.mq` (clips, as before) around one inline `.mq-in` holding the text.
// After each render the table calls syncMarquees(); measuring needs the laid-out page.

import type { Child } from '../dom';
import { h } from '../dom';

/** Scrolling speed, in px a second. */
export const MARQUEE_SPEED = 35;
/** How long the text rests at each end, in ms. */
export const MARQUEE_PAUSE_MS = 1200;
/** The shortest time one way takes, in ms. */
export const MARQUEE_MIN_MOVE_MS = 1000;
/** Text cut by less than this (px) is left as it is (a sub-pixel rounding, not a cut). */
const MIN_OVERFLOW = 2;
/** A countdown in the text changes its width a little each second: a change this small (px) keeps the running scroll. */
const KEEP_WITHIN = 4;
/** Times the text goes there and back before it rests at its start. */
export const MARQUEE_PASSES = 3;

export type MarqueeMode = 'still' | 'scroll' | 'nomotion';

/** Pure: what text cut by `overflow` px does, with or without motion allowed. */
export function marqueeMode(overflow: number, motion: boolean): MarqueeMode {
  if (overflow < MIN_OVERFLOW) return 'still';
  return motion ? 'scroll' : 'nomotion';
}

/** Pure: the length of one pass (there, or back) for a scroll of `distance` px, with its rests. */
export function marqueeTiming(distance: number): { duration: number; rest: number } {
  // A short way is travelled slower, so a few pixels glide rather than twitch.
  const move = Math.max(MARQUEE_MIN_MOVE_MS, (distance / MARQUEE_SPEED) * 1000);
  const half = MARQUEE_PAUSE_MS / 2; // each pass rests half the pause at each end; passes meet, so the ends rest the whole pause
  const duration = Math.round(move + 2 * half);
  return { duration, rest: half / duration };
}

/** A text box that scrolls when its text does not fit (classes: e.g. 'st', 'nm'). */
export function marqueeText(cls: string, children: Child[] | Child, attrs: Record<string, string> = {}): HTMLElement {
  return h('span', { class: `${cls} mq`, attrs }, h('span', { class: 'mq-in' }, children));
}

interface Running {
  distance: number;
  /** The text without its digits (a countdown's ticking is not a new text). */
  words: string;
  /** When the scroll ends and the text rests (page clock, ms). */
  endsAt: number;
  anim: { cancel(): void };
}
const running = new WeakMap<Element, Running>();

/** The last tap or key anywhere on the page (page clock, ms): rested text scrolls again after one. */
let lastInputAt = -Infinity;
let watching = false;
function watchInput(): void {
  if (watching) return;
  watching = true;
  try {
    const note = (): void => { lastInputAt = performance.now(); };
    window.addEventListener('pointerdown', note, { capture: true, passive: true });
    window.addEventListener('keydown', note, { capture: true, passive: true });
  } catch { /* no window (tests) */ }
}

/** For tests: a tap or key at `at` (page clock, ms). */
export function noteMarqueeInput(at: number): void {
  lastInputAt = at;
}

const wordsOf = (text: string): string => text.replace(/\d+/g, '#');

/** The animation (Web Animations) of one scroll: there and back MARQUEE_PASSES times, resting at each end and finally at the start. */
function startScroll(inner: HTMLElement, distance: number, words: string, now: number): Running {
  const { duration, rest } = marqueeTiming(distance);
  const at = (x: number): Keyframe => ({ transform: `translateX(${x}px)` });
  const iterations = MARQUEE_PASSES * 2;
  const anim = inner.animate(
    [{ ...at(0), offset: 0 }, { ...at(0), offset: rest, easing: 'ease-in-out' }, { ...at(-distance), offset: 1 - rest }, { ...at(-distance), offset: 1 }],
    { duration, iterations, direction: 'alternate' },
  );
  return { distance, words, endsAt: now + duration * iterations, anim };
}

function stopScroll(inner: Element): void {
  running.get(inner)?.anim.cancel();
  running.delete(inner);
}

/**
 * Measure one marquee box and set it scrolling, wrapping or still. Returns what it did.
 * A scroll already running on the same element carries on when the text's overflow barely changed.
 * A scroll that has ended starts again when the text's words changed or the player has tapped
 * since it ended. `now`: the page clock (ms).
 */
export function syncMarquee(box: HTMLElement, motion: boolean, now: number = performance.now()): MarqueeMode {
  const inner = box.querySelector<HTMLElement>('.mq-in');
  if (!inner) return 'still';
  // The whole text as the box's name: what is cut or moving can still be read out or hovered.
  const full = (box.textContent ?? '').trim();
  if (full && box.getAttribute('title') !== full) box.setAttribute('title', full);
  box.classList.remove('mq-wrap');
  // Widths from the boxes themselves: the moving text's transform shifts it but never changes its
  // width (a scroll width would shrink as the text moves left).
  const overflow = inner.getBoundingClientRect().width - box.getBoundingClientRect().width;
  const mode = marqueeMode(overflow, motion);
  box.classList.toggle('mq-on', mode === 'scroll');
  if (mode !== 'scroll') {
    stopScroll(inner);
    if (mode === 'nomotion') tryWrap(box);
    return mode;
  }
  const distance = Math.ceil(overflow) + 2;
  const words = wordsOf(full);
  const cur = running.get(inner);
  const ended = !!cur && now >= cur.endsAt;
  // New words (not only a countdown's digits) get their own full passes, also in the middle of a
  // scroll; a tap or key starts a scroll that has ended again.
  const again = !!cur && (cur.words !== words || (ended && lastInputAt >= cur.endsAt));
  if (!cur || Math.abs(cur.distance - distance) > KEEP_WITHIN || again) {
    stopScroll(inner);
    running.set(inner, startScroll(inner, distance, words, now));
  }
  return mode;
}

/** Without motion: a second line when the chip has room for it; otherwise the text stays cut. */
function tryWrap(box: HTMLElement): void {
  const chip = typeof box.closest === 'function' ? box.closest<HTMLElement>('.tg-chip') : null;
  if (!chip) return;
  box.classList.add('mq-wrap');
  const fits = box.scrollHeight <= box.clientHeight + 1 && chip.scrollHeight <= chip.clientHeight + 1;
  if (!fits) box.classList.remove('mq-wrap');
}

/** Every marquee box under `root`, after a render or a countdown tick. */
export function syncMarquees(root: ParentNode, motion: boolean): void {
  watchInput();
  const now = performance.now();
  for (const box of root.querySelectorAll<HTMLElement>('.mq')) syncMarquee(box, motion, now);
}
