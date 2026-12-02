// How fast the introduction moves. One factor for all of it, so it can be tuned in one place:
// every duration, delay and pause of the introduction's animations (the 3D moves, the lit parts
// that rest in turn, the belt being tried, the flights to and from the side panel, and the flat
// pictures' CSS) is the guide's time for the same Animation speed setting times INTRO_SLOWDOWN.
// The guide's own examples, the game and the setup keep their speed.

import { MOTION_SCALE, type Motion } from '../guide/figures/player';

/** The introduction plays this many times slower than the guide's examples (2: half speed). */
export const INTRO_SLOWDOWN = 2;

/**
 * The time scale of a motion setting: the guide's (1 Normal, 0.5 Fast) times `slowdown`;
 * 0 without motion (the finished pictures are shown at once).
 */
export function introTimeScale(motion: Motion, slowdown: number = INTRO_SLOWDOWN): number {
  return motion === 'stills' ? 0 : MOTION_SCALE[motion] * slowdown;
}
