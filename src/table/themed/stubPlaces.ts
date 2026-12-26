// Where a Teleporter stands on the themes' pieces: their inputs and outputs are curves (Stub.path in
// src/themes/lib/types.ts) that cross the tile's edge square to it, and it stands on the straight part,
// facing in. The printed set keeps its own places, on the printed bars (layout.ts teleporterPlacement).

import { kindOf, pieceInfo } from '../../themes/lib/pieceInfo';
import type { SolidDesign, Stub } from '../../themes/lib/types';
import type { GameState } from '../../engine/state';
import type { FlowPoint } from '../flowPath';
import { POINT_INSET, PORTAL, TELEPORTER_SCALE, TILE_TOP, bufferSlotWorld, modelToWorld, piecePlacement, worldToAxial, type BufferPiece, type XZ } from '../layout';
import { pieceAt } from '../pick';
import { PRINTED_PLACES, type Places } from '../places';

/** The places of a Teleporter and its portal on a theme's pieces; `y`: the height of its foot; `spotOf`: the design's own places. */
export function stubPlaces(y = TILE_TOP, spotOf?: SolidDesign['teleporterSpot']): Pick<Places, 'teleporter' | 'portal'> {
  const stubOf = (piece: BufferPiece, buffer: 'input' | 'output', slot: number): Stub | undefined => pieceInfo(kindOf(piece)).stubs.find(s => s.kind === buffer && s.slot === slot);
  const teleporter = (piece: BufferPiece, buffer: 'input' | 'output', slot: number): ReturnType<Places['teleporter']> => {
    const stub = stubOf(piece, buffer, slot);
    if (!stub) return { ...PRINTED_PLACES.teleporter(piece, buffer, slot), y };
    const at = spotOf?.(pieceInfo(kindOf(piece)), stub) ?? stub.teleporter, pl = piecePlacement(piece), w = modelToWorld(pl, at.x, at.z);
    return { x: w.x, y, z: w.z, yaw: pl.yaw + at.yaw };
  };
  return {
    teleporter,
    portal(piece, buffer, slot) {
      const t = teleporter(piece, buffer, slot), stub = spotOf && stubOf(piece, buffer, slot), d = stub ? spotOf(pieceInfo(kindOf(piece)), stub).portal : PORTAL.faceX * TELEPORTER_SCALE;
      return { x: t.x + Math.cos(t.yaw) * d, y: y + PORTAL.centreY * TELEPORTER_SCALE, z: t.z - Math.sin(t.yaw) * d };
    },
  };
}

/**
 * A travelling material's way with its first stretch on the Mine laid along the curved way that is
 * drawn there (Track.points in src/themes/lib/types.ts). flowPath.ts goes straight from the pit to the
 * exit, as the printed rays do. Any other way comes back as it is.
 */
export function alongMineWay(game: Pick<GameState, 'board'>, path: readonly XZ[]): readonly FlowPoint[] {
  const from = path[0], next = path[1];
  if (!from || !next) return path;
  const cell = worldToAxial(from.x, from.z), mine = pieceAt(game.board, cell.q, cell.r);
  if (mine?.type !== 'mine') return path;
  const pit = bufferSlotWorld(mine, 'output', 0);
  if (Math.hypot(pit.x - from.x, pit.z - from.z) > 0.5) return path;
  const pl = piecePlacement(mine);
  // The next point is on the edge at the exit, or in the hole across it, where a belt begins.
  let best: XZ[] | null = null, near = POINT_INSET + 1;
  for (const t of pieceInfo(kindOf(mine)).tracks) {
    const e = t.points[t.points.length - 1]!, w = modelToWorld(pl, e.x, e.z), d = Math.hypot(w.x - next.x, w.z - next.z);
    if (d < near) { near = d; best = t.points.map(p => modelToWorld(pl, p.x, p.z)); }
  }
  return best ? [from, ...best, ...path.slice(1)] : path;
}

/** The places of the chit-board themes: the printed set's, but for the Teleporters and the Mines' ways. */
export const CHIT_PLACES: Places = { ...PRINTED_PLACES, ...stubPlaces(), flow: alongMineWay };
