// Each Mine follows its own stack (RULES_CHANGES.md #73): Mine 2 drops when stack 1 runs out, Mine 3
// when stack 2 runs out. A stack whose Mine was bought before drops nothing when it runs out.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Action } from '../actions';
import type { GameState, PlayerId } from '../state';
import { applyAction, createGame, legalActions, stackBeforeNextMine } from '../index';
import { nextIntBelow } from '../rng';
import { playersOverHandLimit } from '../rules/handLimit';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { diceStream } from '../../sim/tournament';
import type { PlayerCount } from '../../sim/tournament';
import { asV071 } from './helpers';

const REPORTED = JSON.parse(readFileSync(new URL('./fixtures/mine-3-too-early.json', import.meta.url), 'utf8')) as {
  start: { seed: number; playerCount: 3 }; moves: Action[];
};
const ok = (s: GameState, a: Action): GameState => {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${JSON.stringify(a)}: ${r.error.code}`);
  return r.state;
};
const active = (s: GameState): PlayerId => s.turnOrder[s.activePlayerIndex]!;
const left = (s: GameState): number[] => s.stacks.map(x => x.pieces.length);
const LAST = REPORTED.moves.length - 1;
/** The reported game (rules v0.71) just before the last piece of stack 1 is placed: Mine 2 bought, 1, 24 and 27 pieces left. */
const before = asV071(() => REPORTED.moves.slice(0, LAST).reduce(ok, createGame(REPORTED.start.seed, REPORTED.start.playerCount)));
/** The same position with only so many pieces left on stacks 1 and 2. */
const withLeft = (a: number, b: number): GameState => ({
  ...before,
  stacks: [{ ...before.stacks[0], pieces: before.stacks[0].pieces.slice(0, a) }, { ...before.stacks[1], pieces: before.stacks[1].pieces.slice(0, b) }, before.stacks[2]],
});
/** The active player holds this card. */
const holding = (s: GameState, card: 'scoutingDrone'): GameState => ({ ...s, drawnStackIndex: null, players: s.players.map((p, i) => (i === active(s) ? { ...p, hand: [card] } : p)) });
const place = (s: GameState, stackIndex: number): GameState => {
  const at = { ...s, drawnStackIndex: null };
  const draw = legalActions(at, active(at)).find(a => a.type === 'DRAW_PIECE' && a.stackIndex === stackIndex);
  const drawn = draw ? ok(at, draw) : at;
  return ok(drawn, legalActions(drawn, active(drawn)).find(a => a.type === 'PLACE_PIECE' && a.stackIndex === stackIndex)!);
};
const noDrop = { pendingMineIds: [], unplacedMines: [{ id: 'mine-3' }], mineCount: 2 };

describe('the reported game', () => {
  it('the last piece of stack 1, with Mine 2 bought before, drops nothing: 24 pieces are left on stack 2', () => {
    expect(before).toMatchObject({ mineCount: 2, phase: 'placePiece' });
    expect(left(before)).toEqual([1, 24, 27]);
    const s = ok(before, REPORTED.moves[LAST]!);
    expect(left(s)).toEqual([0, 24, 27]);
    expect(s).toMatchObject(noDrop);
    expect(s.stacks.map(x => x.available)).toEqual([true, true, false]);
    expect(stackBeforeNextMine(s)).toBe(1);
  });
});

describe('with Mine 2 in play', () => {
  it('Mine 3 drops with the last piece of stack 2, and stack 3 opens, also while stack 1 has pieces', () => {
    for (const s of [place(withLeft(0, 1), 1), place(withLeft(1, 1), 1)]) {
      expect(s.pendingMineIds).toEqual(['mine-3']);
      expect(s.unplacedMines).toEqual([]);
      expect(s.stacks[2].available).toBe(true);
    }
    // Stack 1 running out after that has nothing left to drop.
    const later = place({ ...place(withLeft(1, 1), 1), phase: 'placePiece', pendingMineIds: [] }, 0);
    expect(later.pendingMineIds).toEqual([]);
  });

  it('Scouting Drone: the last piece of stack 1 drops nothing, the last of stack 2 drops Mine 3', () => {
    const drone = (s0: GameState, stackIndex: number): GameState => {
      const s = holding(s0, 'scoutingDrone');
      return ok(s, legalActions(s, active(s)).find(a => a.type === 'PLAY_CARD' && a.cardType === 'scoutingDrone' && a.stackIndex === stackIndex)!);
    };
    expect(drone(withLeft(1, 24), 0)).toMatchObject(noDrop);
    expect(drone(withLeft(1, 1), 1).pendingMineIds).toEqual(['mine-3']);
  });

  it('Overstock Supplies: from stack 1 on into stack 2 without a Mine between; Mine 3 only when stack 2 runs out', () => {
    const buy = (s0: GameState): GameState => {
      const s: GameState = {
        ...s0, phase: 'actions', drawnStackIndex: null, pendingFactoryOps: [], cardDeck: ['overstockSupplies', ...s0.cardDeck],
        players: s0.players.map(p => ({ ...p, inventory: { ...p.inventory, sphere: 2 } })),
      };
      return ok(s, legalActions(s, active(s)).find(a => a.type === 'BUY_CARD')!);
    };
    const s = buy(withLeft(1, 24));
    expect(s.overstockPieces.map(p => p.id.slice(0, 2))).toEqual(['s0', 's1', 's1']);
    expect(s).toMatchObject(noDrop);
    const t = buy(withLeft(1, 1));
    expect(t.overstockPieces.map(p => p.id.slice(0, 2))).toEqual(['s0', 's1', 's2']);
    expect(t.pendingMineIds).toEqual(['mine-3']);
  });
});

describe('whole games', () => {
  it('a Mine only ever drops when the stack before it has just run out, and every game ends', () => {
    let drops = 0;
    for (let seed = 1; seed <= 12; seed++) {
      let s = createGame(seed, (2 + (seed % 3)) as PlayerCount);
      let dice = diceStream(seed);
      for (let n = 0; n < 12_000 && !s.gameOver; n++) {
        const who = (playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId ?? active(s)) as 0;
        let a: Action;
        if (s.phase === 'roll' && s.pendingFactoryOps.length === 0) {
          const rolls: number[] = [];
          for (let i = 0; i < s.mineCount; i++) { const [v, next] = nextIntBelow(dice, 6); dice = next; rolls.push(v + 1); }
          a = { type: 'ROLL_DICE', rolls };
        } else a = randomBot(s, who);
        const t = ok(s, a);
        for (const id of t.pendingMineIds.filter(x => s.unplacedMines.some(m => m.id === x))) {
          const i = id === 'mine-2' ? 0 : 1;
          expect(s.stacks[i]!.pieces.length).toBeGreaterThan(0);
          expect(t.stacks[i]!.pieces.length).toBe(0);
          drops++;
        }
        s = t;
      }
      expect(s.gameOver, `seed ${seed}`).toBe(true);
    }
    expect(drops).toBeGreaterThan(5);
  }, 120_000);
});
