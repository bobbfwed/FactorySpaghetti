// On a phone, a question the player must answer (run a building or skip it, the supply chooser) is a
// floating card outside the bottom bar: read in full with its buttons and countdown, just above the
// closed bar, at the bottom of the screen over the open bar, or beside the side panel held
// sideways. The bar itself no longer holds it; the tag on the table only points at the building.
// The desktop keeps its prompt beside the building.

import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BoardPiece, GameState, Material, PlayerId } from '../../../engine/state';
import { active, atActions, harness } from '../../../play/__tests__/helpers';
import { playingRoom } from '../../../session/__tests__/helpers';
import { installFakeDom, type FakeEl } from '../../guide/__tests__/fakeDom';
import type { Ctx } from '../context';
import { initialUi } from '../context';
import { PHONE_TAG_ASK, askCard, askSpot, promptCards } from '../prompts';
import { phoneSheet } from '../yourArea';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');
const askCss = read('../askCard.css');
const sheetCss = read('../sheet.css');
const gameCss = read('../game.css');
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

function patchPiece(s: GameState, id: string, patch: Partial<BoardPiece>): GameState {
  return { ...s, board: s.board.map(x => (x.id === id ? { ...x, ...patch } : x)) };
}

/** Another player's turn; one of my Plate Factories activated for me (`supply`: a Sphere Factory with my teleporter on its empty input). */
function decision(supply: boolean): { s: GameState; me: PlayerId } {
  const { state } = atActions(5, 3);
  const me = state.turnOrder.find(x => x !== active(state))!;
  const piece = state.board.find(x => x.type === 'plateFact' && x.claims.some(c => c.ownerId === me))!;
  let s = state;
  if (supply) {
    s = patchPiece(s, piece.id, { type: 'sphereFact', input: { slots: [null] as (Material | null)[], teleporters: [me] }, output: { slots: [null], teleporters: [] } });
    s = { ...s, players: s.players.map((p, i) => (i === me ? { ...p, inventory: { ore: 2, plate: 2, sphere: 0, tesseract: 0 }, powerTokens: 5 } : p)) };
  } else {
    s = patchPiece(s, piece.id, { input: { slots: ['ore'], teleporters: [] }, output: { slots: [null], teleporters: [] } });
    s = { ...s, players: s.players.map((p, i) => (i === me ? { ...p, powerTokens: 5 } : p)) };
  }
  return { s: { ...s, pendingFactoryOps: [{ pieceId: piece.id, ownerId: me }] }, me };
}

function ctxFor(s: GameState, me: PlayerId, o: { phone: boolean; landscape?: boolean; open?: boolean }): Ctx {
  const v = harness(s, me).c.view;
  const room = { ...playingRoom(s, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }, { kind: 'human', name: 'Cy' }], 0), opDeadline: 16_000 };
  const ui = { ...initialUi(), sheetOpen: !!o.open };
  return {
    ctrl: { msLeft: () => 9000, state: { cannotStore: false }, room }, room, game: s, me, view: v,
    play: { choose: (): void => undefined }, feel: { settings: { speed: 'normal' } }, busy: false, skip: () => undefined,
    upcomingOrder: null, ui, phone: o.phone, landscape: !!o.landscape, redraw: () => undefined, camera: {},
  } as unknown as Ctx;
}

const fk = (x: unknown): FakeEl => x as FakeEl;

describe('the question card on a phone', () => {
  it('run it or skip it: the whole question, both buttons and the countdown, in one card', () => {
    const { s, me } = decision(false);
    const ctx = ctxFor(s, me, { phone: true });
    expect(ctx.view.prompts).toHaveLength(1);
    const card = fk(askCard(ctx));
    expect(card.className).toContain('tg-ask');
    const p = ctx.view.prompts[0]!;
    expect(card.querySelector('.t')!.textContent).toBe(p.title);
    expect(card.querySelector('.d')!.textContent).toBe(p.detail);
    const ids = card.querySelectorAll('button').map(b => b.dataset.item);
    expect(ids).toEqual(p.options.map(o => o.id));
    expect(card.querySelector('.tg-ring')).not.toBeNull();
  });

  it('the supply chooser: what it needs, my materials and one button per way to run it', () => {
    const { s, me } = decision(true);
    const ctx = ctxFor(s, me, { phone: true });
    const p = ctx.view.prompts[0]!;
    expect(p.supply).not.toBeNull();
    const card = fk(askCard(ctx));
    expect(card.querySelector('.tg-supply')).not.toBeNull();
    expect(card.querySelectorAll('button.tg-supplybtn').map(b => b.dataset.item)).toEqual(p.options.map(o => o.id));
  });

  it('the bar holds no question, closed or pulled up; the table\'s tag only points at the building', () => {
    const { s, me } = decision(false);
    for (const open of [false, true]) {
      const sheet = fk(phoneSheet(ctxFor(s, me, { phone: true, open })));
      expect(sheet.querySelectorAll('button').filter(b => (b.dataset.item ?? '').startsWith('op:'))).toEqual([]);
    }
    const tags = promptCards(ctxFor(s, me, { phone: true })).map(fk);
    expect(tags).toHaveLength(1);
    expect(tags[0]!.className).toContain('tg-asktag');
    // Not the bonus pip tags' class (tesseracts.css), which squashed it and put it off the screen.
    expect(tags[0]!.className).not.toContain('tg-ptag');
    expect(tags[0]!.querySelector('.where')!.textContent).toBe(PHONE_TAG_ASK);
    expect(tags[0]!.textContent).not.toMatch(/panel/i);
    expect(tags[0]!.querySelectorAll('button')).toHaveLength(0);
  });

  it('none on the desktop, which keeps the full prompt beside the building', () => {
    const { s, me } = decision(false);
    const ctx = ctxFor(s, me, { phone: false });
    expect(askCard(ctx)).toBeNull();
    const cards = promptCards(ctx).map(fk);
    expect(cards).toHaveLength(1);
    expect(cards[0]!.querySelectorAll('button').map(b => b.dataset.item)).toEqual(ctx.view.prompts[0]!.options.map(o => o.id));
  });

  it('none without a decision', () => {
    const { state } = atActions(5, 3);
    expect(askCard(ctxFor(state, active(state), { phone: true }))).toBeNull();
  });
});

