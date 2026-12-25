// Writes the two boards of the design viewer that are real games (not part of the build):
//   board.json  a mid-game board of about 30 pieces: 4 players, all three Mines
//   late.json   the dense late board of src/play/__tests__/spaghettiFixture.ts
// Run from the repo root:  npx vite-node dev/designs/boards/make.ts
//
// The boards are stored, not worked out in the page, so every design is always compared on exactly
// the same table, whatever later happens to the rules or the bots.
//
// The mid-game board: Hard Bots play through the engine; at the start of a player's actions step
// that player may be handed material or belts (an edit of the state, as in spaghettiFixture.ts) and
// then buys a Mine, sets a Teleporter or lays a route with ordinary moves that applyAction accepts.
// Nothing is written onto the board by hand.

import { writeFileSync } from 'node:fs';
import { applyAction, createGame, legalActions, type Action, type GameState, type PlayerId } from '../../../src/engine';
import { ROUND_END_CARD } from '../../../src/engine/config';
import { playersOverHandLimit } from '../../../src/engine/rules/handLimit';
import { createRng, nextIntBelow, type RngState } from '../../../src/engine/rng';
import { tableBot } from '../../../src/bots/greedyBot';
import { diceRngFromSeed, rollDice } from '../../../src/session/dice';
import { planRoute, reachableEnds, routeEnds, type Seg } from '../../../src/play/route';
import { buildSpaghetti } from '../../../src/play/__tests__/spaghettiFixture';
import type { BoardFile } from '../lib/boards';

const actorOf = (g: GameState): PlayerId => (playersOverHandLimit(g)[0] ?? g.pendingFactoryOps[0]?.ownerId) ?? g.turnOrder[g.activePlayerIndex]!;
const quiet = (g: GameState): boolean => g.phase === 'actions' && g.pendingFactoryOps.length === 0 && g.overstockPieces.length === 0 && !g.gameOver;
const tele = (g: GameState): number => g.board.reduce((n, b) => n + [...(b.input?.teleporters ?? []), ...(b.output?.teleporters ?? [])].filter(x => x !== null).length, 0);

/** Only what is drawn: the board, the belts, the meeples and the number of Mines. */
function pack(g: GameState, note: string): BoardFile {
  return {
    note, mineCount: g.mineCount, board: g.board, belts: g.belts,
    players: g.players.map(p => ({ id: p.id, meepleOnPieceId: p.meepleOnPieceId, meepleSlotIndex: p.meepleSlotIndex })),
  };
}

type Patch = Partial<Pick<GameState['players'][number], 'inventory' | 'beltsRemaining'>>;
const patch = (g: GameState, p: PlayerId, x: Patch): GameState => ({ ...g, players: g.players.map(q => (q.id === p ? { ...q, ...x } : q)) });

/** One move of a kind, made by the player with a full store for the moment; the store goes back after. */
function handed(g: GameState, p: PlayerId, type: Action['type'], choose: (xs: Action[]) => Action | undefined): GameState | null {
  const was = g.players[p]!.inventory;
  const rich = patch(g, p, { inventory: { ore: 9, plate: 9, sphere: 9, tesseract: was.tesseract } });
  const a = choose(legalActions(rich, p).filter(x => x.type === type));
  if (!a) return null;
  const r = applyAction(rich, a);
  return r.ok ? patch(r.state, p, { inventory: was }) : null;
}

function route(g: GameState, p: PlayerId, rng: RngState, max: number): [GameState | null, RngState] {
  let r = rng, best: Seg[] | null = null, score = 0;
  const starts = routeEnds(g, p);
  for (let i = 0; i < 14 && starts.length > 0; i++) {
    const [a, r1] = nextIntBelow(r, starts.length); r = r1;
    const ends = reachableEnds(g, p, starts[a]!);
    for (let j = 0; j < 10 && ends.length > 0; j++) {
      const [b, r2] = nextIntBelow(r, ends.length); r = r2;
      const segs = planRoute(g, p, starts[a]!, ends[b]!);
      if (!segs || segs.length < 2 || segs.length > max) continue;
      const on = segs.filter(s => g.board.find(x => x.id === s.pieceId)?.type !== 'blank').length;
      const v = segs.length + 3 * on;
      if (v > score) { best = segs; score = v; }
    }
  }
  if (!best) return [null, r];
  const have = g.players[p]!.beltsRemaining;
  let s = patch(g, p, { beltsRemaining: have + best.length });
  for (const seg of best) {
    const x = applyAction(s, { type: 'PLACE_BELT', pieceId: seg.pieceId, fromPoint: seg.from, toPoint: seg.to });
    if (!x.ok) return [null, r];
    s = x.state;
  }
  return [patch(s, p, { beltsRemaining: have }), r];
}

