// The Show Bot (bots/showcase/showBot.ts): legal, deterministic, keeps the game moving, and lays
// long belt routes.

import { describe, expect, it } from 'vitest';
import { createGame } from '../../engine/rules/setup';
import { applyAction } from '../../engine/reducer';
import type { GameState, PlayerId } from '../../engine/state';
import type { Action } from '../../engine/actions';
import { createRng, nextIntBelow } from '../../engine/rng';
import { SHOW_ROUTE, beltRunLengths, showBot } from '../showcase/showBot';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

/** Most moves the active player makes in one turn of a Show Bot game (the Hard Bot's own turns stay under ~35). */
const TURN_BOUND = 60;

interface Played { state: GameState; moves: number; maxTurn: number; longestTurnRoute: number }

function playShowGame(seed: number, playerCount: 2 | 3 | 4, cap: number): Played {
  let s = createGame(seed, playerCount);
  let rng = createRng(seed ^ 0x5eed);
  let moves = 0;
  let turn = 0;
  let maxTurn = 0;
  let longestTurnRoute = 0;
  while (!s.gameOver && moves < cap) {
    const pending = s.pendingFactoryOps[0];
    const over = playersOverHandLimit(s)[0];
    const seat = (over ?? (pending ? pending.ownerId : s.turnOrder[s.activePlayerIndex])) as PlayerId;
    let a: Action;
    if (s.phase === 'roll' && !pending && over === undefined) {
      const rolls: number[] = [];
      for (let i = 0; i < s.mineCount; i++) { const [v, n] = nextIntBelow(rng, 6); rng = n; rolls.push(v + 1); }
      a = { type: 'ROLL_DICE', rolls };
    } else {
      a = showBot(s, seat);
    }
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`move ${moves}: refused ${JSON.stringify(a)}: ${r.error.code} ${r.error.message}`);
    if (s.phase === 'actions' && r.state.phase !== 'actions' && s.beltsPlacedThisTurn.length > 0) {
      const ids = new Set(s.beltsPlacedThisTurn);
      for (const n of beltRunLengths({ ...s, belts: s.belts.filter(b => ids.has(b.id)) })) longestTurnRoute = Math.max(longestTurnRoute, n);
    }
    if (!pending && s.phase !== 'roundEnd') turn++;
    if (r.state.phase === 'placePiece' && s.phase !== 'placePiece') { maxTurn = Math.max(maxTurn, turn); turn = 0; }
    s = r.state;
    moves++;
  }
  return { state: s, moves, maxTurn, longestTurnRoute };
}

describe('Show Bot', () => {
  it('plays a whole 3-player game (or 300 moves) with no refused move and bounded turns', () => {
    const g = playShowGame(4242, 3, 2000);
    expect(g.state.gameOver || g.moves >= 300).toBe(true);
    expect(g.maxTurn).toBeLessThanOrEqual(TURN_BOUND);
    // It lays at least one long route in a turn.
    expect(g.longestTurnRoute).toBeGreaterThanOrEqual(SHOW_ROUTE.minBelts);
  });

  it('plays 300 moves of a 2-player and a 4-player game with no refused move', () => {
    for (const pc of [2, 4] as const) {
      const g = playShowGame(77 + pc, pc, 300);
      expect(g.state.gameOver || g.moves >= 300).toBe(true);
      expect(g.maxTurn).toBeLessThanOrEqual(TURN_BOUND);
    }
  });

  it('is deterministic: the same state gives the same move', () => {
    const g = playShowGame(9, 2, 120);
    const s = g.state;
    const seat = ((playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? s.turnOrder[s.activePlayerIndex]) as PlayerId;
    expect(showBot(s, seat)).toEqual(showBot(s, seat));
    expect(playShowGame(9, 2, 120).state).toEqual(s);
  });
});
