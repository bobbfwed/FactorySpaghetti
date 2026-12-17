// A meeple on a Mine's upgrade point pays the Mine credits printed on that Mine (2 / 3 / 4,
// RULES_CHANGES.md #49), so a lower Mine's upgrade point is never the better choice while a
// higher Mine's is free. Before the fix the bots valued credits by the best single claim or
// upgrade they buy, so 2 and 3 credits often scored the same and the first listed spot, Mine 1's,
// won the tie (Medium and Easy also picked it among their deliberate near-misses).

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, createGame, legalActions } from '../../engine';
import { mineSlotReward } from '../../engine/rules/mineRewards';
import { chooseAction as hardBot } from '../greedyBot';
import { easyBot, mediumBot } from '../levelBots';
import { STYLE_BOTS } from '../styles/profiles';
import { withoutLesserMineUpgrades } from '../styles/analysis';
import { advise } from '../../advice';
import { activeSeat } from '../../session/room';
import { diceRngFromSeed, rollDice } from '../../session/dice';
import type { BotFn } from '../botInterface';
import { playersOverHandLimit } from '../../engine/rules/handLimit';
import { ROUND_END_CARD } from '../../engine/config';

const credits = (s: GameState, a: Action): number | null => {
  if (a.type !== 'PLACE_MEEPLE' || a.slotIndex !== 1) return null;
  const r = mineSlotReward(s, a.pieceId, 1);
  return r && r.kind === 'credits' ? r.amount : null;
};
const upgradePoints = (s: GameState, me: PlayerId): Action[] => legalActions(s, me).filter(a => credits(s, a) !== null);

/** Meeple steps of Hard Bot games where two or more Mine upgrade points are free, with `mines` Mines in play. */
function meepleSteps(mines: 2 | 3, want: number): Array<{ s: GameState; me: PlayerId }> {
  // The fixture games are played as before Ore instead of the free card (#68), so they keep their steps.
  const ore = ROUND_END_CARD.oreInstead;
  ROUND_END_CARD.oreInstead = 'none';
  try { return meepleStepsUnder(mines, want); } finally { ROUND_END_CARD.oreInstead = ore; }
}

function meepleStepsUnder(mines: 2 | 3, want: number): Array<{ s: GameState; me: PlayerId }> {
  const out: Array<{ s: GameState; me: PlayerId }> = [];
  for (let seed = 1; seed <= 12 && out.length < want; seed++) {
    for (const pc of [2, 3] as const) {
      let s = createGame(seed, pc);
      let dice = diceRngFromSeed(seed);
      for (let n = 0; n < 6000 && !s.gameOver && out.length < want; n++) {
        const me = ((playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? activeSeat(s)) as PlayerId;
        if (s.phase === 'placeMeeple' && s.mineCount === mines && upgradePoints(s, me).length >= 2) out.push({ s, me });
        let a = hardBot(s, me);
        if (a.type === 'ROLL_DICE') { const [rolls, next] = rollDice(dice, s.mineCount); dice = next; a = { type: 'ROLL_DICE', rolls }; }
        const r = applyAction(s, a);
        if (!r.ok) throw new Error(r.error.code);
        s = r.state;
      }
    }
  }
  return out;
}

const BOTS: Array<[string, BotFn]> = [
  ['Hard Bot', hardBot], ['Medium Bot', mediumBot], ['Easy Bot', easyBot],
  ...STYLE_BOTS.map(({ style, fn }): [string, BotFn] => [style.label, fn]),
];

describe.each([2, 3] as const)('with %i Mines in play', mines => {
  const steps = meepleSteps(mines, 40);

  it('the fixture has meeple steps with two or more Mine upgrade points free', () => {
    expect(steps.length).toBeGreaterThanOrEqual(mines === 2 ? 40 : 10);
  });

  it.each(BOTS)('%s never takes a lower Mine\'s upgrade point while a higher one is free', (_name, bot) => {
    let upgrades = 0;
    for (const { s, me } of steps) {
      const a = bot(s, me);
      const c = credits(s, a);
      if (c === null) continue;
      upgrades++;
      expect(c).toBe(Math.max(...upgradePoints(s, me).map(u => credits(s, u)!)));
    }
    expect(upgrades).toBeGreaterThan(0); // the bot does want Mine credits in some of these steps
  });

  it('the tutor suggests the highest Mine\'s upgrade point when it suggests one', () => {
    let upgrades = 0;
    for (const { s, me } of steps.slice(0, 15)) {
      const a = advise(s, me)?.action;
      if (!a) continue;
      const c = credits(s, a);
      if (c === null) continue;
      upgrades++;
      expect(c).toBe(Math.max(...upgradePoints(s, me).map(u => credits(s, u)!)));
    }
    expect(upgrades).toBeGreaterThan(0);
  });
});

describe('withoutLesserMineUpgrades', () => {
  it('drops only the upgrade points that pay fewer credits than another listed one', () => {
    const s = meepleSteps(2, 1)[0]!;
    const moves = legalActions(s.s, s.me);
    const kept = withoutLesserMineUpgrades(s.s, moves);
    const dropped = moves.filter(m => !kept.includes(m));
    expect(dropped.length).toBeGreaterThan(0);
    for (const d of dropped) expect(credits(s.s, d)).toBe(2); // Mine 1's
    expect(kept.filter(m => credits(s.s, m) !== null).map(m => credits(s.s, m))).toEqual([3]);
    expect(withoutLesserMineUpgrades(s.s, moves.filter(m => credits(s.s, m) === null))).toHaveLength(moves.length - 2);
  });
});
