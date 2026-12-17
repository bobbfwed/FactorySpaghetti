// Tesseract pips, Bonus Tesseract labels and standings, and the fanfare's detection and queue
// (gains, bonuses taken, the last round), for this device's player and for the others.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BONUS_THRESHOLDS } from '../../../engine/config';
import { createGame } from '../../../engine';
import { recomputeBonuses } from '../../../engine/rules/scoring';
import type { GameState } from '../../../engine/state';
import { createBotGame } from '../../../table/botGame';
import { playingRoom } from '../../../session/__tests__/helpers';
import { LAST_ROUND_LINE, roundLines } from '../../../session/describe';
import { installFakeDom, type FakeEl } from '../../guide/__tests__/fakeDom';
import type { Ctx } from '../context';
import { initialUi } from '../context';
import { BONUS_KEYS, bonusHolder, bonusStandings, bonusThreshold, tallyLabel, tessTally, type BonusKey } from '../bonusInfo';
import { pips, tallyPips } from '../pieces';
import { bonusLabels, bonusStrip, tallyRow } from '../bonusUi';
import { seatChips, seatPlates } from '../seats';
import {
  Fanfare, FANFARE_MS, celebrations, enteredLastRound, fanfarePlan, gainText, isLastRound, tesseractGains, type FanfareHost, type FanfareItem,
} from '../tesseractFanfare';

let undo: () => void = () => undefined;
beforeAll(() => { undo = installFakeDom(); });
afterAll(() => undo());

type Bonuses = Partial<Record<BonusKey, boolean>>;
/** A copy of `g` where player `id` has `real` Tesseracts and the given bonuses (the others lose those bonuses). */
function hold(g: GameState, id: number, real: number, bonuses: Bonuses = {}): GameState {
  return {
    ...g,
    players: g.players.map(p => {
      const b = { ...p.bonusTesseracts };
      for (const k of BONUS_KEYS) if (bonuses[k] !== undefined) b[k] = p.id === id ? bonuses[k]! : (bonuses[k] ? false : b[k]);
      return p.id === id ? { ...p, inventory: { ...p.inventory, tesseract: real }, bonusTesseracts: b } : { ...p, bonusTesseracts: b };
    }),
  };
}

const el = (x: HTMLElement): FakeEl => x as unknown as FakeEl;
const pipClasses = (row: HTMLElement): string[] => el(row).children.map(c => (c.classList.contains('tg-pipb') ? `bonus:${c.dataset.bonus}` : c.className));

function ctxFor(game: GameState, me: number | null, phone = true): Ctx {
  const seats = game.players.map((_, i) => ({ kind: i === 0 ? 'human' as const : 'bot' as const, name: ['Ann', 'Bea', 'Cal', 'Dee'][i]! }));
  const room = playingRoom(game, seats, 0);
  return {
    ctrl: { msLeft: () => 0 }, room, game, me, view: {}, play: {}, feel: {}, busy: false, skip: () => undefined,
    upcomingOrder: null, ui: initialUi(), phone, landscape: false, redraw: () => undefined, camera: {},
  } as unknown as Ctx;
}

