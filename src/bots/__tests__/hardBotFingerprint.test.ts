// The Hard Bot (id 'greedy') is the Smart Bot of 2026-11-28 under a new name: it must play
// move for move as it did before the Medium and Easy Bots were built on the same procedure
// (docs/SMART_BOT_LOG.md, "Hard, Medium and Easy"). Each fixed game below is played with the
// runner's seeded dice and every move is hashed; the expected hashes were taken from the bot
// before that change (commit 1e70cf0). A change to the shared procedure that alters any Hard Bot
// move fails here.
// Updated once on purpose since (2026-11-28): the bot no longer puts its meeple on a lower Mine's
// upgrade point while a higher one's is free (mineUpgradePoint.test.ts); in these games 21 decisions
// changed, every one of them that choice and nothing else (the previous hashes: 0ddab13aee052612,
// 36c45f59a1826412, 7b5f06e0ec7cc1c9, 3d3d255591e78792, 7c8bdb4c5689239d, 633a6e42b96c63b5).
// Updated again on purpose on 2026-12-16: the Hard Bot judges its Leverage cards from the position
// (docs/SMART_BOT_LOG.md, "Leverage cards from the position"), and so do the play-style bots, after
// the comparison with the bot before that change (kept as 'greedy-table') accepted it. The previous
// hashes are now pinned for 'greedy-table' below, in the games without a play-style bot (those bots
// changed too): f4310a21a145a524, c9eee6732d1a2789, dcc3ec580e7975bc, 5af2a0b69f79f7fb,
// 28e77d6fe9ecaa81, a1db2dacf015119d.
// Re-pinned on 2026-12-30 when Mine 3 stopped dropping as stack 1 runs out after Mine 2 was bought
// (RULES_CHANGES.md #73): 8 games, in each of which the first different move comes with Mine 2 in
// play and stack 1 (nearly) empty, where the old rule dropped Mine 3 or the bot expected it. Before:
// d2637a5cee649cde, a1db2dacf015119d, d33b69a4f96812a2, fc5414282a332fdf,
// e77f4394bb0c3a9c, 7f54bc2db783b80e, 504dc12bdfa585b0, c712afa45f73b3a6.
// Since rules v0.72 (one amount of upgrades at the round end, RULES_CHANGES.md #74) every game above is
// played with the two amounts of v0.71 (ROUND_END_UPGRADES.oneBucket off), and all of these hashes
// stayed as they were; the games under the new rule are the last group.

import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROUND_END_CARD, ROUND_END_UPGRADES } from '../../engine/config';
import { useV070Stacks } from '../../engine/__tests__/v070Stacks';
import type { BotFn } from '../botInterface';
import { botById } from '../registry';
import { createGame } from '../../engine/rules/setup';
import { applyAction } from '../../engine/reducer';
import { diceStream } from '../../sim/tournament';
import { nextIntBelow } from '../../engine/rng';
import type { PlayerCount } from '../../sim/tournament';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

/** Plays one game and returns the sha256 of every move (dice included), with how it ended and how often Ore was taken instead of the free card. */
function gameFingerprint(seed: number, seats: readonly string[], maxActions = 12_000): { hash: string; actions: number; over: boolean; oreTaken: number } {
  const fns: BotFn[] = seats.map(id => botById(id).fn);
  let s = createGame(seed, seats.length as PlayerCount);
  let dice = diceStream(seed);
  const h = createHash('sha256');
  let n = 0;
  let oreTaken = 0;
  while (!s.gameOver && n < maxActions) {
    const who = ((playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? s.turnOrder[s.activePlayerIndex])!;
    let a;
    if (s.phase === 'roll' && s.pendingFactoryOps.length === 0) {
      const rolls: number[] = [];
      for (let i = 0; i < s.mineCount; i++) { const [v, next] = nextIntBelow(dice, 6); dice = next; rolls.push(v + 1); }
      a = { type: 'ROLL_DICE' as const, rolls };
    } else a = fns[who]!(s, who);
    // A round-end move names its player (`by`, RULES_CHANGES.md #61) when the round end is taken
    // together; here that is always the player the runner acts for, so the hash leaves it out.
    h.update(JSON.stringify({ ...a, by: undefined }));
    if (a.type === 'END_ACTIONS' && a.take === 'ore') oreTaken++;
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`refused ${r.error.code}: ${JSON.stringify(a)}`);
    s = r.state;
    n++;
  }
  return { hash: h.digest('hex').slice(0, 16), actions: n, over: s.gameOver, oreTaken };
}

