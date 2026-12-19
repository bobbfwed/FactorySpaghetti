// The phone's bottom bar follows the finger (sheetDrag.ts): the height under the finger, the
// release decision (40 px or a flick), a tap that stays a tap, where a drag may start, and a drag
// that survives the interface being redrawn while the finger is down (bots move all the time).

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SHEET_DRAG, SheetDrag, attachSheetDrag, dragHeight, fingerSpeed, insetsReframe, settledInset, snapOpen, startsDrag, type Insets } from '../sheetDrag';

describe('the height under the finger', () => {
  it('follows the finger one for one, between the rest and the open height', () => {
    expect(dragHeight(230, 600, 540, 230, 730)).toBe(290);
    expect(dragHeight(230, 600, 650, 230, 730)).toBe(230);
    expect(dragHeight(230, 600, 0, 230, 730)).toBe(730);
    expect(dragHeight(730, 120, 180, 230, 730)).toBe(670);
  });
});

describe('where the bar goes on release', () => {
  it('40 px or more up opens it, 40 px or more down closes it; less leaves it as it was', () => {
    expect(snapOpen(false, -SHEET_DRAG.snapPx, 0)).toBe(true);
    expect(snapOpen(false, -(SHEET_DRAG.snapPx - 1), 0)).toBe(false);
    expect(snapOpen(true, SHEET_DRAG.snapPx, 0)).toBe(false);
    expect(snapOpen(true, SHEET_DRAG.snapPx - 1, 0)).toBe(true);
    expect(SHEET_DRAG.snapPx).toBeLessThanOrEqual(40);
  });

  it('a flick goes its way however short, and beats the distance', () => {
    expect(snapOpen(false, -12, -0.8)).toBe(true);
    expect(snapOpen(true, 12, 0.8)).toBe(false);
    // Pulled up a long way, then flicked back down: closed.
    expect(snapOpen(false, -200, 0.9)).toBe(false);
  });

  it('the finger\'s speed is measured over its last 100 ms only', () => {
    expect(fingerSpeed([{ y: 600, t: 0 }, { y: 590, t: 200 }, { y: 560, t: 250 }, { y: 540, t: 270 }])).toBeCloseTo(-50 / 70, 5);
    // Resting before it lifts: no flick.
    expect(fingerSpeed([{ y: 600, t: 0 }, { y: 560, t: 40 }, { y: 560, t: 200 }])).toBe(0);
    expect(fingerSpeed([{ y: 600, t: 0 }])).toBe(0);
  });
});

describe('one drag', () => {
  it('a press that moves less than a few pixels is a tap (the handle\'s own click toggles)', () => {
    const d = new SheetDrag(600, 230, false, 230, 730, 0);
    expect(d.move(596, 30)).toBeNull();
    expect(d.end(596, 60)).toEqual({ tap: true });
  });

  it('follows the finger once it moves, says which state it would go to, and snaps on release', () => {
    const d = new SheetDrag(600, 230, false, 230, 730, 0);
    expect(d.move(590, 50)).toEqual({ height: 240, open: false });
    expect(d.move(560, 300)).toEqual({ height: 270, open: true });
    expect(d.end(560, 500)).toEqual({ tap: false, open: true });
    const back = new SheetDrag(120, 730, true, 230, 730, 0);
    back.move(150, 100);
    expect(back.end(150, 400)).toEqual({ tap: false, open: true });
    const down = new SheetDrag(120, 730, true, 230, 730, 0);
    down.move(170, 300);
    expect(down.end(170, 600)).toEqual({ tap: false, open: false });
  });

  it('a quick short flick opens it; a cancelled press counts no flick', () => {
    const d = new SheetDrag(600, 230, false, 230, 730, 0);
    d.move(590, 8); d.move(580, 16);
    expect(d.end(578, 20)).toEqual({ tap: false, open: true });
    const c = new SheetDrag(600, 230, false, 230, 730, 0);
    c.move(590, 8); c.move(580, 16);
    expect(c.end(578, 20, true)).toEqual({ tap: false, open: false });
  });
});

describe('the board is framed to the closed bar with a margin', () => {
  it('a new bottom inset only when it differs by more than 24 px', () => {
    expect(settledInset(null, 230)).toBe(230);
    expect(settledInset(230, 250)).toBe(230);
    expect(settledInset(230, 254)).toBe(230);
    expect(settledInset(230, 255)).toBe(255);
    expect(settledInset(350, 227)).toBe(227);
  });

  it('a change of the bar\'s height moves the board only as any panel does: never for more room', () => {
    const ins = (bottom: number, top = 70): Insets => ({ top, right: 12, bottom, left: 12 });
    // The first framing (or after the screen turned) frames the board.
    expect(insetsReframe(null, ins(300))).toBe('frame');
    // The bar got smaller (another player's turn): the board stays where it is.
    expect(insetsReframe(ins(360), ins(240))).toBe('stay');
    expect(insetsReframe(ins(360), ins(360))).toBe('stay');
    // The bar got taller (the player's own actions step): only if the board would be hidden.
    expect(insetsReframe(ins(240), ins(360))).toBe('keep');
    // A panel at the top came while the bar got smaller: that side lost room, so keepInView decides.
    expect(insetsReframe(ins(360), ins(240, 120))).toBe('keep');
  });
});

