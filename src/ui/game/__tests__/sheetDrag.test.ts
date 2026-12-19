// The phone's bottom bar and side panel follow the finger and can be hidden (sheetDrag.ts): where
// the bar goes on release from each of its positions (40 px or a flick, on past halfway), a tap that
// stays a tap, where a drag may start, the side panel's drag, the bar coming back by itself when
// the game needs the player (and not otherwise), and a drag that survives the interface being
// redrawn while the finger is down (bots move all the time).

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BarDrag, SHEET_DRAG, attachSheetDrag, barNeeds, comesBack, fingerSpeed, insetsReframe, settledInset, snapStop, startsDrag, type BarMode, type BarNeeds, type Insets } from '../sheetDrag';

/** Upright: hidden (the strip), at rest, pulled up. */
const UP = [16, 230, 730];
const HIDDEN = 0, REST = 1, OPEN = 2;

describe('where the bar goes on release (upright: hidden, at rest, pulled up)', () => {
  it('from rest: 40 px up opens it, 40 px down hides it; less leaves it at rest', () => {
    expect(snapStop(UP, REST, 270, SHEET_DRAG.snapPx, 0)).toBe(OPEN);
    expect(snapStop(UP, REST, 269, SHEET_DRAG.snapPx - 1, 0)).toBe(REST);
    expect(snapStop(UP, REST, 190, -SHEET_DRAG.snapPx, 0)).toBe(HIDDEN);
    expect(snapStop(UP, REST, 191, -(SHEET_DRAG.snapPx - 1), 0)).toBe(REST);
    expect(SHEET_DRAG.snapPx).toBeLessThanOrEqual(40);
  });

  it('from hidden: a swipe up brings it back to rest; a long drag (past halfway to pulled up) goes on to pulled up', () => {
    expect(snapStop(UP, HIDDEN, 56, 40, 0)).toBe(REST);
    expect(snapStop(UP, HIDDEN, 470, 454, 0)).toBe(REST);
    expect(snapStop(UP, HIDDEN, 490, 474, 0)).toBe(OPEN);
    expect(snapStop(UP, HIDDEN, 40, 24, 0)).toBe(HIDDEN);
    // Nothing below hidden: a swipe down leaves it hidden.
    expect(snapStop(UP, HIDDEN, 16, -60, 0)).toBe(HIDDEN);
  });

  it('from pulled up: a swipe down goes back to rest; only a much longer drag (past halfway to the strip) hides it', () => {
    expect(snapStop(UP, OPEN, 690, -40, 0)).toBe(REST);
    expect(snapStop(UP, OPEN, 200, -530, 0)).toBe(REST);
    expect(snapStop(UP, OPEN, 100, -630, 0)).toBe(HIDDEN);
    expect(snapStop(UP, OPEN, 700, -30, 0)).toBe(OPEN);
  });

  it('a flick goes one position its way however short, and beats the distance', () => {
    expect(snapStop(UP, REST, 240, 10, 0.8)).toBe(OPEN);
    expect(snapStop(UP, REST, 220, -10, -0.8)).toBe(HIDDEN);
    expect(snapStop(UP, HIDDEN, 30, 14, 0.8)).toBe(REST);
    expect(snapStop(UP, OPEN, 720, -10, -0.8)).toBe(REST);
    // Pulled up a long way from rest, then flicked back down: hidden is one position down from rest.
    expect(snapStop(UP, REST, 400, 170, -0.9)).toBe(HIDDEN);
  });

  it('sideways (hidden, shown): the same rule with two positions', () => {
    const SIDE = [14, 300];
    expect(snapStop(SIDE, 1, 260, -40, 0)).toBe(0);
    expect(snapStop(SIDE, 1, 270, -30, 0)).toBe(1);
    expect(snapStop(SIDE, 0, 54, 40, 0)).toBe(1);
    expect(snapStop(SIDE, 0, 24, 10, 0.8)).toBe(1);
  });

  it('the finger\'s speed is measured over its last 100 ms only', () => {
    expect(fingerSpeed([{ y: 600, t: 0 }, { y: 590, t: 200 }, { y: 560, t: 250 }, { y: 540, t: 270 }])).toBeCloseTo(-50 / 70, 5);
    // Resting before it lifts: no flick.
    expect(fingerSpeed([{ y: 600, t: 0 }, { y: 560, t: 40 }, { y: 560, t: 200 }])).toBe(0);
    expect(fingerSpeed([{ y: 600, t: 0 }])).toBe(0);
  });
});

