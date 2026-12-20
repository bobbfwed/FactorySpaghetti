// The information card's layout rules that can be checked without a browser: only the middle part
// shrinks and scrolls, the footer never shrinks and stays two rows at most on a desktop and one row
// on a phone, the desktop card is capped by the room the table leaves it, the picture's names never
// wrap, and on a phone the card goes to the half of the room without the tapped part when it fits.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ABOUT_PEEK_PX, ABOUT_SIDE_MAX_W, aboutGlideTo, phoneCardHalf, phoneCardPlace } from '../aboutCard';
import { placeAll } from '../anchors';

const css = readFileSync(new URL('../aboutCard.css', import.meta.url), 'utf8');
const rule = (sel: string): string => {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\n)${esc} \\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`no rule ${sel}`);
  return m[1]!;
};

describe('the information card: what shrinks and what does not', () => {
  it('only the middle shrinks, from no minimum, and scrolls', () => {
    expect(rule('.tg-about > *')).toContain('flex-shrink: 0');
    expect(rule('.tg-about .body')).toMatch(/flex: 1 1 auto;[^]*min-height: 0;[^]*overflow-y: auto/);
    expect(rule('.tg-about .ft')).toContain('flex: none');
  });
  it('the desktop card is capped by its measured room', () => {
    expect(rule('.tg-about.desk')).toContain('max-height: var(--about-max');
  });
  it('the footer: links at the left, the control at the right of the first row; one row on a phone', () => {
    expect(rule('.tg-about .ft')).toContain("grid-template-areas: 'main off'");
    expect(rule('.tg-about .ft.two')).toContain("grid-template-areas: 'main main' 'also off'");
    expect(rule('.tg-about.phone .ft.two:not(.plays)')).toContain("grid-template-areas: 'main off'");
    expect(rule('.tg-about .lnk .lt')).toContain('white-space: nowrap');
    expect(rule('.tg-about-off')).toContain('white-space: nowrap');
  });
  it('a low desktop window: the compact form (one-row footer)', () => {
    expect(rule('.tg.about-tight .tg-about.desk .ft.two:not(.plays)')).toContain("grid-template-areas: 'main off'");
    expect(rule('.tg.about-tight .tg-about.desk .lnk[data-guide-link]:not(.main)')).toContain('display: none');
  });
  it('the picture never breaks a name over two lines', () => {
    expect(rule('.tg-about-fig .pc')).toContain('white-space: nowrap');
    expect(rule('.tg-about-fig .pc')).not.toContain('overflow-wrap');
  });
});

describe('a desktop card beside its part stays in its room', () => {
  it('inside the room even when the part is near the bottom', () => {
    const free = { left: 8, top: 120, right: 1000, bottom: 580 };
    const [pl] = placeAll([{ kind: 'aside', p: { x: 400, y: 560 }, w: 360, h: 440 }], { free, W: 1280, H: 720, tile: 60, phone: false });
    expect(pl!.y).toBeGreaterThanOrEqual(free.top);
    expect(pl!.y + 440).toBeLessThanOrEqual(free.bottom);
  });
});

describe('a phone card and the part tapped', () => {
  const room = { top: 100, bottom: 430 };
  it('a short card goes to the half without the tapped part', () => {
    expect(phoneCardHalf(room, 150, 380)).toBe('top');
    expect(phoneCardHalf(room, 150, 150)).toBe('bottom');
  });
  it('a card taller than half the room stays where it is, as does one whose part is not on screen', () => {
    expect(phoneCardHalf(room, 200, 380)).toBeNull();
    expect(phoneCardHalf(room, 150, null)).toBeNull();
  });
});

describe('a phone card never hides the part tapped (work package E, point 10)', () => {
  // Upright 390 x 844: the board between the top row and the bar; sideways 844 x 390: left of the side panel.
  const upright = { left: 8, right: 330, top: 130, bottom: 537 };
  const sideways = { left: 8, right: 520, top: 60, bottom: 382 };
  const inStrip = (p: { x: number; y: number }, s: { left: number; right: number; top: number; bottom: number }): boolean =>
    p.x >= s.left && p.x <= s.right && p.y >= s.top && p.y <= s.bottom;

  it('upright, a short card goes to the other half and leaves the part in view', () => {
    const pl = phoneCardPlace(upright, 150, { x: 120, y: 450 }, false);
    expect(pl.top).toBe(upright.top);
    expect(inStrip({ x: 120, y: 450 }, pl.strip!)).toBe(true);
    expect(aboutGlideTo({ x: 120, y: 450 }, pl.strip!)).toBeNull();
  });

  it('upright, a tall card is capped so a strip of board stays above it, and a part under it slides into that strip', () => {
    const pl = phoneCardPlace(upright, 380, { x: 120, y: 400 }, false);
    expect(pl.maxH).toBe(upright.bottom - upright.top - ABOUT_PEEK_PX);
    expect(pl.strip!.bottom - pl.strip!.top).toBeGreaterThanOrEqual(ABOUT_PEEK_PX - 8);
    const to = aboutGlideTo({ x: 120, y: 400 }, pl.strip!);
    expect(to).not.toBeNull();
    expect(inStrip(to!, pl.strip!)).toBe(true);
    expect(to!.x).toBe(120); // only as far as it must go
  });

  it('sideways, a narrower card stands on the side away from the part', () => {
    const left = phoneCardPlace(sideways, 300, { x: 400, y: 300 }, true);
    expect(left.left).toBe(sideways.left);
    expect(left.width).toBeLessThanOrEqual(ABOUT_SIDE_MAX_W);
    expect(left.strip!.left).toBeGreaterThan(left.left! + left.width!);
    const right = phoneCardPlace(sideways, 300, { x: 100, y: 300 }, true);
    expect(right.left! + right.width!).toBe(sideways.right);
    expect(inStrip({ x: 100, y: 300 }, right.strip!)).toBe(true);
    expect(aboutGlideTo({ x: 100, y: 300 }, right.strip!)).toBeNull();
    // A part in the middle that the card would still cover slides beside it.
    const mid = phoneCardPlace(sideways, 300, { x: 250, y: 200 }, true);
    expect(aboutGlideTo({ x: 250, y: 200 }, mid.strip!)).not.toBeNull();
  });

  it('a part not on screen: the card stands as the stylesheet puts it, nothing slides', () => {
    expect(phoneCardPlace(upright, 380, null, false).strip).toBeNull();
    expect(phoneCardPlace(sideways, 300, null, true).left).toBeNull();
  });
});
