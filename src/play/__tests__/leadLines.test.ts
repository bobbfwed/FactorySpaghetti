// One-line leads (src/play/leadLines.ts, work package E point 8): every kind of thing a player can
// tap or pick has a plain sentence of at most LEAD_MAX characters, every information card shows its
// kind's sentence first, and the numbers in the sentences come from the engine's config (with other
// config numbers, other sentences).

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoardPiece, GameState, PlayerId } from '../../engine/state';
import {
  BELT_COST, FACTORY_POWER_COST, FACTORY_RECIPES, PIECE_COUNTS, POWER_PLANT_BASE_YIELD, POWER_PLANT_MATERIAL_YIELD,
  POWER_TOKEN_CAP, cardCost, type PieceType,
} from '../../engine/config';
import { MINE_RESOURCE_REWARDS, MINE_UPGRADE_REWARDS, mineSlotReward } from '../../engine/rules/mineRewards';
import { aboutFor, type AboutCard } from '../about';
import {
  BELT_LEAD, CONTROL_MODULE_LEAD, LEAD_MAX, POWER_TOKEN_LEAD, STACK_LEAD, allLeads, deckLead, minePointLead, pieceLead, teleporterLead,
} from '../leadLines';
import { building, roundEndState } from './roundEndFixtures';

const PIECE_TYPES = Object.keys(PIECE_COUNTS) as PieceType[];