function midGame(seed: number): GameState | null {
  let g = createGame(seed, 4), dice = diceRngFromSeed(seed), rng = createRng(seed * 31 + 7);
  const done = new Set<string>();
  const once = (k: string): boolean => { if (done.has(k)) return false; done.add(k); return true; };
  for (let i = 0; i < 3000 && !g.gameOver; i++) {
    const p = actorOf(g);
    if (quiet(g) && p === g.turnOrder[g.activePlayerIndex]) {
      if (g.board.length >= 30 && g.mineCount === 3 && g.belts.length >= 24) return g;
      const key = `${g.round}:${p}`;
      let n: GameState | null = null;
      // Mines 2 and 3 early, as near the first as the engine lets them lie.
      if (((g.mineCount === 1 && g.board.length >= 19) || (g.mineCount === 2 && g.board.length >= 23)) && once(`${key}m`)) {
        const far = (a: Action): number => (a.type === 'BUY_MINE' ? Math.abs(Math.hypot(a.coord.q + a.coord.r / 2, a.coord.r * 0.87) - 2.4) : 99);
        n = handed(g, p, 'BUY_MINE', xs => [...xs].sort((a, b) => far(a) - far(b))[0]);
      }
      if (!n && g.board.length >= 22 && tele(g) < 4 && once(`${key}t`)) n = handed(g, p, 'PLACE_TELEPORTER', xs => xs[(i * 7) % Math.max(1, xs.length)]);
      if (!n && g.board.length >= 21 && g.belts.length < 34 && once(`${key}r`)) [n, rng] = route(g, p, rng, 6);
      if (n) { g = n; continue; }
    }
    let a = tableBot(g, p);
    if (a.type === 'ROLL_DICE') { const [rolls, next] = rollDice(dice, g.mineCount); dice = next; a = { type: 'ROLL_DICE', rolls }; }
    const r = applyAction(g, a);
    if (!r.ok) return null;
    g = r.state;
  }
  return null;
}

/** How much a board shows: every kind of piece, belts on buildings, Teleporters, meeples, material; and how compact it is. */
function worth(g: GameState): number {
  const kinds = new Set(g.board.map(b => (b.type === 'mine' ? b.id : b.type)));
  const n = (t: string): number => g.board.filter(b => b.type === t).length;
  const onBuildings = g.belts.filter(b => g.board.find(x => x.id === b.pieceId)?.type !== 'blank').length;
  const mat = g.board.reduce((s, b) => s + [...(b.input?.slots ?? []), ...(b.output?.slots ?? [])].filter(Boolean).length, 0);
  const owners = new Set(g.belts.map(b => b.ownerId)).size;
  const cx = g.board.reduce((s, b) => s + b.coord.q + b.coord.r / 2, 0) / g.board.length, cz = g.board.reduce((s, b) => s + b.coord.r * 0.87, 0) / g.board.length;
  const spread = Math.max(...g.board.map(b => Math.hypot(b.coord.q + b.coord.r / 2 - cx, b.coord.r * 0.87 - cz)));
  return (kinds.size === 8 ? 100 : 0) + 6 * Math.min(2, n('tesseractFact')) + 4 * Math.min(4, n('sphereFact')) + 2 * Math.min(8, onBuildings) + 2 * Math.min(6, mat)
    + 3 * Math.min(4, tele(g)) + 3 * g.players.filter(p => p.meepleOnPieceId).length + 5 * owners - 6 * spread - Math.max(0, g.board.length - 34) * 3;
}

const was = ROUND_END_CARD.enabled;
ROUND_END_CARD.enabled = false; // as in the spaghetti fixture: the bots' play does not depend on it
let best: { g: GameState; seed: number; v: number } | null = null;
for (let seed = 1; seed <= 120; seed++) {
  const g = midGame(seed);
  if (!g) continue;
  const v = worth(g);
  if (!best || v > best.v) best = { g, seed, v };
}
ROUND_END_CARD.enabled = was;
if (!best) throw new Error('no mid-game board found');
const kinds = (g: GameState): string => {
  const m = new Map<string, number>();
  for (const b of g.board) { const k = b.type === 'mine' ? b.id : b.type; m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m].map(([k, n]) => `${k} ${n}`).join(', ');
};
const say = (name: string, g: GameState): void => console.log(`${name}: ${g.board.length} pieces (${kinds(g)}), ${g.belts.length} belts, ${tele(g)} Teleporters, ${g.players.filter(p => p.meepleOnPieceId).length} meeples`);
const out = 'dev/designs/boards';
writeFileSync(`${out}/board.json`, JSON.stringify(pack(best.g, `Mid-game board, seed ${best.seed}, made by make.ts`)));
say(`board.json (seed ${best.seed}, worth ${best.v.toFixed(1)})`, best.g);
const late = buildSpaghetti()!.room.game!;
writeFileSync(`${out}/late.json`, JSON.stringify(pack(late, 'The board of src/play/__tests__/spaghettiFixture.ts, made by make.ts')));
say('late.json', late);
