// One amount of upgrades at the end of a round on the screen (RULES_CHANGES.md #74): one Upgrade and
// one Claim entry in a building's menu, the amount left and the claim in the instruction, and, on a tap
// on an unclaimed building, why it cannot be claimed.

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { mayStillClaim } from '../../engine';
import { PlayController } from '../controller';
import { noClaimReason } from '../roundEnd';
import { W } from '../words';
import { BASE_PIECES, building, caseClaimNow, caseClaimWaits, caseNotFirst, nameOf, play, roundEndState } from './roundEndFixtures';

const ANN = 0 as PlayerId;
const BEA = 1 as PlayerId;

/** A controller whose moves are played: each one sent changes the state, as at the table. */
function table(start: GameState, me: PlayerId): { c: PlayController; state: () => GameState } {
  let s = start;
  const sent: Action[] = [];
  const c = new PlayController({ send: (a): void => { sent.push(a); }, names: nameOf });
  c.update(s, me);
  const flush = (): void => { for (const a of sent.splice(0)) { s = play(s, a); c.update(s, me); } };
  c.subscribe(() => queueMicrotask(flush));
  return { c, state: () => { flush(); return s; } };
}
const menuIds = (c: PlayController): string[] => c.view.menu?.items.filter(i => /claim|upgrade/.test(i.id)).map(i => i.id) ?? [];

/** The game that led to the rule (RQFBJ, round 8): 3 Mines, the meeple on Mine 1's upgrade point, the 4 on a Plate Factory, the 5 used elsewhere. */
const RQFBJ = (): GameState => roundEndState(
  [building('p4', 'plateFact', 0, 4, 0, 2), building('p5', 'plateFact', 0, [5, 9], -2, 2), building('u', 'sphereFact', null, 0, -2, 0), building('o', 'plateFact', 1, 3, 0, -2)],
  [{ point: 1, hand: [6, 8, 12] }, {}], { mines: 3 });

describe('spending one amount of upgrades', () => {
  it('upgrade first, then claim with the Control Module that came back: 5 upgrades, 2 for the upgrade, 2 for the claim', () => {
    const { c, state } = table(RQFBJ(), ANN);
    expect(c.view.instruction).toContain('You have 5 upgrades left for any of your buildings, and you may also claim one building.');
    c.tap({ kind: 'piece', pieceId: 'p4' });
    // The claim entry is a second module of mine on that building.
    expect(menuIds(c)).toEqual(['menu:claim:round', 'menu:upgrade:round']);
    c.choose('menu:upgrade:round');
    c.choose('module:6');
    expect(state().players[ANN]!.freeUpgradesRemaining).toBe(3);
    expect(c.view.instruction).toContain('You have 3 upgrades left for any of your buildings, and you may also claim one building.');
    c.tap({ kind: 'piece', pieceId: 'u' });
    expect(menuIds(c)).toEqual(['menu:claim:round']);
    c.choose('menu:claim:round');
    expect(c.view.tray.find(t => t.module === 4)).toMatchObject({ state: 'lit', upgradeCost: 2 });
    c.choose('module:4');
    expect(state().board.find(b => b.id === 'u')!.claims).toEqual([{ ownerId: ANN, controlModule: 4 }]);
    expect(c.view.instruction).toContain('You have 1 upgrade left for any of your buildings.');
    expect(c.view.instruction).not.toContain('claim');
  });

  it('several Control Modules on a building: which one goes up is chosen', () => {
    const { c, state } = table(RQFBJ(), ANN);
    c.tap({ kind: 'piece', pieceId: 'p5' });
    c.choose('menu:upgrade:round');
    expect(c.view.choices?.title).toBe(W.pickOld);
    expect(c.view.choices?.items.map(i => i.id)).toEqual(['old:5', 'old:9']);
    c.choose('old:9');
    c.choose('module:12');
    expect(state().board.find(b => b.id === 'p5')!.claims.map(x => x.controlModule).sort((x, y) => x - y)).toEqual([5, 12]);
  });
});

describe('why a building cannot be claimed', () => {
  const said = (s: GameState, me: PlayerId, pieceId: string): string | null => {
    const c = new PlayController({ send: (): void => undefined, names: nameOf });
    c.update(s, me);
    c.tap({ kind: 'piece', pieceId });
    return c.view.hint;
  };
  const patch = (s: GameState, x: Partial<GameState['players'][number]>): GameState => ({ ...s, players: s.players.map((p, i) => (i === BEA ? { ...p, ...x } : p)) });

  it('the meeple is not on an upgrade point', () => {
    const s = roundEndState([...BASE_PIECES(), building('u', 'plateFact', null, 0, 0, -2)], [{}, {}, {}]);
    expect(mayStillClaim(s, BEA)).toBe(false);
    expect(said(s, BEA, 'u')).toBe(W.noClaimPoint);
    expect(noClaimReason(caseNotFirst(), BEA)).toBe(W.noClaimPoint);
  });

  it('claimed already, no upgrades left, or none of the Control Modules is paid for', () => {
    const now = caseClaimNow();
    const claimed = play(now, { type: 'CLAIM_BUILDING', pieceId: 'u', controlModule: 1, fromFreeClaim: true, by: BEA });
    expect(said(claimed, BEA, 'v')).toBe('You have already claimed a building this round.');
    expect(said(patch(now, { freeUpgradesRemaining: 0 }), BEA, 'v')).toBe('You have no upgrades left to pay for a claim.');
    expect(said(patch(now, { freeUpgradesRemaining: 1, controlModules: [4, 6] }), BEA, 'v'))
      .toBe('Your 1 upgrade does not pay for a claim: the lowest Control Module in your tray that can be rolled is your 4, and it costs 4.');
  });

  it('nothing while a claim is possible; one that waits says for whom', () => {
    expect(noClaimReason(caseClaimNow(), BEA)).toBeNull();
    expect(noClaimReason(caseClaimWaits(), BEA)).toBeNull();
    expect(said(caseClaimWaits(), BEA, 'u')).toBe('You can claim once Ann has claimed or finished.');
    expect(noClaimReason({ ...caseClaimNow(), phase: 'actions' }, BEA)).toBeNull();
  });
});
