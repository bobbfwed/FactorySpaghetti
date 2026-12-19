// Laying a belt, with the real play controller: no information card opens while its start or end
// is chosen or a planned route is shown (and the cards come back afterwards); the round ✕ is there
// in every one of those steps, on a phone under a planned route's choices (whose list then has no
// cancel item), named for what it does, and cancels.

import { describe, expect, it } from 'vitest';
import type { Action, PlaceBeltAction } from '../../../engine/actions';
import type { GameState, Player, PlayerId } from '../../../engine/state';
import { applyAction, legalActions } from '../../../engine';
import { PlayController } from '../../../play';
import { placeAction, planRoute, planningState, routeEnds, type Seg } from '../../../play/route';
import { W } from '../../../play/words';
import type { Target } from '../../../table/types';
import { active, findState } from '../../../play/__tests__/helpers';
import { initialUi } from '../context';
import { aboutTap } from '../aboutCard';
import { confirmBarShown } from '../turnBar';
import { choiceItems } from '../popovers';

function apply(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(r.error.code);
  return r.state;
}
const touchesMine = (s: GameState, p: PlayerId, seg: Seg): boolean => {
  const r = applyAction(planningState(s, p), placeAction(seg));
  return r.ok && r.state.mineBeltPlacedThisTurn;
};

/**
 * My actions step (plenty of belts), a first route of one belt touching a Mine, and a second route
 * planned after it whose belt number `mineAt` is the first touching a Mine (the engine refuses it
 * this turn): refused at once (0) or after one belt (1).
 */
function fixture(mineAt: number): { s: GameState; p: PlayerId; first: PlaceBeltAction; from: { pieceId: string; position: number }; to: { pieceId: string; position: number } } {
  let out: ReturnType<typeof fixture> | null = null;
  findState((s0, p) => {
    if (!(s0.phase === 'actions' && active(s0) === p && s0.pendingFactoryOps.length === 0 && s0.overstockPieces.length === 0 && !s0.mineBeltPlacedThisTurn)) return false;
    const s = { ...s0, players: s0.players.map((x, i): Player => (i === p ? { ...x, beltsRemaining: 20 } : x)) };
    const firsts = legalActions(s, p).filter((a): a is PlaceBeltAction => a.type === 'PLACE_BELT' && touchesMine(s, p, { pieceId: a.pieceId, from: a.fromPoint, to: a.toPoint }));
    for (const first of firsts.slice(0, 4)) {
      const s1 = apply(s, first);
      const ends = routeEnds(s1, p);
      for (const from of ends.slice(0, 24)) {
        for (const to of ends) {
          if (to.pieceId === from.pieceId && to.position === from.position) continue;
          const segs = planRoute(s1, p, from, to);
          if (!segs || segs.length < mineAt + 1 || segs.length > mineAt + 3) continue;
          if (segs.map(x => touchesMine(s1, p, x)).indexOf(true) !== mineAt) continue;
          out = { s, p, first, from, to };
          return true;
        }
      }
    }
    return false;
  });
  return out!;
}

/** The controller, playing what it sends on the state as the host would. */
function table(s0: GameState, p: PlayerId): { c: PlayController; state: () => GameState; flush: () => void } {
  let s = s0;
  const sent: Action[] = [];
  const c = new PlayController({ send: (a): void => { sent.push(a); } });
  c.update(s, p);
  const flush = (): void => {
    for (let guard = 0; guard < 40 && sent.length > 0; guard++) { s = apply(s, sent.shift()!); c.update(s, p); }
  };
  return { c, state: () => s, flush };
}

const point = (x: { pieceId: string; position: number }): Target => ({ kind: 'point', pieceId: x.pieceId, point: x.position });

/** A part of the board whose card a tap opens while nothing else is going on. */
function cardPart(c: PlayController, g: GameState): Target {
  for (const piece of g.board) {
    const t: Target = { kind: 'piece', pieceId: piece.id };
    if (aboutTap(c, initialUi(), g, t)) return t;
  }
  throw new Error('no part with a card');
}

