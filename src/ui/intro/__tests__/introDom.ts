// A stand-in browser for the introduction's interface tests: the guide's small fake document
// (guide/__tests__/fakeDom.ts) with what the overlay, the menu and the lobby also touch (focus,
// closest, style properties, attributes for morph), a window that records its listeners, a history,
// and storage. Clicks are run through the handler table h() keeps on each element.

import { FakeEl, installFakeDom } from '../../guide/__tests__/fakeDom';

type Listener = (e: unknown) => void;

export interface FakeWorld {
  readonly body: FakeEl;
  readonly listeners: Map<string, Listener[]>;
  readonly storage: Map<string, string>;
  /** `late`: history.back() does not answer at once; the test sends the popstate with pop(). */
  readonly history: { length: number; backs: number; late: boolean };
  focused: FakeEl | null;
  /** Send a key to the window's keydown listeners; returns whether preventDefault was called. */
  key(k: string, target?: unknown): boolean;
  /** Fire the phone's Back button (a popstate). */
  pop(): void;
  restore(): void;
}

/** Press an element: run its click handler as h() registered it. */
export function click(el: FakeEl | null | undefined): void {
  if (!el) throw new Error('nothing to click');
  const on = (el as unknown as { _on?: Record<string, (e: unknown) => void> })._on;
  if (!on?.click) throw new Error(`no click handler on ${el.tagName}.${el.className}`);
  on.click({ currentTarget: el, target: el, preventDefault: () => undefined, stopPropagation: () => undefined });
}

export function installIntroDom(): FakeWorld {
  const undo = installFakeDom();
  const proto = FakeEl.prototype as unknown as Record<string, unknown>;
  const added: string[] = [];
  const add = (name: string, desc: PropertyDescriptor): void => {
    if (name in proto) return;
    Object.defineProperty(proto, name, { configurable: true, ...desc });
    added.push(name);
  };
  const world: FakeWorld = {
    body: new FakeEl('body'),
    listeners: new Map(),
    storage: new Map(),
    history: { length: 1, backs: 0, late: false },
    focused: null,
    key(k, target = null) {
      let prevented = false;
      const e = { key: k, target, preventDefault: (): void => { prevented = true; }, stopPropagation: (): void => undefined };
      for (const fn of [...(world.listeners.get('keydown') ?? [])]) fn(e);
      return prevented;
    },
    pop() { const e = {}; for (const fn of [...(world.listeners.get('popstate') ?? [])]) fn(e); },
    restore: () => undefined,
  };
  add('focus', { value(this: FakeEl) { world.focused = this; } });
  const up = (from: FakeEl, test: (e: FakeEl) => boolean): FakeEl | null => { for (let e: FakeEl | null = from; e; e = e.parentNode) if (test(e)) return e; return null; };
  add('isConnected', { get(this: FakeEl) { return up(this, e => e === world.body) !== null; } });
  add('closest', { value(this: FakeEl, sel: string) { return up(this, e => e.tagName.toLowerCase() === sel); } });
  add('prepend', { value(this: FakeEl, ...cs: (FakeEl | string)[]) { const kids = this.childNodes; this.childNodes = []; this.append(...cs); this.childNodes.push(...kids); } });
  add('attributes', { get() { return []; } });
  add('value', { value: '', writable: true });
  add('nodeType', { get() { return 1; } });
  add('replaceChild', { value(this: FakeEl, n: FakeEl, old: FakeEl) { const i = this.childNodes.indexOf(old); if (i >= 0) { old.parentNode = null; n.remove(); n.parentNode = this; this.childNodes[i] = n; } } });

  const g = globalThis as unknown as Record<string, unknown>;
  const doc = g.document as Record<string, unknown>;
  const create = doc.createElement as (t: string) => FakeEl;
  doc.createElement = (t: string): FakeEl => {
    const el = create(t);
    const style = el.style as Record<string, unknown> & { cssText: string };
    style.setProperty = (k: string, v: string): void => { style[k] = v; };
    style.getPropertyValue = (k: string): string => String(style[k] ?? '');
    return el;
  };
  const html = new FakeEl('html');
  doc.documentElement = html;
  Object.defineProperty(doc, 'activeElement', { configurable: true, get: () => world.focused });
  doc.body = world.body;
  doc.addEventListener = (): void => undefined;
  doc.removeEventListener = (): void => undefined;

  const before = { window: g.window, localStorage: g.localStorage, Node: g.Node, Element: g.Element, HTMLElement: g.HTMLElement, HTMLButtonElement: g.HTMLButtonElement };
  const win = {
    addEventListener: (t: string, fn: Listener): void => { world.listeners.set(t, [...(world.listeners.get(t) ?? []), fn]); },
    removeEventListener: (t: string, fn: Listener): void => { world.listeners.set(t, (world.listeners.get(t) ?? []).filter(x => x !== fn)); },
    history: {
      state: null,
      pushState: (): void => { world.history.length++; },
      back: (): void => { world.history.length--; world.history.backs++; if (!world.history.late) world.pop(); },
    },
    scrollTo: (): void => undefined,
  };
  g.window = win;
  g.localStorage = {
    getItem: (k: string): string | null => world.storage.get(k) ?? null,
    setItem: (k: string, v: string): void => { world.storage.set(k, v); },
    removeItem: (k: string): void => { world.storage.delete(k); },
  };
  g.Node = class { static readonly TEXT_NODE = 3; };
  g.Element = FakeEl;
  g.HTMLElement = FakeEl;
  g.HTMLButtonElement = class {};
  world.restore = (): void => {
    for (const n of added) delete proto[n];
    for (const [k, v] of Object.entries(before)) g[k] = v;
    undo();
  };
  return world;
}
