// Hand-made round-end states for the interface of the round end taken together (#61) and the
// hints for a Control Module that cannot be rolled. Used by the play-controller tests and by the
// browser check page dev/roundend.ts.

import type { Action } from '../../engine/actions';
import type { BoardPiece, GameState, Material, PlayerCount, PlayerId } from '../../engine/state';
import { MINE_UPGRADE_REWARDS, applyAction, createGame } from '../../engine';
import { recomputeBonuses } from '../../engine/rules/scoring';
import { withRoundEndRecord } from '../../engine/rules/roundEndTogether';

export type Inv = Record<Material, number>;
export const inv = (ore = 0, plate = 0, sphere = 0, tesseract = 0): Inv => ({ ore, plate, sphere, tesseract });

/**
 * A building owned by `owner` with `module`, at (q, r). The cases below put their buildings two
 * hexes from Mine 1 and from each other, so nothing touches and nothing flows, and the board stays
 * small enough to be seen whole on a phone.
 */
export function building(id: string, type: BoardPiece['type'], owner: PlayerId | null, module: number | number[], q: number, r = 0): BoardPiece {
  const slots = type === 'sphereFact' ? 2 : type === 'tesseractFact' ? 3 : 1;
  const mods = Array.isArray(module) ? module : [module];
  return {
    id, type, coord: { q, r }, rotation: 0,
    claims: owner === null ? [] : mods.map(m => ({ ownerId: owner, controlModule: m })),
    input: { slots: Array.from({ length: slots }, () => null), teleporters: [] },
    output: type === 'powerPlant' ? null : { slots: [null], teleporters: [] },
  };
}

export interface Seat {
  hand?: number[]; inventory?: Inv;
  /** The upgrades left (#74). Absent: as the round end starts, 1 per Mine plus the number of the Mine whose upgrade `point` the meeple is on. */
  freeUpgrades?: number;
  /** The meeple stands on this Mine's upgrade point (1, 2 or 3): the player may claim. */
  point?: 1 | 2 | 3;
  meeple?: string | null; power?: number;
}

/** The building with these materials in its input (and, with `teleporterOf`, that player's teleporter on its output). */
export function loaded(piece: BoardPiece, input: (Material | null)[], teleporterOf: PlayerId | null = null): BoardPiece {
  return {
    ...piece,
    input: { slots: input, teleporters: [] },
    ...(teleporterOf !== null && piece.output ? { output: { slots: piece.output.slots, teleporters: [teleporterOf] } } : {}),
  };
}

/**
 * A round end of `seats.length` players, round-end order 0, 1, 2…, at its start, on Mine 1 plus
 * `pieces`; `order` changes the round-end order, `pointer` where the engine's pointer stands (the
 * players before it count as finished), `mines` the number of Mines in play.
 */
export function roundEndState(pieces: BoardPiece[], seats: Seat[], opts: { order?: PlayerId[]; pointer?: number; mines?: number } = {}): GameState {
  const pc = seats.length as PlayerCount;
  const g = createGame(1, pc);
  // More Mines in play: the unplaced ones go on the board, far from everything (a save checks that
  // the Mine count matches the Mines on the board).
  const mine1 = g.board.find(p => p.id === 'mine-1')!;
  const extra = g.unplacedMines.slice(0, Math.max(0, (opts.mines ?? 1) - 1))
    .map((m, i): BoardPiece => ({ ...mine1, id: m.id, coord: i === 0 ? { q: 4, r: -2 } : { q: -5, r: 2 }, rotation: 0 }));
  return recomputeBonuses({
    ...g,
    board: [mine1, ...extra, ...pieces],
    unplacedMines: g.unplacedMines.slice(extra.length),
    turnOrder: opts.order ?? seats.map((_, i) => i as PlayerId),
    activePlayerIndex: opts.pointer ?? 0,
    phase: 'roundEnd',
    round: 3,
    mineCount: 1 + extra.length,
    players: g.players.map((p, i) => ({
      ...p,
      controlModules: seats[i]!.hand ?? [1, 2, 4, 5, 6, 7, 8],
      inventory: seats[i]!.inventory ?? inv(),
      freeUpgradesRemaining: seats[i]!.freeUpgrades ?? 1 + extra.length + (seats[i]!.point ? MINE_UPGRADE_REWARDS[seats[i]!.point! - 1]! : 0),
      freeUpgradePieceId: null,
      freeActionCredits: 0,
      freeClaimUsed: seats[i]!.point === undefined,
      meepleOnPieceId: seats[i]!.point ? `mine-${seats[i]!.point}` : seats[i]!.meeple ?? null,
      meepleSlotIndex: seats[i]!.point ? 1 : null,
      ...(seats[i]!.power !== undefined ? { powerTokens: seats[i]!.power } : {}),
    })),
  });
}

