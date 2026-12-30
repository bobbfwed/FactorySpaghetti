// The text view (gameView.ts) gets what the table screen has had since 0.2.02: the big roll button
// and "End my turn" count down and press themselves (20 and 10 seconds), with "Wait" beside them and
// nothing running while anything holds it back; and a Finish of the round end asks first while a free
// upgrade could still be used (or the free claim waits), keeping the card-or-Ore choice. Run on the
// project's small fake document with a stand-in app controller and a fake clock.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeEl } from '../guide/__tests__/fakeDom';
import { click, installIntroDom, type FakeWorld } from '../intro/__tests__/introDom';
import type { AppController } from '../../app/controller';
import { optionGroups } from '../../app/gameText';
import type { Action } from '../../engine/actions';
import type { CardType } from '../../engine/config';
import { ROUND_END_PROCEDURE } from '../../engine/config';
import { applyAction, legalActions } from '../../engine';
import type { GameState, Player, PlayerId, TurnPhase } from '../../engine/state';
import { W } from '../../play/words';
import { autoName } from '../game/autoContinueUi';
import { active, findState } from '../../play/__tests__/helpers';
import { BASE_PIECES, END, by, caseClaimNow, caseMineFedPlant, caseNotFirst, inv, play, roundEndState } from '../../play/__tests__/roundEndFixtures';
import { diceRngFromSeed } from '../../session/dice';
import { defaultSettings, isPaused, SEAT_COLORS, type Room, type Seat } from '../../session/room';
import type { View } from '../menuView';
import { textAutoFacts, type TextAutoInputs } from '../textAuto';

type Listener = () => void;

// ── A stand-in browser and app controller ────────────────────────────────────────────────────────

let w: FakeWorld;
let docListeners: Map<string, Listener[]>;
const proto = FakeEl.prototype as unknown as Record<string, unknown>;

/** The fake element's attributes as a list, so morph() copies changed attributes onto kept elements. */
function installAttributes(): void {
  Object.defineProperty(proto, 'attributes', {
    configurable: true,
    get(this: FakeEl) {
      const out: { name: string; value: string }[] = [];
      if (this.className) out.push({ name: 'class', value: this.className });
      for (const [k, v] of Object.entries(this.dataset)) out.push({ name: `data-${k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`, value: v });
      for (const [k, v] of (this as unknown as { attrs: Map<string, string> }).attrs) out.push({ name: k, value: v });
      return out;
    },
  });
}

beforeAll(async () => { await import('../gameView'); }, 60000);
beforeEach(async () => {
  installAttributes();
  w = installIntroDom();
  (await import('../intro/introPref')).markIntroSeen();
  docListeners = new Map();
  const doc = document as unknown as Record<string, unknown>;
  doc.addEventListener = (t: string, fn: Listener): void => { docListeners.set(t, [...(docListeners.get(t) ?? []), fn]); };
  doc.removeEventListener = (t: string, fn: Listener): void => { docListeners.set(t, (docListeners.get(t) ?? []).filter(x => x !== fn)); };
  doc.hidden = false;
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});
afterEach(() => {
  vi.useRealTimers();
  w.restore();
  delete proto.attributes;
});

interface Fake {
  room: Room; mySeat: number; acts: Action[];
  state: { autoplay: boolean; connection: string; online: null | { client: { pending: unknown } } };
}

function fakeCtrl(room: Room, me: number): Fake {
  const acts: Action[] = [];
  const state = { online: null, solo: true, connection: 'online', autoplay: false, moveError: null, cannotStore: false, busy: null, error: null, notice: null };
  const noop = (): void => undefined;
  const c = {
    room, mySeat: me, acts, state, screen: 'game', appVersion: 'test', banner: null,
    chatAvailable: false, canShare: false, introPending: false, introWaitingForMe: false, introWaitingNames: [],
    get paused(): boolean { return isPaused(c.room); },
    get canPause(): boolean { return !isPaused(c.room); },
    msLeft: (): null => null,
    act: (a: Action): Promise<boolean> => { acts.push(a); return Promise.resolve(true); },
    toggleAutoplay: (): void => { state.autoplay = !state.autoplay; },
    pause: noop, resume: noop, leave: noop, dismissError: noop, takeSeatBack: noop, copySaveLink: noop, downloadSave: noop,
    shareSave: noop, backToMenu: noop, watchThisGame: noop, downloadReplay: noop, openReport: noop, introDone: noop, introSkipAll: noop, showNotice: noop,
  };
  return c as unknown as Fake;
}

