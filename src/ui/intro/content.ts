// The introduction for new players: the owner's list of ideas (CLAUDE.md, "first time player's quick
// introduction"), one idea per step, in the order of the storyboard (the brief of 1 December 2026).
// Plain data, like the guide's content. Every move on a board goes through the engine
// (__tests__/content.test.ts replays them all), and every number in a caption comes from the
// engine's config, so a tuning change cannot leave the introduction wrong without a test failing.

import {
  FACTORY_POWER_COST, MATERIAL_VALUES, MAX_CLAIMS_PER_BUILDING, TELEPORTER_COUNT, teleporterCost, MAX_CARDS_PLAYED_PER_TURN, POWER_PLANT_BASE_YIELD, POWER_PLANT_MATERIAL_YIELD,
  POWER_TOKEN_CAP, STARTING_POWER_TOKENS, cardCost, pieceTemplate,
  type CardType, type Material,
} from '../../engine/config';
import { MINE_RESOURCE_REWARDS, MINE_UPGRADE_REWARDS } from '../../engine/rules/mineRewards';
import { scenePieces } from '../guide/figures/scene';
import { startState } from '../guide/figures/play';
import { applyAction } from '../../engine/reducer';
import type { Callout, GlowAt, PlayStart, ScenePiece } from '../guide/figures/types';
import { CARD_NAME, ORDINAL, USUAL_TESSERACTS_TO_WIN, amount, likeliest, listWords } from '../guide/content/facts';
import { pointWorld, hexCentreOf } from '../../table/layout';
import type { BoardPart, IntroGroup, IntroScene } from './types';
import {
  STRATEGY_BUILD, STRATEGY_EMPTY, STRATEGY_LINE_CAPTION, STRATEGY_MODULES, STRATEGY_PIECES, STRATEGY_RUN_CAPTION, STRATEGY_TESSERACT_CAPTION,
} from './strategy';
import { BONUS_FRAME, bonusHowAlt, bonusHowCaption, bonusParts, investorBoard } from './bonusBoards';
import { BONUS_TITLE, bonusCaption, bonusKindsOf, bonusRulesCaption, goalCaption, toWinOf, winCaption, winRows } from './winning';
import { chainRows, standInRows } from './chain';
import { BUILDING_NAME, MATERIAL_NAME } from '../../session/describe';
import { supplyWords } from '../../play/words';
import { BRIEF, ITEM, LONG, said, shown, spokenList } from './pauses';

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
const SIDE_PF = { q: -1, r: 0, rot: 1, facing: [4, 5] } as const;

// ── Belts (scene 6), the guide's chain of two blank tiles from the Mine to a Plate Factory ────
const CHAIN: ScenePiece[] = [
  MINE,
  { id: 'b1', type: 'blank', q: -1, r: 0 },
  { id: 'b2', type: 'blank', q: -2, r: 1 },
  { id: 'pf', type: 'plateFact', q: -3, r: 1, rot: 3, claims: [[0, 4]] },
];
/** b1: from the point facing an ore exit across the tile; b2: on to the point facing the Plate Factory's input. */
const CHAIN_BELTS = [{ from: 7, to: 10 }, { from: 5, to: 1 }] as const;
/**
 * A belt tried from one point of a piece, every way round: the ends the engine accepts (in order round
 * the piece from the start) and the ends it refuses, with its reason. Worked out from the engine
 * (applyAction on the staged position), never typed in.
 */
export interface BeltTrial {
  readonly start: PlayStart;
  readonly piece: string;
  readonly from: number;
  readonly allowed: readonly number[];
  readonly refused: readonly { readonly point: number; readonly code: string }[];
}

export function tryBelts(start: PlayStart, piece: string, from: number): BeltTrial {
  const state = startState(start);
  const allowed: number[] = [];
  const refused: { point: number; code: string }[] = [];
  for (let k = 1; k < 12; k++) {
    const to = (from + k) % 12;
    const r = applyAction(state, { type: 'PLACE_BELT', pieceId: piece, fromPoint: from, toPoint: to });
    if (r.ok) allowed.push(to);
    else refused.push({ point: to, code: r.error.code });
  }
  return { start, piece, from, allowed, refused };
}

/** The marks for refused ends: too near (✗), reserved for another player's building (🔒). */
const REFUSED_MARK: Readonly<Record<string, { mark: string; text: string }>> = {
  POINTS_TOO_CLOSE: { mark: '✗', text: 'Too near the start.' },
  POINT_RESERVED: { mark: '🔒', text: 'Faces the input of Red\'s Plate Factory.' },
};

/**
 * The parts of a step that shows a belt being tried: its start fixed, its other end resting on each
 * allowed point in turn (the game's preview of a belt before it is confirmed), the allowed points lit
 * and the refused ones marked. Without motion the picture shows the belt on the last allowed point.
 */
function beltTrialParts(t: BeltTrial): BoardPart[] {
  const callouts: Callout[] = t.refused.flatMap(r => {
    const m = REFUSED_MARK[r.code];
    return m ? [{ mark: m.mark, at: { piece: t.piece, point: r.point }, text: m.text }] : [];
  });
  // The fixed start of the belt: a plain gold mark (neither lit nor crossed out).
  callouts.unshift({ mark: '●', at: { piece: t.piece, point: t.from }, text: 'Where the belt starts.' });
  return t.allowed.map((to, i) => ({
    ...(i === 0 ? { jump: t.start } : {}),
    glow: { beltsFrom: { piece: t.piece, point: t.from } },
    callouts,
    belt: { piece: t.piece, a: t.from, b: to },
    holdMs: i === 0 ? 1000 : i === t.allowed.length - 1 ? 900 : 650,
  }));
}

/** Step 14: from point 7 of b1 (it faces an ore exit), the points 1 and 2 away on each side are too near. */
export const TIGHT = tryBelts({ scene: { pieces: CHAIN }, turn: { seat: 0, phase: 'actions' } }, 'b1', 7);

