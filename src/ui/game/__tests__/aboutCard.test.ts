// Information cards on the table (aboutCard.ts) with the real play controller: a tap on a part
// that offers no move opens its card, with the old reason as its first line; a lit part still does
// what it did; the menu's "About" entry opens the card; nothing is sent and nothing the player was
// doing changes; "Don't show these again" and the game-menu switch.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROUND_END_PROCEDURE } from '../../../engine/config';
import type { Action } from '../../../engine/actions';
import type { GameState, PlayerId } from '../../../engine/state';
import { PlayController } from '../../../play';
import type { Target } from '../../../table/types';
import { playingRoom } from '../../../session/__tests__/helpers';
import { caseClaimWaits, caseSkippedCanUpgrade, caseSkippedOutOfReach } from '../../../play/__tests__/roundEndFixtures';
import type { Ctx } from '../context';
import { initialUi } from '../context';
import { aboutTap, askAbout, cardReason, cardsOff, cardsOn, setCardsOn, shownAbout } from '../aboutCard';
import { W } from '../../../play/words';

function harness(g: GameState, me: PlayerId | null): { c: PlayController; sent: Action[]; asked: Target[] } {
  const sent: Action[] = [];
  const asked: Target[] = [];
  const c = new PlayController({ send: (a): void => { sent.push(a); }, about: (t): void => { asked.push(t); } });
  c.update(g, me);
  return { c, sent, asked };
}

function ctxOf(g: GameState, me: number | null, ui: Ctx['ui'], c: PlayController): Ctx {
  const room = playingRoom(g, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0);
  return { ui, game: g, room, me, view: c.view } as unknown as Ctx;
}

/** Every kind of part on the table that has a card (Mine 1, its two points, a building, the stacks, the deck). */
function parts(g: GameState): Target[] {
  return [
    { kind: 'piece', pieceId: 'mine-1' }, { kind: 'mineSlot', pieceId: 'mine-1', slot: 0 }, { kind: 'mineSlot', pieceId: 'mine-1', slot: 1 },
    ...g.board.filter(p => p.type !== 'mine').map((p): Target => ({ kind: 'piece', pieceId: p.id })),
    { kind: 'stack', index: 0 }, { kind: 'stack', index: 2 }, { kind: 'deck' },
  ];
}

describe('a tap on a part that offers no move', () => {
  it('opens its card, with the reason the tap gave first ("cannot be rolled" included), sending nothing and changing nothing', () => {
    const g = caseSkippedOutOfReach();
    const { c, sent } = harness(g, 0 as PlayerId);
    const ui = initialUi();
    const t: Target = { kind: 'piece', pieceId: 'p' };
    expect(c.acts(t)).toBe(false);
    const view = JSON.stringify(c.view);
    expect(aboutTap(c, ui, g, t)).toBe(true);
    expect(ui.about).toEqual({ target: t, reason: c.reason(t), asked: false });
    expect(c.reason(t)).toMatch(/cannot be rolled/);
    const card = shownAbout(ctxOf(g, 0, ui, c))!;
    expect(card.now[0]).toBe(`Right now: ${c.reason(t)!}`);
    expect(card.title).toBe('Power Plant');
    expect(sent).toEqual([]);
    expect(JSON.stringify(c.view)).toBe(view);
  });

  it('works off turn and for a visitor, for every part; a second tap on the same part closes the card', () => {
    const g = caseSkippedOutOfReach();
    for (const me of [1 as PlayerId, null]) {
      const { c, sent } = harness(g, me);
      const ui = initialUi();
      for (const t of parts(g)) {
        if (c.acts(t)) continue;
        const view = JSON.stringify(c.view);
        expect(aboutTap(c, ui, g, t), JSON.stringify(t)).toBe(true);
        expect(shownAbout(ctxOf(g, me, ui, c)), JSON.stringify(t)).not.toBeNull();
        expect(JSON.stringify(c.view)).toBe(view);
        // The same part again: the card closes.
        expect(aboutTap(c, ui, g, t)).toBe(true);
        expect(ui.about).toBeNull();
      }
      expect(sent).toEqual([]);
      if (me === null) expect(c.reason({ kind: 'piece', pieceId: 'p' })).toBeNull();
    }
  });

  it('an empty space has no card: the tap goes on as before', () => {
    const g = caseSkippedOutOfReach();
    const { c } = harness(g, 1 as PlayerId);
    const ui = initialUi();
    expect(aboutTap(c, ui, g, { kind: 'cell', q: 30, r: 30 })).toBe(false);
    expect(aboutTap(c, ui, g, null)).toBe(false);
  });
});

