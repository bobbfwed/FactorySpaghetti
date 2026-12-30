// "Taking a Bonus Tesseract": on a small board of its own each, the engine gives Blue the Bonus
// Tesseract after the last move, and not before; only the ones of the game's kind are shown.

import { describe, expect, it } from 'vitest';
import { MINE_UPGRADE_REWARDS } from '../../../engine/rules/mineRewards';
import { onUpgradePoint } from '../../../engine/rules/roundEndUpgrades';
import { BONUS_KINDS, BONUS_THRESHOLDS, PLAYER_COUNTS, bonusInPlay } from '../../../engine/config';
import { applyAction } from '../../../engine/reducer';
import { longestBeltChain } from '../../../engine/rules/beltWeaver';
import { minePlacementError } from '../../../engine/rules/buildings';
import { isAdjacentToBoard, isCoordsOccupied } from '../../../engine/rules/pieces';
import type { GameState } from '../../../engine/state';
import { startState, type StepRun } from '../../guide/figures/play';
import {
  DIE_FACES, INVESTOR_MINES, LATER_MINES, WEAVE_BEFORE, WEAVE_BELTS, bonusHowCaption, empireBoard, investorBoard, weaverBoard,
} from '../bonusBoards';
import { shown } from '../pauses';
import { buildIntro } from '../build';
import { INTRO } from '../content';
import { introGroup } from '../winning';

const page = (n: number): { caption: string; steps: readonly StepRun[] } => {
  const b = buildIntro(INTRO, introGroup(n));
  const st = b.steps.find(s => s.sceneId === 'bonus-how')!;
  if (st.picture.kind !== 'board') throw new Error('not a board step');
  return { caption: st.caption, steps: b.boards[st.picture.board]!.timeline.steps.slice(st.picture.first, st.picture.last + 1) };
};
const held = (s: GameState): string[] => BONUS_KINDS.filter(k => s.players[0]!.bonusTesseracts[k]);

