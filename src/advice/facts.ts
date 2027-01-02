// Facts the tutor states, read from a game state through the engine's own functions and the bots'
// read-only board analysis. Nothing here decides what is legal or what is good: it only says what
// is true (the dice odds of a Control Module, what feeds an input, who holds a Bonus Tesseract).

import type { BoardPiece, GameState, Material, PieceType, PlayerId } from '../engine/state';
import { BONUS_THRESHOLDS, INVENTORY_CAP, MATERIAL_VALUES, pieceTemplate } from '../engine/config';
import { makeBuffers } from '../engine/rules/pieces';
import { canLoadMaterial } from '../engine/rules/recipes';
import { longestBeltChain } from '../engine/rules/beltWeaver';
import { tesseractCount } from '../engine/rules/scoring';
import { sumDistribution } from '../bots/styles/dice';
import { PRODUCT, feedAt, isBuilding, myModules, owns, pointsWithRole, type Feed } from '../bots/styles/analysis';
import { BUILDING_NAME, MATERIAL_NAME } from '../session/describe';
import { amountOf, andList, materialPlural, someOf } from '../play/words';

export { BUILDING_NAME, MATERIAL_NAME, amountOf, andList, materialPlural, someOf };

export type Names = (id: PlayerId) => string;

export function namesFrom(list: readonly string[] | undefined): Names {
  return (id) => {
    const n = list?.[id];
    return n && n.trim() ? n : `Player ${id + 1}`;
  };
}

// ── Dice ──────────────────────────────────────────────────────────────────────

/** How many of the 6^dice equally likely rolls of `mines` dice sum to `module`. */
export function waysToRoll(module: number, mines: number): number {
  const dice = Math.max(1, mines);
  const p = sumDistribution(dice)[module] ?? 0;
  return Math.round(p * 6 ** dice);
}

/** 6, 36 or 216: every possible roll of one die per Mine. */
export function allRolls(mines: number): number {
  return 6 ** Math.max(1, mines);
}

/** "1 roll in 6", "6 of 36 rolls", "27 of 216 rolls"; "no roll" when it can never come up. */
export function oddsWords(module: number, mines: number): string {
  const w = waysToRoll(module, mines);
  if (w === 0) return 'no roll';
  if (Math.max(1, mines) === 1) return `1 roll in 6`;
  return `${w} of ${allRolls(mines)} rolls`;
}

/** "Control Module 7 runs on 6 of 36 rolls" / "... can never be rolled with 3 Mines". */
export function moduleOdds(module: number, mines: number): string {
  if (waysToRoll(module, mines) === 0) return `Control Module ${module} can never be rolled with ${mineWords(mines)}`;
  return `Control Module ${module} runs on ${oddsWords(module, mines)}`;
}

export function mineWords(n: number): string {
  return n === 1 ? '1 Mine' : `${n} Mines`;
}

export function diceWords(n: number): string {
  return n === 1 ? 'one die' : n === 2 ? 'two dice' : `${n} dice`;
}

// ── Pieces and players ────────────────────────────────────────────────────────

export function pieceOf(state: GameState, id: string | undefined): BoardPiece | undefined {
  return id === undefined ? undefined : state.board.find(p => p.id === id);
}

/** "Plate Factory", "Mine", "blank tile". */
export function nameOf(type: PieceType): string {
  return BUILDING_NAME[type];
}

/** "your Plate Factory", or "the Plate Factory" when it is not (only) yours. */
export function yourName(p: BoardPiece, me: PlayerId): string {
  return `${owns(p, me) ? 'your' : 'the'} ${nameOf(p.type)}`;
}

/** Buildings (not Mines, not blanks) a player holds a claim on. */
export function buildingsOf(state: GameState, who: PlayerId): BoardPiece[] {
  return state.board.filter(p => isBuilding(p) && owns(p, who));
}

