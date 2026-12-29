// Frost Moon: the ground plans of its buildings, and the ways in and out of them. Pure numbers: no
// drawing here.

import { stubWay } from '../lib/pieceInfo';
import { solarRuns as runsOf, type FieldSpec, type SolarRun } from '../lib/solarField';
import type { P2, PieceBelt, PieceInfo, PieceKind, Stub } from '../lib/types';
import { TAU, pathBelt } from '../shared-frost/kit';

export const TOP = 3;
export const RAD = Math.PI / 180;
export const polar = (a: number, r: number): P2 => ({ x: Math.sin(a) * r, z: Math.cos(a) * r });
/** A regular polygon about a centre, a corner (or with `turn` 0.5 a side) towards +x. */
export const ngon = (r: number, n: number, turn = 0, cx = 0, cz = 0): P2[] => Array.from({ length: n }, (_, i) => ({ x: cx + Math.cos(((i + turn) / n) * TAU) * r, z: cz + Math.sin(((i + turn) / n) * TAU) * r }));

export const oct = (l: number, d: number, c: number, z: number): P2[] => [[-l / 2 + c, -d / 2], [l / 2 - c, -d / 2], [l / 2, -d / 2 + c], [l / 2, d / 2 - c], [l / 2 - c, d / 2], [-l / 2 + c, d / 2], [-l / 2, d / 2 - c], [-l / 2, -d / 2 + c]].map(([x, zz]) => ({ x: x!, z: zz! + z }));
export const SLAB = { z: 2.6, l: 32, d: 21, h: 9.8, tier: 1.4 };
export const PLATE = oct(SLAB.l, SLAB.d, 2.4, SLAB.z);
/** Three corners cut short: front left, front right, back. */
export const SPHERE = [60, 180, 300].flatMap(d => [polar((d - 16) * RAD, 21.5), polar((d + 16) * RAD, 21.5)]);
/** Twelve walls, one of them at 15 degrees and one at 45: square to the ways that come in there. */
export const TESS_FOOT = ngon(17, 12);

// ── The Power Plant: a solar field ──────────────────────────────────────────────────────────────
// No building: rows of panels of dark glass fill the half of the piece away from the way in, from edge
// to edge (lib/solarField.ts). What the game needs stands in a yard on the other half: a small block of
// ice the way in ends in (straight in from the west) with a ball of gold light on it, three low plinths
// for the Control Modules, the sign, and the place for a meeple. A panel is 2 mm high, and leans so little that its face shows from every side.

/** The block the way in ends in: its middle and half sizes. The way meets the middle of its west wall. */
export const INVERTER = { x: -9.5, z: 9.1425, hx: 4.3, hz: 5.75, h: 7 } as const;
export const POWER = oct(INVERTER.hx * 2, INVERTER.hz * 2, 1.5, INVERTER.z).map(q => ({ x: q.x + INVERTER.x, z: q.z }));
/** The plinths of the three Control Modules, the first to be filled first: close together in the yard, clear of the rows and of the way in. `r`: a plinth's corners; `h`: its height. */
export const PODS = { at: [{ x: 3.28, z: 5.3 }, { x: 14.72, z: 5.3 }, { x: 9, z: 15.2 }], r: 4.7, h: 2.6 } as const;
/** Roughly where the sign with the bolt and the plus lies: in the east, where no belt point is. */
export const POWER_SIGN: P2 = { x: 26.4, z: 9 };
/**
 * The rows run along x and lean towards +z: `depth` from the low front edge (`foot` high) to the back
 * edge (`rise` higher); a row is made of panels `unit` wide. Panels keep `edge` from an edge of the
 * tile that has belt points (clear of their studs) and `side` from one that has none, `way` from the
 * middle of the way in (so nothing stands beside the material or a Teleporter on it), `pod` from the
 * middle of a Control Module's plinth, `meeple` from the meeple's place, `sign` from the sign's
 * middle, and `lane` from the middle of every belt that runs under the piece (`slot` where it goes
 * down into its slot).
 */
