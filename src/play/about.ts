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
import { coveredByWaitingMine, revealedStack } from '../engine/rules/pieces';
import type { Target } from '../table/types';
import { BUILDING_NAME, MATERIAL_NAME } from '../session/describe';
import { mineLabel } from '../session/mineDrop';
import { BELT_LEAD, STACK_LEAD, deckLead, minePointLead, pieceLead, teleporterLead } from './leadLines';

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
  /** What it does and what it costs or gives, in one short line (leadLines.ts): the card's first line. */
  readonly lead: string;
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

/** What a building's buffers hold, in one line: "Input: Ore; output: Plate.", "Input and output empty." */
function bufferWords(piece: BoardPiece): string | null {
  const words = (slots: readonly (Material | null)[]): string => {
    const held = slots.filter((s): s is Material => s !== null).map(m => MATERIAL_NAME[m]);
    return held.length === 0 ? 'empty' : listWords(held);
  };
  const inp = piece.input ? words(piece.input.slots) : null;
  const out = piece.output ? words(piece.output.slots) : null;
  if (inp === null && out === null) return null;
  if (out === null) return `Input: ${inp!}.`;
  if (inp === null) return `Output: ${out}.`;
  if (inp === 'empty' && out === 'empty') return 'Input and output empty.';
  return `Input: ${inp}; output: ${out}.`;
}

/** "2 belts lie on it: 1 of Ann's, 1 of Bea's." / "1 of your belts lies on it." */
function beltWords(g: GameState, piece: BoardPiece, opts: AboutOptions): string | null {
  const belts = g.belts.filter(b => b.pieceId === piece.id);
  if (belts.length === 0) return null;
  const by = new Map<number, number>();
  for (const b of belts) by.set(b.ownerId, (by.get(b.ownerId) ?? 0) + 1);
  const whose = (id: number): string => (id === opts.me ? 'yours' : `${opts.names(id as PlayerId)}'s`);
  if (by.size === 1) {
    const [id, n] = [...by][0]!;
    const of = id === opts.me ? 'your' : `${opts.names(id as PlayerId)}'s`;
    return n === 1 ? `1 of ${of} belts lies on it.` : `${n} of ${of} belts lie on it.`;
  }
  return `${belts.length} belts lie on it: ${listWords([...by].map(([id, n]) => `${n} of ${whose(id)}`))}.`;
}

/** Facts every board piece shares, each in one line: teleporters, a meeple, belts. */
function belongings(g: GameState, piece: BoardPiece, opts: AboutOptions): string[] {
  const out: string[] = [];
  const tps: string[] = [];
  for (const [buf, name] of [[piece.input, 'input'], [piece.output, 'output']] as const) {
    const n = buf?.slots.length ?? 0;
    for (const t of teleportersOf(buf)) {
      const where = name === 'output' ? 'its output' : n > 1 ? `input ${t.slot + 1}` : 'its input';
      tps.push(`${possessive(t.owner, opts)} teleporter on ${where}`);
    }
  }
  if (tps.length > 0) out.push(`${listWords(tps)}.`);
  for (const p of g.players) {
    if (p.meepleOnPieceId === piece.id && p.meepleSlotIndex === null) out.push(`${possessive(p.id, opts)} meeple stands on it.`);
  }
  const belts = beltWords(g, piece, opts);
  if (belts) out.push(belts);
  return out;
}

/** The owner and Control Modules in one line, with what cannot be rolled now. */
function ownerFacts(g: GameState, piece: BoardPiece, opts: AboutOptions): string {
  if (piece.claims.length === 0) return 'Not claimed: it holds no material and feeds nothing.';
  const owner = piece.claims[0]!.ownerId;
  const modules = piece.claims.map(c => c.controlModule).sort((a, b) => a - b);
  // One die per Mine: the dice total at least the number of Mines and at most 6 per Mine.
  const most = DIE_FACES * g.mineCount;
  const runs = modules.filter(m => !moduleBelowFloor(m, g.mineCount) && m <= most);
  const skipped = modules.filter(m => moduleBelowFloor(m, g.mineCount));
  const high = modules.filter(m => m > most);
  const notes = [
    ...(skipped.length > 0 ? [`${listWords(skipped.map(String))} cannot be rolled with ${cnt(g.mineCount, 'Mine', 'Mines')} in play`] : []),
    ...(high.length > 0 ? [`${listWords(high.map(String))} needs more Mines: ${cnt(g.mineCount, 'die totals', 'dice total')} ${most} at most`] : []),
  ];
  const runsOn = runs.length > 0 ? `, runs on a roll of ${listWords(runs.map(String), 'or')}` : '';
  return `Owned by ${who(owner, opts)} with ${modules.length === 1 ? 'Control Module' : 'Control Modules'} ${listWords(modules.map(String))}${runsOn}${notes.length > 0 ? ` (${notes.join('; ')})` : ''}.`;
}

