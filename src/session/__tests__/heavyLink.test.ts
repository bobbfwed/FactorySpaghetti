// The 4-player save link must stay under 6,000 characters (CLAUDE.md). Two kinds of evidence:
//
// 1. Heavy late games made by legal play (heavyGame.ts): a nearly full board, then 30, 40 and 60
//    belts per player, all Teleporters, hands of Leverage cards and full buffers. In the old link
//    form (v1, deflated JSON) these took 5,523, 6,077 and 7,134 characters.
//
// 2. An upper bound: the heaviest 4-player game the rules and the board allow, built directly (it
//    passes every check a save gets). Every count is at its limit or beyond it:
//    - all 99 pieces on the board (3 Mines and the 96 pieces of the three stacks), laid out in a
//      straight diagonal line, the widest a board of 99 pieces can be (the link spends bits per
//      coordinate by the width of the board);
//    - belts on every belt point of every piece: one belt per point and two points per belt, so
//      half the belt points of each piece (PIECE_TEMPLATES), 439 belts. Belts in the bank are
//      unlimited (RULES_CHANGES.md #54), so the board's points are the only limit;
//    - every one of those belts counted as laid this turn (beyond legal play: only the active
//      player's belts can be, and only as many as they could pay for), once in the cheap form legal
//      play always has (the last belts, in order: just a count) and once listed one by one;
//    - every building claimed with 3 Control Modules (beyond legal play: a player has 18
//      modules, so 72 claims in all, not 159), while every player still holds all 18 modules,
//      in an order that costs the most to write;
//    - all 16 Teleporters placed, each on the last input of a building of its player;
//    - every buffer slot full; all 62 Leverage cards in the players' hands;
//    - every building waiting for its owner's decision to operate (beyond legal play: only
//      factories whose module matches the roll);
//    - names at the 20-character limit, in characters that take 3 bytes each; three bot seats
//      with a long bot id; the largest counters (move counter, round, belts in hand, dice and
//      card generators at their highest values).
// So the real heaviest game is lighter than this state; the test asserts the bound's link fits.

import { describe, it, expect } from 'vitest';
import { createGame } from '../../engine';
import { PIECE_TEMPLATES, STACK_COMPOSITION, TELEPORTER_COUNT, pieceTemplate, type CardType, type Material } from '../../engine/config';
import type { Belt, BoardPiece, GameState, PlayerId, UnplacedPiece } from '../../engine/state';
import { NAME_MAX, defaultSettings, type Room } from '../room';
import { packLink, packLinkV1, toSave, unpackLink, validateSave, type SaveEnvelope } from '../save';
import { playingRoom } from './helpers';
import { beltsOf, buffered, heavyGame, teleportersOf } from './heavyGame';

const LIMIT = 6000;
const META = { savedAt: 1_700_000_000_000, app: '0.1.5+abcdef0' };
const NAMES = ['Alexandria Montague', 'Bartholomew Kingsle', 'Christabel Fairweat', 'Dominic Ashcroft-Ve'].map(n => n.padEnd(NAME_MAX, 'x').slice(0, NAME_MAX));

function linkSave(game: GameState, room: Partial<Room> = {}, names = NAMES, meta = META): SaveEnvelope {
  const base = playingRoom(game, names.map(name => ({ kind: 'human' as const, name })), 0);
  return toSave({ ...base, seq: 2400, ...room }, meta, { forLink: true });
}

describe('heavy 4-player late games from legal play', () => {
  for (const [beltsEach, v1Length] of [[30, 5523], [40, 6077], [60, 7134]] as const) {
    it(`${beltsEach} belts per player: the link is far under ${LIMIT} characters, and it round-trips`, async () => {
      const s = heavyGame(beltsEach);
      // The room's timers as they were when these lengths were measured (8 s and 20 s then).
      const save = linkSave(s, { settings: { ...defaultSettings(), playerCount: 4, factoryOpTimeoutMs: 8_000, roundEndTimeoutMs: 20_000 } });
      const v1 = await packLinkV1(save);
      const link = await packLink(save);
      // eslint-disable-next-line no-console
      console.log(`heavy game, ${beltsEach} belts per player: v1 link ${v1.length}, v2 link ${link.length} characters; board ${s.board.length} pieces, ${s.belts.length} belts, Teleporters ${s.players.map((_, p) => teleportersOf(s, p as PlayerId)).join('/')}, hands ${s.players.map(p => p.hand.length).join('/')}, ${buffered(s)} materials in buffers`);
      // It is the heavy case it claims to be, the same state the old test measured.
      expect(s.board.length).toBeGreaterThanOrEqual(60);
      expect(s.players.map((_, p) => beltsOf(s, p as PlayerId))).toEqual([beltsEach, beltsEach, beltsEach, beltsEach]);
      expect(s.players.map((_, p) => teleportersOf(s, p as PlayerId))).toEqual([4, 4, 4, 4]);
      expect(v1.length).toBe(v1Length);
      // A real game state: it passes every check a save gets, and the link round-trips exactly.
      expect(validateSave(save).room.game).toEqual(s);
      expect(link.startsWith('v2.')).toBe(true);
      expect(JSON.stringify(await unpackLink(link))).toBe(JSON.stringify(save));
      expect(link.length).toBeLessThan(LIMIT / 3);
    }, 120_000);
  }
});

// --- The upper bound ------------------------------------------------------------------

/** The belt points of a piece type, by the printed layout. */
const beltPoints = (piece: { type: BoardPiece['type']; id: string }): number[] =>
  pieceTemplate(piece).points.filter(p => p.role === 'belt' && p.enabled).map(p => p.position).sort((a, b) => a - b);

