// Going back from the meeple step to the actions step (UNDO_END_ACTIONS, RULES_CHANGES.md #59):
// an exact restore of the state before END_ACTIONS (deep-equal and the same JSON text, key order
// included), offered only right after the player's own END_ACTIONS and before the meeple is
// placed, one step back only, never a way to make anything.

import { describe, expect, it } from 'vitest';
import { createGame } from '../rules/setup';
import { applyAction, legalActions } from '../reducer';
import { withTeleporter } from '../rules/teleporters';
import { goBackRecord, withoutGoBack } from '../rules/goBack';
import { INVENTORY_CAP } from '../config';
import type { Material } from '../config';
import type { Action } from '../actions';
import type { Belt, BoardPiece, GameState, PlayerId } from '../state';
import { nextIntBelow, createRng, type RngState } from '../rng';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { playersOverHandLimit } from '../rules/handLimit';

type Claims = BoardPiece['claims'];
const P0: Claims = [{ ownerId: 0, controlModule: 5 }];
const P0b: Claims = [{ ownerId: 0, controlModule: 6 }];

function piece(id: string, type: BoardPiece['type'], q: number, r: number, claims: Claims = []): BoardPiece {
  const inputs = type === 'plateFact' || type === 'powerPlant' ? 1 : type === 'sphereFact' ? 2 : type === 'tesseractFact' ? 3 : 0;
  const hasOutput = type === 'plateFact' || type === 'sphereFact' || type === 'tesseractFact';
  return {
    id, type, coord: { q, r }, rotation: 0, claims,
    input: inputs ? { slots: new Array(inputs).fill(null), teleporters: [] } : null,
    output: hasOutput || type === 'mine' ? { slots: [null], teleporters: [] } : null,
  };
}
const withOut = (p: BoardPiece, m: Material | null): BoardPiece => ({ ...p, output: { ...p.output!, slots: [m] } });
const teleOut = (p: BoardPiece, owner: PlayerId = 0): BoardPiece => ({ ...p, output: withTeleporter(p.output!, 0, owner) });

// Geometry (as teleporterFlow.test.ts; rotation 0 everywhere): Mine 1 at (0,0), lean hex (1,0);
// blank A at (2,0) with belt 0→7 from a Mine ore exit to the input of a building at (3,0); Plate
// Factory F at (3,0) whose output touches the input of a building at (4,0); blank C at (4,0) with
// belt 0→7 from F's output to the input of a building at (5,0).
const MINE = piece('mine-1', 'mine', 0, 0);
const A = piece('A', 'blank', 2, 0);
const C = piece('C', 'blank', 4, 0);
const beltA: Belt = { id: 'bA', ownerId: 0, pieceId: 'A', fromPoint: 0, toPoint: 7 };
const beltC: Belt = { id: 'bC', ownerId: 0, pieceId: 'C', fromPoint: 0, toPoint: 7 };
const F = (): BoardPiece => withOut(piece('F', 'plateFact', 3, 0, P0), 'plate');

function actionsState(board: BoardPiece[], belts: Belt[] = [], patch: Partial<GameState> = {}, inv: Partial<Record<Material, number>> = {}): GameState {
  const g = createGame(1, 2);
  return {
    ...g, board, belts, turnOrder: [0, 1], activePlayerIndex: 0, phase: 'actions', pendingFactoryOps: [],
    players: g.players.map(p => ({ ...p, beltsRemaining: 3, inventory: { ...p.inventory, ...(p.id === 0 ? inv : {}) } })),
    ...patch,
  };
}

