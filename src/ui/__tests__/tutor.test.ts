// Tutorial mode's switch and screen parts, without a browser: the setting is remembered per device
// (off by default, storage failures never throw), the top-right button toggles it and says so, the
// card and the marks go the moment it is off, and nothing about it reaches the room or a save.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, createGame, legalActions } from '../../engine';
import { PlayController } from '../../play';
import type { Room } from '../../session/room';
import { findMoment, momentRoom } from '../../advice/moments';
import { toSave, serializeSaveFile } from '../../session/save';
import { advise } from '../../advice';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

// ── A tiny stand-in for the DOM: enough for h() and the tutor's parts ───────────────────────────

class FakeClassList {
  constructor(private el: FakeEl) {}
  private get set(): Set<string> { return new Set(this.el.className.split(/\s+/).filter(Boolean)); }
  add(...c: string[]): void { const s = this.set; c.forEach(x => s.add(x)); this.el.className = [...s].join(' '); }
  remove(...c: string[]): void { const s = this.set; c.forEach(x => s.delete(x)); this.el.className = [...s].join(' '); }
  toggle(c: string, on?: boolean): void { if (on ?? !this.set.has(c)) this.add(c); else this.remove(c); }
  contains(c: string): boolean { return this.set.has(c); }
}
class FakeEl {
  className = ''; textContent = ''; title = ''; id = ''; hidden = false; innerHTML = '';
  style = { cssText: '' };
  attrs = new Map<string, string>();
  children: Array<FakeEl | string> = [];
  listeners = new Map<string, Array<(ev: unknown) => void>>();
  classList = new FakeClassList(this);
  constructor(public tagName: string) {}
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  addEventListener(t: string, fn: (ev: unknown) => void): void { this.listeners.set(t, [...(this.listeners.get(t) ?? []), fn]); }
  appendChild(c: FakeEl | string): void { this.children.push(c); }
  click(): void { for (const fn of this.listeners.get('click') ?? []) fn({ currentTarget: this }); }
  get isConnected(): boolean { return false; }
  text(): string { return [this.textContent, ...this.children.map(c => (typeof c === 'string' ? c : c.text()))].join(''); }
}
function fakeDocument(): void {
  vi.stubGlobal('document', {
    createElement: (t: string) => new FakeEl(t.toUpperCase()),
    createTextNode: (t: string) => t,
  });
}
function memory(init: Record<string, string> = {}): { getItem(k: string): string | null; setItem(k: string, v: string): void; data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: (k: string): string | null => data[k] ?? null, setItem: (k: string, v: string): void => { data[k] = v; } };
}
const broken = { getItem(): string | null { throw new Error('blocked'); }, setItem(): void { throw new Error('blocked'); } };

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('the tutorial mode setting', () => {
  it('is off by default, remembered on this device under fs.tutor, and storage failures never throw', async () => {
    const { loadTutorMode, saveTutorMode, TUTOR_KEY, loadCardFolded, saveCardFolded } = await import('../tutorPref');
    expect(loadTutorMode(memory())).toBe(false);
    expect(loadTutorMode(null)).toBe(false);
    expect(loadTutorMode(broken)).toBe(false);
    const m = memory();
    saveTutorMode(m, true);
    expect(m.data[TUTOR_KEY]).toBe('on');
    expect(loadTutorMode(m)).toBe(true);
    saveTutorMode(m, false);
    expect(loadTutorMode(m)).toBe(false);
    expect(() => saveTutorMode(broken, true)).not.toThrow();
    saveCardFolded(m, true);
    expect(loadCardFolded(m)).toBe(true);
    expect(() => saveCardFolded(broken, true)).not.toThrow();
  });

  it('on this device: a flip is stored, survives a reload of the page, and every open screen hears it at once', async () => {
    const store = memory();
    vi.stubGlobal('localStorage', store);
    let pref = await import('../tutorPref');
    expect(pref.tutorMode()).toBe(false);
    let heard = 0;
    const off = pref.onTutorModeChange(() => { heard++; });
    pref.setTutorMode(true);
    expect(pref.tutorMode()).toBe(true);
    expect(store.data['fs.tutor']).toBe('on');
    expect(heard).toBe(1);
    off();
    pref.setTutorMode(false);
    expect(heard).toBe(1);
    pref.setTutorMode(true);
    vi.resetModules(); // a new page on the same device
    pref = await import('../tutorPref');
    expect(pref.tutorMode()).toBe(true);
  });
});

