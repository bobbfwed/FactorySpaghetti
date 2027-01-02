// A Control Module that can no longer be rolled (owner's item 12): the hint says whether it can be
// upgraded now and how, or why not, from the engine's facts; the round-end instruction says how many
// upgrades are left and whether a building may be claimed; an upgradable module that cannot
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
  caseClaimWaits, caseFinished, caseNotFirst, caseSkippedCanUpgrade, caseSkippedOutOfReach, caseSkippedUsed, caseWinWaits, nameOf, play,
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
    expect(note(s)).toBe(`${HEAD} Upgrade it now: tap Upgrade a Control Module.`);
    const c = ctl(s);
    expect(c.view.notes).toContain('Your Control Module 2 on the Power Plant cannot be rolled with 3 Mines in play: you can upgrade it now.');
    c.tap({ kind: 'piece', pieceId: 'p' });
    expect(c.view.menu?.note).toBe(`${HEAD} Upgrade it now: tap Upgrade a Control Module.`);
    expect(c.view.menu?.items.find(i => i.id === 'menu:upgrade:round')).toMatchObject({ enabled: true, label: 'Upgrade a Control Module', detail: 'You have 3 upgrades left' });
  });

  it('no (a): the upgrades do not reach a module in the tray', () => {
    const s = caseSkippedOutOfReach();
    expect(note(s)).toBe(`${HEAD} Your 3 upgrades can raise it to a 5 at most, and your 3, 4, and 5 are on other buildings.`);
    // Not lit (nothing to do there): a tap says it.
    const c = ctl(s);
    expect(c.view.notes.some(n => n.includes('you can upgrade it now'))).toBe(false);
    c.tap({ kind: 'piece', pieceId: 'p' });
    expect(c.view.hint).toBe(note(s));
  });

  it('no (b): the upgrades are used', () => {
    expect(note(caseSkippedUsed())).toBe(`${HEAD} You have used your upgrades this round.`);
  });

  it('no (c): not the round end and no Production Increase', () => {
    const s: GameState = { ...caseSkippedCanUpgrade(), phase: 'actions', productionIncreaseBudget: 0 };
    ROUND_END_PROCEDURE.together = false;
    expect(skippedNote(s, ME, s.board.find(b => b.id === 'p')!, [], true))
      .toBe(`${HEAD} You get upgrades at the end of each round and from Production Increase; you have none right now.`);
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
    expect(W.skippedOutOfReach('round', 1, 2, [], false, 3)).toBe('Your 1 upgrade can raise it to a 2 at most, and a 2 cannot be rolled with 3 Mines in play either.');
    expect(W.skippedOutOfReach('pi', 1, 3, [3], false, 3)).toBe('Your 1 Production Increase upgrade can raise it to a 3 at most, and your 3 is on another building.');
    expect(W.skippedOutOfReach('round', 2, 4, [3, 4], true, 3)).toBe('Your 2 upgrades can raise it to a 4 at most, and your 3 and 4 are already on your buildings.');
  });
});

describe('the prepared states load as saves (the browser check page opens them)', () => {
  it('every case passes the save checks', () => {
    const seats = [{ kind: 'human' as const, name: 'Ann' }, { kind: 'human' as const, name: 'Bea' }, { kind: 'human' as const, name: 'Cy' }];
    for (const make of [caseSkippedCanUpgrade, caseSkippedOutOfReach, caseSkippedUsed, caseNotFirst, caseClaimWaits, caseWinWaits, caseFinished,
      caseSymbols, caseClaimNow, caseTeleporterOut, caseLoadFirst]) {
      const g = make();
      const room = playingRoom(g, seats.slice(0, g.playerCount), 0);
      expect(() => parseSaveFile(serializeSaveFile(toSave(room, { savedAt: 1, app: '0.2.0' }))), make.name).not.toThrow();
    }
  });
});


describe('the round-end instruction follows the upgrades left and the claim', () => {
  it('without the meeple on an upgrade point: how many upgrades, no word of a claim', () => {
    expect(ctl(caseSkippedCanUpgrade()).view.instruction)
      .toBe('You have 3 upgrades left for any of your buildings. Nothing to do? Finish your round-end steps.');
  });

  it('once one is used elsewhere the rest are still for any building', () => {
    const s = caseSkippedCanUpgrade();
    // The Plate Factory's 3 goes to a 4 with one upgrade; its 3 is back in the tray, for the Power Plant's 2.
    const t = play(s, { type: 'UPGRADE_BUILDING', pieceId: 'f3', oldModule: 3, newModule: 4, freeCredits: 1 } as Action);
    const c = ctl(t);
    expect(c.view.instruction).toContain('You have 2 upgrades left for any of your buildings.');
    expect(c.view.notes.some(n => n.includes('you can upgrade it now'))).toBe(true);
    expect(note(t)).toBe(`${HEAD} Upgrade it now: tap Upgrade a Control Module.`);
  });

  it('all used and nothing else: nothing left to use', () => {
    const c = ctl(caseSkippedUsed());
    expect(c.view.instruction).toBe('You have nothing left to use. Finish your round-end steps.');
  });
});