describe('one drag', () => {
  it('a press that moves less than a few pixels is a tap (the handle\'s own click does what it does)', () => {
    const d = new BarDrag(600, UP, REST, 0);
    expect(d.move(596, 30)).toBeNull();
    expect(d.end(596, 60)).toEqual({ tap: true });
  });

  it('follows the finger between the strip and pulled up, says where it would go, and snaps on release', () => {
    const d = new BarDrag(600, UP, REST, 0);
    expect(d.move(590, 50)).toEqual({ extent: 240, at: REST });
    expect(d.move(560, 300)).toEqual({ extent: 270, at: OPEN });
    expect(d.move(0, 320)).toEqual({ extent: 730, at: OPEN });
    expect(d.end(560, 500)).toEqual({ tap: false, at: OPEN });
    const down = new BarDrag(600, UP, REST, 0);
    expect(down.move(900, 300)).toEqual({ extent: 16, at: HIDDEN });
    expect(down.end(900, 600)).toEqual({ tap: false, at: HIDDEN });
  });

  it('a quick short flick moves it; a cancelled press counts no flick', () => {
    const d = new BarDrag(800, UP, HIDDEN, 0);
    d.move(790, 8); d.move(780, 16);
    expect(d.end(778, 20)).toEqual({ tap: false, at: REST });
    const c = new BarDrag(800, UP, HIDDEN, 0);
    c.move(790, 8); c.move(780, 16);
    expect(c.end(778, 20, true)).toEqual({ tap: false, at: HIDDEN });
  });

  it('sideways the panel follows the finger\'s x: right hides, left shows', () => {
    const SIDE = [14, 300];
    const hide = new BarDrag(540, SIDE, 1, 0);
    expect(hide.move(640, 200)).toEqual({ extent: 200, at: 0 });
    expect(hide.end(640, 400)).toEqual({ tap: false, at: 0 });
    const show = new BarDrag(820, SIDE, 0, 0);
    expect(show.move(760, 200)).toEqual({ extent: 74, at: 1 });
    expect(show.end(760, 400)).toEqual({ tap: false, at: 1 });
  });
});

