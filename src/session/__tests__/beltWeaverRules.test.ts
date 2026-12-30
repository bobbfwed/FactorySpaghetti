// Saves and replays from before Belt Weaver counted chains the way material travels (RULES_CHANGES.md
// #60, RULES_REVISION 5). Built from the reported game (engine fixture belt-weaver-round-5.json):
// under 0.1.06 player 0 held Belt Weaver there with a "chain" of 9 belts; it is now 5.
// Files made by 0.1.14 or older are now refused by their version (SAVES_BROKEN_THROUGH): the files
// here carry the old rules fingerprint but no released version ('dev'), to keep checking how a
// game under other rules loads.

import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROUND_END_CARD, ROUND_END_UPGRADES } from '../../engine/config';
import type { Action } from '../../engine/actions';
import type { GameState } from '../../engine/state';
import { applyAction, createGame, legalActions } from '../../engine';
import { longestBeltChain } from '../../engine/rules/beltWeaver';
import { parseSaveFile, rulesFingerprint, sameRules, serializeSaveFile, toSave } from '../save';
import { REPLAY_KIND, validateReplay, verifyReplay } from '../replay';
import { activeSeat } from '../room';
import { playingRoom } from './helpers';

/** The rules fingerprint of 0.1.06 (RULES_REVISION 4), as written in the reported replay. */
const RULES_0_1_06 = 'cdbbc66d';

const game = JSON.parse(readFileSync(new URL('../../engine/__tests__/fixtures/belt-weaver-round-5.json', import.meta.url), 'utf8')) as {
  start: { seed: number; playerCount: 3 }; moves: Action[];
};

function finalState(): GameState {
  let s = createGame(game.start.seed, game.start.playerCount);
  for (const m of game.moves) {
    const r = applyAction(s, m);
    if (!r.ok) throw new Error(r.error.code);
    s = r.state;
  }
  return s;
}

/** The state as 0.1.06 left it: player 0 holding Belt Weaver. */
function as0106(s: GameState, extra: Partial<GameState> = {}): GameState {
  return { ...s, ...extra, players: s.players.map(p => (p.id === 0 ? { ...p, bonusTesseracts: { ...p.bonusTesseracts, beltWeaver: true } } : p)) };
}

function oldSave(g: GameState): string {
  const room = playingRoom(g, [{ kind: 'human', name: 'Ann' }, { kind: 'bot', name: 'Bot' }, { kind: 'bot', name: 'Bot 2' }], 0);
  return serializeSaveFile({ ...toSave(room, { savedAt: 1, app: 'dev' }), rules: RULES_0_1_06 });
}

describe('Belt Weaver held under the old count (#60)', () => {
  // The reported game was played under rules 0.70: no free Leverage card at the round end (#63), and
  // two amounts of upgrades (#74).
  const was = ROUND_END_CARD.enabled;
  beforeAll(() => { ROUND_END_CARD.enabled = false; ROUND_END_UPGRADES.oneBucket = false; });
  afterAll(() => { ROUND_END_CARD.enabled = was; ROUND_END_UPGRADES.oneBucket = true; });
  it('this version has other rules than 0.1.06', () => {
    expect(rulesFingerprint()).not.toBe(RULES_0_1_06);
  });

  it('a saved game loads as it was, and the bonus is worked out again at the next move', async () => {
    const s = finalState();
    expect(longestBeltChain(s, 0)).toBe(5);
    const save = await parseSaveFile(oldSave(as0106(s)));
    expect(sameRules(save)).toBe(false);
    const loaded = save.room.game!;
    expect(loaded.players[0]!.bonusTesseracts.beltWeaver).toBe(true); // as saved
    let a = legalActions(loaded, activeSeat(loaded) as 0 | 1 | 2)[0]!;
    if (a.type === 'ROLL_DICE') a = { ...a, rolls: Array.from({ length: loaded.mineCount }, () => 1) };
    const r = applyAction(loaded, a);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.players.map(p => p.bonusTesseracts.beltWeaver)).toEqual([false, false, false]);
  });

  it('a game already won stays finished', async () => {
    const s = as0106(finalState(), { gameOver: true, winner: 0, gameOverReason: 'tesseracts' });
    const loaded = (await parseSaveFile(oldSave(s))).room.game!;
    expect(loaded).toMatchObject({ gameOver: true, winner: 0, gameOverReason: 'tesseracts' });
    expect(loaded.players[0]!.bonusTesseracts.beltWeaver).toBe(true);
    expect(applyAction(loaded, { type: 'END_TURN' })).toMatchObject({ ok: false, error: { code: 'GAME_OVER' } });
  });

  it('an old replay opens as made under other rules and plays every move, with the new count', async () => {
    const replay = validateReplay({
      kind: REPLAY_KIND, v: 1, rules: RULES_0_1_06, app: 'dev', savedAt: 1, code: 'ROOMA', start: game.start,
      players: [0, 1, 2].map(seat => ({ seat, name: `Seat ${seat + 1}`, color: ['blue', 'red', 'orange'][seat], bot: null })),
      moves: game.moves,
    });
    const c = await verifyReplay(replay);
    expect(c.sameRules).toBe(false);
    expect(c.refused).toBeNull();
    expect(c.length).toBe(game.moves.length);
    const last = c.stateAt(c.length);
    expect(longestBeltChain(last, 0)).toBe(5);
    expect(last.players.some(p => p.bonusTesseracts.beltWeaver)).toBe(false);
  });
});
