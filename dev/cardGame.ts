// Development helper (not part of the production build): a 3-player game (Ann, Bea and the bot Cy)
// played straight through the engine with legal moves only, until several kinds of Leverage card
// have been played; the log and the record of card plays are built by the host's own functions,
// exactly as in a real game. Used by dev/cards.html; it has no page of its own, so it can also be
// run with vite-node.
//
// The moves: a player plays a card they hold whose kind has not been played yet, else buys a card
// while they hold fewer than two, else makes the Smart Bot's move.

import { applyAction, createGame, legalActions } from '../src/engine';
import type { Action, PlayCardAction } from '../src/engine/actions';
import { PLAY_ON_DRAW_CARDS } from '../src/engine/config';
import type { GameState, PlayerId } from '../src/engine/state';
import { chooseAction as greedy } from '../src/bots/greedyBot';
import { nextCardPlays, type CardPlay } from '../src/session/cardPlays';
import { describeAction } from '../src/session/describe';
import { diceRngFromSeed, rollDice } from '../src/session/dice';
import type { LogEntry, Room, Seat } from '../src/session/room';
import { SEAT_COLORS, appendLog, defaultSettings, newLobbyRoom, openSeat } from '../src/session/room';

export const NAMES = ['Ann', 'Bea', 'Cy'];
export const names = (seat: number): string => NAMES[seat] ?? `Seat ${seat + 1}`;

const actorOf = (g: GameState): PlayerId => g.pendingFactoryOps[0]?.ownerId ?? g.turnOrder[g.activePlayerIndex]!;

function policy(g: GameState, p: PlayerId, played: ReadonlySet<string>): Action {
  const legal = g.pendingFactoryOps.length === 0 && g.turnOrder[g.activePlayerIndex] === p ? legalActions(g, p) : [];
  const fresh = legal.find((a): a is PlayCardAction => a.type === 'PLAY_CARD' && !played.has(a.cardType));
  if (fresh) return fresh;
  if (g.phase === 'actions' && (g.players[p]?.hand.length ?? 0) < 2) {
    const buy = legal.find(a => a.type === 'BUY_CARD');
    if (buy) return buy;
  }
  return greedy(g, p);
}

export interface Built { room: Room; plays: CardPlay[]; seed: number }

function roomOf(g: GameState, seq: number, dice: number, plays: CardPlay[], log: LogEntry[]): Room {
  const base = newLobbyRoom('CARDS', 'Ann', { ...defaultSettings(), playerCount: 3 });
  const seats: Seat[] = NAMES.map((name, i) => ({
    ...openSeat(i, SEAT_COLORS[i]!), kind: i < 2 ? 'human' as const : 'bot' as const, name, botId: i < 2 ? null : 'medium',
  }));
  return { ...base, phase: 'playing', seats, game: g, seq, diceRng: dice, log, cardPlays: plays };
}

/**
 * Plays from `seed` until `kinds` different cards have been played and it is Ann's (seat 0)
 * actions step with a card of hers to play and a card on the discard pile. Null when the game
 * ends first.
 */
export function build(seed: number, kinds: number): Built | null {
  let g = createGame(seed, 3);
  let dice = diceRngFromSeed(seed);
  let plays: CardPlay[] = [];
  let log: LogEntry[] = [];
  const played = new Set<string>();
  for (let seq = 1; seq < 3000 && !g.gameOver; seq++) {
    const p = actorOf(g);
    if (new Set(plays.map(e => e.card)).size >= kinds && p === 0 && g.phase === 'actions' && g.pendingFactoryOps.length === 0
      && g.overstockPieces.length === 0 && g.cardDiscard.length > 0
      && legalActions(g, 0 as PlayerId).some(a => a.type === 'PLAY_CARD' && !PLAY_ON_DRAW_CARDS.has(a.cardType))) {
      return { room: roomOf(g, seq - 1, dice, plays, log), plays, seed };
    }
    let a = policy(g, p, played);
    if (a.type === 'ROLL_DICE') {
      const [rolls, next] = rollDice(dice, g.mineCount);
      dice = next;
      a = { type: 'ROLL_DICE', rolls };
    }
    const res = applyAction(g, a);
    if (!res.ok) return null;
    log = appendLog(log, [{ seq, seat: p, text: describeAction(g, a, names(p), res.state, names) }]);
    plays = nextCardPlays(plays, g, a, res.state, seq, p, names) ?? plays;
    if (a.type === 'PLAY_CARD') played.add(a.cardType);
    g = res.state;
  }
  return null;
}

/** The first game from `seed` on (at most 30 seeds) that gets there. */
export function findBuilt(seed: number, kinds: number): Built | null {
  for (let s = seed; s < seed + 30; s++) {
    const b = build(s, kinds);
    if (b) return b;
  }
  return null;
}
