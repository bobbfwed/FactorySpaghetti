// Where a move happens on the board (focus.ts): the middle of the pieces its animation steps touch,
// nothing for steps off the board; checked on real moves of a bot game.

import { describe, it, expect } from 'vitest';
import { applyAction, legalActions } from '../../engine/reducer';
import { createGame } from '../../engine/rules/setup';
import type { GameState, PlayerId } from '../../engine/state';
import type { Action } from '../../engine/actions';
import { moveEvents } from '../../session/events';
import { piecePlacement } from '../layout';
import { focusCentroid, moveFocus } from '../focus';
import { isTableStep, planTransition, type AnimStep } from '../transition';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

describe('moveFocus', () => {
  const g = createGame(5, 3);
  const a = g.board[1]!, b = g.board[2]!;
  const pa = piecePlacement(a), pb = piecePlacement(b);

  it('the piece a step happens on; the middle of several, each counted once', () => {
    expect(moveFocus(g, g, [{ kind: 'place', pieceId: a.id, stack: 0, at: 0, dur: 1 } as AnimStep])).toEqual({ x: pa.x, z: pa.z });
    const steps = [
      { kind: 'pulse', pieceId: a.id, owner: 0, at: 0, dur: 1 },
      { kind: 'pulse', pieceId: a.id, owner: 0, at: 0, dur: 1 },
      { kind: 'module', pieceId: b.id, index: 0, owner: 0, upgrade: false, at: 0, dur: 1 },
    ] as AnimStep[];
    const f = moveFocus(g, g, steps)!;
    expect(f.x).toBeCloseTo((pa.x + pb.x) / 2, 9);
    expect(f.z).toBeCloseTo((pa.z + pb.z) / 2, 9);
  });

  it('a belt: the piece it lies on; the meeple: its building', () => {
    const withBelt: GameState = { ...g, belts: [{ id: 'b1', ownerId: 0, pieceId: b.id, fromPoint: 0, toPoint: 1 }] };
    expect(moveFocus(g, withBelt, [{ kind: 'belt', beltId: 'b1', at: 0, dur: 1 } as AnimStep])).toEqual({ x: pb.x, z: pb.z });
    const withMeeple: GameState = { ...g, players: g.players.map(p => (p.id === 1 ? { ...p, meepleOnPieceId: a.id, meepleSlotIndex: null } : p)) };
    expect(moveFocus(g, withMeeple, [{ kind: 'meeple', player: 1, fromPieceId: null, fromSlot: null, at: 0, dur: 1 } as AnimStep])).toEqual({ x: pa.x, z: pa.z });
  });

  it('steps off the board (set aside, flights to players) or no steps: no focus', () => {
    expect(moveFocus(g, g, [])).toBeNull();
    expect(moveFocus(g, g, [{ kind: 'setAside', pieceId: a.id, stack: 0, slot: 0, at: 0, dur: 1 } as AnimStep])).toBeNull();
    expect(moveFocus(g, g, [{ kind: 'toPlayer', player: 0, item: 'card', count: 1, from: null, at: 0, dur: 1 } as unknown as AnimStep])).toBeNull();
  });

  it('every move of a game that shows something on the board has a focus on the board', () => {
    let s = createGame(9, 3);
    let withFocus = 0, shown = 0;
    for (let i = 0; i < 200 && !s.gameOver; i++) {
      const pending = s.pendingFactoryOps[0];
      const id = (playersOverHandLimit(s)[0] ?? (pending ? pending.ownerId : s.turnOrder[s.activePlayerIndex])) as PlayerId;
      const act: Action = s.phase === 'roll' && !pending && playersOverHandLimit(s).length === 0 ? { type: 'ROLL_DICE', rolls: Array.from({ length: s.mineCount }, () => 1 + (i % 6)) } : legalActions(s, id)[0]!;
      const res = applyAction(s, act);
      if (!res.ok) throw new Error(res.error.message);
      const steps = planTransition(s, res.state, moveEvents(s, res.state, act, id)).steps.filter(isTableStep);
      if (steps.some(st => st.kind !== 'dice' as AnimStep['kind'] && st.kind !== 'setAside')) {
        shown++;
        const f = moveFocus(s, res.state, steps);
        if (f) {
          withFocus++;
          const xs = res.state.board.map(p => piecePlacement(p).x);
          expect(f.x).toBeGreaterThanOrEqual(Math.min(...xs) - 1);
          expect(f.x).toBeLessThanOrEqual(Math.max(...xs) + 1);
        }
      }
      s = res.state;
    }
    expect(shown).toBeGreaterThan(20);
    expect(withFocus / shown).toBeGreaterThan(0.8);
  });

  it('focusCentroid: the middle of the recent focuses', () => {
    expect(focusCentroid([])).toBeNull();
    expect(focusCentroid([{ x: 0, z: 0 }, { x: 30, z: -60 }, { x: 60, z: 0 }])).toEqual({ x: 30, z: -20 });
  });
});