describe('the bar comes back by itself when the game needs the player', () => {
  const view = (o: Partial<{ myTurn: boolean; step: string; prompts: string[]; discard: boolean; ore: boolean; auto: 'roll' | 'endTurn'; finishAsk: boolean }> = {}): Parameters<typeof barNeeds>[0] => ({
    myTurn: o.myTurn ?? false, step: (o.step ?? 'waiting') as never,
    prompts: (o.prompts ?? []).map(id => ({ id })) as never, discard: (o.discard ? {} : null) as never,
    oreInstead: (o.ore ? { enabled: true } : null) as never,
    autoStep: o.auto ? { step: o.auto, key: o.auto } : null,
    choices: o.finishAsk ? { title: 'Finish?', items: [{ id: 'finish:yes', label: 'Finish', enabled: true }, { id: 'finish:no', label: 'Back', enabled: true }] } : null,
  });
  const game = (o: Partial<{ round: number; phase: string; over: boolean }> = {}): Parameters<typeof barNeeds>[1] => ({ round: o.round ?? 3, phase: (o.phase ?? 'actions') as never, gameOver: o.over ?? false });
  const back = (a: BarNeeds | null, b: BarNeeds): boolean => comesBack(a, b);

  it('a new step of mine begins: placing, rolling, actions, meeple, the round end, a setup claim', () => {
    const others = barNeeds(view(), game({ phase: 'placePiece' }));
    const place = barNeeds(view({ myTurn: true, step: 'place' }), game({ phase: 'placePiece' }));
    expect(back(others, place)).toBe(true);
    const roll = barNeeds(view({ myTurn: true, step: 'roll' }), game({ phase: 'roll' }));
    expect(back(place, roll)).toBe(true);
    const actions = barNeeds(view({ myTurn: true, step: 'actions' }), game({ phase: 'actions' }));
    expect(back(roll, actions)).toBe(true);
    const meeple = barNeeds(view({ myTurn: true, step: 'meeple' }), game({ phase: 'placeMeeple' }));
    expect(back(actions, meeple)).toBe(true);
    expect(back(meeple, barNeeds(view({ myTurn: true, step: 'roundEnd' }), game({ phase: 'roundEnd' })))).toBe(true);
    expect(back(others, barNeeds(view({ myTurn: true, step: 'setup' }), game({ phase: 'setupClaimPP', round: 0 })))).toBe(true);
  });

  it('a question for me appears: run it or skip it, the supply choice, a discard, Ore instead of the free card', () => {
    const quiet = barNeeds(view(), game());
    expect(back(quiet, barNeeds(view({ prompts: ['op:a'] }), game()))).toBe(true);
    expect(back(barNeeds(view({ prompts: ['op:a'] }), game()), barNeeds(view({ prompts: ['op:a', 'op:b'] }), game()))).toBe(true);
    expect(back(quiet, barNeeds(view({ discard: true }), game({ phase: 'cardDeal' })))).toBe(true);
    expect(back(quiet, barNeeds(view({ ore: true }), game()))).toBe(true);
  });

  it('the end of my turn begins to count down (the meeple placed), and the question before finishing the round end appears', () => {
    const meeple = barNeeds(view({ myTurn: true, step: 'meeple' }), game({ phase: 'placeMeeple' }));
    expect(back(meeple, barNeeds(view({ myTurn: true, step: 'meeple', auto: 'endTurn' }), game({ phase: 'placeMeeple' })))).toBe(true);
    const roundEnd = barNeeds(view({ myTurn: true, step: 'roundEnd' }), game({ phase: 'roundEnd' }));
    expect(back(roundEnd, barNeeds(view({ myTurn: true, step: 'roundEnd', finishAsk: true }), game({ phase: 'roundEnd' })))).toBe(true);
  });

  it('the game ends', () => {
    expect(back(barNeeds(view(), game()), barNeeds(view(), game({ over: true })))).toBe(true);
  });

  it('not when other players move, nor after an action inside my step, nor for a question already there, nor on the first look', () => {
    const a = barNeeds(view(), game({ phase: 'actions' }));
    expect(back(a, barNeeds(view(), game({ phase: 'placeMeeple' })))).toBe(false);
    expect(back(a, barNeeds(view(), game({ round: 4, phase: 'placePiece' })))).toBe(false);
    const mine = barNeeds(view({ myTurn: true, step: 'actions' }), game());
    expect(back(mine, barNeeds(view({ myTurn: true, step: 'actions' }), game()))).toBe(false);
    const asked = barNeeds(view({ prompts: ['op:a'] }), game());
    expect(back(asked, barNeeds(view({ prompts: ['op:a'] }), game()))).toBe(false);
    // A question answered (gone) is not a reason either.
    expect(back(asked, barNeeds(view(), game()))).toBe(false);
    expect(back(null, mine)).toBe(false);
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
  rect = { height: 230, left: 0 };
  getBoundingClientRect(): { height: number; left: number } { return this.rect; }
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

  it('sideways only the side handle, and the side handle only sideways', () => {
    const side = new Node0('button', 'tg-sidegrab', { sheetdrag: 'side' });
    expect(startsDrag(side as unknown as Element, true)).toBe(true);
    expect(startsDrag(side as unknown as Element, false)).toBe(false);
    expect(startsDrag(closedBar().grab as unknown as Element, true)).toBe(false);
  });
});

// ── The controller: listeners on the window and the root, survives a redraw mid-drag ──

type Fn = (e: unknown) => void;
class Target0 {
  innerWidth = 832;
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

/** The side panel held sideways: its handle on the left edge, its content. */
function sidePanel(): { sheet: Node0; grab: Node0; tab: Node0 } {
  const sheet = new Node0('div', 'tg-sheet open');
  sheet.rect = { height: 384, left: 532 };
  const grab = sheet.add(new Node0('button', 'tg-sidegrab', { sheetdrag: 'side' }));
  const tabs = sheet.add(new Node0('div', 'tg-tabs'));
  const tab = tabs.add(new Node0('button'));
  return { sheet, grab, tab };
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

  interface Ui { at: number; previews: number[]; settled: [number, number][] }
  function setup(mode: BarMode = 'upright', at = REST): { root: Root0; ui: Ui; bar: { cur: ReturnType<typeof closedBar> }; side: { cur: ReturnType<typeof sidePanel> }; off: () => void } {
    const root = new Root0();
    const ui: Ui = { at, previews: [], settled: [] };
    const bar = { cur: closedBar() };
    const side = { cur: sidePanel() };
    const off = attachSheetDrag({
      root: root as unknown as HTMLElement,
      mode: () => mode,
      sheet: () => (mode === 'upright' ? bar.cur.sheet : side.cur.sheet) as unknown as HTMLElement,
      stops: m => ({ stops: m === 'upright' ? UP : [14, 300], at: ui.at }),
      preview: (a) => { ui.previews.push(a); },
      settle: (a, from) => { ui.settled.push([a, from]); ui.at = a; },
    });
    return { root, ui, bar, side, off };
  }
  const ev = (target: unknown, y: number, t: number, x = 400): object => ({ target, clientY: y, clientX: x, timeStamp: t, pointerId: 7, isPrimary: true, pointerType: 'touch', button: 0, preventDefault: (): void => undefined });

  it('follows the finger on the root (a property and a class the redraw never touches) and snaps open', () => {
    const { root, ui, bar } = setup();
    root.fire('pointerdown', ev(bar.cur.grab, 600, 0));
    win.fire('pointermove', ev(bar.cur.grab, 590, 100));
    expect(root.cls.has('sheet-dragging')).toBe(true);
    expect(root.vars.get('--sheet-drag')).toBe('240px');
    expect(root.captured).toBe(7);
    win.fire('pointermove', ev(root, 540, 300));
    expect(root.vars.get('--sheet-drag')).toBe('290px');
    // The content shown: at rest's first, then pulled up's.
    expect(ui.previews).toEqual([REST, OPEN]);
    win.fire('pointerup', ev(root, 540, 500));
    expect(ui.settled).toEqual([[OPEN, REST]]);
    expect(root.cls.has('sheet-dragging')).toBe(false);
  });

  it('from rest a swipe down hides it; from hidden a swipe up on the handle brings it back to rest', () => {
    const { root, ui, bar } = setup();
    root.fire('pointerdown', ev(bar.cur.grab, 600, 0));
    win.fire('pointermove', ev(bar.cur.grab, 660, 300));
    win.fire('pointerup', ev(root, 660, 500));
    expect(ui.settled).toEqual([[HIDDEN, REST]]);
    // Hidden, the bar is only its handle.
    const strip = new Node0('div', 'tg-sheet hidden');
    strip.rect = { height: 16, left: 0 };
    const grab = strip.add(new Node0('button', 'tg-grab', { sheetdrag: 'handle' }));
    bar.cur = { ...bar.cur, sheet: strip, grab };
    root.fire('pointerdown', ev(grab, 820, 1000));
    win.fire('pointermove', ev(grab, 760, 1300));
    expect(root.vars.get('--sheet-drag')).toBe('76px');
    win.fire('pointerup', ev(root, 760, 1500));
    expect(ui.settled[1]).toEqual([REST, HIDDEN]);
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
    expect(ui.settled).toEqual([[OPEN, REST]]);
  });

  it('sideways: only the side handle drags, along x; right hides the panel, left brings it back', () => {
    const { root, ui, side } = setup('sideways', 1);
    // A press on a tab does not drag the panel.
    root.fire('pointerdown', ev(side.cur.tab, 200, 0, 600));
    win.fire('pointermove', ev(side.cur.tab, 200, 100, 700));
    win.fire('pointerup', ev(side.cur.tab, 200, 200, 700));
    expect(ui.settled).toEqual([]);
    root.fire('pointerdown', ev(side.cur.grab, 200, 1000, 532));
    win.fire('pointermove', ev(side.cur.grab, 200, 1100, 600));
    // 300 px of panel in view less the 68 px the finger moved right.
    expect(root.vars.get('--sheet-drag')).toBe('232px');
    side.cur = sidePanel();
    win.fire('pointermove', ev(root, 200, 1300, 700));
    win.fire('pointerup', ev(root, 200, 1500, 700));
    expect(ui.settled).toEqual([[0, 1]]);
    // Hidden: the strip at the right edge; a swipe left on its handle shows it again.
    side.cur.sheet.rect = { height: 384, left: 818 };
    root.fire('pointerdown', ev(side.cur.grab, 200, 2000, 810));
    win.fire('pointermove', ev(side.cur.grab, 200, 2300, 760));
    win.fire('pointerup', ev(root, 200, 2500, 760));
    expect(ui.settled[1]).toEqual([1, 0]);
  });

  it('a tap stays a tap: nothing settled, the click goes through', () => {
    const { root, ui, bar } = setup();
    root.fire('pointerdown', ev(bar.cur.grab, 600, 0));
    win.fire('pointermove', ev(bar.cur.grab, 597, 40));
    win.fire('pointerup', ev(bar.cur.grab, 597, 80));
    expect(ui.settled).toEqual([]);
    expect(ui.previews).toEqual([]);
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

  it('a press on the big button does not drag; the listeners go when stopped', () => {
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
