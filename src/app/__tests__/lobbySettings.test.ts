// The lobby's settings as players who are not the host see them: plain "name: value" lines with only
// the chosen values, in the words of the host's own controls.

import { describe, expect, it } from 'vitest';
import type { RoomSettings } from '../../session/room';
import { newLobbyRoom } from '../../session/room';
import { AWAY_POLICY_LABEL, BOT_SPEED_LABEL, INTRO_SETTING_TEXT, STEP_STEPS, lobbySettingLines, timerSettingLines } from '../lobby';

const base = (): RoomSettings => newLobbyRoom('ABCDE', 'Ann').settings;
const lines = (patch: Partial<RoomSettings>): Record<string, string> =>
  Object.fromEntries(lobbySettingLines({ ...base(), ...patch }).map(l => [l.name, l.value]));

describe('the lobby settings summary', () => {
  it('lists every setting once, in the order of the host\'s controls', () => {
    expect(lobbySettingLines(base()).map(l => l.name)).toEqual(['Players', 'Bot speed', 'Operate timer', 'Round-end timer', 'Time limit for each step', 'If a player drops']);
  });

  it('shows only the chosen value of each setting (the owner\'s mock-up)', () => {
    expect(lobbySettingLines({
      ...base(), playerCount: 4, botSpeed: 'fast', factoryOpTimeoutMs: 120_000, roundEndTimeoutMs: 0, stepTimeoutMs: 150_000, awayPolicy: 'bot', awayGraceMs: 60_000,
    })).toEqual([
      { name: 'Players', value: '4' },
      { name: 'Bot speed', value: 'Fast' },
      { name: 'Operate timer', value: '2 min' },
      // The host's stepper says "No limit" for a timer that is switched off.
      { name: 'Round-end timer', value: 'No limit' },
      { name: 'Time limit for each step', value: '2 min 30 s' },
      { name: 'If a player drops', value: 'A bot takes over after 1 min' },
    ]);
  });

  it('uses the host\'s words for the bot speed and the drop policy', () => {
    expect(lines({ botSpeed: 'instant' })['Bot speed']).toBe(BOT_SPEED_LABEL.instant);
    expect(lines({ botSpeed: 'normal' })['Bot speed']).toBe('Normal');
    expect(lines({ awayPolicy: 'wait', awayGraceMs: 60_000 })['If a player drops']).toBe(AWAY_POLICY_LABEL.wait);
    expect(lines({ awayPolicy: 'wait' })['If a player drops']).toBe('Wait for the player');
    expect(lines({ awayPolicy: 'bot', awayGraceMs: 0 })['If a player drops']).toBe('A bot takes over at once');
    expect(lines({ awayPolicy: 'bot', awayGraceMs: 90_000 })['If a player drops']).toBe('A bot takes over after 1 min 30 s');
  });

  it('reads an older room without a bot speed as the host session does (a pause of 0 was instant)', () => {
    const old = { ...base(), botSpeed: undefined as unknown as RoomSettings['botSpeed'], botDelayMs: 0 };
    expect(lobbySettingLines(old)[1]).toEqual({ name: 'Bot speed', value: 'Instant' });
  });

  it('follows the room: a changed setting changes its line', () => {
    expect(lines({ playerCount: 2 }).Players).toBe('2');
    expect(lines({ playerCount: 3 }).Players).toBe('3');
    expect(lines({ factoryOpTimeoutMs: 8_000 })['Operate timer']).toBe('8 s');
  });

  it('shows "Start with the introduction" only when the host switched it on', () => {
    expect(base().intro).toBe(false);
    expect(lines({ intro: false }).Introduction).toBeUndefined();
    expect(lobbySettingLines({ ...base(), intro: true }).at(-1)).toEqual({ name: 'Introduction', value: 'The game starts with the introduction' });
    expect(INTRO_SETTING_TEXT).toBe('The game starts with the introduction');
    // An older room without the setting reads as off.
    expect(lines({ intro: undefined as unknown as boolean }).Introduction).toBeUndefined();
  });

  it('a saved game\'s timers on their own', () => {
    expect(timerSettingLines({ ...base(), factoryOpTimeoutMs: 0, roundEndTimeoutMs: 40_000, stepTimeoutMs: 0 })).toEqual([
      { name: 'Operate timer', value: 'No limit' },
      { name: 'Round-end timer', value: '40 s' },
      { name: 'Time limit for each step', value: 'No limit' },
    ]);
    // A new room's time limit for each step: 90 seconds; the host's steps go from 40 seconds to 5 minutes, or off.
    expect(timerSettingLines(base())[2]).toEqual({ name: 'Time limit for each step', value: '1 min 30 s' });
    expect(STEP_STEPS).toEqual([0, 40_000, 50_000, 60_000, 75_000, 90_000, 120_000, 150_000, 180_000, 240_000, 300_000]);
  });
});