// These states are round ends: the round end taken together gives the reasons tested here; one
// player after another (the toggle off) gives others, tested below. States are made after switching.
describe('round-end reasons on the card (the round end taken together)', () => {
  const DEFAULT = ROUND_END_PROCEDURE.together;
  beforeEach(() => { ROUND_END_PROCEDURE.together = true; });
  afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });

  it('a general reason ("That building is not yours.", "Nothing to do there right now.") is not repeated on the card', () => {
    const g = caseSkippedOutOfReach();
    const { c } = harness(g, 1 as PlayerId);
    const ui = initialUi();
    const t: Target = { kind: 'piece', pieceId: 'p' };
    expect(c.reason(t)).toBe(W.notYourBuilding);
    expect(aboutTap(c, ui, g, t)).toBe(true);
    expect(ui.about?.reason).toBeNull();
    expect(shownAbout(ctxOf(g, 1, ui, c))!.now[0]).toMatch(/^Owned by Ann with Control Module/);
    expect(cardReason(W.nothingHere)).toBeNull();
    expect(cardReason('Your free upgrades are tied to the Plate Factory.')).toBe('Your free upgrades are tied to the Plate Factory.');
  });

  it('a building whose claim waits for an earlier player (round end taken together): its card, with the reason first', () => {
    const g = caseClaimWaits();
    const { c, sent } = harness(g, 1 as PlayerId);
    const ui = initialUi();
    const t: Target = { kind: 'piece', pieceId: 'u' };
    // Not lit, no menu: a tap only says why.
    expect(c.acts(t)).toBe(false);
    expect(c.reason(t)).toBe(W.claimWaits('Player 1'));
    expect(aboutTap(c, ui, g, t)).toBe(true);
    const card = shownAbout(ctxOf(g, 1, ui, c))!;
    expect(card.title).toBe('Plate Factory');
    expect(card.now[0]).toBe(`Right now: ${W.claimWaits('Player 1')}`);
    expect(sent).toEqual([]);
    // Cards off: the short notice, as before.
    cardsOff(ui, g);
    expect(aboutTap(c, ui, g, t)).toBe(false);
    c.tap(t);
    expect(c.view.hint).toBe(W.claimWaits('Player 1'));
  });
});

describe('round-end reasons on the card (one player after another)', () => {
  const DEFAULT = ROUND_END_PROCEDURE.together;
  beforeEach(() => { ROUND_END_PROCEDURE.together = false; });
  afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });

  it('off turn the general "It is not your turn." is not repeated on the card either', () => {
    const g = caseClaimWaits();
    const { c } = harness(g, 1 as PlayerId);
    const ui = initialUi();
    const t: Target = { kind: 'piece', pieceId: 'u' };
    expect(c.reason(t)).toBe(W.notYourTurn);
    expect(aboutTap(c, ui, g, t)).toBe(true);
    expect(ui.about?.reason).toBeNull();
    expect(shownAbout(ctxOf(g, 1, ui, c))!.now[0]).toMatch(/^Not claimed/);
  });
});

