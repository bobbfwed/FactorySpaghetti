// Belt Weaver bonus metric: the longest unbroken chain of a player's belts.
//
// RULES.md: a chain follows the way material travels (RULES_CHANGES.md #60).
//   - A LINK is an unbroken run of the player's belts, joined end to end across shared piece
//     edges (the same seam geometry as flow.ts), whose one end faces a SOURCE and whose other end
//     faces an INPUT. A source is a Mine's ore exit or the output of a building the player has
//     claimed; an input is an input of a building the player has claimed. A run with any other
//     shape counts for nothing: a loose end, source to source, input to input, or an end facing a
//     building the player has not claimed (an unclaimed one, or one reserved for another player,
//     the dead end of #38).
//   - A CHAIN is one link, or several links in a row: when a link ends at the input of a building,
//     the chain passes through that building, input to output (the building is not counted), and
//     on through every building of the player's whose input that output touches directly (no belt
//     between, the direct contact of flow.ts), and the next link starts at the output of the last
//     of them. It never passes from one input of a building to another input, and never through a
//     Mine. A building is passed at most once.
//   - The chain's length is the number of belts in its links; it always ends with a link, so
//     buildings touching at its very end add nothing.
// A Teleporter breaks the chain where it sits, as it cuts its buffer off from belts and direct contact
// in the flow (#53, per input #55; teleporterCutsOff): a run out of an output carrying one, or into
// an input carrying one, is no link, and such an output passes nothing on. A building whose inputs
// are all teleported still starts a chain at its output. Material must be able to travel along it.
// So also: a run is a link only if the building it ends at can ever take the material its source
// gives (Ore from a Mine, a factory's product), judged by the recipe table alone (canLoadMaterial
// with every input empty, as the flow uses it), never by what lies in the inputs now; the same holds
// for buildings touching directly. A Plate Factory's output into a Plate Factory's input is no link.
//
// Implementation: each belt end is classified by what faces it; belts of one player join only
// end to end (one belt per connection point), so runs are paths (or loops, which have no ends).
// The runs that are links are then chained through the player's buildings by a depth-first search.

import type { BoardPiece, GameState, Material, PlayerId } from '../state';
import { FACTORY_RECIPES, pieceTemplate } from '../config';
import { adjAt, directFlowAllowed, getRole, inputIndexAt, teleporterCutsOff } from './flow';
import { canLoadMaterial } from './recipes';

/** The material a source gives: Ore from a Mine, a factory's product; null for anything else. */
function materialOf(piece: BoardPiece): Material | null {
  if (piece.type === 'mine') return 'ore';
  return FACTORY_RECIPES[piece.type]?.product ?? null;
}

/**
 * Whether `piece` can ever take `material` into an input: some recipe of its type uses it (judged
 * with its inputs empty, by the flow's canLoadMaterial). Exported for the bots' Belt Weaver plans.
 */
export function canEverTake(piece: BoardPiece, material: Material | null): boolean {
  if (material === null) return false;
  const slots = pieceTemplate(piece).points.filter(p => p.role === 'input_buffer').map((): Material | null => null);
  return slots.length > 0 && canLoadMaterial(piece.type, slots, material);
}

const MAX_DFS_STEPS = 200_000; // safety cap for pathological belt graphs

/** What one end of a belt faces across the seam. */
type End =
  | { readonly kind: 'belt'; readonly belt: number }        // another belt of the same player
  | { readonly kind: 'source'; readonly pieceId: string }   // a Mine ore exit or the output of the player's building
  | { readonly kind: 'input'; readonly pieceId: string }    // an input of the player's building
  | { readonly kind: 'none' };                              // loose, dead end, or anything else

/** A run of belts from a source to an input. `fromBuilding` is the building whose output feeds it (null for a Mine). */
interface Link { readonly fromBuilding: string | null; readonly to: string; readonly belts: number }