/** The highest Control Module a player has on the board (0 when none). */
export function topModule(state: GameState, who: PlayerId): number {
  let m = 0;
  for (const p of state.board) for (const c of p.claims) if (c.ownerId === who) m = Math.max(m, c.controlModule);
  return m;
}

export function myModulesOn(p: BoardPiece, me: PlayerId): number[] {
  return myModules(p, me);
}

/** What a factory makes, or null (Power Plant, blank, Mine). */
export function productOf(type: PieceType): Material | null {
  return PRODUCT[type] ?? null;
}

/** Whether a building of `type` can take `m` into an empty input (some recipe uses it). */
export function accepts(type: PieceType, m: Material): boolean {
  if (type === 'powerPlant') return m !== 'tesseract';
  const n = type === 'sphereFact' ? 2 : type === 'tesseractFact' ? 3 : 1;
  return canLoadMaterial(type, new Array<Material | null>(n).fill(null), m);
}

/** "Ore → Plate", "Ore + Plate or 2 Plates → Sphere". */
export function recipeWords(type: PieceType): string {
  switch (type) {
    case 'plateFact': return 'Ore → Plate';
    case 'sphereFact': return 'Ore + Plate, or 2 Plates → Sphere';
    case 'tesseractFact': return 'three of Ore, Plate, and Sphere with at least one Sphere → Tesseract';
    case 'powerPlant': return 'Power Tokens (more with an Ore, Plate, or Sphere in its input)';
    default: return '';
  }
}

export function worth(m: Material): number {
  return MATERIAL_VALUES[m];
}

/** How many more of `m` fit under the limit of 6. */
export function roomFor(inv: Readonly<Record<Material, number>>, m: Material): number {
  return Math.max(0, INVENTORY_CAP - inv[m]);
}

// ── Feeds ─────────────────────────────────────────────────────────────────────

/** "Ore from a Mine", "Plates from your Plate Factory". */
export function feedWords(state: GameState, f: Feed, me: PlayerId): string {
  const src = pieceOf(state, f.fromPieceId);
  if (!src || src.type === 'mine') return `${materialPlural(f.material)} from a Mine`;
  return `${materialPlural(f.material)} from ${yourName(src, me)}`;
}

/** Every input point of `piece` with what reaches it (judged as if `me` owned it). */
export function inputsOf(state: GameState, piece: BoardPiece, me: PlayerId): Array<{ pos: number; feed: Feed | null }> {
  return pointsWithRole(piece, 'input_buffer').map(pos => ({ pos, feed: feedAt(state, piece, pos, me) }));
}

/** The feeds of `piece`'s inputs that bring a material its recipes can use. */
export function usefulFeeds(state: GameState, piece: BoardPiece, me: PlayerId): Feed[] {
  return inputsOf(state, piece, me).flatMap(x => (x.feed && accepts(piece.type, x.feed.material) ? [x.feed] : []));
}

/** Input keys (piece:pos) of `me`'s buildings that something reaches. */
export function fedInputKeys(state: GameState, me: PlayerId): Map<string, Feed> {
  const out = new Map<string, Feed>();
  for (const b of buildingsOf(state, me)) {
    for (const { pos, feed } of inputsOf(state, b, me)) if (feed && accepts(b.type, feed.material)) out.set(`${b.id}:${pos}`, feed);
  }
  return out;
}

/** A copy of `state` where `pieceId` also carries a claim of `me` (judging a building before it is claimed). */
export function asIfClaimed(state: GameState, pieceId: string, me: PlayerId): GameState {
  return {
    ...state,
    board: state.board.map(p => (p.id === pieceId && !owns(p, me) ? { ...p, claims: [...p.claims, { ownerId: me, controlModule: 0 }] } : p)),
  };
}

/** A hypothetical piece at a spot, claimed by `me` (for judging spaces without applying moves). */
export function hypotheticalPiece(type: PieceType, coord: { q: number; r: number }, rotation: number, me: PlayerId): BoardPiece {
  const bufs = makeBuffers(type);
  return { id: '__tutor', type, coord, rotation, claims: isBuildingType(type) ? [{ ownerId: me, controlModule: 0 }] : [], input: bufs.input, output: bufs.output };
}

