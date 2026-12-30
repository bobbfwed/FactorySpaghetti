// The room: one plain-JSON object the host owns and sends, whole, to every client.
// Everything needed to continue a game (engine state, dice stream, seats, settings) is
// inside it, which is what makes host take-over and resume-from-a-save possible.
// Host-private data (tokens, connections, timers) never goes in here.

import type { GameState, PlayerId } from '../engine/state';
import type { CardType, Material, PieceType, PlayerCount } from '../engine/config';
import type { RngState } from '../engine/rng';
import {
  FACTORY_OP_TIMEOUT_MS, ROUND_END_FOLLOW_UP_MS, ROUND_END_TIMEOUT_MS, STEP_TIMEOUT_MS,
} from '../engine/config';
import type { BotSpeed } from './pacing';
import type { CardPlay } from './cardPlays';
import { NEW_GAME_THEME, type ThemeId } from '../themes';
import { DEFAULT_BOT_SPEED } from './pacing';
import { PLAYER_COLOR_IDS, type PlayerColor } from './playerColors';

/** A seat's colour (playerColors.ts holds the colours, their names and shades). */
export type SeatColor = PlayerColor;
export const SEAT_COLORS: readonly SeatColor[] = PLAYER_COLOR_IDS;

export interface Seat {
  index: number;             // equals the engine PlayerId of this seat
  kind: 'human' | 'bot' | 'open';
  name: string;              // '' when open
  color: SeatColor;          // unique per seat
  botId: string | null;      // bots/registry id for a bot seat, or the stand-in bot while autopilot is on (or the level the host chose for an away player's coming stand-in)
  connected: boolean;        // humans only
  ready: boolean;
  awaySince: number | null;  // host clock (ms) when a human dropped during play
  autopilot: boolean;        // a bot is currently playing this human's seat
}

export interface RoomSettings {
  playerCount: PlayerCount;
  factoryOpTimeoutMs: number;   // off-turn operate-or-skip default; <= 0 disables
  roundEndTimeoutMs: number;    // idle round-end turn auto-ends: the time a player starts with (after a move: roundEndAfterMoveMs); <= 0 disables
  // "Time limit for each step" (app 0.2.1): every wait for a person that no limit above covers (the
  // setup claims, the roll, placing a piece, the actions, the meeple). On expiry the host makes the
  // simplest legal move; the seat's next steps in the same turn get the follow-up length (stepFollowUpMs)
  // until it moves itself, except the actions step, which always starts with the full time. <= 0 disables. Missing (a save of app 0.2.0 or older): 0, so such a game
  // goes on as it was (pacing.ts normalizeSettings).
  stepTimeoutMs: number;
  awayPolicy: 'bot' | 'wait';   // what happens to a seat whose player dropped
  awayGraceMs: number;          // how long an away seat waits before a bot plays it
  botDelayMs: number;           // the pause at "fast" bot speed (see pacing.ts)
  botSpeed: BotSpeed;           // how fast bots move: instant, fast, or paced to the animations
  // "Start with the introduction" (lobby only): at Start every person at the table watches the
  // introduction and the game waits until all of them have finished it (Room.introWait). Saves do
  // not carry it (save.ts toSave): a game resumed from a save never waits. Missing: false.
  intro: boolean;
  // "Look of the board" (app 0.2.5): the theme every table in the room draws (src/themes). Display
  // only. The host may change it in the lobby and at any time during a game. Missing (a save of app
  // 0.2.4 or older) or unknown (a newer theme): the 3D-printed look (themes themeOf).
  theme: ThemeId;
}

/** One line of the game log, in rulebook words. `seat` is null for table-wide notes. */
export interface LogEntry {
  seq: number;
  seat: number | null;
  text: string;
}

/** Why an activated building did or did not produce on a roll. */
export type ActivationOutcome =
  | 'awaiting-choice'  // a factory: its owner now chooses to operate or skip
  | 'power'            // a Power Plant produced Power Tokens (amount)
  | 'power-capped'     // a Power Plant's owner already holds the maximum Power Tokens
  | 'output-full'      // a factory's output buffer is still full
  | 'input-missing'    // a factory's input buffer does not hold a complete recipe
  | 'no-power';        // a factory's owner cannot pay the Power Tokens

