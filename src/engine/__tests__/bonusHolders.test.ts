// The Bonus Tesseract holders worked out from per-player measures (scoring.ts, since #61) are those
// of the per-bonus code before it, also with every threshold at 0 (a simulator variant). The old
// code is kept here, word for word, as the reference.

import { afterEach, describe, expect, it } from 'vitest';
import type { GameState, PlayerId } from '../state';
import { BONUS_THRESHOLDS, ROUND_END_PROCEDURE } from '../config';
import { recomputeBonuses } from '../rules/scoring';
import { longestBeltChain } from '../rules/beltWeaver';
import { buildingOwner } from '../rules/ownership';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { playBotGame } from './roundEndHelpers';

const DEFAULTS = { ...BONUS_THRESHOLDS };
afterEach(() => { Object.assign(BONUS_THRESHOLDS, DEFAULTS); });

function keepOrLowest(candidates: PlayerId[], currentHolders: PlayerId[]): PlayerId | null {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0]!;
  for (const h of currentHolders) if (candidates.includes(h)) return h;
  return candidates.slice().sort((a, b) => a - b)[0]!;
}

function oldInvestor(state: GameState): PlayerId | null {
  const maxByPlayer = new Map<PlayerId, number>();
  for (const piece of state.board) {
    for (const claim of piece.claims) {
      const cur = maxByPlayer.get(claim.ownerId) ?? 0;
      if (claim.controlModule > cur) maxByPlayer.set(claim.ownerId, claim.controlModule);
    }
  }
  let best = 0;
  for (const v of maxByPlayer.values()) { if (v > best) best = v; }
  if (best < BONUS_THRESHOLDS.investor) return null;
  const candidates = [...maxByPlayer.entries()].filter(([, v]) => v === best).map(([id]) => id);
  return keepOrLowest(candidates, state.players.filter(p => p.bonusTesseracts.investor).map(p => p.id));
}

function oldBeltWeaver(state: GameState): PlayerId | null {
  let best = 0;
  let candidates: PlayerId[] = [];
  for (const player of state.players) {
    const placed = state.belts.reduce((n, b) => (b.ownerId === player.id ? n + 1 : n), 0);
    const chain = placed >= BONUS_THRESHOLDS.beltWeaver ? longestBeltChain(state, player.id) : 0;
    if (chain > best) { best = chain; candidates = [player.id]; }
    else if (chain === best && chain > 0) candidates.push(player.id);
  }
  if (best < BONUS_THRESHOLDS.beltWeaver) return null;
  return keepOrLowest(candidates, state.players.filter(p => p.bonusTesseracts.beltWeaver).map(p => p.id));
}

function oldEmpire(state: GameState): PlayerId | null {
  const countByPlayer = new Map<PlayerId, number>();
  for (const piece of state.board) {
    if (piece.type === 'mine' || piece.type === 'blank') continue;
    const owner = buildingOwner(piece);
    if (owner !== null) countByPlayer.set(owner, (countByPlayer.get(owner) ?? 0) + 1);
  }
  let best = 0;
  for (const v of countByPlayer.values()) { if (v > best) best = v; }
  if (best < BONUS_THRESHOLDS.factoryEmpire) return null;
  const candidates = [...countByPlayer.entries()].filter(([, v]) => v === best).map(([id]) => id);
  return keepOrLowest(candidates, state.players.filter(p => p.bonusTesseracts.factoryEmpire).map(p => p.id));
}

const holdersOf = (s: GameState): Array<PlayerId | null> => (['investor', 'beltWeaver', 'factoryEmpire'] as const)
  .map(k => s.players.find(p => p.bonusTesseracts[k])?.id ?? null);

describe('Bonus Tesseract holders: the same as the code before #61', () => {
  for (const [label, thresholds] of [['default thresholds', DEFAULTS], ['every threshold 0', { investor: 0, beltWeaver: 0, factoryEmpire: 0 }]] as const) {
    it(label, { timeout: 120_000 }, () => {
      Object.assign(BONUS_THRESHOLDS, thresholds);
      // Outside a round end taken together every measure counts live, as before.
      const was = ROUND_END_PROCEDURE.together;
      ROUND_END_PROCEDURE.together = false;
      let checked = 0;
      let held = 0;
      try {
        for (const [seed, pc] of [[601, 2], [602, 3], [603, 4]] as const) {
          playBotGame(seed, pc, [randomBot], st => {
            const s = st.before;
            const expected = [oldInvestor(s), oldBeltWeaver(s), oldEmpire(s)];
            expect(holdersOf(recomputeBonuses(s))).toEqual(expected);
            if (expected.some(h => h !== null)) held++;
            checked++;
          }, 1500);
        }
      } finally {
        ROUND_END_PROCEDURE.together = was;
      }
      expect(checked).toBeGreaterThan(1000);
      expect(held).toBeGreaterThan(0);
    });
  }
});
