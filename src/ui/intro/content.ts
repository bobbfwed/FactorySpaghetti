// The introduction for new players: the owner's list of ideas (CLAUDE.md, "first time player's quick
// introduction"), one idea per step, in the order of the storyboard (the brief of 1 December 2026).
// Plain data, like the guide's content. Every move on a board goes through the engine
// (__tests__/content.test.ts replays them all), and every number in a caption comes from the
// engine's config, so a tuning change cannot leave the introduction wrong without a test failing.

import {
  FACTORY_POWER_COST, MATERIAL_VALUES, MAX_CARDS_PLAYED_PER_TURN, TESSERACTS_TO_WIN, cardCost, pieceTemplate,
  type CardType, type Material,
} from '../../engine/config';
import { MINE_RESOURCE_REWARDS, MINE_UPGRADE_REWARDS } from '../../engine/rules/mineRewards';
import { scenePieces } from '../guide/figures/scene';
import type { GlowAt, PlayStart, ScenePiece } from '../guide/figures/types';
import { CARD_NAME, ORDINAL, amount, likeliest, listWords } from '../guide/content/facts';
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

// ── One way only (scene 5): a Plate Factory whose side with belt points touches Mine exits ─────
/** Turned so that its belt points #5 and #6 (engine points 4 and 5) face two ore exits; its input faces an empty space. */
const SIDE_PF = { q: -1, r: 0, rot: 1, facing: 4 } as const;

// ── Belts (scene 6), the guide's chain of two blank tiles from the Mine to a Plate Factory ────
const CHAIN: ScenePiece[] = [
  MINE,
  { id: 'b1', type: 'blank', q: -1, r: 0 },
  { id: 'b2', type: 'blank', q: -2, r: 1 },
  { id: 'pf', type: 'plateFact', q: -3, r: 1, rot: 3, claims: [[0, 4]] },
];
/** b1: from the point facing an ore exit across the tile; b2: on to the point facing the Plate Factory's input. */
const CHAIN_BELTS = [{ from: 7, to: 10 }, { from: 5, to: 1 }] as const;
/** From point 7 of b1, the points 1 and 2 away on each side are too near. */
const TIGHT = { from: 7, tooNear: [5, 6, 8, 9] } as const;
/** Red's Plate Factory between two blank tiles (its input faces b1, its output b5), and Red's belt on b4 meeting b1. */
const RIVAL: ScenePiece[] = [
  MINE,
  { id: 'b1', type: 'blank', q: -1, r: 0 },
  { id: 'rpf', type: 'plateFact', q: -2, r: 0, rot: 3, claims: [[1, 3]] },
  { id: 'b4', type: 'blank', q: -1, r: 1 },
  { id: 'b5', type: 'blank', q: -3, r: 0 },
];
const RIVAL_BELT = { piece: 'b4', a: 3, b: 9, owner: 1 } as const;
/** The belt start whose glowing ends show the refused points as gaps. */
const RIVAL_FROM = 4;
/** The points the engine refuses as belt ends, and why (the engine's error code is checked by the tests). */
export const RIVAL_REFUSED = [
  { piece: 'b1', point: 1, code: 'POINT_RESERVED', why: 'Faces the input of Red\'s Plate Factory.' },
  { piece: 'b1', point: 8, code: 'BELT_BLOCKED', why: 'Meets Red\'s belt.' },
  { piece: 'b5', point: 6, code: 'POINT_RESERVED', why: 'Faces the output of Red\'s Plate Factory.' },
] as const;

