// The flights of the free Leverage cards at the end of a round (RULES_CHANGES.md #63): a card flies
// from the deck to each player in the next round's turn order, one after another quickly; a card
// played as soon as it is drawn then flies on to the discard pile. The whole hand-out stays well
// under 2 seconds at Normal speed up to 6 players, and the move that ends the round is not made
// noticeably longer by it.

import { describe, expect, it } from 'vitest';
import type { CardType, PlayerCount } from '../../engine/config';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, createGame, playersOverHandLimit, whoseMove } from '../../engine';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { diceRngFromSeed, rollDice } from '../../session/dice';
import { moveEvents } from '../../session/events';
import { planTransition, type AnimStep } from '../transition';
import { snapReason } from '../playback';

function ok(r: ReturnType<typeof applyAction>): GameState {
  if (!r.ok) throw new Error(r.error.code);
  return r.state;
}

/** The last round-end Done of a round (round 3 or later) of a seeded random game, nobody over the limit. */
function lastDone(pc: PlayerCount, seed = 7): GameState {
  let s = createGame(seed, pc);
  let dice = diceRngFromSeed(seed);
  for (let n = 0; n < 20_000 && !s.gameOver; n++) {
    if (s.phase === 'roundEnd' && s.round >= 3 && playersOverHandLimit(s).length === 0) {
      // Every player but the last finishes their round-end steps.
      while (s.phase === 'roundEnd' && s.activePlayerIndex < s.turnOrder.length - 1) s = ok(applyAction(s, { type: 'END_ACTIONS' }));
      if (s.phase === 'roundEnd' && !s.gameOver) return s;
      continue;
    }
    const who = whoseMove(s)!;
    let a = randomBot(s, who);
    if (a.type === 'ROLL_DICE') { const [d, next] = rollDice(dice, s.mineCount); dice = next; a = { type: 'ROLL_DICE', rolls: d }; }
    s = ok(applyAction(s, a));
  }
  throw new Error('no round end found');
}

interface Measured { cards: AnimStep[]; span: number; first: number; total: number }

/** Plans the move that ends the round with the deck's top cards `top`, and measures its card flights. */
function measure(pc: PlayerCount, top: (i: number) => CardType): Measured & { before: GameState; after: GameState } {
  const s0 = lastDone(pc);
  const before: GameState = { ...s0, players: s0.players.map(p => ({ ...p, hand: [] })), cardDeck: [...Array.from({ length: pc }, (_, i) => top(i)), ...s0.cardDeck] };
  const seat = before.turnOrder[before.activePlayerIndex]!;
  const action = { type: 'END_ACTIONS', by: seat } as const;
  const after = ok(applyAction(before, action as never));
  const plan = planTransition(before, after, moveEvents(before, after, action as never, seat));
  const cards = plan.steps.filter(s => (s.kind === 'toPlayer' || s.kind === 'fromPlayer') && s.item === 'card');
  const first = Math.min(...cards.map(c => c.at));
  const span = Math.max(...cards.map(c => c.at + c.dur)) - first;
  return { cards, span, first, total: plan.baseMs, before, after };
}

describe('the free card flights', () => {
  const sizes: PlayerCount[] = [2, 4, 6];
  const report: string[] = [];

  for (const pc of sizes) {
    it(`${pc} players: one flight per player from the deck, in the next round's turn order, one after another`, () => {
      const m = measure(pc, () => 'sinkHole');
      const toPlayers = m.cards.filter(c => c.kind === 'toPlayer');
      expect(toPlayers.length).toBe(pc);
      expect(toPlayers.map(c => (c.kind === 'toPlayer' ? c.player : -1))).toEqual(m.after.turnOrder);
      for (const c of toPlayers) expect(c.kind === 'toPlayer' && c.from).toEqual({ kind: 'deck' });
      // Staggered: each starts after the one before, while it is still in the air.
      for (let i = 1; i < toPlayers.length; i++) {
        expect(toPlayers[i]!.at).toBeGreaterThan(toPlayers[i - 1]!.at);
        expect(toPlayers[i]!.at).toBeLessThan(toPlayers[i - 1]!.at + toPlayers[i - 1]!.dur);
      }
      expect(m.span).toBeLessThan(1600);
      expect(m.total).toBeLessThan(2000);
      report.push(`${pc} players, every card into a hand: card flights ${m.span} ms, whole move ${m.total} ms`);
    });

    it(`${pc} players: a card played as soon as it is drawn flies to its player, then to the discard pile`, () => {
      // The last player in dealing order draws Solar Flare: the longest hand-out.
      const m = measure(pc, i => (i === pc - 1 ? 'solarFlare' : 'sinkHole'));
      const last = m.after.turnOrder[pc - 1]! as PlayerId;
      const to = m.cards.find(c => c.kind === 'toPlayer' && c.player === last)!;
      const off = m.cards.find(c => c.kind === 'fromPlayer' && c.player === last)!;
      expect(to).toMatchObject({ card: 'solarFlare' });
      expect(off).toMatchObject({ card: 'solarFlare', to: { kind: 'discard' } });
      expect(off.at).toBeGreaterThanOrEqual(to.at + to.dur - 120);
      expect(m.span).toBeLessThan(1900);
      expect(m.total).toBeLessThan(2000);
      report.push(`${pc} players, the last card played at once: card flights ${m.span} ms, whole move ${m.total} ms`);
    });
  }

  it('with the Animation setting Off the move is shown at once: no flight', () => {
    expect(snapReason({ seq: 1, game: 'g' }, { seq: 2, game: 'g', events: 6 }, { speed: 'off' })).toBe('animation off');
  });

  it('report', () => {
    // eslint-disable-next-line no-console -- the measured times, for the report
    console.log(report.join('\n'));
  });
});
