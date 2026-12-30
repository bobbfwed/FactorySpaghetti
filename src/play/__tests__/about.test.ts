// Information cards (src/play/about.ts): every kind of part the table has gets a card with facts
// about that very part, sentences whose numbers come from the engine's config, and a guide link
// that resolves; the Mine points say what they give and when, for each Mine.

import { describe, expect, it } from 'vitest';
import type { BoardPiece, GameState, PlayerId } from '../../engine/state';
import {
  BELT_COST, FACTORY_POWER_COST, FACTORY_RECIPES, INVENTORY_CAP, POWER_PLANT_BASE_YIELD, POWER_PLANT_MATERIAL_YIELD,
  POWER_TOKEN_CAP, cardCost, teleporterCost, type Material,
} from '../../engine/config';
import { MINE_RESOURCE_REWARDS, MINE_UPGRADE_REWARDS } from '../../engine/rules/mineRewards';
import { BUILDING_NAME, MATERIAL_NAME } from '../../session/describe';
import { GUIDE } from '../../ui/guide/content';
import type { Block } from '../../ui/guide/types';
import { GUIDE_LINKS, PIECE_KINDS, aboutFor, aboutLabel, buildingDiagram, hasAbout, type AboutCard } from '../about';
import { building, roundEndState } from './roundEndFixtures';

const names = (id: PlayerId): string => ['Ann', 'Bea', 'Cy'][id] ?? `Player ${id + 1}`;
const opts = { names, me: 0 as PlayerId };

/** Headings (with their text) of a topic, details included. */
function headings(blocks: readonly Block[]): { id: string; t: string }[] {
  return blocks.flatMap(b => (b.k === 'h' && b.id ? [{ id: b.id, t: b.t }] : b.k === 'details' ? headings(b.blocks) : []));
}

/** Every piece type, both players' buildings, a blank tile, a belt, a teleporter, 3 Mines; actions step. */
function showcase(): GameState {
  const pieces: BoardPiece[] = [
    building('pp', 'powerPlant', 0, [2, 6], 3, 0), building('pf', 'plateFact', 0, 5, 0, 3), building('sf', 'sphereFact', 1, 8, -3, 3),
    building('tf', 'tesseractFact', 1, 9, -3, 0), building('free', 'plateFact', null, 3, 0, -3),
    { id: 'bl', type: 'blank', coord: { q: 3, r: -3 }, rotation: 0, claims: [], input: null, output: null },
  ];
  const g = roundEndState(pieces, [{}, {}], { mines: 3 });
  return {
    ...g,
    phase: 'actions',
    board: g.board.map(p => (p.id === 'pf' ? { ...p, input: { slots: ['ore'], teleporters: [] }, output: { slots: ['plate'], teleporters: [0 as PlayerId] } }
      : p.id === 'sf' ? { ...p, input: { slots: ['plate', null], teleporters: [null, 1 as PlayerId] } } : p)),
    belts: [{ id: 'b1', ownerId: 1 as PlayerId, pieceId: 'bl', fromPoint: 0, toPoint: 6 }],
    beltsPlacedThisTurn: ['b1'],
    globalTeleporterCount: 2,
    players: g.players.map(p => (p.id === 1 ? { ...p, meepleOnPieceId: 'mine-2', meepleSlotIndex: 1 } : p.id === 0 ? { ...p, meepleOnPieceId: 'pf', meepleSlotIndex: null } : p)),
  };
}

function card(g: GameState, t: Parameters<typeof aboutFor>[1], o: { me?: PlayerId | null; reason?: string } = {}): AboutCard {
  const c = aboutFor(g, t, { ...opts, ...o });
  if (!c) throw new Error(`no card for ${JSON.stringify(t)}`);
  return c;
}

const text = (c: AboutCard): string => [...c.now, ...c.how].join(' ');

describe('guide links', () => {
  it('every link names a topic and heading that exist, with their own words', () => {
    for (const l of Object.values(GUIDE_LINKS)) {
      const topic = GUIDE.topics.find(t => t.id === l.topic);
      expect(topic, l.topic).toBeDefined();
      if (l.anchor === null) expect(l.label).toBe(topic!.title);
      else expect(headings(topic!.blocks).find(h => h.id === l.anchor)?.t, `${l.topic}#${l.anchor}`).toBe(l.label);
    }
  });
});

