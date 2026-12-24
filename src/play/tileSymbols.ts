// The end of the round (owner's item 13): what can be done at each lit tile, as a short row of
// symbols, and the single "Run and collect" move. Everything comes from the moves legalActions
// lists for the local player (and, for a claim made to wait, from what it would list once the wait
// ends: roundEnd.ts waitingMoves); nothing here decides what is allowed.

import type { Action, CollectOutputAction, OperateBuildingAction } from '../engine/actions';
import type { GameState, PlayerId } from '../engine/state';
import { applyAction } from '../engine/reducer';
import { actionKey, legalFor } from './info';
import { needlessOreLoad } from './needlessLoad';
import { waitingMoves } from './roundEnd';

/** One kind of thing that can be done at a tile at the end of the round. */
export type TileSymbol = 'runCollect' | 'run' | 'collect' | 'load' | 'claim' | 'upgrade';

/** Most important first: the order of the symbols in a row and of the menu entries they mark. */
export const SYMBOL_ORDER: readonly TileSymbol[] = ['runCollect', 'run', 'collect', 'claim', 'upgrade', 'load'];

/** The words of each symbol (the row's accessible name and the guide's key). */
export const SYMBOL_WORDS: Record<TileSymbol, string> = {
  runCollect: 'run and collect', run: 'run', collect: 'collect', load: 'load', claim: 'claim', upgrade: 'upgrade',
};

/** At most this many symbols in a row; more are shown as a "+". */
export const MAX_SYMBOLS = 4;

export interface TileSymbolRow {
  readonly pieceId: string;
  /** What can be done there now, most important first (at most MAX_SYMBOLS). */
  readonly symbols: TileSymbol[];
  /** A claim the player could make once an earlier player has claimed or finished (shown dimmed). */
  readonly waiting: TileSymbol[];
  /** More could be done than the row shows. */
  readonly more: boolean;
}

// ── Run and collect ────────────────────────────────────────────────────────────

const collectCache = new WeakMap<GameState, Map<string, CollectOutputAction | null>>();

/**
 * The collect that would follow this run of the meeple's building: the engine's own answer (the
 * run applied to the state, then the moves listed for the player after it). Null when the run is
 * refused, or nothing is listed to collect afterwards (an output teleporter sends the product to the
 * player's materials; the limit of 6 would leave it in the output).
 */
export function collectAfterRun(g: GameState, me: PlayerId, run: OperateBuildingAction): CollectOutputAction | null {
  let m = collectCache.get(g);
  if (!m) { m = new Map(); collectCache.set(g, m); }
  const k = `${me}|${actionKey(run)}`;
  const hit = m.get(k);
  if (hit !== undefined) return hit;
  let out: CollectOutputAction | null = null;
  const r = applyAction(g, run);
  if (r.ok) {
    out = legalFor(r.state, me).find((a): a is CollectOutputAction => a.type === 'COLLECT_OUTPUT' && a.pieceId === run.pieceId) ?? null;
  }
  m.set(k, out);
  return out;
}

/** The meeple's-building runs listed now (not the answers to a roll's activation). */
function runsOn(legal: readonly Action[], pieceId: string): OperateBuildingAction[] {
  return legal.filter((a): a is OperateBuildingAction => a.type === 'OPERATE_BUILDING' && a.pieceId === pieceId && a.ownerId === undefined);
}

/** Whether "Run and collect" applies to this building: some listed run is followed by a collect. */
export function runCollectApplies(g: GameState, me: PlayerId, legal: readonly Action[], pieceId: string): boolean {
  return runsOn(legal, pieceId).some(a => collectAfterRun(g, me, a) !== null);
}

// ── The symbols per tile ─────────────────────────────────────────────────────

/**
 * The symbol rows of the local player's round-end steps: one per building where `legal` lists
 * something to do (and one per building a waiting claim could take later). Empty outside the
 * round end and when nothing is listed (another player's turn one at a time, or finished).
 */
export function tileSymbols(g: GameState, me: PlayerId | null, legal: readonly Action[]): TileSymbolRow[] {
  if (me === null || g.phase !== 'roundEnd' || g.gameOver || legal.length === 0) return [];
  const by = new Map<string, Set<TileSymbol>>();
  const add = (pieceId: string, s: TileSymbol): void => {
    let set = by.get(pieceId);
    if (!set) { set = new Set(); by.set(pieceId, set); }
    set.add(s);
  };
  for (const a of legal) {
    switch (a.type) {
      case 'CLAIM_BUILDING': add(a.pieceId, 'claim'); break;
      case 'UPGRADE_BUILDING': add(a.pieceId, 'upgrade'); break;
      // An Ore a Mine brings by itself is not worth pointing at (needlessLoad.ts).
      case 'LOAD_BUILDING_INPUT': if (!needlessOreLoad(g, me, a)) add(a.pieceId, 'load'); break;
      case 'COLLECT_OUTPUT': add(a.pieceId, 'collect'); break;
      case 'OPERATE_BUILDING': if (a.ownerId === undefined) add(a.pieceId, 'run'); break;
      default: break;
    }
  }
  // Run and collect: in place of the two when it applies.
  for (const [pieceId, set] of by) {
    if (set.has('run') && runCollectApplies(g, me, legal, pieceId)) { set.delete('run'); set.delete('collect'); set.add('runCollect'); }
  }
  const waitingOn = new Set(waitingMoves(g, me).claims.map(a => a.pieceId));
  const ids = [...new Set([...by.keys(), ...waitingOn])];
  return ids.map((pieceId): TileSymbolRow => {
    const all = SYMBOL_ORDER.filter(s => by.get(pieceId)?.has(s));
    const waiting: TileSymbol[] = waitingOn.has(pieceId) && !all.includes('claim') ? ['claim'] : [];
    const room = Math.max(0, MAX_SYMBOLS - waiting.length);
    return { pieceId, symbols: all.slice(0, room), waiting, more: all.length > room };
  });
}

/** "Plate Factory: upgrade, run and collect" (the row's accessible name); a waiting claim is said as such. */
export function symbolRowWords(building: string, row: TileSymbolRow, waitingWords = 'claim, waiting for an earlier player'): string {
  const parts = [...row.symbols.map(s => SYMBOL_WORDS[s]), ...row.waiting.map(() => waitingWords)];
  return `${building}: ${parts.join(', ')}${row.more ? ' and more' : ''}`;
}
