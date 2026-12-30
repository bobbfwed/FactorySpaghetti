// Finishing the round end with something left to use (owner's request for 0.2.02): either Finish button
// (the free Leverage card or the Ore instead, #68) first asks "You still have 1 upgrade. Finish
// without using it?" when the engine lists at least one upgrade it could pay for now, and names the
// claim too when I could still make it, now or once an earlier player has claimed (#74).
// The answer that finishes keeps the button's choice; the other goes back. No question when nothing
// could be upgraded or claimed; a time-out while it is open closes it quietly.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { ROUND_END_PROCEDURE } from '../../engine/config';
import { legalActions, oreChoiceFor } from '../../engine';
import { PlayController } from '../controller';
import { W } from '../words';
import { gesturesFor } from './helpers';
import { BASE_PIECES, END, building, by, caseClaimNow, caseClaimWaits, caseNotFirst, inv, nameOf, play, roundEndState } from './roundEndFixtures';

const DEFAULT = ROUND_END_PROCEDURE.together;
beforeEach(() => { ROUND_END_PROCEDURE.together = true; });
afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });

const ANN = 0 as PlayerId;
const BEA = 1 as PlayerId;

function ctl(s: GameState, me: PlayerId): { c: PlayController; sent: Action[] } {
  const sent: Action[] = [];
  const c = new PlayController({ send: (a): void => { sent.push(a); }, names: nameOf });
  c.update(s, me);
  return { c, sent };
}

const freeUps = (s: GameState, p: PlayerId): Action[] =>
  legalActions(s, p).filter(a => a.type === 'UPGRADE_BUILDING' && a.freeCredits !== undefined);

const ids = (c: PlayController): string[] => c.view.choices?.items.map(i => i.id) ?? [];

/** Bea with `n` upgrades on her Plate Factory (module 3) and modules 4… in her tray. */
function withUpgrades(n: number): GameState {
  return roundEndState(BASE_PIECES(), [{}, { freeUpgrades: n, inventory: inv(2, 1) }, {}]);
}

describe('the big Finish button with an upgrade left', () => {
  it('asks first; "go back" sends nothing; "finish" sends the Done of the button (the card)', () => {
    const s = caseNotFirst();
    expect(s.players[BEA]!.freeUpgradesRemaining).toBe(1);
    expect(freeUps(s, BEA).length).toBeGreaterThan(0);
    const { c, sent } = ctl(s, BEA);
    expect(c.view.primary?.label).toBe(W.roundEndDoneCard);
    c.primary();
    expect(sent).toEqual([]);
    expect(c.view.choices?.title).toBe('You still have 1 upgrade. Finish without using it?');
    expect(ids(c)).toEqual(['finish:yes', 'finish:no']);
    const yes = c.view.choices!.items[0]!;
    expect(yes).toMatchObject({ label: W.finishUpgradesYes, danger: true });
    expect(yes.detail).toBe(`${W.finishEnds(true)}: ${W.finishTakesCard}`);
    expect(c.view.choices!.items[1]).toMatchObject({ label: W.finishUpgradesNo, detail: W.finishBackDetail });
    c.choose('finish:no');
    expect(c.view.choices).toBeNull();
    expect(c.view.hint).toBeNull();
    expect(sent).toEqual([]);
    c.primary();
    c.choose('finish:yes');
    expect(sent).toEqual([by(END, BEA)]);
  });

  it('the ✕ (cancel) goes back too', () => {
    const { c, sent } = ctl(caseNotFirst(), BEA);
    c.primary();
    expect(c.view.choices).not.toBeNull();
    c.cancel();
    expect(c.view.choices).toBeNull();
    expect(sent).toEqual([]);
  });

  it('says "2 upgrades … them" for more than one', () => {
    const s = withUpgrades(2);
    expect(freeUps(s, BEA).length).toBeGreaterThan(0);
    const { c } = ctl(s, BEA);
    c.primary();
    expect(c.view.choices?.title).toBe('You still have 2 upgrades. Finish without using them?');
  });

  it('one at a time (the toggle off): the active player is asked, and the answer says the turn ends', () => {
    ROUND_END_PROCEDURE.together = false;
    const s = caseNotFirst();
    expect(freeUps(s, ANN).length).toBeGreaterThan(0);
    const { c, sent } = ctl(s, ANN);
    c.primary();
    expect(c.view.choices?.title).toBe(W.finishUpgradesTitle(1));
    expect(c.view.choices!.items[0]!.detail!.startsWith(W.finishEnds(false))).toBe(true);
    c.choose('finish:yes');
    expect(sent).toEqual([END]);
  });
});

describe('the Ore button with an upgrade left', () => {
  it('asks the same question; "finish" sends the Done with the Ore (the choice is kept)', () => {
    const s = caseNotFirst();
    const ore = oreChoiceFor(s, BEA);
    expect(ore).toBeGreaterThan(0);
    const { c, sent } = ctl(s, BEA);
    c.choose('roundEnd:ore');
    expect(sent).toEqual([]);
    expect(c.view.choices?.title).toBe(W.finishUpgradesTitle(1));
    expect(c.view.choices!.items[0]!.detail).toBe(`${W.finishEnds(true)}: ${W.finishTakesOre(ore)}`);
    c.choose('finish:yes');
    expect(sent).toEqual([{ type: 'END_ACTIONS', take: 'ore', by: BEA }]);
  });

  it('"go back", then the big button: the card this time', () => {
    const { c, sent } = ctl(caseNotFirst(), BEA);
    c.choose('roundEnd:ore');
    c.choose('finish:no');
    c.primary();
    c.choose('finish:yes');
    expect(sent).toEqual([by(END, BEA)]);
  });
});