// ── A small stand-in for the page: elements with closest/contains, and event targets ──

class Node0 {
  parent: Node0 | null = null;
  readonly dataset: Record<string, string> = {};
  private readonly classes = new Set<string>();
  constructor(readonly tagName: string, cls = '', data: Record<string, string> = {}, readonly role = '') {
    for (const c of cls.split(' ').filter(Boolean)) this.classes.add(c);
    Object.assign(this.dataset, data);
  }
  get classList(): { contains(c: string): boolean } { return { contains: (c: string): boolean => this.classes.has(c) }; }
  add(child: Node0): Node0 { child.parent = this; return child; }
  matches(sel: string): boolean {
    return sel.split(',').map(s => s.trim()).some((s) => {
      if (s === '[data-sheetdrag]') return 'sheetdrag' in this.dataset;
      if (s === '[role="button"]') return this.role === 'button';
      if (s.startsWith('.')) return this.classes.has(s.slice(1));
      return this.tagName === s;
    });
  }
  closest(sel: string): Node0 | null {
    return this.matches(sel) ? this : this.parent?.closest(sel) ?? null;
  }
  contains(other: Node0 | null): boolean {
    for (let n = other; n; n = n.parent) if (n === this) return true;
    return false;
  }
  getBoundingClientRect(): { height: number } { return { height: 230 }; }
}

/** The closed bar: handle, step line, middle (instruction), strip, the big button. */
function closedBar(): { sheet: Node0; grab: Node0; step: Node0; instr: Node0; mid: Node0; strip: Node0; primary: Node0 } {
  const sheet = new Node0('div', 'tg-sheet');
  const grab = sheet.add(new Node0('button', 'tg-grab', { sheetdrag: 'handle' }));
  const step = sheet.add(new Node0('div', 'tg-stepline', { sheetdrag: 'header' }));
  const mid = sheet.add(new Node0('div', 'tg-sheetmid', { sheetdrag: 'header' }));
  const instr = mid.add(new Node0('div', 'tg-instr2'));
  const strip = sheet.add(new Node0('div', 'tg-strip', { sheetdrag: 'header' }));
  const act = sheet.add(new Node0('div', 'tg-sheetact'));
  const primary = act.add(new Node0('button', 'tg-primary'));
  return { sheet, grab, step, instr, mid, strip, primary };
}

describe('where a drag may start', () => {
  it('the handle, the header and the strip; not the big button; not a middle that scrolls', () => {
    const b = closedBar();
    const ok = (n: Node0): boolean => startsDrag(n as unknown as Element);
    expect(ok(b.grab)).toBe(true);
    expect(ok(b.step)).toBe(true);
    expect(ok(b.instr)).toBe(true);
    expect(ok(b.strip)).toBe(true);
    expect(ok(b.primary)).toBe(false);
    const scrolling = new Node0('div', 'tg-sheetmid scrolls', { sheetdrag: 'header' });
    expect(ok(scrolling.add(new Node0('span')))).toBe(false);
    // A button inside the header (the storage notice's "Game menu") keeps its tap.
    const store = b.mid.add(new Node0('button', 'tg-storebtn'));
    expect(ok(store)).toBe(false);
  });

  it('open: the handle and the tab row, tabs included (a tap on a tab still picks it)', () => {
    const sheet = new Node0('div', 'tg-sheet open');
    const tabs = sheet.add(new Node0('div', 'tg-tabs', { sheetdrag: 'tabs' }));
    const tab = tabs.add(new Node0('button'));
    const body = sheet.add(new Node0('div', 'tg-sheetbody'));
    expect(startsDrag(tab as unknown as Element)).toBe(true);
    expect(startsDrag(body.add(new Node0('button')) as unknown as Element)).toBe(false);
    expect(startsDrag(body as unknown as Element)).toBe(false);
  });
});

// ── The controller: listeners on the window and the root, survives a redraw mid-drag ──

type Fn = (e: unknown) => void;
class Target0 {
  private fns = new Map<string, Fn[]>();
  addEventListener(t: string, fn: Fn): void { this.fns.set(t, [...(this.fns.get(t) ?? []), fn]); }
  removeEventListener(t: string, fn: Fn): void { this.fns.set(t, (this.fns.get(t) ?? []).filter(f => f !== fn)); }
  fire(t: string, e: object): void { for (const fn of this.fns.get(t) ?? []) fn({ type: t, ...e }); }
  count(): number { return [...this.fns.values()].reduce((n, l) => n + l.length, 0); }
}

