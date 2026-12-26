// Regolith Colony: the ground plans of its buildings, and the ways in and out of them. Pure numbers:
// no drawing here.

import { stubWay } from '../lib/pieceInfo';
import type { P2, PieceBelt, PieceInfo, PieceKind, Stub } from '../lib/types';
import { ROOF } from './seats';
import { TOP, cutRect, moved, ngon, wayPath } from '../shared-colony/kit';

/** The Sphere Factory's dome. */
export const DOME = { r: 15.5, cy: TOP + 0.5 };

/** The Tesseract Factory's ground floor: ten walls. Those to the left and right face the ways in and out, which come in square to them: at 17 degrees and, where the slanted inputs arrive, 47. */
const TESSERACT_PLAN: readonly P2[] = [[19.87, 0], [16.8, 10.04], [9.87, 16.5], [-9.87, 16.5], [-16.8, 10.04], [-19.87, 0], [-16.8, -10.04], [-9.87, -16.5], [9.87, -16.5], [16.8, -10.04]].map(([x, z]) => ({ x: x!, z: z! }));
/**
 * Where the ways in and out meet the walls: [x, z, the direction they arrive in, degrees from +x
 * towards +z], square to the wall. By input slot, then the output. Not on the Plate Factory: straight in.
 */
const DOORS: Partial<Record<PieceKind, { readonly input: readonly (readonly [number, number, number])[]; readonly output?: readonly [number, number, number] }>> = {
  sphereFact: { input: [[-14.27, 5.91, -22.5], [-12.34, -9.3, 37]], output: [14.27, 5.91, 202.5] },
  tesseractFact: { input: [[-18.3, 5, -17], [-13.3, -13.27, 47], [-13.3, 13.27, -47]], output: [18.3, 5, 197] },
  powerPlant: { input: [[-10.7, 5, -25]] },
};
/** The ways in and out as paths from the edge to 16 mm inside the wall, in the order of `p.stubs`. */
const wayLists = new Map<PieceKind, readonly PieceBelt[]>();
export function ways(p: PieceInfo): readonly PieceBelt[] {
  let made = wayLists.get(p.kind);
  if (!made) wayLists.set(p.kind, made = p.stubs.map((s) => { const d = s.kind === 'input' ? DOORS[p.kind]?.input[s.slot] : DOORS[p.kind]?.output; return wayPath(d ? stubWay(p, s, { x: d[0], z: d[1] }, d[2]) : s.path, 16); }));
  return made;
}

/** A Teleporter stands across a way, its middle `insetOf` in from the tile's edge, so that bare ground shows between them; its portal is this much further in. It reaches `back` towards the edge, `front` towards the building and `half` to each side. */
export const GATE = { portal: 1.7, back: 2.1, front: 2.5, half: 5.4 };
/** On the Tesseract Factory, where two ways in come together, a little less, so that two of them stand clear of each other. */
export const insetOf = (p: Pick<PieceInfo, 'kind'>): number => (p.kind === 'tesseractFact' ? 7.4 : 8.4);
export function teleporterSpot(p: PieceInfo, stub: Stub): { x: number; z: number; yaw: number; portal: number } {
  const f = ways(p)[p.stubs.indexOf(stub)]!.at(insetOf(p));
  return { x: f.x, z: f.z, yaw: Math.atan2(-f.tz, f.tx), portal: GATE.portal };
}

/**
 * The Power Plant's solar wings: two panels each along a boom from the mast, at height `y`, one to the east
 * and one to the north (`yaw` of the boom), so that from no side of the table one stands in front of the way
 * in or a Teleporter on it, which are in the west. `at`: a panel's middle along the boom; `l` along it, `w` across.
 */
export const WINGS = { y: ROOF + 8.1, l: 7.5, w: 10.4, end: 25.9, at: [14, 21.8], yaws: [0, Math.PI / 2] } as const;

/** The ground plan of each kind: where its walls stand and belts go in and out. */
export const groundPlan = (p: PieceInfo, far = false): readonly P2[] => {
  switch (p.kind) {
    case 'plateFact': return moved(cutRect(14.5, 10.5, 3, far ? 1 : 2), 0, 3.5);
    case 'sphereFact': return ngon(far ? 14 : 24, 15.45);
    case 'tesseractFact': return TESSERACT_PLAN;
    default: return ngon(far ? 10 : 16, 11.8, { turn: Math.PI / 16 });
  }
};
