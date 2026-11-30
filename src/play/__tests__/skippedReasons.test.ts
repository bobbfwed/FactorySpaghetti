// A Control Module that can no longer be rolled (owner's item 12): the hint says whether it can be
// upgraded now and how, or why not, from the engine's facts; the round-end instruction says how many
// free upgrades are left and which building the rest are tied to; an upgradable module that cannot
// be rolled is pointed out at the start of the round-end steps.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { ROUND_END_PROCEDURE } from '../../engine/config';
import { legalActions } from '../../engine';
import { PlayController } from '../controller';
import { skippedNote } from '../skipped';
import { W } from '../words';
import {
  caseClaimNow, caseLoadFirst, caseSymbols, caseTeleporterOut,
  caseClaimWaits, caseFinished, caseNotFirst, caseSkippedCanUpgrade, caseSkippedOutOfReach, caseSkippedTied, caseSkippedUsed, caseWinWaits, nameOf, play,
} from './roundEndFixtures';
import { parseSaveFile, serializeSaveFile, toSave } from '../../session/save';
import { playingRoom } from '../../session/__tests__/helpers';

const DEFAULT = ROUND_END_PROCEDURE.together;
beforeEach(() => { ROUND_END_PROCEDURE.together = true; });
afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });

const ME = 0 as PlayerId;
const HEAD = 'Control Module 2 cannot be rolled with 3 Mines in play.';
const note = (s: GameState): string | null => skippedNote(s, ME, s.board.find(b => b.id === 'p')!, legalActions(s, ME), true);

function ctl(s: GameState): PlayController {
  const c = new PlayController({ send: (): void => undefined, names: nameOf });
  c.update(s, ME);
  return c;
}

describe('a Control Module that cannot be rolled: can it be upgraded now?', () => {
  it('yes: the menu says how, and the round-end instruction points it out', () => {
    const s = caseSkippedCanUpgrade();
    expect(note(s)).toBe(`${HEAD} Upgrade it now: tap Upgrade with end-of-round upgrades.`);
    const c = ctl(s);
    expect(c.view.notes).toContain('Your Control Module 2 on the Power Plant cannot be rolled with 3 Mines in play: you can upgrade it now.');
    c.tap({ kind: 'piece', pieceId: 'p' });
    expect(c.view.menu?.note).toBe(`${HEAD} Upgrade it now: tap Upgrade with end-of-round upgrades.`);
    expect(c.view.menu?.items.some(i => i.id === 'menu:upgrade:endOfRound' && i.enabled)).toBe(true);
  });

  it('no (a): the free upgrades do not reach a module in the tray', () => {
    const s = caseSkippedOutOfReach();
    expect(note(s)).toBe(`${HEAD} Your 3 free upgrades can raise it to a 5 at most, and your 3, 4 and 5 are on other buildings.`);
    // Not lit (nothing to do there): a tap says it.
    const c = ctl(s);
    expect(c.view.notes.some(n => n.includes('you can upgrade it now'))).toBe(false);
    c.tap({ kind: 'piece', pieceId: 'p' });
    expect(c.view.hint).toBe(note(s));
  });

  it('no (a), with what would make it possible when it is really so (a Mine-credit upgrade elsewhere)', () => {
    const s = caseSkippedOutOfReach(1);
    // With 1 Mine credit the 5 on the Plate Factory can go to a 6, putting the 5 back in the tray.
    expect(legalActions(s, ME).some(a => a.type === 'UPGRADE_BUILDING' && a.fromMineCredit && a.pieceId === 'f5' && a.oldModule === 5)).toBe(true);
    expect(note(s)).toBe(`${HEAD} Your 3 free upgrades can raise it to a 5 at most, and your 3, 4 and 5 are on other buildings. `
      + 'Upgrading your 5 on the Plate Factory with Mine credits first would put it back in your tray.');
    // ... and once done, it can be upgraded with the free upgrades.
    const t = play(s, { type: 'UPGRADE_BUILDING', pieceId: 'f5', oldModule: 5, newModule: 6, fromMineCredit: true } as Action);
    expect(note(t)).toBe(`${HEAD} Upgrade it now: tap Upgrade with end-of-round upgrades.`);
  });

  it('no (b): the free upgrades are tied to another building', () => {
    expect(note(caseSkippedTied())).toBe(`${HEAD} Your free upgrades this round are tied to the Plate Factory.`);
  });

  it('no (c): the free upgrades are used', () => {
    expect(note(caseSkippedUsed())).toBe(`${HEAD} You have used your free upgrades this round.`);
  });

  it('no (d): not the round end, no Mine credits and no Production Increase', () => {
    const s: GameState = { ...caseSkippedCanUpgrade(), phase: 'actions', productionIncreaseBudget: 0 };
    ROUND_END_PROCEDURE.together = false;
    expect(skippedNote(s, ME, s.board.find(b => b.id === 'p')!, [], true))
      .toBe(`${HEAD} Upgrades are paid with the free upgrades at the end of the round, Mine credits or Production Increase; you have none right now.`);
  });

  it('a Production Increase that reaches too little says so', () => {
    const s: GameState = { ...caseSkippedOutOfReach(), phase: 'actions', productionIncreaseBudget: 2 };
    expect(skippedNote(s, ME, s.board.find(b => b.id === 'p')!, [], true))
      .toBe(`${HEAD} Your 2 Production Increase upgrades can raise it to a 4 at most, and your 3 and 4 are on other buildings.`);
  });

  it('on another player\'s turn only what makes it run again', () => {
    const s = caseSkippedOutOfReach();
    expect(skippedNote(s, ME, s.board.find(b => b.id === 'p')!, [], false)).toBe(`${HEAD} Upgrade it to make this building run again.`);
  });

  it('the reach words', () => {
    expect(W.skippedOutOfReach('free', 1, 2, [], false, 3)).toBe('Your 1 free upgrade can raise it to a 2 at most, and a 2 cannot be rolled with 3 Mines in play either.');
    expect(W.skippedOutOfReach('credits', 1, 3, [3], false, 3)).toBe('Your 1 Mine credit can raise it to a 3 at most, and your 3 is on another building.');
    expect(W.skippedOutOfReach('free', 2, 4, [3, 4], true, 3)).toBe('Your 2 free upgrades can raise it to a 4 at most, and your 3 and 4 are already on your buildings.');
  });
});