/** Applies the moves in order; each must be accepted. */
export function play(s: GameState, ...moves: Action[]): GameState {
  return moves.reduce((acc, m) => {
    const r = applyAction(acc, m);
    if (!r.ok) throw new Error(`refused: ${r.error.code} ${JSON.stringify(m)}`);
    return r.state;
  }, s);
}

export const by = <A extends Action>(a: A, p: PlayerId): A => ({ ...a, by: p });
export const END: Action = { type: 'END_ACTIONS' };
export const NAMES: readonly string[] = ['Ann', 'Bea', 'Cy', 'Dee'];
export const nameOf = (p: PlayerId): string => NAMES[p] ?? `Player ${p + 1}`;

// ── The cases of the browser check (dev/roundend.ts) ─────────────────────────

/** Three players; each owns a Plate Factory (module 3) with an upgrade and modules 4… in the tray. */
export const BASE_PIECES = (): BoardPiece[] => [
  building('a', 'plateFact', 0, 3, 3, 0), building('b', 'plateFact', 1, 3, 0, 2), building('c', 'plateFact', 2, 3, -2, 2),
];

/** Player 1 ("Bea") is second in round-end order and can act while Ann (the pointer) is busy. */
export function caseNotFirst(): GameState {
  return roundEndState([...BASE_PIECES(), building('m', 'powerPlant', 1, 4, -2, 0)],
    [{ inventory: inv(1, 1) }, { inventory: inv(2, 1, 1), meeple: 'm' }, { inventory: inv(1) }]);
}

/** Two Mines, Ann's and Bea's meeples on their upgrade points (5 and 4 upgrades): Bea's claim waits for Ann; two unclaimed buildings. */
export function caseClaimWaits(): GameState {
  return roundEndState([...BASE_PIECES(), building('u', 'plateFact', null, 0, 0, -2), building('v', 'sphereFact', null, 0, 2, -2)],
    [{ point: 2 }, { point: 1 }, {}], { mines: 2 });
}

/** Bea holds 4 Tesseracts but Ann is still busy: the win waits. */
export function caseWinWaits(): GameState {
  return roundEndState(BASE_PIECES(), [{ inventory: inv(0, 1) }, { inventory: inv(0, 0, 0, 4) }, {}]);
}

/** Bea has finished: round-end order Bea, Ann, Cy with the pointer on Ann (Bea, before it, counts as finished); Ann and Cy are busy. */
export function caseFinished(): GameState {
  return roundEndState(BASE_PIECES(), [{}, {}, {}], { order: [1, 0, 2] as PlayerId[], pointer: 1 });
}

// The symbols on the lit tiles (owner's item 13). Bea (seat 1) is second in round-end order.

/** Bea's meeple's building: a Plate Factory with Ore in its input, whose Plate would wait in its output. */
const bMeeple = (teleporter = false, input: (Material | null)[] = ['ore']): BoardPiece =>
  loaded(building('m', 'plateFact', 1, 5, -2, 0), input, teleporter ? 1 : null);
const BEA_SYMBOLS: Seat = { hand: [1, 2, 4, 6, 7, 8], freeUpgrades: 1, meeple: 'm', power: 5, inventory: inv(1) };

/** Upgrade only on Bea's Plate Factory 'b'; run and collect (and upgrade) on her meeple's building 'm'. */
export function caseSymbols(): GameState {
  return roundEndState([...BASE_PIECES(), bMeeple()], [{}, BEA_SYMBOLS, {}]);
}

/** As caseSymbols, but Bea's teleporter is on the output of her meeple's building: the Plate comes to her, plain Run. */
export function caseTeleporterOut(): GameState {
  const s = roundEndState([...BASE_PIECES(), bMeeple(true)], [{}, BEA_SYMBOLS, {}]);
  // The teleporter came out of Bea's supply and counts on the board (a save checks both).
  return {
    ...s, globalTeleporterCount: s.globalTeleporterCount + 1,
    players: s.players.map((p, i) => (i === 1 ? { ...p, teleportersRemaining: p.teleportersRemaining - 1 } : p)),
  };
}

