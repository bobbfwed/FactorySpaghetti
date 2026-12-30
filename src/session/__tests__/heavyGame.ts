// Heavy 4-player game states for the save-link length tests (heavyLink.test.ts, linkCodec.test.ts):
// a nearly full board from seeded random legal play, then for each player in turn many more belts,
// all four Teleporters and a hand of Leverage cards, every one placed or bought through the engine
// as a legal move (materials and Power Tokens are topped up between moves to pay for them), and
// material in the buffers of every claimed building.

import type { Action } from '../../engine/actions';
import { applyAction, legalActions } from '../../engine';
import { INVENTORY_CAP, LEVERAGE_HAND, POWER_TOKEN_CAP, STACK_COMPOSITION, TELEPORTER_COUNT, pieceTemplate, type CardType } from '../../engine/config';
import { createGame } from '../../engine/rules/setup';
import { createRng, nextIntBelow, type RngState } from '../../engine/rng';
import type { Belt, BoardPiece, GameState, Material, PlayerCount, PlayerId, UnplacedPiece } from '../../engine/state';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

const actorOf = (s: GameState): PlayerId => ((playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? s.turnOrder[s.activePlayerIndex]!) as PlayerId;
const stackLeft = (s: GameState): number => s.stacks.reduce((n, st) => n + st.pieces.length, 0);

/** Seeded random legal play (dice from the same generator) until few pieces are left in the stacks. */
export function lateGame(seed: number, playerCount: PlayerCount = 4, piecesLeft = 6): GameState {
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
      const legal = legalActions(s, p).filter(x => x.type !== 'UNDO_END_ACTIONS' && x.type !== 'UNDO_PLACE_PIECE' && x.type !== 'UNDO_PLACE_MEEPLE');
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
export function loadUp(start: GameState, seed: number, beltsEach: number, cardsEach = LEVERAGE_HAND.limit): GameState {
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

// --- The heaviest game (the upper bound of heavyLink.test.ts) -------------------------------

/** The belt points of a piece type, by the printed layout. */
export const beltPoints = (piece: { type: BoardPiece['type']; id: string }): number[] =>
  pieceTemplate(piece).points.filter(p => p.role === 'belt' && p.enabled).map(p => p.position).sort((a, b) => a - b);

/** The most belts a board of `pc` players can hold: half the belt points of every piece. */
export function maxBelts(pc: PlayerCount = 4): number {
  return STACK_COMPOSITION[pc].reduce((n, stack) => n
    + stack.plateFact * Math.floor(beltPoints({ type: 'plateFact', id: '' }).length / 2)
    + stack.sphereFact * Math.floor(beltPoints({ type: 'sphereFact', id: '' }).length / 2)
    + stack.tesseractFact * Math.floor(beltPoints({ type: 'tesseractFact', id: '' }).length / 2)
    + stack.powerPlant * Math.floor(beltPoints({ type: 'powerPlant', id: '' }).length / 2)
    + stack.blank * Math.floor(beltPoints({ type: 'blank', id: '' }).length / 2), 0);
}

const INPUTS: Material[] = ['ore', 'plate', 'sphere'];

/** The heaviest game of `pc` players the rules and the board allow (described at the top of heavyLink.test.ts). */
export function heaviestGame(pc: PlayerCount = 4): GameState {
  const start = createGame(0xfffffffe, pc);
  const pieces: UnplacedPiece[] = [
    { id: 'mine-1', type: 'mine' }, ...start.unplacedMines,
    ...start.board.filter(p => p.type !== 'mine').map(p => ({ id: p.id, type: p.type })),
    ...start.stacks.flatMap(s => s.pieces),
  ];
  // A straight line along one hex direction; a Mine takes two places.
  let at = 0;
  let building = 0;
  const board: BoardPiece[] = pieces.map((p, k) => {
    const coord = { q: at, r: -at };
    at += p.type === 'mine' ? 2 : 1;
    const isBuilding = p.type !== 'mine' && p.type !== 'blank';
    const owner = (building % pc) as PlayerId;
    if (isBuilding) building++;
    const slots = (n: number | undefined, fill: (i: number) => Material): Material[] => Array.from({ length: n ?? 0 }, (_, i) => fill(i));
    const want = { mine: [0, 1], plateFact: [1, 1], sphereFact: [2, 1], tesseractFact: [3, 1], powerPlant: [1, 0], blank: [0, 0] }[p.type];
    return {
      id: p.id, type: p.type, coord, rotation: k % 6,
      claims: isBuilding ? [16, 17, 18].map(controlModule => ({ ownerId: owner, controlModule })) : [],
      input: want[0] ? { slots: slots(want[0], i => INPUTS[(k + i) % 3]!), teleporters: [] } : null,
      output: want[1] ? { slots: slots(want[1], () => PRODUCT[p.type] ?? 'ore'), teleporters: [] } : null,
    };
  });
  // Each player's four Teleporters on the last input of their buildings with the most inputs.
  for (const p of start.players.map(x => x.id)) {
    const mine = board.filter(b => b.claims[0]?.ownerId === p).sort((a, b) => (b.input?.slots.length ?? 0) - (a.input?.slots.length ?? 0));
    for (const b of mine.slice(0, TELEPORTER_COUNT)) {
      const n = b.input!.slots.length;
      board[board.indexOf(b)] = { ...b, input: { ...b.input!, teleporters: [...Array<null>(n - 1).fill(null), p] } };
    }
  }
  // Belts on every belt point: the first half of a piece's points to the second half.
  const belts: Belt[] = [];
  for (const p of board) {
    const pts = beltPoints(p);
    const half = Math.floor(pts.length / 2);
    for (let i = 0; i < half; i++) {
      const ownerId = (belts.length % pc) as PlayerId;
      const fromPoint = pts[i]!;
      const toPoint = pts[i + half]!;
      belts.push({ id: `belt-p${ownerId}-${p.id}-${fromPoint}-${toPoint}`, ownerId, pieceId: p.id, fromPoint, toPoint });
    }
  }
  const cards: CardType[] = [...start.cardDeck];
  const buildings = board.filter(b => b.claims.length > 0);
  return {
    ...start,
    seed: 0xffffffff,
    rng: 0xffffffff,
    players: start.players.map((pl, i) => ({
      ...pl,
      controlModules: [9, 18, 1, 17, 2, 16, 3, 15, 4, 14, 5, 13, 6, 12, 7, 11, 8, 10],
      meepleOnPieceId: buildings[i]!.id,
      powerTokens: 10,
      inventory: { ore: 6, plate: 6, sphere: 6, tesseract: 3 },
      beltsRemaining: 9999,
      teleportersRemaining: 0,
      hand: cards.filter((_, k) => k % pc === i),
      bonusTesseracts: { investor: true, beltWeaver: true, factoryEmpire: true },
      freeUpgradesRemaining: 7,
      freeUpgradePieceId: null,
      freeActionCredits: 0,
      freeClaimUsed: true,
      meepleOperatedThisRound: true,
      stats: { cardsPurchased: 62, cardsPlayed: 62, modulesUpgraded: 999 },
    })),
    board,
    stacks: [0, 1, 2].map(index => ({ index, available: true, pieces: [] })) as unknown as GameState['stacks'],
    unplacedMines: [],
    mineCount: 3,
    globalTeleporterCount: pc * TELEPORTER_COUNT,
    cardDeck: [],
    cardDiscard: [],
    activePlayerIndex: pc - 1,
    round: 999,
    phase: 'actions',
    lastRoll: [6, 6, 6],
    belts,
    mineBeltPlacedThisTurn: true,
    beltsPlacedThisTurn: belts.map(b => b.id),
    pendingMineIds: [],
    drawnStackIndex: null,
    pendingFactoryOps: buildings.map(b => ({ pieceId: b.id, ownerId: b.claims[0]!.ownerId })),
    cardsPlayedThisTurn: 2,
    overstockPieces: [],
    productionIncreaseBudget: 4,
    productionIncreaseClaimedThisTurn: true,
  };
}

