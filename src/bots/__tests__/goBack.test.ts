// Bots never go back to the actions (UNDO_END_ACTIONS, RULES_CHANGES.md #59) nor take the piece they
// placed back (UNDO_PLACE_PIECE, #69) or their meeple (UNDO_PLACE_MEEPLE, #75): a bot choosing from
// the raw move list could bounce between Done with actions and going back forever. Every kind of
// bot, the simulator-only ones included, plays seeded games here: the move is listed to it at
// every meeple step right after Done with actions, it never picks it, and every game ends well
// within the action limit.

import { describe, expect, it } from 'vitest';
import type { BotFn } from '../botInterface';
import { botMay, botMoves } from '../botInterface';
import { BOT_TYPES, SIM_ONLY_BOTS } from '../registry';
import { fallback as smartFallback } from '../smart/smartBot';
import { fallback as styleFallback } from '../styles/styleBot';
import { applyAction, createGame, legalActions } from '../../engine';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { nextIntBelow, createRng } from '../../engine/rng';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

const ALL = [...BOT_TYPES, ...SIM_ONLY_BOTS];
const LIMIT = 12_000;

/** Plays one game with `bot` in every seat; returns the moves made and how often going back was listed. */
function play(bot: BotFn, seed: number, pc: 2 | 3 | 4): { moves: number; offered: number; over: boolean } {
  let s = createGame(seed, pc);
  let dice = createRng(seed);
  let moves = 0, offered = 0;
  while (!s.gameOver && moves < LIMIT) {
    const me = ((playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? s.turnOrder[s.activePlayerIndex]) as PlayerId;
    if (legalActions(s, me).some(a => a.type === 'UNDO_END_ACTIONS')) offered++;
    let a = bot(s, me);
    expect(['UNDO_END_ACTIONS', 'UNDO_PLACE_PIECE', 'UNDO_PLACE_MEEPLE'], `seed ${seed}, move ${moves}`).not.toContain(a.type);
    if (a.type === 'ROLL_DICE') {
      const rolls: number[] = [];
      for (let i = 0; i < s.mineCount; i++) { const [v, next] = nextIntBelow(dice, 6); rolls.push(v + 1); dice = next; }
      a = { type: 'ROLL_DICE', rolls };
    }
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
    s = r.state;
    moves++;
  }
  return { moves, offered, over: s.gameOver };
}

/** A meeple step right after Done with actions (going back listed), from a seeded Hard Bot game. */
function meepleStepWithGoBack(seed: number, pc: 2 | 3 | 4): { s: GameState; me: PlayerId } {
  const hard = BOT_TYPES.find(b => b.id === 'greedy')!.fn;
  let s = createGame(seed, pc);
  let dice = createRng(seed);
  for (let n = 0; n < LIMIT && !s.gameOver; n++) {
    const me = ((playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? s.turnOrder[s.activePlayerIndex]) as PlayerId;
    if (legalActions(s, me).some(a => a.type === 'UNDO_END_ACTIONS')) return { s, me };
    let a = hard(s, me);
    if (a.type === 'ROLL_DICE') {
      const rolls: number[] = [];
      for (let i = 0; i < s.mineCount; i++) { const [v, next] = nextIntBelow(dice, 6); rolls.push(v + 1); dice = next; }
      a = { type: 'ROLL_DICE', rolls };
    }
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
    s = r.state;
  }
  throw new Error('no meeple step with going back');
}

/** A shuffled copy of `list` (seeded) with going back put first. */
function backFirst(list: readonly Action[], seed: number): Action[] {
  let rng = createRng(seed);
  const rest = list.filter(a => a.type !== 'UNDO_END_ACTIONS');
  for (let i = rest.length - 1; i > 0; i--) {
    const [j, next] = nextIntBelow(rng, i + 1);
    rng = next;
    [rest[i], rest[j]] = [rest[j]!, rest[i]!];
  }
  return [BACK, ...rest];
}

const BACK: Action = { type: 'UNDO_END_ACTIONS' };

describe('the shared filter and the fallback move leave going back out', () => {
  it('botMay and botMoves', () => {
    expect(botMay(BACK)).toBe(false);
    expect(botMay({ type: 'UNDO_PLACE_PIECE' })).toBe(false);
    expect(botMay({ type: 'UNDO_PLACE_MEEPLE' })).toBe(false);
    expect(botMay({ type: 'END_ACTIONS' })).toBe(true);
    expect(botMay({ type: 'UNDO_BELTS' })).toBe(true);
    const { s, me } = meepleStepWithGoBack(41, 2);
    const listed = legalActions(s, me);
    expect(listed).toContainEqual(BACK);
    expect(botMoves(s, me)).toEqual(listed.filter(a => a.type !== 'UNDO_END_ACTIONS'));
  });

  for (const [name, fallback] of [['Smart Bot (Hard, Medium, Easy)', smartFallback], ['play-style bots', styleFallback]] as const) {
    it(`${name}: the fallback never returns going back, even when it is listed first`, () => {
      for (const [seed, pc] of [[41, 2], [42, 3], [43, 4]] as const) {
        const { s, me } = meepleStepWithGoBack(seed, pc);
        const listed = legalActions(s, me);
        for (let k = 0; k < 5; k++) {
          const a = fallback(s, me, backFirst(listed, seed * 10 + k));
          expect(a.type, `seed ${seed}, shuffle ${k}`).not.toBe('UNDO_END_ACTIONS');
          expect(listed).toContainEqual(a);
        }
        expect(fallback(s, me).type).not.toBe('UNDO_END_ACTIONS');
      }
      // Going back alone is not a move a bot can fall back on.
      const { s, me } = meepleStepWithGoBack(41, 2);
      expect(() => fallback(s, me, [BACK])).toThrow(/no legal move/);
    });
  }
});

describe('no bot ever goes back to the actions', () => {
  for (const bot of ALL) {
    it(`${bot.label} (${bot.id})`, () => {
      for (const [seed, pc] of [[31, 2], [32, 3]] as const) {
        const g = play(bot.fn, seed, pc);
        expect(g.offered, `seed ${seed}: going back was listed`).toBeGreaterThan(5);
        expect(g.over, `seed ${seed}: the game ended within ${LIMIT} moves (made ${g.moves})`).toBe(true);
      }
    }, 240_000);
  }
});
