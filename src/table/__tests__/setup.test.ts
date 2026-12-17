// The setup of the board on the table (setup.ts): the picture before the setup, the plan of its
// animation, where the set-aside pile stands, and the animator playing that plan.

import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { applyAction, legalActions } from '../../engine/reducer';
import { createGame } from '../../engine/rules/setup';
import { PLAYER_COUNTS } from '../../engine/config';
import type { GameState, PlayerId } from '../../engine/state';
import { Animator } from '../animator';
import {
  APOTHEM, CARD, DIE_SIZE, HEX_RADIUS, asideCandidates, asideClear, asidePileAt, axialToWorld, boardBounds, piecePlacement, pieceCells, sideLayout,
  tableBounds, type XZ,
} from '../layout';
import { sideAnchor } from '../framing';
import { SETUP_TIMES, beforeSetup, isSetupPhase, planSetup, startingPieceCount, startingPieces } from '../setup';
import type { AnimStep } from '../transition';

const COUNTS = PLAYER_COUNTS;
const SEEDS = [1, 7, 42, 1234, 99991];

/** Make the first `n` setup claims with the first legal claim each time. */
function claimed(g: GameState, n: number): GameState {
  let s = g;
  for (let i = 0; i < n; i++) {
    const id = s.turnOrder[s.activePlayerIndex] as PlayerId;
    const a = legalActions(s, id).find(x => x.type === 'SETUP_CLAIM');
    if (!a) throw new Error('no setup claim');
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(r.error.message);
    s = r.state;
  }
  return s;
}

const ofKind = <K extends AnimStep['kind']>(steps: readonly AnimStep[], k: K): Extract<AnimStep, { kind: K }>[] =>
  steps.filter(s => s.kind === k) as Extract<AnimStep, { kind: K }>[];

