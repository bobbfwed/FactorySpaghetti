// Every bot plays a round end taken together (RULES_CHANGES.md #61) when it is not the pointer
// player: its moves name it (`by`), are listed for it and are accepted, and a whole round end played
// by bots in a random order of turns finishes without a refused move.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROUND_END_PROCEDURE } from '../../engine/config';
import { applyAction, legalActions } from '../../engine/reducer';
import { isListedMove } from '../../engine/rules/legalActions';
import { hasFinished, pointerPlayer } from '../../engine/rules/roundEndTogether';
import type { GameState, PlayerId } from '../../engine/state';
import { createRng, nextIntBelow } from '../../engine/rng';
import { BOT_TYPES, SIM_ONLY_BOTS } from '../registry';
import { playBotGame } from '../../engine/__tests__/roundEndHelpers';
import { chooseAction as randomBot } from '../randomBot';

const ALL = [...BOT_TYPES, ...SIM_ONLY_BOTS];

// About the round end taken together: on for each test, whatever the default.
const DEFAULT = ROUND_END_PROCEDURE.together;
beforeEach(() => { ROUND_END_PROCEDURE.together = true; });
afterEach(() => { ROUND_END_PROCEDURE.together = DEFAULT; });

/** Round-end starts of a seeded game (one at a time). */
function starts(seed: number, pc: 2 | 3 | 4): GameState[] {
  const out: GameState[] = [];
  playBotGame(seed, pc, [randomBot], st => {
    if (st.after.phase === 'roundEnd' && st.before.phase !== 'roundEnd' && !st.after.gameOver) out.push(st.after);
  }, 3000);
  return out;
}

describe('bots in a round end taken together', () => {
  it('every bot, as a player who is not the pointer, makes a move that names it, is listed for it and is accepted', { timeout: 300_000 }, () => {
    let checked = 0;
    for (const [seed, pc] of [[501, 3], [502, 4]] as const) {
      const list = starts(seed, pc);
      for (const s of list.filter((_, i) => i % 3 === 1)) {
        for (const me of s.turnOrder.slice(1)) {
          for (const bot of ALL) {
            const a = bot.fn(s, me);
            expect((a as { by?: PlayerId }).by, `${bot.id} for ${me}: ${JSON.stringify(a)}`).toBe(me);
            expect(isListedMove(s, me, a), `${bot.id} for ${me}: ${JSON.stringify(a)}`).toBe(true);
            expect(applyAction(s, a).ok, `${bot.id} for ${me}: ${JSON.stringify(a)}`).toBe(true);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('a whole round end played by bots in a random order of turns finishes, with no move refused', { timeout: 300_000 }, () => {
    let rng = createRng(2611);
    const below = (n: number): number => { const [v, next] = nextIntBelow(rng, n); rng = next; return v; };
    let roundEnds = 0;
    for (const [seed, pc] of [[503, 2], [504, 3], [505, 4]] as const) {
      for (const start of starts(seed, pc).filter((_, i) => i % 2 === 0)) {
        let s = start;
        for (let n = 0; n < 400 && s.phase === 'roundEnd' && !s.gameOver; n++) {
          const open = s.turnOrder.filter(p => !hasFinished(s, p) && legalActions(s, p).length > 0);
          const me = open[below(open.length)]!;
          const bot = ALL[below(ALL.length)]!;
          const a = bot.fn(s, me);
          const r = applyAction(s, a);
          if (!r.ok) throw new Error(`${bot.id} for ${me} (pointer ${pointerPlayer(s)}): ${JSON.stringify(a)} refused: ${r.error.code}`);
          s = r.state;
        }
        expect(s.phase !== 'roundEnd' || s.gameOver).toBe(true);
        roundEnds++;
      }
    }
    expect(roundEnds).toBeGreaterThan(10);
  });
});
