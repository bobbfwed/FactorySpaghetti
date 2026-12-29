// Regolith Colony: the ground plans of its buildings, and the ways in and out of them. Pure numbers:
// no drawing here.

import { stubWay } from '../lib/pieceInfo';
import type { P2, PieceBelt, PieceInfo, PieceKind, Stub } from '../lib/types';
import { solarRuns as runsOf, type FieldSpec, type SolarRun } from '../lib/solarField';

export type { SolarRun };
import { BAYS } from './seats';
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
};
/** The ways in and out as paths from the edge to 16 mm inside the wall (the Power Plant's small inverter: 5), in the order of `p.stubs`. */
const wayLists = new Map<PieceKind, readonly PieceBelt[]>();
export function ways(p: PieceInfo): readonly PieceBelt[] {
  let made = wayLists.get(p.kind);
  if (!made) wayLists.set(p.kind, made = p.stubs.map((s) => { const d = s.kind === 'input' ? DOORS[p.kind]?.input[s.slot] : DOORS[p.kind]?.output; return wayPath(d ? stubWay(p, s, { x: d[0], z: d[1] }, d[2]) : s.path, p.kind === 'powerPlant' ? 5 : 16); }));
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

// ── The Power Plant: a solar field ──────────────────────────────────────────────────────────────
// No building: rows of panels fill the half of the piece away from the way in, from edge to edge. What
// the game needs stands in a yard on the other half: a small inverter house where the way in ends
// (straight in from the west), three pods for the Control Modules (seats.ts), the sign, and the place
// for a meeple. Everything is low: a panel is 2 mm high, and leans so little that its face shows from every side.

/** The inverter: its middle and half sizes. The way in meets the middle of its west wall. */
export const INVERTER = { x: -9.5, z: 9.1425, hx: 4.3, hz: 5.75 } as const;
/** The sign with the bolt and the plus lies on the ground in the east, where no belt point is: its middle and half sizes. */
export const POWER_SIGN = { x: 27.2, z: 8.6, hx: 4.7, hz: 5.2 } as const;
/**
 * The rows (lib/solarField.ts) run along x and lean towards +z: `depth` from the low front edge (`foot`
 * high) to the back edge (`rise` higher); a row is made of panels `unit` wide. Panels keep `edge` from
 * an edge of the tile that has belt points (clear of them) and `side` from one that has none, `way`
 * from the middle of the way in (so nothing stands beside the material or a Teleporter on it), `pod`
 * from the middle of a Control Module's pod, `meeple` from the meeple's place, and `lane` from the
 * middle of every belt that runs under the piece (`slot` where it goes down into its slot).
 */
export const FIELD = { depth: 5.2, unit: 6, foot: 0.6, rise: 1.3, edge: 6.9, side: 3.5, way: 8.1, pod: 4.9, meeple: 6.4, lane: 5.2, slot: 5.9, rows: [-22.6, -16, -9.4, -2.8] } as const;

const fields = new Map<string, FieldSpec>();
/** The rows of the solar field with these belts under the piece. `meeple`: where the meeple stands. */
export function solarRuns(p: PieceInfo, belts: readonly Pick<PieceBelt, 'at' | 's0' | 's1'>[], meeple: P2): SolarRun[] {
  const key = `${p.kind}|${meeple.x}|${meeple.z}`;
  let spec = fields.get(key);
  if (!spec) {
    fields.set(key, spec = {
      ...FIELD,
      rects: [{ ...INVERTER, hx: INVERTER.hx + 1.4, hz: INVERTER.hz + 1.4 }, { ...POWER_SIGN, hx: POWER_SIGN.hx + 1.6, hz: POWER_SIGN.hz + 1.6 }],
      discs: [...(BAYS[p.kind] ?? []).map(([x, z]) => ({ x, z, r: FIELD.pod })), { ...meeple, r: FIELD.meeple }],
      paths: ways(p).map(path => ({ path, half: FIELD.way })),
    });
  }
  return runsOf(p, belts, spec);
}

/** The ground plan of each kind: where its walls stand and belts go in and out. */
export const groundPlan = (p: PieceInfo, far = false): readonly P2[] => {
  switch (p.kind) {
    case 'plateFact': return moved(cutRect(14.5, 10.5, 3, far ? 1 : 2), 0, 3.5);
    case 'sphereFact': return ngon(far ? 14 : 24, 15.45);
    case 'tesseractFact': return TESSERACT_PLAN;
    default: return moved(cutRect(INVERTER.hx, INVERTER.hz, 1.2, far ? 0 : 2), INVERTER.x, INVERTER.z);
  }
};
