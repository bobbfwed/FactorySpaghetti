// Information cards: what a part of the table is, what it is doing right now, and how it works, in
// the rulebook's words (the owner's item 14). Pure functions of the game state and the engine's
// config, so a card can never disagree with the rules engine and can be tested without a browser.
// The card itself is drawn by src/ui/game/aboutCard.ts.
//
// Only public information: owners, Control Modules, what lies in buffers, belts, teleporters,
// meeples, the number of pieces in a stack and a face-up top piece, the number of cards in the
// deck. Never a card in a hand or the order of a stack.

import type { BoardPiece, GameState, PlayerId } from '../engine/state';
import type { Material, PieceType } from '../engine/config';
import {
  BELT_COST, FACTORY_POWER_COST, FACTORY_RECIPES, INVENTORY_CAP, MATERIAL_VALUES, MAX_CARDS_PLAYED_PER_TURN,
  PIECE_COUNTS, POWER_PLANT_BASE_YIELD, POWER_PLANT_MATERIAL_YIELD, POWER_TOKEN_CAP, cardCost, teleporterCost,
} from '../engine/config';
import { moduleBelowFloor } from '../engine/rules/modules';
import { mineSlotReward } from '../engine/rules/mineRewards';
import { teleporterOn, teleportersOf } from '../engine/rules/teleporters';
import { revealedStack } from '../engine/rules/pieces';
import type { Target } from '../table/types';
import { BUILDING_NAME, MATERIAL_NAME } from '../session/describe';

/** A place in the game guide: a topic, and a heading in it (or null for the top). */
export interface GuideLink { readonly topic: string; readonly anchor: string | null; readonly label: string }

/**
 * Every guide link a card can show, in one table. `label` is the topic's title, or the heading's
 * text for a link to a heading (a test checks each topic and heading exists with that text).
 */
export const GUIDE_LINKS = {
  powerPlant: { topic: 'production', anchor: 'power-plants', label: 'Power Plants' },
  factories: { topic: 'factories', anchor: null, label: 'Factories and recipes' },
  mines: { topic: 'mines', anchor: null, label: 'Mines' },
  minePoints: { topic: 'mines', anchor: 'points', label: 'Meeple points' },
  pieces: { topic: 'table', anchor: 'pieces', label: 'The board pieces' },
  belts: { topic: 'belts', anchor: null, label: 'Belts' },
  teleporters: { topic: 'teleporters', anchor: null, label: 'Teleporters' },
  stacks: { topic: 'table', anchor: 'stacks', label: 'The three stacks' },
  cards: { topic: 'cards', anchor: null, label: 'Leverage cards' },
  claiming: { topic: 'claiming', anchor: null, label: 'Claiming and upgrading buildings' },
  moving: { topic: 'moving', anchor: null, label: 'Moving material' },
  meeple: { topic: 'step-meeple', anchor: null, label: 'Step 4: Place your meeple' },
} as const satisfies Record<string, GuideLink>;

/** One step of a card's small example picture: a piece, or what flows to the next piece. */
export type DiagramStep =
  | { readonly k: 'piece'; readonly type: PieceType | 'owner'; readonly label: string; readonly focus: boolean }
  | { readonly k: 'flow'; readonly item: Material | 'power'; readonly label: string };

/** What a card says. `seat`: the owner (the title takes their colour), or null. */
export interface AboutCard {
  readonly kind: 'building' | 'mine' | 'minePoint' | 'blank' | 'belt' | 'teleporter' | 'stack' | 'deck';
  readonly title: string;
  readonly seat: number | null;
  /** "Right now": facts about this very part, the reason a tap did nothing first (when given). */
  readonly now: readonly string[];
  /** "How it works": a few plain sentences from the rules. */
  readonly how: readonly string[];
  /** The small example picture: rows of steps (a chain; for a factory also what pays for a run). */
  readonly diagram: readonly (readonly DiagramStep[])[];
  readonly guide: GuideLink;
  /** A second way on: another guide place, or the panel of Leverage cards played. */
  readonly also: GuideLink | 'plays' | null;
}

