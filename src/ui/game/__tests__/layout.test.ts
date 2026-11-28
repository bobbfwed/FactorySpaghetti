// The game screen's layout rules that can be checked without a browser: where the Tip card goes
// (never over another panel, tab or button), the room the player plates leave for the buttons at the
// top right, bonus names on desktop, the "Tip" label near the top, and the colour of a won pip.

import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MATERIAL_COLOR, relativeLuminance } from '../../../table/materialColors';
import { TESSERACT_PIP_FILL } from '../../icons';
import { installFakeDom, type FakeEl } from '../../guide/__tests__/fakeDom';
import { freeSpot, type Box } from '../placePreview';
import { TUTOR_CARD_SIZES, tipLabelFlips, tutorCardSpot } from '../tutor';
import { cameraButtons } from '../gameMenu';
import type { Ctx } from '../context';
import { initialUi } from '../context';

const hits = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const box = (l: number, t: number, r: number, b: number): Box => ({ left: l, top: t, right: r, bottom: b });
const css = (name: string): string => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

/** The desktop screen at width W (800 px tall), as measured in the browser at 1280 px: every panel, tab and button. */
function desk(W: number, o: { side: boolean; bankTop: boolean }): { area: Box; panels: Box[] } {
  const plates = W - (o.side ? 392 : o.bankTop ? 328 : 280);
  const panels = [
    box(16, 16, 60, 60), // menu button
    box(16, 72, 74, 264), // bonus cards
    box(84, 140, 314, 374), // turn order
    box(76, 12, plates, 82), // player plates
    box(plates - 250, 82, plates - 120, 108), // bonus labels under the last plate
    box(W - 268, 16, W - 16, 60), // Tutorial mode and camera buttons
    box(16, 540, W - 16, 592), // turn bar
    box(16, 602, W - 16, 786), // your area
  ];
  if (o.side) {
    panels.push(box(W - 376, 72, W - 16, 532)); // side panel
    panels.push(box(W - 428, 266, W - 384, 488)); // its tabs, beside it
    panels.push(box(W - 736, 338, W - 436, 524)); // the bank, at the bottom left of the panel
  } else {
    panels.push(box(W - 44, 266, W, 488)); // edge tabs
    panels.push(o.bankTop ? box(W - 316, 72, W - 16, 258) : box(W - 356, 338, W - 56, 524)); // the bank
  }
  return { area: box(16, 16, W - 16, 784), panels };
}

describe('the Tip card on desktop', () => {
  const sizes = (full: { w: number; h: number }) => (w: number, mh: number): { w: number; h: number } =>
    ({ w: w || full.w, h: mh ? Math.min(mh, full.h) : full.h + (w && w < full.w ? 40 : 0) });

  for (const W of [1024, 1280, 1440, 1600]) {
    for (const side of [false, true]) {
      it(`never covers a tab, the bank, the turn bar, the bonus cards or a chip at ${W} px${side ? ', side panel open' : ''}`, () => {
        const { area, panels } = desk(W, { side, bankTop: W > 1240 });
        const s = tutorCardSpot(sizes({ w: 340, h: 225 }), area, panels, []);
        const h = s.mh ? Math.min(s.mh, 225) : 225 + (s.w && s.w < 340 ? 40 : 0);
        const card = box(s.x, s.y, s.x + (s.w || 340), s.y + h);
        for (const p of panels) expect(hits(card, p), JSON.stringify({ card, p })).toBe(false);
        expect(card.left).toBeGreaterThanOrEqual(area.left);
        expect(card.right).toBeLessThanOrEqual(area.right);
      });
    }
  }

  it('takes the corner nearest the bottom right, left of the edge tabs', () => {
    const { area, panels } = desk(1280, { side: false, bankTop: true });
    const s = tutorCardSpot(() => ({ w: 340, h: 225 }), area, panels, []);
    expect(s.x + 340).toBeLessThanOrEqual(1280 - 44 - 8);
    expect(s.y + 225).toBeLessThanOrEqual(540 - 8);
  });

  it('becomes narrower (then shorter) only when there is no room at full size', () => {
    expect(TUTOR_CARD_SIZES[0]).toEqual([0, 0]);
    const area = box(0, 0, 600, 400);
    const blocks = [box(300, 0, 600, 400)]; // only 300 px free
    const s = tutorCardSpot((w, mh) => ({ w: w || 340, h: mh || 200 }), area, blocks, []);
    expect(s.w).toBe(280);
    expect(freeSpot(280, 200, area, blocks)).not.toBeNull();
  });

  it('and the piece/dice panel, placed after it, keeps clear of it (the two never share a spot)', () => {
    const { area, panels } = desk(1280, { side: false, bankTop: true });
    const s = tutorCardSpot(() => ({ w: 340, h: 225 }), area, panels, []);
    const card = box(s.x, s.y, s.x + 340, s.y + 225);
    const p = freeSpot(192, 190, area, [...panels, card])!;
    expect(hits(box(p.x, p.y, p.x + 192, p.y + 190), card)).toBe(false);
  });
});