/** What a factory takes: its recipes, or for many recipes their size and what they share. */
function takesWords(type: PieceType): string {
  const r = FACTORY_RECIPES[type];
  if (!r) return '';
  if (r.inputs.length <= 2) return listWords(r.inputs.map(set => set.map(m => MATERIAL_NAME[m]).join(' + ')), 'or');
  const size = r.inputs[0]!.length;
  const shared = (['ore', 'plate', 'sphere', 'tesseract'] as Material[]).filter(m => r.inputs.every(set => set.includes(m)));
  return `${size} materials (${r.inputs.length} recipes${shared.length > 0 ? `, each with ${listWords(shared.map(m => article(MATERIAL_NAME[m])))}` : ''})`;
}

function buildingCard(g: GameState, piece: BoardPiece, opts: AboutOptions): AboutCard {
  const name = BUILDING_NAME[piece.type];
  const owner = piece.claims[0]?.ownerId ?? null;
  const now = [ownerFacts(g, piece, opts)];
  const buffers = piece.claims.length > 0 ? bufferWords(piece) : null;
  if (buffers) now.push(buffers);
  now.push(...belongings(g, piece, opts));
  const how: string[] = [];
  if (piece.type === 'powerPlant') {
    const ins = Object.keys(POWER_PLANT_MATERIAL_YIELD) as Material[];
    how.push('Runs when its Control Module number is rolled, on anyone\'s turn.');
    how.push(`Gives its owner ${POWER_PLANT_BASE_YIELD} Power Token, or ${ins.map(m => POWER_PLANT_MATERIAL_YIELD[m as keyof typeof POWER_PLANT_MATERIAL_YIELD]).join(' / ')} when its input holds ${ins.map(m => article(MATERIAL_NAME[m])).join(' / ')} (used up).`);
    how.push(`Power Tokens pay for running factories (up to ${POWER_TOKEN_CAP} held).`);
  } else {
    const r = FACTORY_RECIPES[piece.type];
    if (r) {
      const power = FACTORY_POWER_COST[r.product as Exclude<Material, 'ore'>];
      const product = MATERIAL_NAME[r.product];
      how.push(`Takes ${takesWords(piece.type)}; makes 1 ${product} for ${cnt(power, 'Power Token', 'Power Tokens')}.`);
      how.push('Runs when its number is rolled, if its input is full and its output empty; its owner chooses Run it or Skip.');
      how.push(taker(r.product, piece.type)
        ? `The ${product} waits in the output, then moves on to the owner's next building by touch or belt.`
        : `The ${product} waits in the output for the owner's meeple or output teleporter.`);
    }
  }
  return {
    kind: 'building', title: name, seat: owner, lead: pieceLead(piece.type), now, how,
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
  return r.kind === 'material' ? matCount(r.material, r.amount) : cnt(r.amount, 'upgrade', 'upgrades');
}

function meepleOn(g: GameState, mine: BoardPiece, slot: 0 | 1): PlayerId | null {
  return g.players.find(p => p.meepleOnPieceId === mine.id && p.meepleSlotIndex === slot)?.id ?? null;
}

function mineCard(g: GameState, mine: BoardPiece, opts: AboutOptions): AboutCard {
  const n = mineNumber(g, mine.id);
  const point = (slot: 0 | 1): string => {
    const m = meepleOn(g, mine, slot);
    return `${POINT_NAME[slot]} (${rewardWords(g, mine, slot)}): ${m === null ? 'free' : `${possessive(m, opts)} meeple`}`;
  };
  const both = `${point(0)}; ${point(1)}.`;
  return {
    kind: 'mine', title: `Mine ${n}`, seat: null, lead: pieceLead('mine'),
    now: [`${both.charAt(0).toUpperCase()}${both.slice(1)}`],
    how: [
      'Gives out Ore without end: into each touching input of a claimed building, and along belts from its ore exits.',
      `Each Mine adds a die (now ${cnt(g.mineCount, 'die', 'dice')}) and raises the lowest Control Module that can be placed and the Leverage card price (now ${cardCost(g.mineCount)}).`,
      'Its two meeple points pay out at the end of the round: tap one.',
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
  const when = 'at the end of the round, when the last player\'s turn ends';
  const how = r?.kind === 'credits'
    ? [
      `A meeple here gives its owner ${cnt(r.amount, 'upgrade', 'upgrades')} ${when}, on top of the 1 per Mine everyone gets.`,
      'It also lets them claim one building in their round-end steps, paid with any of their upgrades. Upgrades not used are lost.',
    ]
    : [`A meeple here gives its owner ${r ? matCount(r.material, r.amount) : 'nothing'} ${when} (up to ${INVENTORY_CAP} of each material).`];
  how.push('Each point holds one meeple; it goes back to its owner after the round.');
  return {
    kind: 'minePoint',
    title: `${POINT_NAME[slot].charAt(0).toUpperCase()}${POINT_NAME[slot].slice(1)} of Mine ${n}`,
    seat: m,
    lead: minePointLead(r),
    now: [m === null
      ? 'Free: a player may put their meeple here in step 4 of their turn.'
      : `${possessive(m, opts)} meeple: ${who(m, opts)} get${m === opts.me ? '' : 's'} ${rewardWords(g, mine, slot)} ${when}.`],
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
    kind: 'blank', title: BUILDING_NAME.blank, seat: null, lead: pieceLead('blank'),
    now: facts.length > 0 ? facts : ['No belts lie on it.'],
    how: [
      'Makes nothing and cannot be claimed.',
      'Belts can be laid across its 12 holes to carry material between other pieces.',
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
  const laid = g.beltsPlacedThisTurn.includes(belt.id) ? ', laid this turn' : '';
  return {
    kind: 'belt', title: 'Belt', seat: belt.ownerId, lead: BELT_LEAD,
    now: [`${possessive(belt.ownerId, opts)} belt on the ${on ? BUILDING_NAME[on.type] : 'board'}${laid}.`],
    how: [
      'Belts chain from piece to piece and carry Ore from a Mine, or the product in an output, into an empty input.',
      'A player\'s belts serve only that player\'s buildings.',
      `A belt costs ${BELT_COST} from the bank.`,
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
    kind: 'teleporter', title: 'Teleporter', seat: owner, lead: teleporterLead(buffer),
    now: [`${possessive(owner, opts)} teleporter on ${where} of the ${BUILDING_NAME[piece.type]}.`],
    how: [
      buffer === 'output'
        ? `Whatever the building makes goes straight to its owner (up to ${INVENTORY_CAP} of each material).`
        : 'Its owner may hand over a material of their own for this input when the building runs; this input takes nothing from belts, touching pieces or Mines.',
      `Never taken back; the price is the teleporters on the board + 1 (now ${teleporterCost(g.globalTeleporterCount)}).`,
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
  const closed = !s.available && s.pieces.length > 0 ? ` Closed until the ${MINE_ORDINAL[index] ?? 'next'} Mine comes into play.` : '';
  const now = [`${cnt(s.pieces.length, 'piece', 'pieces')} left.${closed}`];
  const top = s.pieces[0];
  if (top && revealedStack(g) === index) now.push(`Its top piece is face up: ${article(BUILDING_NAME[top.type])}, the next to be placed.`);
  if (coveredByWaitingMine(g, index)) now.push(`${mineLabel(`mine-${index + 1}`)} has dropped and lies on it: no piece comes off this stack until the Mine is placed.`);
  return {
    kind: 'stack', title: `Stack ${index + 1}`, seat: null, lead: STACK_LEAD, now,
    how: [
      'Board pieces lie face down; in step 1 a player draws from an open stack and places the piece next to the board.',
      'Stacks 2 and 3 open when their Mine comes into play; when a stack runs out, the next Mine drops. It is placed in the next place-a-piece step, or before Overstock Supplies pieces from the stack under it.',
    ],
    diagram: [],
    guide: GUIDE_LINKS.stacks,
    also: null,
  };
}

function deckCard(g: GameState): AboutCard {
  return {
    kind: 'deck', title: 'Leverage deck', seat: null, lead: deckLead(g.mineCount),
    now: [`${cnt(g.cardDeck.length, 'card', 'cards')} in the deck, ${cnt(g.cardDiscard.length, 'card', 'cards')} on the discard pile.`],
    how: [
      `Buy one in your actions step for Mines + 1 (now ${cardCost(g.mineCount)}); you get the top card unseen.`,
      `Play up to ${MAX_CARDS_PLAYED_PER_TURN} per turn, in your own turn.`,
    ],
    diagram: [],
    guide: GUIDE_LINKS.cards,
    also: 'plays',
  };
}
