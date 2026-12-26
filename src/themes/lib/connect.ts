// What the ends of the belts and the inputs and outputs of the buildings connect to, by the engine's
// own rules (src/engine/rules/flow.ts, and beltWeaver.ts for what a building can ever take): the one
// place the 3D themes ask. An end that connects to nothing is closed off with the theme's barrier
// (Parts.barrier): a barrier always means "these ends don't connect". There is no rule of its own here.

import type { Belt, BoardPiece, PlayerId } from '../../engine/state';
import { FACTORY_RECIPES } from '../../engine/config';
import { canEverTake } from '../../engine/rules/beltWeaver';
import { adjAt, directFlowAllowed, inputIndexAt, isReservedPoint, teleporterCutsOff } from '../../engine/rules/flow';
import { pointRole } from '../../table/layout';
import { kindOf, pieceInfo } from './pieceInfo';
import type { BeltEnd } from './types';

export interface Layout { readonly board: readonly BoardPiece[]; readonly belts: readonly Belt[] }
/** A belt's end, or an input or output, that connects to nothing: a connection position of a piece. */
export interface OpenEnd { readonly pieceId: string; readonly pos: number; readonly what: 'belt' | 'input' | 'output' }

export interface Join { readonly joins: BeltEnd['joins']; readonly belt: number | null; readonly piece: BoardPiece | null }
export interface Connections {
  /** What the end of `owner`'s belt at `pos` of `piece` is joined to; `belt`: the index of the belt there. */
  belt(piece: BoardPiece, pos: number, owner: PlayerId): Join;
  /** Nothing can come through the input or output at `pos` of `piece`. One with a Teleporter is in use, whatever lies there. */
  closed(piece: BoardPiece, pos: number, what: 'input' | 'output'): boolean;
}

/** Whether `to` can ever use what `from` makes, whatever lies in its inputs now. */
const usable = (from: BoardPiece, to: BoardPiece): boolean => canEverTake(to, FACTORY_RECIPES[from.type]?.product ?? null);

const NONE: Join = { joins: 'none', belt: null, piece: null };

/** Whether a Teleporter cuts the input or output at `pos` off from whatever lies across its edge. */
const cutOff = (piece: BoardPiece, pos: number, what: 'input' | 'output'): boolean =>
  (what === 'output' ? teleporterCutsOff(piece, 'output') : teleporterCutsOff(piece, 'input', inputIndexAt(piece, pos)));

export function connections({ board, belts }: Layout): Connections {
  const at = new Map<string, number>();
  belts.forEach((b, i) => { at.set(`${b.pieceId}:${b.fromPoint}`, i); at.set(`${b.pieceId}:${b.toPoint}`, i); });
  const across = (piece: BoardPiece, pos: number): { piece: BoardPiece; pos: number } | null => adjAt(piece.coord, piece.rotation ?? 0, pos, board);
  return {
    belt(piece, pos, owner): Join {
      const n = across(piece, pos);
      if (!n || isReservedPoint(n.piece, n.pos, owner)) return NONE;
      const i = at.get(`${n.piece.id}:${n.pos}`);
      // Belts of one player join.
      if (i !== undefined) return belts[i]!.ownerId === owner ? { joins: 'belt', belt: i, piece: n.piece } : NONE;
      const role = pointRole(n.piece, n.pos);
      if (role === 'ore_output') return { joins: 'ore', belt: null, piece: n.piece };
      if (role !== 'input_buffer' && role !== 'output_buffer') return NONE;
      const joins = role === 'input_buffer' ? 'input' : 'output';
      return cutOff(n.piece, n.pos, joins) ? NONE : { joins, belt: null, piece: n.piece };
    },
    closed(piece, pos, what): boolean {
      if (cutOff(piece, pos, what)) return false;
      const n = across(piece, pos);
      if (!n) return true;
      const i = at.get(`${n.piece.id}:${n.pos}`);
      if (i !== undefined) return isReservedPoint(piece, pos, belts[i]!.ownerId);
      const role = pointRole(n.piece, n.pos);
      if (role === 'ore_output') return what === 'output';
      if (role !== (what === 'input' ? 'output_buffer' : 'input_buffer')) return true;
      if (cutOff(n.piece, n.pos, what === 'input' ? 'output' : 'input')) return true;
      const [from, to] = what === 'input' ? [n.piece, piece] : [piece, n.piece];
      if (!usable(from, to)) return true;
      // A building nobody has claimed counts as one that could be joined, as it does for belts.
      return from.claims.length > 0 && to.claims.length > 0 && !directFlowAllowed(from, to);
    },
  };
}

/** Everything on a board that is to be closed off. */
export function openEnds(layout: Layout): OpenEnd[] {
  const c = connections(layout), pieces = new Map(layout.board.map(p => [p.id, p])), out: OpenEnd[] = [];
  for (const p of layout.board) for (const s of pieceInfo(kindOf(p)).stubs) if (c.closed(p, s.pos, s.kind)) out.push({ pieceId: p.id, pos: s.pos, what: s.kind });
  for (const b of layout.belts) {
    const p = pieces.get(b.pieceId);
    if (p) for (const pos of [b.fromPoint, b.toPoint]) if (c.belt(p, pos, b.ownerId).joins === 'none') out.push({ pieceId: p.id, pos, what: 'belt' });
  }
  return out;
}

/** The piece that lies across the edge at `pos` of `piece`, or null. */
export const pieceAcross = (piece: BoardPiece, pos: number, board: readonly BoardPiece[]): BoardPiece | null => adjAt(piece.coord, piece.rotation ?? 0, pos, board)?.piece ?? null;

/** Where the barrier stands on a piece of this kind: the connection position on its edge, and the turn (rotation.y) that has +z face out over it. */
export function barrierAt(kind: Parameters<typeof pieceInfo>[0], pos: number): { x: number; z: number; yaw: number } | null {
  const p = pieceInfo(kind).ports.find(q => q.pos === pos);
  return p ? { x: p.x, z: p.z, yaw: Math.atan2(p.nx, p.nz) } : null;
}
