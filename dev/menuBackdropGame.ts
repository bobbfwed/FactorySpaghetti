// The bot game behind the start-menu mock-up (dev/menuBackdrop.ts), not part of the production
// build. The same loop as src/table/botGame.ts (dice from a seeded generator, a pending factory
// decision before the active player's move), but each step also reports the move, who made it and
// how long the bot thought, so the page can play the move as the game would show it; and the game
// can be put back to a remembered position (the menu's loop starts again from mid-game).

import { createGame } from '../src/engine/rules/setup';
import { applyAction } from '../src/engine/reducer';
import type { GameState, PlayerId } from '../src/engine/state';
import type { Action } from '../src/engine/actions';
import { nextIntBelow, createRng, type RngState } from '../src/engine/rng';
import type { BotFn } from '../src/bots/botInterface';
import type { PlayerCount } from '../src/engine/config';

export interface BackdropMove {
  readonly before: GameState;
  readonly after: GameState;
  readonly action: Action;
  readonly seat: PlayerId;
  /** How long the bot took to choose (ms; 0 for a dice roll). */
  readonly thinkMs: number;
}

/** Where the game stands: enough to go back to it exactly. */
export interface BackdropMark { readonly state: GameState; readonly rng: RngState; readonly actions: number }

export interface BackdropGame {
  readonly state: GameState;
  readonly actions: number;
  /** One move (a pending factory decision first, else the active player's), or null when the game is over. */
  step(): BackdropMove | null;
  mark(): BackdropMark;
  restore(m: BackdropMark): void;
}

export function createBackdropGame(seed: number, playerCount: PlayerCount, bot: BotFn): BackdropGame {
  let state = createGame(seed, playerCount);
  let rng: RngState = createRng(seed ^ 0x5eed);
  let actions = 0;

  const roll = (n: number): number[] => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const [v, next] = nextIntBelow(rng, 6);
      rng = next;
      out.push(v + 1);
    }
    return out;
  };

  return {
    get state(): GameState { return state; },
    get actions(): number { return actions; },
    step(): BackdropMove | null {
      if (state.gameOver) return null;
      const pending = state.pendingFactoryOps[0];
      const seat = pending ? pending.ownerId : state.turnOrder[state.activePlayerIndex];
      if (seat === undefined) return null;
      const t0 = performance.now();
      const action: Action = state.phase === 'roll' && state.pendingFactoryOps.length === 0
        ? { type: 'ROLL_DICE', rolls: roll(state.mineCount) }
        : bot(state, seat);
      const thinkMs = action.type === 'ROLL_DICE' ? 0 : performance.now() - t0;
      const res = applyAction(state, action);
      if (!res.ok) throw new Error(`illegal bot action ${JSON.stringify(action)}: ${res.error.code} ${res.error.message}`);
      const before = state;
      state = res.state;
      actions++;
      return { before, after: state, action, seat, thinkMs };
    },
    mark(): BackdropMark { return { state, rng, actions }; },
    restore(m: BackdropMark): void { state = m.state; rng = m.rng; actions = m.actions; },
  };
}

/** Mid-game: at least two Mines on the board and at least 8 belts (or, failing that, round 6). */
export function isMidGame(s: GameState): boolean {
  const mines = s.board.filter(p => p.type === 'mine').length;
  return (mines >= 2 && s.belts.length >= 8) || s.round >= 6;
}

/** Play without showing anything until mid-game (or the end); returns the bots' think times. */
export function playToMidGame(game: BackdropGame, maxActions = 5000): number[] {
  const times: number[] = [];
  while (!isMidGame(game.state) && game.actions < maxActions) {
    const m = game.step();
    if (!m) break;
    if (m.action.type !== 'ROLL_DICE') times.push(m.thinkMs);
  }
  return times;
}