/** What an accepted move caused on the table, for animation and notices. */
export type TableEvent =
  | { kind: 'roll'; seat: number; dice: number[]; total: number }
  | { kind: 'activated'; seat: number; pieceId: string; building: PieceType; outcome: ActivationOutcome; amount: number }
  | { kind: 'piecePlaced'; seat: number; pieceId: string; building: PieceType }
  // A draw from one of several open stacks (DRAW_PIECE): the top piece of `stack` is now face up
  // for everyone, and it is the piece this player places next.
  | { kind: 'pieceDrawn'; seat: number; stack: 0 | 1 | 2; pieceId: string; building: PieceType }
  | { kind: 'operated'; seat: number; pieceId: string; building: PieceType; product: Material | null; powerChange: number; teleported: boolean }
  | { kind: 'skipped'; seat: number; pieceId: string; building: PieceType }
  | { kind: 'collected'; seat: number; pieceId: string; materials: Material[] }
  | { kind: 'cardBought'; seat: number; card: CardType | null; playedOnDraw: boolean }
  | { kind: 'cardPlayed'; seat: number; card: CardType }
  /** A card discarded from a hand over the limit (#62): it travels face up to the discard pile. */
  | { kind: 'cardDiscarded'; seat: number; card: CardType }
  /**
   * A player's free Leverage card at the end of a round (#63): `got` whether a card was taken;
   * `card` named only when it is played as soon as it is drawn; `ore` taken instead (#68).
   */
  | { kind: 'freeCard'; seat: number; card: CardType | null; playedOnDraw: boolean; got: boolean; ore: number }
  | { kind: 'timeout'; seat: number; what: 'factory-op' | 'round-end' | 'discard' | 'step' }
  | { kind: 'gameOver'; winner: number | null; tied: number[]; reason: 'tesseracts' | 'boardExhausted' | null };

export interface Room {
  v: 2; // the room format (save.ts ROOM_FORMAT): 2 since teleporters sit per input (RULES_CHANGES.md #55)
  code: string;
  phase: 'lobby' | 'playing' | 'finished';
  hold: boolean;                // a resumed game is paused until the host continues
  hostSeat: number;
  seats: Seat[];                // length === settings.playerCount
  waiting: { id: string; name: string }[];   // connected people without a seat (resume lobby)
  settings: RoomSettings;
  game: GameState | null;
  seq: number;                  // +1 per accepted move
  diceRng: RngState;
  recent: { seat: number; id: string }[];    // last RECENT_PER_SEAT accepted client move ids of each seat
  log: LogEntry[];              // capped at 60
  lastEvents: TableEvent[];     // what the last accepted move(s) caused (for animation)
  opDeadline: number | null;        // host clock ms: off-turn operate-or-skip default fires
  roundEndDeadline: number | null;  // host clock ms: idle round-end turn auto-ends (in a round end taken together: the earliest of roundEndDeadlines)
  // A round end taken together (RULES_CHANGES.md #61): each seat's own time limit, indexed by seat
  // (host clock ms; null: no running limit: a bot or autopilot seat, finished, a claim waiting, or
  // the limit switched off). Present only during such a round end; on expiry that seat's round-end
  // steps end (END_ACTIONS for that seat).
  roundEndDeadlines?: Array<number | null>;
  // A hand over the Leverage limit (RULES_CHANGES.md #62): each seat's time to choose the card to
  // discard, indexed by seat (host clock ms; null: none running). Present only while a person must
  // discard; on expiry the host discards a card of theirs drawn at random (discard.ts randomDiscard:
  // a seeded stream of its own, never the dice stream). A timer, like the other deadlines: never in
  // a save, a link or a room another host takes over.
  discardDeadlines?: Array<number | null>;
  // The time limit for each step (settings.stepTimeoutMs): the seat it runs for and when it ends
  // (host clock ms). Present only while it runs: one person at a time, the active player, when no
  // other limit covers what the game waits for. A timer like the others: never in a save, a link or
  // a room another host takes over (that host starts it again).
  stepDeadline?: StepDeadline;
  chat: ChatEntry[];           // the last CHAT_CAP chat messages (see chat.ts); never part of the game
  // The last CARD_PLAYS_CAP Leverage cards played and how each was used (cardPlays.ts), built by the
  // host. Absent in a room from before app 0.1.11 or from a save link: an empty record.
  cardPlays?: CardPlay[];
  // The introduction before the first move (the host's lobby setting "Start with the
  // introduction"): the seat indexes of the people who are still watching it. Present from Start
  // until every one of them has finished or skipped it (the host then removes the field); while it
  // is present the host accepts no move, plays no bot and runs no timer, and every table keeps the
  // opening of the game back. Absent in every other room. See introPending.
  introWait?: number[];
  // A solo game paused by its player ("Pause game" in the game menu, or by itself when the page was
  // hidden): present (true) only while paused. Meanwhile the host accepts no move, plays no bot and
  // runs no time limit; on "Resume" the field goes and every limit starts again with its full time.
  // Only in a solo game (one person, the host, and bots), so no other device ever receives it. Not
  // the same as `hold` (a resumed game waiting in its lobby for "Continue game"). Like a timer it is
  // never in a save, a link or a room another host takes over: a loaded game waits for "Continue game".
  paused?: true;
  // The host generation (app 0.2.3): every take-over by another player adds one; absent is 0. A page
  // that hosted an older generation and joins the newer one is behind whatever its move counter, and
  // re-makes nothing it did alone (clientSession.ts supersededAfter). Kept in a save file (a save link
  // leaves it out: a loaded game is a new session anyway) and handed on at the next take-over.
  gen?: number;
}

