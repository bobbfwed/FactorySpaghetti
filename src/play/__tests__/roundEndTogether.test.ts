// The interface of the round end taken together (RULES_CHANGES.md #61): every player who has not
// finished may act, wherever the engine's pointer is; the waiting view names who is still busy; a
// free claim that waits is shown with its reason and becomes choosable by itself; finishing while it
// waits asks first; the Tesseract break-down waits; notes for bonuses and a win that wait; the turn
// queue; per-seat countdowns; a half-made choice survives other players' moves; toggle off unchanged.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { ROUND_END_CARD, ROUND_END_PROCEDURE } from '../../engine/config';
import { handOutComing, legalActions, oreChoiceFor, oreInsteadAmount, roundEndStatus } from '../../engine';
import { PlayController } from '../controller';
import { turnQueue } from '../queue';
import { seatDeadline } from '../roundEnd';
import { W } from '../words';
import { allItems, gesturesFor, isLit } from './helpers';
import {
  BASE_PIECES, END, by, building, caseClaimWaits, caseFinished, caseNotFirst, caseWinWaits, inv, nameOf, play, roundEndState,
} from './roundEndFixtures';

const DEFAULT = ROUND_END_PROCEDURE.together;
beforeEach(() => { ROUND_END_PROCEDURE.together = true; });
afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });

function ctl(s: GameState, me: PlayerId): { c: PlayController; sent: Action[] } {
  const sent: Action[] = [];
  const c = new PlayController({ send: (a): void => { sent.push(a); }, names: nameOf });
  c.update(s, me);
  return { c, sent };
}
const item = (c: PlayController, id: string): ReturnType<typeof allItems>[number] | undefined => allItems(c.view).find(i => i.id === id);
const BEA = 1 as PlayerId;
/** Bea has nothing to upgrade: Finish asks nothing about upgrades (finishAsk.test.ts covers that question). */
const bea = (s: GameState, x: Partial<GameState['players'][number]>): GameState => ({ ...s, players: s.players.map((p, i) => (i === BEA ? { ...p, ...x } : p)) });
const notFirstNoUpgrade = (): GameState => bea(caseNotFirst(), { freeUpgradesRemaining: 0 });
/** ... but may claim, with the 2 (lower than the 3 on her building). */
const claimWaitsNoUpgrade = (): GameState => bea(caseClaimWaits(), { controlModules: [2] });

describe('a player who is not the pointer takes their round-end steps', () => {
  it('gets the round-end view, with what is left to use and the Finish button', () => {
    const s = caseNotFirst();
    expect(roundEndStatus(s)!.pointer).toBe(0);
    const { c } = ctl(s, BEA);
    expect(c.view.step).toBe('roundEnd');
    expect(c.view.myTurn).toBe(true);
    expect(c.view.instruction).toBe('You have 1 upgrade left for any of your buildings. You may also use your meeple\'s building. Nothing to do? Finish your round-end steps.');
    // With Ore instead of the free card (#68) listed for Bea, the big button takes the card and a
    // second button the Ore; with the choice off, the plain Finish button.
    const ore = oreChoiceFor(s, BEA);
    expect(ore).toBeGreaterThan(0);
    expect(c.view.primary).toMatchObject({ label: W.roundEndDoneCard, enabled: true });
    expect(c.view.oreInstead).toMatchObject({ id: 'roundEnd:ore', enabled: true, ore, label: W.roundEndDoneOreLabel(ore) });
    const was = ROUND_END_CARD.oreInstead;
    ROUND_END_CARD.oreInstead = 'none';
    try {
      const plain = ctl({ ...s }, BEA).c; // a new object: the move list is kept per state
      expect(plain.view.primary).toMatchObject({ label: W.roundEndDoneTogether, enabled: true });
      expect(plain.view.oreInstead ?? null).toBeNull();
    } finally { ROUND_END_CARD.oreInstead = was; }
  });

  it('at the last round end (the pieces have run out) the plain Finish, no Ore and no note; with no card left, the Ore without the card label', () => {
    const s = caseNotFirst();
    const last = { ...s, stacks: s.stacks.map(st => ({ ...st, pieces: [] })) as unknown as GameState['stacks'], unplacedMines: [], pendingMineIds: [], overstockPieces: [] };
    expect(handOutComing(last)).toBe(false);
    const a = ctl(last, BEA).c;
    expect(a.view.primary).toMatchObject({ label: W.roundEndDoneTogether, enabled: true });
    expect(a.view.oreInstead ?? null).toBeNull();
    expect(a.view.notes.some(n => n.includes('Leverage card') || n.includes('Ore instead'))).toBe(false);
    // Deck and discard pile empty: the Ore is still offered, but the big button promises no card.
    const noCards = { ...s, cardDeck: [], cardDiscard: [] };
    const b = ctl(noCards, BEA).c;
    expect(oreChoiceFor(noCards, BEA)).toBeGreaterThan(0);
    expect(b.view.primary).toMatchObject({ label: W.roundEndDoneTogether, enabled: true });
    expect(b.view.oreInstead).toMatchObject({ id: 'roundEnd:ore' });
    expect(b.view.notes.some(n => n.includes('Leverage card'))).toBe(false);
  });

  it('can send each kind of listed move, with their player named', () => {
    const s = caseNotFirst();
    const listed = legalActions(s, BEA);
    const kinds = new Set(listed.map(a => a.type));
    for (const k of ['END_ACTIONS', 'UPGRADE_BUILDING', 'LOAD_BUILDING_INPUT', 'OPERATE_BUILDING', 'EXCHANGE_MATERIALS']) expect(kinds.has(k as Action['type'])).toBe(true);
    for (const a of listed) {
      expect((a as { by?: PlayerId }).by).toBe(BEA);
      const { c, sent } = ctl(s, BEA);
      gesturesFor(c, a);
      expect(sent, JSON.stringify(a)).toEqual([a]);
    }
  });

  it('a claim is sent with the player named (nobody before them may claim)', () => {
    const s = roundEndState([...BASE_PIECES(), building('u', 'plateFact', null, 0, 62)], [{}, { point: 1 }, {}]);
    const claim = legalActions(s, BEA).find(a => a.type === 'CLAIM_BUILDING')!;
    expect(claim).toBeDefined();
    const { c, sent } = ctl(s, BEA);
    gesturesFor(c, claim);
    expect(sent).toEqual([claim]);
  });
});