const NAMES = ['Ann', 'Bea', 'Cy', 'Dee'];

/** A room holding `g`, every seat a person on the page, no time limits. */
function roomOf(g: GameState): Room {
  const settings = { ...defaultSettings(), playerCount: g.playerCount, factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait' as const };
  const seats: Seat[] = Array.from({ length: g.playerCount }, (_, i): Seat => ({
    index: i, kind: 'human', name: NAMES[i]!, color: SEAT_COLORS[i]!,
    botId: null, connected: true, ready: false, awaySince: null, autopilot: false,
  }));
  return {
    v: 2, code: 'TEXTV', phase: 'playing', hold: false, hostSeat: 0, seats, waiting: [], settings,
    game: g, seq: 100, diceRng: diceRngFromSeed(1), recent: [], log: [], lastEvents: [], opDeadline: null, roundEndDeadline: null, chat: [],
  };
}

const patchPlayer = (s: GameState, p: PlayerId, x: Partial<Player>): GameState => ({ ...s, players: s.players.map((q, i) => (i === p ? { ...q, ...x } : q)) });
function apply(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.state;
}
/** The active player's own turn in `phase`, nothing pending, holding `hand`. */
function at(phase: TurnPhase, hand: CardType[] = [], extra: (s: GameState, p: PlayerId) => boolean = () => true): { s: GameState; p: PlayerId } {
  const { state, player } = findState((s, p) => s.phase === phase && active(s) === p && s.pendingFactoryOps.length === 0
    && s.pendingMineIds.length === 0 && s.overstockPieces.length === 0 && s.round >= 3 && extra(s, p), { players: [3] });
  return { s: patchPlayer({ ...state, cardsPlayedThisTurn: 0 }, player, { hand }), p: player };
}
/** My turn with the meeple placed: "End my turn" is what is left. */
function endTurnState(): { s: GameState; p: PlayerId } {
  const { s, p } = at('placeMeeple', ['embezzlement'], (st, pl) => legalActions(st, pl).some(a => a.type === 'PLACE_MEEPLE'));
  return { s: apply(s, legalActions(s, p).find(a => a.type === 'PLACE_MEEPLE')!), p };
}

async function open(room: Room, me: number, mount = true): Promise<{ ctrl: Fake; view: View; el: FakeEl }> {
  const { gameView } = await import('../gameView');
  const ctrl = fakeCtrl(room, me);
  const view = gameView(ctrl as unknown as AppController);
  view.update();
  if (mount) view.mounted?.();
  return { ctrl, view, el: view.el as unknown as FakeEl };
}

const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
/** The big button in the countdown's row (the roll or End my turn), its seconds, and Wait. */
const bigButton = (el: FakeEl): FakeEl | null => el.querySelector('.opt-autorow')?.querySelector('button') ?? null;
const shown = (el: FakeEl): number | null => {
  const n = el.querySelector('.tg-autocount')?.querySelector('.n');
  return n ? Number(n.textContent) : null;
};
const waitButton = (el: FakeEl): FakeEl | null => el.querySelector('.tg-autowait');

// ── The countdown ────────────────────────────────────────────────────────────────────────────────

describe('the roll button counts down and rolls by itself', () => {
  it('"Roll … · 20" with Wait beside it; counts each second; rolls after 20 s with the button\'s own action, once', async () => {
    const { s, p } = at('roll', ['embezzlement']);
    const { ctrl, view, el } = await open(roomOf(s), p);
    const btn = bigButton(el)!;
    const label = `Roll ${s.mineCount} ${s.mineCount === 1 ? 'die' : 'dice'}`;
    expect(btn.textContent).toBe(`${label}·\u00a020`);
    expect(shown(el)).toBe(20);
    // Said once in the button's name, never each second; the number itself is hidden from screen readers.
    expect(btn.getAttribute('aria-label')).toBe(autoName(label, { step: 'roll', seconds: 20, total: 20, waited: false }));
    expect(btn.getAttribute('aria-label')).toBe(`${label}. Rolls by itself in 20 seconds`);
    expect(el.querySelector('.tg-autocount')!.getAttribute('aria-hidden')).toBe('true');
    for (let e: FakeEl | null = btn; e; e = e.parentNode) expect(e.getAttribute('aria-live')).toBeNull();
    expect(waitButton(el)!.textContent).toBe(W.autoWait);
    expect(waitButton(el)!.getAttribute('aria-label')).toBe(W.autoWaitDetail);
    // Leverage cards are listed too (owner's decision: the countdown still runs).
    expect(el.querySelector('.g-cards')).not.toBeNull();

    vi.advanceTimersByTime(6_000);
    expect(shown(el)).toBe(14);
    expect(bigButton(el)).toBe(btn); // the same button: a redraw never swaps it out from under a finger
    expect(btn.getAttribute('aria-label')).toBe(`${label}. Rolls by itself in 20 seconds`);
    vi.advanceTimersByTime(13_999);
    expect(ctrl.acts).toEqual([]);
    vi.advanceTimersByTime(1);
    const rollOption = optionGroups(ctrl.room, p).find(g => g.id === 'roll')!.options[0]!;
    expect(ctrl.acts).toEqual([rollOption.action]);
    expect(ctrl.acts).toEqual([{ type: 'ROLL_DICE', rolls: [] }]);
    // Never twice for one step, however often it is drawn.
    view.update();
    vi.advanceTimersByTime(60_000);
    view.update();
    expect(ctrl.acts.length).toBe(1);
    expect(shown(el)).toBeNull();
    view.unmounted?.();
  });

  it('pressing the button rolls at once', async () => {
    const { s, p } = at('roll');
    const { ctrl, view, el } = await open(roomOf(s), p);
    click(bigButton(el));
    expect(ctrl.acts).toEqual([{ type: 'ROLL_DICE', rolls: [] }]);
    view.unmounted?.();
  });
});

describe('"End my turn" counts down once the meeple is placed', () => {
  it('ends the turn after 10 s', async () => {
    const { s, p } = endTurnState();
    const { ctrl, view, el } = await open(roomOf(s), p);
    expect(bigButton(el)!.textContent).toBe('End my turn·\u00a010');
    expect(bigButton(el)!.getAttribute('aria-label')).toBe(`End my turn. ${W.autoSoon('endTurn', 10)}`);
    vi.advanceTimersByTime(9_999);
    expect(ctrl.acts).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ctrl.acts).toEqual([{ type: 'END_TURN' }]);
    view.unmounted?.();
  });

  it('has "Move meeple" beside it, not "Wait"; it sends the move, and no countdown runs until the meeple is placed again', async () => {
    const { s, p } = endTurnState();
    const { ctrl, view, el } = await open(roomOf(s), p);
    expect(waitButton(el)).toBeNull();
    const move = el.querySelector('.opt-autorow')!.querySelector('.tg-remeeple')!;
    expect(move.textContent).toBe(W.moveMeeple);
    // Once only: not a big button of its own as well.
    expect(el.textContent!.split(W.moveMeeple)).toHaveLength(2);
    click(move);
    expect(ctrl.acts).toEqual([{ type: 'UNDO_PLACE_MEEPLE' }]);
    const back = apply(s, { type: 'UNDO_PLACE_MEEPLE' });
    ctrl.room = { ...ctrl.room, game: back };
    view.update();
    expect(shown(el)).toBeNull();
    expect(el.querySelector('.tg-remeeple')).toBeNull();
    vi.advanceTimersByTime(120_000);
    expect(ctrl.acts).toHaveLength(1);
    ctrl.room = { ...ctrl.room, game: apply(back, legalActions(back, p).find(a => a.type === 'PLACE_MEEPLE')!) };
    view.update();
    expect(shown(el)).toBe(10);
    view.unmounted?.();
  });
});

