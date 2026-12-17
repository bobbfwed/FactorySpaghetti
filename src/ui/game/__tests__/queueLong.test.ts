// The desktop turn queue: a long list (the set-up of 5 or 6 players) gets the class "long" (tighter rows).

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGame } from '../../../engine';
import { findState } from '../../../session/__tests__/helpers';
import { installFakeDom } from '../../guide/__tests__/fakeDom';
import type { Ctx } from '../context';
import { queueView } from '../queueView';

function ctxFor(players: 4 | 6, phone: boolean, game = createGame(3, players)): Ctx {
  const seats = Array.from({ length: players }, (_, i) => ({ name: `P${i + 1}` }));
  return { game, room: { seats }, me: 0, phone, ui: { queueOpen: false }, redraw: () => undefined } as unknown as Ctx;
}

describe('the desktop turn queue of a long list', () => {
  let undo: () => void;
  beforeAll(() => { undo = installFakeDom(); });
  afterAll(() => undo());

  const classOf = (ctx: Ctx): string => String((queueView(ctx).querySelector('.tg-qlist') as unknown as { className?: string; getAttribute?: (n: string) => string | null })?.className ?? '');

  it('6 players in set-up: the list is "long"', () => {
    const g = createGame(3, 6);
    expect(g.phase).toBe('setupClaimPF');
    expect(classOf(ctxFor(6, false, g))).toContain('long');
  });

  it('4 players in a normal turn, and the phone, are not', () => {
    const g = findState(4, s => s.phase === 'roll' && s.round >= 2);
    expect(classOf(ctxFor(4, false, g))).not.toContain('long');
    expect(classOf(ctxFor(6, true, createGame(3, 6)))).not.toContain('long');
  });
});
