// The Hard Bot's valuation of Leverage cards from the position (docs/SMART_BOT_LOG.md, "Leverage
// cards from the position"): for every card kind one position where it is clearly worth a lot and
// one where it is worth (nearly) nothing; the discard takes the card worth least; a card that would
// be lost to the hand limit at the round end is played instead; the table bot ('greedy-table') is
// unchanged.

import { afterEach, describe, expect, it } from 'vitest';
import type { BoardPiece, GameState, Material, PieceType, Player, PlayerId } from '../../engine/state';
import type { CardType } from '../../engine/config';
import { ROUND_END_CARD, ROUND_END_UPGRADES } from '../../engine/config';
import { createGame } from '../../engine/rules/setup';
import { applyAction } from '../../engine/reducer';
import { playersOverHandLimit } from '../../engine/rules/handLimit';
import { reachActionsPhase } from '../../engine/__tests__/helpers';
import { cardViewFor, makeSmartBot } from '../smart/smartBot';
import { SMART_STYLE, TABLE_STYLE } from '../smart/config';
import { botById } from '../registry';
import { diceStream } from '../../sim/tournament';
import { nextIntBelow } from '../../engine/rng';

const me = 0 as PlayerId;
const rival = 1 as PlayerId;
const hard = makeSmartBot(SMART_STYLE);

const building = (id: string, type: PieceType, q: number, r: number, owner: PlayerId | null, modules: number[], out: Material | null = null): BoardPiece => ({
  id, type, coord: { q, r }, rotation: 0,
  claims: owner === null ? [] : modules.map(m => ({ ownerId: owner, controlModule: m })),
  input: { slots: type === 'sphereFact' ? [null, null] : type === 'tesseractFact' ? [null, null, null] : [null], teleporters: [] },
  output: { slots: [out], teleporters: [] },
});

/** Two players, my actions step, the Mine(s) and these buildings. */
function position(board: BoardPiece[], mineCount = 1): GameState {
  const g = createGame(1, 2);
  return {
    ...g, board: [...g.board.filter(p => p.type === 'mine'), ...board], belts: [], mineCount, phase: 'actions',
    turnOrder: [0, 1], activePlayerIndex: 0, cardsPlayedThisTurn: 0, pendingFactoryOps: [], overstockPieces: [],
  };
}

function withPlayer(s: GameState, id: PlayerId, o: Partial<Player>): GameState {
  return { ...s, players: s.players.map(p => (p.id === id ? { ...p, ...o } : p)) };
}

function inv(o: Partial<Record<Material, number>>): Record<Material, number> {
  return { ore: 0, plate: 0, sphere: 0, tesseract: 0, ...o };
}

const view = (s: GameState, c: CardType, style = SMART_STYLE): { now: number; hold: number; value: number } => cardViewFor(s, me, style, c);

const MINE_F = building('F', 'plateFact', 6, 0, me, [3]);
const RIVAL_G = building('G', 'plateFact', 6, 4, rival, [4]);

