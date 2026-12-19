// The reel behind the start menu (ui/backdrop/reel.ts): legal clips at the right stage, prepared
// in slices, reproducible from their spec, and a varied choice of what to show.

import { beforeAll, describe, expect, it } from 'vitest';
import { applyAction } from '../../../engine/reducer';
import type { GameState } from '../../../engine/state';
import {
  LATE_MOVES_LEFT, STAGES, START_PLAYERS, createSpecPicker, prepareShow, startShow,
  type Show, type ShowMove, type ShowSpec, type ShowStage,
} from '../reel';

const CLIP = 60;

function ready(spec: ShowSpec, budgetMs = 1e9): Show {
  const prep = prepareShow(spec);
  for (let i = 0; i < 100000; i++) {
    const s = prep.step(budgetMs);
    if (s) return s;
  }
  throw new Error('never ready');
}

function take(show: Show, n: number): ShowMove[] {
  const out: ShowMove[] = [];
  for (let i = 0; i < n; i++) {
    const m = show.next();
    if (!m) break;
    out.push(m);
  }
  return out;
}

/** The start of a player's turn: the place-a-piece step, nothing drawn, played or waiting yet. */
function atTurnStart(s: GameState): boolean {
  return !s.gameOver && s.phase === 'placePiece' && (s.drawnStackIndex ?? null) === null && s.pendingFactoryOps.length === 0 &&
    s.beltsPlacedThisTurn.length === 0 && s.cardsPlayedThisTurn === 0;
}

const STAGE_LIST: ShowStage[] = ['early', 'mid', 'late'];
const COUNTS = [2, 3, 4] as const;

describe('show reel', () => {
  // One clip of each of the nine combinations (preparing a clip plays a whole game: keep it to one each).
  const clips: Array<{ spec: ShowSpec; show: Show; moves: ShowMove[] }> = [];
  beforeAll(() => {
    for (const playerCount of COUNTS) {
      for (const stage of STAGE_LIST) {
        const spec: ShowSpec = { seed: 1000 + playerCount * 10 + STAGE_LIST.indexOf(stage), playerCount, stage };
        const show = ready(spec);
        clips.push({ spec, show, moves: take(show, CLIP) });
      }
    }
  }, 60_000);

  it('opens every clip at the start of a player\'s turn, with the right player count and stage', () => {
    expect(clips).toHaveLength(9);
    for (const { spec, show } of clips) {
      const s = show.start;
      expect(s.playerCount).toBe(spec.playerCount);
      expect(atTurnStart(s)).toBe(true);
      const share = show.origin.openAt / show.origin.length;
      if (spec.stage === 'early') {
        expect(s.round).toBeGreaterThanOrEqual(2); // every player has had a whole turn after the setup claims
        expect(share).toBeGreaterThanOrEqual(STAGES.early.from - 0.05);
      }
      if (spec.stage === 'mid') {
        expect(s.mineCount).toBeGreaterThanOrEqual(2);
        expect(share).toBeGreaterThanOrEqual(STAGES.mid.from - 0.05);
      }
      if (spec.stage === 'late') {
        expect(show.origin.length - show.origin.openAt).toBeGreaterThanOrEqual(LATE_MOVES_LEFT);
        expect(share).toBeGreaterThanOrEqual(STAGES.late.from - 0.05);
      }
    }
  });

  it('every move of every clip is one the engine accepts, each following the last', () => {
    for (const { show, moves } of clips) {
      let s = show.start;
      for (const m of moves) {
        expect(m.prev).toBe(s);
        const r = applyAction(m.prev, m.action);
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.state).toEqual(m.next);
        expect(m.turnStart).toBe(atTurnStart(m.next) && m.prev.phase !== 'placePiece');
        expect(Array.isArray(m.events)).toBe(true);
        s = m.next;
      }
    }
  });

  it(`supplies at least ${CLIP} moves, or stops only at the end of the game`, () => {
    for (const { moves } of clips) {
      if (moves.length < CLIP) expect(moves[moves.length - 1]!.next.gameOver).toBe(true);
      // Something happens on the table: pieces and the dice at least.
      expect(moves.some(m => m.events.length > 0)).toBe(true);
    }
  });

  it('reports what a move did as table events (a placed piece, a roll)', () => {
    const all = clips.flatMap(c => c.moves);
    const placed = all.find(m => m.action.type === 'PLACE_PIECE');
    expect(placed?.events.some(e => e.kind === 'piecePlaced')).toBe(true);
    const roll = all.find(m => m.action.type === 'ROLL_DICE');
    expect(roll?.events[0]?.kind).toBe('roll');
  });

  it('prepares in slices and is reproducible from its spec', () => {
    const spec = clips[0]!.spec; // 2 players, early
    const prep = prepareShow(spec);
    expect(prep.step(0)).toBeNull(); // one move of work, not the whole game
    let show: Show | null = null;
    let slices = 1;
    while (!show) { show = prep.step(2); slices++; }
    expect(slices).toBeGreaterThan(2);
    expect(prep.step(0)).toBe(show); // ready stays ready
    expect(show.start).toEqual(clips[0]!.show.start);
    expect(show.origin).toEqual(clips[0]!.show.origin);
    const again = take(show, CLIP);
    expect(again.map(m => m.action)).toEqual(clips[0]!.moves.map(m => m.action));
  });
});