export function longestBeltChain(state: GameState, playerId: PlayerId): number {
  const belts = state.belts.filter(b => b.ownerId === playerId);
  if (belts.length === 0) return 0;

  const pieceById = new Map(state.board.map(p => [p.id, p]));
  const mine = (p: BoardPiece): boolean =>
    p.type !== 'mine' && p.type !== 'blank' && p.claims.some(c => c.ownerId === playerId);
  // An input carrying a Teleporter takes nothing from a belt or a touching output (#53, #55).
  const inputCut = (piece: BoardPiece, pos: number): boolean => teleporterCutsOff(piece, 'input', inputIndexAt(piece, pos));
  const key = (pieceId: string, pos: number): string => `${pieceId}:${pos}`;
  const beltAt = new Map<string, number>(); // connection point → index of the belt lying there
  belts.forEach((b, i) => { beltAt.set(key(b.pieceId, b.fromPoint), i); beltAt.set(key(b.pieceId, b.toPoint), i); });

  const endAt = (piece: BoardPiece, pos: number): End => {
    const adj = adjAt(piece.coord, piece.rotation ?? 0, pos, state.board);
    if (!adj) return { kind: 'none' };
    const role = getRole(adj.piece, adj.pos);
    if (role === 'belt') {
      const other = beltAt.get(key(adj.piece.id, adj.pos));
      return other === undefined ? { kind: 'none' } : { kind: 'belt', belt: other };
    }
    if (role === 'ore_output') return { kind: 'source', pieceId: adj.piece.id };
    if (role === 'input_buffer' && mine(adj.piece) && !inputCut(adj.piece, adj.pos)) return { kind: 'input', pieceId: adj.piece.id };
    if (role === 'output_buffer' && mine(adj.piece) && !teleporterCutsOff(adj.piece, 'output')) return { kind: 'source', pieceId: adj.piece.id };
    return { kind: 'none' };
  };

  const ends: Array<readonly [End, End]> = belts.map(b => {
    const piece = pieceById.get(b.pieceId);
    return piece ? [endAt(piece, b.fromPoint), endAt(piece, b.toPoint)] as const : [{ kind: 'none' }, { kind: 'none' }] as const;
  });

  // ── Runs: belts joined end to end. Collect each group; a link has exactly one source end and one input end. ──
  const links: Link[] = [];
  const seen = new Set<number>();
  for (let start = 0; start < belts.length; start++) {
    if (seen.has(start)) continue;
    const group: number[] = [start];
    seen.add(start);
    for (let i = 0; i < group.length; i++) {
      for (const e of ends[group[i]!]!) {
        if (e.kind === 'belt' && !seen.has(e.belt)) { seen.add(e.belt); group.push(e.belt); }
      }
    }
    // Joins are read from both sides, so a belt facing a belt of the group is inside it.
    const outer = group.flatMap(i => ends[i]!).filter(e => e.kind !== 'belt');
    if (outer.length !== 2) continue; // a loop of belts has no ends
    const src = outer.find(e => e.kind === 'source');
    const dst = outer.find(e => e.kind === 'input');
    if (!src || !dst || src.kind !== 'source' || dst.kind !== 'input') continue;
    const fromPiece = pieceById.get(src.pieceId);
    const toPiece = pieceById.get(dst.pieceId);
    if (!fromPiece || !toPiece || !canEverTake(toPiece, materialOf(fromPiece))) continue; // nothing could travel along it
    links.push({ fromBuilding: fromPiece && fromPiece.type !== 'mine' ? fromPiece.id : null, to: dst.pieceId, belts: group.length });
  }
  if (links.length === 0) return 0;

  // The building of the player's whose input `piece`'s output touches directly, if any (flow.ts's direct contact).
  // A Teleporter on that output, or on the input it touches, passes nothing on; nor does an input that can never take the product.
  const touchedByOutput = (piece: BoardPiece): BoardPiece | null => {
    if (teleporterCutsOff(piece, 'output')) return null;
    for (const pt of pieceTemplate(piece).points) {
      if (pt.role !== 'output_buffer') continue;
      const adj = adjAt(piece.coord, piece.rotation ?? 0, pt.position, state.board);
      if (adj && getRole(adj.piece, adj.pos) === 'input_buffer' && mine(adj.piece) && !inputCut(adj.piece, adj.pos)
        && directFlowAllowed(piece, adj.piece) && canEverTake(adj.piece, materialOf(piece))) return adj.piece;
    }
    return null;
  };

  // ── Chains: from the input a link ends at, through the player's buildings to the output the next link starts at. ──
  const leaving = new Map<string, number[]>(); // building → links that start at its output
  links.forEach((l, i) => {
    if (l.fromBuilding === null) return;
    if (!leaving.has(l.fromBuilding)) leaving.set(l.fromBuilding, []);
    leaving.get(l.fromBuilding)!.push(i);
  });

  let best = 0;
  let steps = 0;
  const usedLinks = new Set<number>();
  const passed = new Set<string>();
  const dfs = (li: number, length: number): void => {
    if (length > best) best = length;
    if (++steps > MAX_DFS_STEPS) return;
    // Pass through the building the link reached and every building of the player's touching on from it.
    const through: string[] = [];
    let cur: BoardPiece | undefined = pieceById.get(links[li]!.to);
    let open = true;
    while (cur) {
      if (passed.has(cur.id)) { open = false; break; } // a building is passed at most once
      passed.add(cur.id);
      through.push(cur.id);
      const next = touchedByOutput(cur);
      if (!next) break;
      cur = next;
    }
    const last = through[through.length - 1];
    if (open && last !== undefined) {
      for (const next of leaving.get(last) ?? []) {
        if (usedLinks.has(next)) continue;
        usedLinks.add(next);
        dfs(next, length + links[next]!.belts);
        usedLinks.delete(next);
      }
    }
    for (const id of through) passed.delete(id);
  };
  for (let i = 0; i < links.length && steps <= MAX_DFS_STEPS; i++) {
    usedLinks.add(i);
    dfs(i, links[i]!.belts);
    usedLinks.delete(i);
  }
  return best;
}