/** Step 15: one blank tile beside Red's Plate Factory, whose input faces point 1 of the tile. */
const RIVAL: ScenePiece[] = [
  MINE,
  { id: 'b1', type: 'blank', q: -1, r: 0 },
  { id: 'rpf', type: 'plateFact', q: -2, r: 0, rot: 3, claims: [[1, 3]] },
];
/** From point 4, point 1 is far enough away: only Red's claim refuses it. */
export const RIVAL_TRIAL = tryBelts({ scene: { pieces: RIVAL }, turn: { seat: 0, phase: 'actions' } }, 'b1', 4);
/** The same tile and factory, unclaimed: the point facing its input would be allowed (for the tests). */
export const RIVAL_UNCLAIMED: PlayStart = {
  scene: { pieces: RIVAL.map(p => (p.id === 'rpf' ? { ...p, claims: [] } : p)) }, turn: { seat: 0, phase: 'actions' },
};

// ── The meeple on a Mine (scene 9): Blue places the round's last meeple ─────────────────────────
const MEEPLE_START: PlayStart = {
  scene: { pieces: [MINE, { id: 'pf', type: 'plateFact', q: -1, r: 0, rot: 3, claims: [[0, 3]], input: ['ore'] }] },
  turn: { seat: 0, phase: 'placeMeeple', order: [1, 0] },
};
/** Another round: Blue's Plate Factory holds a Plate in its output and Ore in its input. */
const OWN_BUILDING_START: PlayStart = {
  scene: { pieces: [MINE, { id: 'pf', type: 'plateFact', q: -1, r: 0, rot: 3, claims: [[0, 3]], input: ['ore'], output: ['plate'] }] },
  turn: { seat: 0, phase: 'placeMeeple', order: [1, 0] },
};
/** What a player on the first Mine's upgrade point has at the round end with one Mine in play: 1 for the Mine, and the point's own (RULES_CHANGES.md #74: one amount). */
export const FIRST_MINE_UPGRADES = 1 + MINE_UPGRADE_REWARDS[0]!;
/**
 * Several Control Modules on one building (the owner, 2026-12-29; RULES.md "One owner per building":
 * up to 3, all of one player). Blue's Plate Factory gets a second and, in another round, a third, each
 * a claim of its own, with the meeple on the first Mine's upgrade point (one claim a round); then Red's
 * roll of the second one runs it.
 */
export const MORE_MODULES = [3, 2, 1] as const;
const moreModulesStart = (n: number): PlayStart => ({
  scene: { pieces: [MINE, { id: 'pf', type: 'plateFact', q: PF_AT.q, r: PF_AT.r, rot: PF_AT.rot, claims: MORE_MODULES.slice(0, n).map(m => [0, m] as const), input: ['ore'] }], meeples: [{ player: 0, piece: 'mine-1', slot: 1 }] },
  turn: { seat: 0, phase: 'roundEnd', order: [1, 0] },
  players: [{ freeUpgrades: FIRST_MINE_UPGRADES }],
});
export const MORE_MODULES_CAPTION = `Your claim can also add a Control Module to a building that is already yours, ${ITEM}up to ${MAX_CLAIMS_PER_BUILDING} on one building. The building may run when any of its numbers is rolled, ${BRIEF}so it runs more often.`;
/** The meeple on your own building (RULES.md: production stays in the output; round-end collect and run). */
export const OWN_BUILDING_CAPTION = `What a building manufactures stays on its output, ${BRIEF}unless a connection or a Teleporter has taken it away. To collect material manually, ${BRIEF}your meeple can go on a building you have claimed. At the end of the round, ${BRIEF}you may collect the material ${BRIEF}and run the building once yourself, ${BRIEF}without a roll, ${BRIEF}paying its Power Tokens as usual.`;
/** What a building makes waits on its output (the owner, 2026-12-28; RULES.md: uncollected output remains in the buffer). */
export const STAYS_CAPTION = `Material moves one way: ${ITEM}in at the input arrows, ${BRIEF}out at the output arrow. What a building makes stays on its output, ${BRIEF}unless the output is connected to another of your buildings ${BRIEF}or a Teleporter sends the material to your inventory.`;
/** The four steps of a turn (RULES.md "Turn structure"), before the end of a round (the owner, 2026-12-30). */
export const TURN_STEPS_CAPTION = `Every turn has four steps. First you place a piece, ${ITEM}then you roll the dice, ${ITEM}then you take your actions, ${ITEM}and last you place your meeple.`;
/** Placing a building claims nothing (RULES.md "Buildings: claiming & upgrading"). */
export const UNCLAIMED_CAPTION = `Placing a building does not make it yours. Until someone's Control Module is on it, ${BRIEF}it belongs to nobody, ${BRIEF}and any player may claim it.`;
/** The ways to claim it: at the round end from a Mine's upgrade point, or a Leverage card (Short Sale, Production Increase, Changing Priorities). */
export const CLAIM_CAPTION = `To claim it, ${BRIEF}place your meeple on a Mine's upgrade point ${BRIEF}and use your upgrades at the end of the round, ${ITEM}or play a Leverage card that lets you claim a building.`;
/** The Control Module Blue claims the new building with: it costs 2 of Blue's upgrades. */
export const CLAIM_MODULE = 2;
const amountWords = (r: { readonly material: Material; readonly amount: number }): string => amount(r.amount, r.material);
/** "first Mine", "second", "third Mine": the word Mine at both ends of the list. */
const onMine = (i: number, of: number): string => `on the ${ORDINAL[i]}${i === 0 || i === of - 1 ? ' Mine' : ''}`;
const RESOURCE_WORDS = spokenList(MINE_RESOURCE_REWARDS.map((r, i, all) => `${amountWords(r)} ${onMine(i, all.length)}`), ITEM);
const UPGRADE_WORDS = spokenList(MINE_UPGRADE_REWARDS.map((n, i, all) => `${n} ${onMine(i, all.length)}`), ITEM);

