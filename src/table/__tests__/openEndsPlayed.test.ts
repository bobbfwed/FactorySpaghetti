// The barriers while real moves are played (openEnds.ts with the game's own planTransition and Animator):
// whatever lands and leaves on the way, an end that is the same before and after a move never changes in
// between, and any other changes once. Random games, and crowded boards where every building is owned.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Action } from '../../engine/actions';
import type { BoardPiece, GameState, PlayerId } from '../../engine/state';
import { applyAction, legalActions } from '../../engine';
import { createRng, nextIntBelow } from '../../engine/rng';
import { playersOverHandLimit } from '../../engine/rules/handLimit';
import { makeBuffers } from '../../engine/rules/pieces';
import { createGame } from '../../engine/rules/setup';
import { moveEvents } from '../../session/events';
import { adjAt } from '../../engine/rules/flow';
import { openEnds } from '../../themes/lib/connect';
import { Animator } from '../animator';
import { boardBounds, sideLayout } from '../layout';
import { Barriers } from '../openEnds';
import { planTransition } from '../transition';

const STEP_MS = 40;
type Pick = (n: number) => number;
const picker = (seed: number): Pick => { let rng = createRng(seed); return (n) => { const [v, next] = nextIntBelow(rng, n); rng = next; return v; }; };

const fx = new Animator(new THREE.Group(), () => new THREE.Color()), barriers = new Barriers();
const shown = (g: GameState, a: Animator | null): Set<string> => { barriers.at(g, a, () => 0); return new Set(barriers.shown.map(e => `${e.pieceId}:${e.pos}`)); };
/** Plays a change and gives the ends that changed more often than they should, and how many changed at all. */
function play(prev: GameState, next: GameState, events: Parameters<typeof planTransition>[2]): { wrong: string[]; changed: number } {
  const before = shown(prev, null), last = new Map([...before].map(k => [k, true])), turns = new Map<string, number>();
  const see = (now: Set<string>): void => {
    for (const k of new Set([...last.keys(), ...now])) if ((last.get(k) ?? false) !== now.has(k)) { last.set(k, now.has(k)); turns.set(k, (turns.get(k) ?? 0) + 1); }
  };
  fx.start(prev, next, planTransition(prev, next, events).steps, 1, 0, sideLayout(boardBounds(next.board), next.mineCount));
  for (let t = 0; fx.active && t < 20_000; t += STEP_MS) { fx.update(t); if (fx.active) see(shown(next, fx)); }
  const after = shown(next, null);
  see(after);
  return { wrong: [...turns].filter(([k, n]) => n !== (before.has(k) === after.has(k) ? 0 : 1)).map(([k, n]) => `${k}: ${n} changes`), changed: turns.size };
}
function apply(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${JSON.stringify(a)}: ${r.error.code}`);
  return r.state;
}

/** What the barriers look at: a move that leaves all of it alone is not played. */
const looked = (g: GameState): string => JSON.stringify([g.board.map(p => [p.id, p.coord, p.rotation, p.claims, p.input?.teleporters, p.output?.teleporters]), g.belts]);
/** A game of random moves; `each` sees every one. */
function game(seed: number, moves: number, each: (prev: GameState, next: GameState, a: Action, id: PlayerId) => void): GameState {
  const pick = picker(seed ^ 0x5eed);
  let s: GameState = createGame(seed, 4);
  for (let i = 0; i < moves && !s.gameOver; i++) {
    const over = playersOverHandLimit(s)[0], op = s.pendingFactoryOps[0], id = over ?? op?.ownerId ?? s.turnOrder[s.activePlayerIndex]!, legal = legalActions(s, id);
    // A kind of move first, then one of that kind: the rare ones come up too. Taking a move back seldom, or it goes in circles.
    const all = [...new Set(legal.map(a => a.type))].sort(), on = all.filter(k => !k.startsWith('UNDO')), kinds = on.length > 0 && pick(6) > 0 ? on : all, kind = kinds[pick(Math.max(1, kinds.length))], some = legal.filter(a => a.type === kind);
    const roll = s.phase === 'roll' && !op && over === undefined && pick(6) > 0;
    const a: Action = roll || kind === undefined ? { type: 'ROLL_DICE', rolls: Array.from({ length: s.mineCount }, () => pick(6) + 1) } : some[pick(some.length)]!;
    const next = apply(s, a);
    each(s, next, a, id);
    s = next;
  }
  return s;
}

/** Factories side by side, turned at random, so that many inputs and outputs face each other. */
function packed(pick: Pick): BoardPiece[] {
  const out: BoardPiece[] = [];
  for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) if (Math.abs(q + r) <= 2) {
    const type = (['plateFact', 'sphereFact', 'tesseractFact'] as const)[pick(3)]!;
    out.push({ id: `f${out.length}`, type, coord: { q, r }, rotation: pick(6), claims: [], ...makeBuffers(type) });
  }
  return out;
}

/** The board of a random game with every building owned by one of two players, one to three Control Modules on each, in player 0's actions step. */
function crowded(from: GameState, pick: Pick): GameState {
  const trays = [0, 1].map(() => Array.from({ length: 18 }, (_, i) => i + 1));
  const board = from.board.map((p): BoardPiece => {
    if (p.type === 'mine' || p.type === 'blank') return p;
    const o = pick(2), tray = trays[o]!, n = Math.min(1 + pick(3), tray.length);
    return { ...p, claims: Array.from({ length: n }, () => ({ ownerId: o as PlayerId, controlModule: tray.splice(pick(tray.length), 1)[0]! })) };
  });
  return {
    ...from, board, belts: [], phase: 'actions', activePlayerIndex: from.turnOrder.indexOf(0), pendingFactoryOps: [], pendingMineIds: [], overstockPieces: [], cardsPlayedThisTurn: 0, lastRoll: [5],
    players: from.players.map(p => ({ ...p, hand: p.id === 0 ? ['changingPriorities' as const] : [], controlModules: trays[p.id] ?? p.controlModules, beltsRemaining: 20, meepleOnPieceId: null })),
  } as unknown as GameState;
}

describe('barriers while moves are played', () => {
  it('in random games: an end changes once at most, and not at all when it is the same afterwards', () => {
    let changed = 0;
    const played = new Set<string>();
    for (const seed of [1, 2]) game(seed, 600, (prev, next, a, id) => {
      if (looked(prev) === looked(next)) return;
      const r = play(prev, next, moveEvents(prev, next, a, id));
      expect(r.wrong, `seed ${seed}, ${JSON.stringify(a)}`).toEqual([]);
      changed += r.changed;
      played.add(a.type);
    });
    expect(changed).toBeGreaterThan(300);
    expect([...played]).toEqual(expect.arrayContaining(['CLAIM_BUILDING', 'PLACE_BELT', 'PLACE_PIECE', 'PLACE_TELEPORTER', 'PLAY_CARD', 'REMOVE_BELT', 'UNDO_BELTS']));
  }, 20_000);

  const base = game(3, 420, () => undefined);
  it('Changing Priorities, on a board where every building is owned: a building keeps its owner while its Control Modules travel', () => {
    const pick = picker(77);
    let moved = 0, changed = 0;
    for (let i = 0; i < 60; i++) {
      const s = crowded({ ...base, board: packed(pick) }, pick), closed = openEnds(s).length;
      // Only from buildings with an end that is closed because of who owns them (it would open if nobody did).
      const near = new Set(s.board.filter(p => p.claims[0]?.ownerId === 0 && openEnds({ ...s, board: s.board.map(q => (q === p ? { ...q, claims: [] } : q)) }).length < closed).map(p => p.id));
      const legal = legalActions(s, 0).filter(a => a.type === 'PLAY_CARD' && a.cardType === 'changingPriorities' && near.has(a.pieceId!));
      if (legal.length === 0) continue;
      const a = legal[pick(legal.length)]!, next = apply(s, a), r = play(s, next, moveEvents(s, next, a, 0));
      expect(r.wrong, JSON.stringify(a)).toEqual([]);
      moved++; changed += r.changed;
    }
    expect(moved).toBeGreaterThan(30);
    expect(changed).toBeGreaterThan(10);
  }, 20_000);

  it('several belts in a row laid and taken back: together', () => {
    const pick = picker(78);
    let chains = 0;
    for (let i = 0; i < 40; i++) {
      const start = crowded(base, pick);
      let s = start;
      for (let k = 0; k < 4; k++) {
        const legal = legalActions(s, 0).filter((a): a is Extract<Action, { type: 'PLACE_BELT' }> => a.type === 'PLACE_BELT'), last = s.belts[s.belts.length - 1];
        // The next one begins where the last one ends, if one can.
        const on = last ? [last.fromPoint, last.toPoint].map((p) => { const q = s.board.find(x => x.id === last.pieceId)!; return adjAt(q.coord, q.rotation ?? 0, p, s.board); }) : [];
        const joining = legal.filter(a => on.some(n => n && n.piece.id === a.pieceId && (n.pos === a.fromPoint || n.pos === a.toPoint))), from = joining.length > 0 ? joining : legal;
        if (from.length > 0) s = apply(s, from[pick(from.length)]!);
      }
      if (s.belts.length < 2) continue;
      const undo = legalActions(s, 0).find(a => a.type === 'UNDO_BELTS')!, back = apply(s, undo);
      expect(play(s, back, moveEvents(s, back, undo, 0)).wrong, `taken back, ${i}`).toEqual([]);
      // All laid in one change, as when a game catches up.
      expect(play(start, s, []).wrong, `laid, ${i}`).toEqual([]);
      chains++;
    }
    expect(chains).toBeGreaterThan(25);
  }, 20_000);
});
