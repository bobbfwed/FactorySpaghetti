// What the lobby says about a room: whether the host could start now and, if not, what is
// still needed, in plain words. Mirrors the host session's own start checks.

import type { BotType } from '../bots/registry';
import { BOT_TYPES, DEFAULT_BOT_ID, botById } from '../bots/registry';
import type { BotSpeed } from '../session/pacing';
import { botSpeedOf } from '../session/pacing';
import type { Room, RoomSettings, Seat, SeatColor } from '../session/room';
import { SEAT_COLORS } from '../session/room';

export interface LobbyInfo {
  isHost: boolean;
  /** A resumed game waiting for the host to continue it. */
  resuming: boolean;
  /** True when the host's Start (or Continue) would be accepted now. */
  canStart: boolean;
  /** The one line under the seats: what is still needed, or that everyone is ready. */
  needs: string;
  readyCount: number;
  humanCount: number;
}

export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function lobbyInfo(room: Room, mySeat: number | null): LobbyInfo {
  const isHost = mySeat !== null && mySeat === room.hostSeat;
  const humans = room.seats.filter(s => s.kind === 'human');
  const readyCount = room.seats.filter(s => s.kind === 'bot' || (s.kind === 'human' && s.ready)).length;
  const base = { isHost, readyCount, humanCount: humans.length };

  if (room.phase !== 'lobby') {
    const missing = humans.filter(s => !s.connected).map(s => s.name);
    const waiting = room.waiting.length;
    let needs: string;
    if (missing.length === 0) needs = isHost ? 'Everyone is back. Continue when you are ready.' : 'Everyone is back. Waiting for the host to continue the game.';
    else {
      const who = `${listNames(missing)} ${missing.length === 1 ? 'is' : 'are'} not back yet`;
      needs = isHost
        ? `${who}. ${waiting > 0 ? 'Assign someone who is waiting, ' : 'Wait, '}give the seat to a bot, or continue anyway (a bot plays an empty seat after the grace time).`
        : `${who}. Waiting for the host to continue the game.`;
    }
    return { ...base, resuming: true, canStart: isHost && room.hold, needs };
  }

  const open = room.seats.filter(s => s.kind === 'open').length;
  const away = humans.filter(s => !s.connected).map(s => s.name);
  // A host playing alone with bots can always start: there is nobody else to agree.
  const alone = humans.length === 1 && humans[0]!.index === room.hostSeat;
  const notReady = alone ? [] : humans.filter(s => s.connected && !s.ready).map(s => s.name);
  const parts: string[] = [];
  if (open > 0) parts.push(open === 1 ? '1 seat open — add a bot or wait for a player' : `${open} seats open — add bots or wait for players`);
  if (away.length > 0) parts.push(`${listNames(away)} ${away.length === 1 ? 'is' : 'are'} not connected`);
  if (notReady.length > 0) {
    const me = mySeat !== null ? room.seats[mySeat] : undefined;
    const names = notReady.map(n => (me && me.name === n ? 'you' : n));
    parts.push(`waiting for ${listNames(names)} to be ready`);
  }
  const canStart = isHost && parts.length === 0;
  let needs: string;
  if (parts.length > 0) needs = capitalise(parts.join('; ')) + '.';
  else needs = isHost ? 'Everyone is ready. Start when you like.' : 'Everyone is ready. Waiting for the host to start.';
  return { ...base, resuming: false, canStart, needs };
}

/** The host's button that removes a player from a game: a bot plays the seat until they rejoin. */
export const REMOVE_PLAYER_LABEL = 'Remove player';

/** The question asked before a player is removed from a game. */
export function removePlayerQuestion(name: string): string {
  return `Remove ${name}? A bot will play their seat. They can rejoin later with the room code.`;
}

/**
 * Whether this device (the host's) may remove the player in `seat` from the game in progress
 * (also while a resumed game is on hold). Never the host's own seat, a bot or an open seat; and
 * not an away seat a bot already plays, where there is nothing left to skip. The lobby has its
 * own "Remove" (the seat opens there).
 */
export function canRemovePlayer(room: Room, mySeat: number | null, seat: number): boolean {
  if (mySeat === null || mySeat !== room.hostSeat || room.phase !== 'playing') return false;
  const s = room.seats[seat];
  if (!s || s.kind !== 'human' || s.index === room.hostSeat) return false;
  return s.connected || !s.autopilot;
}

/**
 * The player is away and no bot plays their seat yet (on the countdown, or the game waits for
 * them): the host's "Remove player" stands right on their seat, so the wait can be skipped.
 */
