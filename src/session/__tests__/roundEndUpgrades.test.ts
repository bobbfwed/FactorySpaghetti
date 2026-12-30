// One amount of upgrades at the round end (RULES_CHANGES.md #74, rules v0.72) in saves, links, replays
// and the log: a save made in the middle of a round end under rules v0.71 loads with its two amounts
// added up and plays on; a position of the new rule goes through a link and a file unchanged.

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, inOneBucket, legalActions, mayStillClaim } from '../../engine';
import { asV071 } from '../../engine/__tests__/helpers';
import { playBotGame } from '../../engine/__tests__/roundEndHelpers';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { ClientSession } from '../clientSession';
import { HostSession } from '../hostSession';
import { describeAction } from '../describe';
import { fullJournal, journalEnd, journalMatches, partialJournal, replayTo, type JournalData } from '../journal';
import { normalizeAction } from '../normalize';
import { makeReplay, serializeReplay, validateReplay, verifyReplay } from '../replay';
import { acceptHostRoom, asGameState, packLink, packSaveFile, readSaveFile, sameRules, toSave, unpackLink, type SaveEnvelope } from '../save';
import { ManualScheduler, driveHumans, findState, join, playingRoom, settle } from './helpers';

/**
 * A save link made by the code before the rule (commit 228e7f4, rules v0.71): a 2-player game of Random
 * Bots (seed 6) at the end of round 7, 2 Mines in play. Ann has finished. Bea's meeple is on Mine 2's
 * upgrade point; she has used 1 of her 2 end-of-round upgrades and none of her 3 Mine credits. Kept as text.
 */
const LINK_0_71 = 'v2.sL0CgAPiaiaq0aMC4yLjYrYTVjMjNjMYGxsZGxwysRkRSknp6agoBABkFubgAQZCZWEgAQAfogXEEBC_hQsgn2gAIAAto7f3hQAEzDAMpBjGQYxiMAwTzPV4wghHglQlS2Nc-EZGEOUAAAAEAE2AEYh46EqWxrnwjIYSAxKEAAAGABBmBIZMTpIQAiwAA0a0SgIJm1hI1wIImg9UgGslomCkdl1A4UBQcrSACTeAAAEXPQQTUgQKAC2agAABBeAAAZB0iIgUYhAYAAzlIAAKY8AAABCbAEYzYYKJAAAbgZAAAC6voAAVkIAADzPYAwdhLgUCXNMhiMQ0ieFZ2IcRsFFMAQREJMBjcI44pgKBjOlOdw9ZMI7JBhFqtGg41wasVGkHmiYJICKGGKDUTTkIlKABAAAAAiDjAYYFxDAAGACE7Qo2';
const BEA: PlayerId = 1;
const META = { savedAt: 1_798_000_000_000, app: '0.2.6+a5c23c1' };
const SEATS = [{ kind: 'human' as const, name: 'Ann' }, { kind: 'human' as const, name: 'Bea' }];