export interface AboutOptions {
  /** Display name of a seat. */
  readonly names: (id: PlayerId) => string;
  /** This device's seat (its own things are "yours"), or null for a visitor. */
  readonly me: PlayerId | null;
  /** Why a tap there did nothing right now (the play controller's reason), shown first. */
  readonly reason?: string | null;
}

const MINE_ORDINAL = ['first', 'second', 'third'] as const;
/** Faces of a die: the highest a die shows (the engine rolls one six-sided die per Mine). */
const DIE_FACES = 6;
const cnt = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const article = (name: string): string => (/^[AEIOU]/i.test(name) ? `an ${name}` : `a ${name}`);

/** "a, b and c" (or "a, b or c"). */
function listWords(items: readonly string[], last = 'and'): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]!}`;
}

/** "2 Ore", "1 Plate", "3 Spheres". */
function matCount(m: Material, n: number): string {
  return m === 'ore' ? `${n} Ore` : cnt(n, MATERIAL_NAME[m], `${MATERIAL_NAME[m]}s`);
}

/** The building types and other pieces the engine has (from its piece counts), Mines included. */
export const PIECE_KINDS: readonly PieceType[] = Object.keys(PIECE_COUNTS) as PieceType[];

/** Whether a tap on this kind of target can have a card (an empty space has none; the discard pile has its own panel). */
export function hasAbout(t: Target): boolean {
  return t.kind !== 'cell' && t.kind !== 'discard';
}

/** "Mine 1" for mine-1; by order on the board otherwise. */
function mineNumber(g: GameState, mineId: string): number {
  const printed = /^mine-(\d+)$/.exec(mineId);
  if (printed) return Number(printed[1]);
  return g.board.filter(p => p.type === 'mine').findIndex(p => p.id === mineId) + 1;
}

/** The name of a part for "About the …" in a menu. */
export function aboutLabel(g: GameState, t: Target): string {
  const piece = 'pieceId' in t ? g.board.find(p => p.id === t.pieceId) : undefined;
  if (t.kind === 'mineSlot' && piece) return `About the ${t.slot === 1 ? 'upgrade' : 'resource'} point`;
  if (piece) return piece.type === 'mine' ? `About Mine ${mineNumber(g, piece.id)}` : `About the ${BUILDING_NAME[piece.type]}`;
  return 'About this';
}

/** The menu entry's id for "About the …" (the play controller adds it as the menu's last entry). */
export const ABOUT_ITEM = 'about';

/**
 * The card for what a tap hit, or null when there is none (an empty space, the discard pile, a
 * piece no longer on the board). A tap near a hole or a buffer of a building is about the building;
 * near a teleporter, about the teleporter.
 */
export function aboutFor(g: GameState, t: Target, opts: AboutOptions): AboutCard | null {
  const reason = opts.reason ? [`Right now: ${opts.reason}`] : [];
  const card = ((): AboutCard | null => {
    switch (t.kind) {
      case 'cell': case 'discard': return null;
      case 'deck': return deckCard(g);
      case 'stack': return stackCard(g, t.index);
      case 'belt': return beltCard(g, t.beltId, opts);
      case 'mineSlot': {
        const mine = g.board.find(p => p.id === t.pieceId);
        return mine && mine.type === 'mine' && (t.slot === 0 || t.slot === 1) ? minePointCard(g, mine, t.slot, opts) : null;
      }
      case 'buffer': {
        const piece = g.board.find(p => p.id === t.pieceId);
        if (!piece) return null;
        const buf = t.buffer === 'input' ? piece.input : piece.output;
        const owner = teleporterOn(buf, t.slot ?? 0);
        return owner !== null ? teleporterCard(g, piece, t.buffer, t.slot ?? 0, owner, opts) : pieceCard(g, piece, opts);
      }
      case 'piece': case 'point': {
        const piece = g.board.find(p => p.id === t.pieceId);
        if (!piece) return null;
        const c = pieceCard(g, piece, opts);
        if (t.kind !== 'point') return c;
        const belt = g.belts.find(b => b.pieceId === piece.id && (b.fromPoint === t.point || b.toPoint === t.point));
        return belt ? { ...c, now: [...c.now, `${possessive(belt.ownerId, opts)} belt ends at the point you tapped.`] } : c;
      }
    }
  })();
  return card ? { ...card, now: [...reason, ...card.now] } : null;
}

function possessive(id: number, opts: AboutOptions): string {
  return id === opts.me ? 'Your' : `${opts.names(id as PlayerId)}'s`;
}
function who(id: number, opts: AboutOptions): string {
  return id === opts.me ? 'you' : opts.names(id as PlayerId);
}

