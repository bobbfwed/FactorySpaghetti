// The end of the round (owner's item 13): the symbols of each lit tile, from the listed moves, and
// the single "Run and collect" (the run, then the collect the engine lists after it).

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { ROUND_END_PROCEDURE } from '../../engine/config';
import { applyAction, legalActions } from '../../engine';
import { PlayController } from '../controller';
import { collectAfterRun, symbolRowWords, tileSymbols, type TileSymbolRow } from '../tileSymbols';
import { W } from '../words';
import { allItems, isLit } from './helpers';
import {
  BASE_PIECES, END, building, by, caseClaimNow, caseClaimWaits, caseLoadFirst, caseSymbols, caseTeleporterOut, inv, nameOf, play, roundEndState,
} from './roundEndFixtures';

const DEFAULT = ROUND_END_PROCEDURE.together;
beforeEach(() => { ROUND_END_PROCEDURE.together = true; });
afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });

const BEA = 1 as PlayerId;
const rows = (s: GameState, me: PlayerId = BEA): Record<string, TileSymbolRow> =>
  Object.fromEntries(tileSymbols(s, me, legalActions(s, me)).map(r => [r.pieceId, r]));

function ctl(s: GameState, me: PlayerId = BEA): { c: PlayController; sent: Action[] } {
  const sent: Action[] = [];
  const c = new PlayController({ send: (a): void => { sent.push(a); }, names: nameOf });
  c.update(s, me);
  return { c, sent };
}
const item = (c: PlayController, id: string): ReturnType<typeof allItems>[number] | undefined => allItems(c.view).find(i => i.id === id);

describe('the symbols of each lit tile', () => {
  it('upgrade only; run and collect in place of run and collect; nothing on other players\' buildings', () => {
    const r = rows(caseSymbols());
    expect(r.b).toMatchObject({ symbols: ['upgrade'], waiting: [], more: false });
    expect(r.m).toMatchObject({ symbols: ['runCollect', 'upgrade'] });
    expect(r.a).toBeUndefined();
    expect(r.c).toBeUndefined();
  });

  it('plain run when the product goes to the player (an output teleporter)', () => {
    const r = rows(caseTeleporterOut());
    expect(r.m!.symbols).toContain('run');
    expect(r.m!.symbols).not.toContain('runCollect');
  });

  it('load when the input is empty (and no run yet)', () => {
    const r = rows(caseLoadFirst());
    expect(r.m!.symbols).toContain('load');
    expect(r.m!.symbols).not.toContain('run');
    expect(r.m!.symbols).not.toContain('runCollect');
  });

  it('collect alone when only the output can be collected', () => {
    const s = caseSymbols();
    const ran = play(s, by({ type: 'OPERATE_BUILDING', pieceId: 'm' }, BEA));
    // (Its input is empty again and Bea holds an Ore: it can be loaded too.)
    expect(rows(ran).m!.symbols).toEqual(['collect', 'upgrade', 'load']);
  });

  it('claim on the buildings a free claim is listed for', () => {
    const r = rows(caseClaimNow());
    expect(r.u!.symbols).toEqual(['claim']);
    expect(r.v!.symbols).toEqual(['claim']);
    // Her own building: a claim (a second module) and an upgrade.
    expect(r.b!.symbols).toEqual(['claim', 'upgrade']);
  });

  it('a claim made to wait: shown waiting on the buildings it could take once the wait ends', () => {
    const r = rows(caseClaimWaits());
    expect(r.u).toMatchObject({ symbols: [], waiting: ['claim'] });
    expect(r.v).toMatchObject({ symbols: [], waiting: ['claim'] });
    expect(r.b!.symbols).toEqual(['upgrade']);
    expect(r.b!.waiting).toEqual(['claim']);
    expect(symbolRowWords('Plate Factory', r.u!)).toBe('Plate Factory: claim, waiting for an earlier player');
  });

  it('several at once, most important first, at most four with a "+"', () => {
    const r = rows(caseClaimNow());
    expect(symbolRowWords('Plate Factory', r.b!)).toBe('Plate Factory: claim, upgrade');
    const many: TileSymbolRow = { pieceId: 'x', symbols: ['runCollect', 'claim', 'upgrade', 'load'], waiting: [], more: true };
    expect(symbolRowWords('Plate Factory', many)).toBe('Plate Factory: run and collect, claim, upgrade, load and more');
  });

  it('nothing for a finished player, nothing outside the round end', () => {
    const s = play(caseSymbols(), by(END, BEA));
    expect(tileSymbols(s, BEA, legalActions(s, BEA))).toEqual([]);
    const t = { ...caseSymbols(), phase: 'actions' as const };
    expect(tileSymbols(t, BEA, legalActions(caseSymbols(), BEA))).toEqual([]);
    expect(tileSymbols(caseSymbols(), null, [])).toEqual([]);
  });

  it('toggle off (one at a time): only the active player has symbols', () => {
    ROUND_END_PROCEDURE.together = false;
    const s = caseSymbols();
    expect(tileSymbols(s, BEA, legalActions(s, BEA))).toEqual([]);
    const ann = rows(s, 0 as PlayerId);
    expect(ann.a!.symbols).toEqual(['upgrade']);
  });

  it('the controller puts them in the view, and the menu entries carry the same symbols', () => {
    const { c } = ctl(caseSymbols());
    expect(c.view.tileSymbols?.map(r => r.pieceId).sort()).toEqual(['b', 'm']);
    c.tap({ kind: 'piece', pieceId: 'm' });
    expect(c.view.menu!.items[0]).toMatchObject({ id: 'menu:runCollect', label: 'Run and collect', symbol: 'runCollect' });
    expect(c.view.menu!.items.find(i => i.id === 'menu:run')?.symbol).toBe('run');
    expect(c.view.menu!.items.find(i => i.id === 'menu:upgrade:endOfRound')?.symbol).toBe('upgrade');
  });
});

