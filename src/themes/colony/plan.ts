// Regolith Colony: the ground plans of its buildings, and the ways in and out of them. Pure numbers:
// no drawing here.

import { stubWay } from '../lib/pieceInfo';
import { within } from '../lib/solid';
import type { P2, PieceBelt, PieceInfo, PieceKind } from '../lib/types';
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

/** The ground plan of each kind: where its walls stand and belts go in and out. */
export const groundPlan = (p: PieceInfo, far = false): readonly P2[] => {
  switch (p.kind) {
    case 'plateFact': return moved(cutRect(14.5, 10.5, 3, far ? 1 : 2), 0, 3.5);
    case 'sphereFact': return ngon(far ? 14 : 24, 15.45);
    case 'tesseractFact': return TESSERACT_PLAN;
    default: return ngon(far ? 10 : 16, 11.8, { turn: Math.PI / 16 });
  }
};

/** A conveyor's height with room to spare, how near (middle to middle) two of them touch, and how long a belt takes to climb over one. */
const CLIMB = 2.2, TOUCH = 8.8, RAMP = 6.5;
const spans = new WeakMap<PieceBelt, readonly (readonly [number, number])[]>();
/** A belt that crosses an input or output of the building it lies by goes over it, as it goes over another belt. */
export function overWays(p: PieceInfo, belt: PieceBelt, s: number): number {
  if (p.stubs.length === 0) return 0;
  let list = spans.get(belt);
  if (!list) {
    // The stretches of the belt that would lie in a way, outside the building.
    const plan = groundPlan(p), made: [number, number][] = [];
    for (const w of ways(p)) {
      const line = Array.from({ length: Math.ceil(w.length) }, (_, i) => w.at(i)).filter(f => !within(plan, f));
      let from: number | null = null;
      for (let q = 0; q <= belt.length + 0.5; q += 0.5) {
        const f = belt.at(q), on = q <= belt.length && line.some(o => (o.x - f.x) ** 2 + (o.z - f.z) ** 2 < TOUCH * TOUCH);
        if (on) from ??= q; else if (from !== null) { made.push([from, q]); from = null; }
      }
    }
    spans.set(belt, list = made);
  }
  let up = 0;
  for (const [a, b] of list) { const d = Math.max(a - s, s - b, 0) / RAMP; if (d < 1) up = Math.max(up, (CLIMB * (1 + Math.cos(Math.PI * d))) / 2); }
  return up;
}