describe('the table before the setup', () => {
  for (const n of COUNTS) {
    it(`${n} players: only Mine 1 on the board, the starting pieces back on top of stack 1, no claims`, () => {
      for (const seed of SEEDS) {
        const g = createGame(seed, n);
        const b = beforeSetup(g)!;
        expect(b).not.toBeNull();
        expect(b.board.map(p => p.id)).toEqual(['mine-1']);
        expect(b.board[0]!.claims).toEqual([]);
        const k = startingPieceCount(n);
        expect(k).toBe(4 * n);
        expect(b.stacks[0].pieces.length).toBe(g.stacks[0].pieces.length + k);
        expect(b.stacks[1]).toBe(g.stacks[1]);
        expect(b.stacks[2]).toBe(g.stacks[2]);
        // The last piece placed is on top, the first placed lowest of them.
        expect(b.stacks[0].pieces.slice(0, k).map(p => p.id)).toEqual(g.board.slice(1).map(p => p.id).reverse());
        expect(b.stacks[0].pieces.slice(0, k).map(p => p.type)).toEqual(g.board.slice(1).map(p => p.type).reverse());
        const ids = [...b.board, ...b.stacks.flatMap(s => s.pieces)].map(p => p.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(isSetupPhase(b)).toBe(true);
      }
    });
  }

  it('claims already made: their Control Modules go back to the players', () => {
    const g = claimed(createGame(5, 3), 4);
    expect(g.board.some(p => p.claims.length > 0)).toBe(true);
    const b = beforeSetup(g)!;
    expect(b.board).toHaveLength(1);
    for (const p of b.players) expect(p.controlModules).toEqual(createGame(5, 3).players[p.id]!.controlModules);
  });

  it('no setup to show past the setup claims, or with another board', () => {
    const g = createGame(3, 2);
    const done = claimed(g, 4);
    expect(done.phase).not.toMatch(/^setup/);
    expect(beforeSetup(done)).toBeNull();
    expect(planSetup(done)).toBeNull();
    expect(beforeSetup({ ...g, board: g.board.slice(0, 5) })).toBeNull();
    expect(startingPieces({ ...g, board: [g.board[1]!, g.board[0]!, ...g.board.slice(2)] })).toBeNull();
  });
});

describe('the plan of the setup', () => {
  for (const n of COUNTS) {
    it(`${n} players: every piece once to the pile and once to its space, in board order, within the times`, () => {
      for (const seed of SEEDS) {
        const g = createGame(seed, n);
        const plan = planSetup(g)!;
        const k = 4 * n;
        const lifts = ofKind(plan.steps, 'setAside');
        const places = ofKind(plan.steps, 'place');
        expect(lifts).toHaveLength(k);
        expect(places).toHaveLength(k);
        const start = g.board.slice(1).map(p => p.id);
        for (const id of start) {
          expect(lifts.filter(s => s.pieceId === id)).toHaveLength(1);
          expect(places.filter(s => s.pieceId === id)).toHaveLength(1);
        }
        // Placed in the order the rule placed them (board order), one after another.
        expect([...places].sort((a, b) => a.at - b.at).map(s => s.pieceId)).toEqual(start);
        // Lifted off the top of stack 1 in the order they lie there (the last placed first).
        expect([...lifts].sort((a, b) => a.at - b.at).map(s => s.pieceId)).toEqual(beforeSetup(g)!.stacks[0].pieces.slice(0, k).map(p => p.id));
        // The pile's top piece always goes next.
        const onPile = new Set(lifts.map(s => s.slot));
        for (const s of [...places].sort((a, b) => a.at - b.at)) {
          expect(s.aside).toBe(Math.max(...onPile));
          expect(lifts.find(l => l.pieceId === s.pieceId)!.slot).toBe(s.aside);
          onPile.delete(s.aside!);
        }
        // Phase 1 is quick, the pile is complete (and rests) before the first piece goes.
        const liftEnd = Math.max(...lifts.map(s => s.at + s.dur));
        // (20 and 24 pieces at 5 and 6 players take longer to lift.)
        expect(liftEnd).toBeLessThanOrEqual(n === 2 ? 1500 : n <= 4 ? 2500 : 3300);
        const gaps = lifts.slice(1).map((s, i) => s.at - lifts[i]!.at);
        for (const d of gaps) { expect(d).toBeGreaterThanOrEqual(100); expect(d).toBeLessThanOrEqual(150); }
        const firstPlace = Math.min(...places.map(s => s.at));
        expect(firstPlace - liftEnd).toBeGreaterThanOrEqual(250);
        expect(firstPlace - liftEnd).toBeLessThanOrEqual(400);
        const placeGaps = [...places].sort((a, b) => a.at - b.at).map(s => s.at).slice(1).map((t, i, arr) => t - (i === 0 ? firstPlace : arr[i - 1]!));
        // 5 and 6 players place faster, so the whole setup stays close to the 4-player one.
        for (const d of placeGaps) { expect(d).toBeGreaterThanOrEqual(n <= 4 ? 300 : 180); expect(d).toBeLessThanOrEqual(n <= 4 ? 400 : 260); }
        for (const s of places) expect(s.dur).toBeGreaterThan(SETUP_TIMES.placeGap[n]!); // a small overlap
        // Total at Normal speed.
        if (n === 2) { expect(plan.baseMs).toBeGreaterThanOrEqual(4000); expect(plan.baseMs).toBeLessThanOrEqual(5500); }
        expect(plan.baseMs).toBeLessThanOrEqual(n <= 4 ? 8000 : 8600);
        if (n >= 5) expect(plan.baseMs - planSetup(createGame(seed, 4))!.baseMs).toBeLessThanOrEqual(1000);
        expect(plan.baseMs).toBe(Math.max(...plan.steps.map(s => s.at + s.dur)));
        expect(plan.roll).toBeNull();
        expect(ofKind(plan.steps, 'module')).toHaveLength(0);
      }
    });
  }

  it('claims already made drop in after the pieces, Plate Factories in turn order, then Power Plants in reverse', () => {
    const g = claimed(createGame(11, 3), 5);
    const plan = planSetup(g)!;
    const mods = ofKind(plan.steps, 'module').sort((a, b) => a.at - b.at);
    expect(mods).toHaveLength(5);
    const lastPlace = Math.max(...ofKind(plan.steps, 'place').map(s => s.at + s.dur));
    for (const m of mods) expect(m.at).toBeGreaterThanOrEqual(lastPlace - 100);
    const moduleOf = (m: (typeof mods)[number]): number => g.board.find(p => p.id === m.pieceId)!.claims[m.index]!.controlModule;
    expect(mods.map(moduleOf)).toEqual([3, 3, 3, 2, 2]);
    expect(mods.slice(0, 3).map(m => m.owner)).toEqual([...g.turnOrder]);
    expect(mods.slice(3).map(m => m.owner)).toEqual([...g.turnOrder].reverse().slice(0, 2));
  });
});

/** Hexes overlap (both pointy-top, radius HEX_RADIUS) when their centres are closer than two apothems. */
const hexClear = (a: XZ, b: XZ): boolean => Math.hypot(a.x - b.x, a.z - b.z) >= 2 * APOTHEM - 0.01;
/** A hex at `a` against a card or die (axis-aligned box of half sizes hw, hd) at `b`. */
const boxClear = (a: XZ, b: XZ, hw: number, hd: number): boolean => Math.abs(a.x - b.x) >= HEX_RADIUS + hw || Math.abs(a.z - b.z) >= HEX_RADIUS + hd;

describe('the set-aside pile', () => {
  for (const n of COUNTS) {
    for (const portrait of [false, true]) {
      it(`${n} players, ${portrait ? 'portrait' : 'landscape'}: clear of the starting spaces, the stacks, the cards and the dice, inside the framed table`, () => {
        for (const seed of SEEDS) {
          const g = createGame(seed, n);
          const board = boardBounds(g.board);
          const side = sideLayout(sideAnchor(null, board), g.mineCount, portrait, n);
          const pile = asidePileAt(side, board);
          for (const p of g.board) for (const c of pieceCells(p)) expect(hexClear(pile, axialToWorld(c))).toBe(true);
          // Stacks 2 and 3 carry their Mines (two hexes long, centred on the stack).
          for (const s of side.stacks) {
            expect(hexClear(pile, s)).toBe(true);
            expect(hexClear(pile, { x: s.x - APOTHEM, z: s.z })).toBe(true);
            expect(hexClear(pile, { x: s.x + APOTHEM, z: s.z })).toBe(true);
          }
          expect(boxClear(pile, side.deck, CARD.w / 2, CARD.d / 2)).toBe(true);
          expect(boxClear(pile, side.discard, CARD.w / 2, CARD.d / 2)).toBe(true);
          for (const d of side.dice) expect(boxClear(pile, d, DIE_SIZE, DIE_SIZE)).toBe(true);
          const t = tableBounds(g, portrait, sideAnchor(null, board));
          expect(pile.x - HEX_RADIUS).toBeGreaterThanOrEqual(t.minX);
          expect(pile.x + HEX_RADIUS).toBeLessThanOrEqual(t.maxX);
          expect(pile.z - HEX_RADIUS).toBeGreaterThanOrEqual(t.minZ);
          expect(pile.z + HEX_RADIUS).toBeLessThanOrEqual(t.maxZ);
          // Between the stacks and the board.
          expect(pile.z).toBeLessThan(board.minZ);
          expect(pile.z).toBeGreaterThan(side.stacks[0].z);
        }
      });
    }
  }
});

describe('other spots for the set-aside pile (when the first is out of view)', () => {
  for (const n of COUNTS) {
    for (const portrait of [false, true]) {
      it(`${n} players, ${portrait ? 'portrait' : 'landscape'}: the first is asidePileAt, the rest free spaces next to the board, all clear`, () => {
        for (const seed of SEEDS) {
          const g = createGame(seed, n);
          const board = boardBounds(g.board);
          const side = sideLayout(sideAnchor(null, board), g.mineCount, portrait, n);
          const spots = asideCandidates(side, g.board);
          expect(spots[0]).toEqual(asidePileAt(side, board));
          expect(spots.length).toBeGreaterThan(4);
          const cells = g.board.flatMap(p => pieceCells(p)).map(axialToWorld);
          for (const p of spots) {
            expect(asideClear(side, p)).toBe(true);
            for (const c of cells) expect(hexClear(p, c)).toBe(true);
          }
          for (const p of spots.slice(1)) {
            // Right next to the board: touching at least one of its spaces.
            expect(cells.some(c => Math.abs(Math.hypot(p.x - c.x, p.z - c.z) - 2 * APOTHEM) < 0.01)).toBe(true);
          }
        }
      });
    }
  }
});

describe('the animator playing the setup', () => {
  const animator = (): Animator => new Animator(new THREE.Group(), () => new THREE.Color());
  const g = createGame(7, 4);
  const before = beforeSetup(g)!;
  const plan = planSetup(g)!;
  const side = sideLayout(sideAnchor(null, boardBounds(g.board)), 1, false, 4);
  const start = g.board.slice(1);
  const lifts = ofKind(plan.steps, 'setAside');
  const places = ofKind(plan.steps, 'place');

  it('at the start: only Mine 1 shows, every starting piece is still in stack 1', () => {
    const a = animator();
    a.start(before, g, plan.steps, 1, 0, side);
    expect(a.active).toBe(true);
    expect(a.piece('mine-1')).toBeNull();
    for (const p of start) expect(a.piece(p.id)).toBe('hide');
    expect(a.stackExtra(0)).toBe(16);
    expect(a.stackExtra(1)).toBe(0);
  });

  it('the pile forms, then the pieces leave it from the top, each turning to its rotation', () => {
    const a = animator();
    a.start(before, g, plan.steps, 1, 0, side);
    const pile = asidePileAt(side, boardBounds(g.board));
    // Early in the first lift (before the second starts): rising off stack 1, still (partly) face down.
    const l0 = lifts[0]!;
    a.update(l0.at + 90);
    const mid = a.piece(l0.pieceId);
    expect(mid).not.toBe('hide');
    expect(typeof mid === 'object' && mid && (mid.roll ?? 0) > 0).toBe(true);
    expect(a.stackExtra(0)).toBe(15);
    // The pile is complete: every piece lies on it, face up, stacked by slot.
    const rest = Math.max(...lifts.map(s => s.at + s.dur)) + 50;
    a.update(rest);
    expect(a.stackExtra(0)).toBe(0);
    for (const s of lifts) {
      const pose = a.piece(s.pieceId);
      if (!pose || pose === 'hide') throw new Error('not on the pile');
      expect(Math.hypot(pose.x - pile.x, pose.z - pile.z)).toBeLessThan(3);
      expect(pose.y).toBeCloseTo(s.slot * 3, 5);
      expect(pose.roll ?? 0).toBe(0);
    }
    // Just before each piece lands it is where the state has it; after, it is drawn as the state says.
    for (const s of places) {
      const piece = g.board.find(p => p.id === s.pieceId)!;
      const to = piecePlacement(piece);
      a.update(s.at + s.dur - 0.5);
      const pose = a.piece(s.pieceId);
      if (!pose || pose === 'hide') throw new Error('not travelling');
      expect(Math.hypot(pose.x - to.x, pose.z - to.z)).toBeLessThan(1);
      expect(Math.abs(Math.atan2(Math.sin(pose.yaw - to.yaw), Math.cos(pose.yaw - to.yaw)))).toBeLessThan(0.01);
      a.update(s.at + s.dur + 0.5);
      expect(a.piece(s.pieceId)).toBeNull();
    }
  });

  it('at the end of the plan everything is drawn as the starting position says (as after a snap)', () => {
    const a = animator();
    a.start(before, g, plan.steps, 1, 0, side);
    expect(a.update(plan.baseMs + 1)).toBe(false);
    expect(a.active).toBe(false);
    for (const p of g.board) expect(a.piece(p.id)).toBeNull();
    expect(a.stackExtra(0)).toBe(0);
  });

  it('held: the first moment stays, however much time passes, until started again', () => {
    const a = animator();
    a.start(before, g, plan.steps, 1, 0, side, undefined, { hold: true });
    expect(a.still).toBe(true);
    expect(a.update(60_000)).toBe(true);
    for (const p of start) expect(a.piece(p.id)).toBe('hide');
    expect(a.stackExtra(0)).toBe(16);
    a.start(before, g, plan.steps, 1, 60_000, side);
    expect(a.still).toBe(false);
    a.update(60_000 + plan.baseMs + 1);
    expect(a.active).toBe(false);
  });

  it('Fast speed halves the times', () => {
    const a = animator();
    a.start(before, g, plan.steps, 0.5, 0, side);
    expect(a.update(plan.baseMs * 0.5 + 1)).toBe(false);
  });
});