describe('no question', () => {
  it('when the upgrades are used', () => {
    const s = caseNotFirst();
    const used = { ...s, players: s.players.map((p, i) => (i === BEA ? { ...p, freeUpgradesRemaining: 0 } : p)) };
    const a = ctl(used, BEA);
    a.c.primary();
    expect(a.sent).toEqual([by(END, BEA)]);
    const b = ctl({ ...used }, BEA);
    b.c.choose('roundEnd:ore');
    expect(b.sent).toEqual([{ type: 'END_ACTIONS', take: 'ore', by: BEA }]);
  });

  it('when the engine lists no upgrade (nothing higher in the tray)', () => {
    // Bea's only modules left in the tray are 1 and 2: her 3 and 4 cannot go up.
    const s = roundEndState([...BASE_PIECES(), building('m', 'powerPlant', 1, 4, -2, 0)],
      [{}, { hand: [1, 2], freeUpgrades: 1, inventory: inv(2, 1) }, {}]);
    expect(s.players[BEA]!.freeUpgradesRemaining).toBe(1);
    expect(freeUps(s, BEA)).toEqual([]);
    const { c, sent } = ctl(s, BEA);
    c.primary();
    expect(c.view.choices).toBeNull();
    expect(sent).toEqual([by(END, BEA)]);
  });

  it('after the last upgrade is spent', () => {
    const s = caseNotFirst();
    const up = freeUps(s, BEA)[0]!;
    const t = play(s, up);
    expect(t.players[BEA]!.freeUpgradesRemaining).toBe(0);
    const { c, sent } = ctl(t, BEA);
    c.primary();
    expect(sent).toEqual([by(END, BEA)]);
  });
});

describe('with a claim left too', () => {
  it('a claim I could make now: one question names both', () => {
    const s = caseClaimNow();
    const { c, sent } = ctl(s, BEA);
    c.primary();
    expect(sent).toEqual([]);
    expect(c.view.choices?.title).toBe('You still have 3 upgrades and may still claim a building. Finish without using them or claiming?');
    expect(c.view.choices!.items.map(i => i.label)).toEqual(['Finish without upgrading or claiming', 'Go back']);
    c.choose('finish:yes');
    expect(sent).toEqual([by(END, BEA)]);
  });

  it('a claim that waits: one question names both, and for whom; "finish" sends the Done, "go back" sends nothing', () => {
    const s = caseClaimWaits();
    expect(freeUps(s, BEA).length).toBeGreaterThan(0);
    const { c, sent } = ctl(s, BEA);
    c.primary();
    expect(c.view.choices?.title).toBe('You still have 4 upgrades, and your claim waits for Ann. Finish without using them or claiming?');
    expect(c.view.choices!.items.map(i => i.label)).toEqual([W.finishBothYes, W.finishBothNo]);
    c.choose('finish:no');
    expect(sent).toEqual([]);
    c.choose('roundEnd:ore');
    expect(c.view.choices?.title).toBe(W.finishBothTitle(4, 'Ann'));
    c.choose('finish:yes');
    expect(sent).toEqual([{ type: 'END_ACTIONS', take: 'ore', by: BEA }]);
  });
});

describe('the host\'s time limit ends the round end while the question is open', () => {
  it('taken together: the question closes quietly and does not come back', () => {
    const s = caseNotFirst();
    const { c, sent } = ctl(s, BEA);
    c.primary();
    expect(c.view.choices).not.toBeNull();
    // The host ends Bea's round-end steps (the time limit sends her Done).
    const t = play(s, by(END, BEA));
    c.update(t, BEA);
    expect(c.view.choices).toBeNull();
    expect(c.view.hint).toBeNull();
    expect(c.view.step).toBe('waiting');
    expect(sent).toEqual([]);
    expect(c.gesture.k).toBe('idle');
  });

  it('one at a time: the round end is over for the player, the question gone', () => {
    ROUND_END_PROCEDURE.together = false;
    const s = caseNotFirst();
    const { c } = ctl(s, ANN);
    c.primary();
    expect(c.view.choices).not.toBeNull();
    c.update(play(s, END), ANN);
    expect(c.view.choices).toBeNull();
    expect(c.view.hint).toBeNull();
    expect(c.gesture.k).toBe('idle');
  });
});

describe('the gesture helper finishes through the question', () => {
  it('END_ACTIONS (card and Ore) reaches the engine as listed', () => {
    const s = caseNotFirst();
    for (const a of legalActions(s, BEA).filter(x => x.type === 'END_ACTIONS')) {
      const { c, sent } = ctl(s, BEA);
      gesturesFor(c, a);
      expect(sent).toEqual([a]);
    }
  });
});
