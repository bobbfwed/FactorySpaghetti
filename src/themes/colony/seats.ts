// Regolith Colony: where the Control Modules stand on the buildings, and the screens with their numbers.
// Pure numbers: no drawing here.

import type { P2, PieceInfo, Seat } from '../lib/types';

/** Height of the ground floors' roofs, and how far the rolling hall's vault rises over it (mm). */
export const ROOF = 12.4, VAULT = 2.6;
/** Height of the rim of a Control Module's pod in the Power Plant's solar field: just high enough to hold a cartridge. */
export const POD = 8.6;
/** `n` points evenly round the middle, `r` from it, the first at angle `start`. */
export const around = (n: number, r: number, start: number): P2[] => Array.from({ length: n }, (_, i) => { const a = start + (i / n) * Math.PI * 2; return { x: r * Math.cos(a), z: r * Math.sin(a) }; });

/** Where the three Control Modules go, the first to be filled first: [x, z, height of the bay's rim]. */
export const BAYS: Readonly<Record<string, readonly (readonly [number, number, number])[]>> = {
  plateFact: [[0, 3.5, ROOF + VAULT + 1.1], [-9.8, 3.5, ROOF + VAULT + 1.1], [9.8, 3.5, ROOF + VAULT + 1.1]],
  sphereFact: around(3, 11.5, Math.PI / 2).map(q => [q.x, q.z, 15.6] as const),
  tesseractFact: [[0, 12.6, ROOF + 3.9], [-11.9, 9.2, ROOF + 3.9], [11.9, 9.2, ROOF + 3.9]],
  // Three low pods close together in the yard of the solar field, clear of its rows, and so far from the way in that no screen stands in front of the material on it.
  powerPlant: around(3, 6.6, (-5 * Math.PI) / 6).map(q => [q.x + 9, q.z + 8.6, POD] as const),
};

/** The number screen of a module in a bay: its width, and how far from the bay's middle its arm holds it [x, up, z]. */
export interface Screen { readonly size: number; readonly arm: readonly [number, number, number] }
export interface BaySeat extends Seat { readonly screen: Screen }
/**
 * The screens by how many modules stand on the building, from the first bay on: [width, arm] each.
 * Large when there is room, and held apart by their arms: from every side each number can be read, and
 * as little as can be of a sign is behind one (the arms were found by trying: numbers and signs
 * seen from twelve sides).
 */
const SCREENS: Readonly<Record<string, readonly (readonly [number, readonly Screen['arm'][]])[]>> = {
  plateFact: [[15, [[0, -2, 4]]], [13, [[2.5, 0, 3], [-4, 0, 3]]], [11.4, [[0, 0, -1.5], [-3, 0, 2], [3, 0, 2]]]],
  sphereFact: [[15, [[0, -2, 2.5]]], [13.4, [[0, -2, 1.5], [2.5, 0, 2]]], [12, [[0, -2, 0.5], [2.5, -0.5, 1.5], [-2.5, -0.5, 1.5]]]],
  tesseractFact: [[15, [[0, 1.5, 4.5]]], [13.2, [[1.5, 1, 4], [-2.9, 0, 4.6]]], [12.4, [[0, 1, 4.5], [-2.8, 0, 4.6], [2.8, 0, 4.6]]]],
  powerPlant: [[15, [[0, 1.5, 0]]], [13, [[-2.3, 2, -2], [1.3, 2, 1.5]]], [12, [[-2, 2, -1.5], [2, 2, -2], [0, 2, 2]]]],
};
/** The three places on a building with `filled` modules. */
export const seats = (p: PieceInfo, filled: number): BaySeat[] => {
  const [size, arms] = SCREENS[p.kind]?.[Math.min(3, Math.max(1, filled)) - 1] ?? [0, []];
  return (BAYS[p.kind] ?? []).map(([x, z, y], i) => ({ x, y, z, faces: 'fixed' as const, screen: { size, arm: arms[i] ?? [0, 0, 0] } }));
};

/** How far a module stands in its bay (mm), and how far its screen leans back (radians). */
const DEPTH = 5;
export const TILT = 0.6;
/** Where a module's parts are, from the middle of its bay's rim: the foot of its cartridge, the point its screen turns about, the middle of the screen over that point. */
export function standing(screen: Screen, inBay: boolean): { foot: number; pivot: number; middle: number } {
  const foot = inBay ? Math.min(0, screen.arm[1]) - DEPTH : 0;
  return { foot, pivot: foot + 8.9 + Math.max(0, screen.arm[1]), middle: (screen.size / 2) * Math.sin(TILT) - 0.5 };
}
