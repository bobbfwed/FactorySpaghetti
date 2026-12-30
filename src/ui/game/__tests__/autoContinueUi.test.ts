// The countdown on the big button, on the table screen (autoContinueUi.ts): what holds it back (the
// introduction, Tutorial mode, a bot playing the seat, a held game, a hidden page, a question or a
// panel open, the picture catching up), and how the button shows it: "Roll 1 die · 20" with a
// "Wait" beside it, the button's name said once, its move name (data-act) unchanged by the number.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installFakeDom, type FakeEl } from '../../guide/__tests__/fakeDom';
import type { PlayView } from '../../../play';
import type { AutoView } from '../../../play/autoContinue';
import { W } from '../../../play/words';
import { autoFacts, runningAuto, type AutoInputs } from '../autoContinueUi';
import type { Ctx } from '../context';
import { initialUi } from '../context';
import { goBackButton, primaryButton } from '../turnBar';

let undo: () => void = () => undefined;
beforeAll(() => { undo = installFakeDom(); });
afterAll(() => undo());

const STEP = { step: 'roll' as const, key: 'roll|3|0|0' };

function inputs(patch: Partial<AutoInputs> = {}, view: Partial<AutoInputs['view']> = {}): AutoInputs {
  return {
    view: { autoStep: STEP, prompts: [], discard: null, choices: null, menu: null, confirmBar: null, selection: null, ...view },
    room: { hold: false }, gameOver: false, ui: initialUi(), uprightPhone: false,
    busy: false, locked: false, tutor: false, hidden: false, covered: false, ...patch,
  };
}

describe('what holds the countdown back', () => {
  it('nothing: it runs for the marked step', () => {
    expect(autoFacts(inputs())).toEqual({ step: STEP, held: false });
  });

  it('no step: none (and none once the game is over)', () => {
    expect(autoFacts(inputs({}, { autoStep: null })).step).toBeNull();
    expect(autoFacts(inputs({ gameOver: true })).step).toBeNull();
  });

  it('the introduction, Tutorial mode, a bot or a move in flight (locked), a held game, a hidden page, the guide, the picture catching up', () => {
    const held = (p: Partial<AutoInputs>): boolean => autoFacts(inputs(p)).held;
    expect(held({ room: { hold: false, introWait: [1] } })).toBe(true);
    expect(held({ tutor: true })).toBe(true);
    expect(held({ locked: true })).toBe(true);
    expect(held({ room: { hold: true } })).toBe(true);
    expect(held({ hidden: true })).toBe(true);
    expect(held({ covered: true })).toBe(true);
    expect(held({ busy: true })).toBe(true);
  });

  it('a question for me, or something started (a menu, a choice, a confirm bar, a selection)', () => {
    const held = (v: Partial<AutoInputs['view']>): boolean => autoFacts(inputs({}, v)).held;
    expect(held({ prompts: [{ id: 'op:a' }] as unknown as PlayView['prompts'] })).toBe(true);
    expect(held({ discard: {} as NonNullable<PlayView['discard']> })).toBe(true);
    expect(held({ choices: { title: 'x', items: [] } })).toBe(true);
    expect(held({ menu: {} as PlayView['menu'] })).toBe(true);
    expect(held({ confirmBar: { confirm: true, rotate: false, cancel: true } })).toBe(true);
    expect(held({ selection: { kind: 'card', label: 'x' } })).toBe(true);
  });

  it('a panel open: the game menu, a Leverage card, the hand, a player, the bonuses, the cards played, an information card', () => {
    const held = (patch: Partial<ReturnType<typeof initialUi>>): boolean => autoFacts(inputs({ ui: { ...initialUi(), ...patch } })).held;
    expect(held({ menuOpen: true })).toBe(true);
    expect(held({ card: 'embezzlement' })).toBe(true);
    expect(held({ handOpen: true })).toBe(true);
    expect(held({ seat: 2 })).toBe(true);
    expect(held({ bonus: [] })).toBe(true);
    expect(held({ plays: { seq: null } })).toBe(true);
    expect(held({ about: { target: { kind: 'deck' }, reason: null, asked: true } })).toBe(true);
  });

  it('on a phone held upright, the pulled-up bar; held sideways (always open) or hidden, it runs', () => {
    const ui = { ...initialUi(), sheetOpen: true };
    expect(autoFacts(inputs({ ui, uprightPhone: true })).held).toBe(true);
    expect(autoFacts(inputs({ ui, uprightPhone: false })).held).toBe(false);
    const hidden: AutoInputs['ui'] = { ...initialUi(), sheetOpen: false };
    expect(autoFacts(inputs({ ui: { ...hidden, ...{ sheetHidden: true } }, uprightPhone: true })).held).toBe(false);
  });
});