/** The save's game played on by its two people (Ann hosts). */
async function resume(save: SaveEnvelope): Promise<{ host: HostSession; clients: ClientSession[] }> {
  const host = new HostSession({
    code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: save.room, mode: 'takeover', hostSeat: 0,
    scheduler: new ManualScheduler(), journal: save.journal ?? null,
  });
  const clients = [new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' }), join(host, 'Bea', 'tok-bea-0123456789').client];
  await settle();
  return { host, clients };
}
const upgradesOf = (g: GameState, p: PlayerId): unknown[] => {
  const q = g.players[p]!;
  return [q.freeUpgradesRemaining, q.freeActionCredits, q.freeUpgradePieceId, mayStillClaim(g, p)];
};

/** A game of Random Bots under rules v0.71 up to the first state `stop` accepts, with its moves. */
function oldGame(stop: (s: GameState) => boolean): { game: GameState; journal: JournalData } {
  for (let seed = 1; seed < 60; seed++) {
    const journal = fullJournal(seed, 2);
    let game: GameState | null = null;
    asV071(() => playBotGame(seed, 2, [randomBot], st => {
      if (game) return;
      journal.moves.push(st.action);
      if (stop(st.after)) game = st.after;
    }, 2500));
    if (game) return { game, journal };
  }
  throw new Error('no such game');
}
const pointer = (s: GameState): PlayerId => s.turnOrder[s.activePlayerIndex]!;
/** In a round end, the player in turn has used end-of-round upgrades on one building and has Mine credits left. */
const twoAmounts = (s: GameState): boolean => s.phase === 'roundEnd' && !s.gameOver && s.players[pointer(s)]!.freeUpgradePieceId !== null
  && s.players[pointer(s)]!.freeUpgradesRemaining > 0 && s.players[pointer(s)]!.freeActionCredits > 0 && !s.players[pointer(s)]!.freeClaimUsed;

describe('a save from the middle of a round end under rules v0.71', () => {
  it('a link of the old code: both amounts add up, the claim is open, and the game plays on', async () => {
    const save = await unpackLink(LINK_0_71);
    expect(save.app).toBe(META.app);
    expect(sameRules(save)).toBe(false); // the note "different rule settings"
    const g = save.room.game!;
    expect([g.phase, g.mineCount, pointer(g)]).toEqual(['roundEnd', 2, BEA]);
    expect(upgradesOf(g, BEA)).toEqual([1 + 3, 0, null, true]);
    expect(upgradesOf(g, 0)).toEqual([2, 0, null, false]);
    const legal = legalActions(g, BEA);
    const claim = legal.find(a => a.type === 'CLAIM_BUILDING')!;
    const { host, clients } = await resume(save);
    expect(await clients[BEA]!.act(claim)).toEqual({ ok: true });
    expect(host.room.log.at(-1)!.text).toMatch(/^Bea claimed the .*, using \d upgrades?, with their meeple on the second Mine$/);
    const round = host.room.game!.round;
    await driveHumans(host, clients, r => r.phase === 'finished' || r.game!.round > round);
    expect(host.room.game!.round).toBe(round + 1);
    // The next round end is the new rule's own.
    await driveHumans(host, clients, r => r.phase === 'finished' || r.game!.phase === 'roundEnd');
    for (const p of host.room.game!.players) expect(p).toMatchObject({ freeActionCredits: 0, freeUpgradePieceId: null });
    host.dispose();
  }, 30_000);

  it('a save file with its journal: the same, and a new journal starts from the position', async () => {
    const { game, journal } = oldGame(twoAmounts);
    const p = pointer(game);
    const before = game.players[p]!;
    const old: SaveEnvelope = { ...toSave({ ...playingRoom(game, SEATS, 0), seq: journal.moves.length }, META, { journal }), rules: 'aaaaaaaa' };
    const save = await readSaveFile(await packSaveFile(old));
    expect(save.journal).toBeDefined();
    const g = save.room.game!;
    expect(upgradesOf(g, p)).toEqual([before.freeUpgradesRemaining + before.freeActionCredits, 0, null, true]);
    // Only the upgrades differ from what was saved.
    const plain = (s: GameState): unknown => ({ ...s, players: s.players.map(q => ({ ...q, freeUpgradesRemaining: 0, freeUpgradePieceId: null, freeActionCredits: 0, freeClaimUsed: false })) });
    expect(plain(g)).toEqual(plain(JSON.parse(JSON.stringify(game)) as GameState));
    const { host, clients } = await resume(save);
    await driveHumans(host, clients, r => r.game!.phase !== 'roundEnd');
    const j = host.journal!;
    expect('state' in j.start).toBe(journalMatches(save.journal!, g, save.room.seq) === null);
    expect(replayTo(j, journalEnd(j))).toEqual(host.room.game);
    host.dispose();
  }, 30_000);

  it('a room from a host, and a starting position of a replay, are read the same way', () => {
    const { game } = oldGame(twoAmounts);
    const p = pointer(game);
    const want = inOneBucket(game);
    expect(want).not.toBe(game);
    expect(asGameState(JSON.parse(JSON.stringify(game)))).toEqual(JSON.parse(JSON.stringify(want)));
    expect(upgradesOf(acceptHostRoom(JSON.parse(JSON.stringify(playingRoom(game, SEATS, 0))))!.game!, p)).toEqual(upgradesOf(want, p));
  });

  it('a replay of an older game plays up to the first upgrade paid with Mine credits', async () => {
    const { game, journal } = oldGame(s => s.phase === 'roundEnd' && s.round > 5);
    const at = journal.moves.findIndex(m => m.type === 'UPGRADE_BUILDING' && m.fromMineCredit === true);
    expect(at).toBeGreaterThan(0);
    const file = { ...makeReplay(playingRoom(game, SEATS, 0), journal, META), rules: 'aaaaaaaa' };
    const c = await verifyReplay(validateReplay(JSON.parse(serializeReplay(file))));
    expect(c.sameRules).toBe(false);
    expect(c.length).toBe(at);
    expect(c.refused).toMatchObject({ index: at + 1, error: { code: 'NO_MINE_CREDITS' } });
  });
});

describe('a position of the new rule', () => {
  const game = findState(2, s => s.phase === 'roundEnd' && s.mineCount >= 2 && mayStillClaim(s, pointer(s))
    && s.players[pointer(s)]!.stats.modulesUpgraded > 0 && s.players[pointer(s)]!.freeUpgradesRemaining > s.mineCount);

  it('goes through a compact save link and a save file unchanged', async () => {
    const save = toSave(playingRoom(game, SEATS, 0), META, { forLink: true });
    const link = await packLink(save);
    expect(link.startsWith('v2.')).toBe(true);
    const back = await unpackLink(link);
    expect(JSON.stringify(back)).toBe(JSON.stringify(save));
    expect(sameRules(back)).toBe(true);
    const file = await readSaveFile(await packSaveFile(toSave(playingRoom(game, SEATS, 0), META, { journal: partialJournal(game, 0) })));
    expect(JSON.stringify(file.room.game)).toBe(JSON.stringify(save.room.game));
  });

  it('every listed round-end move comes through the host\'s check of a client\'s move, and the log names upgrades only', () => {
    const p = pointer(game);
    let claims = 0;
    for (const a of legalActions(game, p)) {
      expect(normalizeAction(JSON.parse(JSON.stringify(a)))).toEqual(a);
      if (a.type !== 'UPGRADE_BUILDING' && a.type !== 'CLAIM_BUILDING') continue;
      if (a.type === 'CLAIM_BUILDING') claims++;
      const res = applyAction(game, a as Action);
      expect(res.ok).toBe(true);
      const line = describeAction(game, a, 'Ann');
      expect(line).toMatch(/, using \d+ upgrades?(, with their meeple on the (first|second|third) Mine)?$/);
      expect(line).not.toMatch(/credit|free|end-of-round/i);
    }
    expect(claims).toBeGreaterThan(0);
  });
});
