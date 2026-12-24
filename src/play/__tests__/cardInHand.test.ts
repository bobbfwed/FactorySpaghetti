// A Leverage card picked up and waiting for its choice (0.2.04): other players' answers about their
// activated buildings leave it where it is, and the big button does not end the step under it (it
// said "Done with actions" and dropped the card). When a card cannot be played, its reason says why.

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { CardType, GameState, PlayerId } from '../../engine/state';
import { applyAction, createGame, playersOverHandLimit } from '../../engine';
import { LEVERAGE_HAND } from '../../engine/config';
import { chooseAction as smartBot } from '../../bots/greedyBot';
import { diceRngFromSeed, rollDice } from '../../session/dice';
import { PlayController } from '../controller';
import { CARD_NAME, W } from '../words';

const HAND: CardType[] = ['sinkHole', 'shortSale', 'changingPriorities', 'rdTaxWriteOff', 'scoutingDrone'];
const active = (s: GameState): PlayerId => s.turnOrder[s.activePlayerIndex]!;
const withHand = (s: GameState, hand: CardType[]): GameState => ({ ...s, players: s.players.map((p, i) => (i === active(s) ? { ...p, hand } : p)) });

/** The first state of a seeded game that `want` accepts, past the early rounds. */
function find(want: (s: GameState) => boolean): GameState {
  for (let seed = 21; seed < 40; seed++) {
    let s = createGame(seed, 3), rng = diceRngFromSeed(seed);
    for (let n = 0; n < 400 && !s.gameOver; n++) {
      if (s.round > 3 && want(s)) return s;
      const who = playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId ?? active(s);
      let a: Action = smartBot(s, who);
      if (a.type === 'ROLL_DICE') { const [rolls, next] = rollDice(rng, s.mineCount); rng = next; a = { type: 'ROLL_DICE', rolls }; }
      const r = applyAction(s, a);
      if (!r.ok) throw new Error(r.error.code);
      s = r.state;
    }
  }
  throw new Error('no such state');
}

function at(s: GameState): { c: PlayController; sent: Action[] } {
  const sent: Action[] = [];
  const c = new PlayController({ send: (a): void => { sent.push(a); }, names: (i): string => ['Ann', 'Bea', 'Cy'][i]! });
  c.update(s, active(s));
  return { c, sent };
}
const awaiting = (s: GameState): boolean => s.phase === 'actions' && s.cardsPlayedThisTurn === 0 && s.overstockPieces.length === 0
  && s.pendingFactoryOps.length > 0 && s.pendingFactoryOps.every(e => e.ownerId !== active(s));

describe('a Leverage card in use', () => {
  for (const phase of ['roll', 'actions', 'placeMeeple'] as const) {
    it(`holds the big button of the ${phase} step until it is played or put away`, () => {
      const s = withHand(find(x => x.phase === phase && x.cardsPlayedThisTurn === 0 && x.pendingFactoryOps.length === 0 && x.overstockPieces.length === 0), HAND);
      let tried = 0;
      for (const card of HAND) {
        const { c, sent } = at(s);
        const before = c.view.primary;
        if (!c.view.hand.find(x => x.card === card)?.enabled) continue;
        tried++;
        c.choose(`card:${card}`);
        expect(c.view.primary).toEqual({ label: W.cardFirst(CARD_NAME[card]), enabled: false, hint: W.cardFirstWhy });
        c.primary();
        expect(sent).toEqual([]);
        expect(c.view.hint).toBe(W.cardFirstWhy);
        expect(['card', 'drone']).toContain(c.gesture.k);
        c.cancel();
        expect(c.view.primary).toEqual(before);
      }
      expect(tried).toBeGreaterThan(2);
    });
  }

  it('stays in use, with the piece chosen, while the others answer', () => {
    let s = withHand(find(awaiting), ['sinkHole']);
    const me = active(s);
    const { c, sent } = at(s);
    c.choose('card:sinkHole');
    const target = c.view.targets[0]!;
    c.tap(target);
    while (s.pendingFactoryOps.length > 0) {
      const e = s.pendingFactoryOps[0]!;
      const run = applyAction(s, { type: 'OPERATE_BUILDING', pieceId: e.pieceId, ownerId: e.ownerId });
      const r = run.ok ? run : applyAction(s, { type: 'SKIP_FACTORY_ROLL', pieceId: e.pieceId, ownerId: e.ownerId });
      if (!r.ok) throw new Error(r.error.code);
      s = r.state;
      c.update(s, me);
      expect(c.gesture).toMatchObject({ k: 'card', card: 'sinkHole', a: (target as { pieceId: string }).pieceId });
      expect(c.view.confirmBar?.confirm).toBe(true);
    }
    c.confirm();
    expect(sent).toEqual([{ type: 'PLAY_CARD', cardType: 'sinkHole', pieceId: (target as { pieceId: string }).pieceId }]);
  });
});

describe('why a Leverage card cannot be played', () => {
  const base = find(s => s.phase === 'actions' && s.pendingFactoryOps.length === 0 && s.overstockPieces.length === 0);
  const reason = (s: GameState): string | undefined => at(s).c.view.hand.find(x => x.card === 'sinkHole')?.reason;

  it('the limit of the turn, nothing to choose, another player who must discard first', () => {
    const s = withHand(base, ['sinkHole']);
    expect(reason(s)).toBeUndefined();
    expect(reason({ ...s, cardsPlayedThisTurn: 2 })).toBe(W.cardsMaxed);
    const me = active(s), other = s.turnOrder.find(p => p !== me)!;
    expect(reason({ ...s, board: s.board.filter(p => p.type === 'mine') })).toBe(W.cardNoTarget);
    const full = Array.from({ length: LEVERAGE_HAND.limit + 1 }, (): CardType => 'embezzlement');
    const over = { ...s, players: s.players.map((p, i) => (i === other ? { ...p, hand: full } : p)) };
    expect(reason(over)).toBe(W.waitingDiscard([['Ann', 'Bea', 'Cy'][other]!]));
  });
});