describe('a card for every part of the table', () => {
  const g = showcase();

  it('every piece type of the engine has a card, a guide link and (buildings, Mines, blank tiles) a small example picture', () => {
    expect(PIECE_KINDS.length).toBeGreaterThanOrEqual(6);
    for (const type of PIECE_KINDS) {
      const piece = g.board.find(p => p.type === type);
      expect(piece, type).toBeDefined();
      const c = card(g, { kind: 'piece', pieceId: piece!.id });
      expect(c.title).toBe(type === 'mine' ? `Mine ${piece!.id.slice(-1)}` : BUILDING_NAME[type]);
      expect(Object.values(GUIDE_LINKS)).toContain(c.guide);
      expect(c.how.length).toBeGreaterThanOrEqual(2);
      const fig = buildingDiagram(type);
      expect(fig.length, type).toBeGreaterThan(0);
      expect(fig.flat().some(s => s.k === 'piece' && s.type === type && s.focus), type).toBe(true);
      expect(aboutLabel(g, { kind: 'piece', pieceId: piece!.id })).toBe(type === 'mine' ? `About Mine ${piece!.id.slice(-1)}` : `About the ${BUILDING_NAME[type]}`);
    }
  });

  it('a Power Plant: owner and Control Modules in one line (with one that cannot be rolled), and its yields from the config', () => {
    const c = card(g, { kind: 'piece', pieceId: 'pp' });
    expect(c.seat).toBe(0);
    expect(c.now[0]).toBe('Owned by you with Control Modules 2 and 6, runs on a roll of 6 (2 cannot be rolled with 3 Mines in play).');
    const t = text(c);
    expect(t).toContain(`Gives its owner ${POWER_PLANT_BASE_YIELD} Power Token, or ${Object.values(POWER_PLANT_MATERIAL_YIELD).join(' / ')} when its input holds an Ore / a Plate / a Sphere`);
    expect(t).toContain(`(up to ${POWER_TOKEN_CAP} held)`);
    expect(c.how.length).toBeLessThanOrEqual(3);
    expect(c.guide).toBe(GUIDE_LINKS.powerPlant);
  });

  it('factories: recipes, power cost, product and buffers from the config and the state, in a few lines', () => {
    for (const id of ['pf', 'sf', 'tf']) {
      const piece = g.board.find(p => p.id === id)!;
      const r = FACTORY_RECIPES[piece.type]!;
      const c = card(g, { kind: 'piece', pieceId: id });
      const t = text(c);
      expect(t).toContain(`makes 1 ${MATERIAL_NAME[r.product]} for ${FACTORY_POWER_COST[r.product as Exclude<Material, 'ore'>]} Power Token`);
      if (r.inputs.length <= 2) for (const set of r.inputs) expect(t).toContain(set.map(m => MATERIAL_NAME[m]).join(' + '));
      else expect(t).toContain(`Takes ${r.inputs[0]!.length} materials (${r.inputs.length} recipes, each with a Sphere)`);
      expect(c.how.length).toBeLessThanOrEqual(3);
    }
    const pf = card(g, { kind: 'piece', pieceId: 'pf' });
    expect(pf.now).toEqual(['Owned by you with Control Module 5, runs on a roll of 5.', 'Input: Ore; output: Plate.', 'Your teleporter on its output.', 'Your meeple stands on it.']);
    const sf = card(g, { kind: 'piece', pieceId: 'sf' }, { me: null });
    expect(sf.now).toEqual(['Owned by Bea with Control Module 8, runs on a roll of 8.', 'Input: Plate; output: empty.', "Bea's teleporter on input 2."]);
    expect(card(g, { kind: 'piece', pieceId: 'free' }).now).toEqual(['Not claimed: it holds no material and feeds nothing.']);
  });

  it('a Control Module above what the dice can total needs more Mines', () => {
    const one = roundEndState([building('x', 'plateFact', 0, [3, 9], 3, 0)], [{}, {}]);
    expect(card(one, { kind: 'piece', pieceId: 'x' }).now).toEqual([
      'Owned by you with Control Modules 3 and 9, runs on a roll of 3 (9 needs more Mines: 1 die totals 6 at most).',
      'Input and output empty.',
    ]);
  });

  it('a product no factory takes waits for the meeple or an output teleporter', () => {
    expect(text(card(g, { kind: 'piece', pieceId: 'tf' }))).toContain("The Tesseract waits in the output for the owner's meeple or output teleporter.");
  });

  it('the reason a tap did nothing comes first', () => {
    const c = card(g, { kind: 'piece', pieceId: 'sf' }, { reason: 'Your free upgrades are tied to the Plate Factory.' });
    expect(c.now[0]).toBe('Right now: Your free upgrades are tied to the Plate Factory.');
  });

  it('a Mine: both points in one line, the dice and the price it sets', () => {
    const c = card(g, { kind: 'piece', pieceId: 'mine-2' });
    expect(c.title).toBe('Mine 2');
    expect(c.now).toEqual([`Resource point (${MINE_RESOURCE_REWARDS[1]!.amount} ${MATERIAL_NAME[MINE_RESOURCE_REWARDS[1]!.material]}): free; upgrade point (${MINE_UPGRADE_REWARDS[1]} upgrades): Bea's meeple.`]);
    expect(text(c)).toContain('(now 3 dice)');
    expect(text(c)).toContain(`Leverage card price (now ${cardCost(3)})`);
    expect(c.how.length).toBeLessThanOrEqual(3);
    expect(c.also).toBe(GUIDE_LINKS.minePoints);
  });

  it('each Mine point says what it gives, and when: at the end of the round; free or whose meeple', () => {
    const plural = (m: Material, n: number): string => (m === 'ore' ? `${n} Ore` : `${n} ${MATERIAL_NAME[m]}${n === 1 ? '' : 's'}`);
    for (const n of [1, 2, 3]) {
      const r = MINE_RESOURCE_REWARDS[n - 1]!;
      const res = card(g, { kind: 'mineSlot', pieceId: `mine-${n}`, slot: 0 });
      expect(res.title).toBe(`Resource point of Mine ${n}`);
      expect(res.how[0]).toBe(`A meeple here gives its owner ${plural(r.material, r.amount)} at the end of the round, when the last player's turn ends (up to ${INVENTORY_CAP} of each material).`);
      expect(res.now[0]).toBe('Free: a player may put their meeple here in step 4 of their turn.');
      const up = card(g, { kind: 'mineSlot', pieceId: `mine-${n}`, slot: 1 });
      expect(up.how[0]).toBe(`A meeple here gives its owner ${MINE_UPGRADE_REWARDS[n - 1]} upgrades at the end of the round, when the last player's turn ends, on top of the 1 per Mine everyone gets.`);
      expect(up.how[1]).toMatch(/lets them claim one building .* Upgrades not used are lost\.$/);
      expect(text(up)).toContain('Each point holds one meeple');
      expect(up.guide).toBe(GUIDE_LINKS.minePoints);
    }
    const taken = card(g, { kind: 'mineSlot', pieceId: 'mine-2', slot: 1 });
    expect(taken.seat).toBe(1);
    expect(taken.now[0]).toBe(`Bea's meeple: Bea gets ${MINE_UPGRADE_REWARDS[1]} upgrades at the end of the round, when the last player's turn ends.`);
    const mine = card(g, { kind: 'mineSlot', pieceId: 'mine-2', slot: 1 }, { me: 1 as PlayerId });
    expect(mine.now[0]).toMatch(/^Your meeple: you get 3 upgrades/);
  });

  it('a blank tile, a belt, a teleporter, a stack and the Leverage deck', () => {
    const blank = card(g, { kind: 'piece', pieceId: 'bl' });
    expect(blank.kind).toBe('blank');
    expect(blank.now).toEqual(["1 of Bea's belts lies on it."]);
    const belts: GameState = { ...g, belts: [...g.belts, { id: 'b2', ownerId: 0 as PlayerId, pieceId: 'bl', fromPoint: 3, toPoint: 9 }, { id: 'b3', ownerId: 1 as PlayerId, pieceId: 'bl', fromPoint: 1, toPoint: 7 }] };
    expect(card(belts, { kind: 'piece', pieceId: 'bl' }).now).toEqual(["3 belts lie on it: 2 of Bea's and 1 of yours."]);
    const belt = card(g, { kind: 'belt', beltId: 'b1' });
    expect(belt).toMatchObject({ kind: 'belt', seat: 1, guide: GUIDE_LINKS.belts });
    expect(belt.now).toEqual(["Bea's belt on the blank tile, laid this turn."]);
    expect(text(belt)).toContain(`costs ${BELT_COST} from the bank`);
    const tp = card(g, { kind: 'buffer', pieceId: 'sf', buffer: 'input', slot: 1 });
    expect(tp).toMatchObject({ kind: 'teleporter', seat: 1, guide: GUIDE_LINKS.teleporters });
    expect(tp.now).toEqual(["Bea's teleporter on input 2 of the Sphere Factory."]);
    expect(text(tp)).toContain(`(now ${teleporterCost(2)})`);
    // The other input of the same building, without a teleporter: the building.
    expect(card(g, { kind: 'buffer', pieceId: 'sf', buffer: 'input', slot: 0 }).kind).toBe('building');
    const out = card(g, { kind: 'buffer', pieceId: 'pf', buffer: 'output' });
    expect(out.how[0]).toMatch(/^Whatever the building makes goes straight to its owner/);

    const stack = card(g, { kind: 'stack', index: 2 });
    expect(stack.title).toBe('Stack 3');
    expect(stack.now[0]).toMatch(new RegExp(`^${g.stacks[2].pieces.length} pieces left\\.`));
    // A face-down stack never names its pieces.
    expect(PIECE_KINDS.filter(t => t !== 'mine').some(t => stack.now.join(' ').includes(BUILDING_NAME[t]))).toBe(false);
    const deck = card(g, { kind: 'deck' });
    expect(deck.now[0]).toBe(`${g.cardDeck.length} cards in the deck, 0 cards on the discard pile.`);
    expect(deck.also).toBe('plays');
    expect(text(deck)).toContain(`(now ${cardCost(3)})`);
  });

  it('every card says how it works in at most three sentences', () => {
    const targets = [
      ...g.board.map(p => ({ kind: 'piece' as const, pieceId: p.id })),
      { kind: 'mineSlot' as const, pieceId: 'mine-1', slot: 0 }, { kind: 'mineSlot' as const, pieceId: 'mine-1', slot: 1 },
      { kind: 'belt' as const, beltId: 'b1' }, { kind: 'buffer' as const, pieceId: 'sf', buffer: 'input' as const, slot: 1 },
      { kind: 'stack' as const, index: 0 }, { kind: 'deck' as const },
    ];
    for (const t of targets) expect(card(g, t).how.length, JSON.stringify(t)).toBeLessThanOrEqual(3);
  });

  it('a face-up top piece is named (everyone sees it); an empty space and the discard pile have no card', () => {
    const placing: GameState = { ...g, phase: 'placePiece', drawnStackIndex: 0, stacks: [{ ...g.stacks[0], available: true }, g.stacks[1], g.stacks[2]] };
    const top = placing.stacks[0].pieces[0]!;
    expect(card(placing, { kind: 'stack', index: 0 }).now).toContain(`Its top piece is face up: ${/^[AEIOU]/.test(BUILDING_NAME[top.type]) ? 'an' : 'a'} ${BUILDING_NAME[top.type]}, the next to be placed.`);
    expect(hasAbout({ kind: 'cell', q: 0, r: 0 })).toBe(false);
    expect(hasAbout({ kind: 'discard' })).toBe(false);
    expect(aboutFor(g, { kind: 'cell', q: 40, r: 40 }, opts)).toBeNull();
    expect(aboutFor(g, { kind: 'piece', pieceId: 'gone' }, opts)).toBeNull();
  });

  it('a tap near a hole of a building is about the building, with the belt that ends there', () => {
    const c = card(g, { kind: 'point', pieceId: 'bl', point: 0 });
    expect(c.kind).toBe('blank');
    expect(c.now).toContain("Bea's belt ends at the point you tapped.");
  });
});