/** In this step: no card for any part, a belt step; the ✕ cancels, named `name`, on a phone and a desktop. */
function beltStep(c: PlayController, g: GameState, part: Target, name: string | undefined): void {
  expect(c.beltMode).toBe(true);
  const ui = initialUi();
  for (const t of [part, ...g.board.map((x): Target => ({ kind: 'piece', pieceId: x.id })), { kind: 'deck' } as Target]) {
    expect(aboutTap(c, ui, g, t), JSON.stringify(t)).toBe(false);
    expect(ui.about).toBeNull();
  }
  const v = c.view;
  expect(v.confirmBar?.cancel).toBe(true);
  expect(v.confirmBar?.cancelLabel).toBe(name);
  // On a phone the round ✕ shows in every belt step, and a route's list has no cancel item.
  expect(confirmBarShown(v, true)).toBe(true);
  expect(choiceItems(v, true).some(i => i.id === 'route:cancel')).toBe(false);
  if (v.route) {
    // On a desktop the route's panel has its ✕ and the cancel item; the bar stays away.
    expect(confirmBarShown(v, false)).toBe(false);
    expect(choiceItems(v, false).some(i => i.id === 'route:cancel')).toBe(true);
    // The big button is never a cancel in words.
    expect(v.primary?.label).not.toBe(W.routeCancel);
    expect(v.primary?.label).not.toBe(W.routeDropRest);
  }
}

describe('laying a belt: no information cards, and the ✕ in every step', () => {
  it('Lay a belt pressed, start chosen, a route planned, laid; a refused route; cards before and after', () => {
    const f = fixture(0);
    const { c, state, flush } = table(f.s, f.p);
    const part = cardPart(c, state());
    expect(c.beltMode).toBe(false);

    c.choose('bank:placeBelt');
    beltStep(c, state(), part, undefined);
    c.tap({ kind: 'point', pieceId: f.first.pieceId, point: f.first.fromPoint });
    expect(c.view.beltStart).not.toBeNull();
    beltStep(c, state(), part, undefined);
    c.tap({ kind: 'point', pieceId: f.first.pieceId, point: f.first.toPoint });
    expect(c.view.route).toHaveLength(1);
    beltStep(c, state(), part, W.routeCancel);
    expect(c.view.confirmBar?.note).toBeUndefined();
    c.primary();
    flush();
    // Back to choosing a start: still laying belts.
    beltStep(c, state(), part, undefined);

    // The second route is refused at its first belt (one Mine belt a turn).
    c.tap(point(f.from));
    c.tap(point(f.to));
    expect(c.view.instruction).toContain(W.routeRefused);
    beltStep(c, state(), part, W.routeCancel);
    expect(c.view.primary).toMatchObject({ label: W.routeLater, enabled: true });

    // The ✕: the belt is left, the plan forgotten, and the cards are back.
    c.cancel();
    expect(c.beltMode).toBe(false);
    expect(c.view.route ?? null).toBeNull();
    const ui = initialUi();
    expect(aboutTap(c, ui, state(), part)).toBe(true);
    expect(ui.about?.target).toEqual(part);
  });

  it('part of a route laid: the ✕ drops the rest, says the laid belts stay, and leaves them', () => {
    const f = fixture(1);
    const { c, state, flush } = table(f.s, f.p);
    const part = cardPart(c, state());
    c.choose('bank:placeBelt');
    c.tap({ kind: 'point', pieceId: f.first.pieceId, point: f.first.fromPoint });
    c.tap({ kind: 'point', pieceId: f.first.pieceId, point: f.first.toPoint });
    c.primary();
    flush();
    c.tap(point(f.from));
    c.tap(point(f.to));
    c.primary();
    flush();
    expect(c.view.instruction).toContain(W.routeRestRefused);
    beltStep(c, state(), part, W.routeDropRest);
    expect(c.view.confirmBar?.note).toBe(W.routeDropRestNote);
    // "Take back this route" and "Keep the plan for a later turn" stay in the phone's list.
    expect(choiceItems(c.view, true).map(i => i.id)).toEqual(['route:takeBack', 'route:later']);
    const belts = state().belts.length;
    c.cancel();
    flush();
    expect(state().belts.length).toBe(belts);
    expect(c.beltMode).toBe(false);
    expect(aboutTap(c, initialUi(), state(), part)).toBe(true);
  });

  it('a tap on a part with a card opens none and keeps the belt step as it was', () => {
    const f = fixture(0);
    const { c, state } = table(f.s, f.p);
    const part = cardPart(c, state());
    c.choose('bank:placeBelt');
    c.tap({ kind: 'point', pieceId: f.first.pieceId, point: f.first.fromPoint });
    const ui = initialUi();
    expect(aboutTap(c, ui, state(), part)).toBe(false);
    expect(c.view.beltStart).toEqual({ pieceId: f.first.pieceId, point: f.first.fromPoint });
    expect(c.beltMode).toBe(true);
  });
});