// ── The meeple on a Mine (scene 9): Blue places the round's last meeple ─────────────────────────
const MEEPLE_START: PlayStart = {
  scene: { pieces: [MINE, { id: 'pf', type: 'plateFact', q: -1, r: 0, rot: 3, claims: [[0, 3]], input: ['ore'] }] },
  turn: { seat: 0, phase: 'placeMeeple', order: [1, 0] },
};
const amountWords = (r: { readonly material: Material; readonly amount: number }): string => amount(r.amount, r.material);
const RESOURCE_WORDS = listWords(MINE_RESOURCE_REWARDS.map((r, i) => `${amountWords(r)} on the ${ORDINAL[i]}${i === 0 ? ' Mine' : ''}`));
const UPGRADE_WORDS = listWords(MINE_UPGRADE_REWARDS.map((n, i) => `${n} on the ${ORDINAL[i]}${i === 0 ? ' Mine' : ''}`));

/** Leverage cards shown: extra pieces, a free claim, material, Power Tokens. */
export const CARD_EXAMPLES: readonly CardType[] = ['overstockSupplies', 'shortSale', 'solarFlare'];

const PLATE_COST = FACTORY_POWER_COST.plate;
const SPHERE_COST = FACTORY_POWER_COST.sphere;
const tokens = (n: number): string => `${n} Power Token${n === 1 ? '' : 's'}`;