/** A plain sentence: starts with a capital, ends with a full stop, no internal names. */
function plain(text: string): void {
  expect(text.length, text).toBeGreaterThan(10);
  expect(text.length, `${text} (${text.length} characters)`).toBeLessThanOrEqual(LEAD_MAX);
  expect(text, text).toMatch(/^[A-Z].*\.$/);
  expect(text, text).not.toMatch(/plateFact|sphereFact|tesseractFact|powerPlant|undefined|NaN|\[object/);
}

/** Every Mine point line, for each Mine's rewards. */
function minePointLeads(): string[] {
  return [
    ...MINE_RESOURCE_REWARDS.map(r => minePointLead({ kind: 'material', material: r.material, amount: r.amount })),
    ...MINE_UPGRADE_REWARDS.map(n => minePointLead({ kind: 'credits', amount: n })),
  ];
}

describe('a lead line for every kind', () => {
  it('every piece type of the engine (each building type, the Mine, the blank tile) has its own line', () => {
    expect(PIECE_TYPES.length).toBeGreaterThanOrEqual(6);
    const lines = PIECE_TYPES.map(pieceLead);
    for (const l of lines) plain(l);
    expect(new Set(lines).size).toBe(lines.length);
  });

  it('belts, teleporters (input and output), the stacks, the deck, Control Modules, Power Tokens and the Mine points have one', () => {
    for (const l of [BELT_LEAD, teleporterLead('input'), teleporterLead('output'), STACK_LEAD, CONTROL_MODULE_LEAD, POWER_TOKEN_LEAD]) plain(l);
    for (const n of [1, 2, 3, 4]) plain(deckLead(n));
    for (const l of minePointLeads()) plain(l);
    for (const { what, text } of allLeads()) { expect(what).not.toBe(''); plain(text); }
  });
});

describe('the numbers come from the config', () => {
  it('a factory says its product and its Power Token price; the Power Plant its yields', () => {
    for (const type of PIECE_TYPES) {
      const r = FACTORY_RECIPES[type];
      if (!r || r.product === 'ore') continue;
      const power = FACTORY_POWER_COST[r.product];
      expect(pieceLead(type)).toContain(`${power} Power Token${power === 1 ? '' : 's'} a run`);
    }
    const most = Math.max(...Object.values(POWER_PLANT_MATERIAL_YIELD));
    expect(pieceLead('powerPlant')).toContain(`${POWER_PLANT_BASE_YIELD}, or up to ${most}`);
  });

  it('the belt price, the Power Token limit, the card price and the Mine rewards', () => {
    expect(BELT_LEAD).toContain(`costs ${BELT_COST}`);
    expect(POWER_TOKEN_LEAD).toContain(`up to ${POWER_TOKEN_CAP}`);
    for (const n of [1, 2, 3]) expect(deckLead(n)).toContain(`(now ${cardCost(n)})`);
    MINE_RESOURCE_REWARDS.forEach((r, i) => expect(minePointLeads()[i]).toContain(`gets ${r.amount} `));
    MINE_UPGRADE_REWARDS.forEach((n, i) => expect(minePointLeads()[MINE_RESOURCE_REWARDS.length + i]).toBe(`Gives ${n} upgrades and a claim at the end of the round.`));
  });

  describe('with other numbers in the config', () => {
    afterEach(() => { vi.doUnmock('../../engine/config'); vi.resetModules(); });

    it('the lines follow them', async () => {
      vi.resetModules();
      vi.doMock('../../engine/config', async (importOriginal) => {
        const real = await importOriginal<typeof import('../../engine/config')>();
        return {
          ...real,
          BELT_COST: 7, POWER_TOKEN_CAP: 13, POWER_PLANT_BASE_YIELD: 3,
          POWER_PLANT_MATERIAL_YIELD: { ore: 4, plate: 8, sphere: 12 },
          FACTORY_POWER_COST: { plate: 4, sphere: 5, tesseract: 6 },
          cardCost: (n: number): number => n + 5,
        };
      });
      const m = await import('../leadLines');
      expect(m.BELT_LEAD).toContain('costs 7');
      expect(m.POWER_TOKEN_LEAD).toContain('up to 13');
      expect(m.pieceLead('powerPlant')).toContain('3, or up to 12');
      expect(m.pieceLead('plateFact')).toContain('4 Power Tokens a run');
      expect(m.pieceLead('sphereFact')).toContain('5 Power Tokens a run');
      expect(m.pieceLead('tesseractFact')).toContain('6 Power Tokens a run');
      expect(m.deckLead(2)).toContain('(now 7)');
    });
  });
});

describe('every information card shows its kind\'s line first', () => {
  const names = (id: PlayerId): string => ['Ann', 'Bea'][id] ?? `Player ${id + 1}`;
  const pieces: BoardPiece[] = [
    building('pp', 'powerPlant', 0, [2, 6], 3, 0), building('pf', 'plateFact', 0, 5, 0, 3), building('sf', 'sphereFact', 1, 8, -3, 3),
    building('tf', 'tesseractFact', 1, 9, -3, 0),
    { id: 'bl', type: 'blank', coord: { q: 3, r: -3 }, rotation: 0, claims: [], input: null, output: null },
  ];
  const base = roundEndState(pieces, [{}, {}], { mines: 3 });
  const g: GameState = {
    ...base, phase: 'actions',
    board: base.board.map(p => (p.id === 'pf' ? { ...p, output: { slots: [null], teleporters: [0 as PlayerId] } }
      : p.id === 'sf' ? { ...p, input: { slots: [null, null], teleporters: [null, 1 as PlayerId] } } : p)),
    belts: [{ id: 'b1', ownerId: 1 as PlayerId, pieceId: 'bl', fromPoint: 0, toPoint: 6 }],
    globalTeleporterCount: 2,
  };
  const card = (t: Parameters<typeof aboutFor>[1]): AboutCard => {
    const c = aboutFor(g, t, { names, me: 0 as PlayerId });
    if (!c) throw new Error(JSON.stringify(t));
    return c;
  };

  it('pieces, Mine points, belts, teleporters, stacks and the deck', () => {
    for (const type of PIECE_TYPES) {
      const p = g.board.find(b => b.type === type)!;
      expect(card({ kind: 'piece', pieceId: p.id }).lead, type).toBe(pieceLead(type));
    }
    for (const mine of g.board.filter(p => p.type === 'mine')) {
      for (const slot of [0, 1]) expect(card({ kind: 'mineSlot', pieceId: mine.id, slot }).lead).toBe(minePointLead(mineSlotReward(g, mine.id, slot)));
    }
    expect(card({ kind: 'belt', beltId: 'b1' }).lead).toBe(BELT_LEAD);
    expect(card({ kind: 'buffer', pieceId: 'pf', buffer: 'output' }).lead).toBe(teleporterLead('output'));
    expect(card({ kind: 'buffer', pieceId: 'sf', buffer: 'input', slot: 1 }).lead).toBe(teleporterLead('input'));
    for (const index of [0, 1, 2]) expect(card({ kind: 'stack', index }).lead).toBe(STACK_LEAD);
    expect(card({ kind: 'deck' }).lead).toBe(deckLead(g.mineCount));
    // A tap near a hole of a building is about the building: its line too.
    expect(card({ kind: 'point', pieceId: 'pp', point: 0 }).lead).toBe(pieceLead('powerPlant'));
  });
});