/**
 * True while a solo game is paused by its player (Room.paused). Separate from `room.hold` (a
 * resumed game waiting in its lobby for the host's "Continue game") and from the wait for the
 * introduction (introPending): a caller that must stop for every one of them checks all three.
 */
export function isPaused(room: Pick<Room, 'paused'> | null | undefined): boolean {
  return room?.paused === true;
}

/** The room without the solo pause (the room itself when it is not paused). */
export function withoutPause<R extends Pick<Room, 'paused'>>(room: R): R {
  if (room.paused === undefined) return room;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
  const { paused: _p, ...rest } = room;
  return rest as R;
}

/** The running time limit for each step (Room.stepDeadline): whose it is and when it ends. */
export interface StepDeadline {
  seat: number;
  at: number; // host clock ms
}

/** The deadline of `seat`'s time limit for this step, or null when none runs for that seat. */
export function stepDeadlineOf(room: Pick<Room, 'stepDeadline'> | null | undefined, seat: number | null): number | null {
  const d = room?.stepDeadline;
  return d && seat !== null && d.seat === seat ? d.at : null;
}

/** `room` with the time limit for each step of `from` (none when `from` has none). */
export function withStepDeadlineOf<R extends Pick<Room, 'stepDeadline'>>(room: R, from: Pick<Room, 'stepDeadline'>): R {
  if (from.stepDeadline) return { ...room, stepDeadline: from.stepDeadline };
  if (room.stepDeadline === undefined) return room;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
  const { stepDeadline: _d, ...rest } = room;
  return rest as R;
}

/** True while the game is held back for the introduction (Room.introWait is present). */
export function introPending(room: Pick<Room, 'introWait'> | null | undefined): boolean {
  return room?.introWait !== undefined;
}

/** The seats still watching the introduction, in seat order (empty when the room is not held). */
export function introWaitingSeats(room: Pick<Room, 'introWait'> | null | undefined): number[] {
  return room?.introWait ? [...room.introWait] : [];
}

/** The room without the introduction wait (the room itself when it has none). */
export function withoutIntroWait<R extends Pick<Room, 'introWait'>>(room: R): R {
  if (room.introWait === undefined) return room;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
  const { introWait: _w, ...rest } = room;
  return rest as R;
}

/**
 * One chat message, to everyone in the room. Chat is not a game move: adding one never changes
 * seq, the game, the log or the journal. The host fills in everything but the text from the
 * connection that sent it.
 */