/** A real decision for seat 0 (the first setup claim of a 3-player game) and its context. */
function decision(): { game: GameState; play: PlayController; room: Room } {
  let game = createGame(7, 3);
  // Let the others claim until it is seat 0's turn to choose.
  for (let i = 0; i < 6 && game.turnOrder[game.activePlayerIndex] !== 0; i++) {
    const p = game.turnOrder[game.activePlayerIndex]!;
    const r = applyAction(game, legalActions(game, p)[0]!);
    if (r.ok) game = r.state;
  }
  const play = new PlayController({ send: (): void => undefined });
  play.update(game, 0 as PlayerId);
  const room = momentRoom({ state: game, diceRng: 0, moves: 0, advice: advise(game, 0)! });
  return { game, play, room };
}

function ctxFor(d: ReturnType<typeof decision>, redraw = (): void => undefined): Parameters<typeof import('../game/tutor').tutorNow>[0] {
  return {
    ctrl: { state: { autoplay: false } }, room: d.room, game: d.game, me: 0, view: d.play.view, busy: false, redraw,
  } as unknown as Parameters<typeof import('../game/tutor').tutorNow>[0];
}

describe('the top-right button, the card and the marks', () => {
  it('the button shows whether the mode is on, has an accessible name, is a 44 px round button, and toggles it', async () => {
    fakeDocument();
    vi.stubGlobal('localStorage', memory());
    const { tutorButton } = await import('../game/tutor');
    const { tutorMode } = await import('../tutorPref');
    let redraws = 0;
    const ctx = ctxFor(decision(), () => { redraws++; });
    const b = tutorButton(ctx) as unknown as FakeEl;
    expect(b.getAttribute('aria-label')).toBe('Tutorial mode');
    expect(b.getAttribute('aria-pressed')).toBe('false');
    expect(b.className).toContain('round');
    b.click();
    expect(tutorMode()).toBe(true);
    expect(redraws).toBe(1);
    const b2 = tutorButton(ctx) as unknown as FakeEl;
    expect(b2.getAttribute('aria-pressed')).toBe('true');
    expect(b2.className.split(' ')).toContain('on');
    b2.click();
    expect(tutorMode()).toBe(false);
    // Round buttons on the game screen are 44 px.
    const css = readFileSync(join(__dirname, '..', 'game', 'game.css'), 'utf8');
    expect(css).toMatch(/\.tg \.round \{\s*width: 44px; height: 44px;/);
  });

  it('on: a card with the suggestion and a mark on the table; off: no card, no marks, and the interface marks are taken away', async () => {
    fakeDocument();
    vi.stubGlobal('localStorage', memory());
    const { tutorNow, tutorCard, tutorMarkers, applyTutorMarks } = await import('../game/tutor');
    const { setTutorMode } = await import('../tutorPref');
    const d = decision();
    const ctx = ctxFor(d);
    setTutorMode(true);
    const on = tutorNow(ctx, d.play.gesture);
    expect(on.on).toBe(true);
    expect(on.advice?.action.type).toBe('SETUP_CLAIM');
    const card = tutorCard(ctx, on) as unknown as FakeEl;
    expect(card.getAttribute('data-tutor-card')).toBe('tip');
    expect(card.text()).toContain(on.advice!.headline);
    expect(tutorMarkers(on)).toHaveLength(1);
    setTutorMode(false);
    const off = tutorNow(ctx, d.play.gesture);
    expect(off.on).toBe(false);
    expect(tutorCard(ctx, off)).toBeNull();
    expect(tutorMarkers(off)).toEqual([]);
    // A control marked before is unmarked by the next redraw.
    const marked = new FakeEl('BUTTON');
    marked.className = 'btn tutor-pick tutor-rel';
    const root = { querySelectorAll: (sel: string): FakeEl[] => (sel === '.tutor-pick' ? [marked] : []) };
    applyTutorMarks(root as unknown as HTMLElement, off, false);
    expect(marked.className).toBe('btn');
  });

  it('no suggestion while a bot plays the seat, for a spectator, or while the picture catches up', async () => {
    fakeDocument();
    vi.stubGlobal('localStorage', memory({ 'fs.tutor': 'on' }));
    const { tutorNow } = await import('../game/tutor');
    const d = decision();
    const base = ctxFor(d);
    expect(tutorNow({ ...base, ctrl: { state: { autoplay: true } } } as typeof base, d.play.gesture).advice).toBeNull();
    expect(tutorNow({ ...base, me: null }, d.play.gesture).on).toBe(false);
    expect(tutorNow({ ...base, busy: true }, d.play.gesture).advice).toBeNull();
    expect(tutorNow(base, d.play.gesture).advice).not.toBeNull();
  });

  it('a line of belts: drawn on the table and marked step by step; while its belts are being laid the tip stays as it was, unmarked, with no tip for each belt on the way', async () => {
    fakeDocument();
    vi.stubGlobal('localStorage', memory({ 'fs.tutor': 'on' }));
    const { tutorNow, tutorRoute } = await import('../game/tutor');
    const m = findMoment('line', 202, 3);
    expect(m).not.toBeNull();
    let game = m!.state;
    const sent: Action[] = [];
    const play = new PlayController({ send: (a): void => { sent.push(a); } });
    play.update(game, 0 as PlayerId);
    const room = momentRoom(m!);
    const ctxOf = (): Parameters<typeof tutorNow>[0] => ({
      ctrl: { state: { autoplay: false } }, room, game, me: 0, view: play.view, busy: false, redraw: (): void => undefined,
    }) as unknown as Parameters<typeof tutorNow>[0];
    const t0 = tutorNow(ctxOf(), play.gesture, play.layingBelts);
    const line = t0.advice!.line!;
    expect(line.belts.length).toBeGreaterThanOrEqual(2);
    expect(t0.advice!.headline).toBe(`Lay a line of ${line.belts.length} belts between the marked points`);
    // The whole line on the table before the first tap, drawn as the tip's outline (its tiers: own, to buy).
    expect(tutorRoute(t0)).toEqual(line.belts.map(b => ({ pieceId: b.pieceId, from: b.from, to: b.to, tier: b.tier })));
    expect(t0.marks?.items).toEqual(['bank:placeBelt']);
    // Lay a belt, the start, the far end: the route planned is the line; then its button.
    play.choose('bank:placeBelt');
    const t1 = tutorNow(ctxOf(), play.gesture, play.layingBelts);
    expect(t1.marks?.targets).toEqual([{ kind: 'point', pieceId: line.start.pieceId, point: line.start.point }]);
    play.tap(t1.marks!.targets[0]!);
    const t2 = tutorNow(ctxOf(), play.gesture, play.layingBelts);
    expect(t2.marks?.targets).toEqual([{ kind: 'point', pieceId: line.end.pieceId, point: line.end.point }]);
    play.tap(t2.marks!.targets[0]!);
    expect(play.view.route?.map(x => `${x.pieceId}:${x.from}-${x.to}`)).toEqual(line.belts.map(b => `${b.pieceId}:${b.from}-${b.to}`));
    const t3 = tutorNow(ctxOf(), play.gesture, play.layingBelts);
    if (t3.marks?.primary) play.primary(); else { expect(t3.marks?.items).toEqual(['route:buy']); play.choose('route:buy'); }
    // The host takes each move; the interface sends the next one when it shows. Meanwhile the tip is
    // the one shown when the line was chosen, with nothing marked and no line drawn over the route.
    let steps = 0;
    while (sent.length > 0 && steps++ < 20) {
      const r = applyAction(game, sent.shift()!);
      expect(r.ok).toBe(true);
      if (r.ok) game = r.state;
      play.update(game, 0 as PlayerId);
      if (play.layingBelts) {
        const held = tutorNow(ctxOf(), play.gesture, true);
        expect(held.advice).toBe(t0.advice);
        expect(held.marks).toBeNull();
        expect(tutorRoute(held)).toBeNull();
      }
    }
    expect(play.layingBelts).toBe(false);
    // (The interface sends each belt as the engine lists it, which may name its two points the other way round.)
    const same = (x: { fromPoint: number; toPoint: number }, b: { from: number; to: number }): boolean =>
      (x.fromPoint === b.from && x.toPoint === b.to) || (x.fromPoint === b.to && x.toPoint === b.from);
    for (const b of line.belts) expect(game.belts.some(x => x.ownerId === 0 && x.pieceId === b.pieceId && same(x, b))).toBe(true);
    // All laid: the next tip is worked out afresh.
    const after = tutorNow(ctxOf(), play.gesture, play.layingBelts);
    expect(after.advice).not.toBe(t0.advice);
  }, 120_000);

  it('the start menu and lobby switch is labelled, says what it does, and flips the setting', async () => {
    fakeDocument();
    vi.stubGlobal('localStorage', memory());
    const { tutorSwitch } = await import('../tutorSwitch');
    const { tutorMode } = await import('../tutorPref');
    const row = tutorSwitch('lobby') as unknown as FakeEl;
    const btn = row.children[0] as FakeEl;
    expect(btn.getAttribute('role')).toBe('switch');
    expect(btn.getAttribute('aria-checked')).toBe('false');
    expect(btn.text()).toContain('Tutorial mode');
    expect(row.text()).toMatch(/suggests a good move and says why/);
    btn.click();
    expect(tutorMode()).toBe(true);
    expect(btn.getAttribute('aria-checked')).toBe('true');
  });

  it('the switch row never carries the page class of the screen it stands on', async () => {
    // `.menu` and `.lobby` style the whole screen (`.menu` is a full screen tall); on the row they
    // pushed the saved games and "Load a save" a screen below the switch.
    fakeDocument();
    vi.stubGlobal('localStorage', memory());
    const { tutorSwitch } = await import('../tutorSwitch');
    for (const place of ['menu', 'lobby'] as const) {
      const row = tutorSwitch(place) as unknown as FakeEl;
      expect(row.className.split(/\s+/)).toEqual(['tutor-row', `in-${place}`]);
    }
  });
});

describe('nothing about tutorial mode is stored in the room or a save', () => {
  it('a game played by the suggestions with the mode on: the room, its save file and the moves carry no trace of it', async () => {
    vi.stubGlobal('localStorage', memory({ 'fs.tutor': 'on' }));
    const { tutorMode } = await import('../tutorPref');
    expect(tutorMode()).toBe(true);
    const d = decision();
    let g = d.game;
    const moves: Action[] = [];
    for (let i = 0; i < 40 && !g.gameOver; i++) {
      const who = (playersOverHandLimit(g)[0] ?? g.pendingFactoryOps[0]?.ownerId) ?? g.turnOrder[g.activePlayerIndex]!;
      const a = advise(g, who)!.action;
      const move: Action = a.type === 'ROLL_DICE' ? { type: 'ROLL_DICE', rolls: Array.from({ length: g.mineCount }, () => 3) } : a;
      const r = applyAction(g, move);
      expect(r.ok).toBe(true);
      if (r.ok) g = r.state;
      moves.push(move);
    }
    const room: Room = { ...d.room, game: g };
    const file = serializeSaveFile(toSave(room, { savedAt: 1, app: '0.2.0' }));
    for (const text of [JSON.stringify(room), file, JSON.stringify(moves), JSON.stringify(g)]) {
      expect(text).not.toMatch(/tutor|tutorial|advice|suggest/i);
    }
    // The same game without the mode is the same game.
    expect(Object.keys(room).sort()).toEqual(Object.keys(d.room).sort());
  });
});