describe('where the card stands', () => {
  it('upright: just above the closed bar (never over its big button), full width less margins', () => {
    const r = rule(askCss, '.tg-ask');
    expect(r).toMatch(/left: 8px; right: 8px;/);
    expect(r).toMatch(/bottom: calc\(var\(--sheet-rest\) \+ 8px\);/);
    expect(r).toMatch(/overflow-y: auto;/);
  });

  it('with the bar pulled up: at the bottom of the screen, on top of the bar', () => {
    const r = rule(askCss, '.tg-hud.phone.sheet-open .tg-ask');
    expect(r).toMatch(/bottom: 8px;/);
    expect(Number(/z-index: (\d+)/.exec(rule(askCss, '.tg-ask'))?.[1])).toBeGreaterThan(Number(/z-index: (\d+)/.exec(rule(gameCss, '.tg-sheet'))?.[1]));
  });

  it('held sideways: at the bottom of the table area, left of the side panel', () => {
    const r = rule(askCss, '.tg.landscape .tg-hud.phone .tg-ask');
    expect(r).toMatch(/right: calc\(var\(--side-w\) \+ 8px\);/);
    expect(r).toMatch(/bottom: 8px;/);
  });

  it('slides in, without motion when motion is reduced or animation is off', () => {
    expect(rule(askCss, '.tg-ask')).toMatch(/animation: tg-ask-in/);
    expect(askCss).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.tg-ask \{ animation: none; \} \}/);
    expect(rule(askCss, '.tg-ask.still')).toMatch(/animation: none/);
  });

  it('the board does not move when it comes: it is not cut out of the board\'s area', () => {
    const phonePanels = /const PHONE_PANELS = '([^']*)'/.exec(view)?.[1] ?? '';
    expect(phonePanels).not.toBe('');
    expect(phonePanels).not.toMatch(/tg-ask/);
  });

  it('never above the top row and the turn order, and clear of the camera buttons (real phone, 0.2.01)', () => {
    const up = rule(askCss, '.tg:not(.landscape) .tg-hud.phone:not(.sheet-open) .tg-ask');
    expect(up).toMatch(/right: 60px;/);
    expect(up).toMatch(/max-height: calc\(100% - var\(--sheet-rest\) - 8px - var\(--ask-top, 64px\)\);/);
    expect(askCss).toMatch(/\.tg\.landscape \.tg-hud\.phone \.tg-ask \{ right: calc\(var\(--side-w\) \+ 116px\); max-height: calc\(100% - 8px - var\(--ask-top, 56px\)\); \}/);
    expect(view).toMatch(/placeAskCard\(hud, /);
  });

  it('one decision: its words scroll inside the card, its buttons stay in view', () => {
    const { s, me } = decision(true);
    const card = fk(askCard(ctxFor(s, me, { phone: true })));
    expect(card.className).toContain(' one');
    const body = card.querySelector('.tg-askbody')!;
    expect(body.querySelector('.tg-supply')).not.toBeNull();
    expect(body.querySelectorAll('button')).toHaveLength(0);
    expect(rule(askCss, '.tg-ask.one .tg-askbody')).toMatch(/overflow-y: auto;/);
    expect(rule(askCss, '.tg-ask.one')).toMatch(/overflow: hidden;/);
  });
});

describe('the card keeps clear of the building it asks about where it can (askSpot)', () => {
  // A phone upright: the room for the card runs from 120 (below the turn order) to 420 (the bar).
  it('above the bar when the building is not under it there', () => {
    expect(askSpot(160, 200, 120, 420)).toBe('bottom');
    expect(askSpot(null, 200, 120, 420)).toBe('bottom');
  });
  it('at the top when it would cover the building above the bar and not there', () => {
    expect(askSpot(380, 200, 120, 420)).toBe('top');
  });
  it('above the bar when it would cover the building either way (the board never moves for it)', () => {
    expect(askSpot(300, 260, 120, 420)).toBe('bottom');
  });
});

describe('held sideways', () => {
  it('the side panel is narrower and the Control Module tray is one row that scrolls sideways', () => {
    expect(gameCss).toMatch(/\.tg\.landscape \{ --side-w: min\(300px, 36vw\); \}/);
    const tray = rule(sheetCss, '.tg.landscape .tg-modwrap.phone .tg-modtray');
    expect(tray).toMatch(/grid-auto-flow: column;/);
    expect(tray).toMatch(/grid-template-rows: var\(--m\);/);
    expect(tray).toMatch(/overflow-x: auto;/);
    expect(tray).toMatch(/touch-action: pan-x;/);
    // The cells stay 44 px.
    expect(rule(gameCss, '.tg-modwrap.phone .tg-modtray')).toMatch(/--m: 44px/);
  });
});