export interface ChatEntry {
  id: number;           // 1, 2, 3 ... within the room; next id = last entry's id + 1 (1 when empty)
  seat: number | null;  // seat index of the sender when sent; null for a visitor without a seat
  name: string;         // sender's name when sent
  text: string;         // cleaned text (chat.ts cleanChatText), 1..CHAT_TEXT_MAX characters
  at: number;           // host clock, ms since epoch
}

/** Chat messages kept in the room (and in device saves and save files; links carry fewer, save.ts). */
export const CHAT_CAP = 100;
/** Longest chat message, in characters (code points, counted with Array.from). */
export const CHAT_TEXT_MAX = 200;

export const LOG_CAP = 60;
/** Accepted client move ids remembered per seat, so a re-sent move is never applied twice. */
export const RECENT_PER_SEAT = 4;
/** Longest player name (after trimming). */
export const NAME_MAX = 20;
export const DEFAULT_PLAYER_COUNT = 4;
/**
 * The bot that stands in for an away human or one removed by the host (a bots/registry id). The
 * Medium Bot since 2026-11-28 (the Hard Bot, 'greedy', before); change it here only.
 */
export const STAND_IN_BOT = 'medium';

/**
 * Why a bot plays a seat, for the host's choice of its level: 'bot' (a bot seat), 'stand-in' (a
 * player's seat on autopilot: away past the grace period, or removed by the host), 'away' (a
 * player who left during a game, whose seat a bot will play when the countdown ends). Null for a
 * seat no bot plays or will play (a present player, an open seat, an away player under the
 * "wait" rule).
 */
export type BotRole = 'bot' | 'stand-in' | 'away';

export function botRoleOf(room: Room, seat: Seat | undefined): BotRole | null {
  if (!seat) return null;
  if (seat.kind === 'bot') return 'bot';
  if (seat.kind !== 'human') return null;
  if (seat.autopilot) return 'stand-in';
  if (!seat.connected && room.phase === 'playing' && room.settings.awayPolicy === 'bot') return 'away';
  return null;
}

/**
 * The id of the bot that plays (or, for an away player, will play) a seat: its own botId, else
 * the stand-in. A player's chosen level lasts while the bot plays their seat; when they come back
 * it is cleared, so the next time they leave the stand-in starts at STAND_IN_BOT again.
 */
export function seatBotId(seat: Seat): string {
  return seat.botId ?? STAND_IN_BOT;
}

/**
 * The ranges of the three time limits (ms), as the lobby offers them (app/lobby.ts OPERATE_STEPS,
 * ROUND_END_STEPS, STEP_STEPS): the host clamps every setting to them, also one read from a save
 * (pacing.ts normalizeSettings), so a damaged or made-up save cannot ask for a timer the browser
 * would run at once (more than 2^31 - 1 ms).
 */
export const TIMER_RANGES = {
  factoryOpTimeoutMs: [0, 120_000],
  roundEndTimeoutMs: [0, 600_000],
  stepTimeoutMs: [0, 300_000],
} as const;

/** A time limit within its range; anything that is not a finite number is 0 (off). */
export function clampTimer(key: keyof typeof TIMER_RANGES, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  const [lo, hi] = TIMER_RANGES[key];
  return Math.min(hi, Math.max(lo, v));
}

export function defaultSettings(): RoomSettings {
  return {
    playerCount: DEFAULT_PLAYER_COUNT,
    factoryOpTimeoutMs: FACTORY_OP_TIMEOUT_MS,
    roundEndTimeoutMs: ROUND_END_TIMEOUT_MS,
    awayPolicy: 'bot',
    awayGraceMs: 90_000,
    botDelayMs: 300,
    botSpeed: DEFAULT_BOT_SPEED,
    intro: false,
    // Last, in this order: a save link writes them after the bot speed (linkCodec.ts revisions 7
    // and 8), and a save must read back with its keys in the same order.
    stepTimeoutMs: STEP_TIMEOUT_MS,
    theme: NEW_GAME_THEME,
  };
}

/**
 * The least time a player has after a move in their round-end steps, for a setting of `firstMs` (the
 * time they start with): ROUND_END_FOLLOW_UP_MS, but never longer than `firstMs` (a host who sets
 * 15 s gets 15 s). 0 while the timer is off (`firstMs` <= 0).
 */
