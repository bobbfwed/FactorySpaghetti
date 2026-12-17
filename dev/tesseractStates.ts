// Development helper (not part of the production build): finds game states to look at the
// Tesseract pips, the Bonus Tesseract labels and the fanfare without playing a whole game.
// Plays seeded Smart Bot games straight through the engine (dice from a seeded stream) until a
// state matches; every case is deterministic, so the same URL always opens the same state.
//
//   mixed  4 players holding different mixes of real Tesseracts and Bonus Tesseracts
//   bonus  one move before a Bonus Tesseract changes hands (your move takes it from another player)
//   made   one move before a real Tesseract is made (your move collects it)
//   last   one move before the last piece is placed (your move starts the last round)
//   held   a quiet mid-game state on your turn where the Bonus Tesseracts are handed out as asked
//          (`held` option, e.g. "3:ibf,1:i"), to look at the bonus tags on the player chips
//
// The state is wrapped in a solo room (you plus bots) so the game screen can resume it.

import { applyAction, createGame, legalActions } from '../src/engine';
import type { Action } from '../src/engine/actions';
import type { GameState, PlayerId } from '../src/engine/state';
import { chooseAction as greedy } from '../src/bots/greedyBot';
import { tesseractCount } from '../src/engine/rules/scoring';
import { piecesExhausted } from '../src/engine/rules/pieces';
import { diceRngFromSeed, rollDice } from '../src/session/dice';
import type { Room, Seat } from '../src/session/room';
import { SEAT_COLORS, defaultSettings, newLobbyRoom, openSeat } from '../src/session/room';
import type { PlayerCount } from '../src/engine/config';

export type Case = 'mixed' | 'bonus' | 'made' | 'last' | 'held';
type Key = 'investor' | 'beltWeaver' | 'factoryEmpire';
const KEYS: readonly Key[] = ['investor', 'beltWeaver', 'factoryEmpire'];

export interface Found {
  readonly state: GameState;
  /** The seat that plays from this device (the one about to make the move, for bonus and made). */
  readonly seat: number;
  /** The move that triggers the fanfare (bonus, made). */
  readonly move: Action | null;
  readonly seed: number;
}

const holder = (g: GameState, k: Key): number | null => g.players.find(p => p.bonusTesseracts[k])?.id ?? null;
const actorOf = (g: GameState): PlayerId | undefined => g.pendingFactoryOps[0]?.ownerId ?? g.turnOrder[g.activePlayerIndex];

function* states(seed: number, players: PlayerCount, maxMoves = 3000): Generator<GameState> {
  let s = createGame(seed, players);
  let dice = diceRngFromSeed(seed);
  for (let n = 0; n < maxMoves && !s.gameOver; n++) {
    yield s;
    const actor = actorOf(s);
    if (actor === undefined) return;
    let action = greedy(s, actor);
    if (action.type === 'ROLL_DICE') {
      const [rolls, next] = rollDice(dice, s.mineCount);
      dice = next;
      action = { type: 'ROLL_DICE', rolls };
    }
    const res = applyAction(s, action);
    if (!res.ok) return;
    s = res.state;
  }
}

/** The first legal move of the actor (no roll) after which `pred(before, after)` holds. */
function moveWhere(s: GameState, pred: (a: GameState, b: GameState, actor: PlayerId) => boolean): Action | null {
  const actor = actorOf(s);
  if (actor === undefined || s.gameOver) return null;
  for (const a of legalActions(s, actor)) {
    if (a.type === 'ROLL_DICE') continue;
    const res = applyAction(s, a);
    if (res.ok && !res.state.gameOver && pred(s, res.state, actor)) return a;
  }
  return null;
}

function mixed(g: GameState): boolean {
  if (g.playerCount !== 4) return false;
  const held = KEYS.map(k => holder(g, k)).filter((x): x is number => x !== null);
  const real = g.players.filter(p => p.inventory.tesseract > 0).length;
  // At least two bonuses with different holders, and someone with a real Tesseract.
  return held.length >= 2 && new Set(held).size >= 2 && real >= 1 && g.players.every(p => tesseractCount(g, p.id) < 4);
}