export function removeOnSeat(room: Room, mySeat: number | null, seat: number): boolean {
  return canRemovePlayer(room, mySeat, seat) && !room.seats[seat]!.connected;
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** The kind of bot a new bot seat gets: the Medium Bot (bots/registry.ts). */
export { DEFAULT_BOT_ID };

/** The kind of bot playing a seat, as the host runs it (an unknown id plays as the default). */
export function botKindOf(seat: Seat): BotType {
  return botById(seat.botId ?? DEFAULT_BOT_ID);
}

/**
 * The levels the host may choose for a bot seat (Easy, Medium, Hard), marking the current one.
 * A seat of an older room or save that names a bot the lobby no longer offers (a play style,
 * Random Bot) keeps that bot: it is listed last, as the current choice, until the host picks a level.
 */
export function botChoices(seat: Seat): { id: string; label: string; description: string; current: boolean }[] {
  const cur = botKindOf(seat);
  const list = BOT_TYPES.map(b => ({ id: b.id, label: b.label, description: b.description ?? '', current: b.id === cur.id }));
  if (!list.some(c => c.current)) list.push({ id: cur.id, label: cur.label, description: 'An older kind of bot, kept for this game', current: true });
  return list;
}

/** Colours this seat may switch to: free, or held only by an open or bot seat (they swap). */
export function colorChoices(room: Room, seat: number): { color: SeatColor; free: boolean; mine: boolean }[] {
  return SEAT_COLORS.map(color => {
    const holder: Seat | undefined = room.seats.find(s => s.color === color);
    const mine = holder?.index === seat;
    return { color, mine, free: mine || !holder || holder.kind !== 'human' };
  });
}

// Timer steps for the lobby steppers, in milliseconds (within the host session's clamped ranges).
// Each list holds its default (FACTORY_OP_TIMEOUT_MS 16 s, ROUND_END_TIMEOUT_MS 40 s, STEP_TIMEOUT_MS 90 s).
export const OPERATE_STEPS = [0, 4_000, 6_000, 8_000, 10_000, 12_000, 16_000, 20_000, 30_000, 45_000, 60_000, 90_000, 120_000];
export const ROUND_END_STEPS = [0, 10_000, 15_000, 20_000, 30_000, 40_000, 60_000, 90_000, 120_000, 180_000, 300_000, 600_000];
// The time limit for each step: off, or 40 seconds to 5 minutes (the owner's choice: never below 40 s).
export const STEP_STEPS = [0, 40_000, 50_000, 60_000, 75_000, 90_000, 120_000, 150_000, 180_000, 240_000, 300_000];
export const GRACE_STEPS = [0, 15_000, 30_000, 60_000, 90_000, 120_000, 180_000, 300_000, 600_000];

/** The next value up or down a list of steps from `current` (which need not be on the list). */
export function stepValue(steps: readonly number[], current: number, dir: 1 | -1): number {
  if (dir > 0) return steps.find(v => v > current) ?? steps[steps.length - 1]!;
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i]! < current) return steps[i]!;
  return steps[0]!;
}

/** "8 s", "2 min", "Off". */
export function durationWords(ms: number): string {
  if (ms <= 0) return 'Off';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  if (s % 60 === 0) return `${s / 60} min`;
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}

/** A timer's value as the lobby shows it: "No limit" for a timer that is switched off (0). */
export const timerWords = (ms: number): string => (ms <= 0 ? 'No limit' : durationWords(ms));
/** When the stand-in bot comes: "At once" (0) or "After 90 s". */
export const graceWords = (ms: number): string => (ms <= 0 ? 'At once' : `After ${durationWords(ms)}`);

/** The words for each bot speed (the host's buttons and everyone's summary). */
export const BOT_SPEED_LABEL: Record<BotSpeed, string> = { instant: 'Instant', fast: 'Fast', normal: 'Normal' };
/** The words for what happens when a player drops (the host's buttons). */
export const AWAY_POLICY_LABEL: Record<RoomSettings['awayPolicy'], string> = { bot: 'A bot takes over', wait: 'Wait for the player' };

/** One line of the settings as a player who cannot change them sees it: a name and the chosen value. */
export interface SettingLine { readonly name: string; readonly value: string }

/** The name of the host's time limit for each step (the lobby's stepper and everyone's summary). */
export const STEP_TIMER_NAME = 'Time limit for each step';

/** The operate timer, the round-end timer and the time limit for each step, named and worded as the host's steppers show them. */
export function timerSettingLines(st: RoomSettings): SettingLine[] {
  return [
    { name: 'Operate timer', value: timerWords(st.factoryOpTimeoutMs) },
    { name: 'Round-end timer', value: timerWords(st.roundEndTimeoutMs) },
    { name: STEP_TIMER_NAME, value: timerWords(st.stepTimeoutMs) },
  ];
}

/**
 * The room's settings as plain "name: value" lines, for everyone in the lobby but the host: only
 * the chosen value of each setting, in the host's own words. The drop policy and its grace time
 * read as one line ("A bot takes over after 1 min", "A bot takes over at once", "Wait for the player").
 */
export function lobbySettingLines(st: RoomSettings): SettingLine[] {
  const away = st.awayPolicy === 'bot'
    ? `${AWAY_POLICY_LABEL.bot} ${graceWords(st.awayGraceMs).toLowerCase()}`
    : AWAY_POLICY_LABEL.wait;
  return [
    { name: 'Players', value: String(st.playerCount) },
    { name: 'Bot speed', value: BOT_SPEED_LABEL[botSpeedOf(st)] },
    ...timerSettingLines(st),
    { name: 'If a player drops', value: away },
    // Shown only when the host switched it on.
    ...(st.intro === true ? [{ name: 'Introduction', value: INTRO_SETTING_TEXT }] : []),
  ];
}

/** The guests' line for the host's "Start with the introduction" setting, when it is on. */
export const INTRO_SETTING_TEXT = 'The game starts with the introduction';