describe('the Tesseract pip row', () => {
  it('fills the real Tesseracts first, then the bonus ones with a lettered card tag, then the empty ones', () => {
    const row = pips(1, 4, 'Tesseracts', ['investor', 'factoryEmpire']);
    expect(pipClasses(row)).toEqual(['tg-pip on', 'bonus:investor', 'bonus:factoryEmpire', 'tg-pip off']);
    expect(el(row).querySelectorAll('.tg-ptag').map(t => t.textContent)).toEqual(['I', 'F']);
    expect(el(row).classList.contains('has-bonus')).toBe(true);
    expect(el(row).getAttribute('role')).toBe('img');
  });

  it('says what it shows: total of 4, how many made and which bonuses', () => {
    expect(el(pips(1, 4, 'Tesseracts', ['investor', 'factoryEmpire'])).getAttribute('aria-label'))
      .toBe('Tesseracts: 3 of 4, 1 made, 2 bonus (The Investor, Factory Empire)');
    expect(el(pips(2, 4)).getAttribute('aria-label')).toBe('Tesseracts: 2 of 4');
    expect(el(pips(2, 3)).getAttribute('aria-label')).toBe('Tesseracts: 2 of 3');
    expect(pipClasses(pips(0, 4))).toEqual(Array(4).fill('tg-pip off'));
    expect(pipClasses(pips(0, 3))).toEqual(Array(3).fill('tg-pip off'));
  });

  it('is drawn the same for this device\'s player and for the others (one look for every player)', () => {
    const g = hold(hold(createGame(3, 2), 0, 1, { beltWeaver: true }), 1, 1, { investor: true });
    const mine = tallyPips(tessTally(g, 0)), theirs = tallyPips(tessTally(g, 1));
    expect(pipClasses(mine)).toEqual(['tg-pip on', 'bonus:beltWeaver', 'tg-pip off', 'tg-pip off']);
    expect(pipClasses(theirs)).toEqual(['tg-pip on', 'bonus:investor', 'tg-pip off', 'tg-pip off']);
  });

  it('counts what the engine counts', () => {
    const g = hold(createGame(3, 2), 1, 2, { investor: true, beltWeaver: true });
    expect(tessTally(g, 1)).toEqual({ real: 2, bonuses: ['investor', 'beltWeaver'], total: 4, toWin: 4 });
    expect(tallyLabel(tessTally(g, 1))).toContain('4 of 4, 2 made, 2 bonus');
  });

  it('is a button that opens the bonuses where it is not inside another button, and only when there are bonuses', () => {
    const g = hold(createGame(3, 2), 0, 0, { factoryEmpire: true });
    const ctx = ctxFor(g, 0);
    expect(el(tallyRow(ctx, 0)).tagName).toBe('button');
    expect(el(tallyRow(ctx, 0)).getAttribute('aria-label')).toMatch(/Factory Empire\)\. Show the Bonus Tesseracts$/);
    expect(el(tallyRow(ctx, 1)).tagName).toBe('span');
  });
});