/** The chain from Ore to Tesseract (RULES.md "Factories (recipes)": each factory's first recipe). */
export const CHAIN_CAPTION = `Each factory needs one of every lower material: ${LONG}a Plate Factory takes Ore; ${LONG}a Sphere Factory takes Ore ${BRIEF}and a Plate; ${LONG}and a Tesseract Factory takes Ore, ${BRIEF}a Plate, ${BRIEF}and a Sphere.`;
/**
 * A higher-value material in a lower one's place: only materials below what the factory makes
 * (so no factory takes its own product and a Tesseract is never an input). The two examples are
 * the pictures' (chain.ts standInRows).
 */
export const STAND_IN_CAPTION = `A higher-value material can stand in for a lower one, ${BRIEF}as long as it is below what the factory makes. Two Plates also make a Sphere, ${LONG}and Ore with two Spheres makes a Tesseract.`;

/** Blue's Power Plant (scene "The Power Plant"): its input faces an ore exit of the Mine's smaller half. */
const PP_AT = { q: 0, r: 1, rot: 1 } as const;
/** Where Power Tokens come from (RULES.md "Production": Power Plants cost nothing to run). */
export const POWER_PLANT_CAPTION = `A Power Plant makes the Power Tokens that pay for running factories. When its number is rolled, ${BRIEF}it runs for free ${BRIEF}and uses up the material in its input.`;
/** What a Power Plant gives (config POWER_PLANT_BASE_YIELD, POWER_PLANT_MATERIAL_YIELD), the start and the limit. */
export const POWER_YIELD_CAPTION = `With nothing in a Power Plant's input, ${BRIEF}you get ${POWER_PLANT_BASE_YIELD === 1 ? '1 Power Token' : `${POWER_PLANT_BASE_YIELD} Power Tokens`}; ${LONG}with Ore, ${BRIEF}${POWER_PLANT_MATERIAL_YIELD.ore}; ${LONG}with a Plate, ${BRIEF}${POWER_PLANT_MATERIAL_YIELD.plate}; ${LONG}with a Sphere, ${BRIEF}${POWER_PLANT_MATERIAL_YIELD.sphere}. ${LONG}Every player starts with a Power Plant and ${STARTING_POWER_TOKENS} Power Tokens, ${BRIEF}and may hold up to ${POWER_TOKEN_CAP}.`;

/** What a screen reader says for the Bonus Tesseract cards of a version. */
const bonusAlt = (g: IntroGroup): string => `The Bonus Tesseract cards ${listWords(bonusKindsOf(g).map(k => BONUS_TITLE[k]))}, each equal to one Tesseract mark.`;
/** What a screen reader says for the win page of a version. */
const winAlt = (g: IntroGroup): string => winRows(g).map(r => `${r.players} players: ${r.toWin} Tesseract marks, one of them a Bonus Tesseract, win`).join('. ') + '.';

/** Leverage cards shown: extra pieces, a free claim, material, Power Tokens. */
export const CARD_EXAMPLES: readonly CardType[] = ['overstockSupplies', 'shortSale', 'solarFlare'];

/**
 * The thrown die of the boards with a roll: larger than printed (readable on a phone), a full
 * throw, then a pause before the buildings it activates light up (ms at Normal speed, before
 * INTRO_SLOWDOWN doubles them).
 */
export const INTRO_DIE = { scale: 2.3, ms: 1250, pauseMs: 250 } as const;

/** The Teleporters of the Teleporter pages, marked. Both buildings are turned so that both portals face the reader (the owner, 2026-12-29). */
const TP_OUT_MARK: Callout = { mark: '▼', at: { piece: 'tout', teleporter: 'output', up: 8 }, text: 'The Teleporter on the output.' };
const TP_IN_MARK: Callout = { mark: '▼', at: { piece: 'tin', teleporter: 'input', up: 8 }, text: 'The Teleporter on the input.' };
const TP_IN_ROT = 0;

const PLATE_COST = FACTORY_POWER_COST.plate;
const SPHERE_COST = FACTORY_POWER_COST.sphere;
const tokens = (n: number): string => `${n} Power Token${n === 1 ? '' : 's'}`;

/** What the values are for (the owner, 2026-12-28): everything bought from the bank is paid in materials. */
export const VALUES_ARE_MONEY = `Materials are also what you pay with: ${ITEM}their value buys ${spokenList(['belts', 'Teleporters', 'Mines', 'Leverage cards'])}.`;

