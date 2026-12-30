// Tutorial mode over whole seeded games: at every decision of every player the tutor suggests a
// move the engine lists (or nothing when the player has no decision), never throws, never changes
// the state, and never shows an internal name. Following the interface marks step by step makes
// the play controller send exactly the suggested move (for a line of belts, the line's first move:
// a belt it buys first, else the suggested belt).

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, claimWaitsFor, createGame, isListedMove, sameMove } from '../../engine';
import { chooseAction as smartBot } from '../../bots/greedyBot';
import { diceRngFromSeed, rollDice } from '../../session/dice';
import { PlayController } from '../../play';
import { advise, hasDecision, hasMarks, lineMoves, marksFor, othersDeciding } from '..';
import type { Advice, BeltLine } from '..';
import { checkBonus, checkDice } from './truth';
import { playersOverHandLimit } from '../../engine/rules/handLimit';

/** Words that must never reach the player: action types, phase names, piece and card ids. */
const INTERNAL = new RegExp([
  String.raw`\b[A-Z]{3,}_[A-Z_]+\b`,
  String.raw`\b(plateFact|sphereFact|tesseractFact|powerPlant|setupClaim\w*|placePiece|placeMeeple|roundEnd|pendingFactoryOps)\b`,
  String.raw`\b(scoutingDrone|shortSale|sinkHole|overstockSupplies|netSurplusSellOff|changingPriorities|productionIncrease|mineInspection|personalJetPack|assetForfeiture|rdTaxWriteOff|solarFlare|embezzlement)\b`,
  String.raw`\b(investor|beltWeaver|factoryEmpire)\b`,
  String.raw`\bs\d-\w+-\d+\b|\bmine-\d\b`,
  String.raw`\b(undefined|NaN|null|\[object)\b`,
].join('|'));

function deepFreeze<T>(x: T): T {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x as Record<string, unknown>)) deepFreeze(v);
  }
  return x;
}

function texts(a: Advice): string[] {
  return [a.headline, ...a.reasons, ...(a.plan ? [a.plan] : [])];
}

/** Who may act now: the owners of pending activations, then the active player. */
function actors(s: GameState): PlayerId[] {
  const out = new Set<PlayerId>([...s.pendingFactoryOps.map(e => e.ownerId), s.turnOrder[s.activePlayerIndex]!]);
  return [...out];
}

/** Plays a seeded Smart Bot game (the dice from the room's seeded stream) and visits every state. */
function play(seed: number, players: 2 | 3 | 4, maxActions: number, visit: (s: GameState) => void): void {
  let s = createGame(seed, players);
  let rng = diceRngFromSeed(seed);
  for (let n = 0; n < maxActions && !s.gameOver; n++) {
    visit(s);
    const who = (playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? s.turnOrder[s.activePlayerIndex]!;
    let a: Action = smartBot(s, who);
    if (a.type === 'ROLL_DICE') { const [d, next] = rollDice(rng, s.mineCount); rng = next; a = { type: 'ROLL_DICE', rolls: d }; }
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`bot move refused: ${r.error.code}`);
    s = r.state;
  }
}

/** Follow the marks with a fresh play controller until it sends a move; returns that move. */
function followMarks(s: GameState, me: PlayerId, a: Action, line?: BeltLine): Action | null {
  const sent: Action[] = [];
  const c = new PlayController({ send: (x): void => { sent.push(x); } });
  c.update(s, me);
  for (let step = 0; step < 14 && sent.length === 0; step++) {
    const m = marksFor(a, c.gesture, c.view, line);
    if (m.offPath || !hasMarks(m)) throw new Error(`no mark at step ${step} for ${JSON.stringify(a)} (gesture ${c.gesture.k}, phase ${s.phase})`);
    if (m.confirm) c.confirm();
    else if (m.rotate) c.rotate(1);
    else if (m.primary) c.primary();
    else if (m.modules.length) c.choose(`module:${m.modules[0]}`);
    else if (m.items.length) c.choose(m.items[0]!);
    else c.tap(m.targets[0]!);
  }
  return sent[0] ?? null;
}