const GAMES: ReadonlyArray<{ seed: number; seats: string[]; hash: string }> = [
  { seed: 11, seats: ['greedy', 'bonusHunter'], hash: 'e0c9a0a1bd2aa011' },
  { seed: 12, seats: ['planner', 'greedy', 'teleporter'], hash: '3c6b3e159a013d07' },
  { seed: 13, seats: ['cardShark', 'hoarder', 'mineRusher', 'greedy'], hash: '8f0bd279fded8b73' },
  { seed: 14, seats: ['greedy', 'greedy', 'greedy', 'greedy'], hash: '7ef0396fc40d8a97' },
  { seed: 15, seats: ['greedy', 'greedy'], hash: '0f2fc4b3f37441c5' },
  { seed: 16, seats: ['greedy', 'greedy', 'greedy'], hash: '6ccb500170630021' },
];

/**
 * 'greedy-table' is the Hard Bot as it was before its card valuation from the position: the same
 * games as the Hard Bot played then, without the free card (the old pins above) and with it (hashes
 * taken from the Hard Bot at commit bc6dc81).
 * Seed 16 with the free card re-pinned on 2026-12-23 (was 95461759f0eb21d1) when Scouting Drone stopped
 * taking pieces from under a Mine waiting to be placed (#70): the first different move is its move
 * 134, such a Drone play.
 */
const TABLE_GAMES: ReadonlyArray<{ seed: number; seats: string[]; freeCard: boolean; hash: string }> = [
  { seed: 14, seats: ['greedy-table', 'greedy-table', 'greedy-table', 'greedy-table'], freeCard: false, hash: '5af2a0b69f79f7fb' },
  { seed: 15, seats: ['greedy-table', 'greedy-table'], freeCard: false, hash: '28e77d6fe9ecaa81' },
  { seed: 16, seats: ['greedy-table', 'greedy-table', 'greedy-table'], freeCard: false, hash: '5c06daa898c72b41' },
  { seed: 15, seats: ['greedy-table', 'greedy-table'], freeCard: true, hash: '85d13dd6b362e7f5' },
  { seed: 16, seats: ['greedy-table', 'greedy-table', 'greedy-table'], freeCard: true, hash: 'ab0e81be6afc1f74' },
];

/** The games of a group are played with the two amounts of upgrades of rules v0.71 (#74 off). */
function underV071(): void {
  const was = ROUND_END_UPGRADES.oneBucket;
  beforeAll(() => { ROUND_END_UPGRADES.oneBucket = false; });
  afterAll(() => { ROUND_END_UPGRADES.oneBucket = was; });
}

describe('the Hard Bot plays its fixed games move for move', () => {
  underV071();
  // Under the rules the hashes were taken with: no free Leverage card at the round end (#63), and the
  // stacks of v0.70 for 2 and 4 players (before #67; 3 players kept theirs). The Hard Bot plays 2 to 4
  // players as before the rules of 5 and 6 players (#66) were followed.
  const was = ROUND_END_CARD.enabled;
  let todaysStacks = (): void => undefined;
  beforeAll(() => { ROUND_END_CARD.enabled = false; todaysStacks = useV070Stacks(); });
  afterAll(() => { ROUND_END_CARD.enabled = was; todaysStacks(); });
  for (const g of GAMES) {
    it(`seed ${g.seed} [${g.seats.join(', ')}]`, () => {
      const f = gameFingerprint(g.seed, g.seats);
      expect(f.over).toBe(true);
      expect(f.hash).toBe(g.hash);
    }, 120_000);
  }
});

describe("'greedy-table' plays exactly as the Hard Bot did before its card valuation from the position", () => {
  underV071();
  // With the stacks of v0.70 for 2 and 4 players, as the hashes were taken (before #67), and the
  // free card without the choice of Ore instead (before #68).
  const was = { ...ROUND_END_CARD };
  let todaysStacks = (): void => undefined;
  beforeAll(() => { todaysStacks = useV070Stacks(); ROUND_END_CARD.oreInstead = 'none'; });
  afterAll(() => { Object.assign(ROUND_END_CARD, was); todaysStacks(); });
  for (const g of TABLE_GAMES) {
    it(`seed ${g.seed}, ${g.seats.length} players, free card ${g.freeCard ? 'on' : 'off'}`, () => {
      ROUND_END_CARD.enabled = g.freeCard;
      const f = gameFingerprint(g.seed, g.seats);
      expect(f.over).toBe(true);
      expect(f.hash).toBe(g.hash);
    }, 120_000);
  }
});

/**
 * Games of 5 and 6 players under the rules of #66 and #67 (free card on, the stacks of #67, 3
 * Tesseracts to win and no Belt Weaver), without the choice of Ore instead of the free card (#68):
 * hashes taken when the Hard Bot began to follow those rules (2026-12-17).
 */
const FIVE_SIX_GAMES: ReadonlyArray<{ seed: number; seats: string[]; hash: string }> = [
  { seed: 17, seats: ['greedy', 'greedy', 'greedy', 'greedy', 'greedy'], hash: '5d204c4bd80c85f0' },
  { seed: 18, seats: ['greedy', 'greedy', 'greedy', 'greedy', 'greedy', 'greedy'], hash: '210ba480c0f0a937' },
];