/** The scenes with the pauses still in their captions (pauses.ts); INTRO below is what is shown. */
const SCENES: readonly IntroScene[] = [
  {
    id: 'goal',
    title: 'The goal',
    steps: [{
      caption: goalCaption('any'),
      alt: `Ore, a Plate, a Sphere, and a Tesseract in a row, and ${USUAL_TESSERACTS_TO_WIN} Tesseract marks.`,
      flat: { k: 'goal' },
      // In a game of known size, only its own number of Tesseracts (winning.ts).
      variants: {
        few: { caption: goalCaption('few'), alt: `Ore, a Plate, a Sphere, and a Tesseract in a row, and ${toWinOf('few')} Tesseract marks.` },
        many: { caption: goalCaption('many'), alt: `Ore, a Plate, a Sphere, and a Tesseract in a row, and ${toWinOf('many')} Tesseract marks.` },
      },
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
      caption: `This is the first Mine. Ore comes out of it at ${EXITS.length} different places ${BRIEF}when a board piece with a building is connected to it.`,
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
      // Two pages (the owner, 2026-12-29): what a building is for, then where its input is.
      {
        caption: `A building receives one or more lower-value materials at its inputs, ${BRIEF}which allows it to manufacture a higher-value material.`,
        alt: 'A Plate Factory is placed against the Mine; its input lights up, then its output.',
        parts: [
          { moves: [{ act: { type: 'PLACE_PIECE', stackIndex: 0, coord: { q: PF_AT.q, r: PF_AT.r }, rotation: PF_AT.rot } }], glow: [{ piece: 'st-plateFact-a', buffer: 'input' }] },
          { glow: [{ piece: 'st-plateFact-a', buffer: 'output' }], cue: 'manufacture' },
        ],
      },
      {
        caption: `The side of the board piece with arrows pointing toward the building is the input. It is the only place where material can enter the building. This Plate Factory's input is connected directly to an Ore exit of the Mine.`,
        alt: 'The Plate Factory\'s input lights up, then also the Mine exit it touches.',
        parts: [
          { glow: [{ piece: 'st-plateFact-a', buffer: 'input' }] },
          { glow: [{ piece: 'st-plateFact-a', buffer: 'input' }, { piece: 'mine-1', point: 15 }], cue: 'an Ore exit' },
        ],
      },
      {
        caption: `Once the building carries one of your Control Modules, ${BRIEF}it is yours, ${BRIEF}and Ore flows straight in.`,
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
      side: { player: 0, tray: true, holdings: [0], roll: true },
      // The die lands on the free space beside the Plate Factory, thrown in over the open table.
      throwDice: { q: 1, r: 1, from: { q: 2, r: 1 }, ...INTRO_DIE },
    },
    steps: [
      {
        caption: `When the dice show the number on your Control Module, ${BRIEF}on anyone's turn, ${BRIEF}you may run the building.`,
        alt: 'Red rolls a 3: Blue\'s Plate Factory, with Control Module 3, is activated.',
        parts: [{ moves: [{ act: { type: 'ROLL_DICE', rolls: [3] } }] }],
      },
      {
        caption: `Running a Plate Factory costs ${tokens(PLATE_COST)} ${BRIEF}and turns the Ore into a Plate.`,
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
        // (The words and pauses are the owner's, 2026-12-29.)
        caption: `A Sphere Factory needs two materials, ${BRIEF}one on each input. To generate a Sphere, ${BRIEF}the factory needs an Ore and a Plate, ${BRIEF}or two Plates. The Plate usually comes from a Plate Factory's output. ${ITEM}As soon as the two buildings are properly connected, ${BRIEF}the Plate moves immediately.`,
        alt: 'A Sphere Factory is placed against the Plate Factory\'s output and gets Blue\'s Control Module 4; the Plate moves into its first input.',
        parts: [
          { turnTo: { seat: 0, phase: 'placePiece' }, moves: [{ act: { type: 'PLACE_PIECE', stackIndex: 0, coord: { q: SF_AT.q, r: SF_AT.r }, rotation: SF_AT.rot } }] },
          { turnTo: { seat: 0, phase: 'roundEnd' }, moves: [{ act: { type: 'CLAIM_BUILDING', pieceId: 'st-sphereFact-a', controlModule: 4, fromFreeClaim: true } }] },
          { turnTo: { seat: 0, phase: 'actions' }, moves: [{ act: { type: 'END_ACTIONS' } }], cue: 'the Plate moves' },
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
        caption: `When its number is rolled, ${ITEM}the Ore and the Plate, ${BRIEF}plus ${tokens(SPHERE_COST)} from the player, ${BRIEF}allow the building to generate the Sphere.`,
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
      caption: STAYS_CAPTION,
      alt: 'The Sphere Factory\'s two inputs and its output light up, then only the output, where the Sphere it made is waiting.',
      parts: [
        { glow: [{ piece: 'st-sphereFact-a', buffer: 'input' }, { piece: 'st-sphereFact-a', buffer: 'output' }] },
        { glow: [{ piece: 'st-sphereFact-a', buffer: 'output' }], cue: 'What a building makes' },
      ],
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
      caption: `Material never enters through any other side: ${ITEM}a Mine exit or a belt facing a building's belt connection point ${BRIEF}puts nothing into it.`,
      alt: 'A Plate Factory touches Mine exits with a side that has no input; when material moves, its input stays empty.',
      parts: [{
        moves: [{ act: { type: 'END_ACTIONS' } }],
        glow: [{ piece: 'pf', buffer: 'input' }],
        callouts: SIDE_PF.facing.map(point => ({ mark: '✗', at: { piece: 'pf', point }, text: 'Belt connection points: nothing enters here.' })),
      }],
    }],
  },
  {
    // The whole chain, once the player has seen a Plate Factory and a Sphere Factory run (chain.ts
    // works the pictures out from the engine's recipes; the tests check these captions against it).
    id: 'chain',
    title: 'From Ore to Tesseract',
    steps: [
      {
        caption: CHAIN_CAPTION,
        alt: `${chainRows().map(r => `${BUILDING_NAME[r.factory]}: ${supplyWords(r.inputs)} ${r.inputs.length === 1 ? 'makes' : 'make'} a ${MATERIAL_NAME[r.product]}`).join('. ')}. The Ore comes from the Mine.`,
        flat: { k: 'chain' },
        rowCues: chainRows().map(r => `a ${BUILDING_NAME[r.factory]} takes`),
      },
      {
        caption: STAND_IN_CAPTION,
        alt: `${standInRows().map(r => `${BUILDING_NAME[r.factory]}: ${supplyWords(r.base)}, or ${supplyWords(r.swapped)}, make a ${MATERIAL_NAME[r.product]}`).join('. ')}. The material standing in is ringed.`,
        flat: { k: 'standIn' },
      },
    ],
  },
  {
    // Where the Power Tokens that pay for running factories come from: Blue's Power Plant, with
    // Control Module 2 and Ore from the Mine in its input, runs on Red's roll of 2.
    id: 'power-plant',
    title: 'The Power Plant',
    board: {
      start: {
        scene: { pieces: [MINE, { id: 'pp', type: 'powerPlant', q: PP_AT.q, r: PP_AT.r, rot: PP_AT.rot, claims: [[0, 2]], input: ['ore'] }] },
        turn: { seat: 1, phase: 'roll' },
        players: [{ power: STARTING_POWER_TOKENS }],
      },
      portraitTurn: 1.5,
      side: { player: 0, holdings: [0], roll: true },
      throwDice: { q: 1, r: 1, from: { q: 2, r: 1 }, ...INTRO_DIE },
    },
    steps: [
      {
        caption: POWER_PLANT_CAPTION,
        alt: `Red rolls a 2: Blue's Power Plant, with Control Module 2, runs; the Ore in its input is used up and Blue's Power Tokens go from ${STARTING_POWER_TOKENS} to ${STARTING_POWER_TOKENS + POWER_PLANT_MATERIAL_YIELD.ore}.`,
        parts: [{ moves: [{ act: { type: 'ROLL_DICE', rolls: [2] } }] }],
      },
    ],
  },
  {
    id: 'power-yield',
    title: 'The Power Plant',
    steps: [
      {
        caption: POWER_YIELD_CAPTION,
        alt: `A Power Plant with nothing in its input gives ${tokens(POWER_PLANT_BASE_YIELD)}, with Ore ${tokens(POWER_PLANT_MATERIAL_YIELD.ore)}, with a Plate ${tokens(POWER_PLANT_MATERIAL_YIELD.plate)}, with a Sphere ${tokens(POWER_PLANT_MATERIAL_YIELD.sphere)}.`,
        flat: { k: 'powerYield' },
        rowCues: ['With nothing', 'with Ore', 'with a Plate', 'with a Sphere'],
      },
    ],
  },
  {
    id: 'belts',
    title: 'Belts',
    board: {
      start: { scene: { pieces: CHAIN }, turn: { seat: 0, phase: 'actions' } },
      portraitTurn: 1.5,
      // Every piece the scene shows, with room all round (the top tile was clipped on a phone).
      frame: { pieces: ['mine-1', 'b1', 'b2', 'pf'], pad: 12 },
      side: { player: 0, supply: true, holdings: [0] },
    },
    steps: [
      {
        caption: `A belt lies on one board piece ${BRIEF}and joins two of its connection points. Belts continue from piece to piece where their ends meet.`,
        alt: 'Blue lays a belt across a blank piece, then a second belt on the next piece, starting where the first one ends.',
        parts: [{
          moves: [
            { act: { type: 'PLACE_BELT', pieceId: 'b1', fromPoint: CHAIN_BELTS[0].from, toPoint: CHAIN_BELTS[0].to } },
            { act: { type: 'PLACE_BELT', pieceId: 'b2', fromPoint: CHAIN_BELTS[1].from, toPoint: CHAIN_BELTS[1].to } },
          ],
        }],
      },
      {
        caption: `To feed a building, ${BRIEF}the belt lies on the piece next to it, ${BRIEF}with one end facing the building's input.`,
        alt: 'Ore travels from the Mine along the two belts into the input of Blue\'s Plate Factory.',
        parts: [{
          moves: [{ act: { type: 'END_ACTIONS' } }],
          callouts: [{ mark: '✓', at: { piece: 'b2', point: CHAIN_BELTS[1].to }, text: 'The belt\'s end faces the input.' }],
        }],
      },
    ],
  },
  {
    id: 'belt-rules',
    title: 'Belts',
    board: {
      start: TIGHT.start,
      portraitTurn: 1.5,
      // Close on the blank tile the belt is tried on (and Red's factory beside it in the next step).
      frame: { pieces: ['b1', 'rpf'], pad: 6 },
    },
    steps: [
      {
        caption: `No tight turns: ${ITEM}the two ends of a belt must be more than two connection points apart.`,
        alt: 'A belt being tried starts at one point of a blank piece; its other end moves from one lit point to the next, never onto the crossed-out points next to the start.',
        parts: beltTrialParts(TIGHT),
      },
      {
        caption: 'A belt end may not face the input or output of another player\'s building. Here the point next to Red\'s input is refused.',
        alt: 'Beside Red\'s Plate Factory, a belt being tried moves its end between the lit points of a blank piece; the point facing Red\'s input is locked and the points next to the start are crossed out.',
        parts: beltTrialParts(RIVAL_TRIAL),
      },
    ],
  },
  {
    id: 'values',
    title: 'Material values',
    steps: [
      {
        caption: `${VALUES_ARE_MONEY} ${LONG}Ore is worth ${MATERIAL_VALUES.ore}.`,
        alt: `One Ore and its value, ${MATERIAL_VALUES.ore}.`,
        flat: { k: 'values', stage: 1 },
      },
      {
        caption: `A Plate is worth ${MATERIAL_VALUES.plate}.`,
        alt: `One Plate equals ${MATERIAL_VALUES.plate} Ore.`,
        flat: { k: 'values', stage: 2 },
      },
      {
        caption: `A Sphere is worth ${MATERIAL_VALUES.sphere}.`,
        alt: `One Sphere equals 2 Plates and an Ore, which equal ${MATERIAL_VALUES.sphere} Ore.`,
        flat: { k: 'values', stage: 3 },
      },
      {
        caption: `A Tesseract is worth ${MATERIAL_VALUES.tesseract}. Prices are paid in these values. The bank can break a material down into lower-value ones of the same total value, ${BRIEF}but it cannot exchange materials for a higher-value one.`,
        alt: `One Tesseract equals 3 Spheres and 2 Ore, which equal ${MATERIAL_VALUES.tesseract} Ore.`,
        flat: { k: 'values', stage: 4 },
      },
    ],
  },
  {
    // What a turn is made of, and that placing a building is not claiming it (the owner, 2026-12-30).
    id: 'turn-steps',
    title: 'The steps of a turn',
    steps: [{
      caption: TURN_STEPS_CAPTION,
      alt: 'The four steps of a turn, numbered: 1 Place a piece, 2 Roll, 3 Actions, 4 Place meeple, each with what is done in it.',
      flat: { k: 'turnSteps' },
      rowCues: ['you place a piece', 'you roll the dice', 'you take your actions', 'you place your meeple'],
    }],
  },
  {
    // Blue owns one Plate Factory and places another: it has no Control Module until Blue claims it.
    id: 'turn-claim',
    title: 'The steps of a turn',
    board: {
      start: {
        scene: { pieces: [MINE, { id: 'pf', type: 'plateFact', q: -1, r: 0, rot: 3, claims: [[0, 3]], input: ['ore'] }] },
        turn: { seat: 0, phase: 'placePiece', order: [1, 0] },
        stack: ['plateFact', 'blank'],
      },
      // Seen from the other side, as the other pages with the meeple.
      turn: 3,
      portraitTurn: 1.5,
      side: { player: 0, tray: true, upgrades: true },
    },
    steps: [
      {
        caption: UNCLAIMED_CAPTION,
        alt: 'Blue places a second Plate Factory beside the Mine. It carries no Control Module; Blue\'s first Plate Factory carries Control Module 3.',
        parts: [{ moves: [{ act: { type: 'PLACE_PIECE', stackIndex: 0, coord: { q: 0, r: 1 }, rotation: 2 } }] }],
      },
      {
        caption: CLAIM_CAPTION,
        alt: `Blue's meeple goes on the Mine's upgrade point and the round ends with ${FIRST_MINE_UPGRADES} upgrades for Blue. Blue uses ${CLAIM_MODULE} of them: Control Module ${CLAIM_MODULE} travels from the tray onto the new Plate Factory.`,
        parts: [
          { turnTo: { seat: 0, phase: 'placeMeeple' }, moves: [{ act: { type: 'PLACE_MEEPLE', pieceId: 'mine-1', slotIndex: 1 } }, { act: { type: 'END_TURN' } }], cue: 'place your meeple' },
          { moves: [{ act: { type: 'CLAIM_BUILDING', pieceId: 'st-plateFact-a', controlModule: CLAIM_MODULE, fromFreeClaim: true } }], cue: 'use your upgrades' },
        ],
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
      // Seen from the other side: the meeple stands in front of the building.
      turn: 3,
      portraitTurn: 1.5,
      side: { player: 0, tray: true, upgrades: true },
    },
    steps: [
      {
        caption: `At the end of every round ${BRIEF}each player gets Control Module upgrades: ${ITEM}one for each Mine on the board, ${BRIEF}for any of their buildings.`,
        alt: 'Blue, last in the round, places the meeple and ends the turn; the round ends and Blue has 1 upgrade.',
        parts: [{ moves: [{ act: { type: 'PLACE_MEEPLE', pieceId: 'pf' } }, { act: { type: 'END_TURN' } }] }],
      },
      {
        caption: `An upgrade swaps the Control Module on one of your buildings for a higher one from your tray, ${ITEM}one number per upgrade. Only numbers still in your tray can be used.`,
        alt: 'Control Module 4 travels from Blue\'s tray to the Plate Factory and Control Module 3 goes back to the tray.',
        parts: [{ moves: [{ act: { type: 'UPGRADE_BUILDING', pieceId: 'pf', oldModule: 3, newModule: 4, freeCredits: 1 } }] }],
      },
    ],
  },
  {
    id: 'meeple',
    title: 'The meeple',
    board: {
      start: MEEPLE_START,
      // Seen from the other side: the meeple stands in front of the building.
      turn: 3,
      portraitTurn: 1.5,
      side: { player: 0, holdings: [0], upgrades: true },
    },
    steps: [
      {
        caption: 'Your turn ends by placing your meeple. Every Mine has two meeple points.',
        alt: 'The two meeple points of the Mine light up.',
        parts: [{ glow: [{ piece: 'mine-1', slot: 0 }, { piece: 'mine-1', slot: 1 }], callouts: [{ mark: '1', at: { piece: 'mine-1', slot: 0 }, text: 'Resource point' }, { mark: '2', at: { piece: 'mine-1', slot: 1 }, text: 'Upgrade point' }] }],
      },
      {
        caption: `The resource point gives material at the end of the round: ${ITEM}${RESOURCE_WORDS}.`,
        alt: `Blue's meeple goes on the resource point, the round ends, and ${amountWords(MINE_RESOURCE_REWARDS[0]!)} fly to Blue.`,
        parts: [{ moves: [{ act: { type: 'PLACE_MEEPLE', pieceId: 'mine-1', slotIndex: 0 } }, { act: { type: 'END_TURN' } }] }],
      },
      {
        caption: `The upgrade point adds upgrades at the end of the round: ${ITEM}${UPGRADE_WORDS}. It also lets you claim one building. Apart from Leverage cards, ${BRIEF}this is the only way to claim another building.`,
        alt: `Another round: Blue's meeple goes on the upgrade point, the round ends, and Blue has ${FIRST_MINE_UPGRADES} upgrades: 1 for the Mine on the board and ${MINE_UPGRADE_REWARDS[0]} from the upgrade point.`,
        parts: [{ jump: MEEPLE_START, moves: [{ act: { type: 'PLACE_MEEPLE', pieceId: 'mine-1', slotIndex: 1 } }, { act: { type: 'END_TURN' } }] }],
      },
    ],
  },
  {
    // Right after the page on the upgrade point, which gives the claim.
    id: 'more-modules',
    title: 'More Control Modules',
    board: {
      start: moreModulesStart(1),
      portraitTurn: 1.5,
      side: { player: 0, tray: true, holdings: [0], roll: true },
      throwDice: { q: 1, r: 1, from: { q: 2, r: 1 }, ...INTRO_DIE },
    },
    steps: [{
      caption: MORE_MODULES_CAPTION,
      alt: `Control Module ${MORE_MODULES[1]} travels from Blue's tray onto the Plate Factory beside Control Module ${MORE_MODULES[0]}, and in another round Control Module ${MORE_MODULES[2]} too. Then Red rolls a ${MORE_MODULES[1]} and Blue runs the factory: a Plate is made.`,
      parts: [
        { moves: [{ act: { type: 'CLAIM_BUILDING', pieceId: 'pf', controlModule: MORE_MODULES[1], fromFreeClaim: true } }], cue: 'add a Control Module' },
        { jump: moreModulesStart(2), moves: [{ act: { type: 'CLAIM_BUILDING', pieceId: 'pf', controlModule: MORE_MODULES[2], fromFreeClaim: true } }], cue: 'up to' },
        { turnTo: { seat: 1, phase: 'roll' }, moves: [{ act: { type: 'ROLL_DICE', rolls: [MORE_MODULES[1]] } }], cue: 'any of its numbers' },
        { moves: [{ act: { type: 'OPERATE_BUILDING', pieceId: 'pf', ownerId: 0 }, seat: 0 }] },
      ],
    }],
  },
  {
    id: 'meeple-own',
    title: 'The meeple',
    board: {
      start: OWN_BUILDING_START,
      turn: 3,
      portraitTurn: 1.5,
      side: { player: 0, holdings: [0], upgrades: true },
    },
    steps: [
      {
        caption: OWN_BUILDING_CAPTION,
        alt: 'Blue\'s meeple goes on Blue\'s Plate Factory, which holds a Plate in its output. At the end of the round Blue collects the Plate and runs the factory once: a new Plate comes out.',
        parts: [
          { moves: [{ act: { type: 'PLACE_MEEPLE', pieceId: 'pf' } }, { act: { type: 'END_TURN' } }] },
          { moves: [{ act: { type: 'COLLECT_OUTPUT', pieceId: 'pf' } }], cue: 'you may collect the material' },
          { moves: [{ act: { type: 'OPERATE_BUILDING', pieceId: 'pf' } }], cue: 'run the building once' },
        ],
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
            { id: 'tout', type: 'plateFact', q: -1, r: 0, rot: 3, claims: [[0, 3]], input: ['ore'] },
            { id: 'tin', type: 'plateFact', q: -2, r: 1, rot: TP_IN_ROT, claims: [[0, 4]] },
          ],
        },
        turn: { seat: 0, phase: 'actions' },
        // Enough Ore for both Teleporters and for the input of the last page.
        players: [{ materials: { ore: teleporterCost(0) + teleporterCost(1) + 1 } }],
      },
      // Seen so that both portals face the reader, close on the two buildings (the Mine runs off the edge).
      turn: 4,
      frame: { pieces: ['tout', 'tin'], pad: -14 },
      closeUp: { model: 'teleporter', name: 'Teleporter' },
      side: { player: 0, supply: true, holdings: [0], roll: true },
      // The die lands on the free space beside both Plate Factories, away from the Mine (the frame is close: drawn a little smaller).
      throwDice: { q: -2, r: 0, from: { q: -3, r: 0 }, ...INTRO_DIE, scale: 1.5 },
    },
    steps: [
      {
        caption: `In your actions step, ${BRIEF}you can buy a Teleporter ${BRIEF}and place it on an input or the output of a building you have claimed. It costs the number of Teleporters on the board plus 1: ${ITEM}${teleporterCost(0)} for the first, ${BRIEF}${teleporterCost(1)} for the next, ${BRIEF}and so on. Each player has ${TELEPORTER_COUNT}, ${BRIEF}and a placed Teleporter cannot be moved or removed for the rest of the game.`,
        alt: `Blue buys two Teleporters: one goes on the output of a Plate Factory for ${teleporterCost(0)} Ore, the next on the input of another for ${teleporterCost(1)} Ore.`,
        parts: [
          { moves: [{ act: { type: 'PLACE_TELEPORTER', pieceId: 'tout', bufferType: 'output' } }], callouts: [TP_OUT_MARK], cue: 'place it on' },
          { moves: [{ act: { type: 'PLACE_TELEPORTER', pieceId: 'tin', bufferType: 'input' } }], callouts: [TP_OUT_MARK, TP_IN_MARK], cue: `${teleporterCost(1)} for the next` },
        ],
      },
      {
        caption: 'A Teleporter on a building\'s output sends what the building makes straight into your inventory.',
        alt: 'A 3 is rolled and Blue runs the Plate Factory with a Teleporter on its output: the Plate goes into the portal and arrives in Blue\'s inventory.',
        parts: [
          { turnTo: { seat: 1, phase: 'roll' }, moves: [{ act: { type: 'ROLL_DICE', rolls: [3] } }], callouts: [TP_OUT_MARK] },
          { moves: [{ act: { type: 'OPERATE_BUILDING', pieceId: 'tout', ownerId: 0 }, seat: 0 }], callouts: [TP_OUT_MARK] },
        ],
      },
      {
        caption: 'A Teleporter on an input lets you fill that input from your inventory when the building runs.',
        alt: 'A 4 is rolled and Blue runs the other Plate Factory: an Ore leaves Blue\'s inventory, comes out of the portal on its input, and a Plate is made.',
        parts: [
          { turnTo: { seat: 1, phase: 'roll' }, moves: [{ act: { type: 'ROLL_DICE', rolls: [4] } }], callouts: [TP_IN_MARK] },
          { moves: [{ act: { type: 'OPERATE_BUILDING', pieceId: 'tin', ownerId: 0, supply: ['ore'] }, seat: 0 }], callouts: [TP_IN_MARK] },
        ],
      },
    ],
  },
  {
    id: 'dice',
    title: 'More Mines, more dice',
    steps: [
      {
        caption: `One die is rolled for each Mine on the board. With one Mine, ${BRIEF}every number from 1 to 6 is equally likely.`,
        alt: 'One Mine, one die, and six bars of the same height for the totals 1 to 6.',
        flat: { k: 'dice', mines: 1 },
      },
      {
        caption: `With two Mines, ${BRIEF}${likeliest(2).join(' and ')} comes up most often ${BRIEF}and 1 never: ${ITEM}Control Modules near ${likeliest(2)[0]} now run most often.`,
        alt: `Two Mines, two dice, and bars for the totals 2 to 12, highest at ${likeliest(2).join(' and ')}.`,
        flat: { k: 'dice', mines: 2 },
      },
      {
        caption: `With three Mines ${BRIEF}the middle numbers, ${BRIEF}${likeliest(3).join(' and ')}, ${BRIEF}come up most often.`,
        alt: `Three Mines, three dice, and bars for the totals 3 to 18, highest at ${likeliest(3).join(' and ')}.`,
        flat: { k: 'dice', mines: 3 },
      },
    ],
  },
  {
    id: 'cards',
    title: 'Leverage cards',
    steps: [{
      caption: `Leverage cards bend the rules in your favor: ${ITEM}extra pieces, ${BRIEF}free claims, ${BRIEF}material, ${BRIEF}Power Tokens. You buy them in your actions step, ${BRIEF}for the number of Mines + 1, ${BRIEF}and may play up to ${MAX_CARDS_PLAYED_PER_TURN} a turn.`,
      alt: `Leverage cards: ${listWords(CARD_EXAMPLES.map(c => CARD_NAME[c]))}. With one Mine a card costs ${cardCost(1)}.`,
      flat: { k: 'cards', cards: CARD_EXAMPLES },
    }],
  },
  {
    // A simple strategy (the owner, 2026-12-23; strategy.ts): a factory line from the Mine to a
    // Tesseract, built up as it is named, then each run one roll of the die.
    id: 'strategy',
    title: 'A simple strategy',
    board: {
      start: STRATEGY_EMPTY,
      frame: { pieces: STRATEGY_PIECES.map(p => p.id), pad: 3 },
      portraitTurn: 1.5,
      side: { player: 0, holdings: [0], roll: true },
      throwDice: { q: 1, r: 1, from: { q: 2, r: 1 }, ...INTRO_DIE },
    },
    steps: [
      {
        caption: STRATEGY_LINE_CAPTION,
        alt: 'Beside the Mine two Plate Factories, a Sphere Factory, and a Tesseract Factory of Blue\'s are placed one after another, then five belts; Ore flows into every input that needs it.',
        parts: STRATEGY_BUILD,
      },
      {
        caption: STRATEGY_RUN_CAPTION,
        alt: `Red rolls a ${STRATEGY_MODULES.pfa}, a ${STRATEGY_MODULES.pfb}, and a ${STRATEGY_MODULES.sf}: Blue runs each Plate Factory and the Sphere Factory in turn, and the Plates and the Sphere move on into the next inputs.`,
        parts: [
          { turnTo: { seat: 1, phase: 'roll' }, moves: [{ act: { type: 'ROLL_DICE', rolls: [STRATEGY_MODULES.pfa] } }] },
          { moves: [{ act: { type: 'OPERATE_BUILDING', pieceId: 'pfa', ownerId: 0 }, seat: 0 }] },
          { turnTo: { seat: 1, phase: 'roll' }, moves: [{ act: { type: 'ROLL_DICE', rolls: [STRATEGY_MODULES.pfb] } }] },
          { moves: [{ act: { type: 'OPERATE_BUILDING', pieceId: 'pfb', ownerId: 0 }, seat: 0 }] },
          { turnTo: { seat: 1, phase: 'roll' }, moves: [{ act: { type: 'ROLL_DICE', rolls: [STRATEGY_MODULES.sf] } }] },
          { moves: [{ act: { type: 'OPERATE_BUILDING', pieceId: 'sf', ownerId: 0 }, seat: 0 }] },
        ],
      },
      {
        caption: STRATEGY_TESSERACT_CAPTION,
        alt: `Red rolls a ${STRATEGY_MODULES.tf}: Blue runs the Tesseract Factory, and a Tesseract appears at its output.`,
        parts: [{ turnTo: { seat: 1, phase: 'roll' }, moves: [{ act: { type: 'ROLL_DICE', rolls: [STRATEGY_MODULES.tf] } }] },
          { moves: [{ act: { type: 'OPERATE_BUILDING', pieceId: 'tf', ownerId: 0 }, seat: 0 }] }],
      },
    ],
  },
  {
    // The Bonus Tesseracts and how to win (the owner, 2026-12-23; after the strategy, 2026-12-29), for the
    // game's number of players (winning.ts): each step has words for 2 to 4 and for 5 or 6 players.
    id: 'bonuses',
    title: 'Bonus Tesseracts',
    steps: [
      {
        caption: bonusCaption('any'),
        alt: bonusAlt('any'),
        flat: { k: 'bonuses' },
        variants: { few: { caption: bonusCaption('few'), alt: bonusAlt('few') }, many: { caption: bonusCaption('many'), alt: bonusAlt('many') } },
      },
      {
        caption: bonusRulesCaption('any'),
        alt: shown(bonusRulesCaption('any')),
        flat: { k: 'bonusRules' },
        variants: { few: { caption: bonusRulesCaption('few'), alt: shown(bonusRulesCaption('few')) }, many: { caption: bonusRulesCaption('many'), alt: shown(bonusRulesCaption('many')) } },
      },
    ],
  },
  {
    // Each Bonus Tesseract won once, quickly, on a board of its own (the owner, 2026-12-24; bonusBoards.ts).
    id: 'bonus-how',
    title: 'Bonus Tesseracts',
    board: {
      start: investorBoard('any'),
      startFor: investorBoard,
      frame: { pieces: BONUS_FRAME, pad: 3 },
      portraitTurn: 1.5,
      // The numbers of the belts already laid stay while the next is laid.
      keepMarks: true,
      side: { player: 0, bonuses: true, travel: false },
    },
    steps: [{
      caption: bonusHowCaption('any'),
      alt: bonusHowAlt('any'),
      partsFor: bonusParts,
      variants: { few: { caption: bonusHowCaption('few'), alt: bonusHowAlt('few') }, many: { caption: bonusHowCaption('many'), alt: bonusHowAlt('many') } },
    }],
  },
  {
    id: 'win',
    title: 'How you win',
    steps: [{
      caption: winCaption('any'),
      alt: winAlt('any'),
      flat: { k: 'win' },
      variants: { few: { caption: winCaption('few'), alt: winAlt('few') }, many: { caption: winCaption('many'), alt: winAlt('many') } },
    }],
  },
  {
    id: 'close',
    title: 'Ready to play',
    steps: [{
      caption: `That is all you need to start. The game guide ${BRIEF}(the book button) ${BRIEF}explains every rule, ${BRIEF}and Tutorial mode suggests a move at each of your decisions.`,
      alt: 'The game guide\'s book button and the Tutorial mode bulb.',
      flat: { k: 'close' },
    }],
  },
];

/** Words as shown, and as read aloud when that has pauses. */
const voiced = <T extends { readonly caption: string }>(w: T): T => {
  const say = said(w.caption);
  return { ...w, caption: shown(w.caption), ...(say === null ? {} : { say }) };
};

export const INTRO: readonly IntroScene[] = SCENES.map(scene => ({
  ...scene,
  steps: scene.steps.map(step => ({ ...voiced(step), ...(step.variants ? { variants: { few: voiced(step.variants.few), many: voiced(step.variants.many) } } : {}) })),
}));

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
