// Where a Teleporter stands on the themes' pieces: their inputs and outputs are curves (Stub.path in
// src/themes/lib/types.ts) that cross the tile's edge square to it, and it stands on the straight part,
// facing in. The printed set keeps its own places, on the printed bars (layout.ts teleporterPlacement).

import { kindOf, pieceInfo } from '../../themes/lib/pieceInfo';
import { PORTAL, TELEPORTER_SCALE, TILE_TOP, modelToWorld, piecePlacement, type BufferPiece } from '../layout';
import { PRINTED_PLACES, type Places } from '../places';

/** The places of a Teleporter and its portal on a theme's pieces; `y`: the height of its foot. */
export function stubPlaces(y = TILE_TOP): Pick<Places, 'teleporter' | 'portal'> {
  const teleporter = (piece: BufferPiece, buffer: 'input' | 'output', slot: number): ReturnType<Places['teleporter']> => {
    const stub = pieceInfo(kindOf(piece)).stubs.find(s => s.kind === buffer && s.slot === slot);
    if (!stub) return { ...PRINTED_PLACES.teleporter(piece, buffer, slot), y };
    const pl = piecePlacement(piece), w = modelToWorld(pl, stub.teleporter.x, stub.teleporter.z);
    return { x: w.x, y, z: w.z, yaw: pl.yaw + stub.teleporter.yaw };
  };
  return {
    teleporter,
    portal(piece, buffer, slot) {
      const t = teleporter(piece, buffer, slot), d = PORTAL.faceX * TELEPORTER_SCALE;
      return { x: t.x + Math.cos(t.yaw) * d, y: y + PORTAL.centreY * TELEPORTER_SCALE, z: t.z - Math.sin(t.yaw) * d };
    },
  };
}

/** The places of the chit-board themes: the printed set's, but for the Teleporters. */
export const CHIT_PLACES: Places = { ...PRINTED_PLACES, ...stubPlaces() };
