// Loading an Ore that a Mine brings by itself (needlessLoad.ts, owner's request 2026-12-23): when the
// material flow fills that very input from a Mine before the next round begins, the load is not lit and has no symbol, a tap still opens the menu, and it asks first. Anything useful
// (another material, a building no Mine feeds, a load that lets the building run now) is as before.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { ROUND_END_PROCEDURE } from '../../engine/config';
import { applyAction, createGame, legalActions } from '../../engine';
import { mineOreArrivals } from '../../engine/rules/flow';
import { playersOverHandLimit } from '../../engine/rules/handLimit';
import { chooseAction as hardBot } from '../../bots/greedyBot';
import { advise } from '../../advice/advise';
import { diceRngFromSeed, rollDice } from '../../session/dice';
import { finishQuestion } from '../finishQuestion';
import { loadQuestion, needlessOreLoad } from '../needlessLoad';
import { tileSymbols } from '../tileSymbols';
import { W } from '../words';
import { gesturesFor, harness, isLit } from './helpers';
import { END, building, by, caseLoadFirst, fedByBelt, inv, loaded, nameOf, play, roundEndState } from './roundEndFixtures';

const DEFAULT = ROUND_END_PROCEDURE.together;
beforeEach(() => { ROUND_END_PROCEDURE.together = true; });
afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });

const BEA = 1 as PlayerId;
const M = { kind: 'piece' as const, pieceId: 'm' };
const load = (material: 'ore' | 'plate' = 'ore'): Action => by({ type: 'LOAD_BUILDING_INPUT', pieceId: 'm', material }, BEA);
const lists = (s: GameState, a: Action): boolean => legalActions(s, BEA).some(x => JSON.stringify(x) === JSON.stringify(a));
const slots = (s: GameState): readonly unknown[] => s.board.find(p => p.id === 'm')!.input!.slots;
const symbols = (s: GameState): string[] => tileSymbols(s, BEA, legalActions(s, BEA)).find(r => r.pieceId === 'm')?.symbols ?? [];

describe('a Plate Factory her belt feeds from the Mine, after its run', () => {
  it('the engine says the Ore comes by itself, and it is there when the next round begins', () => {
    const s = fedByBelt('plateFact');
    expect(lists(s, load())).toBe(true);
    expect(mineOreArrivals(s, 'm')).toEqual([0]);
    expect(needlessOreLoad(s, BEA, load())).toBe(true);
    // It moves once the players before her have finished too.
    const done = play(s, by(END, BEA), by(END, 0));
    expect(done.phase).toBe('roundEnd');
    expect(slots(done)).toEqual(['ore']);
    const next = play(done, by(END, 2));
    expect(next.phase).not.toBe('roundEnd');
    expect(slots(next)).toEqual(['ore']);
    expect(next.players[1]!.inventory.ore).toBe(2); // none of hers was used
  });

  it('is not lit and has no symbol; a tap opens its menu; the load asks first', () => {
    const s = fedByBelt('plateFact');
    const { c, sent } = harness(s, BEA);
    expect(isLit(c.view, M)).toBe(false);
    expect(c.view.tileSymbols ?? []).toEqual([]);
    c.tap(M);
    expect(c.view.hint).toBeNull();
    const item = c.view.menu!.items.find(i => i.id === 'menu:load:ore')!;
    expect(item).toMatchObject({ label: 'Load 1 Ore into the input', enabled: true });
    expect(item.symbol).toBeUndefined();
    c.choose('menu:load:ore');
    expect(sent).toEqual([]);
    expect(c.view.choices).toMatchObject({
      title: 'Load this Ore? Next round this building will be supplied with Ore from the Mine.',
      items: [{ id: 'load:yes', label: 'Load it anyway' }, { id: 'load:no', label: 'Go back' }],
    });
    // Go back: the menu again, nothing sent. The cross closes the question.
    c.choose('load:no');
    expect(c.view.menu?.items.some(i => i.id === 'menu:load:ore')).toBe(true);
    c.choose('menu:load:ore');
    c.cancel();
    expect(c.view.choices).toBeNull();
    expect(sent).toEqual([]);
    // Load it anyway.
    c.tap(M);
    c.choose('menu:load:ore');
    c.choose('load:yes');
    expect(sent).toEqual([load()]);
    expect(applyAction(s, sent[0]!).ok).toBe(true);
  });

  it('something else to do there: lit, without the load symbol', () => {
    const s = fedByBelt('plateFact', { freeUpgrades: 1 });
    expect(isLit(harness(s, BEA).c.view, M)).toBe(true);
    expect(symbols(s)).toEqual(['upgrade']);
  });

  it('one player after another (the older procedure): the same', () => {
    ROUND_END_PROCEDURE.together = false;
    const s = { ...fedByBelt('plateFact'), activePlayerIndex: 1 };
    const a = legalActions(s, BEA).find(x => x.type === 'LOAD_BUILDING_INPUT')!;
    expect(needlessOreLoad(s, BEA, a)).toBe(true);
    expect(slots(play(s, END))).toEqual(['ore']);
  });

  it('in the last round the question does not speak of a next one', () => {
    const s = fedByBelt('plateFact');
    const last = { ...s, stacks: s.stacks.map(k => ({ ...k, pieces: [] })) as unknown as GameState['stacks'], unplacedMines: [] };
    expect(loadQuestion(last, BEA, load())!.title).toBe('Load this Ore? This building is supplied with Ore from the Mine by itself.');
  });

  it('finishing asks nothing about it', () => {
    const s = fedByBelt('plateFact');
    expect(finishQuestion(s, BEA, legalActions(s, BEA), by(END, BEA), nameOf)).toBeNull();
    const { c, sent } = harness(s, BEA);
    c.primary();
    expect(sent).toEqual([by(END, BEA)]);
  });
});

