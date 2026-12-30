// The two pure functions both game screens share (owner's request for 0.2.02, text view in package M):
// finishQuestion (is the question asked before a round-end Finish, and with which words) and
// autoStepOf (which of my steps the countdown may press). The play controller's own tests
// (finishAsk.test.ts, autoContinue.test.ts) still pass through the controller; these check the
// functions alone, and that they say what the controller shows.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { CardType } from '../../engine/config';
import type { GameState, Player, PlayerId, TurnPhase } from '../../engine/state';
import { ROUND_END_PROCEDURE } from '../../engine/config';
import { applyAction, legalActions, oreChoiceFor } from '../../engine';
import { finishQuestion, upgradesUsable } from '../finishQuestion';
import { PlayController } from '../controller';
import { autoKey, autoStepOf } from '../autoStep';
import { W } from '../words';
import { active, findState, harness } from './helpers';
import { BASE_PIECES, END, building, by, caseClaimNow, caseClaimWaits, caseNotFirst, inv, nameOf, play, roundEndState } from './roundEndFixtures';

const DEFAULT = ROUND_END_PROCEDURE.together;
beforeEach(() => { ROUND_END_PROCEDURE.together = true; });
afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });

const ANN = 0 as PlayerId;
const BEA = 1 as PlayerId;
const ORE: Action = { type: 'END_ACTIONS', take: 'ore' };

const ask = (s: GameState, p: PlayerId, take: Action): ReturnType<typeof finishQuestion> => finishQuestion(s, p, legalActions(s, p), take, nameOf);
const patch = (s: GameState, p: PlayerId, x: Partial<Player>): GameState => ({ ...s, players: s.players.map((q, i) => (i === p ? { ...q, ...x } : q)) });

describe('finishQuestion', () => {
  it('an upgrade left: the question and its words, the card kept with the big Finish', () => {
    const s = caseNotFirst();
    const q = ask(s, BEA, by(END, BEA));
    expect(q).toEqual({
      title: 'You still have 1 upgrade. Finish without using it?',
      yes: W.finishUpgradesYes, yesDetail: `${W.finishEnds(true)}: ${W.finishTakesCard}`,
      no: W.finishUpgradesNo, noDetail: W.finishBackDetail,
    });
  });

  it('the Ore instead: the same question, the answer that finishes says the Ore is taken', () => {
    const s = caseNotFirst();
    const q = ask(s, BEA, by(ORE, BEA));
    expect(q?.title).toBe(W.finishUpgradesTitle(1));
    expect(q?.yesDetail).toBe(`${W.finishEnds(true)}: ${W.finishTakesOre(oreChoiceFor(s, BEA))}`);
  });

  it('two upgrades: "them"', () => {
    const s = roundEndState(BASE_PIECES(), [{}, { freeUpgrades: 2, inventory: inv(2, 1) }, {}]);
    expect(ask(s, BEA, by(END, BEA))?.title).toBe('You still have 2 upgrades. Finish without using them?');
  });

  it('a claim waiting and upgrades left: one question naming both and the player waited for; the claim alone: the claim question', () => {
    const s = caseClaimWaits();
    expect(ask(s, BEA, by(END, BEA))).toEqual({
      title: 'You still have 4 upgrades, and your claim waits for Ann. Finish without using them or claiming?',
      yes: W.finishBothYes, yesDetail: `${W.finishEnds(true)}: ${W.finishTakesCard}`, no: W.finishBothNo, noDetail: W.finishBackDetail,
    });
    // Nothing higher in the tray than the 3 on her building: only the claim is left.
    const claimOnly = patch(s, BEA, { controlModules: [2] });
    expect(ask(claimOnly, BEA, by(END, BEA))).toMatchObject({
      title: 'Your claim waits for Ann. Finish without claiming? Your 4 upgrades are lost at the end of the round.',
      yes: W.finishAskYes, no: 'Keep waiting to claim', noDetail: W.finishAskNoDetail,
    });
  });

  it('a claim possible now: named beside the upgrades, or alone when nothing can be upgraded', () => {
    const s = caseClaimNow();
    expect(ask(s, BEA, by(END, BEA))?.title).toBe('You still have 3 upgrades and may still claim a building. Finish without using them or claiming?');
    const claimOnly = patch(s, BEA, { controlModules: [1] });
    expect(ask(claimOnly, BEA, by(END, BEA))).toMatchObject({
      title: 'You may still claim a building. Finish without claiming? Your 3 upgrades are lost at the end of the round.',
      no: 'Go back and claim', noDetail: W.finishBackDetail,
    });
    // Claimed: only the upgrades that are left are asked about.
    const claimed = play(s, by({ type: 'CLAIM_BUILDING', pieceId: 'u', controlModule: 1, fromFreeClaim: true }, BEA));
    expect(ask(claimed, BEA, by(END, BEA))?.title).toBe('You still have 2 upgrades. Finish without using them?');
  });

  it('one at a time: the answer says the turn ends', () => {
    ROUND_END_PROCEDURE.together = false;
    const q = ask(caseNotFirst(), ANN, END);
    expect(q?.title).toBe(W.finishUpgradesTitle(1));
    expect(q?.yesDetail.startsWith(W.finishEnds(false))).toBe(true);
  });

  it('none: the upgrades used, nothing they could pay for, the move not listed, not a round-end Finish', () => {
    const s = caseNotFirst();
    expect(ask(patch(s, BEA, { freeUpgradesRemaining: 0 }), BEA, by(END, BEA))).toBeNull();
    const stuck = roundEndState([...BASE_PIECES(), building('m', 'powerPlant', 1, 4, -2, 0)], [{}, { hand: [1, 2], freeUpgrades: 1, inventory: inv(2, 1) }, {}]);
    expect(upgradesUsable(stuck.players[BEA]!, legalActions(stuck, BEA))).toBe(0);
    expect(ask(stuck, BEA, by(END, BEA))).toBeNull();
    // After the last upgrade is spent.
    const up = legalActions(s, BEA).find(a => a.type === 'UPGRADE_BUILDING' && a.freeCredits !== undefined)!;
    expect(ask(play(s, up), BEA, by(END, BEA))).toBeNull();
    // Bea's Finish is not Ann's (not listed for Ann), and nothing but a Finish asks.
    expect(ask(s, ANN, by(END, BEA))).toBeNull();
    expect(ask(s, BEA, up)).toBeNull();
    // Once Bea has finished, her Finish is no longer listed.
    expect(ask(play(s, by(END, BEA)), BEA, by(END, BEA))).toBeNull();
  });

  it('says exactly what the play controller shows', () => {
    const s = caseClaimWaits();
    const c = new PlayController({ send: (): void => undefined, names: nameOf });
    c.update(s, BEA);
    c.primary();
    const q = ask(s, BEA, by(END, BEA))!;
    expect(c.view.choices?.title).toBe(q.title);
    expect(c.view.choices?.items.map(i => [i.label, i.detail])).toEqual([[q.yes, q.yesDetail], [q.no, q.noDetail]]);
  });
});