describe('a tap on a lit part', () => {
  it('does what it did (the card is not opened, an open card closes)', () => {
    const g = caseSkippedCanUpgrade();
    const { c } = harness(g, 0 as PlayerId);
    const ui = initialUi();
    const lit: Target = { kind: 'piece', pieceId: 'p' };
    expect(c.acts(lit)).toBe(true);
    aboutTap(c, ui, g, { kind: 'piece', pieceId: 'o' });
    expect(ui.about).not.toBeNull();
    expect(aboutTap(c, ui, g, lit)).toBe(false);
    expect(ui.about).toBeNull();
    c.tap(lit);
    expect(c.view.menu?.title).toBe('Power Plant');
  });

  it('its menu ends with "About the …", which opens the card and sends nothing', () => {
    const g = caseSkippedCanUpgrade();
    const { c, sent, asked } = harness(g, 0 as PlayerId);
    c.tap({ kind: 'piece', pieceId: 'p' });
    const last = c.view.menu!.items.at(-1)!;
    expect(last).toMatchObject({ label: 'About the Power Plant', enabled: true });
    c.choose(last.id);
    expect(asked).toEqual([{ kind: 'piece', pieceId: 'p' }]);
    expect(sent).toEqual([]);
    // The card takes the menu's place.
    expect(c.view.menu).toBeNull();
    // Without the game screen's cards (no `about` option) the menu has no such entry.
    const plain = new PlayController({ send: (): void => undefined });
    plain.update(g, 0 as PlayerId);
    plain.tap({ kind: 'piece', pieceId: 'p' });
    expect(plain.view.menu!.items.some(i => i.id.startsWith('about:'))).toBe(false);
  });
});

describe('the operate-or-skip decision and the cards', () => {
  it('a decision of the player comes first: no card, the tap goes on as before', () => {
    const g = caseSkippedOutOfReach();
    const ui = initialUi();
    const play = { acts: (): boolean => false, reason: (): string => 'Decide first.', view: { prompts: [{} as never] } };
    expect(aboutTap(play, ui, g, { kind: 'piece', pieceId: 'p' })).toBe(false);
    expect(ui.about).toBeNull();
  });
});

describe("Don't show these again", () => {
  it('turns tapped cards off for every part and keeps the reason notice; the menu entry still opens a card; the switch turns them on', () => {
    const g = caseSkippedOutOfReach();
    const { c } = harness(g, 0 as PlayerId);
    const ui = initialUi();
    expect(cardsOn(ui, g)).toBe(true);
    aboutTap(c, ui, g, { kind: 'piece', pieceId: 'p' });
    expect(cardsOff(ui, g)).toBe(true); // the first time: say where to turn them back on
    expect(ui.about).toBeNull();
    expect(cardsOff(ui, g)).toBe(false);
    for (const t of parts(g)) {
      if (c.acts(t)) continue;
      expect(aboutTap(c, ui, g, t), JSON.stringify(t)).toBe(false);
      expect(ui.about).toBeNull();
    }
    // The tap then gives the notice with the reason, as before the cards.
    const t: Target = { kind: 'piece', pieceId: 'p' };
    const reason = c.reason(t);
    c.tap(t);
    expect(c.view.hint).toBe(reason);
    // Asked for: the card opens anyway (without the control to turn it off).
    askAbout(ui, t);
    expect(shownAbout(ctxOf(g, 0, ui, c))?.title).toBe('Power Plant');
    // The game menu's switch turns them back on.
    setCardsOn(ui, g, true);
    expect(aboutTap(c, ui, g, t)).toBe(true);
  });

  it('lasts for this game only: another game, or a new page, starts with the cards on', () => {
    const g = caseSkippedOutOfReach();
    const ui = initialUi();
    cardsOff(ui, g);
    expect(cardsOn(ui, g)).toBe(false);
    expect(cardsOn(ui, { seed: g.seed + 1 })).toBe(true);
    expect(cardsOn(initialUi(), g)).toBe(true);
  });
});