describe('a Plate Factory touching a Mine exit', () => {
  it('is refilled the moment it has run, so no load is listed at all', () => {
    const s = roundEndState([loaded(building('m', 'plateFact', 1, 5, 2, 0), ['ore'])], [{}, { freeUpgrades: 0, meeple: 'm', power: 5, inventory: inv(2) }]);
    const ran = play(s, by({ type: 'OPERATE_BUILDING', pieceId: 'm' }, BEA));
    expect(slots(ran)).toEqual(['ore']);
    expect(legalActions(ran, BEA).some(a => a.type === 'LOAD_BUILDING_INPUT')).toBe(false);
    // Should the input be empty all the same (a hand-made position), the load is as needless as by belt.
    const empty = { ...ran, board: ran.board.map(p => (p.id === 'm' ? { ...p, input: { ...p.input!, slots: [null] } } : p)) };
    expect(needlessOreLoad(empty, BEA, load())).toBe(true);
  });
});

describe('where nothing changes', () => {
  const asBefore = (s: GameState, a: Action = load()): void => {
    expect(needlessOreLoad(s, BEA, a)).toBe(false);
    expect(symbols(s)).toContain('load');
    const { c, sent } = harness(s, BEA);
    expect(isLit(c.view, M)).toBe(true);
    gesturesFor(c, a);
    expect(c.view.choices).toBeNull();
    expect(sent).toEqual([a]);
  };

  it('a building no Mine feeds', () => {
    asBefore(fedByBelt('plateFact', { belt: false }));
    asBefore(caseLoadFirst());
  });

  it('the load lets the building run now (the exception)', () => {
    asBefore(fedByBelt('plateFact', { ran: false }));
    // A Power Plant that has not run: it can run empty, but burns the Ore for more Power Tokens.
    asBefore(fedByBelt('powerPlant', { ran: false }));
    // A Sphere Factory that still needs a second material she holds: Ore, then Plate, then the run.
    const both = fedByBelt('sphereFact', { ran: false, inventory: inv(1, 1) });
    const after = play(both, load());
    expect(legalActions(after, BEA).some(a => a.type === 'OPERATE_BUILDING')).toBe(false);
    asBefore(both);
  });

  it('but not when the load would not make it run: no Power Tokens', () => {
    const s = fedByBelt('plateFact', { ran: false });
    const poor = { ...s, players: s.players.map((p, i) => (i === 1 ? { ...p, powerTokens: 0 } : p)) };
    expect(needlessOreLoad(poor, BEA, load())).toBe(true);
  });
});