export function roundEndFollowUpMs(firstMs: number): number {
  if (firstMs <= 0) return 0;
  return Math.min(firstMs, ROUND_END_FOLLOW_UP_MS);
}

/**
 * The round-end countdown after a move made with `leftMs` on the clock: a move never takes time away
 * (the owner, 2026-12-30: with 3 minutes set, a claim used to leave 20 seconds), and there are always
 * at least roundEndFollowUpMs.
 */
export function roundEndAfterMoveMs(firstMs: number, leftMs: number): number {
  return Math.max(roundEndFollowUpMs(firstMs), firstMs > 0 ? leftMs : 0);
}

/**
 * The time limit for a step after a step of the same seat ran out in this turn, for a setting of
 * `stepMs`: the same follow-up length as the round end (ROUND_END_FOLLOW_UP_MS), never longer than
 * the setting. Not for the actions step, which always starts with the full time (hostSession.ts
 * updateStepTimer). 0 while the limit is off.
 */
export function stepFollowUpMs(stepMs: number): number {
  return roundEndFollowUpMs(stepMs);
}

export function openSeat(index: number, color: SeatColor): Seat {
  return {
    index, kind: 'open', name: '', color, botId: null,
    connected: false, ready: false, awaySince: null, autopilot: false,
  };
}

/** A fresh lobby: seat 0 belongs to the host (not yet connected), the rest are open. */
export function newLobbyRoom(code: string, hostName: string, settings: RoomSettings = defaultSettings()): Room {
  const seats: Seat[] = [];
  for (let i = 0; i < settings.playerCount; i++) seats.push(openSeat(i, SEAT_COLORS[i]!));
  seats[0] = { ...seats[0]!, kind: 'human', name: hostName };
  return {
    v: 2,
    code,
    phase: 'lobby',
    hold: false,
    hostSeat: 0,
    seats,
    waiting: [],
    settings,
    game: null,
    seq: 0,
    diceRng: 0,
    recent: [],
    log: [],
    lastEvents: [],
    opDeadline: null,
    roundEndDeadline: null,
    chat: [],
  };
}

/** The seat whose turn it is, or null outside play. */
export function activeSeat(game: GameState | null): PlayerId | null {
  if (!game) return null;
  return game.turnOrder[game.activePlayerIndex] ?? null;
}

/** A human seat that a person (not a bot) is currently responsible for. */
export function isHumanControlled(seat: Seat | undefined): boolean {
  return !!seat && seat.kind === 'human' && !seat.autopilot;
}

/** A seat the host plays with a bot: a bot seat, or a human seat on autopilot. */
export function isBotControlled(seat: Seat | undefined): boolean {
  return !!seat && (seat.kind === 'bot' || (seat.kind === 'human' && seat.autopilot));
}

export function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** A name without control characters or repeated spaces, trimmed. May be empty or too long. */
export function cleanName(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim() : '';
}

/** A usable name from trusted input (the host's own options): cleaned, clipped, never empty. */
export function clipName(raw: unknown, fallback = 'Host'): string {
  return cleanName(raw).slice(0, NAME_MAX).trim() || fallback;
}

/** Record an accepted client move id, keeping only the last few ids of that seat. */
export function recordRecent(recent: readonly { seat: number; id: string }[], seat: number, id: string): { seat: number; id: string }[] {
  const next = [...recent, { seat, id }];
  let drop = next.filter(r => r.seat === seat).length - RECENT_PER_SEAT;
  return next.filter(r => {
    if (r.seat !== seat || drop <= 0) return true;
    drop--;
    return false;
  });
}

/**
 * The longest log line kept. A save whose log has a longer line is refused when it is loaded
 * (save.ts), so every line is clipped to it as it is added.
 */
export const LOG_TEXT_MAX = 200;

export function appendLog(log: readonly LogEntry[], entries: readonly LogEntry[]): LogEntry[] {
  const clipped = entries.map(e => (e.text.length > LOG_TEXT_MAX ? { ...e, text: `${e.text.slice(0, LOG_TEXT_MAX - 1)}…` } : e));
  const next = [...log, ...clipped];
  return next.length > LOG_CAP ? next.slice(next.length - LOG_CAP) : next;
}