describe('the Hard Bot plays its fixed 5- and 6-player games move for move', () => {
  underV071();
  const was = { ...ROUND_END_CARD };
  beforeAll(() => { ROUND_END_CARD.enabled = true; ROUND_END_CARD.oreInstead = 'none'; });
  afterAll(() => { Object.assign(ROUND_END_CARD, was); });
  for (const g of FIVE_SIX_GAMES) {
    it(`seed ${g.seed}, ${g.seats.length} players`, () => {
      const f = gameFingerprint(g.seed, g.seats);
      expect(f.over).toBe(true);
      expect(f.hash).toBe(g.hash);
    }, 120_000);
  }
});

/**
 * Games under the rules of v0.71 as shipped, Ore instead of the free card included (#68): hashes
 * taken when the choice became a rule of the live game (2026-12-17). Each game has Ore taken.
 * Seed 18 re-pinned once (was ca52989a560e9845) when the choice stopped being offered at the last
 * round end (the pieces run out): its move 807, a Done with Ore there, became the plain Done; every
 * other move is the same.
 * Seed 15 re-pinned on 2026-12-23 (was 4b5965da586a747e) when a dropped Mine came to be placed before
 * the Overstock Supplies pieces from under it (#70): the first different move is its move 59, the
 * Mine where a piece from under it was placed before.
 * Seed 16 re-pinned on 2026-12-23 (was 4271882abc002b63) when Scouting Drone stopped taking pieces from
 * under a waiting Mine (#70): the first different move is its move 132, such a Drone play.
 */
const V071_GAMES: ReadonlyArray<{ seed: number; seats: string[]; hash: string }> = [
  { seed: 15, seats: ['greedy', 'greedy'], hash: '006af2a913a2ddc0' },
  { seed: 16, seats: ['greedy', 'greedy', 'greedy'], hash: 'b33e1e413b80da33' },
  { seed: 14, seats: ['greedy', 'medium', 'easy', 'greedy'], hash: 'a69599fc32527dff' },
  { seed: 17, seats: ['greedy', 'greedy', 'greedy', 'greedy', 'greedy'], hash: 'b47e2c80c9c38cbb' },
  { seed: 18, seats: ['greedy', 'medium', 'easy', 'greedy', 'medium', 'easy'], hash: '84e130abccada215' },
];

describe('the bots play their fixed games under rules v0.71 move for move (Ore instead of the free card, #68)', () => {
  underV071();
  for (const g of V071_GAMES) {
    it(`seed ${g.seed} [${g.seats.join(', ')}]`, () => {
      expect(ROUND_END_CARD).toEqual({ enabled: true, oreInstead: 'minesPlusOne' });
      const f = gameFingerprint(g.seed, g.seats);
      expect(f.over).toBe(true);
      expect(f.oreTaken).toBeGreaterThan(0);
      expect(f.hash).toBe(g.hash);
    }, 120_000);
  }
});

/**
 * Games under today's rules (v0.72: one amount of upgrades at the round end, #74): hashes taken when
 * the bots began to choose the claim and the upgrades of a round end together (2026-12-30,
 * docs/SMART_BOT_LOG.md, "One amount of upgrades at the round end").
 */
const TODAY_GAMES: ReadonlyArray<{ seed: number; seats: string[]; hash: string }> = [
  { seed: 15, seats: ['greedy', 'greedy'], hash: 'e0ba0bf6a9dc09a0' },
  { seed: 16, seats: ['greedy', 'greedy', 'greedy'], hash: 'cd3b2c778e741507' },
  { seed: 14, seats: ['greedy', 'medium', 'easy', 'greedy'], hash: 'd969e5a25ea4ce43' },
  { seed: 13, seats: ['cardShark', 'hoarder', 'mineRusher', 'greedy'], hash: '05c4e6f87a8e419d' },
  { seed: 17, seats: ['greedy', 'greedy', 'greedy', 'greedy', 'greedy'], hash: 'b9d36d6c56bac9c5' },
  { seed: 18, seats: ['greedy', 'medium', 'easy', 'greedy', 'medium', 'easy'], hash: '25fb2b4432f2536e' },
];

describe('the bots play their fixed games under today\'s rules move for move (one amount of round-end upgrades, #74)', () => {
  for (const g of TODAY_GAMES) {
    it(`seed ${g.seed} [${g.seats.join(', ')}]`, () => {
      expect(ROUND_END_UPGRADES).toEqual({ oneBucket: true });
      expect(ROUND_END_CARD).toEqual({ enabled: true, oreInstead: 'minesPlusOne' });
      const f = gameFingerprint(g.seed, g.seats);
      expect(f.over).toBe(true);
      expect(f.hash).toBe(g.hash);
    }, 120_000);
  }
});
