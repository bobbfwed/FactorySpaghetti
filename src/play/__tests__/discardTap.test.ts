// A tap on the discard pile only shows the Leverage cards played (the game screen opens them): it
// never sends a move, is never lit, and leaves whatever the player was doing exactly as it was,
// in every step and mode, on their turn or not, and for a visitor.

import { describe, expect, it } from 'vitest';
import type { PlayerId } from '../../engine/state';
import type { Target } from '../../table/types';
import { Rand, harness, isLit, playRandom } from './helpers';

const DISCARD: Target = { kind: 'discard' };

describe('the discard pile as a tap target', () => {
  it('never sends a move and never changes what the player is doing', () => {
    let checked = 0;
    for (const [seed, pc] of [[41, 2], [42, 3], [43, 4]] as const) {
      const r = new Rand(seed);
      playRandom(seed, pc, 400, (s, p, step) => {
        if (step % 7 !== 0) return;
        for (const me of [p, null] as (PlayerId | null)[]) {
          const { c, sent } = harness(s, me);
          // Into some mode first: a lit target or two, as a player would.
          for (let i = 0; i < 2 && c.view.targets.length > 0; i++) c.tap(r.pick(c.view.targets));
          expect(isLit(c.view, DISCARD)).toBe(false);
          const before = JSON.stringify(c.view);
          const n = sent.length;
          c.tap(DISCARD);
          expect(sent.length).toBe(n);
          expect(JSON.stringify(c.view)).toBe(before);
          checked++;
        }
      });
    }
    expect(checked).toBeGreaterThan(200);
  });
});
