// The information card on a phone, where only a line or two may be in view: when a tap did nothing for a
// reason, that reason stands in the lead's place and the picture makes way; everything else is still in
// the card. On a desktop, and without a reason, the card is as before.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installFakeDom, type FakeEl } from '../../guide/__tests__/fakeDom';
import { building, roundEndState } from '../../../play/__tests__/roundEndFixtures';
import { harness } from '../../../play/__tests__/helpers';
import { pieceLead } from '../../../play/leadLines';
import { W } from '../../../play/words';
import type { PlayerId } from '../../../engine/state';
import { playingRoom } from '../../../session/__tests__/helpers';
import { aboutPanel, aboutTap } from '../aboutCard';
import { initialUi, type Ctx } from '../context';

let undo: () => void = () => undefined;
beforeAll(() => { undo = installFakeDom(); });
afterAll(() => undo());

const ME = 0 as PlayerId;

/** The card of an unclaimed building at a round end in which I may not claim. */
function card(phone: boolean, reason = true): FakeEl {
  const g = roundEndState([building('a', 'plateFact', ME, 3, 3, 0), building('u', 'sphereFact', null, 0, 0, -2)], [{}, {}]);
  const { c } = harness(g, ME);
  const ui = initialUi();
  expect(aboutTap(c, ui, g, { kind: 'piece', pieceId: 'u' })).toBe(true);
  if (!reason) ui.about = { ...ui.about!, reason: null };
  const room = playingRoom(g, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0);
  return aboutPanel({ ui, game: g, room, me: ME, view: c.view, phone, redraw: () => undefined } as unknown as Ctx, () => undefined) as unknown as FakeEl;
}

describe('why nothing can be done here, on the information card', () => {
  it('a phone: in the lead\'s place, no picture; what the part does moves to "How it works"', () => {
    const el = card(true);
    expect(el.querySelector('[data-why]')!.textContent).toBe(W.noClaimPoint);
    expect(el.querySelector('[data-lead]')).toBeNull();
    expect(el.querySelector('.tg-about-fig')).toBeNull();
    expect(el.querySelector('.how')!.textContent).toContain(pieceLead('sphereFact'));
    expect(el.querySelector('.now')!.textContent).not.toContain(W.noClaimPoint); // said once
  });

  it('a desktop, or a phone without a reason: the lead and the picture first', () => {
    for (const el of [card(false), card(true, false)]) {
      expect(el.querySelector('[data-lead]')!.textContent).toBe(pieceLead('sphereFact'));
      expect(el.querySelector('.tg-about-fig')).not.toBeNull();
      expect(el.querySelector('[data-why]')).toBeNull();
    }
    expect(card(false).querySelector('.now')!.textContent).toContain(W.noClaimPoint);
  });
});