function pieceCard(g: GameState, piece: BoardPiece, opts: AboutOptions): AboutCard {
  if (piece.type === 'mine') return mineCard(g, piece, opts);
  if (piece.type === 'blank') return blankCard(g, piece, opts);
  return buildingCard(g, piece, opts);
}

// ── Buildings ─────────────────────────────────────────────────────────────────

/** The material in a buffer, in words: "Ore and an empty slot", "empty". */
function slotWords(slots: readonly (Material | null)[]): string {
  const held = slots.filter((s): s is Material => s !== null);
  if (held.length === 0) return 'empty';
  const empty = slots.length - held.length;
  const words = held.map(m => MATERIAL_NAME[m]);
  return empty > 0 ? `${listWords(words)}, ${cnt(empty, 'empty slot', 'empty slots')}` : listWords(words);
}

/** Facts every board piece shares: belts on it, and (for a building) teleporters and meeples. */
function belongings(g: GameState, piece: BoardPiece, opts: AboutOptions): string[] {
  const out: string[] = [];
  for (const [buf, name] of [[piece.input, 'input'], [piece.output, 'output']] as const) {
    const n = buf?.slots.length ?? 0;
    for (const t of teleportersOf(buf)) {
      const where = name === 'output' ? 'its output' : n > 1 ? `input ${t.slot + 1}` : 'its input';
      out.push(`${possessive(t.owner, opts)} teleporter is on ${where}.`);
    }
  }
  for (const p of g.players) {
    if (p.meepleOnPieceId === piece.id && p.meepleSlotIndex === null) {
      out.push(`${possessive(p.id, opts)} meeple stands on it: in the round-end steps ${who(p.id, opts)} may load, run and collect this building.`);
    }
  }
  const belts = g.belts.filter(b => b.pieceId === piece.id);
  if (belts.length > 0) out.push(`${cnt(belts.length, 'belt lies', 'belts lie')} on it.`);
  return out;
}

function ownerFacts(g: GameState, piece: BoardPiece, opts: AboutOptions): string[] {
  if (piece.claims.length === 0) return ['Not claimed: nobody owns it yet, so it holds no material and feeds nothing.'];
  const owner = piece.claims[0]!.ownerId;
  const modules = piece.claims.map(c => c.controlModule).sort((a, b) => a - b);
  // One die per Mine: the dice total at least the number of Mines and at most 6 per Mine.
  const most = DIE_FACES * g.mineCount;
  const runs = modules.filter(m => !moduleBelowFloor(m, g.mineCount) && m <= most);
  const out = [`Owned by ${who(owner, opts)}, with ${cnt(modules.length, 'Control Module', 'Control Modules')} ${listWords(modules.map(String))}${runs.length > 0 ? `: it runs when ${listWords(runs.map(String), 'or')} is rolled` : ''}.`];
  const skipped = modules.filter(m => moduleBelowFloor(m, g.mineCount));
  if (skipped.length > 0) {
    out.push(`Control Module ${listWords(skipped.map(String))} cannot be rolled with ${cnt(g.mineCount, 'Mine', 'Mines')} in play (the dice total at least ${g.mineCount}).`);
  }
  const high = modules.filter(m => m > most);
  if (high.length > 0) {
    out.push(`Control Module ${listWords(high.map(String))} needs more Mines: ${cnt(g.mineCount, 'die totals', 'dice total')} at most ${most}.`);
  }
  return out;
}