describe('Run and collect', () => {
  it('is first in the menu when the product would wait in the output, not with an output teleporter', () => {
    expect(collectAfterRun(caseSymbols(), BEA, by({ type: 'OPERATE_BUILDING', pieceId: 'm' }, BEA))).toMatchObject({ type: 'COLLECT_OUTPUT', pieceId: 'm', by: BEA });
    const t = ctl(caseTeleporterOut()).c;
    t.tap({ kind: 'piece', pieceId: 'm' });
    expect(item(t, 'menu:runCollect')).toBeUndefined();
    expect(item(t, 'menu:run')).toMatchObject({ enabled: true });
  });

  it('not when the collect would be impossible (6 Plates already held)', () => {
    const s = roundEndState([...BASE_PIECES(), { ...building('m', 'plateFact', 1, 5, -3, 0), input: { slots: ['ore'], teleporters: [] } }],
      [{}, { hand: [1, 2, 4, 6, 7, 8], meeple: 'm', power: 5, inventory: inv(0, 6) }, {}]);
    const { c } = ctl(s);
    c.tap({ kind: 'piece', pieceId: 'm' });
    expect(item(c, 'menu:runCollect')).toBeUndefined();
    expect(item(c, 'menu:run')).toMatchObject({ enabled: true });
  });

  it('sends the run, then the collect once the run shows in the state', () => {
    const s = caseSymbols();
    const { c, sent } = ctl(s);
    c.tap({ kind: 'piece', pieceId: 'm' });
    c.choose('menu:runCollect');
    const run = by({ type: 'OPERATE_BUILDING', pieceId: 'm' } as Action, BEA);
    expect(sent).toEqual([run]);
    // While the two moves are on their way the building takes no other choice.
    expect(isLit(c.view, { kind: 'piece', pieceId: 'm' })).toBe(false);
    const after = play(s, run);
    c.update(after, BEA);
    expect(sent).toEqual([run, by({ type: 'COLLECT_OUTPUT', pieceId: 'm' } as Action, BEA)]);
    const done = play(after, sent[1]!);
    c.update(done, BEA);
    expect(done.players[BEA]!.inventory.plate).toBe(1);
    expect(c.view.hint).toBeNull();
  });

  it('waits through another player\'s move arriving between the two', () => {
    const s = caseSymbols();
    const { c, sent } = ctl(s);
    c.tap({ kind: 'piece', pieceId: 'm' });
    c.choose('menu:runCollect');
    // Ann upgrades first (the host applied her move before Bea's run).
    const annMoved = play(s, { type: 'UPGRADE_BUILDING', pieceId: 'a', oldModule: 3, newModule: 4, freeCredits: 1 });
    c.update(annMoved, BEA);
    expect(sent).toHaveLength(1);
    const after = play(annMoved, sent[0]!);
    c.update(after, BEA);
    expect(sent[1]).toMatchObject({ type: 'COLLECT_OUTPUT', pieceId: 'm', by: BEA });
    expect(applyAction(after, sent[1]!).ok).toBe(true);
  });

  it('a refused second move: says so and leaves the product in the output', () => {
    const s = caseSymbols();
    const { c, sent } = ctl(s);
    c.tap({ kind: 'piece', pieceId: 'm' });
    c.choose('menu:runCollect');
    const after = play(s, sent[0]!);
    c.update(after, BEA);
    expect(sent).toHaveLength(2);
    c.refused('That move is not available right now.');
    expect(c.view.hint).toBe('That move is not available right now.');
    // The collect is still offered on its own.
    c.tap({ kind: 'piece', pieceId: 'm' });
    expect(item(c, 'menu:collect')).toMatchObject({ enabled: true });
  });

  it('a collect no longer listed after the run: one sentence, nothing sent', () => {
    const s = caseSymbols();
    const { c, sent } = ctl(s);
    c.tap({ kind: 'piece', pieceId: 'm' });
    c.choose('menu:runCollect');
    // (Hand-made: the run went through but the output is empty again, so no collect is listed.)
    const after = play(s, sent[0]!);
    const emptied: GameState = { ...after, board: after.board.map(p => (p.id === 'm' ? { ...p, output: { slots: [null], teleporters: [] } } : p)) };
    c.update(emptied, BEA);
    expect(sent).toHaveLength(1);
    expect(c.view.hint).toBe(W.collectAfterRunFailed);
  });

  it('with several ways to run (the supply chooser) the way is chosen first, then the collect follows', () => {
    // Bea's teleporter on the input: she can provide the Ore herself.
    const s = roundEndState([...BASE_PIECES(), { ...building('m', 'plateFact', 1, 5, -3, 0), input: { slots: [null], teleporters: [1] } }],
      [{}, { hand: [1, 2, 4, 6, 7, 8], meeple: 'm', power: 5, inventory: inv(2) }, {}]);
    const runs = legalActions(s, BEA).filter(a => a.type === 'OPERATE_BUILDING');
    expect(runs.length).toBeGreaterThan(0);
    const { c, sent } = ctl(s);
    c.tap({ kind: 'piece', pieceId: 'm' });
    const rc = item(c, 'menu:runCollect');
    expect(rc).toMatchObject({ enabled: true });
    c.choose('menu:runCollect');
    if (c.view.choices) {
      expect(c.view.choices.title).toBe(W.runCollectPick);
      c.choose(c.view.choices.items[0]!.id);
    }
    expect(sent[0]).toMatchObject({ type: 'OPERATE_BUILDING', pieceId: 'm', by: BEA });
    c.update(play(s, sent[0]!), BEA);
    expect(sent[1]).toMatchObject({ type: 'COLLECT_OUTPUT', pieceId: 'm', by: BEA });
  });

  it('with the toggle off (one at a time) the pair is sent without a player named', () => {
    ROUND_END_PROCEDURE.together = false;
    // Bea is the active player here (round-end order Bea, Ann, Cy).
    const s = roundEndState([...BASE_PIECES(), { ...building('m', 'plateFact', 1, 5, -3, 0), input: { slots: ['ore'], teleporters: [] } }],
      [{}, { hand: [1, 2, 4, 6, 7, 8], meeple: 'm', power: 5 }, {}], { order: [1, 0, 2] as PlayerId[] });
    const { c, sent } = ctl(s);
    c.tap({ kind: 'piece', pieceId: 'm' });
    c.choose('menu:runCollect');
    expect(sent).toEqual([{ type: 'OPERATE_BUILDING', pieceId: 'm' }]);
    c.update(play(s, sent[0]!), BEA);
    expect(sent[1]).toEqual({ type: 'COLLECT_OUTPUT', pieceId: 'm' });
  });
});