export const INTRO: readonly IntroScene[] = [
  {
    id: 'goal',
    title: 'The goal',
    steps: [{
      caption: `You build a factory that turns Ore into Plates, Spheres and Tesseracts. The first player to show ${TESSERACTS_TO_WIN} Tesseracts on their own turn wins.`,
      alt: `Ore, a Plate, a Sphere and a Tesseract in a row, and ${TESSERACTS_TO_WIN} Tesseract marks.`,
      flat: { k: 'goal' },
    }],
  },
  {
    id: 'mine',
    title: 'The Mine',
    board: {
      start: { scene: { pieces: [MINE] }, turn: { seat: 0, phase: 'placePiece' }, stack: ['plateFact', 'blank'] },
      portraitTurn: 1.5,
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
    board: {
      start: { scene: { pieces: [MINE] }, turn: { seat: 0, phase: 'placePiece' }, stack: ['plateFact', 'blank'] },
      portraitTurn: 1.5,
      side: { player: 0, tray: true },
    },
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
        caption: 'Its second input is not next to the Mine. A board piece placed in between carries a belt from a Mine exit to it.',
        alt: 'A blank board piece is placed between the Mine and the Sphere Factory; a belt is laid across it from a Mine exit to the empty input, and Ore travels along it.',
        parts: [
          { turnTo: { seat: 0, phase: 'placePiece' }, moves: [{ act: { type: 'PLACE_PIECE', stackIndex: 0, coord: { q: GAP_AT.q, r: GAP_AT.r }, rotation: GAP_AT.rot } }] },
          {
            turnTo: { seat: 0, phase: 'actions' },
            moves: [
              { act: { type: 'PLACE_BELT', pieceId: 'st-blank-b', fromPoint: GAP_BELT.from, toPoint: GAP_BELT.to } },
              { act: { type: 'END_ACTIONS' } },
            ],
          },
        ],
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
  {
    id: 'one-way',
    title: 'One way only',
    board: 'continues',
    steps: [{
      caption: 'Material moves one way: in at the input arrows, out at the output arrow.',
      alt: 'The Sphere Factory\'s two inputs and its output light up.',
      parts: [{ glow: [{ piece: 'st-sphereFact-a', buffer: 'input' }, { piece: 'st-sphereFact-a', buffer: 'output' }] }],
    }],
  },
  {
    id: 'one-way-side',
    title: 'One way only',
    board: {
      start: {
        scene: { pieces: [MINE, { id: 'pf', type: 'plateFact', q: SIDE_PF.q, r: SIDE_PF.r, rot: SIDE_PF.rot, claims: [[0, 3]] }] },
        turn: { seat: 0, phase: 'actions' },
      },
      portraitTurn: 1.5,
    },
    steps: [{
      caption: 'Material never enters through any other side: a Mine exit or a belt facing a building\'s belt connection point puts nothing into it.',
      alt: 'A Plate Factory touches Mine exits with a side that has no input; when material moves, its input stays empty.',
      parts: [{
        moves: [{ act: { type: 'END_ACTIONS' } }],
        glow: [{ piece: 'pf', buffer: 'input' }],
        callouts: [{ mark: '✗', at: { piece: 'pf', point: SIDE_PF.facing }, text: 'Belt connection points: nothing enters here.' }],
      }],
    }],
  },
  {
    id: 'belts',
    title: 'Belts',
    board: {
      start: { scene: { pieces: CHAIN }, turn: { seat: 0, phase: 'actions' } },
      portraitTurn: 1.5,
      // Every piece the scene shows, with room all round (the top tile was clipped on a phone).
      frame: { pieces: ['mine-1', 'b1', 'b2', 'pf', 'rpf', 'b4', 'b5'], pad: 12 },
      side: { player: 0, supply: true, holdings: [0] },
    },
    steps: [
      {
        caption: 'A belt lies on one board piece and joins two of its connection points. Belts continue from piece to piece where their ends meet.',
        alt: 'Blue lays a belt across a blank piece, then a second belt on the next piece, starting where the first one ends.',
        parts: [{
          moves: [
            { act: { type: 'PLACE_BELT', pieceId: 'b1', fromPoint: CHAIN_BELTS[0].from, toPoint: CHAIN_BELTS[0].to } },
            { act: { type: 'PLACE_BELT', pieceId: 'b2', fromPoint: CHAIN_BELTS[1].from, toPoint: CHAIN_BELTS[1].to } },
          ],
        }],
      },
      {
        caption: 'To feed a building, the belt lies on the piece next to it, with one end facing the building\'s input.',
        alt: 'Ore travels from the Mine along the two belts into the input of Blue\'s Plate Factory.',
        parts: [{
          moves: [{ act: { type: 'END_ACTIONS' } }],
          callouts: [{ mark: '✓', at: { piece: 'b2', point: CHAIN_BELTS[1].to }, text: 'The belt\'s end faces the input.' }],
        }],
      },
      {
        caption: 'No tight turns: the two ends of a belt must be more than two connection points apart.',
        alt: 'From one point of a blank piece, the points a belt may end at light up; the two nearest on each side are crossed out.',
        parts: [{
          jump: { scene: { pieces: CHAIN }, turn: { seat: 0, phase: 'actions' } },
          glow: { beltsFrom: { piece: 'b1', point: TIGHT.from } },
          callouts: TIGHT.tooNear.map(point => ({ mark: '✗', at: { piece: 'b1', point }, text: 'Too near.' })),
        }],
      },
      {
        caption: 'A belt end may not face the input or output of another player\'s building, nor meet another player\'s belt.',
        alt: 'Beside Red\'s Plate Factory and Red\'s belt, the points facing Red\'s input, Red\'s output and Red\'s belt are crossed out.',
        parts: [{
          jump: { scene: { pieces: RIVAL, belts: [RIVAL_BELT] }, turn: { seat: 0, phase: 'actions' } },
          glow: { beltsFrom: { piece: 'b1', point: RIVAL_FROM } },
          callouts: RIVAL_REFUSED.map(r => ({ mark: '✗', at: { piece: r.piece, point: r.point }, text: r.why })),
        }],
      },
    ],
  },
  {
    id: 'values',
    title: 'Material values',
    steps: [
      {
        caption: `Ore is worth ${MATERIAL_VALUES.ore}.`,
        alt: `One Ore and its value, ${MATERIAL_VALUES.ore}.`,
        flat: { k: 'values', stage: 1 },
      },
      {
        caption: `A Plate is worth ${MATERIAL_VALUES.plate}.`,
        alt: `${MATERIAL_VALUES.plate} Ore equal one Plate.`,
        flat: { k: 'values', stage: 2 },
      },
      {
        caption: `A Sphere is worth ${MATERIAL_VALUES.sphere}.`,
        alt: `${MATERIAL_VALUES.sphere} Ore equal 2 Plates and an Ore, which equal one Sphere.`,
        flat: { k: 'values', stage: 3 },
      },
      {
        caption: `A Tesseract is worth ${MATERIAL_VALUES.tesseract}. Prices are paid in these values, and the bank breaks a Plate, Sphere or Tesseract down into smaller materials of the same value.`,
        alt: `${MATERIAL_VALUES.tesseract} Ore equal 3 Spheres and 2 Ore, which equal one Tesseract.`,
        flat: { k: 'values', stage: 4 },
      },
    ],
  },
  {
    id: 'round-end',
    title: 'The end of a round',
    board: {
      start: {
        scene: { pieces: [MINE, { id: 'pf', type: 'plateFact', q: -1, r: 0, rot: 3, claims: [[0, 3]], input: ['ore'] }] },
        turn: { seat: 0, phase: 'placeMeeple', order: [1, 0] },
      },
      portraitTurn: 1.5,
      side: { player: 0, tray: true, upgrades: true },
    },
    steps: [
      {
        caption: 'At the end of every round each player gets free Control Module upgrades: one for each Mine on the board, all on one building.',
        alt: 'Blue, last in the round, places the meeple and ends the turn; the round ends and Blue has 1 free upgrade.',
        parts: [{ moves: [{ act: { type: 'PLACE_MEEPLE', pieceId: 'pf' } }, { act: { type: 'END_TURN' } }] }],
      },
      {
        caption: 'An upgrade swaps the Control Module on one of your buildings for a higher one from your tray, one number per upgrade. Only numbers still in your tray can be used.',
        alt: 'Control Module 4 travels from Blue\'s tray to the Plate Factory and Control Module 3 goes back to the tray.',
        parts: [{ moves: [{ act: { type: 'UPGRADE_BUILDING', pieceId: 'pf', oldModule: 3, newModule: 4, freeCredits: 1 } }] }],
      },
    ],
  },
  {
    id: 'meeple',
    title: 'The meeple on a Mine',
    board: {
      start: MEEPLE_START,
      portraitTurn: 1.5,
      side: { player: 0, holdings: [0], upgrades: true },
    },
    steps: [
      {
        caption: 'Your turn ends by placing your meeple on a meeple point. Every Mine has two of them.',
        alt: 'The two meeple points of the Mine light up.',
        parts: [{ glow: [{ piece: 'mine-1', slot: 0 }, { piece: 'mine-1', slot: 1 }], callouts: [{ mark: '1', at: { piece: 'mine-1', slot: 0 }, text: 'Resource point' }, { mark: '2', at: { piece: 'mine-1', slot: 1 }, text: 'Upgrade point' }] }],
      },
      {
        caption: `The resource point gives material at the end of the round: ${RESOURCE_WORDS}.`,
        alt: `Blue's meeple goes on the resource point, the round ends and ${amountWords(MINE_RESOURCE_REWARDS[0]!)} fly to Blue.`,
        parts: [{ moves: [{ act: { type: 'PLACE_MEEPLE', pieceId: 'mine-1', slotIndex: 0 } }, { act: { type: 'END_TURN' } }] }],
      },
      {
        caption: `The upgrade point gives Mine credits: upgrades for the end of the round, ${UPGRADE_WORDS}. Apart from Leverage cards, they are the only way to claim another building.`,
        alt: `Another round: Blue's meeple goes on the upgrade point, the round ends and Blue has ${MINE_UPGRADE_REWARDS[0]} Mine credits.`,
        parts: [{ jump: MEEPLE_START, moves: [{ act: { type: 'PLACE_MEEPLE', pieceId: 'mine-1', slotIndex: 1 } }, { act: { type: 'END_TURN' } }] }],
      },
    ],
  },
  {
    id: 'teleporters',
    title: 'Teleporters',
    board: {
      start: {
        scene: {
          pieces: [
            MINE,
            { id: 'tout', type: 'plateFact', q: -1, r: 0, rot: 3, claims: [[0, 3]], input: ['ore'], tpOut: 0 },
            { id: 'tin', type: 'plateFact', q: -2, r: 1, rot: 3, claims: [[0, 4]], tpIn: 0 },
          ],
        },
        turn: { seat: 1, phase: 'roll' },
        players: [{ materials: { ore: 1 } }],
      },
      portraitTurn: 1.5,
      // Close on the two buildings with their Teleporters (the Mine runs off the edge).
      frame: { pieces: ['tout', 'tin'], pad: 4 },
      side: { player: 0, holdings: [0], roll: true },
    },
    steps: [
      {
        caption: 'A Teleporter on a building\'s output sends what the building makes straight into your materials.',
        alt: 'A 3 is rolled and Blue runs the Plate Factory with a Teleporter on its output: the Plate goes into the portal and arrives in Blue\'s materials.',
        parts: [
          { moves: [{ act: { type: 'ROLL_DICE', rolls: [3] } }] },
          { moves: [{ act: { type: 'OPERATE_BUILDING', pieceId: 'tout', ownerId: 0 }, seat: 0 }] },
        ],
      },
      {
        caption: 'A Teleporter on an input lets you fill that input from your materials when the building runs.',
        alt: 'A 4 is rolled and Blue runs the other Plate Factory: an Ore leaves Blue\'s materials, comes out of the portal on its input, and a Plate is made.',
        parts: [
          { turnTo: { seat: 1, phase: 'roll' }, moves: [{ act: { type: 'ROLL_DICE', rolls: [4] } }] },
          { moves: [{ act: { type: 'OPERATE_BUILDING', pieceId: 'tin', ownerId: 0, supply: ['ore'] }, seat: 0 }] },
        ],
      },
    ],
  },
  {
    id: 'dice',
    title: 'More Mines, more dice',
    steps: [
      {
        caption: 'One die is rolled for each Mine on the board. With one Mine, every number from 1 to 6 is equally likely.',
        alt: 'One Mine, one die, and six bars of the same height for the totals 1 to 6.',
        flat: { k: 'dice', mines: 1 },
      },
      {
        caption: `With two Mines, ${likeliest(2).join(' and ')} comes up most often and 1 never: Control Modules near ${likeliest(2)[0]} now run most often.`,
        alt: `Two Mines, two dice, and bars for the totals 2 to 12, highest at ${likeliest(2).join(' and ')}.`,
        flat: { k: 'dice', mines: 2 },
      },
      {
        caption: `With three Mines the middle numbers, ${likeliest(3).join(' and ')}, come up most often.`,
        alt: `Three Mines, three dice, and bars for the totals 3 to 18, highest at ${likeliest(3).join(' and ')}.`,
        flat: { k: 'dice', mines: 3 },
      },
    ],
  },
  {
    id: 'cards',
    title: 'Leverage cards',
    steps: [{
      caption: `Leverage cards bend the rules in your favour: extra pieces, free claims, material, Power Tokens. You buy them in your actions step for the number of Mines + 1, and may play up to ${MAX_CARDS_PLAYED_PER_TURN} a turn.`,
      alt: `Leverage cards: ${listWords(CARD_EXAMPLES.map(c => CARD_NAME[c]))}. With one Mine a card costs ${cardCost(1)}.`,
      flat: { k: 'cards', cards: CARD_EXAMPLES },
    }],
  },
  {
    id: 'close',
    title: 'Ready to play',
    steps: [{
      caption: 'That is all you need to start. The game guide (the book button) explains every rule, and Tutorial mode suggests a move at each of your decisions.',
      alt: 'The game guide\'s book button and the Tutorial mode bulb.',
      flat: { k: 'close' },
    }],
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