describe('after Finish', () => {
  it('the waiting view names the players still busy', () => {
    const s = play(caseNotFirst(), by(END, BEA));
    const { c } = ctl(s, BEA);
    expect(c.view.step).toBe('waiting');
    expect(c.view.myTurn).toBe(false);
    expect(c.view.instruction).toBe('You have finished your round-end steps. Waiting for Ann and Cy to finish their round-end steps.');
    // Nothing is offered; a tap says why.
    expect(c.view.targets).toEqual([]);
    c.tap({ kind: 'piece', pieceId: 'b' });
    expect(c.view.hint).toBe(W.roundEndFinished);
  });

  it('a finished player before the pointer: the others are named', () => {
    const { c } = ctl(caseFinished(), BEA);
    expect(c.view.instruction).toBe('You have finished your round-end steps. Waiting for Ann and Cy to finish their round-end steps.');
  });

  it('a watcher sees whom the game waits for', () => {
    const c = new PlayController({ send: (): void => undefined, names: nameOf });
    c.update(caseNotFirst(), null);
    expect(c.view.instruction).toBe(W.spectating);
  });
});

describe('a claim that waits for an earlier player', () => {
  it('is shown with its reason, not choosable; the building is not lit; a note says so', () => {
    const s = caseClaimWaits();
    const { c, sent } = ctl(s, BEA);
    expect(isLit(c.view, { kind: 'piece', pieceId: 'u' })).toBe(false);
    expect(c.view.notes).toContain('You can claim once Ann has claimed or finished.');
    c.tap({ kind: 'piece', pieceId: 'u' });
    expect(c.view.hint).toBe('You can claim once Ann has claimed or finished.');
    // On Bea's own building (lit for its upgrade) the claim entry is not offered: it is not claimable.
    c.tap({ kind: 'piece', pieceId: 'b' });
    expect(c.view.menu).not.toBeNull();
    expect(sent).toEqual([]);
  });

  it('becomes choosable by itself when the earlier player claims', () => {
    const s = caseClaimWaits();
    const { c, sent } = ctl(s, BEA);
    const after = play(s, by({ type: 'CLAIM_BUILDING', pieceId: 'u', controlModule: 2, fromFreeClaim: true }, 0));
    c.update(after, BEA);
    expect(c.view.notes.some(n => n.startsWith('You can claim'))).toBe(false);
    expect(isLit(c.view, { kind: 'piece', pieceId: 'v' })).toBe(true);
    c.tap({ kind: 'piece', pieceId: 'v' });
    expect(item(c, 'menu:claim:round')).toMatchObject({ enabled: true, label: 'Claim with a Control Module', detail: 'You have 4 upgrades left; one claim a round' });
    c.choose('menu:claim:round');
    const lit = c.view.tray.filter(t => t.state === 'lit').map(t => t.module);
    expect(lit.length).toBeGreaterThan(0);
    c.choose(`module:${lit[0]}`);
    expect(sent[0]).toMatchObject({ type: 'CLAIM_BUILDING', pieceId: 'v', fromFreeClaim: true, by: BEA });
  });

  it('becomes choosable when the earlier player finishes', () => {
    const s = caseClaimWaits();
    const { c } = ctl(s, BEA);
    c.update(play(s, END), BEA);
    expect(isLit(c.view, { kind: 'piece', pieceId: 'u' })).toBe(true);
  });

  it('the menu of a building with only the waiting claim shows it greyed with the reason', () => {
    const s = caseClaimWaits();
    // Light u through Bea's own building flow: the greyed entry is in u's menu items.
    const { c } = ctl(s, BEA);
    c.tap({ kind: 'piece', pieceId: 'u' });
    expect(c.view.menu).toBeNull();
    expect(c.view.hint).toBe(W.claimWaits('Ann'));
  });

  it('Finish asks once whether to give the claim up', () => {
    // Nothing of Bea's can be upgraded, so the question is about the claim alone (finishAsk.test.ts has both).
    const s = claimWaitsNoUpgrade();
    const { c, sent } = ctl(s, BEA);
    c.primary();
    expect(sent).toEqual([]);
    expect(c.view.choices?.title).toBe('Your claim waits for Ann. Finish without claiming? Your 4 upgrades are lost at the end of the round.');
    c.choose('finish:no');
    expect(c.view.choices).toBeNull();
    expect(sent).toEqual([]);
    c.primary();
    c.choose('finish:yes');
    expect(sent).toEqual([by(END, BEA)]);
  });

  it('without a claim (and no upgrade left) Finish sends at once', () => {
    const { c, sent } = ctl(notFirstNoUpgrade(), BEA);
    c.primary();
    expect(sent).toEqual([by(END, BEA)]);
  });

  it('the Ore button (#68) sends Done with the Ore at once, or after the same question while a claim waits', () => {
    const plain = ctl(notFirstNoUpgrade(), BEA);
    plain.c.choose('roundEnd:ore');
    expect(plain.sent).toEqual([{ type: 'END_ACTIONS', take: 'ore', by: BEA }]);
    const s = claimWaitsNoUpgrade();
    expect(oreChoiceFor(s, BEA)).toBeGreaterThan(0);
    const { c, sent } = ctl(s, BEA);
    c.choose('roundEnd:ore');
    expect(sent).toEqual([]);
    expect(c.view.choices?.title).toBe(W.finishAskTitle(4, 'Ann'));
    c.choose('finish:yes');
    expect(sent).toEqual([{ type: 'END_ACTIONS', take: 'ore', by: BEA }]);
  });

  it('the queue marks the waiting player with words, the others busy', () => {
    const q = turnQueue(caseClaimWaits(), nameOf);
    const chips = q.items.filter(i => i.kind === 'turn');
    expect(chips.map(x => [x.seat, x.status, x.step])).toEqual([
      [0, 'busy', 'Round-end steps'], [1, 'waiting', 'Waiting to claim'], [2, 'busy', 'Round-end steps'],
    ]);
    const done = turnQueue(play(caseClaimWaits(), by(END, BEA)), nameOf).items.filter(i => i.kind === 'turn');
    expect(done.map(x => x.status)).toEqual(['busy', 'done', 'busy']);
  });
});

