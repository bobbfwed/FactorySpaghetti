// Regolith Colony: the ground plans of its buildings, and the ways in and out of them. Pure numbers:
// no drawing here.

import { stubWay } from '../lib/pieceInfo';
import type { P2, PieceBelt, PieceInfo, PieceKind, Stub } from '../lib/types';
import { SLOT, fromEdge } from '../lib/underground';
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
// for a meeple. Everything is low: a panel is under 3 mm high.

/** The inverter: its middle and half sizes. The way in meets the middle of its west wall. */
export const INVERTER = { x: -9.5, z: 9.1425, hx: 4.3, hz: 5.75 } as const;
/** The sign with the bolt and the plus lies on the ground in the east, where no belt point is: its middle and half sizes. */
export const POWER_SIGN = { x: 27.2, z: 8.6, hx: 4.7, hz: 5.2 } as const;
/**
 * The rows run along x, `pitch` apart, and lean towards +z: `depth` from the low front edge (`foot` high)
 * to the back edge (`rise` higher). A row is made of panels `unit` wide. Panels keep `edge` from an
 * edge of the tile that has belt points (clear of them) and `side` from one that has none, `way` from
 * the middle of the way in (so nothing stands beside the material or a Teleporter on it), `pod` from
 * the middle of a Control Module's pod, `meeple` from the meeple's place, and `lane` from the middle of
 * every belt that runs under the piece (`slot` where it goes down into its slot): its path on the
 * ground shows from slot to slot.
 */
export const FIELD = { depth: 5.2, unit: 6, foot: 0.6, rise: 1.8, edge: 6.9, side: 3.5, way: 8.1, pod: 4.9, meeple: 6.4, lane: 5.2, slot: 5.9, rows: [-22.6, -16, -9.4, -2.8] } as const;
/**
 * A stretch of a row: one low wedge from x0 to x1 about the line z, and the panels of cells let into its
 * face, each from x0 to x1 showing the part u0 to u1 of a panel's picture (half a panel: half of it).
 */
export interface SolarRun { readonly z: number; readonly x0: number; readonly x1: number; readonly cells: readonly { readonly x0: number; readonly x1: number; readonly u0: number; readonly u1: number }[] }

/** How far a point is from a rectangle given by its middle and half sizes (0 inside). */
const fromRect = (r: { x: number; z: number; hx: number; hz: number }, x: number, z: number): number => Math.hypot(Math.max(0, Math.abs(x - r.x) - r.hx), Math.max(0, Math.abs(z - r.z) - r.hz));

const fieldSlots = new Map<string, readonly (readonly P2[])[]>();
/** Where panels can stand whatever belts lie on the piece: for each row, the middles of its panels, in runs that touch. */
function slotsOf(p: PieceInfo, meeple: P2): readonly (readonly P2[])[] {
  const key = `${p.kind}|${meeple.x}|${meeple.z}`, known = fieldSlots.get(key);
  if (known) return known;
  const { depth, unit } = FIELD, way = ways(p)[0], pods = BAYS[p.kind] ?? [], out: P2[][] = [];
  const margin = p.edges.map((_, i) => (p.ports.some(q => q.edge === i && q.role === 'belt') ? FIELD.edge : FIELD.side));
  /** May a panel's ground from x - w to x + w about row z be covered? Looked at in nine places. */
  const free = (x: number, z: number, w: number): boolean => {
    for (const dx of [-w, 0, w]) for (const dz of [-depth / 2, 0, depth / 2]) for (let i = 0; i < p.edges.length; i++) {
      const e = p.edges[i]!;
      if (((e.a.x + e.b.x) / 2 - x - dx) * e.nx + ((e.a.z + e.b.z) / 2 - z - dz) * e.nz < margin[i]!) return false;
    }
    const r = { x, z, hx: w, hz: depth / 2 };
    if (Math.abs(x - INVERTER.x) < INVERTER.hx + w + 1.4 && Math.abs(z - INVERTER.z) < INVERTER.hz + depth / 2 + 1.4) return false;
    if (Math.abs(x - POWER_SIGN.x) < POWER_SIGN.hx + w + 1.6 && Math.abs(z - POWER_SIGN.z) < POWER_SIGN.hz + depth / 2 + 1.6) return false;
    if (way) for (let s = way.s0; s <= way.s1; s += 1) { const f = way.at(s); if (fromRect(r, f.x, f.z) < FIELD.way) return false; }
    for (const [px, pz] of pods) if (fromRect(r, px, pz) < FIELD.pod) return false;
    return fromRect(r, meeple.x, meeple.z) >= FIELD.meeple;
  };
  for (const z of FIELD.rows) {
    // The stretches of the row that are free, and as many panels as fit in each, in its middle.
    let from: number | null = null;
    for (let x = -36; x <= 36.001; x += 0.2) {
      const ok = x < 36 && free(x, z, 0.1);
      if (ok && from === null) from = x;
      if (!ok && from !== null) {
        const to = x - 0.2, n = Math.floor((to - from + 1e-6) / unit), x0 = (from + to) / 2 - (n * unit) / 2;
        if (n > 0) out.push(Array.from({ length: n }, (_, i) => ({ x: x0 + (i + 0.5) * unit, z })));
        from = null;
      }
    }
  }
  fieldSlots.set(key, out);
  return out;
}

/**
 * The rows of the solar field with these belts under the piece. What would cover a belt's path is left
 * out, half a panel at a time, so the path shows on the ground from slot to slot, as under no other
 * building: a lane through the field.
 */
export function solarRuns(p: PieceInfo, belts: readonly Pick<PieceBelt, 'at' | 's0' | 's1'>[], meeple: P2): SolarRun[] {
  const { depth, unit, lane, slot } = FIELD, half = unit / 2;
  // Every belt as points along it, each with the room it needs: more where it goes down into its slot.
  const lines = belts.flatMap((b) => { const pts: { x: number; z: number; r: number }[] = []; for (let s = b.s0; s <= b.s1 + 0.5; s += 1) { const at = Math.min(s, b.s1), f = b.at(at); pts.push({ x: f.x, z: f.z, r: fromEdge(b, at) < SLOT.lip + 1.5 ? slot : lane }); } return pts; });
  const clear = (x: number, z: number): boolean => lines.every(f => fromRect({ x, z, hx: half / 2, hz: depth / 2 }, f.x, f.z) >= f.r);
  const out: SolarRun[] = [];
  for (const row of slotsOf(p, meeple)) {
    // The halves of the row's panels that may stay, from left to right.
    const has = row.flatMap(q => [clear(q.x - half / 2, q.z), clear(q.x + half / 2, q.z)]), left = row[0]!.x - half, z = row[0]!.z;
    let from: number | null = null;
    for (let i = 0; i <= has.length; i++) {
      if (has[i] && from === null) from = i;
      if (has[i] || from === null) continue;
      const cells: SolarRun['cells'][number][] = [];
      for (let k = from; k < i; k++) {
        // A whole panel where both of its halves stand, else the half that does.
        const whole = k % 2 === 0 && k + 1 < i;
        cells.push({ x0: left + k * half, x1: left + (k + (whole ? 2 : 1)) * half, u0: whole || k % 2 === 0 ? 0 : 0.5, u1: whole || k % 2 === 1 ? 1 : 0.5 });
        if (whole) k++;
      }
      out.push({ z, x0: left + from * half, x1: left + i * half, cells });
      from = null;
    }
  }
  return out;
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