describe('the bonus labels under the player chips', () => {
  const g = hold(hold(createGame(5, 4), 1, 1, { investor: true }), 2, 0, { beltWeaver: true, factoryEmpire: true });

  it('hang under the chip of each player holding a bonus, one card per bonus', () => {
    const chips = el(seatChips(ctxFor(g, 0)));
    const labels = (seat: number): string[] => chips.querySelectorAll(`[data-seat-of="${seat}"]`).map(b => b.dataset.bonusLabel!);
    expect(labels(1)).toEqual(['investor']);
    expect(labels(2)).toEqual(['beltWeaver', 'factoryEmpire']);
    expect(labels(3)).toEqual([]);
    // Each is a button naming the bonus and its holder.
    const b = chips.querySelector('[data-bonus-label="investor"]')!;
    expect(b.tagName).toBe('button');
    expect(b.getAttribute('aria-label')).toBe('The Investor, a Bonus Tesseract held by Bea. Show details');
  });

  it('use the first letter on a crowded phone row and the full name with one opponent', () => {
    const crowded = el(seatChips(ctxFor(g, 0)));
    expect(crowded.querySelector('.tg-blabels')!.classList.contains('letter')).toBe(true);
    const two = hold(createGame(5, 2), 1, 0, { investor: true });
    const roomy = el(seatChips(ctxFor(two, 0)));
    expect(roomy.querySelector('.tg-blabels')!.classList.contains('letter')).toBe(false);
    expect(roomy.querySelector('.tg-blabel')!.querySelector('.nm')!.textContent).toBe('The Investor');
  });

  it('show each bonus once on a crowded phone row: the letter tag under the chip, the pips plain', () => {
    const chips = el(seatChips(ctxFor(g, 0)));
    expect(chips.querySelectorAll('.tg-ptag')).toHaveLength(0);
    // The bonus pips are still there (green, after the real ones), just without letters.
    const pipsOf = (seat: number): FakeEl => chips.querySelector(`[data-seat="${seat}"]`)!.querySelector('.tg-pips')!;
    expect(pipsOf(2).querySelectorAll('.tg-pipb').map(p => p.dataset.bonus)).toEqual(['beltWeaver', 'factoryEmpire']);
    expect(pipsOf(2).getAttribute('aria-label')).toContain('2 bonus (Belt Weaver, Factory Empire)');
    for (const [seat, held] of [[1, ['investor']], [2, ['beltWeaver', 'factoryEmpire']]] as const) {
      const letters = chips.querySelectorAll(`[data-seat-of="${seat}"]`).map(b => b.querySelector('.lt')!.textContent);
      expect(letters).toEqual(held.map(k => ({ investor: 'I', beltWeaver: 'B', factoryEmpire: 'F' })[k]));
    }
    // With one opponent the pips keep their letters, as on desktop, and the names hang below.
    const two = el(seatChips(ctxFor(hold(createGame(5, 2), 1, 0, { investor: true }), 0)));
    expect(two.querySelectorAll('.tg-ptag').map(x => x.textContent)).toEqual(['I']);
  });

  it('hang under the desktop plates too, and your own are in your area (not at the top)', () => {
    const plates = el(seatPlates(ctxFor(g, 2, false)));
    expect(plates.querySelectorAll('[data-seat-of="2"]')).toHaveLength(0);
    expect(plates.querySelectorAll('[data-seat-of="1"]')).toHaveLength(1);
    const mine = el(bonusLabels(ctxFor(g, 2, false), 2, { place: 'inline' })!);
    expect(mine.getAttribute('aria-label')).toBe('You: Bonus Tesseracts');
    expect(mine.querySelectorAll('.tg-blabel')).toHaveLength(2);
  });

  it('opens the details of that bonus when tapped (one pop-over at a time)', () => {
    const ctx = ctxFor(g, 0);
    ctx.ui.seat = 3;
    ctx.ui.menuOpen = true;
    const b = el(seatChips(ctx)).querySelector('[data-bonus-label="beltWeaver"]') as unknown as { _on: { click: (e: unknown) => void } };
    b._on.click({ currentTarget: null, stopPropagation: () => undefined });
    expect(ctx.ui.bonus).toEqual(['beltWeaver']);
    expect(ctx.ui.seat).toBeNull();
    expect(ctx.ui.menuOpen).toBe(false);
  });
});

describe('the desktop strip and the standings', () => {
  it('shows the three bonus cards with their holders, on desktop only', () => {
    const g = hold(createGame(5, 3), 1, 0, { investor: true });
    const strip = el(bonusStrip(ctxFor(g, 0, false))!);
    const cards = strip.querySelectorAll('.tg-bscard');
    expect(cards.map(c => c.dataset.bonusCard)).toEqual(['investor', 'beltWeaver', 'factoryEmpire']);
    expect(cards.map(c => c.querySelector('.wn')!.textContent)).toEqual(['Bea', 'none', 'none']);
    expect(cards[1]!.getAttribute('aria-label')).toBe('Belt Weaver, a Bonus Tesseract: not held yet. Show details');
    expect(bonusStrip(ctxFor(g, 0, true))).toBeNull();
  });

  it('agrees with the engine on every state of bot games: the holder leads (or ties for the lead) at or above the threshold', () => {
    let checked = 0;
    for (const seed of [1, 2]) {
      const game = createBotGame(seed, 4, 'greedy');
      for (let n = 0; n < 900 && game.step(); n++) {
        if (n % 20) continue;
        const s = game.state;
        // The engine's own bonus flags for this board.
        const engine = recomputeBonuses(s);
        for (const k of BONUS_KEYS) {
          const holder = bonusHolder(engine, k);
          const st = bonusStandings(engine, k);
          const best = st[0]!.value;
          if (holder === null) expect(best).toBeLessThan(bonusThreshold(k));
          else {
            expect(st.find(x => x.player === holder)!.value).toBe(best);
            expect(best).toBeGreaterThanOrEqual(BONUS_THRESHOLDS[k]);
            expect(st.find(x => x.holds)!.player).toBe(holder);
          }
          checked++;
        }
      }
    }
    // (Fewer states with a free Leverage card every round, #63, the games being shorter: 189.)
    expect(checked).toBeGreaterThan(150);
  });
});

