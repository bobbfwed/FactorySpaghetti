// The bots and the hand of at most LEVERAGE_HAND.limit Leverage cards (RULES_CHANGES.md #62):
// every bot discards when it is due (also off its own turn), Smart and style bots throw away the
// card they value least (the newest between equals), a purchase with a full hand counts only what
// it adds, and bot-only games never leave a hand above the limit once a discard is made.

import { afterEach, describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, Player, PlayerCount, PlayerId } from '../../engine/state';
import type { CardType } from '../../engine/config';
import { LEVERAGE_HAND, PLAYER_COUNTS } from '../../engine/config';
import { applyAction } from '../../engine/reducer';
import { createGame } from '../../engine/rules/setup';
import { isListedMove } from '../../engine/rules/legalActions';
import { playersOverHandLimit } from '../../engine/rules/handLimit';
import { reachActionsPhase } from '../../engine/__tests__/helpers';
import { BOT_TYPES, SIM_ONLY_BOTS } from '../registry';
import type { BotFn } from '../botInterface';
import { cardGain, leastWorthDiscard } from '../handLimit';
import { chooseAction as hardBot } from '../greedyBot';
import { mediumBot } from '../levelBots';
import { showBot } from '../showcase/showBot';
import { chooseAction as classicBot } from '../classic/greedyClassic';

const ALL: ReadonlyArray<{ id: string; fn: BotFn }> = [
  ...BOT_TYPES, ...SIM_ONLY_BOTS, { id: 'show', fn: showBot }, { id: 'greedy-classic-direct', fn: classicBot },
];

function patchPlayer(state: GameState, id: number, overrides: Partial<Player>): GameState {
  return { ...state, players: state.players.map((p, i) => (i === id ? { ...p, ...overrides } : p)) };
}

const SIX: CardType[] = ['shortSale', 'productionIncrease', 'sinkHole', 'scoutingDrone', 'embezzlement', 'sinkHole'];

/** 3 players in an actions step; `who` holds six cards (the active player, or another one). */
function sixCards(offTurn: boolean): { s: GameState; who: PlayerId } {
  const base = reachActionsPhase(11, 3);
  const active = base.turnOrder[base.activePlayerIndex]!;
  const who = offTurn ? base.turnOrder.find(id => id !== active)! : active;
  return { s: patchPlayer(base, who, { hand: SIX }), who };
}

describe('every bot discards when it holds too many cards', () => {
  for (const offTurn of [false, true]) {
    it(`${offTurn ? 'on another player\'s turn' : 'on its own turn'}: a listed discard`, () => {
      const { s, who } = sixCards(offTurn);
      for (const b of ALL) {
        const a = b.fn(s, who);
        expect(a.type, b.id).toBe('DISCARD_CARD');
        expect(isListedMove(s, who, a), b.id).toBe(true);
        const after = applyAction(s, a);
        expect(after.ok, b.id).toBe(true);
        if (after.ok) expect(after.state.players[who]!.hand.length).toBe(5);
      }
    });
  }

  it('the Hard and Medium Bots throw away Sink Hole, the card they value least, and the newer copy of it', () => {
    const { s, who } = sixCards(false);
    for (const bot of [hardBot, mediumBot]) {
      const a = bot(s, who);
      expect(a).toEqual({ type: 'DISCARD_CARD', cardType: 'sinkHole', by: who });
      const after = applyAction(s, a);
      expect(after.ok && after.state.players[who]!.hand).toEqual(['shortSale', 'productionIncrease', 'sinkHole', 'scoutingDrone', 'embezzlement']);
    }
  });
});