describe('tutorial mode over seeded Smart Bot games', () => {
  const games: Array<[number, 2 | 3 | 4]> = [[101, 2], [202, 3], [303, 4]];
  for (const [seed, players] of games) {
    it(`seed ${seed}, ${players} players: listed, pure, in rulebook words, and the marks lead to the move`, () => {
      let decisions = 0;
      let followed = 0;
      let lines = 0;
      const kinds = new Set<string>();
      play(seed, players, 900, (s0) => {
        const s = deepFreeze(s0);
        const before = JSON.stringify(s);
        for (let p = 0 as PlayerId; p < players; p = (p + 1) as PlayerId) {
          let adv: Advice | null = null;
          expect(() => { adv = advise(s, p, { names: ['Ann', 'Bea', 'Cy', 'Dee'] }); }).not.toThrow();
          const decides = hasDecision(s, p);
          if (!decides) { expect(adv).toBeNull(); continue; }
          // While others still decide about their activated buildings there may be nothing to suggest yet (awaited.test.ts).
          if (adv === null && othersDeciding(s, p).length > 0) continue;
          // Nor while this player's claim waits for an earlier player (claimWaits.test.ts).
          if (adv === null && claimWaitsFor(s, p) !== null) continue;
          expect(adv).not.toBeNull();
          const a = adv!;
          decisions++;
          kinds.add(a.action.type);
          expect(['UNDO_END_ACTIONS', 'UNDO_PLACE_PIECE', 'UNDO_PLACE_MEEPLE']).not.toContain(a.action.type); // going back is never advice
          expect(isListedMove(s, p, a.action)).toBe(true);
          expect(a.reasons.length).toBeLessThanOrEqual(3);
          // What it says is true: the dice figures by counting rolls, the Bonus Tesseracts by applying the move.
          for (const t of texts(a)) checkDice(t, s.mineCount);
          checkBonus(s, p, a);
          for (const t of texts(a)) {
            expect(t.trim().length).toBeGreaterThan(0);
            expect(t, t).not.toMatch(INTERNAL);
          }
          // The interface: only for whoever may act now (a decision on someone else's roll included).
          if (actors(s).includes(p)) {
            const sent = followMarks(s, p, a.action, a.line);
            expect(sent, JSON.stringify(a.action)).not.toBeNull();
            // A line of belts: the route's first move (a belt it buys first, else the suggested belt).
            if (a.line) lines++;
            const want = a.line ? lineMoves(s, p, a.line)[0]! : a.action.type === 'ROLL_DICE' ? { type: 'ROLL_DICE', rolls: [] } as Action : a.action;
            if (a.line && a.action.type === 'PLACE_BELT' && want.type === 'PLACE_BELT') expect(sameMove(want, a.action)).toBe(true);
            expect(sameMove(sent!, want), `${JSON.stringify(sent)} vs ${JSON.stringify(want)}`).toBe(true);
            followed++;
          }
        }
        expect(JSON.stringify(s)).toBe(before);
      });
      expect(decisions).toBeGreaterThan(100);
      expect(followed).toBeGreaterThan(100);
      expect(kinds.has('PLACE_PIECE') && kinds.has('ROLL_DICE') && kinds.has('PLACE_MEEPLE')).toBe(true);
      // eslint-disable-next-line no-console
      console.log(`seed ${seed}: ${decisions} decisions, ${followed} followed, ${lines} lines of belts`);
    }, 240_000);
  }

  it('gives nothing when the game is over or the player has no decision', () => {
    const s = createGame(5, 2);
    const active = s.turnOrder[s.activePlayerIndex]!;
    const other = (active === 0 ? 1 : 0) as PlayerId;
    expect(advise(s, other)).toBeNull();
    expect(advise({ ...s, gameOver: true }, active)).toBeNull();
    expect(advise(s, active)).not.toBeNull();
  });

  it('is memoised on the state object', () => {
    const s = createGame(6, 3);
    const active = s.turnOrder[s.activePlayerIndex]!;
    expect(advise(s, active)).toBe(advise(s, active));
  });
});