/** As caseSymbols, with the input of the meeple's building empty: load first (no run yet). */
export function caseLoadFirst(): GameState {
  return roundEndState([...BASE_PIECES(), bMeeple(false, [null])], [{}, BEA_SYMBOLS, {}]);
}

// An Ore a Mine brings by itself (needlessLoad.ts). Bea's belt on the blank piece beside Mine 1 leads
// from an ore exit to the first input of her meeple's building 'm'; she has run it already in this
// round end, so its inputs are empty until the Ore comes at the end of the round.

/** Bea's meeple's building of `type` with `slots` in its input, fed by her belt (or with no belt), after its run. */
export function fedByBelt(type: BoardPiece['type'], opts: { slots?: (Material | null)[]; inventory?: Inv; ran?: boolean; belt?: boolean; rotation?: number; freeUpgrades?: number } = {}): GameState {
  const m = { ...building('m', type, 1, 5, 3, 0), rotation: opts.rotation ?? 0 };
  const s = roundEndState([building('A', 'blank', null, 0, 2, 0), building('a', 'plateFact', 0, 3, 0, 2), opts.slots ? loaded(m, opts.slots) : m, building('c', 'plateFact', 2, 3, -2, 2)]
    .map(p => (p.type === 'blank' ? { ...p, input: null, output: null } : p)),
  [{}, { hand: [1, 2, 4, 6, 7, 8], freeUpgrades: opts.freeUpgrades ?? 0, meeple: 'm', power: 5, inventory: opts.inventory ?? inv(2) }, {}]);
  const belt = opts.belt !== false;
  const ready: GameState = {
    ...s,
    belts: belt ? [{ id: 'belt-m', ownerId: 1, pieceId: 'A', fromPoint: 0, toPoint: 7 }] : [],
    players: s.players.map((p, i) => (i === 1
      ? { ...p, meepleOperatedThisRound: opts.ran !== false, beltsRemaining: p.beltsRemaining - (belt ? 1 : 0) } : p)),
  };
  // The record a round end taken together starts with settles the board (the Ore arrives); the run
  // since then emptied the inputs again.
  const started = withRoundEndRecord(ready);
  return { ...started, board: started.board.map(p => ready.board.find(x => x.id === p.id && x.id === 'm') ?? p) };
}
export const caseMineFed = (): GameState => fedByBelt('plateFact');
export const caseMineFedPlant = (): GameState => fedByBelt('powerPlant', { inventory: inv(2, 1) });

/** Bea's meeple is on the Mine's upgrade point (3 upgrades) and nobody before her may claim: the unclaimed buildings can be claimed now. */
export function caseClaimNow(): GameState {
  return roundEndState([...BASE_PIECES(), building('u', 'plateFact', null, 0, 0, -2), building('v', 'sphereFact', null, 0, 2, -2)],
    [{}, { point: 1 }, {}]);
}

// Item B: a Control Module that cannot be rolled any more (3 Mines in play: a 2 can no longer be
// rolled). Seat 0 is the pointer. Its 2 is on the Power Plant 'p'; its 3, 4 and 5 are on other buildings.
const B_PIECES = (): BoardPiece[] => [
  building('p', 'powerPlant', 0, 2, 3, 0), building('f3', 'plateFact', 0, 3, 0, 2), building('f4', 'sphereFact', 0, 4, -2, 2),
  building('f5', 'plateFact', 0, 5, -2, 0), building('o', 'plateFact', 1, 3, 0, -2),
];
const B_HAND = [1, 6, 7, 8, 9, 10];

/** The 2 can be upgraded now: a 4 is back in the tray and 3 upgrades are left. */
export function caseSkippedCanUpgrade(): GameState {
  return roundEndState(B_PIECES(), [{ hand: [1, 4, ...B_HAND.slice(1)], freeUpgrades: 3 }, {}], { mines: 3 });
}

/** (a) The 3 upgrades reach a 5 at most; 3, 4 and 5 are on other buildings. */
export function caseSkippedOutOfReach(): GameState {
  return roundEndState(B_PIECES(), [{ hand: B_HAND, freeUpgrades: 3 }, {}], { mines: 3 });
}

/** (b) The upgrades are used. */
export function caseSkippedUsed(): GameState {
  return roundEndState(B_PIECES(), [{ hand: [1, 4, ...B_HAND.slice(1)], freeUpgrades: 0 }, {}], { mines: 3 });
}
