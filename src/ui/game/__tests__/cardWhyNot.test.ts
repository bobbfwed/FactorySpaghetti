// The opened Leverage card (popovers.ts): whenever Play cannot be pressed, one sentence says why. It
// said nothing while input was held up, and a press while the last move was on its way closed the
// card without playing it (0.2.03).

import { describe, expect, it } from 'vitest';
import { W } from '../../../play/words';
import { cardWhyNot } from '../popovers';

describe('why Play is off on the opened card', () => {
  const free = { busy: false, lock: null } as const;
  it('nothing to say when it can be played', () => {
    expect(cardWhyNot({ enabled: true }, free)).toBeNull();
    expect(cardWhyNot({ enabled: true }, { busy: false })).toBeNull();
  });
  it('the reason of the rules', () => {
    expect(cardWhyNot({ enabled: false, reason: W.cardsMaxed }, free)).toBe(W.cardsMaxed);
  });
  it('what holds input up, also when the card itself could be played', () => {
    expect(cardWhyNot({ enabled: false }, { busy: true, lock: null })).toBe(W.cardMoment);
    expect(cardWhyNot({ enabled: true }, { busy: false, lock: 'sending' })).toBe(W.cardSending);
    expect(cardWhyNot({ enabled: false }, { busy: false, lock: 'bot' })).toBe(W.cardLocked);
  });
  it('never an empty line', () => {
    expect(cardWhyNot({ enabled: false }, free)).toBe(W.cardNoTarget);
  });
});
