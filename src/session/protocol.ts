// Messages between a client session and the host session. Plain JSON over a Conn.
// The host sends the whole room after every change; clients send intents.

import type { Action } from '../engine/actions';
import { MAX_PLAYERS } from '../engine/config';
import type { Room, RoomSettings, SeatColor } from './room';
import { SEAT_COLORS } from './room';
import type { ReplayStart } from './journal';
import { parseMoves, parseStart } from './journal';
import type { Preview } from './preview';
import { jsonSize, normalizePreview, previewMaxBytes } from './preview';
import { CHAT_RAW_MAX } from './chat';

// The move journal (N11) only added optional fields and one request/answer pair, which older
// builds ignore or refuse with BAD_MESSAGE, so the protocol version did not change.
// 2: teleporters sit per input (RULES_CHANGES.md #55). The room the host sends has a new shape
// (room format 2: `teleporters` per slot) that a build from before cannot read or run, so a
// client or host of the other version is turned away at `hello` instead of joining (or, after a
// host hand-over, hosting) a game it would misread.
// 3: chat (the `chat` message, the room's `chat` list). An older host would refuse every chat
// message with BAD_MESSAGE, so the versions are kept apart at `hello` (the player is told to
// reload the page to update). Not stored in saves.
// 4: the introduction before the first move (the `introDone` and `introSkipAll` messages, the
// room's `introWait` and the setting `intro`). An older client would never say it finished the
// introduction, and an older host would refuse both messages, so the versions are kept apart at
// `hello`, as for chat. Not stored in saves.
// 5: games of up to 6 players (RULES_CHANGES.md #64): rooms of 5 and 6 seats, player ids 4 and 5,
// the colours purple and teal. An older build refuses such a room as damaged, so the versions are
// kept apart at `hello`.
// 6: Ore instead of the free Leverage card (RULES_CHANGES.md #68, app 0.2.0 deployed again). A
// client lists its own legal moves from its own config, so a build without the choice would never
// offer it and a build with it would send a Done its host refuses; a host without it would also
// hand out cards where the room's other devices expect Ore. The two must not play in one room, so
// the versions are kept apart at `hello`.
// 7: the time limit for each step (the setting `stepTimeoutMs`, the room's `stepDeadline`, app
// 0.2.1). An older client would show no countdown while the host times its steps, and would drop
// the host's new time-out event; an older host taking over would stop timing the steps the room's
// setting promises. So the versions are kept apart at `hello`, as for chat. Not stored in saves (the
// setting is; an older save loads with the limit off).
// 8: the app version in `hello` and the host's answers (a page of another release is told both
// versions and does not play; the host hears who must refresh), the page id and "play here" in
// `hello` (a page told it was replaced never takes its seat back by itself), the refusal
// 'host-device', the `hostAway` notice (the host's page is hidden) and the lobby's hold on a seat
// whose link closed. An older build is refused at `hello` with 'version', which it already explains.
// Not stored in saves.
// Still 8 with the setting `theme` (the look of the board, app 0.2.5): `hello` already keeps other
// releases apart, and a build that does not know the setting draws the printed pieces.
export const PROTOCOL = 8;

