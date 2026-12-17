// Seeded games of 2 to 6 players sampled at every kind of moment, for the save tests (the
// compact link, linkCodec.test.ts; the compressed file, saveFile.test.ts). Each sample keeps the
// moves that led to it, so a save can carry a real journal.

import type { Action } from '../../engine/actions';
import { applyAction, createGame, legalActions } from '../../engine';
import { createRng, nextIntBelow, type RngState } from '../../engine/rng';
import type { GameState, PlayerCount, PlayerId } from '../../engine/state';
import { chooseAction as greedy } from '../../bots/classic/greedyClassic';
import type { Room } from '../room';
import { diceRngFromSeed, rollDice } from '../dice';
import type { JournalData } from '../journal';
import { playingRoom } from './helpers';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

const actorOf = (s: GameState): PlayerId => ((playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? s.turnOrder[s.activePlayerIndex]!) as PlayerId;

/** A state `n` moves into a game; `moves` holds (at least) the moves that led there. */
export interface Sample { s: GameState; n: number; why: string; moves: readonly Action[] }

/** The journal of a sample: the game from its seed and its first `n` moves. */
export function journalOf(x: Sample): JournalData {
  return { start: { seed: x.s.seed, playerCount: x.s.playerCount }, moves: x.moves.slice(0, x.n) };
}

/** Seeded random legal play; the states at every `every` moves and at each kind of moment worth checking. */
export function randomGame(pc: PlayerCount, seed: number, maxMoves: number, every: number): Sample[] {
  let rng: RngState = createRng(seed * 7919);
  const pick = (n: number): number => { const [i, next] = nextIntBelow(rng, n); rng = next; return i; };
  return play(createGame(seed, pc), maxMoves, every, (st) => {
    if (st.phase === 'roll' && st.pendingFactoryOps.length === 0) {
      return { type: 'ROLL_DICE', rolls: Array.from({ length: st.mineCount }, () => pick(6) + 1) };
    }
    const legal = legalActions(st, actorOf(st));
    const busy = legal.filter(x => x.type !== 'END_TURN' && x.type !== 'END_ACTIONS');
    const from = busy.length > 0 && pick(3) > 0 ? busy : legal;
    return from[pick(from.length)]!;
  });
}

/** A whole game of the classic Smart Bot with host-style dice, sampled the same way. */
export function greedyGame(pc: PlayerCount, seed: number, every: number): Sample[] {
  let dice = diceRngFromSeed(seed);
  return play(createGame(seed, pc), 6000, every, (st) => {
    const a = greedy(st, actorOf(st));
    if (a.type !== 'ROLL_DICE') return a;
    const [rolls, next] = rollDice(dice, st.mineCount);
    dice = next;
    return { type: 'ROLL_DICE', rolls };
  });
}

function play(start: GameState, maxMoves: number, every: number, choose: (s: GameState) => Action): Sample[] {
  const out: Sample[] = [];
  const moves: Action[] = [];
  const seen = new Map<string, number>();
  const moment = (s: GameState, n: number, why: string): void => {
    const k = seen.get(why) ?? 0;
    if (k < 3) { out.push({ s, n, why, moves }); seen.set(why, k + 1); }
  };
  let s = start;
  for (let n = 0; ; n++) {
    if (n % every === 0) out.push({ s, n, why: 'every', moves });
    moment(s, n, `phase ${s.phase}`);
    if (s.pendingFactoryOps.length > 0) moment(s, n, 'pending factory decision');
    if (s.drawnStackIndex != null) moment(s, n, 'drawn stack');
    if (s.overstockPieces.length > 0) moment(s, n, 'overstock pieces');
    if (s.pendingMineIds.length > 0) moment(s, n, 'dropped mine');
    if (s.beltsPlacedThisTurn.length > 0) moment(s, n, 'belts this turn');
    if (s.globalTeleporterCount > 0) moment(s, n, 'teleporters');
    if (s.productionIncreaseBudget > 0) moment(s, n, 'production increase');
    if (s.players.some(p => p.controlModules.some((m, i) => i > 0 && m < p.controlModules[i - 1]!))) moment(s, n, 'modules out of order');
    if (s.gameOver) { out.push({ s, n, why: 'game over', moves }); break; }
    if (n >= maxMoves) break;
    const a = choose(s);
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
    moves.push(a);
    s = r.state;
  }
  return out;
}

const NAMES = ['Ann', 'Bartholomew Kingsley', 'Zoë Ølstrøm-Łukasz', '工場スパゲッティ工場スパゲッティ工場スパ'];

/** A room around a sample, with seats, settings and counters varied by `variant`. */
export function roomAt({ s, n }: Sample, variant: number): Room {
  const seats = [...NAMES, 'Eve', 'Fernando Alvarez-Ruiz'].slice(0, s.playerCount).map((name, i) => ({ kind: (i + variant) % 3 === 2 ? 'bot' as const : 'human' as const, name }));
  const room = playingRoom(s, seats, variant % s.playerCount, variant % 2 ? { botSpeed: 'instant', awayPolicy: 'wait' } : {});
  return {
    ...room,
    code: ['KQMTV', 'ABCDE', 'ZZZZZ'][variant % 3]!,
    phase: s.gameOver ? 'finished' : 'playing',
    hold: variant % 2 === 1,
    seq: n,
    diceRng: (diceRngFromSeed(n) + variant) >>> 0,
  };
}