/** Recipes of a factory in words: "Ore + Plate or Plate + Plate". */
function recipeWords(type: PieceType): string {
  const r = FACTORY_RECIPES[type];
  if (!r) return '';
  return listWords(r.inputs.map(set => set.map(m => MATERIAL_NAME[m]).join(' + ')), 'or');
}

function buildingCard(g: GameState, piece: BoardPiece, opts: AboutOptions): AboutCard {
  const name = BUILDING_NAME[piece.type];
  const owner = piece.claims[0]?.ownerId ?? null;
  const now = [...ownerFacts(g, piece, opts)];
  if (piece.claims.length > 0) {
    if (piece.input) now.push(`Input: ${slotWords(piece.input.slots)}.`);
    if (piece.output) now.push(`Output: ${slotWords(piece.output.slots)}.`);
  }
  now.push(...belongings(g, piece, opts));
  const how: string[] = [];
  if (piece.type === 'powerPlant') {
    const yields = (Object.entries(POWER_PLANT_MATERIAL_YIELD) as [Material, number][]).map(([m, n]) => `${n} for ${article(MATERIAL_NAME[m])}`);
    how.push(`It runs when the dice total matches one of its Control Modules, on anyone's turn, and gives its owner Power Tokens: ${POWER_PLANT_BASE_YIELD} with an empty input, or ${listWords(yields)} in its input (the material is used up). A Tesseract never goes in.`);
    how.push(`Power Tokens pay for running factories. A player holds up to ${POWER_TOKEN_CAP}. A Power Plant has no output.`);
    how.push('Material reaches its input from a Mine or another building of its owner, by direct contact or along belts, or through its owner\'s teleporter.');
  } else {
    const r = FACTORY_RECIPES[piece.type];
    if (r) {
      const power = FACTORY_POWER_COST[r.product as Exclude<Material, 'ore'>];
      const product = MATERIAL_NAME[r.product];
      how.push(`Takes ${recipeWords(piece.type)} and makes 1 ${product} for ${cnt(power, 'Power Token', 'Power Tokens')}. When the dice total matches one of its Control Modules, on anyone's turn, it can run if its input holds a full recipe, its output is empty and its owner has the Power Tokens; its owner chooses Run it or Skip.`);
      how.push(taker(r.product, piece.type)
        ? `The ${product} stays in its output (it holds one) until it moves on: straight into a touching input of another building of the same owner, along the owner's belts, through an output teleporter into the owner's materials, or collected with the meeple.`
        : `The ${product} stays in its output (it holds one) until its owner collects it with the meeple or an output teleporter sends it into the owner's materials.`);
      how.push('Its input fills from a Mine or another building of its owner, by direct contact or along belts. Only a claimed building receives material.');
    }
  }
  return {
    kind: 'building', title: name, seat: owner, now, how,
    diagram: buildingDiagram(piece.type),
    guide: piece.type === 'powerPlant' ? GUIDE_LINKS.powerPlant : GUIDE_LINKS.factories,
    also: GUIDE_LINKS.claiming,
  };
}

// ── The small example picture ────────────────────────────────────────────────

const node = (type: PieceType | 'owner', focus: boolean): DiagramStep => ({
  k: 'piece', type, focus, label: type === 'owner' ? "Owner's materials" : BUILDING_NAME[type],
});
const flow = (item: Material | 'power', label?: string): DiagramStep => ({ k: 'flow', item, label: label ?? (item === 'power' ? 'Power Tokens' : MATERIAL_NAME[item]) });

const FACTORY_TYPES = (): PieceType[] => PIECE_KINDS.filter(t => FACTORY_RECIPES[t] !== undefined);