describe('each card kind: high where the position offers a use, low where it offers none', () => {
  afterEach(() => { ROUND_END_UPGRADES.oneBucket = true; });

  it('Embezzlement: a Sphere, unless the inventory is full of them', () => {
    const s = position([MINE_F, RIVAL_G]);
    const room = withPlayer(s, me, { inventory: inv({ sphere: 0 }) });
    const full = withPlayer(s, me, { inventory: inv({ sphere: 6 }) });
    expect(view(room, 'embezzlement').now).toBeGreaterThanOrEqual(7);
    expect(view(full, 'embezzlement').now).toBe(0);
  });

  it('Mine Inspection: a Plate per Mine, nothing with the Plates at the limit', () => {
    const s = position([MINE_F, RIVAL_G], 2);
    expect(view(withPlayer(s, me, { inventory: inv({ plate: 0 }) }), 'mineInspection').value).toBeGreaterThanOrEqual(6);
    expect(view(withPlayer(s, me, { inventory: inv({ plate: 6 }) }), 'mineInspection').value).toBe(0);
  });

  it('Solar Flare: good when I am short of Power Tokens, a loss when only the others gain', () => {
    const s = position([MINE_F, RIVAL_G]);
    const short = withPlayer(withPlayer(s, me, { powerTokens: 0 }), rival, { powerTokens: 10 });
    const capped = withPlayer(withPlayer(s, me, { powerTokens: 10 }), rival, { powerTokens: 0 });
    expect(view(short, 'solarFlare').value).toBeGreaterThan(3);
    expect(view(capped, 'solarFlare').value).toBeLessThan(0);
  });

  it('Overstock Supplies: worth something only to a bot that wants the game to end (ahead on points)', () => {
    const s = withPlayer(position([MINE_F, RIVAL_G]), me, { inventory: inv({ tesseract: 1 }) });
    expect(view(s, 'overstockSupplies').value).toBeLessThanOrEqual(0.5);
    expect(view(s, 'overstockSupplies', { ...SMART_STYLE, hurryWhenAhead: true }).value).toBeGreaterThanOrEqual(5);
  });

  it('Short Sale: a free claim of an open building; nothing without a free Control Module', () => {
    const s = position([MINE_F, RIVAL_G, building('U', 'sphereFact', 8, 0, null, [])]);
    expect(view(s, 'shortSale').now).toBeGreaterThan(5);
    expect(view(withPlayer(s, me, { controlModules: [] }), 'shortSale').value).toBe(0);
  });

  it('Changing Priorities: a second module moved to an open building; nothing to move to', () => {
    const two = position([building('F', 'plateFact', 6, 0, me, [3, 4]), RIVAL_G, building('U', 'sphereFact', 8, 0, null, [])]);
    const none = position([MINE_F, RIVAL_G]);
    expect(view(two, 'changingPriorities').now).toBeGreaterThan(3);
    expect(view(none, 'changingPriorities').now).toBe(0);
    expect(view(none, 'changingPriorities').value).toBeLessThanOrEqual(0.5);
  });

  it('Production Increase: a claim or upgrade it pays for; nothing with no Control Module left', () => {
    const s = position([MINE_F, RIVAL_G, building('U', 'sphereFact', 8, 0, null, [])]);
    expect(view(s, 'productionIncrease').now).toBeGreaterThan(5);
    const none = withPlayer(s, me, { controlModules: [] });
    expect(view(none, 'productionIncrease').now).toBe(0);
    expect(view(none, 'productionIncrease').value).toBeLessThanOrEqual(0.5);
  });

  it('Scouting Drone: a wanted building left in an open stack; nothing with the stacks empty', () => {
    const s = position([MINE_F, RIVAL_G]);
    const top = s.stacks[0];
    const tess = { ...s, stacks: [{ ...top, available: true, pieces: [{ id: 'X', type: 'tesseractFact' as PieceType }] }, s.stacks[1], s.stacks[2]] as GameState['stacks'] };
    const empty = { ...s, stacks: s.stacks.map(st => ({ ...st, pieces: [] })) as unknown as GameState['stacks'] };
    expect(view(tess, 'scoutingDrone').value).toBeGreaterThanOrEqual(6);
    expect(view(empty, 'scoutingDrone').value).toBe(0);
  });

  it('R&D Tax Write-Off: a Teleporter where my building needs one; nothing with no Teleporter left', () => {
    const s = position([building('T', 'tesseractFact', 8, 0, me, [3]), MINE_F, RIVAL_G], 2);
    expect(view(s, 'rdTaxWriteOff').now).toBeGreaterThan(3);
    expect(view(withPlayer(s, me, { teleportersRemaining: 0 }), 'rdTaxWriteOff').value).toBe(0);
  });

  it('Net Surplus Sell Off: Power Tokens to take from the others; nothing when they have none', () => {
    const s = withPlayer(position([MINE_F, RIVAL_G]), me, { powerTokens: 0 });
    expect(view(withPlayer(s, rival, { powerTokens: 6 }), 'netSurplusSellOff').now).toBeGreaterThan(4);
    expect(view(withPlayer(s, rival, { powerTokens: 0 }), 'netSurplusSellOff').value).toBe(0);
  });

  it('Personal Jet Pack: material waiting in my output buffers; nothing in them', () => {
    const full = position([building('T', 'tesseractFact', 6, 0, me, [3], 'tesseract'), RIVAL_G], 2);
    const empty = position([building('T', 'tesseractFact', 6, 0, me, [3]), RIVAL_G], 2);
    expect(view(full, 'personalJetPack').now).toBeGreaterThan(5);
    expect(view(empty, 'personalJetPack').now).toBe(0);
  });

  it('Asset Forfeiture: Plates in the others\' output buffers; nothing with no Plate anywhere', () => {
    const theirs = position([MINE_F, building('G', 'plateFact', 6, 4, rival, [4], 'plate'), building('H', 'plateFact', 8, 4, rival, [5], 'plate')]);
    expect(view(theirs, 'assetForfeiture').now).toBeGreaterThan(5);
    const none = position([MINE_F, RIVAL_G]);
    expect(view(none, 'assetForfeiture').now).toBe(0);
  });

  it('Sink Hole: worth something only in some positions of a real game (a rival\'s route, a building that would feed them)', () => {
    // A seeded game of two Hard Bots: the worth of Sink Hole to the first player at each of their actions steps
    // (seed 30; seed 25 until the 2-player stacks of RULES_CHANGES.md #67; played with the two amounts of
    // round-end upgrades of rules v0.71, #74, under which the seed was chosen).
    ROUND_END_UPGRADES.oneBucket = false;
    let s = createGame(30, 2);
    let dice = diceStream(30);
    const seen: number[] = [];
    for (let n = 0; n < 12_000 && !s.gameOver; n++) {
      const who = ((playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? s.turnOrder[s.activePlayerIndex])!;
      let a;
      if (s.phase === 'roll' && s.pendingFactoryOps.length === 0 && playersOverHandLimit(s).length === 0) {
        const rolls: number[] = [];
        for (let i = 0; i < s.mineCount; i++) { const [v, next] = nextIntBelow(dice, 6); dice = next; rolls.push(v + 1); }
        a = { type: 'ROLL_DICE' as const, rolls };
      } else {
        if (s.phase === 'actions' && who === s.turnOrder[s.activePlayerIndex] && who === me) seen.push(view(s, 'sinkHole').now);
        a = hard(s, who);
      }
      const r = applyAction(s, a);
      if (!r.ok) throw new Error(r.error.code);
      s = r.state;
    }
    expect(Math.min(...seen)).toBe(0);
    expect(Math.max(...seen)).toBeGreaterThan(1.5);
  }, 60_000);
});

describe('the card decisions use it', () => {
  afterEach(() => { ROUND_END_CARD.enabled = true; });

  it('discard: the card worth least (here Short Sale with no Control Module left), not the table\'s Sink Hole', () => {
    const base = reachActionsPhase(11, 3);
    const who = base.turnOrder[base.activePlayerIndex]!;
    const hand: CardType[] = ['shortSale', 'productionIncrease', 'rdTaxWriteOff', 'scoutingDrone', 'embezzlement', 'sinkHole'];
    const s = { ...base, players: base.players.map(p => (p.id === who ? { ...p, hand, controlModules: [] } : p)) };
    expect(hard(s, who)).toEqual({ type: 'DISCARD_CARD', cardType: 'shortSale', by: who });
    // The table bot keeps its fixed order: Sink Hole goes.
    expect(botById('greedy-table').fn(s, who)).toEqual({ type: 'DISCARD_CARD', cardType: 'sinkHole', by: who });
  });

  it('plays a card that is worth something now rather than hoard it', () => {
    const s = withPlayer(position([MINE_F, RIVAL_G]), me, { hand: ['embezzlement'], inventory: inv({ sphere: 0 }) });
    expect(hard(s, me)).toEqual({ type: 'PLAY_CARD', cardType: 'embezzlement' });
    // With the Spheres at the limit it would bring nothing now: kept.
    const capped = withPlayer(s, me, { inventory: inv({ sphere: 6 }) });
    expect(hard(capped, me).type).not.toBe('PLAY_CARD');
  });

  it('with a full hand and a free card coming, a marginal card is played rather than lost at the round end', () => {
    // My Plate Factory's output holds a Plate: Asset Forfeiture brings a little (below the usual threshold).
    const s0 = position([building('F', 'plateFact', 6, 0, me, [3], 'plate'), RIVAL_G]);
    const keep: CardType[] = ['embezzlement', 'embezzlement', 'embezzlement', 'embezzlement'];
    const four = withPlayer(s0, me, { hand: ['embezzlement', 'embezzlement', 'embezzlement', 'assetForfeiture'], inventory: inv({ sphere: 6 }) });
    const five = withPlayer(s0, me, { hand: [...keep, 'assetForfeiture'], inventory: inv({ sphere: 6 }) });
    expect(view(five, 'assetForfeiture').now).toBeGreaterThan(0.25);
    expect(view(five, 'assetForfeiture').now).toBeLessThan(SMART_STYLE.cardPlayThreshold);
    expect(hard(four, me).type).not.toBe('PLAY_CARD');
    expect(hard(five, me)).toEqual({ type: 'PLAY_CARD', cardType: 'assetForfeiture' });
    // No free card at the round end (the rule switched off): nothing would be lost, so it is kept.
    ROUND_END_CARD.enabled = false;
    expect(hard(five, me).type).not.toBe('PLAY_CARD');
  });

  it('the table bot values cards by its fixed table', () => {
    const s = position([MINE_F, RIVAL_G]);
    const w = botById('greedy-table').fn.cardWorth!(s, me);
    expect(w('sinkHole')).toBe(0.5);
    expect(w('shortSale')).toBe(5);
    expect(TABLE_STYLE.cardValuation).toBe('table');
  });
});