describe('"Wait"', () => {
  it('stops the countdown for that step: no number, no roll; the button stays', async () => {
    const { s, p } = at('roll');
    const { ctrl, view, el } = await open(roomOf(s), p);
    vi.advanceTimersByTime(5_000);
    click(waitButton(el));
    expect(shown(el)).toBeNull();
    expect(waitButton(el)).toBeNull();
    expect(bigButton(el)!.getAttribute('aria-label')).toBeNull();
    vi.advanceTimersByTime(120_000);
    view.update();
    vi.advanceTimersByTime(120_000);
    expect(ctrl.acts).toEqual([]);
    click(bigButton(el));
    expect(ctrl.acts).toEqual([{ type: 'ROLL_DICE', rolls: [] }]);
    view.unmounted?.();
  });
});

describe('what holds the countdown back in the text view', () => {
  /** Held for a long time: nothing pressed; released: the full time again, and it presses. */
  async function heldThenFree(hold: (c: Fake, v: View, el: FakeEl) => void, free: (c: Fake, v: View, el: FakeEl) => void): Promise<void> {
    const { s, p } = at('roll');
    const { ctrl, view, el } = await open(roomOf(s), p);
    vi.advanceTimersByTime(12_000);
    expect(shown(el)).toBe(8);
    hold(ctrl, view, el);
    expect(shown(el)).toBeNull();
    vi.advanceTimersByTime(120_000);
    expect(ctrl.acts).toEqual([]);
    free(ctrl, view, el);
    expect(shown(el)).toBe(20);
    vi.advanceTimersByTime(20_000);
    expect(ctrl.acts).toEqual([{ type: 'ROLL_DICE', rolls: [] }]);
    view.unmounted?.();
  }

  it('a paused game (nothing is offered meanwhile)', async () => {
    await heldThenFree(
      (c, v) => { c.room = { ...c.room, paused: true }; v.update(); },
      (c, v) => { const rest = { ...c.room }; delete rest.paused; c.room = rest; v.update(); },
    );
  });

  it('a held game (a resumed game waiting for its host)', async () => {
    await heldThenFree((c, v) => { c.room = { ...c.room, hold: true }; v.update(); }, (c, v) => { c.room = { ...c.room, hold: false }; v.update(); });
  });

  it('"Autoplay my seat", and a bot standing in for the seat', async () => {
    await heldThenFree((c, v) => { c.state.autoplay = true; v.update(); }, (c, v) => { c.state.autoplay = false; v.update(); });
    await heldThenFree(
      (c, v) => { c.room = { ...c.room, seats: c.room.seats.map((x, i) => (i === c.mySeat ? { ...x, autopilot: true } : x)) }; v.update(); },
      (c, v) => { c.room = { ...c.room, seats: c.room.seats.map(x => ({ ...x, autopilot: false })) }; v.update(); },
    );
  });

  it('the game menu open', async () => {
    const menu = (el: FakeEl): FakeEl => el.querySelector('.gamebar')!.querySelector('[aria-label="Game menu"]')!;
    await heldThenFree((_c, _v, el) => { click(menu(el)); expect(el.querySelector('.game-menu')).not.toBeNull(); }, (_c, _v, el) => click(menu(el)));
  });

  it('the page hidden (told by the browser\'s visibility event)', async () => {
    const doc = document as unknown as { hidden: boolean };
    const tell = (): void => { for (const fn of docListeners.get('visibilitychange') ?? []) fn(); };
    await heldThenFree(() => { doc.hidden = true; tell(); }, () => { doc.hidden = false; tell(); });
  });

  it('Tutorial mode', async () => {
    const { setTutorMode } = await import('../tutorPref');
    try {
      await heldThenFree(() => setTutorMode(true), () => setTutorMode(false));
    } finally { setTutorMode(false); }
  });

  it('a move of mine on its way, and the connection closed', async () => {
    await heldThenFree((c, v) => { c.state.online = { client: { pending: {} } }; v.update(); }, (c, v) => { c.state.online = null; v.update(); });
    await heldThenFree((c, v) => { c.state.connection = 'closed'; v.update(); }, (c, v) => { c.state.connection = 'online'; v.update(); });
  });

  it('every other hold, as facts', () => {
    const { s, p } = at('roll');
    const room = roomOf(s);
    const base: TextAutoInputs = {
      room, me: p, groups: optionGroups(room, p), mounted: true, autoplay: false, sending: false, closed: false,
      tutor: false, hidden: false, covered: false, menuOpen: false, asking: false, confirmOpen: false,
    };
    expect(textAutoFacts(base)).toMatchObject({ step: { step: 'roll' }, held: false });
    for (const k of ['mounted', 'autoplay', 'sending', 'closed', 'tutor', 'hidden', 'covered', 'menuOpen', 'asking', 'confirmOpen'] as const) {
      expect(textAutoFacts({ ...base, [k]: k === 'mounted' ? false : true }).held, k).toBe(true);
    }
    // The introduction still pending: nothing is offered, so no step at all.
    const intro = { ...room, introWait: [p] };
    expect(textAutoFacts({ ...base, room: intro, groups: optionGroups(intro, p) }).step).toBeNull();
    // An operate-or-skip choice of mine, or a hand over the limit: not my step to press.
    const over = { ...room, game: patchPlayer(s, p, { hand: Array.from({ length: 12 }, (): CardType => 'embezzlement') }) };
    expect(textAutoFacts({ ...base, room: over, groups: optionGroups(over, p) }).step).toBeNull();
    // Another seat, the game over: none.
    const other = s.turnOrder.find(x => x !== p)!;
    expect(textAutoFacts({ ...base, me: other, groups: optionGroups(room, other) }).step).toBeNull();
    expect(textAutoFacts({ ...base, room: { ...room, game: { ...s, gameOver: true } } }).step).toBeNull();
  });
});