function ok(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${JSON.stringify(a)}: ${r.error.code} ${r.error.message}`);
  return r.state;
}
const find = (s: GameState, id: string): BoardPiece => s.board.find(p => p.id === id)!;
const END: Action = { type: 'END_ACTIONS' };
const BACK: Action = { type: 'UNDO_END_ACTIONS' };
const listsBack = (s: GameState, p: PlayerId): boolean => legalActions(s, p).some(a => a.type === 'UNDO_END_ACTIONS');

/** Exactly the same state: deep-equal, and the same JSON text (key order too). */
function expectSame(a: GameState, b: GameState): void {
  expect(a).toStrictEqual(b);
  expect(JSON.stringify(a)).toBe(JSON.stringify(b));
}

/** END_ACTIONS from `s` moves something; going back restores `s` exactly; END again equals END. */
function roundTrip(s: GameState): { after: GameState; back: GameState } {
  const after = ok(s, END);
  expect(after.phase).toBe('placeMeeple');
  expect(after.actionsUndo).toBeDefined();
  expect(listsBack(after, 0)).toBe(true);
  expect(legalActions(after, 0).at(-1)).toEqual(BACK); // listed last
  const back = ok(after, BACK);
  expectSame(back, s);
  expectSame(ok(back, END), after); // END → UNDO → END = END: nothing gained by going round
  return { after, back };
}

describe('going back restores the actions step exactly', () => {
  it('material that moved along a belt goes back to the output it came from', () => {
    const s = actionsState([MINE, F(), C, piece('G', 'sphereFact', 5, 0, P0b)], [beltC]);
    const { after } = roundTrip(s);
    expect(find(after, 'F').output!.slots).toEqual([null]);
    expect(find(after, 'G').input!.slots).toContain('plate');
  });

  it('material that moved between touching buildings goes back', () => {
    const s = actionsState([MINE, F(), piece('G', 'sphereFact', 4, 0, P0b)]);
    const { after } = roundTrip(s);
    expect(find(after, 'G').input!.slots).toContain('plate');
  });

  it('Ore that came from a Mine along a belt goes back to the Mine', () => {
    const s = actionsState([MINE, A, piece('F', 'plateFact', 3, 0, P0)], [beltA]);
    const { after } = roundTrip(s);
    expect(find(after, 'F').input!.slots).toEqual(['ore']);
  });

  it('material an output Teleporter passed to its owner goes back into the output', () => {
    const s = actionsState([MINE, teleOut(F())], [], { globalTeleporterCount: 1 }, { plate: 2 });
    const { after } = roundTrip(s);
    expect(after.players[0]!.inventory.plate).toBe(3);
    expect(find(after, 'F').output!.slots).toEqual([null]);
  });

  it('a belt laid this turn can again be taken back for free after going back', () => {
    const s0 = actionsState([MINE, F(), C, piece('G', 'sphereFact', 5, 0, P0b)]);
    const laid = ok(s0, { type: 'PLACE_BELT', pieceId: 'C', fromPoint: 0, toPoint: 7 });
    const { after, back } = roundTrip(laid);
    expect(after.beltsPlacedThisTurn).toEqual([]);
    const id = back.belts.at(-1)!.id;
    expect(back.beltsPlacedThisTurn).toEqual([id]);
    expect(legalActions(back, 0)).toContainEqual({ type: 'UNDO_BELTS' });
    const removed = ok(back, { type: 'REMOVE_BELT', beltId: id });
    expect(removed.players[0]!.beltsRemaining).toBe(back.players[0]!.beltsRemaining + 1);
  });

  it('breaking materials down is possible again after going back', () => {
    const s = actionsState([MINE, F(), piece('G', 'sphereFact', 4, 0, P0b)], [], {}, { sphere: 1 });
    const { back } = roundTrip(s);
    expect(legalActions(back, 0)).toContainEqual({ type: 'EXCHANGE_MATERIALS', give: 'sphere' });
    expect(ok(back, { type: 'EXCHANGE_MATERIALS', give: 'sphere' }).players[0]!.inventory.sphere).toBe(0);
  });

  it('cards played this turn and a Production Increase budget come back as they were', () => {
    const s = actionsState([MINE, F(), piece('G', 'sphereFact', 4, 0, P0b)], [], { cardsPlayedThisTurn: 1, productionIncreaseBudget: 3 });
    const { back } = roundTrip(s);
    expect(back.cardsPlayedThisTurn).toBe(1);
    expect(back.productionIncreaseBudget).toBe(3);
  });

  it('when nothing moved, going back is still offered and restores the same state', () => {
    roundTrip(actionsState([MINE, piece('F', 'plateFact', 3, 0, P0)]));
  });

  it('the record holds only what changed', () => {
    const s = actionsState([MINE, F(), C, piece('G', 'sphereFact', 5, 0, P0b)], [beltC]);
    const after = ok(s, END);
    const rec = after.actionsUndo!;
    expect(rec.pieces.map(p => p.id).sort()).toEqual(['F', 'G']);
    expect(Object.keys(rec.fields).sort()).toEqual(['phase']);
    expect(JSON.stringify(rec).length).toBeLessThan(1000);
  });
});

describe('when going back is offered', () => {
  const s = actionsState([MINE, F(), piece('G', 'sphereFact', 4, 0, P0b)]);
  const after = ok(s, END);

  it('only to the active player, only in the meeple step', () => {
    expect(listsBack(after, 1)).toBe(false);
    expect(listsBack(s, 0)).toBe(false);
    expect(applyAction(s, BACK).ok).toBe(false);
  });

  it('not after the meeple is placed', () => {
    const place = legalActions(after, 0).find(a => a.type === 'PLACE_MEEPLE')!;
    const placed = ok(after, place);
    expect(placed.actionsUndo).toBeUndefined();
    expect(listsBack(placed, 0)).toBe(false);
    const refused = applyAction(placed, BACK);
    expect(refused.ok).toBe(false);
  });

  it('not twice in a row without a new Done with actions', () => {
    const back = ok(after, BACK);
    expect(back.actionsUndo).toBeUndefined();
    expect(applyAction(back, BACK).ok).toBe(false);
    // Done again: the option is back.
    expect(listsBack(ok(back, END), 0)).toBe(true);
  });

  it('any other move in the meeple step drops it (one step back only)', () => {
    const withCard = actionsState([MINE, F(), piece('G', 'sphereFact', 4, 0, P0b)], [], {});
    const handed = { ...withCard, players: withCard.players.map(p => (p.id === 0 ? { ...p, hand: ['embezzlement' as const] } : p)) };
    const meeple = ok(handed, END);
    expect(listsBack(meeple, 0)).toBe(true);
    const played = ok(meeple, { type: 'PLAY_CARD', cardType: 'embezzlement' });
    expect(played.phase).toBe('placeMeeple');
    expect(played.actionsUndo).toBeUndefined();
    expect(listsBack(played, 0)).toBe(false);
  });

  it('not at the round end (END_ACTIONS there ends a round-end turn)', () => {
    const re = actionsState([MINE, F(), piece('G', 'sphereFact', 4, 0, P0b)], [], { phase: 'roundEnd' });
    const next = ok(re, END);
    expect(next.actionsUndo).toBeUndefined();
  });

  it('no record when END_ACTIONS would change hidden information or chance', () => {
    const s0 = actionsState([MINE, F()]);
    const a = ok(s0, END);
    expect(goBackRecord(s0, { ...a, rng: (s0.rng + 1) as RngState })).toBeNull();
    expect(goBackRecord(s0, { ...a, cardDeck: a.cardDeck.slice(1) })).toBeNull();
    expect(goBackRecord(s0, { ...a, players: a.players.map(p => (p.id === 0 ? { ...p, hand: ['sinkHole' as const] } : p)) })).toBeNull();
    expect(goBackRecord(s0, a)).not.toBeNull();
  });

  it('withoutGoBack leaves no key behind', () => {
    expect('actionsUndo' in withoutGoBack(after)).toBe(false);
    expect(withoutGoBack(s)).toBe(s);
  });
});

describe('seeded random games: at every meeple step, going back gives the state before Done with actions', () => {
  it('holds for 2-, 3- and 4-player games', { timeout: 120_000 }, () => {
    let checked = 0;
    for (const [seed, pc] of [[11, 2], [12, 3], [13, 4], [14, 2]] as const) {
      let s = createGame(seed, pc);
      let dice: RngState = createRng(seed);
      for (let n = 0; n < 2500 && !s.gameOver; n++) {
        const me = ((playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? s.turnOrder[s.activePlayerIndex]) as PlayerId;
        let a = randomBot(s, me);
        expect(a.type).not.toBe('UNDO_END_ACTIONS');
        if (a.type === 'ROLL_DICE') {
          const rolls: number[] = [];
          for (let i = 0; i < s.mineCount; i++) { const [v, next] = nextIntBelow(dice, 6); rolls.push(v + 1); dice = next; }
          a = { type: 'ROLL_DICE', rolls };
        }
        const next = ok(s, a);
        if (a.type === 'END_ACTIONS' && next.phase === 'placeMeeple') {
          expect(next.actionsUndo, `seed ${seed} move ${n}`).toBeDefined();
          expect(listsBack(next, me)).toBe(true);
          expectSame(ok(next, BACK), s);
          expectSame(ok(ok(next, BACK), END), next);
          checked++;
        } else if (next.actionsUndo) {
          throw new Error(`a record after ${a.type}`);
        }
        s = next;
      }
    }
    expect(checked).toBeGreaterThan(40);
  });
});

describe('the inventory cap does not change the round trip', () => {
  it('an output Teleporter whose owner is at the cap keeps its material; going back is exact', () => {
    const s = actionsState([MINE, teleOut(F())], [], { globalTeleporterCount: 1 }, { plate: INVENTORY_CAP });
    const { after } = roundTrip(s);
    expect(find(after, 'F').output!.slots).toEqual(['plate']);
  });
});

describe('a discard while the record exists (#62)', () => {
  const SIX = ['sinkHole', 'shortSale', 'embezzlement', 'scoutingDrone', 'rdTaxWriteOff', 'solarFlare'] as const;

  /** Player 0 after Done with actions (material moved), with player 1 holding six cards (a hand-made state). */
  function afterDoneWithSix(): GameState {
    const after = ok(actionsState([MINE, F(), C, piece('G', 'sphereFact', 5, 0, P0b)], [beltC]), END);
    expect(after.actionsUndo).toBeDefined();
    return { ...after, players: after.players.map(p => (p.id === 1 ? { ...p, hand: [...SIX] } : p)) };
  }

  it('going back keeps the discard: the card stays on the discard pile and out of the hand', () => {
    const s = afterDoneWithSix();
    const d = ok(s, { type: 'DISCARD_CARD', cardType: 'shortSale', by: 1 });
    expect(d.actionsUndo).toBeDefined(); // a discard keeps the record
    const back = ok(d, BACK);
    expect(back.phase).toBe('actions');
    expect(back.cardDiscard.at(-1)).toBe('shortSale');
    expect(back.cardDiscard.length).toBe(s.cardDiscard.length + 1);
    expect(back.players[1]!.hand).toEqual(SIX.filter(c => c !== 'shortSale'));
    expect(find(back, 'F').output!.slots).toEqual(['plate']); // the actions step came back
  });

  it('also when the record holds the discard pile and the players whole (a hand-made record)', () => {
    const s = afterDoneWithSix();
    const rec = s.actionsUndo!;
    const before = withoutGoBack(s);
    const handMade: GameState = {
      ...s,
      cardDiscard: [...s.cardDiscard, 'sinkHole'],
      actionsUndo: { ...rec, fields: { ...rec.fields, cardDiscard: [...s.cardDiscard], players: before.players }, players: [] },
    };
    const d = ok(handMade, { type: 'DISCARD_CARD', cardType: 'rdTaxWriteOff', by: 1 });
    const back = ok(d, BACK);
    // The record's pile gets the card on top; its players get the new hand.
    expect(back.cardDiscard).toEqual([...s.cardDiscard, 'rdTaxWriteOff']);
    expect(back.players[1]!.hand).toEqual(SIX.filter(c => c !== 'rdTaxWriteOff'));
  });
});