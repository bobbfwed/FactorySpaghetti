// The bottom of the game screen keeps still (0.1.12): its outer boxes have fixed sizes in the CSS,
// the HUD carries no class that a global style changes, the phone sheet at rest fits its content up
// to a fixed most height (0.2.01) with a middle that scrolls beyond it, and the texts that live there fit it.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { W } from '../../../play/words';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');
const game = read('../game.css');
const app = read('../../app.css');
const view = read('../tableGameView.ts');

/** The declarations of the first rule whose selector is exactly `sel`. */
function rule(css: string, sel: string): string {
  const i = css.indexOf(`${sel} {`);
  expect(i, sel).toBeGreaterThanOrEqual(0);
  return css.slice(css.indexOf('{', i) + 1, css.indexOf('}', i));
}
const px = (decls: string, prop: string): number => Number(new RegExp(`(?:^|;)\\s*${prop}:\\s*(-?[\\d.]+)px`).exec(decls)?.[1]);

describe('the bottom of the game screen keeps still', () => {
  it('desktop: the turn bar and your panel have a fixed height and place', () => {
    const bar = rule(game, '.tg-turnbar'), yours = rule(game, '.tg-yours');
    expect(px(bar, 'height')).toBe(52);
    expect(px(bar, 'bottom')).toBe(208);
    expect(px(yours, 'height')).toBe(184);
    expect(px(yours, 'bottom')).toBe(14);
    // Nothing later in the file gives either of them another height or place.
    for (const sel of ['.tg-turnbar', '.tg-yours']) {
      const later = [...game.matchAll(new RegExp(`\\${sel}\\s*\\{([^}]*)\\}`, 'g'))].slice(1).map(m => m[1]!);
      for (const d of later) expect(d, sel).not.toMatch(/(^|;)\s*(height|bottom|top|min-height|max-height|margin)\s*:/);
    }
  });

  it('the HUD carries no class that the app\'s global styles give a margin, padding or font (the old "busy" lifted it 12 px)', () => {
    const cls = /class: `tg-hud ([^`]*)`/.exec(view)?.[1] ?? '';
    const names = new Set([...cls.matchAll(/'\s*([\w-]+)'/g)].map(m => m[1]!));
    expect(names.has('tg-busy')).toBe(true);
    expect(names.has('busy')).toBe(false);
    for (const n of names) {
      // A bare selector for that class anywhere in app.css (".busy", ".busy,", ".busy {").
      expect(app, n).not.toMatch(new RegExp(`(^|[\\s,}])\\.${n}(?![\\w-])`, 'm'));
    }
  });

  it('phone held upright: at rest the sheet is as tall as its content (at most 350 px or 47% of the window), gliding to a new height; the middle takes up any rest and scrolls', () => {
    expect(rule(game, '.tg:not(.landscape) .tg-sheet:not(.open)')).toMatch(/height:\s*calc\(var\(--sheet-rest\)/);
    expect(rule(game, '.tg:not(.landscape) .tg-sheet.open')).toMatch(/height:\s*calc\(100% - 100px\)/);
    expect(rule(game, '.tg')).toBeDefined();
    // The stylesheet's value until the content is measured, and the most the measured value may be (0.2.01).
    expect(game).toMatch(/--sheet-rest:\s*min\(350px, 47vh\)/);
    expect(view).toMatch(/const SHEET_REST_MAX = \{ px: 350, share: 0\.47 \}/);
    expect(view).toMatch(/root\.style\.setProperty\('--sheet-rest'/);
    // A change of height glides (not while a finger drags it).
    const sheet = read('../sheet.css');
    expect(rule(sheet, '.tg:not(.landscape) .tg-sheet')).toMatch(/transition: height 0\.2s/);
    expect(rule(sheet, '.tg.sheet-dragging:not(.landscape) .tg-sheet')).toMatch(/transition: none !important/);
    const mid = rule(game, '.tg-sheetmid');
    expect(mid).toMatch(/flex:\s*1 1 auto/);
    expect(mid).toMatch(/min-height:\s*0/);
    expect(mid).toMatch(/overflow-y:\s*auto/);
    // Every other row of the sheet keeps its size.
    expect(rule(game, '.tg-sheet > *')).toMatch(/flex:\s*none/);
    expect(px(rule(game, '.tg-stepline'), 'height')).toBe(34);
    expect(px(rule(game, '.tg-strip'), 'height')).toBe(44);
    expect(px(rule(game, '.tg-sheetact .tg-primary'), 'height')).toBe(56);
  });

  it('at 360 x 740 the instructions fit the middle: a step\'s in the fullest usual state (actions, with the quick row), a confirmation\'s without it', () => {
    // Room at rest: min(350, 47% of 740) minus the bottom padding, the handle, the step line, the
    // materials strip, the big button and the margins around the instruction; the quick row (my
    // actions step, nothing chosen) takes 50 px more.
    const rest = Math.min(350, 0.47 * 740);
    const room = rest - 14 - (44 - 12) - 34 - (44 + 10) - (2 + 56) - 8 - 6;
    const line = 15 * 1.35;
    const linesQuick = Math.floor((room - 50) / line), linesChosen = Math.floor(room / line);
    expect(linesQuick).toBeGreaterThanOrEqual(4);
    expect(linesChosen).toBeGreaterThanOrEqual(6);
    // The instructions of the controller (W entries on its instruction lines), with sample values.
    const src = readFileSync(new URL('../../../play/controller.ts', import.meta.url), 'utf8');
    const keys = new Set([...src.split('\n').filter(l => l.includes('instruction')).join('\n').matchAll(/W\.(\w+)/g)].map(m => m[1]!));
    expect(keys.size).toBeGreaterThan(30);
    const texts = [...keys].map((k) => {
      const v = (W as Record<string, unknown>)[k];
      if (typeof v === 'string') return { k, text: v };
      try { return { k, text: String((v as (...a: unknown[]) => unknown)('the second input', 'Tesseract Factory', false)) }; } catch { return { k, text: '' }; }
    });
    // 328 px of 15 px text hold at least 40 characters a line (measured in Chromium: about 47).
    const lines = (t: string): number => Math.ceil(t.length / 40);
    const longest = (list: typeof texts): string => list.reduce((a, b) => (b.text.length > a.length ? b.text : a), '');
    const step = longest(texts.filter(t => !/confirm/i.test(t.k)));
    const chosen = longest(texts);
    expect(lines(step), step).toBeLessThanOrEqual(linesQuick);
    expect(lines(chosen), chosen).toBeLessThanOrEqual(linesChosen);
    // (The one longer text, a teleporter on one input of a Sphere or Tesseract Factory, about 7
    // lines, scrolls by a line inside the middle of the sheet at its tallest.)
  });

  it('the phone countdown says the same as the desktop one in a line that fits the sheet', () => {
    const t = `${W.countdownMinePhone.prefix}59 s${W.countdownMinePhone.suffix}`;
    expect(t).toBe('Ends by itself in 59 s without a move');
    // 12.5 px bold: about 7 px a character; the sheet's text is 332 px wide.
    expect(t.length * 7.2).toBeLessThan(332);
  });
});
