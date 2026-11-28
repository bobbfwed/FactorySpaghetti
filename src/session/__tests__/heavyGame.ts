// Heavy 4-player game states for the save-link length tests (heavyLink.test.ts, linkCodec.test.ts):
// a nearly full board from seeded random legal play, then for each player in turn many more belts,
// all four Teleporters and a hand of Leverage cards, every one placed or bought through the engine
// as a legal move (materials and Power Tokens are topped up between moves to pay for them), and
// material in the buffers of every claimed building.

import type { Action } from '../../engine/actions';
import { applyAction, legalActions } from '../../engine';
import { INVENTORY_CAP, POWER_TOKEN_CAP, TELEPORTER_COUNT } from '../../engine/config';
import { createGame } from '../../engine/rules/setup';
import { createRng, nextIntBelow, type RngState } from '../../engine/rng';
import type { BoardPiece, GameState, Material, PlayerId } from '../../engine/state';

const actorOf = (s: GameState): PlayerId => (s.pendingFactoryOps[0]?.ownerId ?? s.turnOrder[s.activePlayerIndex]!) as PlayerId;
const stackLeft = (s: GameState): number => s.stacks.reduce((n, st) => n + st.pieces.length, 0);

/** Seeded random legal play (dice from the same generator) until few pieces are left in the stacks. */
export function lateGame(seed: number, playerCount: 2 | 3 | 4 = 4, piecesLeft = 6): GameState {
  let s = createGame(seed, playerCount);
  let rng: RngState = createRng(seed);
  const pick = (n: number): number => { const [i, next] = nextIntBelow(rng, n); rng = next; return i; };
  for (let n = 0; n < 20000 && !s.gameOver && stackLeft(s) > piecesLeft; n++) {
    const p = actorOf(s);
    let a: Action;
    if (s.phase === 'roll' && s.pendingFactoryOps.length === 0) {
      a = { type: 'ROLL_DICE', rolls: Array.from({ length: s.mineCount }, () => pick(6) + 1) };
    } else {
      // Never going back to the actions (#59): the games stay as they were before it existed.
      const legal = legalActions(s, p).filter(x => x.type !== 'UNDO_END_ACTIONS');
      // Mostly anything but ending early, so the board fills with what players do.
      const busy = legal.filter(x => x.type !== 'END_TURN' && x.type !== 'END_ACTIONS');
      const from = busy.length > 0 && pick(4) > 0 ? busy : legal;
      a = from[pick(from.length)]!;
    }
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
    s = r.state;
  }
  return s;
}

export const beltsOf = (s: GameState, p: PlayerId): number => s.belts.filter(b => b.ownerId === p).length;
export const teleportersOf = (s: GameState, p: PlayerId): number => TELEPORTER_COUNT - s.players[p]!.teleportersRemaining;

/** Player `p`'s actions step, paid up (materials and Power Tokens at their limits). */
function theirTurn(s: GameState, p: PlayerId): GameState {
  return {
    ...s, phase: 'actions', activePlayerIndex: s.turnOrder.indexOf(p), pendingFactoryOps: [], overstockPieces: [],
    beltsPlacedThisTurn: [], mineBeltPlacedThisTurn: false, cardsPlayedThisTurn: 0,
    players: s.players.map(x => (x.id === p ? { ...x, powerTokens: POWER_TOKEN_CAP, inventory: { ore: INVENTORY_CAP, plate: INVENTORY_CAP, sphere: INVENTORY_CAP, tesseract: x.inventory.tesseract } } : x)),
  };
}

/**
 * Each player in turn: Teleporters, Leverage cards (up to `cardsEach` in hand) and belts (up to
 * `beltsEach` on the board), each a legal move of the engine.
 */
export function loadUp(start: GameState, seed: number, beltsEach: number, cardsEach = 6): GameState {
  let s = start;
  let rng: RngState = createRng(seed ^ 0xbee);
  const pick = (n: number): number => { const [i, next] = nextIntBelow(rng, n); rng = next; return i; };
  const players = s.players.map(p => p.id);
  for (let round = 0; round < 3; round++) {
    for (const p of players) {
      s = theirTurn(s, p);
      for (let n = 0; n < 200; n++) {
        if (s.phase !== 'actions' || actorOf(s) !== p) s = theirTurn(s, p);
        const legal = legalActions(s, p);
        const of = (t: Action['type']): Action[] => legal.filter(a => a.type === t);
        const me = s.players[p]!;
        const anyOf = (xs: Action[]): Action | undefined => (xs.length > 0 ? xs[pick(xs.length)] : undefined);
        const a = of('PLACE_TELEPORTER')[0]
          ?? (me.hand.length < cardsEach ? of('BUY_CARD')[0] : undefined)
          ?? (beltsOf(s, p) < beltsEach ? anyOf(me.beltsRemaining > 0 ? of('PLACE_BELT') : of('BUY_BELT')) : undefined);
        if (!a) break;
        const r = applyAction(s, a);
        if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
        s = theirTurn(r.state, p);
      }
    }
  }
  return s;
}

const PRODUCT: Partial<Record<BoardPiece['type'], Material>> = { plateFact: 'plate', sphereFact: 'sphere', tesseractFact: 'tesseract' };

/** Material in every input and output of every claimed building. */
export function fullBuffers(s: GameState): GameState {
  const mats: Material[] = ['ore', 'plate', 'sphere'];
  return {
    ...s,
    board: s.board.map((p, i) => (p.claims.length === 0 || p.type === 'mine' ? p : {
      ...p,
      input: p.input ? { ...p.input, slots: p.input.slots.map((m, k) => m ?? mats[(i + k) % mats.length]!) } : p.input,
      output: p.output && PRODUCT[p.type] ? { ...p.output, slots: p.output.slots.map(m => m ?? PRODUCT[p.type]!) } : p.output,
    })),
  };
}

/** The heavy late game of the old link test: `beltsEach` belts per player (seed 4242). */
export function heavyGame(beltsEach: number, seed = 4242): GameState {
  return fullBuffers(loadUp(lateGame(seed), seed, beltsEach));
}

export const buffered = (s: GameState): number =>
  s.board.reduce((n, p) => n + [p.input, p.output].reduce((k, b) => k + (b?.slots.filter(m => m !== null).length ?? 0), 0), 0);
