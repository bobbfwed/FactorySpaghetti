// The piles beside the board going away or growing in at their own places (Table.animateTo
// opts.piles): when the start menu's board makes way for a new game, the old game's piles lift and
// shrink away with everything else and the new game's grow in where they belong. Pure, no Three.js.

export interface PileFade { readonly from: number; readonly to: number; readonly start: number; readonly ms: number }

/** A fade starting at `now`: 'out' from in place (0) to gone (1), 'in' the other way. */
export function startPileFade(dir: 'out' | 'in', ms: number, now: number): PileFade {
  const from = dir === 'out' ? 0 : 1;
  return { from, to: 1 - from, start: now, ms: Math.max(0, ms) };
}

/** How far the piles have gone at `now` (0 in place, 1 gone), and whether the fade is over. */
export function pileFadeAt(f: PileFade, now: number): { out: number; done: boolean } {
  const t = f.ms > 0 ? Math.min(1, Math.max(0, (now - f.start) / f.ms)) : 1;
  return { out: f.from + (f.to - f.from) * t, done: t >= 1 };
}

/** Lift (mm) and size (share) of a pile `out` of the way gone (eased; never quite 0 in size). */
export function pileLiftScale(out: number): { s: number; lift: number } {
  const t = Math.min(1, Math.max(0, out));
  const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  return { s: Math.max(0.001, 1 - k), lift: PILE_LIFT * k };
}

/** How high a pile rises as it goes (mm). */
export const PILE_LIFT = 30;
