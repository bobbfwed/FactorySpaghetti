// The phone's bar hidden to a strip (sheetDrag.ts, yourArea.ts phoneSheet, sheet.css): one flag
// for both ways of holding the phone, so turning it keeps the bar hidden (or shown); upright only
// the strip with its handle, sideways the panel slid off to the right but for a strip; handles
// whose names say what a tap does; the board's free area and the question card follow.

import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { atActions, harness } from '../../../play/__tests__/helpers';
import { playingRoom } from '../../../session/__tests__/helpers';
import type { PlayerId } from '../../../engine/state';
import { installFakeDom, type FakeEl } from '../../guide/__tests__/fakeDom';
import type { Ctx, UiState } from '../context';
import { initialUi } from '../context';
import { phoneSheet } from '../yourArea';
import { BAR_HIDDEN } from '../sheetDrag';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');
const sheetCss = read('../sheet.css');
const view = read('../tableGameView.ts');

/** The declarations of the first rule whose selector is exactly `sel`. */
function rule(css: string, sel: string): string {
  const i = css.indexOf(`${sel} {`);
  expect(i, sel).toBeGreaterThanOrEqual(0);
  return css.slice(css.indexOf('{', i) + 1, css.indexOf('}', i));
}

let undo: () => void;
beforeAll(() => { undo = installFakeDom(); });
afterAll(() => undo());

const { state, player } = atActions(5, 3);
function ctxFor(ui: UiState, landscape: boolean): Ctx {
  const v = harness(state, player as PlayerId).c.view;
  const room = playingRoom(state, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }, { kind: 'human', name: 'Cy' }], 0);
  return {
    ctrl: { msLeft: () => 9000, state: { cannotStore: false }, room }, room, game: state, me: player, view: v,
    play: { choose: (): void => undefined }, feel: { settings: { speed: 'normal' } }, busy: false, skip: () => undefined,
    upcomingOrder: null, ui, phone: true, landscape, redraw: () => undefined, camera: {},
  } as unknown as Ctx;
}
const fk = (x: unknown): FakeEl => x as FakeEl;

describe('one flag for both ways of holding the phone', () => {
  it('starts shown in each new game view', () => {
    expect(initialUi().sheetHidden).toBe(false);
    expect(initialUi().sheetDragging).toBe(false);
  });

  it('hidden upright: only the strip with its handle, whose name says a tap shows the tray', () => {
    const ui = { ...initialUi(), sheetHidden: true };
    const s = fk(phoneSheet(ctxFor(ui, false)));
    expect(s.className).toContain('hidden');
    expect(s.children).toHaveLength(1);
    const grab = s.children[0]!;
    expect(grab.className).toBe('tg-grab');
    expect(grab.getAttribute('aria-label')).toBe('Show your tray');
    expect(grab.dataset.sheetdrag).toBe('handle');
    expect(s.querySelector('.tg-primary')).toBeNull();
  });

  it('the same flag sideways (the phone turned): the panel with its side handle saying a tap shows it; turned back, still hidden', () => {
    const ui = { ...initialUi(), sheetHidden: true };
    const side = fk(phoneSheet(ctxFor(ui, true)));
    const grab = side.querySelector('.tg-sidegrab')!;
    expect(grab.getAttribute('aria-label')).toBe('Show your tray');
    expect(grab.getAttribute('aria-expanded')).toBe('false');
    expect(grab.dataset.sheetdrag).toBe('side');
    expect(fk(phoneSheet(ctxFor(ui, false))).className).toContain('hidden');
    // The root carries the flag for the stylesheet, whichever way the phone is held.
    expect(view).toMatch(/root\.classList\.toggle\('bar-hidden', phone && ui\.sheetHidden\)/);
  });

  it('shown: the side handle hides the panel; upright the handle at rest still opens the tray', () => {
    const ui = initialUi();
    expect(fk(phoneSheet(ctxFor(ui, true))).querySelector('.tg-sidegrab')!.getAttribute('aria-label')).toBe('Hide your tray');
    const up = fk(phoneSheet(ctxFor(ui, false)));
    expect(up.className).not.toContain('hidden');
    expect(up.querySelector('.tg-grab')!.getAttribute('aria-label')).toBe('Open your tray, cards, log, and rules');
    expect(up.querySelector('.tg-sidegrab')).toBeNull();
  });

  it('while a finger drags the hidden bar it shows its content, not the strip', () => {
    const ui = { ...initialUi(), sheetHidden: true, sheetDragging: true };
    const s = fk(phoneSheet(ctxFor(ui, false)));
    expect(s.className).not.toContain('hidden');
    expect(s.querySelector('.tg-stepline')).not.toBeNull();
  });
});

describe('how it looks and what follows it', () => {
  it('the handle is a 44 px target while the strip is slim', () => {
    expect(BAR_HIDDEN.handlePx).toBeGreaterThanOrEqual(44);
    expect(BAR_HIDDEN.stripH).toBeLessThan(BAR_HIDDEN.handlePx);
    expect(BAR_HIDDEN.stripW).toBeLessThan(BAR_HIDDEN.handlePx);
    expect(rule(sheetCss, '.tg:not(.landscape) .tg-sheet.hidden')).toMatch(/height: calc\(var\(--strip-h\) \+ env\(safe-area-inset-bottom, 0px\)\)/);
    expect(rule(sheetCss, '.tg-sidegrab')).toMatch(/width: var\(--grab-h\)/);
  });

  it('sideways the panel slides off but for the strip, the table area grows, and the panel glides (not with reduced motion)', () => {
    expect(rule(sheetCss, '.tg.landscape.bar-hidden .tg-sheet')).toMatch(/translateX\(calc\(100% - var\(--strip-w\)/);
    expect(rule(sheetCss, '.tg.landscape.bar-hidden')).toMatch(/--side-w: calc\(var\(--strip-w\) \+ var\(--handle-out\)\)/);
    expect(rule(sheetCss, '.tg.landscape.sheet-dragging .tg-sheet')).toMatch(/transition: none !important/);
    expect(sheetCss).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.tg\.landscape \.tg-sheet \{ transition: none; \} \}/);
  });

  it('upright the question card stands above the handle while the bar is hidden', () => {
    expect(rule(sheetCss, '.tg.bar-hidden:not(.landscape) .tg-hud.phone:not(.sheet-open) .tg-ask:not(.at-top)')).toMatch(/bottom: calc\(var\(--grab-h\) \+ 4px\)/);
    expect(rule(sheetCss, '.tg.bar-hidden:not(.landscape) .tg-hud.phone:not(.sheet-open) .tg-ask')).toMatch(/max-height: calc\(100% - var\(--grab-h\)/);
  });

  it('the board\'s free area (and so the edge hints) reaches down to the handle, or sideways to the strip', () => {
    expect(view).toMatch(/barHidden \? BAR_HIDDEN\.handlePx : restInUse \?\? restPx/);
    expect(view).toMatch(/const sideLeft = landscape \? sidePanelLeft\(barHidden\)/);
  });
});