describe('a newly set-up game (the visit\'s first clip)', () => {
  it('opens at once on the first turn of round 1: Mine 1, the starting pieces, the setup claims made', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const t0 = performance.now();
      const show = startShow(seed);
      // Made at once: no game is recorded first (a few ms; generous for a busy machine).
      expect(performance.now() - t0).toBeLessThan(400);
      const s = show.start;
      expect(show.spec.stage).toBe('start');
      expect(START_PLAYERS).toContain(s.playerCount);
      expect(show.spec.playerCount).toBe(s.playerCount);
      expect(s.round).toBe(1);
      expect(atTurnStart(s)).toBe(true);
      expect(s.board.some(p => p.id === 'mine-1')).toBe(true);
      // Every player's starting Plate Factory and Power Plant carry their Control Module.
      for (let p = 0; p < s.playerCount; p++) {
        expect(s.board.filter(b => b.claims.some(c => c.ownerId === p))).toHaveLength(2);
      }
      expect(show.origin.openAt).toBe(2 * s.playerCount);
    }
  });

  it('plays on with legal moves, and is reproducible from its seed', () => {
    const a = startShow(42);
    const b = startShow(42);
    expect(b.start).toEqual(a.start);
    const ma = take(a, CLIP);
    const mb = take(b, CLIP);
    expect(ma).toHaveLength(CLIP);
    expect(mb.map(m => m.action)).toEqual(ma.map(m => m.action));
    let s = a.start;
    for (const m of ma) {
      expect(m.prev).toBe(s);
      const r = applyAction(m.prev, m.action);
      expect(r.ok).toBe(true);
      s = m.next;
    }
    // Another seed, another game.
    expect(startShow(43).start).not.toEqual(a.start);
  });

  it('as a spec, it is ready at the first step', () => {
    const show = startShow(9);
    const prep = prepareShow(show.spec);
    const ready = prep.step(0);
    expect(ready).not.toBeNull();
    expect(ready!.start).toEqual(show.start);
  });
});

describe('spec picker', () => {
  it('deals all nine combinations in nine picks, with fresh seeds', () => {
    const pick = createSpecPicker(7);
    const specs = Array.from({ length: 9 }, () => pick());
    expect(new Set(specs.map(s => `${s.playerCount}-${s.stage}`)).size).toBe(9);
    expect(new Set(specs.map(s => s.seed)).size).toBe(9);
  });

  it('never deals the same combination twice in a row, across refills', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const pick = createSpecPicker(seed);
      let last = '';
      for (let i = 0; i < 9 * 12; i++) {
        const s = pick();
        const k = `${s.playerCount}-${s.stage}`;
        expect(k).not.toBe(last);
        last = k;
      }
    }
  });

  it('is reproducible from its seed', () => {
    const a = createSpecPicker(99);
    const b = createSpecPicker(99);
    for (let i = 0; i < 20; i++) expect(a()).toEqual(b());
  });
});
