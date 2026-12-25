// How fast bots move ("Bot speed"), so a person can follow each move on the table. Applies to
// bot seats, to the stand-in bot of an away player (both paced by the host), and to a player's
// own autoplay (paced by their client). Pacing is the host's clock only; the engine has none.
//
//   instant  no pause; the host plays bot moves in runs (tests and the simulator use this)
//   fast     a fixed short pause: settings.botDelayMs (300 ms by default)
//   normal   long enough for the previous move's animation at Normal animation speed

import type { RoomSettings, TableEvent } from './room';
import { clampTimer } from './room';
import { themeOf } from '../themes';

export type BotSpeed = 'instant' | 'fast' | 'normal';
export const BOT_SPEEDS: readonly BotSpeed[] = ['instant', 'fast', 'normal'];
export const DEFAULT_BOT_SPEED: BotSpeed = 'normal';
/** The "fast" pause when settings.botDelayMs is not positive. */
export const FAST_DELAY_MS = 300;

/** Pauses at Normal speed (ms). */
export const NORMAL_PAUSE = {
  /** After a roll that activated buildings: production, operate prompts, materials moving. */
  rollActive: 2000,
  /** After a roll that activated nothing. */
  rollQuiet: 1200,
  /** After any other move. */
  other: 800,
  /** A bot answering an operate-or-skip choice on someone else's turn. */
  offTurn: 500,
} as const;

/** The room's bot speed. A missing or unknown value (an older save) is the default, or Instant when its pause was 0. */
export function botSpeedOf(settings: { botSpeed?: unknown; botDelayMs?: unknown }): BotSpeed {
  const v = settings.botSpeed;
  if (BOT_SPEEDS.includes(v as BotSpeed)) return v as BotSpeed;
  // Rooms from before the setting: a pause of 0 meant instant bots.
  return typeof settings.botDelayMs === 'number' && settings.botDelayMs <= 0 ? 'instant' : DEFAULT_BOT_SPEED;
}

export type LastMove = 'roll-active' | 'roll-quiet' | 'other';

/** What the last move (or run of moves) was, from the room's lastEvents. */
export function lastMoveOf(events: readonly TableEvent[]): LastMove {
  if (!events.some(e => e.kind === 'roll')) return 'other';
  return events.some(e => e.kind === 'activated') ? 'roll-active' : 'roll-quiet';
}

/**
 * How long the roll in `events` (the room's lastEvents) takes to show on a player's table at Normal
 * animation speed; 0 without a roll. The host adds it to the time limit of the actions step.
 */
export function rollShowMs(events: readonly TableEvent[]): number {
  const last = lastMoveOf(events);
  return last === 'roll-active' ? NORMAL_PAUSE.rollActive : last === 'roll-quiet' ? NORMAL_PAUSE.rollQuiet : 0;
}

/** The pause before a bot's next move. 0 means instant (the host may play several at once). */
export function botPauseMs(settings: Pick<RoomSettings, 'botDelayMs'> & { botSpeed?: unknown }, last: LastMove, offTurnAnswer: boolean): number {
  switch (botSpeedOf(settings)) {
    case 'instant': return 0;
    case 'fast': return settings.botDelayMs > 0 ? settings.botDelayMs : FAST_DELAY_MS;
    case 'normal':
      if (offTurnAnswer) return NORMAL_PAUSE.offTurn;
      return last === 'roll-active' ? NORMAL_PAUSE.rollActive : last === 'roll-quiet' ? NORMAL_PAUSE.rollQuiet : NORMAL_PAUSE.other;
  }
}

/**
 * Settings from a save or another host, with the bot speed filled in, "Start with the
 * introduction" a boolean (missing or not a boolean, as in every save: false) and the time limit
 * for each step a number (missing, as in a save of app 0.2.0 or older: 0, off, so the game goes on
 * as it was). The three time limits are clamped to the ranges the lobby offers (room.ts
 * TIMER_RANGES; a legitimate save is always inside them). The look of the board (missing in a save
 * of app 0.2.4 or older, or a theme this version does not know) is the 3D-printed one.
 */
export function normalizeSettings<T extends RoomSettings>(s: T): T {
  return {
    ...s, botSpeed: botSpeedOf(s), intro: (s as { intro?: unknown }).intro === true,
    factoryOpTimeoutMs: clampTimer('factoryOpTimeoutMs', s.factoryOpTimeoutMs),
    roundEndTimeoutMs: clampTimer('roundEndTimeoutMs', s.roundEndTimeoutMs),
    stepTimeoutMs: clampTimer('stepTimeoutMs', (s as { stepTimeoutMs?: unknown }).stepTimeoutMs),
    theme: themeOf((s as { theme?: unknown }).theme),
  };
}
