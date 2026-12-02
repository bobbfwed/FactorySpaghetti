// The introduction for new players: the owner's list of ideas (CLAUDE.md, "first time player's quick
// introduction"), one idea per step, in the order of the storyboard (the brief of 1 December 2026).
// Plain data, like the guide's content. Every move on a board goes through the engine
// (__tests__/content.test.ts replays them all), and every number in a caption comes from the
// engine's config, so a tuning change cannot leave the introduction wrong without a test failing.

import {
  FACTORY_POWER_COST, MATERIAL_VALUES, TESSERACTS_TO_WIN, cardCost, pieceTemplate,
} from '../../engine/config';
import { MINE_RESOURCE_REWARDS, MINE_UPGRADE_REWARDS } from '../../engine/rules/mineRewards';
import { scenePieces } from '../guide/figures/scene';
import type { GlowAt, ScenePiece } from '../guide/figures/types';
import { pointWorld, hexCentreOf } from '../../table/layout';
import type { IntroScene } from './types';

const MINE: ScenePiece = { id: 'mine-1', type: 'mine', q: 0, r: 0 };

/** The first Mine's ore exits, in order round its edge (clockwise as seen on the table). */
export function mineExitOrder(): number[] {
  const mine = scenePieces({ pieces: [MINE] })[0]!;
  const exits = pieceTemplate(mine).points.filter(p => p.role === 'ore_output' && p.enabled).map(p => p.position);
  const a = hexCentreOf(mine, 0), b = hexCentreOf(mine, 1);
  const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
  const angle = (pos: number): number => { const p = pointWorld(mine, pos); return Math.atan2(p.z - cz, p.x - cx); };
  return [...exits].sort((x, y) => angle(x) - angle(y));
}

const EXITS = mineExitOrder();
const exitGlow = (n: number): GlowAt[] => EXITS.slice(0, n).map(point => ({ piece: 'mine-1', point }));

// ── The learner's first factory (scenes 2 to 5) ─────────────────────────────────────────────────
// Blue (player 0) is the learner throughout; Red (player 1) only rolls the dice on Red's turns.
// The Plate Factory's input faces an exit of the Mine's smaller half; the Sphere Factory touches
// the Plate Factory's output with one input, and its other input faces a blank piece next to the
// Mine, where one belt reaches it from an ore exit.

/** The Plate Factory, as scene 2 leaves it: Blue's Control Module 3 on it, Ore in its input. */
const PF_AT = { q: 0, r: 1, rot: 2 } as const;
const SF_AT = { q: -1, r: 2, rot: 1 } as const;
const GAP_AT = { q: -1, r: 1, rot: 0 } as const;
/** The belt across the blank piece: from the point facing an ore exit to the point facing the Sphere Factory's input. */
const GAP_BELT = { from: 4, to: 9 } as const;

const PLATE_COST = FACTORY_POWER_COST.plate;
const SPHERE_COST = FACTORY_POWER_COST.sphere;
const tokens = (n: number): string => `${n} Power Token${n === 1 ? '' : 's'}`;