describe('what the fanfare celebrates', () => {
  const base = createGame(7, 3);
  const at = (seq: number, game: GameState): { seq: number; game: GameState } => ({ seq, game });

  it('a real Tesseract made', () => {
    const after = hold(base, 1, 1);
    expect(tesseractGains(base, after)).toEqual([{ kind: 'made', player: 1, count: 1, real: 1, total: 1, toWin: 4 }]);
    expect(gainText(tesseractGains(base, after)[0]!, p => ['You', 'Bea', 'Cal'][p]!)).toBe('Bea made a Tesseract (1 of 4)');
  });

  it('a bonus gained from nobody, and a bonus taken from another player', () => {
    const one = hold(base, 0, 0, { investor: true });
    expect(tesseractGains(base, one)).toEqual([{ kind: 'bonus', player: 0, bonus: 'investor', from: null, total: 1, fromTotal: null, toWin: 4 }]);
    const taken = hold(one, 2, 0, { investor: true });
    const gains = tesseractGains(one, taken);
    expect(gains).toEqual([{ kind: 'bonus', player: 2, bonus: 'investor', from: 0, total: 1, fromTotal: 0, toWin: 4 }]);
    expect(gainText(gains[0]!, p => ['Ann', 'Bea', 'Cal'][p]!)).toBe('Cal takes The Investor from Ann (1 of 4)');
    expect(gainText(gains[0]!, p => ['You', 'Bea', 'Cal'][p]!)).toBe('Cal takes The Investor from you (1 of 4)');
  });

  it('two at once, in order: the Tesseract made first, then the bonus', () => {
    const after = hold(base, 1, 1, { factoryEmpire: true, beltWeaver: true });
    expect(tesseractGains(base, after).map(g => g.kind === 'made' ? 'made' : `bonus:${g.kind === 'bonus' ? g.bonus : ''}`))
      .toEqual(['made', 'bonus:beltWeaver', 'bonus:factoryEmpire']);
  });

  it('nothing when the game is loaded, resumed or joined, for another game, or for an unexplained jump', () => {
    const after = hold(base, 1, 1, { investor: true });
    expect(celebrations(null, at(10, after))).toEqual([]);
    expect(celebrations(at(9, base), at(10, after))).toHaveLength(2);
    expect(celebrations(at(10, base), at(10, after))).toEqual([]);
    expect(celebrations(at(1, base), at(500, after))).toEqual([]);
    expect(celebrations(at(9, createGame(8, 3)), at(10, after))).toEqual([]);
    expect(celebrations(at(9, base), at(10, { ...after, gameOver: true }))).toEqual([]);
  });
});