describe('breaking down a Tesseract waits for the players before', () => {
  it('the Tesseract entries are greyed with the reason, naming the player', () => {
    const s = roundEndState(BASE_PIECES(), [{}, { inventory: inv(0, 0, 0, 2) }, {}]);
    const { c } = ctl(s, BEA);
    expect(item(c, 'inv:tesseract')).toMatchObject({ enabled: false, reason: 'You can break down a Tesseract once Ann has finished.' });
    expect(item(c, 'bank:exchange')).toMatchObject({ enabled: false, reason: 'You can break down a Tesseract once Ann has finished.' });
    // Two before: both named; three or more: "the players before you".
    const t = roundEndState(BASE_PIECES(), [{}, {}, { inventory: inv(0, 0, 0, 2) }]);
    expect(item(ctl(t, 2 as PlayerId).c, 'inv:tesseract')!.reason).toBe('You can break down a Tesseract once Ann and Bea have finished.');
    expect(W.tesseractWaits(null)).toBe('You can break down a Tesseract once the players before you have finished.');
  });

  it('in the exchange list too, while the other materials can be broken down', () => {
    const s = roundEndState(BASE_PIECES(), [{}, { inventory: inv(0, 1, 0, 2) }, {}]);
    const { c } = ctl(s, BEA);
    c.choose('bank:exchange');
    expect(item(c, 'exchange:plate')).toMatchObject({ enabled: true });
    expect(item(c, 'exchange:tesseract')).toMatchObject({ enabled: false, reason: 'You can break down a Tesseract once Ann has finished.' });
  });

  it('once the players before have finished it is offered', () => {
    const s = play(roundEndState(BASE_PIECES(), [{}, { inventory: inv(0, 0, 0, 2) }, {}]), END);
    expect(item(ctl(s, BEA).c, 'inv:tesseract')).toMatchObject({ enabled: true });
  });
});