describe('the bots\' card arithmetic', () => {
  const worth: Record<CardType, number> = {
    shortSale: 5, productionIncrease: 4, sinkHole: 0.5, scoutingDrone: 3.5, embezzlement: 3, overstockSupplies: 1,
    netSurplusSellOff: 2, changingPriorities: 2, mineInspection: 2, personalJetPack: 1, assetForfeiture: 1.5,
    rdTaxWriteOff: 3, solarFlare: 1,
  };
  const w = (c: CardType): number => worth[c];

  it('least worth goes; between equals the newest', () => {
    const { s, who } = sixCards(false);
    expect(leastWorthDiscard(s, who, w)).toEqual({ type: 'DISCARD_CARD', cardType: 'sinkHole', by: who });
    const tie = patchPlayer(s, who, { hand: ['changingPriorities', 'shortSale', 'netSurplusSellOff', 'productionIncrease', 'scoutingDrone', 'embezzlement'] });
    // Changing Priorities and Net Surplus Sell-Off are both worth 2: the later one goes.
    expect(leastWorthDiscard(tie, who, w)?.cardType).toBe('netSurplusSellOff');
    expect(leastWorthDiscard(patchPlayer(s, who, { hand: ['sinkHole'] }), who, w)).toBeNull();
  });

  it('with a full hand a purchase adds only its gain over the least card; with room, its whole worth', () => {
    const { s, who } = sixCards(false);
    const five = patchPlayer(s, who, { hand: SIX.slice(0, 5) }); // least: Sink Hole, 0.5
    expect(cardGain(five, who, 'shortSale', w)).toBe(4.5);
    expect(cardGain(five, who, 'sinkHole', w)).toBe(0);
    // A card played as soon as it is drawn never enters the hand: its whole worth.
    expect(cardGain(five, who, 'mineInspection', w)).toBe(2);
    const four = patchPlayer(s, who, { hand: SIX.slice(0, 4) });
    expect(cardGain(four, who, 'shortSale', w)).toBe(5);
  });
});

/** Who moves now: a discard first, then an owner's factory decision, then the active player. */
const moverOf = (s: GameState): PlayerId =>
  (playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId ?? s.turnOrder[s.activePlayerIndex]) as PlayerId;

/**
 * A bot-only game. Checks after each move that no hand is above the limit unless the next move is
 * that player's discard, and that no hand ever holds more than one card above it.
 */
function playChecked(seed: number, pc: PlayerCount, bots: readonly BotFn[], limit = LEVERAGE_HAND.limit): { state: GameState; discards: number } {
  let s = createGame(seed, pc);
  let d = seed >>> 0;
  let discards = 0;
  for (let n = 0; n < 15_000 && !s.gameOver; n++) {
    const me = moverOf(s);
    let a: Action;
    if (s.phase === 'roll' && s.pendingFactoryOps.length === 0 && playersOverHandLimit(s).length === 0) {
      a = { type: 'ROLL_DICE', rolls: Array.from({ length: s.mineCount }, () => { d = (Math.imul(d, 1103515245) + 12345) >>> 0; return 1 + (d >>> 16) % 6; }) };
    } else {
      a = bots[me % bots.length]!(s, me);
    }
    const over = playersOverHandLimit(s);
    if (over.length > 0) {
      expect(a.type, `seed ${seed}: a move while a discard is due`).toBe('DISCARD_CARD');
      discards++;
    }
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`seed ${seed}: refused ${r.error.code} for ${JSON.stringify(a)} in ${s.phase}`);
    s = r.state;
    for (const p of s.players) expect(p.hand.length, `seed ${seed}`).toBeLessThanOrEqual(limit + 1);
  }
  return { state: s, discards };
}

describe('bot-only games and the hand limit', () => {
  const was = LEVERAGE_HAND.limit;
  afterEach(() => { LEVERAGE_HAND.limit = was; });

  for (const pc of PLAYER_COUNTS) {
    it(`${pc} players, the lobby's bots: the game ends with no refused move and no hand above ${was}`, () => {
      const bots = BOT_TYPES.map(b => b.fn);
      const { state } = playChecked(900 + pc, pc, bots);
      expect(state.gameOver).toBe(true);
      for (const p of state.players) expect(p.hand.length).toBeLessThanOrEqual(was);
    }, 120_000);
  }

  it('with a limit of 1 (a simulator variant) every bot discards often and every game still ends', () => {
    LEVERAGE_HAND.limit = 1;
    let total = 0;
    const kinds = ALL.map(b => b.fn);
    for (const pc of PLAYER_COUNTS) {
      const bots = Array.from({ length: pc }, (_, i) => kinds[(i + pc) % kinds.length]!);
      const { state, discards } = playChecked(500 + pc, pc, bots, 1);
      expect(state.gameOver).toBe(true);
      total += discards;
    }
    expect(total).toBeGreaterThan(0);
  }, 240_000);
});
