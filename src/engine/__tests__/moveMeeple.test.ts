// Taking the meeple just placed back to place it again (UNDO_PLACE_MEEPLE, RULES_CHANGES.md #75): the
// meeple step as it was before, as often as the player likes until the turn ends, also after a
// Leverage card played with the meeple down; nothing for anybody else and in no other step.

import { describe, expect, it } from 'vitest';
import type { Action } from '../actions';
import type { PlayerCount } from '../config';
import { applyAction, legalActions } from '../reducer';
import { withoutGoBack } from '../rules/goBack';
import { playersOverHandLimit } from '../rules/handLimit';
import { createGame } from '../rules/setup';
import { createRng, nextIntBelow, type RngState } from '../rng';
import type { GameState, PlayerId } from '../state';
import { chooseAction as randomBot } from '../../bots/randomBot';

const BACK: Action = { type: 'UNDO_PLACE_MEEPLE' };
const active = (s: GameState): PlayerId => s.turnOrder[s.activePlayerIndex]!;
const places = (s: GameState): Action[] => legalActions(s, active(s)).filter(a => a.type === 'PLACE_MEEPLE');
const lists = (s: GameState, p: PlayerId): boolean => legalActions(s, p).some(a => a.type === 'UNDO_PLACE_MEEPLE');
const code = (s: GameState, a: Action): string => { const r = applyAction(s, a); return r.ok ? 'ok' : r.error.code; };

function ok(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${JSON.stringify(a)}: ${r.error.code} ${r.error.message}`);
  return r.state;
}

/** A seeded random game; `visit` sees every state and may stop it by returning true. */
function play(seed: number, pc: PlayerCount, visit: (s: GameState) => boolean): void {
  let s = createGame(seed, pc), dice: RngState = createRng(seed);
  for (let n = 0; n < 2500 && !s.gameOver; n++) {
    if (visit(s)) return;
    let a = randomBot(s, playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId ?? active(s));
    if (a.type === 'ROLL_DICE') {
      const rolls: number[] = [];
      for (let i = 0; i < s.mineCount; i++) { const [v, next] = nextIntBelow(dice, 6); rolls.push(v + 1); dice = next; }
      a = { type: 'ROLL_DICE', rolls };
    }
    expect(a.type).not.toBe('UNDO_PLACE_MEEPLE'); // a bot never takes it back
    s = ok(s, a);
  }
}

/** A meeple step of player 2 of 3, right after Done with actions, with both points of a Mine free and a building of theirs. */
const START = ((): GameState => {
  let found: GameState | null = null;
  for (let seed = 1; seed <= 30 && !found; seed++) play(seed, 3, s => {
    if (s.phase === 'placeMeeple' && s.round >= 3 && s.activePlayerIndex === 1 && s.actionsUndo && playersOverHandLimit(s).length === 0
      && places(s).some(a => a.type === 'PLACE_MEEPLE' && a.slotIndex === undefined) && places(s).some(a => a.type === 'PLACE_MEEPLE' && a.slotIndex === 1)) found = s;
    return found !== null;
  });
  if (!found) throw new Error('no such state');
  return found;
})();
const ME = active(START);
const withHand = (s: GameState, hand: GameState['players'][number]['hand']): GameState =>
  ({ ...s, cardsPlayedThisTurn: 0, players: s.players.map(p => (p.id === ME ? { ...p, hand } : p)) });

describe('Move meeple (#75)', () => {
  it('gives back the meeple step as it was, for every spot, as often as the player likes', () => {
    let s = START;
    for (const a of places(START)) {
      const down = ok(s, a);
      expect(legalActions(down, ME).at(-1)).toEqual(BACK); // listed last, after END_TURN
      expect(legalActions(down, ME)[0]).toEqual({ type: 'END_TURN' });
      s = ok(down, BACK);
      expect(s).toStrictEqual(withoutGoBack(START));
      expect(JSON.stringify(s)).toBe(JSON.stringify(withoutGoBack(START)));
      expect(places(s)).toEqual(places(START));
    }
    // The turn cannot end without it, and going back to the actions is not offered any more.
    expect(legalActions(s, ME).some(a => a.type === 'END_TURN' || a.type === 'UNDO_END_ACTIONS')).toBe(false);
    expect(code(s, { type: 'END_TURN' })).toBe('MEEPLE_REQUIRED');
    expect(code(s, { type: 'UNDO_END_ACTIONS' })).toBe('NO_GO_BACK');
  });

  it('the state given stays as it was', () => {
    const down = ok(START, places(START)[0]!);
    const text = JSON.stringify(down);
    ok(down, BACK);
    expect(JSON.stringify(down)).toBe(text);
  });

  it('works after a Leverage card played with the meeple down; the card stays played', () => {
    const down = ok(withHand(START, ['embezzlement']), places(START)[0]!);
    const played = ok(down, { type: 'PLAY_CARD', cardType: 'embezzlement' });
    const back = ok(played, BACK);
    expect(back.players[ME]).toEqual({ ...played.players[ME]!, meepleOnPieceId: null, meepleSlotIndex: null });
    expect(back.players[ME]!.hand).toEqual([]);
    expect(back.cardsPlayedThisTurn).toBe(1);
    ok(ok(back, places(back)[1]!), { type: 'END_TURN' });
  });

  it('only for the player whose turn it is, and only with the meeple down', () => {
    expect(lists(START, ME)).toBe(false);
    expect(code(START, BACK)).toBe('NO_GO_BACK');
    const down = ok(START, places(START)[0]!);
    for (const p of down.turnOrder) expect(lists(down, p)).toBe(p === ME);
  });

  it('a Mine point given up is free again, and nobody else can take it before the turn ends', () => {
    const point = places(START).find(a => a.type === 'PLACE_MEEPLE' && a.slotIndex === 1)!;
    const back = ok(ok(START, point), BACK);
    for (const p of back.turnOrder) if (p !== ME) expect(legalActions(back, p)).toEqual([]);
    expect(places(back)).toContainEqual(point);
    // Placed elsewhere, the next player may take the point.
    const elsewhere = places(back).find(a => a.type === 'PLACE_MEEPLE' && a.slotIndex === undefined)!;
    const next = ok(ok(back, elsewhere), { type: 'END_TURN' });
    expect(active(next)).not.toBe(ME);
    expect(next.players.some(p => p.meepleOnPieceId === (point as { pieceId: string }).pieceId && p.meepleSlotIndex === 1)).toBe(false);
  });

  it('is refused in every other step, whoever has a meeple down, in whole games', { timeout: 60_000 }, () => {
    let refused = 0, allowed = 0;
    for (const [seed, pc] of [[31, 2], [33, 4], [35, 6]] as const) {
      play(seed, pc, s => {
        const may = s.phase === 'placeMeeple' && s.players[active(s)]!.meepleOnPieceId !== null && playersOverHandLimit(s).length === 0
          && !s.pendingFactoryOps.some(e => e.ownerId === active(s));
        expect(code(s, BACK) === 'ok', `${s.phase} round ${s.round}`).toBe(may);
        expect(lists(s, active(s))).toBe(may);
        if (may) allowed++; else refused++;
        return false;
      });
    }
    expect(allowed).toBeGreaterThan(100);
    expect(refused).toBeGreaterThan(1000);
  });
});
