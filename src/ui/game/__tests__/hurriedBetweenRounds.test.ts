// Between the rounds (#63), while my own time limit runs (placing the pieces of my free Overstock
// Supplies, or choosing a card to discard), nothing opens over the board on its own: no information
// card from a tap, no tip of the tutorial mode (browser check E14: a card opened over the board and
// the pieces were then placed by the time limit). A card asked for from a menu still shows.

import { describe, expect, it } from 'vitest';
import type { CardType } from '../../../engine/config';
import type { GameState, PlayerId } from '../../../engine/state';
import { applyAction, playersOverHandLimit } from '../../../engine';
import { findState, playingRoom } from '../../../session/__tests__/helpers';
import { harness } from '../../../play/__tests__/helpers';
import type { Room } from '../../../session/room';
import type { Ctx } from '../context';
import { initialUi } from '../context';
import { hurriedBetweenRounds, shownAbout } from '../aboutCard';

function ok(r: ReturnType<typeof applyAction>): GameState {
  if (!r.ok) throw new Error(r.error.code);
  return r.state;
}

/** The hand-out of a 3-player round end with the deck's top cards `top` and the given hands. */
function dealt(top: CardType[], hands: (order: PlayerId[]) => Partial<Record<number, CardType[]>> = () => ({})): GameState {
  const base = findState(3, x => x.phase === 'roundEnd' && x.round >= 3 && playersOverHandLimit(x).length === 0);
  const h = hands(base.turnOrder as PlayerId[]);
  let g: GameState = { ...base, cardDeck: [...top, ...base.cardDeck], players: base.players.map(p => ({ ...p, hand: h[p.id] ?? [] })) };
  for (let i = 0; i < 10 && g.phase === 'roundEnd'; i++) g = ok(applyAction(g, { type: 'END_ACTIONS' }));
  expect(g.phase).toBe('cardDeal');
  return g;
}

const room = (g: GameState, patch: Partial<Room> = {}): Room =>
  ({ ...playingRoom(g, ['Ann', 'Bea', 'Cy'].map(name => ({ kind: 'human' as const, name })), 0), ...patch });

describe('nothing opens over the board while my time runs between the rounds', () => {
  const overstock = dealt(['overstockSupplies', 'sinkHole', 'sinkHole']);
  const placer = overstock.turnOrder[overstock.activePlayerIndex]! as PlayerId;
  const other = ([0, 1, 2] as PlayerId[]).find(p => p !== placer)!;
  const piece = overstock.board[0]!.id;

  function ctxFor(g: GameState, me: PlayerId, r: Room, asked = false): Ctx {
    const ui = { ...initialUi(), about: { target: { kind: 'piece' as const, pieceId: piece }, reason: null, asked } };
    return { game: g, room: r, me, ui, view: harness(g, me).c.view } as unknown as Ctx;
  }

  it('placing free Overstock pieces with the time limit running: no card from a tap; one asked for from a menu shows', () => {
    const timed = room(overstock, { roundEndDeadline: 1_000_000 });
    expect(hurriedBetweenRounds({ game: overstock, room: timed, me: placer })).toBe(true);
    expect(shownAbout(ctxFor(overstock, placer, timed))).toBeNull();
    expect(shownAbout(ctxFor(overstock, placer, timed, true))).not.toBeNull();
    // Others are not hurried; nor am I without a time limit (the host switched it off).
    expect(hurriedBetweenRounds({ game: overstock, room: timed, me: other })).toBe(false);
    expect(shownAbout(ctxFor(overstock, other, timed))).not.toBeNull();
    const untimed = room(overstock, { roundEndDeadline: null });
    expect(hurriedBetweenRounds({ game: overstock, room: untimed, me: placer })).toBe(false);
    expect(shownAbout(ctxFor(overstock, placer, untimed))).not.toBeNull();
  });

  it('choosing a card to discard with my own time running', () => {
    const five: CardType[] = ['sinkHole', 'shortSale', 'embezzlement', 'scoutingDrone', 'rdTaxWriteOff'];
    const g = dealt(['changingPriorities', 'sinkHole', 'sinkHole'], o => ({ [o[0]!]: five }));
    const me = g.turnOrder[0]! as PlayerId;
    const deadlines: Array<number | null> = [null, null, null];
    deadlines[me] = 1_000_000;
    expect(hurriedBetweenRounds({ game: g, room: room(g, { discardDeadlines: deadlines }), me })).toBe(true);
    expect(hurriedBetweenRounds({ game: g, room: room(g), me })).toBe(false);
  });
});