describe('the big button with the countdown', () => {
  const running: AutoView = { step: 'roll', seconds: 14, total: 20, waited: false };
  let waits = 0;
  function ctx(auto: AutoView | null, enabled = true): Ctx {
    const view = { primary: { label: 'Roll 1 die', enabled }, confirmBar: null, menu: null, choices: null, autoStep: STEP } as unknown as PlayView;
    return { view, play: { primary: () => undefined }, auto: { view: auto, wait: () => { waits++; } }, game: { gameOver: false }, room: {}, me: 0 } as unknown as Ctx;
  }
  const el = (c: Ctx): FakeEl => primaryButton(c) as unknown as FakeEl;

  it('shows "· 14" after the label, with Wait beside it; the name says once that it rolls by itself', () => {
    const row = el(ctx(running));
    expect(row.classList.contains('tg-autorow')).toBe(true);
    const btn = row.querySelector('.tg-primary')!;
    expect(btn.textContent).toBe('Roll 1 die·\u00a014');
    expect(btn.querySelector('.tg-autocount')!.getAttribute('aria-hidden')).toBe('true');
    expect(btn.getAttribute('aria-label')).toBe(`Roll 1 die. ${W.autoSoon('roll', 20)}`);
    expect(btn.getAttribute('aria-label')).toBe('Roll 1 die. Rolls by itself in 20 seconds');
    // The move control's name does not change with the number (the double-tap guard keeps it).
    expect(btn.dataset.act).toBe('primary:Roll 1 die');
    const wait = row.querySelector('.tg-autowait')!;
    expect(wait.textContent).toBe(W.autoWait);
    expect(wait.getAttribute('aria-label')).toBe(W.autoWaitDetail);
  });

  it('the same name at 3 seconds as at 14 (nothing said each second)', () => {
    const a = el(ctx(running)).querySelector('.tg-primary')!;
    const b = el(ctx({ ...running, seconds: 3 })).querySelector('.tg-primary')!;
    expect(b.getAttribute('aria-label')).toBe(a.getAttribute('aria-label'));
    expect(b.dataset.act).toBe(a.dataset.act);
  });

  it('after Wait, while held, or for a disabled button: the plain button as before', () => {
    for (const c of [ctx({ ...running, seconds: null, waited: true }), ctx({ ...running, seconds: null }), ctx(running, false), ctx(null)]) {
      const btn = el(c);
      expect(btn.classList.contains('tg-primary')).toBe(true);
      expect(btn.querySelector('.tg-autocount')).toBeNull();
      expect(btn.getAttribute('aria-label')).toBeNull();
    }
  });

  it('End turn: no Wait, but "Move meeple" beside it, whether the countdown runs or not; not a second time elsewhere', () => {
    const chosen: string[] = [];
    const meeple = (auto: AutoView | null, extra: Partial<Ctx> = {}): Ctx => {
      const view = {
        primary: { label: W.endTurn, enabled: true, ends: true }, confirmBar: null, menu: null, choices: null, autoStep: { step: 'endTurn', key: 'e' },
        back: { id: 'back:meeple', label: W.moveMeeple, detail: W.moveMeepleDetail, enabled: true },
      } as unknown as PlayView;
      return { ...ctx(auto), view, play: { primary: () => undefined, choose: (id: string) => { chosen.push(id); } }, ...extra } as unknown as Ctx;
    };
    const run: AutoView = { step: 'endTurn', seconds: 10, total: 10, waited: false };
    for (const auto of [run, { ...run, seconds: null }, null]) {
      const row = el(meeple(auto));
      expect(row.classList.contains('tg-autorow')).toBe(true);
      expect(row.querySelector('.tg-primary')!.textContent).toBe(auto === run ? 'End turn·\u00a010' : 'End turn');
      expect(row.querySelector('.tg-autowait')).toBeNull();
      const move = row.querySelector('.tg-remeeple')!;
      expect(move.textContent).toBe('Move meeple');
      expect(move.dataset.act).toBe('back:meeple');

      expect(goBackButton(meeple(auto))).toBeNull();
    }
    // Where Confirm was just pressed it waits with the big button, greyed.
    const paused = el(meeple(run, { bigPaused: true })).querySelector('.tg-remeeple')!;
    expect(paused.getAttribute('aria-disabled')).toBe('true');
    expect(paused.dataset.ends).toBe('1');
  });

  it('only for the step the view marks (not a countdown left from another step)', () => {
    expect(runningAuto({ view: running }, { autoStep: { step: 'endTurn', key: 'x' } })).toBeNull();
    expect(runningAuto({ view: running }, { autoStep: null })).toBeNull();
    expect(runningAuto({ view: running }, { autoStep: STEP })).toBe(running);
    expect(waits).toBe(0);
  });
});