export function isBuildingType(type: PieceType): boolean {
  return type !== 'mine' && type !== 'blank';
}

/** The connection points of a piece type with a role, from the config template. */
export function pointsOfType(type: PieceType, role: string): number[] {
  return pieceTemplate({ type, id: '__tutor' }).points.filter(pt => pt.enabled && pt.role === role).map(pt => pt.position);
}

// ── Bonus Tesseracts ──────────────────────────────────────────────────────────

export type BonusKind = 'investor' | 'beltWeaver' | 'factoryEmpire';
export const BONUS_KINDS: readonly BonusKind[] = ['investor', 'factoryEmpire', 'beltWeaver'];
export const BONUS_NAME: Record<BonusKind, string> = {
  investor: 'The Investor',
  beltWeaver: 'Belt Weaver',
  factoryEmpire: 'Factory Empire',
};

export function holderOf(state: GameState, kind: BonusKind): PlayerId | null {
  return state.players.find(p => p.bonusTesseracts[kind])?.id ?? null;
}

export function tesseractsOf(state: GameState, who: PlayerId): number {
  return tesseractCount(state, who);
}

export function chainOf(state: GameState, who: PlayerId): number {
  return longestBeltChain(state, who);
}

/** The best value among the other players of a per-player measure, with who has it. */
export function bestOther(state: GameState, me: PlayerId, measure: (who: PlayerId) => number): { who: PlayerId | null; value: number } {
  let best = { who: null as PlayerId | null, value: 0 };
  for (const p of state.players) {
    if (p.id === me) continue;
    const v = measure(p.id);
    if (v > best.value) best = { who: p.id, value: v };
  }
  return best;
}

/** Bonus Tesseracts that change hands between `before` and `after`, as seen by `me`. */
export function bonusChanges(before: GameState, after: GameState, me: PlayerId): {
  gained: Array<{ kind: BonusKind; from: PlayerId | null }>;
  lost: Array<{ kind: BonusKind; to: PlayerId | null }>;
} {
  const gained: Array<{ kind: BonusKind; from: PlayerId | null }> = [];
  const lost: Array<{ kind: BonusKind; to: PlayerId | null }> = [];
  for (const kind of BONUS_KINDS) {
    const was = before.players[me]?.bonusTesseracts[kind] ?? false;
    const now = after.players[me]?.bonusTesseracts[kind] ?? false;
    if (!was && now) gained.push({ kind, from: holderOf(before, kind) });
    if (was && !now) lost.push({ kind, to: holderOf(after, kind) });
  }
  return { gained, lost };
}

/** The sentence for a Bonus Tesseract gained by a move (`after`: the state the move leads to). */
export function gainedWords(kind: BonusKind, from: PlayerId | null, after: GameState, me: PlayerId, names: Names): string {
  const name = BONUS_NAME[kind];
  const taken = from !== null && from !== me ? ` from ${names(from)}` : '';
  switch (kind) {
    case 'factoryEmpire':
      return `This makes ${buildingsOf(after, me).length} buildings: you take ${name}, a Bonus Tesseract${taken}.`;
    case 'investor':
      return `Control Module ${topModule(after, me)} is then the highest on the table: you take ${name}, a Bonus Tesseract${taken}.`;
    case 'beltWeaver':
      return `Your longest belt chain becomes ${chainOf(after, me)} belts: you take ${name}, a Bonus Tesseract${taken}.`;
  }
}

/** The sentence for a Bonus Tesseract a move gives away. */
export function lostWords(kind: BonusKind, to: PlayerId | null, names: Names): string {
  return `Note: you lose ${BONUS_NAME[kind]}${to !== null ? ` to ${names(to)}` : ''}.`;
}

export { BONUS_THRESHOLDS };
