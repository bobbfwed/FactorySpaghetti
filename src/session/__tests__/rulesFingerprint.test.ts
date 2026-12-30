// The rules fingerprint of saves, links and replays (save.ts rulesFingerprint) covers every rule
// tunable of engine/config.ts: each export is either in its input or on the commented list of
// things that are not rules; nothing in it reads as an empty object (a Set or Map that JSON would
// turn into {}), and the rules of v0.71 and v0.72 are in it.

import { describe, expect, it } from 'vitest';
import * as config from '../../engine/config';
import { FINGERPRINT_EXCLUDED, RULES_REVISION, fingerprintInput, fingerprintText, rulesFingerprint } from '../save';

const exports = Object.keys(config);
const input = fingerprintInput();
const text = JSON.parse(fingerprintText()) as Record<string, unknown>;

describe('the rules fingerprint', () => {
  it('holds every export of the config except the listed ones, which all exist and each say why', () => {
    for (const k of exports) {
      const inIt = k in input, out = k in FINGERPRINT_EXCLUDED;
      expect(inIt !== out, `${k}: in the fingerprint or on the exclusion list, exactly one`).toBe(true);
    }
    for (const [k, why] of Object.entries(FINGERPRINT_EXCLUDED)) {
      expect(exports, `${k} is not an export of the config any more`).toContain(k);
      expect(why.length).toBeGreaterThan(10);
    }
    expect(Object.keys(input).sort()).toEqual(['revision', ...exports.filter(k => !(k in FINGERPRINT_EXCLUDED))].sort());
  });

  it('drops nothing silently: no value is empty, undefined or an object JSON cannot see into', () => {
    for (const [k, v] of Object.entries(text)) {
      expect(v, k).not.toBeUndefined();
      expect(v, k).not.toBeNull();
      expect(JSON.stringify(v), k).not.toBe('{}');
      expect(JSON.stringify(v), k).not.toBe('[]');
    }
    // Every key of the input reaches the text (JSON drops undefined and functions without a word).
    expect(Object.keys(text).sort()).toEqual(Object.keys(input).sort());
    // A Set as its sorted members: the cards played as soon as they are drawn count.
    expect(text.PLAY_ON_DRAW_CARDS).toEqual([...config.PLAY_ON_DRAW_CARDS].sort());
    // The prices that are functions, at sampled arguments.
    expect(text.cardCost).toEqual([2, 3, 4]);
    expect(text.teleporterCost).toEqual([1, 2, 3, 4]);
  });

  it('covers the one amount of upgrades of v0.72 (#74)', () => {
    expect(text.ROUND_END_UPGRADES).toEqual({ oneBucket: true });
    config.ROUND_END_UPGRADES.oneBucket = false;
    try { expect(fingerprintText()).not.toBe(JSON.stringify(text)); } finally { config.ROUND_END_UPGRADES.oneBucket = true; }
  });

  it('covers the rules of v0.71 and their revision', () => {
    expect(RULES_REVISION).toBe(9);
    expect(text.revision).toBe(9);
    expect(text.LEVERAGE_HAND).toEqual({ limit: config.LEVERAGE_HAND.limit });
    expect(text.ROUND_END_CARD).toEqual({ enabled: config.ROUND_END_CARD.enabled, oreInstead: config.ROUND_END_CARD.oreInstead });
    // Ore instead of the free card (#68) is in it: the build without the choice has other rules.
    expect(text.ROUND_END_CARD).toEqual({ enabled: true, oreInstead: 'minesPlusOne' });
    const was = config.ROUND_END_CARD.oreInstead;
    config.ROUND_END_CARD.oreInstead = 'none';
    try { expect(fingerprintText()).not.toBe(JSON.stringify(text)); } finally { config.ROUND_END_CARD.oreInstead = was; }
    expect(text.PLAYER_COUNTS).toEqual([...config.PLAYER_COUNTS]);
    expect(text.MIN_PLAYERS).toBe(config.MIN_PLAYERS);
    expect(text.MAX_PLAYERS).toBe(config.MAX_PLAYERS);
    expect(Object.keys(text.STACK_COMPOSITION as object).sort()).toEqual(config.PLAYER_COUNTS.map(String).sort());
    expect(text.PIECE_COUNTS).toEqual(config.PIECE_COUNTS);
    expect(text.ROUND_END_PROCEDURE).toEqual({ together: config.ROUND_END_PROCEDURE.together });
    expect(text.GO_BACK_AFTER_ACTIONS).toBe(config.GO_BACK_AFTER_ACTIONS);
    // The Tesseracts to win and the Bonus Tesseracts not used, per player count (#66).
    expect(text.TESSERACTS_TO_WIN).toEqual({ 2: 4, 3: 4, 4: 4, 5: 3, 6: 3 });
    expect(text.BONUS_TESSERACTS_NOT_USED).toEqual({ 2: [], 3: [], 4: [], 5: ['beltWeaver'], 6: ['beltWeaver'] });
    expect(rulesFingerprint()).toMatch(/^[0-9a-f]{8}$/);
  });
});
