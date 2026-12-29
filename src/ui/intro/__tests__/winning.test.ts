// The introduction's versions for the number of players (the owner, 2026-12-23): 2 to 4 players see
// 4 Tesseracts to win and three Bonus Tesseracts, 5 or 6 players 3 and two (Belt Weaver never named),
// and with no game known (the start menu) both. The numbers come from the engine's config.

import { describe, expect, it } from 'vitest';
import {
  BONUS_KINDS, BONUS_THRESHOLDS, PLAYER_COUNTS, bonusInPlay, tesseractsToWin,
} from '../../../engine/config';
import { shown } from '../pauses';
import { buildIntro } from '../build';
import { INTRO } from '../content';
import {
  bonusCaption, bonusKindsOf, bonusRows, bonusRulesCaption, goalCaption, groupCounts, introGroup, signatures, toWinOf, winCaption, winRows,
} from '../winning';
import type { IntroGroup } from '../types';

const DEPENDS = ['goal', 'bonuses', 'bonus-how', 'win'];

describe('the introduction for the number of players', () => {
  it('the config makes two kinds of game, and every player count falls in one', () => {
    expect(signatures()).toHaveLength(2);
    expect([...groupCounts('few'), ...groupCounts('many')].sort()).toEqual([...PLAYER_COUNTS]);
    for (const n of PLAYER_COUNTS) {
      const g = introGroup(n);
      expect(g).not.toBe('any');
      expect(toWinOf(g)).toBe(tesseractsToWin(n));
      expect(bonusKindsOf(g)).toEqual(BONUS_KINDS.filter(k => bonusInPlay(n, k)));
    }
    expect(PLAYER_COUNTS.map(introGroup)).toEqual(['few', 'few', 'few', 'many', 'many']);
    expect(introGroup(null)).toBe('any');
    expect(introGroup(undefined)).toBe('any');
  });

  it('every version has the same steps in the same order (progress, back and "seen" are unaffected)', () => {
    const ids = (g: IntroGroup): string[] => buildIntro(INTRO, g).steps.map(s => `${s.sceneId}:${s.picture.kind}`);
    expect(ids('few')).toEqual(ids('any'));
    expect(ids('many')).toEqual(ids('any'));
  });

  it('each player count gets its own words on every page that depends on it, and the others stay the same', () => {
    const any = buildIntro(INTRO, 'any');
    for (const n of PLAYER_COUNTS) {
      const g = introGroup(n);
      const b = buildIntro(INTRO, g);
      b.steps.forEach((s, i) => {
        if (!DEPENDS.includes(s.sceneId)) { expect(s.caption).toBe(any.steps[i]!.caption); expect(s.lineId).toBe(any.steps[i]!.lineId); return; }
        expect(s.lineId).toMatch(new RegExp(`\\.${g}$`));
      });
      const cap = (scene: string, k = 0): string => b.steps.filter(s => s.sceneId === scene)[k]!.caption;
      expect(cap('goal')).toBe(shown(goalCaption(g)));
      expect(cap('goal')).toContain(`show ${tesseractsToWin(n)} Tesseracts on their own turn wins`);
      expect(cap('win')).toContain(`show ${tesseractsToWin(n)} Tesseracts on their own turn wins.`);
      expect(cap('bonuses', 0)).toBe(shown(bonusCaption(g)));
      expect(cap('bonuses', 1)).toBe(shown(bonusRulesCaption(g)));
      for (const k of BONUS_KINDS) {
        const name = { investor: 'The Investor', beltWeaver: 'Belt Weaver', factoryEmpire: 'Factory Empire' }[k];
        if (bonusInPlay(n, k)) expect(cap('bonuses', 1)).toContain(`${name}`);
        else for (const s of b.steps) { expect(s.caption).not.toContain(name); expect(s.alt).not.toContain(name); }
      }
    }
  });

  it('no 5 or 6 player page names Belt Weaver or 4 Tesseracts, and no 2 to 4 player page mentions 5 or 6 players', () => {
    const many = buildIntro(INTRO, 'many').steps.filter(s => DEPENDS.includes(s.sceneId));
    for (const s of many) {
      expect(s.caption).not.toMatch(/Belt Weaver|4 Tesseracts|three Bonus/i);
      expect(s.alt).not.toMatch(/Belt Weaver|4 Tesseract/);
    }
    const few = buildIntro(INTRO, 'few').steps.filter(s => DEPENDS.includes(s.sceneId));
    for (const s of few) {
      expect(s.caption).not.toMatch(/5 or (6|more)|3 Tesseracts|two Bonus/i);
      expect(s.alt).not.toMatch(/5 or (6|more)|3 Tesseract/);
    }
  });

  it('with no game known it says both: 4 Tesseracts, or 3 with 5 or more players, and Belt Weaver not available with 5 or more', () => {
    expect(shown(winCaption('any'))).toBe('The first player to show 4 Tesseracts on their own turn wins, or 3 with 5 or more players. Bonus Tesseracts count together with the Tesseracts you make.');
    expect(shown(bonusRulesCaption('any'))).toBe('The Investor needs the highest Control Module, at least 10. Belt Weaver needs the longest belt chain, at least 8, and is not available with 5 or more players. Factory Empire needs the most buildings claimed, at least 6.');
    expect(winRows('any').map(r => [r.players, r.toWin])).toEqual([['2 to 4', 4], ['5 or more', 3]]);
  });

  it('the pictures\' numbers come from the config: thresholds, Tesseracts to win, the Bonus Tesseracts of each kind of game', () => {
    expect(bonusRows('few').map(r => [r.kind, r.threshold, r.notWith])).toEqual(BONUS_KINDS.map(k => [k, BONUS_THRESHOLDS[k], null]));
    expect(bonusRows('many').map(r => r.kind)).toEqual(['investor', 'factoryEmpire']);
    expect(bonusRows('any').find(r => r.kind === 'beltWeaver')!.notWith).toBe('5 or more');
    expect(winRows('few')).toEqual([{ players: '2 to 4', toWin: 4, bonuses: ['investor', 'beltWeaver', 'factoryEmpire'] }]);
    expect(winRows('many')).toEqual([{ players: '5 or more', toWin: 3, bonuses: ['investor', 'factoryEmpire'] }]);
  });

  it('captions are plain sentences, short enough to read aloud', () => {
    for (const g of ['any', 'few', 'many'] as const) {
      for (const c of [goalCaption(g), bonusCaption(g), bonusRulesCaption(g), winCaption(g)].map(shown)) {
        expect(c.length, c).toBeLessThanOrEqual(g === 'any' ? 220 : 185);
        expect(c).not.toMatch(/[()→+=]/);
      }
    }
  });

  it('reads the number of players of the game on screen; on the menu or in a lobby, none (so the menu gets every number)', async () => {
    const { syncIntroAtStart } = await import('../gameStart');
    const { introPlayersNow } = await import('../open');
    const { asCtrl, fakeCtrl } = await import('./fakeCtrl');
    const c = fakeCtrl();
    c.room = { ...c.room, introWait: undefined, game: { seed: 7, playerCount: 5 } } as unknown as typeof c.room;
    syncIntroAtStart(asCtrl(c));
    expect(introPlayersNow()).toBe(5);
    expect(introGroup(introPlayersNow())).toBe('many');
    c.room = { ...c.room, game: { seed: 7, playerCount: 3 } } as unknown as typeof c.room;
    expect(introGroup(introPlayersNow())).toBe('few');
    for (const screen of ['menu', 'lobby', 'replay']) {
      c.screen = screen;
      syncIntroAtStart(asCtrl(c));
      expect(introPlayersNow()).toBeNull();
      expect(introGroup(introPlayersNow())).toBe('any');
    }
  });

  it('the new pages come after "Leverage cards" and before "Ready to play"', () => {
    const ids = INTRO.map(s => s.id);
    expect(ids.slice(ids.indexOf('cards'))).toEqual(['cards', 'bonuses', 'strategy', 'bonus-how', 'win', 'close']);
  });
});
