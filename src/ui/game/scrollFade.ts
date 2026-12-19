// The phone's bar never shows text cut off in the middle of a line without a sign that there is
// more. Upright at rest, when its middle (the instruction, its countdown and notes) holds more than
// the bar's height allows, the bar stops at the bottom of a whole line (tableGameView.ts
// syncSheetRest, wholeLines) and the middle scrolls. Every part of the bar that scrolls its text
// (upright the middle, sideways the instruction) fades out at its bottom while it holds more below
// (sheet.css [data-more]); the marks are set after each redraw and whenever the part is scrolled.

/** The parts of the phone's bar that scroll their text. */
export const FADE_SELECTOR = '.tg-sheet .tg-sheetmid, .tg-sheet > .tg-instr2';

/** More than this many pixels hidden below counts as "more" (rounding leaves a pixel or so). */
const SLACK_PX = 2;

/** True when the scrolling box holds more below what it shows. */
export function moreBelow(el: Pick<HTMLElement, 'scrollHeight' | 'clientHeight' | 'scrollTop'>): boolean {
  return el.scrollHeight - el.clientHeight - el.scrollTop > SLACK_PX;
}

/** Mark (data-more="below") or unmark one scrolling part. */
export function syncFade(el: HTMLElement): void {
  if (moreBelow(el)) { if (el.dataset.more !== 'below') el.dataset.more = 'below'; } else if (el.dataset.more !== undefined) delete el.dataset.more;
}

/** Mark every scrolling part of the bar under `root`. */
export function syncScrollFades(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>(FADE_SELECTOR)) syncFade(el);
}

/** Keeps the marks right as the player scrolls (scroll events do not bubble: caught on the way down). Returns the remover. */
export function watchScrollFades(root: HTMLElement): () => void {
  const onScroll = (e: Event): void => {
    const t = e.target;
    if (t instanceof HTMLElement && t.matches(FADE_SELECTOR)) syncFade(t);
  };
  root.addEventListener('scroll', onScroll, true);
  return () => root.removeEventListener('scroll', onScroll, true);
}

/**
 * The tallest height, at most `room`, that ends at the bottom of a line (`bottoms`: where each line
 * ends, from the top of the box's content); `room` itself when no line ends within it.
 */
export function wholeLines(bottoms: readonly number[], room: number): number {
  let best = -1;
  for (const b of bottoms) if (b <= room + 0.5 && b > best) best = b;
  // Rounded down: the bar's own measures round up, and a pixel of the next line's box must not show.
  return best < 0 ? room : Math.floor(best);
}

/**
 * A box whose height the layout sets (sideways, the instruction above the buttons): when it holds
 * more than it shows, it is made a little shorter so that it ends at the bottom of a whole line.
 * Looked at again from its own height on every redraw; not while the player has scrolled it.
 */
export function snapToWholeLines(el: HTMLElement): void {
  el.style.maxHeight = '';
  if (el.scrollTop > 0 || !moreBelow(el)) return;
  const room = el.clientHeight;
  const fit = wholeLines(lineBottoms(el), room);
  if (fit < room) el.style.maxHeight = `${fit}px`;
}

/**
 * Where each line of text in a scrolling box ends, from the top of its content (px). The countdown
 * counts as one block (its chip, not its lines), so it is never shown cut either.
 */
export function lineBottoms(box: HTMLElement): number[] {
  const top = box.getBoundingClientRect().top - box.scrollTop;
  const out: number[] = [];
  const range = document.createRange();
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.textContent?.trim() || n.parentElement?.closest('.tg-countdown')) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) if (r.height > 0) out.push(r.bottom - top);
  }
  // The countdown stays at the top while the box scrolls: measured only from the top.
  if (box.scrollTop === 0) for (const c of box.querySelectorAll('.tg-countdown')) out.push(c.getBoundingClientRect().bottom - top);
  return out;
}