export const INTRO: readonly IntroScene[] = [
  {
    id: 'goal',
    title: 'The goal',
    steps: [{
      caption: `You build a factory that turns Ore into Plates, Spheres and Tesseracts. The first player to hold ${TESSERACTS_TO_WIN} Tesseracts in their own turn wins.`,
      alt: `Ore, a Plate, a Sphere and a Tesseract in a row, and ${TESSERACTS_TO_WIN} Tesseract marks.`,
      flat: { k: 'goal' },
    }],
  },
  {
    id: 'mine',
    title: 'The Mine',
    board: {
      start: { scene: { pieces: [MINE] }, turn: { seat: 0, phase: 'placePiece' }, stack: ['plateFact', 'blank'] },
      frame: { pieces: ['mine-1'], pad: 26 },
    },
    steps: [{
      caption: `This is the first Mine. Ore comes out of it without end, at any of its ${EXITS.length} exits.`,
      alt: `The first Mine alone on the table; its ${EXITS.length} ore exits light up one after another.`,
      parts: EXITS.map((_, i) => ({ glow: exitGlow(i + 1), holdMs: i === EXITS.length - 1 ? 500 : 170 })),
    }],
  },
  {
    id: 'input',
    title: 'Ore enters at the input',
    board: 'continues',
    steps: [
      {
        caption: 'A building takes material in at its input, the side with the arrow pointing in. This Plate Factory\'s input faces a Mine exit.',
        alt: 'A Plate Factory is placed against the Mine; its input and the Mine exit it faces light up.',
        parts: [{
          moves: [{ act: { type: 'PLACE_PIECE', stackIndex: 0, coord: { q: PF_AT.q, r: PF_AT.r }, rotation: PF_AT.rot } }],
          glow: [{ piece: 'st-plateFact-a', buffer: 'input' }, { piece: 'mine-1', point: 15 }],
        }],
      },
      {
        caption: 'Once the building carries one of your Control Modules it is yours, and Ore flows straight in.',
        alt: 'Blue\'s Control Module 3 travels from the tray onto the Plate Factory, and Ore moves from the Mine into its input.',
        parts: [
          { turnTo: { seat: 0, phase: 'setupClaimPF' }, moves: [{ act: { type: 'SETUP_CLAIM', pieceId: 'st-plateFact-a' } }] },
          { turnTo: { seat: 0, phase: 'actions' }, moves: [{ act: { type: 'END_ACTIONS' } }] },
        ],
      },
    ],
  },
  {
    id: 'run',
    title: 'Running a building',
    board: {
      start: {
        scene: {
          pieces: [MINE, { id: 'pf', type: 'plateFact', q: PF_AT.q, r: PF_AT.r, rot: PF_AT.rot, claims: [[0, 3]], input: ['ore'] }],
        },
        turn: { seat: 1, phase: 'roll' },
        stack: ['sphereFact', 'blank', 'blank'],
        players: [{ credits: 4 }],
      },
      frame: { pieces: ['mine-1', 'pf'], pad: 34 },
      dice: true,
      side: { player: 0, holdings: [0], roll: true },
    },
    steps: [
      {
        caption: 'When the dice show the number on your Control Module, on anyone\'s turn, you may run the building.',
        alt: 'Red rolls a 3: Blue\'s Plate Factory, with Control Module 3, is activated.',
        parts: [{ moves: [{ act: { type: 'ROLL_DICE', rolls: [3] } }] }],
      },
      {
        caption: `Running a Plate Factory costs ${tokens(PLATE_COST)} and turns the Ore into a Plate.`,
        alt: `${tokens(PLATE_COST)} leaves Blue's supply, a Plate appears at the output, and new Ore flows in from the Mine.`,
        parts: [{ moves: [{ act: { type: 'OPERATE_BUILDING', pieceId: 'pf', ownerId: 0 }, seat: 0 }] }],
      },
    ],
  },
  {
    id: 'sphere',
    title: 'Two materials',
    board: 'continues',
    steps: [
      {
        caption: 'A Sphere Factory needs two materials: Ore and a Plate, or two Plates. Placed against the Plate Factory\'s output, it gets the Plate directly.',
        alt: 'A Sphere Factory is placed against the Plate Factory\'s output and gets Blue\'s Control Module 4; the Plate moves into its first input.',
        parts: [
          { turnTo: { seat: 0, phase: 'placePiece' }, moves: [{ act: { type: 'PLACE_PIECE', stackIndex: 0, coord: { q: SF_AT.q, r: SF_AT.r }, rotation: SF_AT.rot } }] },
          { turnTo: { seat: 0, phase: 'roundEnd' }, moves: [{ act: { type: 'CLAIM_BUILDING', pieceId: 'st-sphereFact-a', controlModule: 4, fromFreeClaim: true } }] },
          { turnTo: { seat: 0, phase: 'actions' }, moves: [{ act: { type: 'END_ACTIONS' } }] },
        ],
      },
      {
        caption: 'Its second input is not next to the Mine. A board piece placed in between makes room for a belt.',
        alt: 'A blank board piece is placed between the Mine and the Sphere Factory\'s empty input.',
        parts: [{
          turnTo: { seat: 0, phase: 'placePiece' },
          moves: [{ act: { type: 'PLACE_PIECE', stackIndex: 0, coord: { q: GAP_AT.q, r: GAP_AT.r }, rotation: GAP_AT.rot } }],
          glow: [{ piece: 'st-sphereFact-a', buffer: 'input' }],
        }],
      },
      {
        caption: 'A belt carries Ore from a Mine exit to the second input.',
        alt: 'A belt is laid across the blank piece from a Mine exit to the Sphere Factory, and Ore travels along it into the empty input.',
        parts: [{
          turnTo: { seat: 0, phase: 'actions' },
          moves: [
            { act: { type: 'PLACE_BELT', pieceId: 'st-blank-b', fromPoint: GAP_BELT.from, toPoint: GAP_BELT.to } },
            { act: { type: 'END_ACTIONS' } },
          ],
        }],
      },
      {
        caption: `When its number is rolled: ${tokens(SPHERE_COST)}, and the Ore and the Plate become a Sphere.`,
        alt: `Red rolls a 4; Blue runs the Sphere Factory: ${tokens(SPHERE_COST)} leave Blue's supply and a Sphere appears at its output.`,
        parts: [
          { turnTo: { seat: 1, phase: 'roll' }, moves: [{ act: { type: 'ROLL_DICE', rolls: [4] } }] },
          { moves: [{ act: { type: 'OPERATE_BUILDING', pieceId: 'st-sphereFact-a', ownerId: 0 }, seat: 0 }] },
        ],
      },
    ],
  },
];

/** Facts the captions state, for the tests to check against the engine. */
export const INTRO_FACTS = {
  exits: EXITS.length,
  plateCost: PLATE_COST,
  sphereCost: SPHERE_COST,
  values: MATERIAL_VALUES,
  resource: MINE_RESOURCE_REWARDS,
  upgrade: MINE_UPGRADE_REWARDS,
  cardPrice: cardCost(1),
} as const;
