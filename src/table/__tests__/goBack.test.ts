// Going back to the actions (UNDO_END_ACTIONS, RULES_CHANGES.md #59) on the table: the material
// that moved on Done with actions travels back the way it came (along the belt, across the touching
// edge, back into the Mine), and at every moment each material is drawn exactly once: in the input
// it leaves until it sets off, along the way, then in the output it came from.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Action } from '../../engine/actions';
import { applyAction } from '../../engine/reducer';
import { createGame } from '../../engine/rules/setup';
import { makeBuffers } from '../../engine/rules/pieces';
import type { Belt, BoardPiece, GameState, Material, PieceType } from '../../engine/state';
import { moveEvents } from '../../session/events';
import { Animator } from '../animator';
import { boardBounds, bufferSlotWorld, sideLayout } from '../layout';
import { planTransition, type AnimStep, type TransitionPlan } from '../transition';

function piece(id: string, type: PieceType, q: number, r: number, owned: boolean, out: Material | null = null): BoardPiece {
  const b = makeBuffers(type);
  return {
    id, type, coord: { q, r }, rotation: 0, claims: owned ? [{ ownerId: 0, controlModule: 5 }] : [],
    input: b.input, output: b.output && out ? { ...b.output, slots: [out] } : b.output,
  };
}

// Geometry as engine/__tests__/teleporterFlow.test.ts: Mine 1 at (0,0) (lean hex (1,0)); blank A
// at (2,0), belt 0→7 from an ore exit to a building at (3,0); Plate Factory F at (3,0), its output
// touching the input of a building at (4,0); blank C at (4,0), belt 0→7 from F's output to (5,0).
const MINE = piece('mine-1', 'mine', 0, 0, false);
const beltA: Belt = { id: 'bA', ownerId: 0, pieceId: 'A', fromPoint: 0, toPoint: 7 };
const beltC: Belt = { id: 'bC', ownerId: 0, pieceId: 'C', fromPoint: 0, toPoint: 7 };

function staged(board: BoardPiece[], belts: Belt[]): GameState {
  const g = createGame(1, 2);
  return { ...g, board: [MINE, ...board], belts, turnOrder: [0, 1], activePlayerIndex: 0, phase: 'actions', pendingFactoryOps: [] };
}

function ok(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
  return r.state;
}

/** Done with actions, then back: the meeple step (prev), the restored actions step (next) and the plan. */
function goBack(start: GameState): { prev: GameState; next: GameState; plan: TransitionPlan } {
  const prev = ok(start, { type: 'END_ACTIONS' });
  const action: Action = { type: 'UNDO_END_ACTIONS' };
  const next = ok(prev, action);
  return { prev, next, plan: planTransition(prev, next, moveEvents(prev, next, action, 0)) };
}

const flows = (p: TransitionPlan): Extract<AnimStep, { kind: 'flow' }>[] => p.steps.filter((s): s is Extract<AnimStep, { kind: 'flow' }> => s.kind === 'flow');

/** How many of `m` the table draws at time t: in buffer slots of the shown state (not hidden) plus in flight. */
function drawn(a: Animator, shown: GameState, m: Material, t: number): number {
  a.update(t);
  let n = a.extras().filter(e => e.material === m).length;
  for (const p of shown.board) {
    for (const buf of ['input', 'output'] as const) {
      p[buf]?.slots.forEach((x, i) => { if (x === m && a.slot(p.id, buf, i) !== 0) n++; });
    }
  }
  return n;
}

/** Plays the plan on the animator and checks the count of `m` drawn at every 10 ms. */
function countsOver(prev: GameState, next: GameState, plan: TransitionPlan, m: Material): number[] {
  const a = new Animator(new THREE.Group(), () => new THREE.Color());
  a.start(prev, next, plan.steps, 1, 0, sideLayout(boardBounds(next.board), next.mineCount));
  const out: number[] = [];
  for (let t = 0; t <= plan.baseMs + 40; t += 10) out.push(drawn(a, next, m, t));
  a.dispose();
  return out;
}