describe('the countdown\'s life', () => {
  it('nothing runs before the view is on the page', async () => {
    const { s, p } = at('roll');
    const { ctrl, el } = await open(roomOf(s), p, false);
    expect(shown(el)).toBeNull();
    vi.advanceTimersByTime(120_000);
    expect(ctrl.acts).toEqual([]);
  });

  it('leaving the text view (the table view, the menu) stops it for good: no roll from an invisible page', async () => {
    const { s, p } = at('roll');
    const { ctrl, view, el } = await open(roomOf(s), p);
    vi.advanceTimersByTime(15_000);
    expect(shown(el)).toBe(5);
    view.unmounted?.();
    expect(docListeners.get('visibilitychange') ?? []).toEqual([]);
    vi.advanceTimersByTime(120_000);
    view.update();
    vi.advanceTimersByTime(120_000);
    expect(ctrl.acts).toEqual([]);
  });
});

// ── The finish question ──────────────────────────────────────────────────────────────────────────

describe('finishing the round end with an upgrade left', () => {
  const DEFAULT = ROUND_END_PROCEDURE.together;
  beforeEach(() => { ROUND_END_PROCEDURE.together = true; });
  afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });
  const BEA = 1 as PlayerId;
  const question = (el: FakeEl): FakeEl | null => el.querySelector('[data-finish-question]');

  it('asks first; "Go back" sends nothing and returns to the Finish; the Ore Finish asks too and keeps the Ore', async () => {
    const s = caseNotFirst();
    const { ctrl, view, el } = await open(roomOf(s), BEA);
    expect(question(el)).toBeNull();
    click(el.querySelector('[data-finish="card"]'));
    await flush();
    expect(ctrl.acts).toEqual([]);
    const q = question(el)!;
    expect(q.getAttribute('role')).toBe('alertdialog');
    expect(q.querySelector('.finish-ask-title')!.textContent).toBe('You still have 1 upgrade. Finish without using it?');
    const yes = q.querySelector('[data-finish-ask="yes"]')!;
    const no = q.querySelector('[data-finish-ask="no"]')!;
    expect(yes.textContent).toBe(W.finishUpgradesYes);
    expect(yes.classList.contains('btn-danger')).toBe(true);
    expect(no.textContent).toBe(W.finishUpgradesNo);
    expect(no.classList.contains('btn-lg')).toBe(true);
    expect(q.querySelector('#finish-ask-yes-detail')?.textContent ?? q.querySelectorAll('small')[0]!.textContent).toBe(`${W.finishEnds(true)}: ${W.finishTakesCard}`);
    expect(q.querySelectorAll('small')[1]!.textContent).toBe(W.finishBackDetail);
    // Focus moved to the question (its safe answer).
    expect(w.focused).toBe(no);
    // The Finish buttons are not offered beside it.
    expect(el.querySelector('[data-finish]')).toBeNull();

    click(no);
    await flush();
    expect(question(el)).toBeNull();
    expect(ctrl.acts).toEqual([]);
    expect(w.focused).toBe(el.querySelector('[data-finish="card"]'));

    click(el.querySelector('[data-finish="ore"]'));
    await flush();
    const q2 = question(el)!;
    expect(q2.querySelectorAll('small')[0]!.textContent).toContain('Ore instead of the free Leverage card');
    click(q2.querySelector('[data-finish-ask="yes"]'));
    await flush();
    expect(ctrl.acts).toEqual([{ type: 'END_ACTIONS', take: 'ore', by: BEA }]);
    expect(question(el)).toBeNull();
    view.unmounted?.();
  });

  it('"Finish without upgrading" on the big Finish sends the card\'s Done; Escape goes back', async () => {
    const { ctrl, view, el } = await open(roomOf(caseNotFirst()), BEA);
    click(el.querySelector('[data-finish="card"]'));
    await flush();
    const esc = (question(el) as unknown as { _on: Record<string, (e: unknown) => void> })._on.keydown!;
    esc({ key: 'Escape', preventDefault: () => undefined });
    await flush();
    expect(question(el)).toBeNull();
    click(el.querySelector('[data-finish="card"]'));
    await flush();
    click(question(el)!.querySelector('[data-finish-ask="yes"]'));
    expect(ctrl.acts).toEqual([by(END, BEA)]);
    view.unmounted?.();
  });

  it('loading an Ore a Mine brings by itself asks first; another material does not (needlessLoad.ts)', async () => {
    const { ctrl, view, el } = await open(roomOf(caseMineFedPlant()), BEA);
    const button = (label: string): FakeEl => el.querySelectorAll('button').find(b => b.textContent.startsWith(label))!;
    click(button('Load 1 Ore'));
    await flush();
    expect(ctrl.acts).toEqual([]);
    expect(question(el)!.querySelector('.finish-ask-title')!.textContent).toBe(W.loadAskTitle(false));
    expect(question(el)!.querySelectorAll('button').map(b => b.textContent)).toEqual(['Load it anyway', 'Go back']);
    expect(el.querySelector('[data-finish="card"]')).not.toBeNull(); // the Finish buttons stay
    click(question(el)!.querySelector('[data-finish-ask="no"]'));
    await flush();
    expect(question(el)).toBeNull();
    expect(ctrl.acts).toEqual([]);
    expect(w.focused).toBe(el.querySelector('[data-asks="load"]'));
    click(button('Load 1 Ore'));
    await flush();
    click(question(el)!.querySelector('[data-finish-ask="yes"]'));
    await flush();
    expect(ctrl.acts).toEqual([by({ type: 'LOAD_BUILDING_INPUT', pieceId: 'm', material: 'ore' }, BEA)]);
    click(button('Load 1 Plate'));
    await flush();
    expect(question(el)).toBeNull();
    expect(ctrl.acts[1]).toEqual(by({ type: 'LOAD_BUILDING_INPUT', pieceId: 'm', material: 'plate' }, BEA));
    view.unmounted?.();
  });

  it('says how many upgrades are left, and whether a building may be claimed or why not', async () => {
    const said = async (s: GameState): Promise<string> => {
      const { view, el } = await open(roomOf(s), BEA);
      const t = el.querySelector('[data-upgrades-left]')!.textContent!;
      view.unmounted?.();
      return t;
    };
    expect(await said(caseClaimNow())).toBe('You have 3 upgrades left for any of your buildings, and you may also claim one building.');
    expect(await said(caseNotFirst())).toBe(`You have 1 upgrade left for any of your buildings. ${W.noClaimPoint}`);
    expect(await said(play(caseClaimNow(), by({ type: 'CLAIM_BUILDING', pieceId: 'u', controlModule: 1, fromFreeClaim: true }, BEA))))
      .toBe(`You have 2 upgrades left for any of your buildings. ${W.noClaimUsed}`);
  });

  it('two upgrades: "them"', async () => {
    const s = roundEndState(BASE_PIECES(), [{}, { freeUpgrades: 2, inventory: inv(2, 1) }, {}]);
    const { view, el } = await open(roomOf(s), BEA);
    click(el.querySelector('[data-finish="card"]'));
    await flush();
    expect(question(el)!.querySelector('.finish-ask-title')!.textContent).toBe('You still have 2 upgrades. Finish without using them?');
    view.unmounted?.();
  });

  it('no question when nothing would be given up: Finish sends at once', async () => {
    const s = patchPlayer(caseNotFirst(), BEA, { freeUpgradesRemaining: 0 });
    const { ctrl, view, el } = await open(roomOf(s), BEA);
    click(el.querySelector('[data-finish="card"]'));
    await flush();
    expect(question(el)).toBeNull();
    expect(ctrl.acts).toEqual([by(END, BEA)]);
    view.unmounted?.();
  });

  it('closes by itself once it no longer applies (the upgrade used; the host finished for me)', async () => {
    const s = caseNotFirst();
    const { ctrl, view, el } = await open(roomOf(s), BEA);
    click(el.querySelector('[data-finish="card"]'));
    await flush();
    expect(question(el)).not.toBeNull();
    const up = legalActions(s, BEA).find(a => a.type === 'UPGRADE_BUILDING' && a.freeCredits !== undefined)!;
    ctrl.room = { ...ctrl.room, game: play(s, up) };
    view.update();
    expect(question(el)).toBeNull();
    expect(el.querySelector('[data-finish="card"]')).not.toBeNull();

    // Open again, then the host's time limit finishes Bea's round end.
    ctrl.room = roomOf(s);
    view.update();
    click(el.querySelector('[data-finish="card"]'));
    await flush();
    expect(question(el)).not.toBeNull();
    ctrl.room = { ...ctrl.room, game: play(s, by(END, BEA)) };
    view.update();
    expect(question(el)).toBeNull();
    expect(ctrl.acts).toEqual([]);
    view.unmounted?.();
  });

  it('"Done with actions" in the actions step never asks', async () => {
    const { s, p } = at('actions', [], (st, pl) => legalActions(st, pl).some(a => a.type === 'END_ACTIONS'));
    const { ctrl, view, el } = await open(roomOf(s), p);
    expect(el.querySelector('[data-finish]')).toBeNull();
    const done = el.querySelector('.g-end')!.querySelectorAll('button').find(b => b.textContent === 'Done with actions')!;
    click(done);
    expect(ctrl.acts.map(a => a.type)).toEqual(['END_ACTIONS']);
    view.unmounted?.();
  });
});