class Root0 extends Target0 {
  readonly cls = new Set<string>();
  readonly vars = new Map<string, string>();
  captured = -1;
  classList = { add: (c: string): void => { this.cls.add(c); }, remove: (c: string): void => { this.cls.delete(c); }, contains: (c: string): boolean => this.cls.has(c) };
  style = { setProperty: (k: string, v: string): void => { this.vars.set(k, v); } };
  setPointerCapture(id: number): void { this.captured = id; }
}

describe('the drag controller', () => {
  const g = globalThis as unknown as { window?: unknown; Element?: unknown };
  let before: { window: unknown; Element: unknown };
  let win: Target0;
  beforeEach(() => {
    before = { window: g.window, Element: g.Element };
    win = new Target0();
    g.window = win;
    g.Element = Node0;
  });
  afterEach(() => { g.window = before.window; g.Element = before.Element; });

  function setup(): { root: Root0; ui: { open: boolean; previews: boolean[]; settled: [boolean, boolean][] }; bar: { cur: ReturnType<typeof closedBar> }; off: () => void } {
    const root = new Root0();
    const ui = { open: false, previews: [] as boolean[], settled: [] as [boolean, boolean][] };
    const bar = { cur: closedBar() };
    const off = attachSheetDrag({
      root: root as unknown as HTMLElement,
      enabled: () => true,
      sheet: () => bar.cur.sheet as unknown as HTMLElement,
      open: () => ui.open,
      heights: () => ({ rest: 230, open: 730 }),
      preview: (o) => { ui.previews.push(o); ui.open = o; },
      settle: (o, was) => { ui.settled.push([o, was]); ui.open = o; },
    });
    return { root, ui, bar, off };
  }
  const ev = (target: unknown, y: number, t: number): object => ({ target, clientY: y, timeStamp: t, pointerId: 7, isPrimary: true, pointerType: 'touch', button: 0, preventDefault: (): void => undefined });

  it('follows the finger on the root (a property and a class the redraw never touches) and snaps open', () => {
    const { root, ui, bar } = setup();
    root.fire('pointerdown', ev(bar.cur.grab, 600, 0));
    win.fire('pointermove', ev(bar.cur.grab, 590, 100));
    expect(root.cls.has('sheet-dragging')).toBe(true);
    expect(root.vars.get('--sheet-drag')).toBe('240px');
    expect(root.captured).toBe(7);
    win.fire('pointermove', ev(root, 540, 300));
    expect(root.vars.get('--sheet-drag')).toBe('290px');
    expect(ui.previews).toEqual([true]);
    win.fire('pointerup', ev(root, 540, 500));
    expect(ui.settled).toEqual([[true, false]]);
    expect(root.cls.has('sheet-dragging')).toBe(false);
  });

  it('survives a redraw mid-drag: the bar\'s elements replaced while the finger is down', () => {
    const { root, ui, bar } = setup();
    root.fire('pointerdown', ev(bar.cur.step, 600, 0));
    win.fire('pointermove', ev(bar.cur.step, 580, 100));
    // The interface is drawn again: every element of the bar is new, the old ones are gone.
    bar.cur = closedBar();
    win.fire('pointermove', ev(root, 560, 200));
    bar.cur = closedBar();
    win.fire('pointermove', ev(root, 545, 300));
    expect(root.vars.get('--sheet-drag')).toBe('285px');
    win.fire('pointerup', ev(root, 545, 450));
    expect(ui.settled).toEqual([[true, false]]);
  });

  it('a tap stays a tap: nothing settled, the click goes through', () => {
    const { root, ui, bar } = setup();
    root.fire('pointerdown', ev(bar.cur.grab, 600, 0));
    win.fire('pointermove', ev(bar.cur.grab, 597, 40));
    win.fire('pointerup', ev(bar.cur.grab, 597, 80));
    expect(ui.settled).toEqual([]);
    expect(root.cls.has('sheet-dragging')).toBe(false);
    let stopped = false;
    win.fire('click', { target: bar.cur.grab, stopPropagation: () => { stopped = true; }, preventDefault: (): void => undefined });
    expect(stopped).toBe(false);
  });

  it('the click that follows a drag is swallowed (the handle would toggle the bar back)', () => {
    const { root, bar } = setup();
    root.fire('pointerdown', ev(bar.cur.grab, 600, 0));
    win.fire('pointermove', ev(bar.cur.grab, 540, 300));
    win.fire('pointerup', ev(root, 540, 500));
    let stopped = false;
    win.fire('click', { target: bar.cur.grab, stopPropagation: () => { stopped = true; }, preventDefault: (): void => undefined });
    expect(stopped).toBe(true);
  });

  it('a press on the big button or on another pointer does not drag; the listeners go when stopped', () => {
    const { root, ui, bar, off } = setup();
    root.fire('pointerdown', ev(bar.cur.primary, 600, 0));
    win.fire('pointermove', ev(bar.cur.primary, 500, 100));
    win.fire('pointerup', ev(bar.cur.primary, 500, 200));
    expect(ui.settled).toEqual([]);
    expect(root.cls.has('sheet-dragging')).toBe(false);
    off();
    expect(root.count() + win.count()).toBe(0);
  });
});
