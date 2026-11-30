// Development helper (not part of the production build): a 3-player game (Ann, Bea and the bot Cy)
// played straight through the engine with legal moves only, until the board has something of every
// kind to tap for an information card (src/ui/game/aboutCard.ts): every building type, a blank tile,
// belts, a teleporter, both players' buildings, and a meeple on a Mine point. It stops in Ann's
// actions step. Used by dev/about.html; it has no page of its own, so it can be run with vite-node.
//
// The moves: a Smart Bot move, except that a player places a teleporter when they can and has none
// on the board yet, and in step 4 puts their meeple on a free Mine point when one is offered.

import { applyAction, createGame, legalActions } from '../src/engine';
import type { Action } from '../src/engine/actions';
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
const TYPES = ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant', 'blank'] as const;

function policy(g: GameState, p: PlayerId): Action {
  const mine = g.pendingFactoryOps.length === 0 && g.turnOrder[g.activePlayerIndex] === p;
  const legal = mine ? legalActions(g, p) : [];
  const me = g.players[p];
  const tp = legal.find(a => a.type === 'PLACE_TELEPORTER');
  if (tp && me && me.teleportersRemaining >= 4) return tp;
  const point = legal.find(a => a.type === 'PLACE_MEEPLE' && a.slotIndex !== undefined);
  if (point) return point;
  return greedy(g, p);
}

/** Everything to tap is on the board, and it is Ann's (seat 0) actions step with nothing pending. */
export function hasEverything(g: GameState): boolean {
  const owners = new Set(g.board.flatMap(p => p.claims.map(c => c.ownerId)));
  return TYPES.every(t => g.board.some(p => p.type === t))
    && owners.size >= 2 && g.belts.length > 0 && g.globalTeleporterCount > 0
    && g.players.some(p => p.meepleSlotIndex !== null && g.board.some(b => b.id === p.meepleOnPieceId && b.type === 'mine'))
    && g.phase === 'actions' && g.turnOrder[g.activePlayerIndex] === 0 && g.pendingFactoryOps.length === 0 && g.overstockPieces.length === 0;
}

export interface Built { room: Room; seed: number }

function roomOf(g: GameState, seq: number, dice: number, plays: CardPlay[], log: LogEntry[]): Room {
  const base = newLobbyRoom('ABOUT', 'Ann', { ...defaultSettings(), playerCount: 3 });
  const seats: Seat[] = NAMES.map((name, i) => ({
    ...openSeat(i, SEAT_COLORS[i]!), kind: i < 2 ? 'human' as const : 'bot' as const, name, botId: i < 2 ? null : 'medium',
  }));
  return { ...base, phase: 'playing', seats, game: g, seq, diceRng: dice, log, cardPlays: plays };
}

/** Plays from `seed` until hasEverything; null when the game ends first. */
export function build(seed: number): Built | null {
  let g = createGame(seed, 3);
  let dice = diceRngFromSeed(seed);
  let plays: CardPlay[] = [];
  let log: LogEntry[] = [];
  for (let seq = 1; seq < 4000 && !g.gameOver; seq++) {
    if (hasEverything(g)) return { room: roomOf(g, seq - 1, dice, plays, log), seed };
    const p = actorOf(g);
    let a = policy(g, p);
    if (a.type === 'ROLL_DICE') {
      const [rolls, next] = rollDice(dice, g.mineCount);
      dice = next;
      a = { type: 'ROLL_DICE', rolls };
    }
    const res = applyAction(g, a);
    if (!res.ok) return null;
    log = appendLog(log, [{ seq, seat: p, text: describeAction(g, a, names(p), res.state, names) }]);
    plays = nextCardPlays(plays, g, a, res.state, seq, p, names) ?? plays;
    g = res.state;
  }
  return null;
}

/** The first game from `seed` on (at most 30 seeds) that gets there. */
export function findBuilt(seed: number): Built | null {
  for (let s = seed; s < seed + 30; s++) {
    const b = build(s);
    if (b) return b;
  }
  return null;
}