function apply(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.state;
}
/** The active player's own turn in `phase`, nothing pending, holding `hand`. */
function at(phase: TurnPhase, hand: CardType[] = [], extra: (s: GameState, p: PlayerId) => boolean = () => true): { s: GameState; p: PlayerId } {
  const { state, player } = findState((s, p) => s.phase === phase && active(s) === p && s.pendingFactoryOps.length === 0
    && s.pendingMineIds.length === 0 && s.overstockPieces.length === 0 && s.round >= 3 && extra(s, p), { players: [3] });
  return { s: patch({ ...state, cardsPlayedThisTurn: 0 }, player, { hand }), p: player };
}

describe('autoStepOf', () => {
  it('my roll step; not another player\'s, nor the actions step', () => {
    const { s, p } = at('roll');
    expect(autoStepOf(s, p, legalActions(s, p))).toEqual({ step: 'roll', key: autoKey('roll', s, p) });
    const other = s.turnOrder.find(x => x !== p)!;
    expect(autoStepOf(s, other, legalActions(s, other))).toBeNull();
    const a = at('actions');
    expect(autoStepOf(a.s, a.p, legalActions(a.s, a.p))).toBeNull();
  });

  it('the meeple step: only once no spot is left to choose and End turn is listed', () => {
    const { s, p } = at('placeMeeple', [], (st, pl) => legalActions(st, pl).some(a => a.type === 'PLACE_MEEPLE'));
    expect(autoStepOf(s, p, legalActions(s, p))).toBeNull();
    const placed = apply(s, legalActions(s, p).find(a => a.type === 'PLACE_MEEPLE')!);
    expect(autoStepOf(placed, p, legalActions(placed, p))).toEqual({ step: 'endTurn', key: autoKey('endTurn', placed, p) });
  });

  it('nothing while an operate-or-skip choice of mine waits, or a hand is over the limit', () => {
    const { s, p } = at('roll');
    const pending = { ...s, pendingFactoryOps: [{ ownerId: p } as GameState['pendingFactoryOps'][number]] };
    expect(autoStepOf(pending, p, [])).toBeNull();
    const over = patch(s, p, { hand: Array.from({ length: 12 }, (): CardType => 'embezzlement') });
    expect(autoStepOf(over, p, [])).toBeNull();
    expect(autoStepOf({ ...s, gameOver: true }, p, [])).toBeNull();
  });

  it('agrees with the play controller', () => {
    const { s, p } = at('roll', ['embezzlement']);
    expect(harness(s, p).c.view.autoStep).toEqual(autoStepOf(s, p, legalActions(s, p)));
  });
});