describe('the prepared states load as saves (the browser check page opens them)', () => {
  it('every case passes the save checks', () => {
    const seats = [{ kind: 'human' as const, name: 'Ann' }, { kind: 'human' as const, name: 'Bea' }, { kind: 'human' as const, name: 'Cy' }];
    for (const make of [caseSkippedCanUpgrade, (): GameState => caseSkippedOutOfReach(1), caseSkippedTied, caseSkippedUsed, caseNotFirst, caseClaimWaits, caseWinWaits, caseFinished,
      caseSymbols, caseClaimNow, caseTeleporterOut, caseLoadFirst]) {
      const g = make();
      const room = playingRoom(g, seats.slice(0, g.playerCount), 0);
      expect(() => parseSaveFile(serializeSaveFile(toSave(room, { savedAt: 1, app: '0.1.10' }))), make.name).not.toThrow();
    }
  });
});

describe('the round-end instruction follows the free upgrades', () => {
  it('before any is used: how many, all on one building', () => {
    const c = ctl(caseSkippedCanUpgrade());
    expect(c.view.instruction).toBe('End of the round: all players take their round-end steps at the same time. '
      + 'You may use your 3 free upgrades (one per Mine, all on one building). Nothing to do? Finish your round-end steps.');
  });

  it('once one is used with more left: the rest are tied to that building, in words', () => {
    const s = caseSkippedCanUpgrade();
    // 6 is in the tray: the Plate Factory's 3 goes to a 4 with one free upgrade.
    const t = play(s, { type: 'UPGRADE_BUILDING', pieceId: 'f3', oldModule: 3, newModule: 4, freeCredits: 1 } as Action);
    const c = ctl(t);
    expect(c.view.instruction).toContain('your 2 free upgrades left (all on the Plate Factory)');
    // The Power Plant's 2 is no longer upgradable this round (the free upgrades are tied): not pointed out, and its hint says why.
    expect(c.view.notes.some(n => n.includes('you can upgrade it now'))).toBe(false);
    expect(note(t)).toBe(`${HEAD} Your free upgrades this round are tied to the Plate Factory.`);
  });

  it('all used and nothing else: nothing left to use', () => {
    const c = ctl(caseSkippedUsed());
    expect(c.view.instruction).toBe('End of the round: all players take their round-end steps at the same time. You have nothing left to use. Finish your round-end steps.');
  });
});
