// The discard prompt over the hand limit (RULES_CHANGES.md #62) on a phone: one tile per kind of
// card in rows of three (never a sideways scroll), the number of copies on a badge like "New", and
// the Discard button outside the part that scrolls, so it is always in view.

import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CardType } from '../../../engine/config';
import type { GameState, PlayerId } from '../../../engine/state';
import { atActions, harness } from '../../../play/__tests__/helpers';
import { playingRoom } from '../../../session/__tests__/helpers';
import { installFakeDom, type FakeEl } from '../../guide/__tests__/fakeDom';
import type { Ctx } from '../context';
import { initialUi } from '../context';
import { discardPrompt } from '../discardPrompt';

const css = readFileSync(new URL('../discardPrompt.css', import.meta.url), 'utf8');
const rule = (sel: string): string => {
  const m = new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`no rule ${sel}`);
  return m[1]!;
};

let undo: () => void;
beforeAll(() => { undo = installFakeDom(); });
afterAll(() => undo());

const HAND: CardType[] = ['shortSale', 'productionIncrease', 'shortSale', 'sinkHole', 'shortSale', 'embezzlement'];

function prompt(): FakeEl {
  const { state, player } = atActions(3, 2);
  const s: GameState = { ...state, players: state.players.map(p => (p.id === player ? { ...p, hand: HAND } : p)) };
  const view = harness(s, player as PlayerId).c.view;
  expect(view.discard).toBeTruthy();
  const room = playingRoom(s, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0);
  const ctx = { view, me: player, room, game: s, ui: initialUi(), play: { choose: (): void => undefined }, ctrl: {} } as unknown as Ctx;
  return discardPrompt(ctx) as unknown as FakeEl;
}

describe('the discard prompt', () => {
  it('one tile per kind; copies on a "×3" badge (not in the card\'s name band); the newest marked New', () => {
    const el = prompt();
    const tiles = el.querySelectorAll('button.tg-dcard');
    expect(tiles.length).toBe(4);
    const sale = tiles.find(t => t.dataset.item === 'discard:shortSale')!;
    expect(sale.querySelector('span.count')?.textContent).toBe('×3');
    expect(sale.querySelector('.band')!.querySelector('.x')).toBeNull();
    expect(tiles.filter(t => t.querySelector('span.count')).length).toBe(1);
    const newest = tiles.find(t => t.querySelector('span.new'))!;
    expect(newest.dataset.item).toBe('discard:embezzlement');
  });

  it('the cards scroll with the text (up and down only); the Discard button is outside, always in view', () => {
    const el = prompt();
    const box = el.querySelector('.tg-discard')!;
    expect(box.children.map(c => c.className)).toEqual(['body', 'tg-btnrow']);
    expect(box.querySelector('.body')!.querySelector('.cards')).not.toBeNull();
    expect(box.querySelector('.tg-btnrow')!.querySelector('button.tg-dconfirm')).not.toBeNull();
    // The scrolling part: vertical only. The grid of tiles itself never scrolls (no overflow of its own), three a row.
    expect(rule('.tg-discard .body')).toMatch(/overflow-x: hidden; overflow-y: auto;/);
    expect(rule('.tg-discard .cards')).not.toMatch(/overflow/);
    expect(rule('.tg-discard .cards')).toMatch(/grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
    expect(rule('.tg-discard .tg-btnrow')).toMatch(/flex: none/);
    // The badges stay inside the room the grid leaves round its tiles.
    const pad = /padding: (\d+)px (\d+)px/.exec(rule('.tg-discard .cards'))!;
    expect(Number(pad[1])).toBeGreaterThanOrEqual(8);
    expect(Number(pad[2])).toBeGreaterThanOrEqual(4);
    expect(rule('.tg-dcard .new, .tg-dcard .count')).toMatch(/top: -8px/);
    expect(rule('.tg-dcard .count')).toMatch(/left: -4px/);
    expect(rule('.tg-dcard .count')).toMatch(/font-size: 15px/);
  });
});