/** The factory that makes the most valuable of `type`'s inputs (another factory), or the Mine for Ore. */
function upstream(type: PieceType): { from: PieceType; item: Material } | null {
  if (type === 'powerPlant') return { from: 'mine', item: 'ore' };
  const r = FACTORY_RECIPES[type];
  if (!r) return null;
  const inputs = new Set(r.inputs.flat());
  const makers = FACTORY_TYPES().filter(t => t !== type && inputs.has(FACTORY_RECIPES[t]!.product))
    .sort((a, b) => MATERIAL_VALUES[FACTORY_RECIPES[b]!.product] - MATERIAL_VALUES[FACTORY_RECIPES[a]!.product]);
  if (makers[0]) return { from: makers[0], item: FACTORY_RECIPES[makers[0]]!.product };
  return inputs.has('ore') ? { from: 'mine', item: 'ore' } : null;
}

/** The factory that takes `item` (the one whose recipes use it most simply), or null. */
function taker(item: Material, not: PieceType): PieceType | null {
  const takers = FACTORY_TYPES().filter(t => t !== not && FACTORY_RECIPES[t]!.inputs.some(set => set.includes(item)))
    .sort((a, b) => Math.min(...FACTORY_RECIPES[a]!.inputs.map(s => s.length)) - Math.min(...FACTORY_RECIPES[b]!.inputs.map(s => s.length)));
  return takers[0] ?? null;
}

/** A building in a typical chain: where its input comes from, and where its product goes. */
export function buildingDiagram(type: PieceType): DiagramStep[][] {
  if (type === 'mine') {
    const first = taker('ore', 'mine');
    if (!first) return [];
    const product = FACTORY_RECIPES[first]!.product;
    const next = taker(product, first);
    return [[node('mine', true), flow('ore'), node(first, false), ...(next ? [flow(product), node(next, false)] : [])]];
  }
  if (type === 'blank') {
    const first = taker('ore', 'mine');
    return first ? [[node('mine', false), flow('ore', 'Ore by belt'), node('blank', true), flow('ore', 'Ore by belt'), node(first, false)]] : [];
  }
  const up = upstream(type);
  const row: DiagramStep[] = up ? [node(up.from, false), flow(up.item), node(type, true)] : [node(type, true)];
  if (type === 'powerPlant') {
    return [[...row, flow('power', `${POWER_PLANT_MATERIAL_YIELD.ore} Power Tokens`), node('owner', false)]];
  }
  const r = FACTORY_RECIPES[type];
  if (!r) return [row];
  const next = taker(r.product, type);
  const chain = [...row, flow(r.product), next ? node(next, false) : node('owner', false)];
  const power = FACTORY_POWER_COST[r.product as Exclude<Material, 'ore'>];
  return [chain, [node('powerPlant', false), flow('power', `${cnt(power, 'Power Token', 'Power Tokens')} a run`), node(type, true)]];
}

// ── Mines and their meeple points ────────────────────────────────────────────

const POINT_NAME = ['resource point', 'upgrade point'] as const;

function rewardWords(g: GameState, mine: BoardPiece, slot: 0 | 1): string {
  const r = mineSlotReward(g, mine.id, slot);
  if (!r) return 'nothing';
  return r.kind === 'material' ? matCount(r.material, r.amount) : cnt(r.amount, 'Mine credit', 'Mine credits');
}

function meepleOn(g: GameState, mine: BoardPiece, slot: 0 | 1): PlayerId | null {
  return g.players.find(p => p.meepleOnPieceId === mine.id && p.meepleSlotIndex === slot)?.id ?? null;
}