describe('an exchange by a player who is not the pointer (0.1.12)', () => {
  it('says what it gives and stays open while the pointer player has nothing to break down', () => {
    // Ann (the pointer) holds no Plate; Bea breaks one down. The outcome is worked out for Bea's own
    // move (a move without a player would be Ann's, refused, and the choice put back).
    let s = roundEndState(BASE_PIECES(), [{ inventory: inv(0, 0, 2) }, { inventory: inv(0, 2) }, {}]);
    const { c, sent } = ctl(s, BEA);
    c.choose('inv:plate');
    expect(c.view.instruction).toBe('Exchange 1 Plate for 3 Ore?');
    expect(c.view.confirmBar?.confirm).toBe(true);
    // Ann's moves arrive meanwhile: the choice stays.
    s = play(s, { type: 'EXCHANGE_MATERIALS', give: 'sphere' });
    c.update(s, BEA);
    expect(c.view.confirmBar?.confirm).toBe(true);
    expect(c.view.hint).toBeNull();
    c.confirm();
    expect(sent).toEqual([by({ type: 'EXCHANGE_MATERIALS', give: 'plate' } as Action, BEA)]);
  });
});

describe('bonuses and the win that are not settled yet', () => {
  it('upgrades that do not count yet: a note naming the players before', () => {
    const pieces = [building('a', 'plateFact', 0, 10, 50), building('b', 'plateFact', 1, 3, 53), building('c', 'plateFact', 2, 9, 56)];
    let s = roundEndState(pieces, [{}, {}, { hand: [1, 2, 11], freeUpgrades: 2 }]);
    const cy = 2 as PlayerId;
    expect(ctl(s, cy).c.view.notes.some(n => n.startsWith('Your upgrades count'))).toBe(false);
    s = play(s, by({ type: 'UPGRADE_BUILDING', pieceId: 'c', oldModule: 9, newModule: 11, freeCredits: 2 } as Action, cy));
    expect(roundEndStatus(s)!.players[2]!.changesWaiting).toBe(true);
    expect(ctl(s, cy).c.view.notes).toContain('Your upgrades count for the bonus Tesseracts once Ann and Bea have finished.');
    // The Investor is still Ann's: never shown as Cy's before the engine says so.
    expect(s.players[2]!.bonusTesseracts.investor).toBe(false);
    s = play(s, END);
    expect(ctl(s, cy).c.view.notes).toContain('Your upgrades count for the bonus Tesseracts once Bea has finished.');
  });

  it('4 Tesseracts while the players before are busy: the win waits', () => {
    const { c } = ctl(caseWinWaits(), BEA);
    expect(c.view.notes).toContain('You have 4 Tesseracts. You win when the players before you have finished, unless one of them wins first.');
    // Finished, still waiting: the note stays.
    expect(ctl(play(caseWinWaits(), by(END, BEA)), BEA).c.view.notes).toContain(W.winWaits(4));
  });
});

describe('per-seat round-end countdowns', () => {
  const s = caseNotFirst();
  it('read by seat when the host sends them', () => {
    const room = { roundEndDeadline: 100, roundEndDeadlines: [100, 200, null] };
    expect(seatDeadline(room, s, 0)).toBe(100);
    expect(seatDeadline(room, s, 1)).toBe(200);
    expect(seatDeadline(room, s, 2)).toBeNull();
  });
  it('fall back to the single deadline, which is the active seat\'s', () => {
    const room = { roundEndDeadline: 100 };
    expect(seatDeadline(room, s, 0)).toBe(100);
    expect(seatDeadline(room, s, 1)).toBeNull();
  });
  it('none outside the round end', () => {
    expect(seatDeadline({ roundEndDeadline: 100, roundEndDeadlines: [1, 2, 3] }, { ...s, phase: 'actions' }, 1)).toBeNull();
  });
});