describe('the top row on desktop', () => {
  let undo: () => void = () => undefined;
  beforeAll(() => { undo = installFakeDom(); });
  afterAll(() => undo());

  it('leaves room for every button at the top right (Tutorial mode, camera, guide)', () => {
    const ctx = { ui: initialUi(), camera: {}, redraw: () => undefined } as unknown as Ctx;
    const n = (cameraButtons(ctx) as unknown as FakeEl).children.length;
    expect(n).toBe(5);
    const need = 16 + n * 44 + (n - 1) * 8 + 12;
    const right = Number(/\.tg-seats \{[^}]*right: (\d+)px/.exec(css('game.css'))?.[1]);
    expect(right).toBeGreaterThanOrEqual(need);
    // Where the bank stands at the top right, the plates stop short of it too.
    const withBank = Number(/:has\(\.tg-bank\) \.tg-seats \{ right: (\d+)px/.exec(css('game.css'))?.[1]);
    expect(withBank).toBeGreaterThanOrEqual(16 + 300 + 12);
    // The edge tabs start below the bank (72 + 186 px).
    expect(Number(/\.tg-edgetabs \{[^}]*top: (\d+)px/.exec(css('game.css'))?.[1])).toBeGreaterThan(72 + 186);
  });

  it('shows the bonus names on desktop at every width (no rule turns them into letters)', () => {
    const t = css('tesseracts.css');
    expect(t).not.toMatch(/\.tg-bscard \.nm \{ display: none/);
    expect(t).not.toMatch(/\.tg-seats[^{]*\.tg-blabel \.nm \{ display: none/);
    // The bonus cards sit in the left column, left of the plates (which start at 76 px).
    const left = Number(/\.tg-bstrip \{[^}]*left: (\d+)px/.exec(t)?.[1]);
    const width = Number(/\.tg-bstrip \{[^}]*width: (\d+)px/.exec(t)?.[1]);
    expect(left + width).toBeLessThan(76);
  });
});

describe('the "Tip" label on a marked spot', () => {
  it('goes below the ring when there is no room above it inside the table area', () => {
    expect(tipLabelFlips(100, false, 96)).toBe(true);
    expect(tipLabelFlips(200, false, 96)).toBe(false);
    // A small ring's label sits lower above it (42 px, not 54): it needs less room.
    expect(tipLabelFlips(150, true, 96)).toBe(false);
    expect(tipLabelFlips(150, false, 96)).toBe(true);
  });
});

describe('a won Tesseract pip', () => {
  const contrast = (a: string, b: string): number => {
    const [x, y] = [relativeLuminance(a), relativeLuminance(b)].sort((p, q) => q - p) as [number, number];
    return (x + 0.05) / (y + 0.05);
  };
  it('is a green that shows on the dark panels and on the light card labels (about 3:1 or more)', () => {
    expect(contrast(TESSERACT_PIP_FILL, '#141416')).toBeGreaterThanOrEqual(3);
    expect(contrast(TESSERACT_PIP_FILL, '#f6f3ec')).toBeGreaterThanOrEqual(3);
  });
  it('keeps the material ramp\'s green: between Sphere and Plate in lightness', () => {
    const l = relativeLuminance(TESSERACT_PIP_FILL);
    expect(l).toBeGreaterThan(relativeLuminance(MATERIAL_COLOR.sphere));
    expect(l).toBeLessThan(relativeLuminance(MATERIAL_COLOR.plate));
    const n = parseInt(TESSERACT_PIP_FILL.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    expect(g).toBeGreaterThan(r + 40);
    expect(g).toBeGreaterThan(b + 40);
  });
});