export const FIELD = { depth: 5.2, unit: 6, foot: 0.6, rise: 1.3, edge: 7.6, side: 3.5, way: 8.1, pod: 5.5, meeple: 6.4, sign: 8, lane: 4.8, slot: 6.2, rows: [-22.6, -16, -9.4, -2.8] } as const;

let field: FieldSpec | null = null;
/** The rows of the solar field with these belts under the piece. */
export function solarRuns(p: PieceInfo, belts: readonly Pick<PieceBelt, 'at' | 's0' | 's1'>[]): SolarRun[] {
  field ??= {
    ...FIELD,
    rects: [{ ...INVERTER, hx: INVERTER.hx + 1.4, hz: INVERTER.hz + 1.4 }],
    discs: [...PODS.at.map(q => ({ ...q, r: FIELD.pod })), { ...(p.meeple ?? { x: 0, z: 21 }), r: FIELD.meeple }, { ...POWER_SIGN, r: FIELD.sign }],
    paths: ways(p).map(path => ({ path, half: FIELD.way })),
  };
  return runsOf(p, belts, field);
}
/** The outline of a building on the snow (null: a blank or a mine). */
export function footprintOf(kind: PieceKind): readonly P2[] | null {
  return kind === 'plateFact' ? PLATE : kind === 'sphereFact' ? SPHERE : kind === 'tesseractFact' ? TESS_FOOT : kind === 'powerPlant' ? POWER : null;
}

/** Where the ways in and out meet the walls: [x, z, the direction they arrive in, degrees from +x towards +z], square to the wall. By input slot, then the output. Not on the Plate Factory: straight in. */
const DOORS: Partial<Record<PieceKind, { readonly input: readonly (readonly [number, number, number])[]; readonly output?: readonly [number, number, number] }>> = {
  sphereFact: { input: [[-18.75, 8.86, -24], [-11.9, -10.3, 30]], output: [18.75, 8.86, 204] },
  tesseractFact: { input: [[-15.86, 4.25, -15], [-11.61, -11.61, 45], [-11.61, 11.61, -45]], output: [15.86, 4.25, 195] },
};
const wayLists = new Map<PieceKind, readonly PieceBelt[]>();
/** The ways in and out as paths from the tile's edge to a little inside the wall, in the order of `p.stubs`. */
export function ways(p: PieceInfo): readonly PieceBelt[] {
  let made = wayLists.get(p.kind);
  if (!made) {
    wayLists.set(p.kind, made = p.stubs.map((s) => {
      const d = s.kind === 'input' ? DOORS[p.kind]?.input[s.slot] : DOORS[p.kind]?.output, way = d ? stubWay(p, s, { x: d[0], z: d[1] }, d[2]) : s.path;
      const a = way[way.length - 2]!, b = way[way.length - 1]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1, on = 2.5 / l;
      return pathBelt([...way, { x: b.x + (b.x - a.x) * on, z: b.z + (b.z - a.z) * on }], TOP);
    }));
  }
  return made;
}

/** A Teleporter stands across a way, its middle `insetOf` in from the tile's edge, so that bare snow shows between them. Material comes out of its middle. It reaches `back` towards the edge, `front` towards the building and `half` to each side. */
export const GATE = { portal: 1, back: 2.2, front: 2.2, half: 5.4 };
/** On the Tesseract Factory, where two ways in come together, a little less, so that two of them stand clear of each other. */
export const insetOf = (p: Pick<PieceInfo, 'kind'>): number => (p.kind === 'tesseractFact' ? 7.2 : 8.2);
export function teleporterSpot(p: PieceInfo, stub: Stub): { x: number; z: number; yaw: number; portal: number } {
  const f = ways(p)[p.stubs.indexOf(stub)]!.at(insetOf(p));
  return { x: f.x, z: f.z, yaw: Math.atan2(-f.tz, f.tx), portal: GATE.portal };
}