describe('other players\' moves do not get in the way', () => {
  it('a half-made choice stays when another player moves', () => {
    const s = caseNotFirst();
    const { c, sent } = ctl(s, BEA);
    c.tap({ kind: 'piece', pieceId: 'b' });
    c.choose('menu:upgrade:round');
    expect(c.view.trayChooser).toBe(true);
    // Ann upgrades her own building, then Cy finishes.
    let t = play(s, { type: 'UPGRADE_BUILDING', pieceId: 'a', oldModule: 3, newModule: 4, freeCredits: 1 });
    c.update(t, BEA);
    expect(c.view.trayChooser).toBe(true);
    expect(c.view.hint).toBeNull();
    t = play(t, by(END, 2 as PlayerId));
    c.update(t, BEA);
    expect(c.view.trayChooser).toBe(true);
    c.choose('module:4');
    expect(sent).toEqual([by({ type: 'UPGRADE_BUILDING', pieceId: 'b', oldModule: 3, newModule: 4, freeCredits: 1 } as Action, BEA)]);
  });

  it('an open exchange stays too', () => {
    const s = caseNotFirst();
    const { c } = ctl(s, BEA);
    c.choose('inv:plate');
    expect(c.view.confirmBar?.confirm).toBe(true);
    c.update(play(s, by(END, 2 as PlayerId)), BEA);
    expect(c.view.confirmBar?.confirm).toBe(true);
  });

  it('a choice the new state makes impossible closes with a short reason', () => {
    const s = roundEndState([...BASE_PIECES(), building('u', 'plateFact', null, 0, 62)], [{}, { point: 1 }, {}]);
    const { c } = ctl(s, BEA);
    c.tap({ kind: 'piece', pieceId: 'u' });
    c.choose('menu:claim:round');
    expect(c.view.trayChooser).toBe(true);
    // (Hand-made: the building is someone else's now.)
    const taken: GameState = { ...s, board: s.board.map(b => (b.id === 'u' ? { ...b, claims: [{ ownerId: 2 as PlayerId, controlModule: 4 }] } : b)) };
    c.update(taken, BEA);
    expect(c.view.trayChooser).toBeFalsy();
    expect(c.view.hint).toBe('Cy claimed the Plate Factory first, so your choice was put back.');
  });
});

describe('with the toggle off (one at a time) the interface is as before', () => {
  beforeEach(() => { ROUND_END_PROCEDURE.together = false; });

  it('only the active player acts; the others wait for them', () => {
    const s = caseNotFirst();
    expect(roundEndStatus(s)).toBeNull();
    const ann = ctl(s, 0 as PlayerId).c;
    expect(ann.view.step).toBe('roundEnd');
    // Ore instead of the free card (#68) is listed for Ann: the big button takes the card, the note
    // says what finishing gives (its only note here).
    expect(ann.view.primary?.label).toBe(W.roundEndDoneCard);
    expect(ann.view.instruction.startsWith('You have 1 upgrade left for any of your buildings.')).toBe(true);
    expect(ann.view.instruction).toContain('Finish the round-end turn');
    const ore = oreChoiceFor(s, 0 as PlayerId);
    expect(ann.view.notes).toEqual([W.roundEndChoiceNote(ore, oreInsteadAmount(s))]);
    const was = ROUND_END_CARD.oreInstead;
    ROUND_END_CARD.oreInstead = 'none';
    try {
      const plain = ctl({ ...s }, 0 as PlayerId).c; // a new object: the move list is kept per state
      expect(plain.view.primary?.label).toBe(W.roundEndDone);
      expect(plain.view.notes).toEqual([]);
    } finally { ROUND_END_CARD.oreInstead = was; }
    const bea = ctl(s, BEA).c;
    expect(bea.view.step).toBe('waiting');
    expect(bea.view.instruction).toBe(W.waitingRoundEnd('Ann'));
    bea.tap({ kind: 'piece', pieceId: 'b' });
    expect(bea.view.hint).toBe(W.notYourTurn);
    const q = turnQueue(s, nameOf).items.filter(i => i.kind === 'turn');
    expect(q.map(x => x.status)).toEqual(['active', 'next', 'later']);
  });
});
