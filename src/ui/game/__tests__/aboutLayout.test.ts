// The information card's layout rules that can be checked without a browser: only the middle part
// shrinks and scrolls, the footer never shrinks and stays two rows at most on a desktop and one row
// on a phone, the desktop card is capped by the room the table leaves it, the picture's names never
// wrap, and on a phone the card goes to the half of the room without the tapped part when it fits.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { phoneCardHalf } from '../aboutCard';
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
