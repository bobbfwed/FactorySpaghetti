// The Rules tab's "Leverage cards played" button opens the panel of cards played. The rules sheet
// is cached and handed out as copies (memo.ts), and a copy keeps no event handlers, so the button
// must be made outside the cached copy: this was the bug where the button opened nothing.
// The tests have no browser, so a small stand-in for the page's elements is used: like a real
// element, its copy (cloneNode) keeps attributes and children but not the event handlers.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGame } from '../../../engine';
import type { CardPlay } from '../../../session/cardPlays';
import { playingRoom } from '../../../session/__tests__/helpers';
import type { Ctx } from '../context';
import { initialUi } from '../context';
import { cachedRules } from '../memo';

class FakeText {
  constructor(public data: string) {}
  get textContent(): string { return this.data; }
  cloneNode(): FakeText { return new FakeText(this.data); }
}

class FakeEl {
  className = '';
  title = '';
  id = '';
  hidden = false;
  innerHTML = '';
  style = { cssText: '' };
  childNodes: (FakeEl | FakeText)[] = [];
  private attrs = new Map<string, string>();
  private listeners = new Map<string, ((ev: unknown) => void)[]>();
  constructor(public tagName: string) {}
  set textContent(v: string) { this.childNodes = [new FakeText(v)]; }
  get textContent(): string { return this.childNodes.map(c => c.textContent).join(''); }
  setAttribute(k: string, v: string): void { this.attrs.set(k, String(v)); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  hasAttribute(k: string): boolean { return this.attrs.has(k); }
  removeAttribute(k: string): void { this.attrs.delete(k); }
  appendChild<T extends FakeEl | FakeText>(n: T): T { this.childNodes.push(n); return n; }
  addEventListener(type: string, fn: (ev: unknown) => void): void { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  click(): void { for (const fn of this.listeners.get('click') ?? []) fn({ currentTarget: this, target: this }); }
  /** As a real element: attributes and children are copied, event handlers are not. */
  cloneNode(deep = false): FakeEl {
    const c = new FakeEl(this.tagName);
    c.className = this.className; c.title = this.title; c.id = this.id; c.hidden = this.hidden;
    c.innerHTML = this.innerHTML; c.style = { cssText: this.style.cssText };
    for (const [k, v] of this.attrs) c.setAttribute(k, v);
    if (deep) c.childNodes = this.childNodes.map(n => n.cloneNode(true));
    return c;
  }
  find(pred: (e: FakeEl) => boolean): FakeEl | null {
    if (pred(this)) return this;
    for (const n of this.childNodes) {
      const f = n instanceof FakeEl ? n.find(pred) : null;
      if (f) return f;
    }
    return null;
  }
}

const g = globalThis as unknown as { document?: unknown };
let saved: unknown;
beforeAll(() => {
  saved = g.document;
  g.document = { createElement: (tag: string): FakeEl => new FakeEl(tag), createTextNode: (t: string): FakeText => new FakeText(t) };
});
afterAll(() => { g.document = saved; });

function ctxWith(plays: CardPlay[]): { ctx: Ctx; redraws: () => number } {
  const game = { ...createGame(4, 2), cardDiscard: ['embezzlement' as const] };
  const room = { ...playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0), cardPlays: plays };
  let n = 0;
  const ctx = { room, game, me: 0, ui: initialUi(), redraw: (): void => { n++; } } as unknown as Ctx;
  return { ctx, redraws: () => n };
}

describe('the Rules tab', () => {
  it('"Leverage cards played" opens the panel, also on the second and later redraws (cached sheet)', () => {
    const { ctx, redraws } = ctxWith([{ seq: 3, seat: 1, card: 'embezzlement', how: 'Took 1 Sphere from the bank.' }]);
    for (let i = 0; i < 3; i++) {
      const tab = cachedRules(ctx) as unknown as FakeEl;
      const btn = tab.find(e => e.getAttribute('data-open') === 'plays');
      expect(btn, 'the button is in the Rules tab').not.toBeNull();
      ctx.ui.plays = null;
      btn!.click();
      expect(ctx.ui.plays).toEqual({ seq: null });
      expect(redraws()).toBe(i + 1);
    }
  });

  it('has no button while nothing has been played', () => {
    const { ctx } = ctxWith([]);
    const empty = { ...ctx, game: { ...ctx.game, cardDiscard: [] } } as Ctx;
    expect((cachedRules(empty) as unknown as FakeEl).find(e => e.getAttribute('data-open') === 'plays')).toBeNull();
  });
});