/** The most belts a 4-player board can hold: half the belt points of every piece. */
function maxBelts(): number {
  return STACK_COMPOSITION[4].reduce((n, stack) => n
    + stack.plateFact * Math.floor(beltPoints({ type: 'plateFact', id: '' }).length / 2)
    + stack.sphereFact * Math.floor(beltPoints({ type: 'sphereFact', id: '' }).length / 2)
    + stack.tesseractFact * Math.floor(beltPoints({ type: 'tesseractFact', id: '' }).length / 2)
    + stack.powerPlant * Math.floor(beltPoints({ type: 'powerPlant', id: '' }).length / 2)
    + stack.blank * Math.floor(beltPoints({ type: 'blank', id: '' }).length / 2), 0);
}

const PRODUCT: Partial<Record<BoardPiece['type'], Material>> = { plateFact: 'plate', sphereFact: 'sphere', tesseractFact: 'tesseract' };
const INPUTS: Material[] = ['ore', 'plate', 'sphere'];

/** The heaviest 4-player game (see the top of this file). */
export function heaviestGame(): GameState {
  const start = createGame(0xfffffffe, 4);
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
    const owner = (building % 4) as PlayerId;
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
  for (const p of [0, 1, 2, 3] as PlayerId[]) {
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
      const ownerId = (belts.length % 4) as PlayerId;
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
      hand: cards.filter((_, k) => k % 4 === i),
      bonusTesseracts: { investor: true, beltWeaver: true, factoryEmpire: true },
      freeUpgradesRemaining: 3,
      freeUpgradePieceId: buildings[i + 4]!.id,
      freeActionCredits: 4,
      freeClaimUsed: true,
      meepleOperatedThisRound: true,
      stats: { cardsPurchased: 62, cardsPlayed: 62, modulesUpgraded: 999 },
    })),
    board,
    stacks: [0, 1, 2].map(index => ({ index, available: true, pieces: [] })) as unknown as GameState['stacks'],
    unplacedMines: [],
    mineCount: 3,
    globalTeleporterCount: 4 * TELEPORTER_COUNT,
    cardDeck: [],
    cardDiscard: [],
    activePlayerIndex: 3,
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

describe('the heaviest 4-player game', () => {
  it(`makes a save link under ${LIMIT} characters, with a wide margin, and it round-trips`, async () => {
    const s = heaviestGame();
    // Every count at its limit.
    expect(s.board.length).toBe(99);
    expect(s.board.filter(p => p.type === 'mine').length).toBe(3);
    expect(s.belts.length).toBe(maxBelts());
    expect(s.belts.length).toBe(439);
    expect(Object.keys(PIECE_TEMPLATES).length).toBe(6);
    expect(s.players.map((_, p) => teleportersOf(s, p as PlayerId))).toEqual([4, 4, 4, 4]);
    expect(s.players.reduce((n, p) => n + p.hand.length, 0)).toBe(62);
    const span = (f: (p: BoardPiece) => number): number => Math.max(...s.board.map(f)) - Math.min(...s.board.map(f));
    expect(span(p => p.coord.q)).toBe(101);
    expect(span(p => p.coord.r)).toBe(101);

    // Names at the limit in 3-byte characters; three bot seats with a long bot id; big counters.
    const names = ['工場スパゲッティ', 'ベルトとテレポーター', '鉱山の工場長', 'テッセラクト製造'].map(n => n.padEnd(NAME_MAX, '場').slice(0, NAME_MAX));
    expect(names.every(n => n.length === NAME_MAX && new TextEncoder().encode(n).length === 3 * NAME_MAX)).toBe(true);
    const base = playingRoom(s, names.map((name, i) => ({ kind: i === 0 ? 'human' as const : 'bot' as const, name })), 0);
    const room: Room = {
      ...base,
      code: 'WWWWW',
      seats: base.seats.map(seat => (seat.kind === 'bot' ? { ...seat, botId: 'a-bot-id-of-thirty-two-letters--' } : seat)),
      seq: 10_000_000,
      diceRng: 0xffffffff,
    };
    const save = toSave(room, { savedAt: 4_102_444_800_000, app: '0.99.99+0123456789ab' }, { forLink: true });

    // A state every check of a save accepts, unchanged by loading.
    expect(validateSave(save)).toEqual(save);
    const link = await packLink(save);
    const v1 = await packLinkV1(save);
    // eslint-disable-next-line no-console
    console.log(`heaviest 4-player game: v2 link ${link.length} characters (limit ${LIMIT}, margin ${LIMIT - link.length}); the old v1 link would be ${v1.length}`);
    expect(link.startsWith('v2.')).toBe(true);
    expect(JSON.stringify(await unpackLink(link))).toBe(JSON.stringify(save));
    expect(link.length).toBeLessThan(LIMIT / 2);

    // The same game with the belts laid this turn in the costly form: in legal play they are always
    // the last belts laid, in order, and the link writes just their number; here all 439 are listed
    // one by one (reversed, so they are not the last ones in order), each by its place among the belts.
    const g = save.room.game!;
    const listed = { ...save, room: { ...save.room, game: { ...g, beltsPlacedThisTurn: [...g.beltsPlacedThisTurn].reverse() } } };
    expect(validateSave(listed)).toEqual(listed);
    const costly = await packLink(listed);
    // eslint-disable-next-line no-console
    console.log(`heaviest 4-player game, belts of this turn listed one by one: v2 link ${costly.length} characters (margin ${LIMIT - costly.length})`);
    expect(costly.startsWith('v2.')).toBe(true);
    expect(JSON.stringify(await unpackLink(costly))).toBe(JSON.stringify(listed));
    expect(costly.length).toBeGreaterThan(link.length + 500);
    expect(costly.length).toBeLessThan(LIMIT);
  }, 60_000);
});