/** Error codes the host uses for refusals it makes itself (the engine adds its own codes). */
export type SessionErrorCode =
  | 'BAD_MESSAGE'     // not a message this protocol knows
  | 'HELLO_FIRST'     // a message arrived before `hello`
  | 'NOT_HOST'        // a host-only command from someone else
  | 'NOT_IN_LOBBY'    // a lobby command after the game started
  | 'NOT_PLAYING'     // a move or play command outside a game in progress
  | 'ON_HOLD'         // a resumed game waits for the host to continue
  | 'INTRO_PENDING'   // the game waits until everyone has finished the introduction (Room.introWait)
  | 'PAUSED'          // a solo game is paused by its player (Room.paused, only ever on the host's own device)
  | 'HOST_OFFLINE'    // the host's own move while it is isolated without a lease (wakeHold.ts)
  | 'NO_SEAT'         // the sender has no seat (a waiting visitor)
  | 'NOT_YOUR_TURN'   // a move from a seat that may not act now
  | 'BAD_SETTINGS'
  | 'BAD_SEAT'        // that seat cannot be changed that way
  | 'BAD_BOT'         // not one of the bot levels the lobby offers
  | 'SEAT_OCCUPIED'   // the change would remove or replace a seated human
  | 'COLOR_TAKEN'
  | 'SEATS_OPEN'      // start refused: a seat is still open
  | 'NOT_READY'       // start refused: a connected human is not ready
  | 'NOT_WAITING'     // assign refused: no such waiting visitor
  | 'SEATS_ABSENT'    // start refused: a player's seat has nobody connected
  | 'SEAT_REQUIRED'   // a resumed host could not be matched to a seat
  | 'STALE'           // a re-sent move arrived after the game moved on; it was not applied
  | 'CHAT_TOO_FAST'   // more than CHAT_RATE_COUNT chat messages in CHAT_RATE_WINDOW_MS from one connection
  | 'INTERNAL'        // the host hit an unexpected error; nothing changed
  | 'BAD_ACTION'      // the move could not be read
  | 'NOT_LISTED'      // the engine would take the move, but it is not one the move list offers now
  | 'BUSY'            // client side: a move is already waiting for the host
  | 'CLOSED';         // client side: the room closed

export interface WireError { code: string; message: string }

// ── Client → host ─────────────────────────────────────────────────────────────
// Commands carry an optional `id`; a refusal echoes it in `nope`, and the room sent
// back to the sender after an accepted command carries it as `re`.

export type ClientMsg =
  // `seat`: on a reconnect, the seat this client held (a hint; the host checks the name).
  // `app`: this page's app version (a page without one is refused). `page`: an id of this page,
  // new on every page load. `here`: the player chose "play here" on a page told it was replaced.
  | { t: 'hello'; v: number; name: string; token: string; seat?: number; app?: string; page?: string; here?: boolean }
  // `seq`: room.seq when the move was first sent. `resend`: sent again after a reconnect;
  // the host refuses it (STALE) if it was not applied and the game has moved on since.
  | { t: 'act'; id: string; action: Action; seq?: number; resend?: boolean }
  | { t: 'ready'; ready: boolean; id?: string }
  | { t: 'color'; color: SeatColor; id?: string }
  | { t: 'sync'; id?: string }
  // Leaving on purpose (protocol 8): sent just before the link closes, so a lobby seat opens at once
  // instead of being held for the device's return (LOBBY_HOLD_MS). Never answered.
  | { t: 'bye'; id?: string }
  // Ask for the moves this client's journal is missing. `have`: the move number its journal of
  // the game with this `seed` reaches, or null when it has none. Answered with `journal`.
  | { t: 'journal'; seed: number; have: number | null; id?: string }
  // What the active player is considering (null: nothing any more), for move number `seq`. Not a
  // command: the host never answers it, it only passes it on (see preview.ts). An older host
  // refuses it with BAD_MESSAGE, echoing `id`, so the sender knows to stop sending them.
  | { t: 'peek'; seq: number; p: Preview | null; id?: string }
  // A chat message to everyone in the room (chat.ts). The host cleans the text and adds who sent
  // it from the connection; an empty text after cleaning is ignored without an answer.
  | { t: 'chat'; text: string; id?: string }
  // This player has finished (or skipped) the introduction before the first move: their seat
  // leaves room.introWait. Not a move. Ignored when the room is not held or the seat is not waiting.
  | { t: 'introDone'; id?: string }
  // host only
  // Start the game now for everyone still watching the introduction (room.introWait is cleared).
  | { t: 'introSkipAll'; id?: string }
  | { t: 'cfg'; settings: Partial<RoomSettings>; id?: string }
  | { t: 'setSeat'; index: number; kind: 'bot' | 'open'; botId?: string; id?: string }
  | { t: 'start'; id?: string }
  | { t: 'resume'; id?: string }
  | { t: 'assign'; waitingId: string; seat: number; id?: string }
  | { t: 'autopilot'; seat: number; on: boolean; id?: string }
  // The level (a BOT_TYPES id) of the bot playing `seat`: a bot seat, or a player's seat a bot
  // plays (or will play when the away countdown ends). At any time: lobby, game, game on hold.
  | { t: 'botLevel'; seat: number; botId: string; id?: string }
  | { t: 'kick'; seat: number; id?: string };