export function find(kind: Case, players: PlayerCount = 4, firstSeed = 1): Found | null {
  for (let seed = firstSeed; seed < firstSeed + 40; seed++) {
    for (const s of states(seed, kind === 'mixed' ? 4 : players)) {
      if (kind === 'mixed') {
        if (mixed(s)) return { state: s, seat: 0, move: null, seed };
        continue;
      }
      const actor = actorOf(s);
      if (actor === undefined || s.phase === 'roll') continue;
      if (kind === 'last') {
        if (piecesExhausted(s)) continue;
        // Only near the end is it worth trying every move.
        const left = s.stacks.reduce((n, st) => n + st.pieces.length, 0) + s.pendingMineIds.length + s.overstockPieces.length;
        if (left > 2) continue;
        const move = moveWhere(s, (_a, b) => piecesExhausted(b));
        if (move) return { state: s, seat: actor, move, seed };
        continue;
      }
      if (kind === 'bonus') {
        // Only worth trying when another player holds a bonus the actor could take.
        if (!KEYS.some(k => { const x = holder(s, k); return x !== null && x !== actor; })) continue;
        const move = moveWhere(s, (a, b, me) => KEYS.some(k => { const was = holder(a, k); return was !== null && was !== me && holder(b, k) === me; }));
        if (move) return { state: s, seat: actor, move, seed };
      } else {
        const move = moveWhere(s, (a, b, me) => b.players[me]!.inventory.tesseract > a.players[me]!.inventory.tesseract);
        if (move) return { state: s, seat: actor, move, seed };
      }
    }
  }
  return null;
}

const LETTER_KEY: Readonly<Record<string, Key>> = { i: 'investor', b: 'beltWeaver', f: 'factoryEmpire' };

/**
 * Parse "3:ibf,1:i" (seat, then the first letters of the bonuses it holds: i The Investor,
 * b Belt Weaver, f Factory Empire). A bonus named twice goes to the last seat that names it.
 */
export function parseHeld(text: string, players: number): Map<Key, number> {
  const out = new Map<Key, number>();
  for (const part of text.split(',')) {
    const [seat, letters = ''] = part.split(':');
    const s = Number(seat);
    if (!Number.isInteger(s) || s < 0 || s >= players) continue;
    for (const ch of letters.toLowerCase()) { const k = LETTER_KEY[ch]; if (k) out.set(k, s); }
  }
  return out;
}

/**
 * A mid-game state (round `round` or later, so the board has some pieces) where seat 0 is about to
 * act in the actions step (nothing moves until you do: the bots wait), with the Bonus Tesseracts
 * handed out as `held` says (by hand, not earned: the next move may recompute them).
 */
export function findHeld(players: PlayerCount, held: Map<Key, number>, firstSeed = 1, round = 5): Found | null {
  for (let seed = firstSeed; seed < firstSeed + 40; seed++) {
    for (const s of states(seed, players)) {
      if (s.round < round || s.phase !== 'actions' || s.pendingFactoryOps.length > 0 || actorOf(s) !== 0) continue;
      const state: GameState = {
        ...s,
        players: s.players.map(p => ({ ...p, bonusTesseracts: { ...p.bonusTesseracts, ...Object.fromEntries(KEYS.map(k => [k, held.get(k) === p.id])) } })),
      };
      return { state, seat: 0, move: null, seed };
    }
  }
  return null;
}

/** A solo room around the state: `seat` plays from this device, everyone else is a bot. */
export function soloRoom(f: Found): Room {
  const g = f.state;
  const names = ['You', 'Ada', 'Bram', 'Cleo'];
  const base = newLobbyRoom('TESSA', 'You', { ...defaultSettings(), playerCount: g.playerCount });
  const seats: Seat[] = g.players.map((_, i) => {
    const human = i === f.seat;
    return { ...openSeat(i, SEAT_COLORS[i]!), kind: human ? 'human' : 'bot', name: human ? 'You' : names[(i - f.seat + 4) % 4]!, botId: human ? null : 'greedy' };
  });
  return { ...base, phase: 'playing', hostSeat: f.seat, seats, game: g, diceRng: diceRngFromSeed(f.seed + 99) };
}