function mineCard(g: GameState, mine: BoardPiece, opts: AboutOptions): AboutCard {
  const n = mineNumber(g, mine.id);
  const now = ([0, 1] as const).map((slot) => {
    const m = meepleOn(g, mine, slot);
    const name = POINT_NAME[slot].charAt(0).toUpperCase() + POINT_NAME[slot].slice(1);
    return `${name} (${rewardWords(g, mine, slot)}): ${m === null ? 'free' : `${possessive(m, opts)} meeple`}.`;
  });
  now.push(`${cnt(g.mineCount, 'Mine is', 'Mines are')} in play: ${cnt(g.mineCount, 'die is', 'dice are')} rolled, and no Control Module below ${g.mineCount} can be placed.`);
  return {
    kind: 'mine', title: `Mine ${n}`, seat: null, now,
    how: [
      'A Mine gives out Ore without end. Whenever material moves, every empty input of a claimed building that touches one of its ore exits gets an Ore, and belts from an ore exit carry Ore further.',
      `Each Mine in play adds a die to the roll, raises the lowest Control Module that can be placed, adds a free upgrade at the end of each round and raises the Leverage card price (now ${cardCost(g.mineCount)}).`,
      `Its two meeple points pay out at the end of the round: the resource point gives ${rewardWords(g, mine, 0)}, the upgrade point ${rewardWords(g, mine, 1)}. Tap a point to read more.`,
    ],
    diagram: buildingDiagram('mine'),
    guide: GUIDE_LINKS.mines,
    also: GUIDE_LINKS.minePoints,
  };
}

function minePointCard(g: GameState, mine: BoardPiece, slot: 0 | 1, opts: AboutOptions): AboutCard {
  const n = mineNumber(g, mine.id);
  const m = meepleOn(g, mine, slot);
  const r = mineSlotReward(g, mine.id, slot);
  const when = 'at the end of the round, when the last player\'s turn of the round ends';
  const how = r?.kind === 'credits'
    ? [
      `A meeple here gives its owner ${cnt(r.amount, 'Mine credit', 'Mine credits')} ${when}, whatever the number of Mines in play.`,
      'The credits pay for one claim and for upgrades in that round end\'s steps; credits not used then are lost.',
    ]
    : [`A meeple here gives its owner ${r ? matCount(r.material, r.amount) : 'nothing'} ${when}, up to the limit of ${INVENTORY_CAP} of each material.`];
  how.push('Each point holds one meeple. A player puts their meeple on it in step 4 of their turn; it comes back to them when the round is over.');
  return {
    kind: 'minePoint',
    title: `${POINT_NAME[slot].charAt(0).toUpperCase()}${POINT_NAME[slot].slice(1)} of Mine ${n}`,
    seat: m,
    now: [m === null
      ? 'Free: a player may put their meeple here in step 4 of their turn.'
      : `${possessive(m, opts)} meeple stands here until the round is over: ${who(m, opts)} get${m === opts.me ? '' : 's'} ${rewardWords(g, mine, slot)} ${when}.`],
    how,
    diagram: [],
    guide: GUIDE_LINKS.minePoints,
    also: GUIDE_LINKS.meeple,
  };
}

// ── Blank tiles, belts, teleporters ──────────────────────────────────────────

function blankCard(g: GameState, piece: BoardPiece, opts: AboutOptions): AboutCard {
  const facts = belongings(g, piece, opts);
  return {
    kind: 'blank', title: BUILDING_NAME.blank, seat: null,
    now: facts.length > 0 ? facts : ['No belts lie on it.'],
    how: [
      'A blank tile makes nothing and cannot be claimed.',
      'It has a hole at each of its 12 connection points, so belts can be laid across it to carry Ore and products between other pieces.',
    ],
    diagram: buildingDiagram('blank'),
    guide: GUIDE_LINKS.pieces,
    also: GUIDE_LINKS.belts,
  };
}