// ── Host → client ─────────────────────────────────────────────────────────────

// 'host-device': the page is on the host's own device (another tab of it), which already plays.
// 'name-taken': the same person (by name) joined from another device and has the seat now.
export type ClosedWhy = 'full' | 'version' | 'kicked' | 'ended' | 'replaced' | 'invalid' | 'host-device' | 'name-taken';
export const CLOSED_WHY: readonly ClosedWhy[] = ['full', 'version', 'kicked', 'ended', 'replaced', 'invalid', 'host-device', 'name-taken'];

/** Moves applied since the previous broadcast: list[i] is move number from + i + 1. */
export interface MovesBlock { from: number; list: Action[] }

export type HostMsg =
  // `app`: the host's app version (protocol 8 on).
  // `hostHidden`: the host's page is hidden now (see `hostAway`).
  // `newSeat`: the page was seated as a newcomer in a lobby seat that was open (its own was not kept).
  | { t: 'welcome'; v: number; seat: number | null; room: Room; now: number; moves?: MovesBlock; app?: string; hostHidden?: boolean; newSeat?: boolean; clockStopped?: true }
  // `clockStopped` (also on `welcome`): the host's clock stands still (wakeHold.ts): countdowns too.
  | { t: 'room'; room: Room; now: number; re?: string; moves?: MovesBlock; clockStopped?: true }
  | { t: 'nope'; id: string | null; error: WireError }
  // `app`: with 'version', the host's app version.
  | { t: 'closed'; why: ClosedWhy; app?: string }
  // The host's page was hidden (true: a phone locked or switched apps) or shown again (false).
  // Players who lose the host after "hidden" wait longer before anyone takes over (onlineRoom.ts).
  | { t: 'hostAway'; hidden: boolean }
  // The answer to `journal`. With `start`: the host's whole journal (the client's could not be
  // continued). Without: the moves after move number `from`. With neither: the host has none.
  | { t: 'journal'; re?: string; from?: number; moves?: Action[]; start?: ReplayStart }
  // A preview from the player in `seat`, for move number `seq` (older clients ignore this).
  | { t: 'peek'; seat: number; seq: number; p: Preview | null };

// ── Parsing (messages arrive from other browsers, so check their shape) ────────

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}
const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);
const optId = (x: unknown): boolean => x === undefined || typeof x === 'string';

/** Returns the message if it has a known shape, else null. Action legality is the engine's job. */
export function parseClientMsg(raw: unknown): ClientMsg | null {
  if (!isObj(raw) || typeof raw.t !== 'string' || !optId(raw.id)) return null;
  switch (raw.t) {
    case 'hello':
      return isInt(raw.v) && typeof raw.name === 'string' && typeof raw.token === 'string'
        && (raw.seat === undefined || isInt(raw.seat))
        && (raw.app === undefined || (typeof raw.app === 'string' && raw.app.length <= 64))
        && (raw.page === undefined || (typeof raw.page === 'string' && raw.page.length <= 64))
        && (raw.here === undefined || typeof raw.here === 'boolean')
        ? (raw as ClientMsg) : null;
    case 'act':
      return typeof raw.id === 'string' && raw.id.length > 0 && raw.id.length <= 64
        && isObj(raw.action) && typeof raw.action.type === 'string'
        && (raw.seq === undefined || isInt(raw.seq)) && (raw.resend === undefined || typeof raw.resend === 'boolean')
        ? (raw as ClientMsg) : null;
    case 'ready':
      return typeof raw.ready === 'boolean' ? (raw as ClientMsg) : null;
    case 'color':
      return SEAT_COLORS.includes(raw.color as SeatColor) ? (raw as ClientMsg) : null;
    case 'sync': case 'start': case 'resume': case 'introDone': case 'introSkipAll': case 'bye':
      return raw as ClientMsg;
    case 'journal':
      return isInt(raw.seed) && (raw.have === null || isInt(raw.have)) ? (raw as ClientMsg) : null;
    case 'peek': {
      if (jsonSize(raw) > previewMaxBytes(raw) || !isInt(raw.seq)) return null;
      const p = raw.p === null ? null : normalizePreview(raw.p);
      if (raw.p !== null && !p) return null;
      return { t: 'peek', seq: raw.seq, p, ...(typeof raw.id === 'string' ? { id: raw.id } : {}) };
    }
    case 'chat':
      return typeof raw.text === 'string' && raw.text.length <= CHAT_RAW_MAX ? (raw as ClientMsg) : null;
    case 'cfg':
      return isObj(raw.settings) ? (raw as ClientMsg) : null;
    case 'setSeat':
      return isInt(raw.index) && (raw.kind === 'bot' || raw.kind === 'open')
        && (raw.botId === undefined || typeof raw.botId === 'string')
        ? (raw as ClientMsg) : null;
    case 'assign':
      return typeof raw.waitingId === 'string' && isInt(raw.seat) ? (raw as ClientMsg) : null;
    case 'autopilot':
      return isInt(raw.seat) && typeof raw.on === 'boolean' ? (raw as ClientMsg) : null;
    case 'botLevel':
      return isInt(raw.seat) && typeof raw.botId === 'string' && raw.botId.length <= 32 ? (raw as ClientMsg) : null;
    case 'kick':
      return isInt(raw.seat) ? (raw as ClientMsg) : null;
    default:
      return null;
  }
}