describe('taking each Bonus Tesseract', () => {
  it('for every number of players: exactly the ones in play, each on its own board, each won by its last move', () => {
    for (const n of PLAYER_COUNTS) {
      const { steps } = page(n);
      const boards: StepRun[][] = [];
      for (const s of steps) if (s.jumped) boards.push([s]); else boards[boards.length - 1]!.push(s);
      const kinds = BONUS_KINDS.filter(k => bonusInPlay(n, k));
      expect(boards).toHaveLength(kinds.length);
      boards.forEach((part, i) => {
        for (const s of part.slice(0, -1)) expect(held(s.after)).toEqual([]);
        const last = part[part.length - 1]!;
        expect(last.moves).toHaveLength(1);
        expect(applyAction(last.moves[0]!.before, last.moves[0]!.action).ok).toBe(true);
        expect(held(last.after)).toEqual([kinds[i]]);
      });
    }
  });

  it('the numbers come from the rules: 10 on the Control Module, 8 belts in one chain, 6 buildings', () => {
    const steps = page(2).steps;
    const [investor, weaver, empire] = [steps.findIndex(s => held(s.after)[0] === 'investor'), steps.findIndex(s => held(s.after)[0] === 'beltWeaver'), steps.length - 1].map(i => steps[i]!.after);
    expect(investor!.board.flatMap(p => p.claims.map(c => c.controlModule))).toEqual([BONUS_THRESHOLDS.investor]);
    expect(longestBeltChain(weaver!, 0)).toBe(BONUS_THRESHOLDS.beltWeaver);
    expect(weaver!.belts).toHaveLength(BONUS_THRESHOLDS.beltWeaver);
    expect(empire!.board.filter(p => p.claims.length > 0)).toHaveLength(BONUS_THRESHOLDS.factoryEmpire);
    // Every Control Module once: a player has one of each.
    const used = empire!.board.flatMap(p => p.claims.map(c => c.controlModule));
    expect(new Set(used).size).toBe(used.length);
  });

  it('the count of belts goes on through the building: 4 into the Plate Factory, 8 at the Sphere Factory, each numbered as it is laid', () => {
    const steps = page(2).steps;
    const last = steps.findIndex(s => held(s.after)[0] === 'beltWeaver');
    const laying = steps.slice(last - WEAVE_BELTS.length + 1, last + 1);
    laying.forEach((s, i) => {
      expect(s.after.belts).toHaveLength(i + 1);
      // Every number so far is on the picture, each on its own belt.
      expect(s.marks.map(m => m.mark)).toEqual(Array.from({ length: i + 1 }, (_, k) => String(k + 1)));
      expect(s.marks.map(m => (m.at as { piece: string }).piece)).toEqual(WEAVE_BELTS.slice(0, i + 1).map(b => b.piece));
      expect(s.after.belts.some(b => b.pieceId === WEAVE_BELTS[i]!.piece)).toBe(true);
    });
    // By the rules' own count: the first run ends in the Plate Factory, the second goes on from its output.
    expect(longestBeltChain(laying[WEAVE_BEFORE - 1]!.after, 0)).toBe(WEAVE_BEFORE);
    expect(longestBeltChain(laying[WEAVE_BELTS.length - 2]!.after, 0)).toBe(WEAVE_BEFORE);
    expect(longestBeltChain(laying[WEAVE_BELTS.length - 1]!.after, 0)).toBe(BONUS_THRESHOLDS.beltWeaver);
    const without: GameState = { ...steps[last]!.after, board: steps[last]!.after.board.map(p => (p.id === 'wpf' ? { ...p, claims: [] } : p)) };
    expect(longestBeltChain(without, 0)).toBeLessThan(BONUS_THRESHOLDS.beltWeaver);
    // The next board starts without the numbers.
    expect(steps[last + 1]!.marks).toEqual([]);
  });

  it('the 10 can be rolled with the Mines shown, and the second Mine could have been placed there', () => {
    expect(INVESTOR_MINES * DIE_FACES).toBeGreaterThanOrEqual(BONUS_THRESHOLDS.investor);
    expect((INVESTOR_MINES - 1) * DIE_FACES).toBeLessThan(BONUS_THRESHOLDS.investor);
    const s0 = startState(investorBoard('few'));
    expect(s0.mineCount).toBe(INVESTOR_MINES);
    // The upgrades are what a round end gives there: one per Mine; the last claim of Factory Empire is made from the upgrade point.
    expect(s0.players[0]!.freeUpgradesRemaining).toBe(s0.mineCount);
    const e0 = startState(empireBoard('few', 5));
    expect(onUpgradePoint(e0.players[0]!)).toBe(true);
    expect(e0.players[0]!.freeUpgradesRemaining).toBe(e0.mineCount + MINE_UPGRADE_REWARDS[0]!);
    const without: GameState = { ...s0, board: s0.board.filter(p => p.id !== 'mine-2') };
    for (const m of LATER_MINES.slice(0, INVESTOR_MINES - 1)) {
      expect(minePlacementError({ ...without, pendingMineIds: [m.id], phase: 'placePiece' }, { q: m.q, r: m.r }, m.rot ?? 0)).toBeNull();
    }
  });

  it('the pieces stand where the rules allow, and each belt of the chain is one the engine accepts', () => {
    for (const start of [investorBoard('few'), weaverBoard('few', 0), empireBoard('few', 0)]) {
      const [first, ...rest] = startState(start).board;
      let board = [first!];
      const waiting = rest.filter(p => p.type !== 'mine');
      board = [...board, ...rest.filter(p => p.type === 'mine')];
      while (waiting.length) {
        const i = waiting.findIndex(p => isAdjacentToBoard(p.coord, board));
        expect(i).toBeGreaterThanOrEqual(0);
        const [p] = waiting.splice(i, 1);
        expect(isCoordsOccupied(p!.coord, board), p!.id).toBe(false);
        board = [...board, p!];
      }
    }
    let s = startState(weaverBoard('few', 0));
    for (const b of WEAVE_BELTS) {
      const r = applyAction(s, { type: 'PLACE_BELT', pieceId: b.piece, fromPoint: b.a, toPoint: b.b });
      if (!r.ok) throw new Error(`${b.piece}: ${r.error.code}`);
      s = r.state;
    }
    expect(longestBeltChain(s, 0)).toBe(BONUS_THRESHOLDS.beltWeaver);
  });

  it('the captions name the ones in play, and are plain and short', () => {
    expect(shown(bonusHowCaption('few'))).toBe('Raise a Control Module to 10 for The Investor, join 8 belts in one chain for Belt Weaver, and claim 6 buildings for Factory Empire.');
    expect(shown(bonusHowCaption('many'))).not.toContain('Belt Weaver');
    expect(shown(bonusHowCaption('any'))).toContain('for Belt Weaver, not available with 5 or more players, and claim');
    for (const g of ['any', 'few', 'many'] as const) {
      expect(shown(bonusHowCaption(g)).length).toBeLessThanOrEqual(185);
      expect(shown(bonusHowCaption(g))).not.toMatch(/[()→+=]/);
    }
  });
});