describe('going back: material travels back the way it came', () => {
  it('along a belt, into the output it came from, drawn exactly once all the way', () => {
    const { prev, next, plan } = goBack(staged([piece('F', 'plateFact', 3, 0, true, 'plate'), piece('C', 'blank', 4, 0, false), piece('G', 'sphereFact', 5, 0, true)], [beltC]));
    const [f] = flows(plan);
    expect(flows(plan)).toHaveLength(1);
    expect(f).toMatchObject({ material: 'plate', toPieceId: 'F', toBuffer: 'output', fromPieceId: 'G' });
    expect(f!.path.length).toBeGreaterThan(5); // along the belt, not straight across
    const g = prev.board.find(p => p.id === 'G')!;
    const slot = g.input!.slots.indexOf('plate');
    expect(f!.path[0]).toEqual(bufferSlotWorld(g, 'input', slot));
    expect(f!.path.at(-1)).toEqual(bufferSlotWorld(next.board.find(p => p.id === 'F')!, 'output', 0));
    expect(plan.steps.filter(s => s.kind === 'appear' || s.kind === 'consume')).toEqual([]);
    expect(new Set(countsOver(prev, next, plan, 'plate'))).toEqual(new Set([1]));
  });

  it('across the touching edge between two buildings', () => {
    const { prev, next, plan } = goBack(staged([piece('F', 'plateFact', 3, 0, true, 'plate'), piece('G', 'sphereFact', 4, 0, true)], []));
    expect(flows(plan).map(f => [f.material, f.toPieceId, f.toBuffer])).toEqual([['plate', 'F', 'output']]);
    expect(new Set(countsOver(prev, next, plan, 'plate'))).toEqual(new Set([1]));
  });

  it('Ore goes back along the belt into the Mine: drawn once until it is gone', () => {
    const { prev, next, plan } = goBack(staged([piece('A', 'blank', 2, 0, false), piece('F', 'plateFact', 3, 0, true)], [beltA]));
    const [f] = flows(plan);
    expect(f).toMatchObject({ material: 'ore', toPieceId: 'mine-1', toBuffer: null, fromPieceId: 'F' });
    const counts = countsOver(prev, next, plan, 'ore');
    expect(counts.every(n => n <= 1)).toBe(true);
    expect(counts[0]).toBe(1); // still in the input before it sets off
    expect(counts.at(-1)).toBe(0); // gone into the Mine
  });

  it('with the animation off it is simply back in place', () => {
    const { prev, next, plan } = goBack(staged([piece('F', 'plateFact', 3, 0, true, 'plate'), piece('G', 'sphereFact', 4, 0, true)], []));
    const a = new Animator(new THREE.Group(), () => new THREE.Color());
    a.start(prev, next, plan.steps, 0, 0, sideLayout(boardBounds(next.board), next.mineCount));
    expect(a.active).toBe(false);
    expect(drawn(a, next, 'plate', 0)).toBe(1);
    a.dispose();
  });

  it('Done with actions itself still plays forward as before (nothing travels back)', () => {
    const start = staged([piece('F', 'plateFact', 3, 0, true, 'plate'), piece('C', 'blank', 4, 0, false), piece('G', 'sphereFact', 5, 0, true)], [beltC]);
    const after = ok(start, { type: 'END_ACTIONS' });
    const plan = planTransition(start, after, []);
    expect(flows(plan).map(f => [f.toPieceId, f.toBuffer])).toEqual([['G', undefined]]);
  });

  it('material that sets off only after the dice stays in the output until then: drawn exactly once at every moment', () => {
    // The engine moves what waits in an output on with the next roll; the table shows it after the dice.
    const start = { ...staged([piece('F', 'plateFact', 3, 0, true, 'plate'), piece('C', 'blank', 4, 0, false), piece('G', 'sphereFact', 5, 0, true)], [beltC]), phase: 'roll' as const };
    const roll: Action = { type: 'ROLL_DICE', rolls: Array.from({ length: start.mineCount }, () => 6) };
    const after = ok(start, roll);
    const plan = planTransition(start, after, moveEvents(start, after, roll, 0));
    const plate = flows(plan).find(f => f.material === 'plate')!;
    expect(plate).toMatchObject({ fromPieceId: 'F', toPieceId: 'G' });
    expect(plate.at).toBeGreaterThan(500);
    expect(new Set(countsOver(start, after, plan, 'plate'))).toEqual(new Set([1]));
  });
});