function beltCard(g: GameState, beltId: string, opts: AboutOptions): AboutCard | null {
  const belt = g.belts.find(b => b.id === beltId);
  if (!belt) return null;
  const on = g.board.find(p => p.id === belt.pieceId);
  const now = [`${possessive(belt.ownerId, opts)} belt, on the ${on ? BUILDING_NAME[on.type] : 'board'}.`];
  if (g.beltsPlacedThisTurn.includes(belt.id)) now.push('It was laid this turn.');
  return {
    kind: 'belt', title: 'Belt', seat: belt.ownerId, now,
    how: [
      'A belt lies on one piece and links two of its connection points. Belts chain from piece to piece: a chain carries Ore from a Mine\'s ore exit, or the product in a building\'s output, to the input of a claimed building.',
      'A player\'s belts serve only that player\'s buildings: an end facing another player\'s building is a dead end.',
      `Belts cost ${cnt(BELT_COST, 'value unit', 'value units')} each from the bank.`,
    ],
    diagram: [],
    guide: GUIDE_LINKS.belts,
    also: GUIDE_LINKS.moving,
  };
}

function teleporterCard(g: GameState, piece: BoardPiece, buffer: 'input' | 'output', slot: number, owner: PlayerId, opts: AboutOptions): AboutCard {
  const inputs = piece.input?.slots.length ?? 0;
  const where = buffer === 'output' ? 'the output' : inputs > 1 ? `input ${slot + 1}` : 'the input';
  return {
    kind: 'teleporter', title: 'Teleporter', seat: owner,
    now: [`${possessive(owner, opts)} teleporter on ${where} of the ${BUILDING_NAME[piece.type]}.`],
    how: [
      buffer === 'output'
        ? `On an output, whatever the building makes goes straight into its owner's materials (up to the limit of ${INVENTORY_CAP} of each).`
        : 'On an input, its owner may hand over a material of their own for that input when the building runs and the input is empty. That input takes nothing from belts, touching pieces or Mines.',
      `A teleporter is never taken back: it returns only when its owner loses their last claim on the building. Price: the teleporters on the board + 1 (now ${teleporterCost(g.globalTeleporterCount)}).`,
    ],
    diagram: [],
    guide: GUIDE_LINKS.teleporters,
    also: null,
  };
}

// ── The stacks and the Leverage deck ─────────────────────────────────────────

function stackCard(g: GameState, index: number): AboutCard | null {
  const s = g.stacks[index as 0 | 1 | 2];
  if (!s) return null;
  const now = [`${cnt(s.pieces.length, 'piece', 'pieces')} left.`];
  if (!s.available && s.pieces.length > 0) now.push(`Closed: it opens when the ${MINE_ORDINAL[index] ?? 'next'} Mine comes into play.`);
  const top = s.pieces[0];
  if (top && revealedStack(g) === index) now.push(`Its top piece is face up: ${article(BUILDING_NAME[top.type])}, the next to be placed.`);
  return {
    kind: 'stack', title: `Stack ${index + 1}`, seat: null, now,
    how: [
      'The board pieces lie in three face-down stacks. In step 1 of a turn the player draws the top piece of an open stack and places it next to the board.',
      'Stack 1 is open from the start; stack 2 lies under the second Mine and stack 3 under the third, and each opens when its Mine comes into play. When a stack runs out, the next Mine drops.',
    ],
    diagram: [],
    guide: GUIDE_LINKS.stacks,
    also: null,
  };
}

function deckCard(g: GameState): AboutCard {
  return {
    kind: 'deck', title: 'Leverage deck', seat: null,
    now: [`${cnt(g.cardDeck.length, 'card', 'cards')} in the deck, ${cnt(g.cardDiscard.length, 'card', 'cards')} on the discard pile.`],
    how: [
      `Buy a card in your actions step for the number of Mines + 1 (now ${cardCost(g.mineCount)}); you get the top card without seeing it first. Some cards are played as soon as they are drawn.`,
      `Play up to ${MAX_CARDS_PLAYED_PER_TURN} cards per turn, in any step of your own turn. When the deck is empty, the discard pile is shuffled into a new deck.`,
    ],
    diagram: [],
    guide: GUIDE_LINKS.cards,
    also: 'plays',
  };
}