/** A room message, with its moves block only when that block is well formed (the room counts more). */
function withMoves(raw: Record<string, unknown>): HostMsg {
  if (raw.moves === undefined) return raw as HostMsg;
  const { moves, ...rest } = raw;
  const block = isObj(moves) && isInt(moves.from) && moves.from >= 0 ? parseMoves(moves.list) : null;
  return (block && isObj(moves) ? { ...rest, moves: { from: moves.from, list: block } } : rest) as HostMsg;
}

export function parseHostMsg(raw: unknown): HostMsg | null {
  if (!isObj(raw) || typeof raw.t !== 'string') return null;
  switch (raw.t) {
    case 'welcome':
      return isInt(raw.v) && (raw.seat === null || isInt(raw.seat)) && isObj(raw.room) && typeof raw.now === 'number'
        ? withMoves(raw) : null;
    case 'room':
      return isObj(raw.room) && typeof raw.now === 'number' ? withMoves(raw) : null;
    case 'journal': {
      if (!optId(raw.re)) return null;
      if (raw.from === undefined) return { t: 'journal', ...(typeof raw.re === 'string' ? { re: raw.re } : {}) };
      const moves = parseMoves(raw.moves);
      const start = raw.start === undefined ? undefined : parseStart(raw.start);
      if (!isInt(raw.from) || raw.from < 0 || !moves || start === null) return null;
      return {
        t: 'journal', from: raw.from, moves,
        ...(start ? { start } : {}), ...(typeof raw.re === 'string' ? { re: raw.re } : {}),
      };
    }
    case 'nope':
      return (raw.id === null || typeof raw.id === 'string') && isObj(raw.error)
        && typeof raw.error.code === 'string' && typeof raw.error.message === 'string'
        ? (raw as HostMsg) : null;
    case 'closed':
      if (!CLOSED_WHY.includes(raw.why as ClosedWhy)) return null;
      return typeof raw.app === 'string' ? { t: 'closed', why: raw.why as ClosedWhy, app: raw.app.slice(0, 64) } : { t: 'closed', why: raw.why as ClosedWhy };
    case 'hostAway':
      return typeof raw.hidden === 'boolean' ? { t: 'hostAway', hidden: raw.hidden } : null;
    case 'peek': {
      if (jsonSize(raw) > previewMaxBytes(raw) || !isInt(raw.seat) || raw.seat < 0 || raw.seat >= MAX_PLAYERS || !isInt(raw.seq)) return null;
      const p = raw.p === null ? null : normalizePreview(raw.p);
      return raw.p !== null && !p ? null : { t: 'peek', seat: raw.seat, seq: raw.seq, p };
    }
    default:
      return null;
  }
}