describe('the last round', () => {
  const g = createGame(4, 2);
  const empty = (s: GameState): GameState => ({ ...s, stacks: s.stacks.map(st => ({ ...st, pieces: [] })) as unknown as GameState['stacks'], pendingMineIds: [], overstockPieces: [] });

  it('is entered by the move after which no piece is left (the turn bar note\'s condition)', () => {
    const last = empty(g);
    expect(isLastRound(g)).toBe(false);
    expect(isLastRound(last)).toBe(true);
    expect(enteredLastRound(g, last)).toBe(true);
    expect(celebrations({ seq: 1, game: g }, { seq: 2, game: last })).toEqual([{ kind: 'lastRound', seed: g.seed, toWin: 4 }]);
  });

  it('is not announced when the game is loaded already in it, nor again on the next moves', () => {
    const last = empty(g);
    expect(celebrations(null, { seq: 5, game: last })).toEqual([]);
    expect(enteredLastRound(last, { ...last, round: last.round })).toBe(false);
    expect(celebrations({ seq: 5, game: last }, { seq: 6, game: last })).toEqual([]);
  });

  it('adds one line to the log', () => {
    expect(roundLines(g, empty(g))).toContain(LAST_ROUND_LINE);
    expect(roundLines(empty(g), empty(g))).not.toContain(LAST_ROUND_LINE);
  });

  it('comes first in the queue, then a Tesseract gained in the same move', () => {
    const after = hold(empty(g), 1, 1);
    const items = celebrations({ seq: 1, game: g }, { seq: 2, game: after });
    expect(items.map(i => i.kind)).toEqual(['lastRound', 'made']);
    const plan = fanfarePlan(items, { reduced: false, start: 300 });
    expect(plan[0]!.at).toBe(300);
    expect(plan[0]!.dur).toBe(FANFARE_MS.lastRound);
    expect(plan[1]!.at).toBe(300 + FANFARE_MS.lastRound + FANFARE_MS.gap);
  });
});

describe('the fanfare queue', () => {
  const g = createGame(7, 3);
  const made = (player: number): FanfareItem => ({ kind: 'made', player, count: 1, real: 1, total: 1, toWin: 4 });
  const bonus = (player: number, from: number | null): FanfareItem => ({ kind: 'bonus', player, bonus: 'investor', from, total: 1, fromTotal: from === null ? null : 0, toWin: 4 });

  it('plays one after another, a quarter quicker when several come at once', () => {
    const plan = fanfarePlan([made(0), bonus(1, 0)], { reduced: false, start: 0 });
    expect(plan.map(s => [s.at, s.dur, s.flight])).toEqual([
      [0, FANFARE_MS.made * 0.75, false],
      [FANFARE_MS.made * 0.75 + FANFARE_MS.gap, FANFARE_MS.taken * 0.75, true],
    ]);
    expect(fanfarePlan([bonus(1, null)], { reduced: false, start: 0 })[0]!.dur).toBe(FANFARE_MS.bonus);
  });

  it('with reduced motion: no flight, banners only (the last round keeps its length)', () => {
    const plan = fanfarePlan([{ kind: 'lastRound', seed: 1, toWin: 4 }, bonus(1, 0)], { reduced: true, start: 0 });
    expect(plan.map(s => s.flight)).toEqual([false, false]);
    expect(plan[0]!.dur).toBe(FANFARE_MS.lastRound);
    expect(plan[1]!.dur).toBe(Math.round(FANFARE_MS.reduced * 0.75));
  });

  it('announces the last round once per game on this device, and plays the sound cues', () => {
    const cues: string[] = [];
    const host: FanfareHost = {
      seatEl: () => null, labelEl: () => null, pipsEl: () => null, name: p => (p === 0 ? 'You' : `P${p}`),
      color: () => '#2f6fd6', reduced: () => true, sound: c => { cues.push(c); },
    };
    const f = new Fanfare(host);
    f.play([{ kind: 'lastRound', seed: g.seed, toWin: 4 }], 0);
    f.play([{ kind: 'lastRound', seed: g.seed, toWin: 4 }], 0);
    expect(f.played.filter(t => t.startsWith('Last round'))).toHaveLength(1);
    expect(cues).toEqual(['lastRound']);
    f.clear();
    f.play([made(0)], 0);
    expect(f.played[f.played.length - 1]).toBe('You made a Tesseract (1 of 4)');
    expect(cues).toEqual(['lastRound', 'tesseract']);
    f.dispose();
  });
});