describe('a Sphere Factory with one input fed by the Mine and one not', () => {
  /** Turned so that its second input faces the belt. */
  const second = [0, 1, 2, 3, 4, 5].find(rotation => mineOreArrivals(fedByBelt('sphereFact', { rotation }), 'm').join() === '1')!;

  it('the Ore would go into the fed input: needless', () => {
    expect(mineOreArrivals(fedByBelt('sphereFact'), 'm')).toEqual([0]);
    expect(needlessOreLoad(fedByBelt('sphereFact'), BEA, load())).toBe(true);
    expect(needlessOreLoad(fedByBelt('sphereFact', { rotation: second, slots: ['plate', null] }), BEA, load())).toBe(true);
  });

  it('the Ore would go into the other input: needless too, it would keep the Mine\'s Ore out', () => {
    const s = fedByBelt('sphereFact', { rotation: second });
    expect(needlessOreLoad(s, BEA, load())).toBe(true);
    expect(symbols(s)).toEqual([]);
    expect(isLit(harness(s, BEA).c.view, M)).toBe(false);
    // Left alone, the Mine's Ore is there next round and hers is kept; loaded, she has one Ore less and no more in the building.
    const left = play(s, by(END, BEA), by(END, 0)), given = play(s, load(), by(END, BEA), by(END, 0));
    expect(slots(left)).toEqual([null, 'ore']);
    expect(slots(given)).toEqual(['ore', null]);
    expect(given.players[1]!.inventory.ore).toBe(left.players[1]!.inventory.ore - 1);
  });

  it('a Tesseract Factory: needless whichever input the Mine feeds', () => {
    const fed = [0, 1, 2, 3, 4, 5].map(rotation => fedByBelt('tesseractFact', { rotation })).filter(s => mineOreArrivals(s, 'm').length > 0 && lists(s, load()));
    expect(new Set(fed.map(s => mineOreArrivals(s, 'm').join())).size).toBeGreaterThan(1);
    for (const s of fed) expect(needlessOreLoad(s, BEA, load())).toBe(true);
  });
});

describe('a Power Plant fed by the Mine, and a Plate to load too', () => {
  it('is lit with the load symbol for the Plate; only the Ore asks', () => {
    const s = fedByBelt('powerPlant', { inventory: inv(2, 1) });
    expect(needlessOreLoad(s, BEA, load('plate'))).toBe(false);
    expect(symbols(s)).toEqual(['load']);
    const { c, sent } = harness(s, BEA);
    expect(isLit(c.view, M)).toBe(true);
    c.tap(M);
    expect(c.view.menu!.items.map(i => [i.id, i.symbol ?? null])).toEqual(expect.arrayContaining([['menu:load:ore', null], ['menu:load:plate', 'load']]));
    c.choose('menu:load:ore');
    expect(c.view.choices?.title).toBe(W.loadAskTitle(false));
    c.choose('load:no');
    c.choose('menu:load:plate');
    expect(sent).toEqual([load('plate')]);
  });

  it('without a Plate: not lit', () => {
    expect(isLit(harness(fedByBelt('powerPlant'), BEA).c.view, M)).toBe(false);
  });
});

describe('Tutorial mode and the bots', () => {
  it('Tutorial mode never suggests it', () => {
    for (const type of ['plateFact', 'sphereFact', 'powerPlant'] as const) {
      const a = advise(fedByBelt(type), BEA);
      expect(a?.action.type, type).not.toBe('LOAD_BUILDING_INPUT');
    }
  });

  it('the Hard Bot does not make this move in seeded games', { timeout: 120_000 }, () => {
    let listed = 0;
    for (const [seed, pc] of [[71, 2], [72, 3], [73, 4]] as const) {
      let s = createGame(seed, pc), dice = diceRngFromSeed(seed);
      for (let n = 0; n < 4000 && !s.gameOver; n++) {
        const me = (playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId ?? s.turnOrder[s.activePlayerIndex]) as PlayerId;
        if (legalActions(s, me).some(a => needlessOreLoad(s, me, a))) listed++;
        let a = hardBot(s, me);
        expect(needlessOreLoad(s, me, a), `seed ${seed} move ${n}`).toBe(false);
        if (a.type === 'ROLL_DICE') { const [rolls, next] = rollDice(dice, s.mineCount); dice = next; a = { type: 'ROLL_DICE', rolls }; }
        s = play(s, a);
      }
    }
    expect(listed).toBeGreaterThan(0);
  });
});
