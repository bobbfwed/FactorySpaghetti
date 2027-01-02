// The host session: owns the room, runs the engine, decides who may speak, rolls the
// dice, runs bot seats and timers, and sends the whole room to everyone after a change.
// The engine judges whether a move is legal; the host judges who may make it.

import type { Conn } from '../net/conn';
import type { Action } from '../engine/actions';
import type { GameState, PlayerId } from '../engine/state';
import { applyAction, createGame, isListedMove, isRoundEndAction, legalActions, playersOverHandLimit } from '../engine';
import { isPlayerCount, tesseractsToWin } from '../engine/config';
import { roundEndSeats, togetherRoundEnd } from './roundEndSeats';
import { defaultDiscard, randomDiscard } from './discard';
import { withoutGoBack } from '../engine/rules/goBack';
import { BOT_TYPES, DEFAULT_BOT_ID, LEGACY_BOT_LABELS, SIM_ONLY_BOTS, articled, botById } from '../bots/registry';
import type { ChatEntry, LogEntry, Room, RoomSettings, Seat, StepDeadline, TableEvent } from './room';
import {
  NAME_MAX, STAND_IN_BOT, TIMER_RANGES, activeSeat, appendLog, cleanName, clipName, introPending, isBotControlled, isPaused,
  botRoleOf, isHumanControlled, newLobbyRoom, openSeat, recordRecent, roundEndAfterMoveMs, sameName, seatBotId, stepFollowUpMs, withoutIntroWait,
  withoutPause,
} from './room';
import type { ClientMsg, ClosedWhy, HostMsg, WireError } from './protocol';
import { PROTOCOL, parseClientMsg } from './protocol';
import { sameBuild } from './versionText';
import { HostClock } from './wakeHold';
import type { Presence } from './wakeHold';
import { dedupeName, firstOpenSeat, hasAwayHumanSeat, namesInUse, resizeSeats } from './seating';
import { describeAction, roundLines } from './describe';
import { mineDropText } from './mineDrop';
import { nextCardPlays } from './cardPlays';
import { moveEvents } from './events';
import { diceRngFromSeed, rollDice } from './dice';
import type { Scheduler } from './scheduler';
import { cryptoUint32, realScheduler } from './scheduler';
import type { SaveStore } from './store';
import { writeSave } from './store';
import { memoryPair } from './memoryConn';
import { ChatRateLimit, appendChat, cleanChatName, cleanChatText, nextChatId, normalizeChat } from './chat';
import { normalizeAction } from './normalize';
import { isThemeId } from '../themes';
import { BOT_SPEEDS, botPauseMs, botSpeedOf, lastMoveOf, normalizeSettings, rollShowMs } from './pacing';
import type { Preview } from './preview';
import { PREVIEW_INTERVAL_MS, mayPreview } from './preview';
import type { JournalData } from './journal';
import {
  capJournal, copyJournal, fullJournal, journalEnd, journalFrom, journalMatches, journalSeed, movesAfter, partialJournal,
  replayedGoBack,
} from './journal';
import { listWords } from '../text/listWords';

export interface HostOptions {
  code: string;
  hostName: string;
  hostToken: string;
  /** Present for 'resume' and 'takeover'. */
  room?: Room;
  mode?: 'new' | 'resume' | 'takeover';
  /**
   * Take-over: the new host's seat (otherwise found by `hostName`).
   * Resume: the host's seat; its name becomes `hostName`. Without it the seat is found by
   * `hostName`, and construction throws SessionError('SEAT_REQUIRED') if no player seat matches.
   */
  hostSeat?: number;
  /** Saves on every room change while a game is on. */
  store?: SaveStore;
  scheduler?: Scheduler;
  /** uint32 seed source for a new game; injected so tests are deterministic. */
  randomSeed?: () => number;
  appVersion?: string;
  /**
   * Resume and take-over: the moves of the game so far (the new host's own copy, or the one in
   * a save file). Used when it is of this game and reaches room.seq; otherwise the host starts
   * a partial journal from the room's position.
   */
  journal?: JournalData | null;
}

/** Thrown when a HostSession cannot be built from its options. */
export class SessionError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'SessionError';
  }
}

interface ConnInfo {
  token: string | null;     // null until `hello`
  seat: number | null;
  waitingId: string | null;
  name: string;             // the name given in `hello` (a waiting visitor's shown name may be de-duplicated)
  page: string | null;      // the page id given in `hello` (protocol 8), or null
  bye: boolean;             // said `bye`: leaving on purpose (a lobby seat opens at once)
  newSeat?: boolean;        // the next welcome seats a newcomer in a lobby seat that was open
  journalAt: number | null; // host clock when this connection's last journal request was answered
}

type MoveResult = { ok: true } | { ok: false; error: WireError };
type MoveSource = 'human' | 'bot' | 'auto';
interface BotTurn { seat: number; pendingPieceId: string | null }
interface Reply { conn: Conn; id: string | null }
/** Previews from one connection: when the last was passed on, and the latest one held back meanwhile. */
interface PeekRelay { last: number; next: { seq: number; p: Preview | null } | null; timer: unknown }

/** Instant bots (delay 0) play at most this many moves before the room is sent and the page breathes. */
const BOT_BATCH = 40;
/** lastEvents keeps at most this many events from a run of bot moves. */
const EVENTS_CAP = 100;
/** A deliberate close waits this long so the `closed` message goes out first. */
const CLOSE_DELAY_MS = 50;
/** Most people waiting for a seat at once; more are told the room is full. */
export const MAX_WAITING = 8;
/** A connection gets at most one journal answer this often. */
export const JOURNAL_ANSWER_MS = 5000;
/**
 * In the lobby, a player's seat whose link closed is held this long for the same device (shown to
 * the others as not connected, name and Ready kept), so a phone switching to another app for a
 * moment keeps its seat. When it runs out the seat opens. In a game the away rules apply instead.
 */
export const LOBBY_HOLD_MS = 30_000;
/**
 * A player back from another browser (unknown device) may take, by name, a seat that still looks
 * connected once the host has heard nothing on its link for this long (see Conn.silentMs).
 */
export const NAME_TAKEOVER_SILENT_MS = 5000;
const TOKEN_MIN = 16;
const TOKEN_MAX = 64;

const SETTING_RANGES = {
  ...TIMER_RANGES,
  awayGraceMs: [0, 3_600_000],
  botDelayMs: [0, 5_000],
} as const;
/** Settings the host may change at any time during a game: how fast bots move and the look of the board. */
const PLAY_SETTINGS: readonly string[] = ['botSpeed', 'theme'];
/** Settings the host may change while a game is on hold (a resumed game before it continues). */
const HELD_SETTINGS: readonly string[] = [...PLAY_SETTINGS, 'factoryOpTimeoutMs', 'roundEndTimeoutMs', 'stepTimeoutMs'];

/** The steps the time limit for each step covers (the round end and the time between the rounds have their own). */
const STEP_PHASES: ReadonlySet<GameState['phase']> = new Set(['setupClaimPF', 'setupClaimPP', 'placePiece', 'roll', 'actions', 'placeMeeple']);
/** At most this many moves are made for a player whose actions step ran out (the forced ones, then Done). */
const STEP_TIMEOUT_MOVES = 40;

const err = (code: string, message: string): WireError => ({ code, message });

/** The refusal of a move while the game waits for the introduction (Room.introWait). */
export const INTRO_PENDING_TEXT = 'The game starts when everyone has finished the introduction.';
/** The table-wide log line when the last person has finished the introduction. */
export const INTRO_DONE_TEXT = 'Everyone is ready. The game begins.';
/** An isolated host without a lease (wakeHold.ts): the game waits; also the host's banner. */
export const HOST_OFFLINE_TEXT = 'Not connected. The game waits until the connection is back.';
/** The refusal of a move while a solo game is paused (Room.paused). */
export const PAUSED_TEXT = 'The game is paused. Press Resume to play on.';

export class HostSession {
  room: Room;

  private readonly hostToken: string;
  private readonly store: SaveStore | undefined;
  private readonly sched: Scheduler;
  /** This host's timers, held for a moment after the page slept (wakeHold.ts). */
  private readonly wake: HostClock;
  private readonly randomSeed: () => number;
  private readonly app: string;

  private readonly conns = new Map<Conn, ConnInfo>();
  private readonly seatConn = new Map<number, Conn>();
  private readonly tokens = new Map<string, number>();
  private readonly closing = new Set<Conn>();
  private readonly welcomes = new Set<Conn>();
  private readonly listeners = new Set<() => void>();

  private opTimer: unknown = null;
  private roundEndTimer: unknown = null;
  private roundEndKey: string | null = null;
  /** The round-end turn (round:player index) in which its player last made a move, and what was left of their time then. */
  private roundEndMoved: { key: string; left: number } | null = null;
  // A round end taken together (#61): one time limit per seat. The timer of each seat with a running
  // limit, the round it was armed in, and the round in which the seat last made a move of its own
  // with what was left of its time then (its next limit is never shorter: roundEndAfterMoveMs).
  private readonly seatTimers = new Map<number, { handle: unknown; round: number; deadline: number }>();
  private readonly seatMoved = new Map<number, { round: number; left: number }>();
  // A hand over the Leverage limit (#62): the time limit of each person who must discard, with the
  // hand size it was armed for (a further discard that leaves them over the limit arms a new one).
  private readonly discardTimers = new Map<number, { handle: unknown; held: number; deadline: number }>();
  // What was left of a round-end time limit paused while a discard was due (#62): the single timer
  // (its turn key) and, in a round end taken together, each seat's.
  private roundEndPaused: { key: string; left: number } | null = null;
  private readonly seatPausedLeft = new Map<number, number>();
  // The time limit for each step (settings.stepTimeoutMs): its timer, the wait it was armed for
  // (stepWaitOf: seat, step and turn) and the seat; and the turn in which a step of a seat ran out,
  // with that step's wait (its next steps in that turn get the follow-up length, the actions step the
  // full time, until it makes a move of its own).
  private stepTimer: unknown = null;
  private stepKey: string | null = null;
  private stepSeat: number | null = null;
  private stepFollowUp: { seat: number; turn: string; key: string } | null = null;
  /** The move counter at which the dice's time was last added to the actions' limit (once a roll: not again after a pause). */
  private diceShownAt: number | null = null;
  /** The wait and move counter at which no move could be made when the time ran out (none is armed again there). */
  private stepStuck: string | null = null;
  private botTimer: unknown = null;
  private readonly awayTimers = new Map<number, unknown>();
  /**
   * After a host hand-over during the wait for the introduction: per listed seat whose player has
   * not reconnected yet, the timer that takes the seat out of the list when the away grace time
   * ends (armIntroReturn). Cleared when the player comes back, the seat leaves the list, the wait
   * ends, or the host is disposed.
   */
  private readonly introReturnTimers = new Map<number, unknown>();
  /** Previews being passed on, by the connection they came from (see preview.ts). */
  private readonly peeks = new Map<Conn, PeekRelay>();
  /** The host player's own links (connectLocal); any other link with the host's device token is refused. */
  private readonly localConns = new Set<Conn>();
  /**
   * Pages whose seat another page took over (the same device in another tab, or the same person from
   * another browser). Such a page is told it was replaced and never gets the seat back by itself,
   * only when its player chooses "play here" (hello `here`). Kept out of the room, like tokens.
   */
  private readonly displacedPages = new Map<string, ClosedWhy>();
  /**
   * Pages of players the host removed: such a page that reconnects by itself (it never heard it was
   * removed) is told again and gets no seat. The player may still join again from a fresh page
   * (Rejoin): removing is not a ban.
   */
  private readonly removedPages = new Set<string>();
  /** The page that last held each seat (kept after its link closes, so removing an away player sticks). */
  private readonly seatPages = new Map<number, string>();
  /** Seats whose player the host removed, until that player comes back (they count for no check: wakeHold.ts). */
  private readonly removedSeats = new Set<number>();
  /**
   * A seat the same person took over by name from another device (NAME_TAKEOVER_SILENT_MS): the
   * device token that held it before. Only that device's "play here" takes it back by its token.
   */
  private readonly nameTakenFrom = new Map<number, string>();
  /** In the lobby, the timer of each seat held for a player whose link closed (LOBBY_HOLD_MS). */
  private readonly holdTimers = new Map<number, unknown>();
  private readonly versionListeners = new Set<(r: { name: string; app: string | null }) => void>();
  /** Whether the host's page is hidden, as last told to the players (setHidden). */
  private hidden = false;
  /** See `isolated`. */
  private presence: Presence = { isolated: false, others: false, someoneAway: false };
  private readonly presenceListeners = new Set<(p: Presence) => void>();
  private leaseEvents: { seatLinkClosed(): void; needLease(forMove: boolean): void; activity(): void } | null = null;
  /** Moves of the host's own player waiting for the lease (wakeHold.ts): applied on 'held', refused otherwise. */
  private parked: Array<{ conn: Conn; info: ConnInfo; msg: Extract<ClientMsg, { t: 'act' }> }> = [];
  /** The real clock (saves and chat show the time of day; the host clock stands still while held). */
  private readonly realClock: Scheduler;
  /** Each connection's chat rate limit (chat.ts); kept out of the room, like tokens. */
  private readonly chatLimits = new Map<Conn, ChatRateLimit>();

  private burst = false;                 // moves applied since the last broadcast
  private botStalledAt: number | null = null;
  private savedRoom: Room | null = null;
  private waitingSeq = 0;
  private disposed = false;
  /** Every move applied in this game (see journal.ts); null outside a game. */
  private moveJournal: JournalData | null = null;
  /** The move number the last broadcast reached (its moves block ends there). */
  private broadcastSeq: number | null = null;
  /** Broadcasts sent so far (guard() never rolls back past one). */
  private broadcasts = 0;

  constructor(opts: HostOptions) {
    this.hostToken = opts.hostToken;
    this.store = opts.store;
    this.realClock = opts.scheduler ?? realScheduler;
    this.wake = new HostClock(this.realClock);
    this.sched = this.wake;
    this.wake.onNeedLease = (): void => this.leaseEvents?.needLease(false);
    this.wake.onActivity = (): void => this.leaseEvents?.activity();
    // The hold ended: the host's own waiting moves go now, and its player sees the clocks as they are.
    this.wake.onRelease = (): void => {
      if (this.disposed) return;
      const parked = this.parked;
      this.parked = [];
      for (const p of parked) this.guard(() => this.onAct(p.conn, p.info, p.msg), { conn: p.conn, id: p.msg.id });
      this.guard(() => this.afterChange());
    };
    // The clock stopped or runs again: everyone is told (their countdowns stand still meanwhile), and
    // when it runs again (after a stop of 5 s or more) each deadline the room shows has at least
    // AFTER_HOLD_MIN_MS left, raised at most once (wakeHold.ts).
    this.wake.onStop = (stopped, floorUntil, raised): void => {
      if (this.disposed) return;
      this.guard(() => {
        if (!stopped && floorUntil !== null) this.floorDeadlines(floorUntil, raised);
        this.afterChange();
      });
    };
    this.randomSeed = opts.randomSeed ?? cryptoUint32;
    this.app = opts.appVersion ?? 'dev';
    const hostName = clipName(opts.hostName);
    const mode = opts.mode ?? (opts.room ? 'resume' : 'new');

    if (mode === 'new' || !opts.room) {
      this.room = newLobbyRoom(opts.code, hostName);
      this.tokens.set(opts.hostToken, 0);
      return;
    }

    // A room from a save or taken over from another host never brings a record for going back a
    // step (#59, #69): it would restore a state this host never checked. (A host taking over
    // makes it again itself from its own journal: goBackFromJournal.)
    // Nor the pause of a solo game (Room.paused): it belongs to the host that paused it. A game loaded
    // from a save waits for "Continue game" instead.
    const given = withoutPause(opts.room);
    const base = given.game ? { ...given, game: withoutGoBack(given.game) } : given;
    const now = this.sched.now();
    if (mode === 'resume') {
      let seats = base.seats.map(s => ({
        ...s, connected: false, ready: false, awaySince: null, autopilot: false,
        botId: s.kind === 'human' ? null : s.botId,
      }));
      let hostSeat: number;
      if (opts.hostSeat !== undefined) {
        if (seats[opts.hostSeat]?.kind !== 'human') {
          throw new SessionError('SEAT_REQUIRED', `Seat ${opts.hostSeat + 1} is not a player seat.`);
        }
        hostSeat = opts.hostSeat;
        seats = seats.map(s => (s.index === hostSeat ? { ...s, name: hostName } : s));
      } else {
        const match = seats.find(s => s.kind === 'human' && sameName(s.name, hostName));
        if (!match) throw new SessionError('SEAT_REQUIRED', `No player seat is named ${hostName}; choose your seat.`);
        hostSeat = match.index;
      }
      this.room = {
        // (The setting "Start with the introduction" is off: a resumed game has started long ago.)
        ...base, settings: { ...normalizeSettings(base.settings), intro: false }, code: opts.code, seats, hostSeat, hold: true, waiting: [], recent: [],
        lastEvents: [], opDeadline: null, roundEndDeadline: null, chat: normalizeChat(base.chat, base.seats.length),
      };
      // A game resumed from a save never waits for the introduction (saves do not carry it either).
      this.room = withoutIntroWait(withoutSeatDeadlines(this.room));
      this.tokens.set(opts.hostToken, hostSeat);
      this.note(null, 'The game was loaded from a save. It continues when the host says so.');
    } else {
      const hostSeat = opts.hostSeat
        ?? base.seats.find(s => s.kind === 'human' && sameName(s.name, hostName))?.index
        ?? base.hostSeat;
      const away = base.phase === 'lobby' ? null : now;
      const seats = base.seats.map(s => {
        if (s.kind !== 'human') return s;
        if (s.index === hostSeat) return { ...s, connected: true, awaySince: null };
        return { ...s, connected: false, awaySince: s.connected ? away : (s.awaySince ?? away) };
      });
      this.room = {
        ...base, settings: normalizeSettings(base.settings), code: opts.code, seats, hostSeat, hold: base.hold, waiting: [],
        opDeadline: null, roundEndDeadline: null, chat: normalizeChat(base.chat, base.seats.length),
        // Every take-over starts a new host generation (Room.gen): a page that hosted an older one
        // re-makes nothing of what it did alone (clientSession.ts supersededAfter).
        gen: (base.gen ?? 0) + 1,
      };
      this.room = withoutSeatDeadlines(this.room);
      this.tokens.set(opts.hostToken, hostSeat);
      this.note(null, `${seats[hostSeat]?.name ?? 'A player'} took over as host.`);
      // The wait for the introduction carries on with the new host. The players are expected back
      // (they reconnect to this host), except the old host, whose leaving is why this host took
      // over; and a seat nobody plays in person any more does not wait.
      const oldHost = base.hostSeat !== hostSeat ? base.hostSeat : null;
      this.leaveIntro((this.room.introWait ?? []).filter(i => i === oldHost || !isHumanControlled(this.room.seats[i])));
      // A listed player who does not reconnect to this host within the away grace time stops
      // waiting, so the wait cannot be held open by someone who is gone (no away takeover meanwhile).
      for (const i of this.room.introWait ?? []) if (!this.room.seats[i]?.connected) this.armIntroReturn(i);
      for (const s of this.room.seats) if (s.kind === 'human' && !s.connected) this.armAway(s.index);
    }
    this.moveJournal = this.initialJournal(opts.journal ?? null);
    if (mode === 'takeover') this.goBackFromJournal();
    this.broadcastSeq = this.moveJournal ? journalEnd(this.moveJournal) : null;
    this.afterChange();
  }

  /** The given journal when it is of this game and reaches room.seq; else a partial one from here. */
  private initialJournal(given: JournalData | null): JournalData | null {
    const g = this.room.game;
    if (!g) return null;
    // The journal must lead to this very game, not only have its seed and length: it is replayed
    // (about 0.1 s for 2,000 moves). One that does not is replaced by a journal from here on.
    const fits = given && journalSeed(given) === g.seed && journalEnd(given) === this.room.seq ? journalMatches(given, g, this.room.seq) : null;
    if (fits) return copyJournal(fits);
    return partialJournal(g, this.room.seq);
  }

  /**
   * A host taking over in the meeple step right after Done with actions, or in the roll step right
   * after a placement: the record for going back (#59, #69), dropped from the room it was handed, is made again from this host's own journal, which
   * leads to this very game (replayedGoBack: the engine makes it in the replay; a record from outside
   * is never used). Without it, a go-back the old host applied but this host never received could
   * not be made again, and the moves after it would be lost. Not done for a game loaded from a save.
   */
  private goBackFromJournal(): void {
    const g = this.room.game;
    const j = this.moveJournal;
    if (!g || !j) return;
    const rec = replayedGoBack(j, g, this.room.seq);
    if (rec) this.room = { ...this.room, game: { ...g, ...rec } };
  }

  /** A copy of the host's journal (for tests and for a host that is also a player). */
  get journal(): JournalData | null {
    return this.moveJournal ? copyJournal(this.moveJournal) : null;
  }

  // --- Public surface ------------------------------------------------------------

  /** A client connected. */
  accept(conn: Conn): void {
    if (this.disposed) { conn.close(); return; }
    this.conns.set(conn, { token: null, seat: null, waitingId: null, name: '', page: null, bye: false, journalAt: null });
    conn.onmessage = (m): void => this.onMessage(conn, m);
    conn.onclose = (): void => this.guard(() => this.onClose(conn));
  }

  /** The client end of an in-process pair, for the host player's own ClientSession. */
  connectLocal(): Conn {
    const [hostEnd, clientEnd] = memoryPair();
    this.localConns.add(hostEnd);
    this.accept(hostEnd);
    return clientEnd;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /**
   * Someone was turned away because their page runs another release of the game (or an older build
   * that does not say its version: `app` null). The host's interface says who must refresh.
   */
  onVersionRefused(fn: (r: { name: string; app: string | null }) => void): () => void {
    this.versionListeners.add(fn);
    return () => { this.versionListeners.delete(fn); };
  }

  /**
   * The matchmaking service has accepted this host again after its page slept: timers held since it
   * woke (wakeHold.ts) run now instead of after WAKE_HOLD_MAX_MS.
   */
  regained(): void {
    if (!this.disposed) this.wake.release();
  }

  /** True while this host holds its timers (after waking, or isolated without a lease: wakeHold.ts). */
  get wakingUp(): boolean {
    return this.wake.held;
  }

  /**
   * From now on this host advances the game while isolated only with a lease (wakeHold.ts): the
   * online room calls this for every host it runs. A session alone (tests, a replay) does without.
   */
  enableLease(): void {
    this.wake.enableLease();
    this.updatePresence(true);
  }

  /** The lease now runs until `until` on the real clock (-Infinity: none); see wakeHold.ts HostGuard. */
  setLease(until: number): void {
    if (this.disposed) return;
    this.wake.setLease(until);
    this.flushParked();
  }

  /** The host's own moves that waited for the lease go now, if it may move the game on. */
  private flushParked(): void {
    if (this.parked.length === 0 || this.wake.leaseMissing || this.wake.stopped) return;
    const parked = this.parked;
    this.parked = [];
    for (const p of parked) this.guard(() => this.onAct(p.conn, p.info, p.msg), { conn: p.conn, id: p.msg.id });
  }

  /** Evidence of trouble from the guard (wakeHold.ts): while isolated, the host clock stops. */
  setClockStopped(stopped: boolean): void {
    if (this.disposed) return;
    this.wake.setStopped(stopped);
    this.flushParked();
  }

  /** True while the host clock stands still (the room is sent with `clockStopped`). */
  get clockStopped(): boolean {
    return this.wake.stopped;
  }

  /**
   * After a stop of the clock: the deadlines the floor raised (`raised`, their timers) come due at
   * `until` (host clock); the room shows them so. A deadline the floor did not raise (raised once
   * before, or not due soon) keeps the time it had.
   */
  private floorDeadlines(until: number, raised: ReadonlySet<unknown>): void {
    if (raised.size === 0) return;
    const r = this.room;
    let next: Room = r;
    if (this.opTimer !== null && raised.has(this.opTimer)) next = { ...next, opDeadline: until };
    if (this.roundEndTimer !== null && raised.has(this.roundEndTimer)) next = { ...next, roundEndDeadline: until };
    if (this.stepTimer !== null && raised.has(this.stepTimer) && next.stepDeadline) next = { ...next, stepDeadline: { ...next.stepDeadline, at: until } };
    if (next.roundEndDeadlines) {
      const list = [...next.roundEndDeadlines];
      for (const [seat, t] of this.seatTimers) if (raised.has(t.handle)) { t.deadline = until; list[seat] = until; }
      const running = list.filter((d): d is number => d !== null);
      next = { ...next, roundEndDeadlines: list, roundEndDeadline: running.length > 0 ? Math.min(...running) : null };
    }
    if (next.discardDeadlines) {
      const list = [...next.discardDeadlines];
      for (const [seat, t] of this.discardTimers) if (raised.has(t.handle)) { t.deadline = until; list[seat] = until; }
      next = { ...next, discardDeadlines: list };
    }
    this.room = next;
  }

  /** The host's moves waiting for the lease are refused: no check can tell now (wakeHold.ts). */
  refuseParked(): void {
    const parked = this.parked;
    this.parked = [];
    for (const p of parked) this.nope(p.conn, p.msg.id, err('HOST_OFFLINE', HOST_OFFLINE_TEXT));
  }

  /**
   * Isolated: a person other than the host has a seat (present, held, away or played by a bot for
   * them), and no seated player's link is alive. A room whose other seats are all plain bots never is.
   */
  get isolated(): boolean {
    return this.presence.isolated;
  }

  /** True while the game may not move on: isolated without a lease (the host's own moves wait too). */
  get waitingForLease(): boolean {
    return this.wake.leaseMissing;
  }

  /** Hear the presence picture (isolated, others, someone away) whenever it changes. */
  onPresence(fn: (p: Presence) => void): () => void {
    this.presenceListeners.add(fn);
    return () => { this.presenceListeners.delete(fn); };
  }

  /**
   * Hear what the guard (wakeHold.ts) needs: a seated person's link closed, a timer or a move of the
   * host's player needs the lease (forMove), the host is playing (activity).
   */
  onLeaseEvents(fns: { seatLinkClosed(): void; needLease(forMove: boolean): void; activity(): void }): () => void {
    this.leaseEvents = fns;
    return () => { if (this.leaseEvents === fns) this.leaseEvents = null; };
  }

  /** Recompute the presence picture (on every link opened, hello, close and room change). */
  private updatePresence(force = false): void {
    const r = this.room;
    // A seat whose player the host removed counts for neither (its player may come back with "Join
    // again", but its page never takes over as host, so no second game can start from it).
    const person = (s: Seat): boolean => s.kind === 'human' && s.index !== r.hostSeat && !this.removedSeats.has(s.index);
    const others = r.seats.some(person);
    // Only seated links count: a connection that never said hello proves nothing about the others.
    const live = [...this.seatConn.entries()].some(([seat, c]) => seat !== r.hostSeat && !this.localConns.has(c) && c.open);
    const someoneAway = r.seats.some(s => person(s) && !s.connected);
    const next: Presence = { isolated: others && !live, others, someoneAway };
    const prev = this.presence;
    if (!force && prev.isolated === next.isolated && prev.others === next.others && prev.someoneAway === next.someoneAway) return;
    this.presence = next;
    this.wake.setIsolated(next.isolated);
    for (const fn of [...this.presenceListeners]) {
      try { fn(next); } catch (e) {
        // eslint-disable-next-line no-console
        console.error('HostSession: a presence listener failed', e);
      }
    }
  }
  /**
   * The host's page was hidden (a phone locked or switched apps) or shown again: the players are
   * told, so that if they lose the host they wait longer for it before anyone takes over.
   */
  setHidden(hidden: boolean): void {
    if (this.disposed || hidden === this.hidden) return;
    this.hidden = hidden;
    for (const [conn, info] of this.conns) {
      if (info.token !== null && !this.localConns.has(conn)) this.send(conn, { t: 'hostAway', hidden });
    }
  }

  /**
   * Pause or resume a solo game (Room.paused). A call of the host's own device, never a message: only
   * a solo game is paused, whose one person is the host (mayPause). Pausing stops the bots and every
   * time limit (afterChange finds nothing live and clears them; a move of anyone is refused). Resuming
   * starts each limit that applies again with its full time, as when a held game continues, and the
   * bots carry on. Returns true when the room changed.
   */
  setPaused(on: boolean): boolean {
    const r = this.room;
    if (this.disposed || on === isPaused(r) || (on && !mayPause(r))) return false;
    let changed = false;
    this.guard(() => {
      this.room = on ? { ...r, paused: true } : withoutPause(r);
      if (on) this.clearTimer('bot');
      else this.forgetTimeUsed();
      changed = true;
      this.afterChange();
    });
    return changed;
  }

  /**
   * Forget how much of each time limit was used (after a pause), so every limit starts again with
   * its full time: no follow-up lengths, and nothing kept of a round-end limit that a discard stopped.
   */
  private forgetTimeUsed(): void {
    this.roundEndMoved = null;
    this.seatMoved.clear();
    this.roundEndPaused = null;
    this.seatPausedLeft.clear();
    this.stepFollowUp = null;
  }

  /** Stop everything. With `notify`, clients are told the room ended; otherwise they just lose the host. */
  dispose(opts: { notify?: boolean } = {}): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearTimer('op');
    this.clearTimer('roundEnd');
    this.clearTimer('bot');
    this.clearTimer('step');
    for (const seat of [...this.discardTimers.keys()]) this.clearDiscardTimer(seat);
    for (const h of this.awayTimers.values()) this.sched.clearTimeout(h);
    this.awayTimers.clear();
    for (const h of this.holdTimers.values()) this.sched.clearTimeout(h);
    this.holdTimers.clear();
    this.versionListeners.clear();
    this.presenceListeners.clear();
    this.leaseEvents = null;
    this.parked = [];
    this.wake.dispose(); // timers held after a sleep never run (wakeHold.ts)
    this.clearIntroReturn('all');
    for (const conn of [...this.peeks.keys()]) this.dropPeeks(conn);
    for (const conn of [...this.conns.keys()]) {
      if (opts.notify) this.send(conn, { t: 'closed', why: 'ended' });
      conn.close();
    }
    for (const conn of this.closing) conn.close();
    this.closing.clear();
    this.conns.clear();
    this.listeners.clear();
  }

  // --- Safety net --------------------------------------------------------------------

  /** Run `fn`; an unexpected exception restores the room, is logged, and is answered with INTERNAL. */
  private guard(fn: () => void, reply?: Reply): void {
    const snapshot = this.room;
    const journal = this.moveJournal;
    const journalLength = journal?.moves.length ?? 0;
    const broadcastSeq = this.broadcastSeq;
    const broadcasts = this.broadcasts;
    try {
      fn();
    } catch (e) {
      // What was already sent to everyone stands; otherwise the host goes back to where it was.
      if (this.broadcasts === broadcasts) {
        this.room = snapshot;
        this.moveJournal = journal;
        if (journal) journal.moves.length = journalLength;
        this.broadcastSeq = broadcastSeq;
      }
      this.burst = false;
      this.welcomes.clear();
      // eslint-disable-next-line no-console
      console.error('HostSession: unexpected error', e);
      if (reply) this.nope(reply.conn, reply.id, err('INTERNAL', 'The host hit an unexpected error; nothing changed.'));
    }
  }

  /** A timer that is a deadline (wakeHold.ts HostClock.markDeadline): the floor after a stop may raise it once. */
  private deadline(fn: () => void, ms: number): unknown {
    const h = this.timer(fn, ms);
    this.wake.markDeadline(h);
    return h;
  }

  private timer(fn: () => void, ms: number): unknown {
    return this.sched.setTimeout(() => { if (!this.disposed) this.guard(fn); }, ms);
  }

  // --- Inbound -------------------------------------------------------------------

  private onMessage(conn: Conn, raw: unknown): void {
    if (this.disposed || !this.conns.has(conn)) return;
    const rawId = (raw as { id?: unknown } | null)?.id;
    const id = typeof rawId === 'string' ? rawId.slice(0, 64) : null;
    this.guard(() => this.handle(conn, raw, id), { conn, id });
  }

  private handle(conn: Conn, raw: unknown, rawId: string | null): void {
    const info = this.conns.get(conn);
    if (!info) return;
    // A preview is never answered: one that may not be shown is dropped without a word.
    if (typeof raw === 'object' && raw !== null && (raw as { t?: unknown }).t === 'peek') { this.onPeek(conn, info, raw); return; }
    const msg = parseClientMsg(raw);
    if (!msg) { this.nope(conn, rawId, err('BAD_MESSAGE', 'That message was not understood.')); return; }
    if (msg.t === 'hello') { this.onHello(conn, info, msg); return; }
    if (msg.t === 'bye') { info.bye = true; return; } // the link closes next; never answered
    const id = msg.t === 'act' ? msg.id : (msg.id ?? null);
    if (info.token === null) { this.nope(conn, id, err('HELLO_FIRST', 'Say hello first.')); return; }

    if (msg.t === 'act') { this.onAct(conn, info, msg); return; }
    if (msg.t === 'chat') { this.onChat(conn, info, msg.text, id); return; }
    if (msg.t === 'sync') { this.sendRoom(conn, id); return; }
    if (msg.t === 'introDone') { this.onIntroDone(conn, info, id); return; }
    if (msg.t === 'journal') {
      // Only players may ask, and not too often: a whole journal can be large.
      if (info.seat === null) { this.nope(conn, id, err('NO_SEAT', 'You do not have a seat in this game.')); return; }
      const now = this.sched.now();
      if (info.journalAt !== null && now - info.journalAt < JOURNAL_ANSWER_MS) {
        this.nope(conn, id, err('BUSY', 'Too many journal requests; ask again shortly.'));
        return;
      }
      info.journalAt = now;
      this.sendJournal(conn, msg, id);
      return;
    }

    const refusal = this.command(conn, info, msg);
    if (refusal) this.nope(conn, id, refusal);
  }

  private onHello(conn: Conn, info: ConnInfo, msg: Extract<ClientMsg, { t: 'hello' }>): void {
    const name = cleanName(msg.name);
    // Another protocol, another build (another release, or another copy of the same release:
    // versionText.ts sameBuild), or no version at all (an older build): the page does not play. It
    // is told the host's version; the host's interface hears who must refresh.
    if (msg.v !== PROTOCOL || msg.app === undefined || !sameBuild(msg.app, this.app)) {
      this.closeWith(conn, 'version');
      for (const fn of [...this.versionListeners]) {
        try { fn({ name: name || 'Someone', app: msg.app ?? null }); } catch { /* the interface's problem */ }
      }
      return;
    }
    if (msg.token.length < TOKEN_MIN || msg.token.length > TOKEN_MAX || name.length < 1 || name.length > NAME_MAX) {
      this.closeWith(conn, 'invalid');
      return;
    }
    if (info.token !== null) { this.welcomes.add(conn); this.afterChange(); return; } // repeated hello: re-welcome
    // Another tab of the host's own device (the host opened the invite link): the host already
    // plays on this device, so no second player is seated and the host's own page stays connected.
    // (A host player whose own link dropped comes back as before.)
    if (msg.token === this.hostToken && this.seatConn.has(this.room.hostSeat) && this.seatConn.get(this.room.hostSeat) !== conn) {
      this.closeWith(conn, 'host-device');
      return;
    }
    // A page whose seat another page took over does not take it back by itself (two pages of one
    // device would otherwise replace each other for ever); only when its player chose "play here".
    if (msg.page !== undefined && this.removedPages.has(msg.page)) { this.closeWith(conn, 'kicked'); return; }
    const displaced = msg.page !== undefined ? this.displacedPages.get(msg.page) : undefined;
    if (msg.page !== undefined && displaced !== undefined) {
      if (msg.here !== true) { this.closeWith(conn, displaced); return; }
      this.displacedPages.delete(msg.page);
    }

    const r = this.room;
    info.token = msg.token;
    info.name = name;
    info.page = msg.page ?? null;
    const seat = this.findSeat(msg.token, msg.seat, name, msg.here === true);
    if (seat === null) {
      // A few people may wait for a seat; more are turned away (the room is full).
      if (hasAwayHumanSeat(r) && r.waiting.length < MAX_WAITING) {
        const id = `w${++this.waitingSeq}`;
        info.waitingId = id;
        this.room = { ...r, waiting: [...r.waiting, { id, name: dedupeName(name, namesInUse(r)) }] };
        this.welcomes.add(conn);
        this.afterChange();
        return;
      }
      this.closeWith(conn, 'full');
      return;
    }
    // A lobby seat that was open: the page is seated as a newcomer (its own seat was not kept for
    // it, for example after the lobby's hold ran out); its welcome says so.
    info.newSeat = r.phase === 'lobby' && r.seats[seat]?.kind === 'open';
    this.attach(conn, info, seat, name);
    this.afterChange();
  }

  /**
   * The seat for a hello, in this order: (1) a known token; (2) the hinted seat, if it is an
   * away player seat with that name; (3) any away player seat with that name; (4) a seat with that
   * name whose link has been silent for NAME_TAKEOVER_SILENT_MS; (5) in the lobby, the first open
   * seat. The host's own seat is never taken by name. A player the host
   * removed is not barred: they come back like anyone returning (by token or by name).
   */
  private findSeat(token: string, hint: number | undefined, name: string, playHere = false): number | null {
    const r = this.room;
    const known = this.tokens.get(token);
    if (known !== undefined) {
      const s = r.seats[known];
      const holder = this.seatConn.get(known);
      const heldByOther = holder !== undefined && this.conns.get(holder)?.token !== token;
      if (s && !heldByOther && (s.kind === 'human' || (r.phase === 'lobby' && s.kind === 'open'))) {
        return known;
      }
      // "Play here" on a page whose seat the same person took over from another browser: this
      // device held the seat, and the seat still has the name it played under.
      if (s && heldByOther && playHere && s.kind === 'human' && sameName(s.name, name) && this.nameTakenFrom.get(known) === token) return known;
      if (token !== this.hostToken) this.tokens.delete(token);
    }
    const awayMatch = (i: number): boolean => {
      const s = r.seats[i];
      return !!s && s.kind === 'human' && !s.connected && i !== r.hostSeat && sameName(s.name, name);
    };
    if (hint !== undefined && awayMatch(hint)) return hint;
    const byName = r.seats.find(s => awayMatch(s.index));
    if (byName) return byName.index;
    // The same person back from another browser (another device token) while their old link still
    // looks open: a seat with their name whose link has been silent for NAME_TAKEOVER_SILENT_MS. A
    // link that still beats is never taken, so two people of the same name keep their own seats.
    // (There is no default player name in this game: a name is always typed.)
    const silent = r.seats.find(s => {
      if (s.kind !== 'human' || !s.connected || s.index === r.hostSeat || !sameName(s.name, name)) return false;
      const holder = this.seatConn.get(s.index);
      return !!holder && !this.localConns.has(holder) && (holder.silentMs?.() ?? 0) >= NAME_TAKEOVER_SILENT_MS;
    });
    if (silent) return silent.index;
    return r.phase === 'lobby' ? firstOpenSeat(r) : null;
  }

  // --- Previews (preview.ts): passed on, never stored ----------------------------------

  /** True when the player on `conn` may show this preview (or take one away: null) for move number `seq` now. */
  private peekAllowed(conn: Conn, info: ConnInfo, seq: number, p: Preview | null): boolean {
    const r = this.room;
    const seat = info.seat;
    if (info.token === null || seat === null || this.seatConn.get(seat) !== conn) return false;
    if (r.phase !== 'playing' || r.hold || introPending(r) || !r.game || seq !== r.seq) return false;
    const s = r.seats[seat];
    if (!s || s.kind !== 'human' || s.autopilot) return false;
    return mayPreview(r.game, seat, p?.k ?? null);
  }

  private onPeek(conn: Conn, info: ConnInfo, raw: unknown): void {
    const msg = parseClientMsg(raw);
    if (!msg || msg.t !== 'peek' || !this.peekAllowed(conn, info, msg.seq, msg.p)) return;
    let relay = this.peeks.get(conn);
    if (!relay) { relay = { last: -Infinity, next: null, timer: null }; this.peeks.set(conn, relay); }
    relay.next = { seq: msg.seq, p: msg.p };
    if (relay.timer !== null) return; // the latest goes when the timer fires
    const wait = relay.last + PREVIEW_INTERVAL_MS - this.sched.now();
    if (wait <= 0) { this.relayPeek(conn); return; }
    relay.timer = this.timer(() => {
      const r = this.peeks.get(conn);
      if (!r) return;
      r.timer = null;
      this.relayPeek(conn);
    }, wait);
  }

  /** Pass the held preview of `conn` on to everyone else, if it is still for the current move. */
  private relayPeek(conn: Conn): void {
    const relay = this.peeks.get(conn);
    const info = this.conns.get(conn);
    const next = relay?.next;
    if (!relay || !next) return;
    relay.next = null;
    if (!info || info.seat === null || !this.peekAllowed(conn, info, next.seq, next.p)) return;
    relay.last = this.sched.now();
    const msg: HostMsg = { t: 'peek', seat: info.seat, seq: next.seq, p: next.p };
    for (const [other, o] of this.conns) {
      if (other !== conn && o.token !== null) this.send(other, msg);
    }
  }

  private dropPeeks(conn: Conn): void {
    const relay = this.peeks.get(conn);
    if (relay?.timer != null) this.sched.clearTimeout(relay.timer);
    this.peeks.delete(conn);
  }

  /** The move number moved on: previews held back for an older one are forgotten. */
  private forgetOldPeeks(): void {
    for (const relay of this.peeks.values()) {
      if (relay.next && relay.next.seq !== this.room.seq) relay.next = null;
    }
  }

  private onClose(conn: Conn): void {
    this.dropPeeks(conn);
    this.chatLimits.delete(conn);
    const info = this.conns.get(conn);
    this.conns.delete(conn);
    this.welcomes.delete(conn);
    if (!info || this.disposed) return;
    if (info.waitingId !== null) {
      const id = info.waitingId;
      this.room = { ...this.room, waiting: this.room.waiting.filter(w => w.id !== id) };
      this.afterChange();
      return;
    }
    if (info.seat === null || this.seatConn.get(info.seat) !== conn) return;
    this.seatConn.delete(info.seat);
    // (The guard checks the room code a little later: a player's link closing may mean ours is gone.)
    if (info.seat !== this.room.hostSeat) this.leaseEvents?.seatLinkClosed();
    this.markLeft(info.seat, info.bye);
    this.afterChange();
  }

  // --- Chat (chat.ts): to everyone, in every phase; never a move ------------------------

  /**
   * A chat message from `conn`. The sender is whoever holds the connection: a seated person (their
   * seat and its name) or a waiting visitor (no seat, their shown name); nothing in the message
   * says who it is from. Empty after cleaning: ignored without an answer. More than the rate limit
   * allows: refused (CHAT_TOO_FAST) and not kept.
   */
  private onChat(conn: Conn, info: ConnInfo, raw: string, id: string | null): void {
    const text = cleanChatText(raw);
    if (!text) return;
    const r = this.room;
    let sender: { seat: number | null; name: string } | null = null;
    if (info.seat !== null && this.seatConn.get(info.seat) === conn) {
      const s = r.seats[info.seat];
      if (s?.kind === 'human') sender = { seat: s.index, name: s.name || `Seat ${s.index + 1}` };
    } else if (info.waitingId !== null) {
      const w = r.waiting.find(x => x.id === info.waitingId);
      if (w) sender = { seat: null, name: w.name };
    }
    if (!sender) { this.nope(conn, id, err('NO_SEAT', 'You are not in this room.')); return; }
    let limit = this.chatLimits.get(conn);
    if (!limit) { limit = new ChatRateLimit(); this.chatLimits.set(conn, limit); }
    const now = this.realClock.now(); // the time of day (the host clock stands still while held)
    if (!limit.take(now)) { this.nope(conn, id, err('CHAT_TOO_FAST', 'You are sending messages too quickly.')); return; }
    const name = cleanChatName(sender.name) || (sender.seat === null ? 'Guest' : `Seat ${sender.seat + 1}`);
    const entry: ChatEntry = { id: nextChatId(r.chat), seat: sender.seat, name, text, at: Math.round(now) };
    this.room = { ...r, chat: appendChat(r.chat, entry) };
    this.afterChange({ conn, id });
  }

  // --- The introduction before the first move (Room.introWait): never a move -------------

  /**
   * A player finished (or skipped) the introduction: their seat stops waiting. Anything else (the
   * room is not held, the sender has no seat or it is not waiting) is answered with the room as it
   * is, so the sender's request ends, and changes nothing.
   */
  private onIntroDone(conn: Conn, info: ConnInfo, id: string | null): void {
    const seat = info.seat;
    const mine = seat !== null && this.seatConn.get(seat) === conn;
    if (!mine || !this.leaveIntro([seat])) { this.sendRoom(conn, id); return; }
    this.afterChange({ conn, id });
  }

  /**
   * Take seats out of the wait for the introduction ('all': every seat). When none is left, the
   * field goes, a table-wide line says the game begins, and whatever the wait held back starts on
   * the next afterChange (bots, timers); the away countdown of a player who left meanwhile starts
   * now, as when a held game continues. Returns true when the room changed. seq, the game, the
   * journal and the dice are never touched.
   */
  private leaveIntro(seats: readonly number[] | 'all'): boolean {
    const wait = this.room.introWait;
    if (!wait) return false;
    const rest = seats === 'all' ? [] : wait.filter(s => !seats.includes(s));
    if (rest.length === wait.length && rest.length > 0) return false;
    for (const s of wait) if (!rest.includes(s)) this.clearIntroReturn(s);
    if (rest.length > 0) {
      this.room = { ...this.room, introWait: rest };
      return true;
    }
    this.clearIntroReturn('all');
    this.room = withoutIntroWait(this.room);
    this.note(null, INTRO_DONE_TEXT);
    const now = this.sched.now();
    this.room = {
      ...this.room,
      seats: this.room.seats.map(s => (s.kind === 'human' && !s.connected && !s.autopilot ? { ...s, awaySince: now } : s)),
    };
    for (const s of this.room.seats) if (s.kind === 'human' && !s.connected) this.armAway(s.index);
    return true;
  }

  /**
   * After a hand-over during the wait: take `seat` out of the list if its player has not reconnected
   * within the away grace time (settings.awayGraceMs, under either away rule; 0: at once, on the next
   * tick). The normal end of the wait follows when the list empties.
   */
  private armIntroReturn(seat: number): void {
    if (this.introReturnTimers.has(seat)) return;
    this.introReturnTimers.set(seat, this.timer(() => {
      this.introReturnTimers.delete(seat);
      if (!introPending(this.room) || this.room.seats[seat]?.connected) return;
      if (this.leaveIntro([seat])) this.afterChange();
    }, Math.max(0, this.room.settings.awayGraceMs)));
  }

  private clearIntroReturn(seat: number | 'all'): void {
    for (const s of seat === 'all' ? [...this.introReturnTimers.keys()] : [seat]) {
      const h = this.introReturnTimers.get(s);
      if (h === undefined) continue;
      this.sched.clearTimeout(h);
      this.introReturnTimers.delete(s);
    }
  }

  // --- Moves -----------------------------------------------------------------------

  private onAct(conn: Conn, info: ConnInfo, msg: Extract<ClientMsg, { t: 'act' }>): void {
    const seat = info.seat;
    if (seat === null) { this.nope(conn, msg.id, err('NO_SEAT', 'You do not have a seat in this game.')); return; }
    const r = this.room;
    // Already applied (the reply was lost): acknowledge with the current room, apply nothing.
    if (r.recent.some(x => x.seat === seat && x.id === msg.id)) { this.sendRoom(conn, msg.id); return; }
    // Only the known fields of a move are kept (see normalize.ts); anything else is refused.
    const read = r.phase === 'playing' && r.game ? normalizeAction(msg.action) : null;
    // A re-sent move that never arrived is only applied if nothing happened in between; in a round
    // end taken together (#61) also when only round-end moves were made since it was sent (the
    // others' moves do not touch it): it is then judged as a new move (still listed for this seat).
    if (msg.resend && msg.seq !== r.seq && !this.resendStillFits(msg.seq, read)) {
      this.nope(conn, msg.id, err('STALE', 'The game moved on; that move was not applied.'));
      return;
    }
    if (r.phase !== 'playing' || !r.game) { this.nope(conn, msg.id, err('NOT_PLAYING', 'No game is in progress.')); return; }
    if (r.hold) { this.nope(conn, msg.id, err('ON_HOLD', 'The game is paused until the host continues it.')); return; }
    if (introPending(r)) { this.nope(conn, msg.id, err('INTRO_PENDING', INTRO_PENDING_TEXT)); return; }
    if (isPaused(r)) { this.nope(conn, msg.id, err('PAUSED', PAUSED_TEXT)); return; }
    // The host's own move while it is isolated without a lease: its copy may have been replaced by
    // another player's take-over, where the move would be thrown away; it waits for the connection.
    // It waits for the answer: applied on 'held', refused if no check can tell (refuseParked).
    if (this.localConns.has(conn) && this.wake.leaseMissing) {
      if (!this.leaseEvents) { this.nope(conn, msg.id, err('HOST_OFFLINE', HOST_OFFLINE_TEXT)); return; }
      this.parked.push({ conn, info, msg });
      this.leaseEvents.needLease(true);
      return;
    }
    if (this.localConns.has(conn)) this.leaseEvents?.activity();

    const game = r.game;
    if (!read) { this.nope(conn, msg.id, err('BAD_ACTION', 'That move could not be read.')); return; }
    let action: Action = read;
    // In a round end taken together every seat that has not finished makes its own round-end moves
    // (#61). The seat that sent the move is its player: `by` is filled in from the seat, and a move
    // naming anyone else is refused.
    const together = togetherRoundEnd(game);
    if (together && isRoundEndAction(action)) {
      if (action.by !== undefined && action.by !== seat) {
        this.nope(conn, msg.id, err('NOT_YOUR_MOVE', 'That move is not yours to make.'));
        return;
      }
      action = { ...action, by: seat as PlayerId };
    }
    let ownChoice = false;
    // A discard over the hand limit (#62) is made by its player on anyone's turn, only for themselves:
    // `by` is the sending seat (a move naming anyone else is refused). It must be listed for them.
    if (action.type === 'DISCARD_CARD') {
      if (action.by !== undefined && action.by !== seat) {
        this.nope(conn, msg.id, err('NOT_YOUR_MOVE', 'That move is not yours to make.'));
        return;
      }
      action = { ...action, by: seat as PlayerId };
      ownChoice = true;
    }
    if (action.type === 'OPERATE_BUILDING' || action.type === 'SKIP_FACTORY_ROLL') {
      if (game.phase === 'actions') {
        // An activated factory is answered by its owner, on anyone's turn, and only for themselves.
        action = { ...action, ownerId: seat as PlayerId };
        const pieceId = action.pieceId;
        ownChoice = game.pendingFactoryOps.some(e => e.pieceId === pieceId && e.ownerId === seat);
      } else {
        // Elsewhere the active player operates: no owner field is taken from the sender (what
        // they supply through their input teleporter is kept: it is their choice). The player a
        // round-end move names (`by`, #61) is kept: the move must then be listed for the sender.
        const by = action.type === 'OPERATE_BUILDING' && action.by !== undefined ? { by: action.by } : {};
        // (In a round end taken together `by` is the sender's seat, set above.)
        action = action.type === 'OPERATE_BUILDING' && action.supply !== undefined
          ? { type: action.type, pieceId: action.pieceId, supply: action.supply, ...by }
          : { type: action.type, pieceId: action.pieceId, ...by };
      }
    }
    if (!ownChoice && !(together && isRoundEndAction(action)) && activeSeat(game) !== seat) {
      this.nope(conn, msg.id, err('NOT_YOUR_TURN', 'It is not your turn.'));
      return;
    }
    const res = this.applyMove(seat, action, msg.id, 'human');
    if (!res.ok) { this.nope(conn, msg.id, res.error); return; }
    this.afterChange({ conn, id: msg.id });
  }

  /**
   * Whether a re-sent move, first sent at move number `seq`, may still be judged now although
   * other moves were made since: in a round end taken together, for a round-end move, when every
   * move since `seq` is a round-end move of this same round end (each names its player, `by`,
   * which only round-end moves of a round end taken together do). A move already applied is caught
   * before this by its id (room.recent).
   */
  private resendStillFits(seq: number | undefined, action: Action | null): boolean {
    const g = this.room.game;
    const j = this.moveJournal;
    if (seq === undefined || !action || !isRoundEndAction(action) || !togetherRoundEnd(g) || !j) return false;
    if (seq > this.room.seq || seq < journalFrom(j) || journalEnd(j) !== this.room.seq) return false;
    return movesAfter(j, seq).every(m => isRoundEndAction(m) && m.by !== undefined);
  }

  /** Apply one move for `seat`. Rolls the dice itself. On refusal nothing changes. */
  // `preface`: a log line that explains the move and comes before its own lines (a time limit ran out).
  private applyMove(seat: number, action: Action, id: string | null, source: MoveSource, preface?: string): MoveResult {
    const r = this.room;
    const game = r.game;
    if (!game) return { ok: false, error: err('NOT_PLAYING', 'No game is in progress.') };
    // Nothing moves while the game waits for the introduction (bots and timers are held back too).
    if (introPending(r)) return { ok: false, error: err('INTRO_PENDING', INTRO_PENDING_TEXT) };
    // Nor while a solo game is paused: no move of the player's, a bot's or a time limit's.
    if (isPaused(r)) return { ok: false, error: err('PAUSED', PAUSED_TEXT) };
    // Bots and timers too: only a well-formed move is applied and kept in the journal.
    const clean = normalizeAction(action);
    if (!clean) return { ok: false, error: err('BAD_ACTION', 'That move could not be read.') };
    action = clean;
    let diceRng = r.diceRng;
    if (action.type === 'ROLL_DICE') {
      const [dice, next] = rollDice(diceRng, game.mineCount);
      action = { type: 'ROLL_DICE', rolls: dice };
      diceRng = next;
    }
    let res: ReturnType<typeof applyAction>;
    try {
      res = applyAction(game, action);
    } catch {
      return { ok: false, error: err('BAD_ACTION', 'That move could not be read.') };
    }
    if (!res.ok) return { ok: false, error: { code: res.error.code, message: res.error.message } };
    // A player's move must also be one the move list offers them (the interface only ever sends
    // those). The engine's own refusal comes first, for its more specific reason; a move the
    // engine would take but the list does not offer is refused here and changes nothing.
    // (Host-filled fields are not compared: the dice of a roll, the owner of an answer.)
    if (source === 'human' && !isListedMove(game, seat as PlayerId, action)) {
      return { ok: false, error: err('NOT_LISTED', 'That move is not available right now.') };
    }
    // In a round end taken together (#61) a bot's or a timer's round-end move must name the seat it
    // is made for and be listed for it, as a person's is: the engine would otherwise accept a move
    // made for another player.
    if (source !== 'human' && togetherRoundEnd(game) && isRoundEndAction(action)
      && (action.by !== seat || !isListedMove(game, seat as PlayerId, action))) {
      return { ok: false, error: err('NOT_LISTED', 'That move is not available right now.') };
    }
    // A bot's or a timer's discard (#62) likewise names the seat it is made for.
    if (source !== 'human' && action.type === 'DISCARD_CARD' && (action.by !== seat || !isListedMove(game, seat as PlayerId, action))) {
      return { ok: false, error: err('NOT_LISTED', 'That move is not available right now.') };
    }

    const after = res.state;
    const seq = r.seq + 1;
    const names = (s: number): string => this.seatName(s);
    const log: LogEntry[] = [...(preface ? [{ seq, seat, text: preface }] : []), { seq, seat, text: describeAction(game, action, this.seatName(seat), after, names) }];
    // A card onto the discard pile, or a later move that carries one out: the record of card plays.
    const cardPlays = nextCardPlays(r.cardPlays, game, action, after, seq, seat, names);
    // The end of a round and the start of the next get lines of their own.
    for (const text of roundLines(game, after, names)) log.push({ seq, seat: null, text });
    // A Mine that dropped waits to be placed: said once (the line of a card that dropped it may say it).
    const dropped = mineDropText(game, after);
    if (dropped !== null && !log.some(l => l.text.includes(dropped.replace(/\.$/, '')))) log.push({ seq, seat: null, text: dropped });
    const events = moveEvents(game, after, action, seat);
    let phase = r.phase;
    if (after.gameOver) {
      phase = 'finished';
      events.push({ kind: 'gameOver', winner: after.winner, tied: [...after.tiedWinners], reason: after.gameOverReason });
      log.push({ seq, seat: null, text: this.gameOverText(after.winner, after.tiedWinners, after.gameOverReason, after.playerCount) });
    }
    this.room = {
      ...r,
      game: after,
      seq,
      diceRng,
      phase,
      recent: id !== null && source === 'human' ? recordRecent(r.recent, seat, id) : r.recent,
      log: appendLog(r.log, log),
      lastEvents: this.mergeEvents(events),
      ...(cardPlays && cardPlays !== r.cardPlays ? { cardPlays } : {}),
    };
    // The journal records the move exactly as applied, dice included, so it replays without chance.
    if (!this.moveJournal || journalEnd(this.moveJournal) !== r.seq || journalSeed(this.moveJournal) !== game.seed) {
      this.moveJournal = partialJournal(game, r.seq);
    }
    this.moveJournal.moves.push(action);
    this.moveJournal = capJournal(this.moveJournal, after, seq);
    this.burst = true;
    // A move by the player in their own round-end turn re-arms their countdown: what was left of it,
    // and at least the follow-up length (roundEndAfterMoveMs, in updateTimers).
    if (source === 'human' && togetherRoundEnd(game)) {
      // A round end taken together: only this seat's own limit is touched (#61).
      const t = this.seatTimers.get(seat);
      // With no limit running (its claim waited) the next one is a full one.
      if (t) this.seatMoved.set(seat, { round: game.round, left: t.deadline - this.sched.now() });
      else this.seatMoved.delete(seat);
      this.clearSeatTimer(seat);
    } else if (source === 'human' && (game.phase === 'roundEnd' || game.phase === 'cardDeal') && activeSeat(game) === seat) {
      // (Also a piece of a free Overstock Supplies placed between the rounds, #63.)
      const at = this.roundEndTimer !== null ? this.room.roundEndDeadline : null;
      this.roundEndMoved = { key: roundEndTurnKey(game), left: at === null ? 0 : at - this.sched.now() };
      this.clearTimer('roundEnd');
    }
    // A move of the player's own restarts their time limit for each step (the full time again, also
    // after one of their steps ran out: updateTimers re-arms it). An undo is a move too.
    if (source === 'human') {
      if (this.stepSeat === seat) this.clearTimer('step');
      if (this.stepFollowUp?.seat === seat) this.stepFollowUp = null;
    }
    return { ok: true };
  }

  private mergeEvents(events: TableEvent[]): TableEvent[] {
    const all = this.burst ? [...this.room.lastEvents, ...events] : events;
    return all.length > EVENTS_CAP ? all.slice(all.length - EVENTS_CAP) : all;
  }

  // --- Commands --------------------------------------------------------------------

  /** Handle a non-move command. Returns a refusal, or null after applying it. */
  private command(conn: Conn, info: ConnInfo, msg: Exclude<ClientMsg, { t: 'hello' | 'act' | 'sync' | 'journal' | 'chat' | 'introDone' }>): WireError | null {
    const r = this.room;
    const done = (): null => {
      this.afterChange({ conn, id: msg.id ?? null });
      return null;
    };
    const mySeat = info.seat === null ? undefined : r.seats[info.seat];

    switch (msg.t) {
      case 'ready':
        if (r.phase !== 'lobby') return err('NOT_IN_LOBBY', 'The game has already started.');
        if (!mySeat || mySeat.kind !== 'human') return err('NO_SEAT', 'You do not have a seat.');
        this.patchSeat(mySeat.index, { ready: msg.ready });
        return done();

      case 'color': {
        if (r.phase !== 'lobby') return err('NOT_IN_LOBBY', 'The game has already started.');
        if (!mySeat || mySeat.kind !== 'human') return err('NO_SEAT', 'You do not have a seat.');
        // A colour held by another player is taken; one held by an open or bot seat is swapped.
        const holder = r.seats.find(s => s.index !== mySeat.index && s.color === msg.color);
        if (holder?.kind === 'human') return err('COLOR_TAKEN', 'Another player already uses that color.');
        if (holder) this.patchSeat(holder.index, { color: mySeat.color });
        this.patchSeat(mySeat.index, { color: msg.color });
        return done();
      }

      case 'autopilot':
        // A player may take their own seat back from the bot; everything else is the host's call.
        if (!this.isHost(info) && mySeat && mySeat.index === msg.seat && !msg.on && mySeat.kind === 'human') {
          this.clearAway(mySeat.index);
          this.patchSeat(mySeat.index, { autopilot: false, botId: null });
          if (r.phase !== 'lobby') this.note(mySeat.index, `${mySeat.name} plays their own seat again.`);
          return done();
        }
        break;
    }

    if (!this.isHost(info)) return err('NOT_HOST', 'Only the host can do that.');

    switch (msg.t) {
      case 'cfg': {
        const next = mergeSettings(r.settings, msg.settings);
        if (!next) return err('BAD_SETTINGS', 'Those settings are not valid.');
        if (r.phase !== 'lobby') {
          // During a game only the bot speed (it applies from the next bot move) and the look of the
          // board may change. While a resumed game waits for the host (on hold, no timer runs), the
          // three timers may change too.
          const changeable = r.hold ? HELD_SETTINGS : PLAY_SETTINGS;
          if (Object.keys(msg.settings).some(k => !changeable.includes(k))) return err('NOT_IN_LOBBY', 'Settings can only change in the lobby.');
          this.room = { ...r, settings: next };
          // A new look alone does not start a bot's pause again.
          if (msg.settings.botSpeed !== undefined) this.clearTimer('bot');
          return done();
        }
        let seats: Seat[] | null = r.seats;
        if (next.playerCount !== r.settings.playerCount) {
          seats = resizeSeats(r.seats, next.playerCount);
          if (!seats) return err('SEAT_OCCUPIED', 'A player is sitting in a seat that would be removed.');
        }
        // Ready means "I agree to play this game". A change to the game itself (the number of
        // players) asks the other players again; pacing, timers, the away rule and the look do not. The
        // host, who made the change, stays ready.
        const changesGame = next.playerCount !== r.settings.playerCount;
        this.room = { ...r, settings: next, seats: changesGame ? unreadyOthers(seats, r.hostSeat) : seats };
        this.seatWaiting();
        return done();
      }

      case 'setSeat': {
        const seat = r.seats[msg.index];
        if (!seat) return err('BAD_SEAT', 'There is no such seat.');
        if (seat.kind === 'human' && seat.connected) return err('SEAT_OCCUPIED', 'That player is still connected.');
        const bot = botById(msg.botId ?? DEFAULT_BOT_ID);
        if (r.phase === 'lobby') {
          this.clearHold(seat.index);
          this.forgetSeatTokens(seat.index);
          const next: Seat = msg.kind === 'open'
            ? openSeat(seat.index, seat.color)
            : { ...openSeat(seat.index, seat.color), kind: 'bot', botId: bot.id, name: dedupeName(bot.label, namesInUse(r, seat.index)) };
          this.room = { ...r, seats: unreadyOthers(r.seats, r.hostSeat).map(s => (s.index === seat.index ? next : s)) };
          this.seatWaiting();
          return done();
        }
        if (msg.kind === 'open') return err('BAD_SEAT', 'A seat cannot be emptied once the game has started.');
        this.forgetSeatTokens(seat.index);
        this.clearAway(seat.index);
        // A bot seat that still has the name it was given automatically ("Hard Bot", "Hard Bot 2")
        // is renamed after its new kind, by the same rule; a name a person chose is kept.
        const rename = seat.kind === 'bot' && isAutoBotName(seat.name) && botById(seat.botId ?? STAND_IN_BOT).id !== bot.id;
        const name = rename ? dedupeName(bot.label, namesInUse(r, seat.index)) : seat.name;
        this.patchSeat(seat.index, { kind: 'bot', botId: bot.id, name, autopilot: false, awaySince: null, connected: false, ready: false });
        this.note(seat.index, rename ? `${seat.name} is replaced by ${name}.` : `${bot.label} now plays ${seat.name}'s seat.`);
        this.leaveIntro([seat.index]); // a bot seat does not watch the introduction
        return done();
      }

      case 'start': {
        if (r.phase !== 'lobby') return err('NOT_IN_LOBBY', 'The game has already started.');
        if (r.seats.some(s => s.kind === 'open')) return err('SEATS_OPEN', 'Every seat needs a player or a bot.');
        if (r.seats.some(s => s.kind === 'human' && !s.connected)) {
          return err('SEATS_ABSENT', 'A player is not connected. Wait for them, or open their seat or give it to a bot.');
        }
        // Bots are always ready, and a host playing alone with bots can always start.
        if (!onlyHostPlays(r) && r.seats.some(s => s.kind === 'human' && !s.ready)) return err('NOT_READY', 'Every player must be ready.');
        const seed = this.randomSeed() >>> 0;
        const game = createGame(seed, r.settings.playerCount);
        const names = r.seats.map(s => s.name).join(', ');
        // "Start with the introduction": the people at the table (not bots, not a seat on autopilot)
        // watch it first; nothing moves until every one of them has finished (leaveIntro).
        const watching = r.settings.intro === true
          ? r.seats.filter(s => s.kind === 'human' && s.connected && !s.autopilot).map(s => s.index).sort((a, b) => a - b)
          : [];
        this.room = {
          ...r, phase: 'playing', game, seq: 0, diceRng: diceRngFromSeed(seed), cardPlays: [],
          recent: [], lastEvents: [], log: [
            { seq: 0, seat: null, text: `The game begins: ${names}.` },
            { seq: 0, seat: null, text: firstPlayerText(game, r.seats) },
          ],
          ...(watching.length > 0 ? { introWait: watching } : {}),
        };
        this.moveJournal = fullJournal(seed, r.settings.playerCount);
        this.roundEndMoved = null;
        return done();
      }

      case 'resume': {
        if (r.phase === 'lobby') return err('NOT_PLAYING', 'There is no game to continue.');
        if (r.hold) {
          const now = this.sched.now();
          this.room = {
            ...r, hold: false,
            seats: r.seats.map(s => (s.kind === 'human' && !s.connected ? { ...s, awaySince: now } : s)),
          };
          this.note(null, 'The host continued the game.');
          for (const s of this.room.seats) if (s.kind === 'human' && !s.connected) this.armAway(s.index);
        }
        return done();
      }

      case 'assign': {
        const visitor = r.waiting.find(w => w.id === msg.waitingId);
        const target = [...this.conns].find(([, i]) => i.waitingId === msg.waitingId);
        if (!visitor || !target) return err('NOT_WAITING', 'That person is no longer waiting.');
        const seat = r.seats[msg.seat];
        if (!seat) return err('BAD_SEAT', 'There is no such seat.');
        if (seat.kind === 'human' && seat.connected) return err('SEAT_OCCUPIED', 'That player is still connected.');
        this.seatVisitor(target[0], target[1], seat.index);
        return done();
      }

      case 'autopilot': {
        const seat = r.seats[msg.seat];
        if (!seat || seat.kind !== 'human') return err('BAD_SEAT', 'Only a player seat can be put on autopilot.');
        this.clearAway(seat.index);
        this.patchSeat(seat.index, { autopilot: msg.on, botId: msg.on ? seatBotId(seat) : null });
        if (r.phase !== 'lobby') {
          this.note(seat.index, msg.on ? `A bot now plays for ${seat.name}.` : `${seat.name} plays their own seat again.`);
        }
        if (msg.on) this.leaveIntro([seat.index]); // a seat on autopilot does not watch the introduction
        return done();
      }

      case 'introSkipAll':
        // The host starts the game now for everyone still watching the introduction (nothing to do
        // when the game is not waiting).
        this.leaveIntro('all');
        return done();

      case 'botLevel': {
        // Only the levels the lobby offers; never a bot from outside BOT_TYPES.
        const bot = BOT_TYPES.find(b => b.id === msg.botId);
        if (!bot) return err('BAD_BOT', 'That is not one of the bot levels.');
        const seat = r.seats[msg.seat];
        const role = botRoleOf(r, seat);
        if (!seat || !role) return err('BAD_SEAT', 'No bot plays that seat.');
        if (seatBotId(seat) === bot.id) return done(); // already that level
        // The bot reads its seat's level when it moves (botStep), so a move already scheduled is made
        // by the new level, once. A bot that found no move gets another try at the new level.
        this.botStalledAt = null;
        if (role !== 'bot') {
          // A player's seat keeps the player's name; the level lasts until they come back.
          this.patchSeat(seat.index, { botId: bot.id });
          const a = articled(bot.label);
          this.note(seat.index, role === 'away' ? `${a} will play for ${seat.name} if they do not return in time.` : `${a} now plays for ${seat.name}.`);
          return done();
        }
        // A bot seat with the name it was given automatically is renamed after its level, as in the
        // lobby; a name a person chose (a player's seat given to a bot) is kept.
        const rename = isAutoBotName(seat.name);
        const name = rename ? dedupeName(bot.label, namesInUse(r, seat.index)) : seat.name;
        if (r.phase === 'lobby') {
          // As any change of seats in the lobby: the other players are asked to be ready again.
          this.room = { ...r, seats: unreadyOthers(r.seats, r.hostSeat) };
          this.patchSeat(seat.index, { botId: bot.id, name });
          return done();
        }
        this.patchSeat(seat.index, { botId: bot.id, name });
        this.note(seat.index, rename ? `The host changed ${seat.name} to ${name}.` : `${articled(bot.label)} now plays for ${seat.name}.`);
        return done();
      }

      case 'kick': {
        // Removing a player is not a ban: they may join again like anyone returning.
        const seat = r.seats[msg.seat];
        if (!seat || seat.kind !== 'human' || seat.index === r.hostSeat) return err('BAD_SEAT', 'That seat cannot be removed.');
        // The page that last held the seat may not take it back by itself, also when its link is
        // already down (an away player, a held lobby seat): its own reconnect is told it was removed.
        this.removedSeats.add(seat.index);
        const lastPage = this.seatPages.get(seat.index);
        if (lastPage) this.removedPages.add(lastPage);
        this.seatPages.delete(seat.index);
        this.nameTakenFrom.delete(seat.index);
        const conn = this.seatConn.get(seat.index);
        if (conn) {
          const page = this.conns.get(conn)?.page;
          if (page) this.removedPages.add(page);
          this.seatConn.delete(seat.index);
          this.closeWith(conn, 'kicked');
        }
        if (r.phase === 'lobby') {
          // The seat opens for someone else; the device that held it may join again as a newcomer.
          this.clearHold(seat.index);
          this.forgetSeatTokens(seat.index);
          this.patchSeat(seat.index, openSeat(seat.index, seat.color));
          this.seatWaiting();
        } else {
          // During a game the seat looks like one whose player left and whose grace period already
          // ran out, whatever the away rule: a bot plays it at once, until the player returns. The
          // device token still points here, so the same device (or the same name) gets it back.
          this.clearAway(seat.index);
          this.patchSeat(seat.index, {
            connected: false, ready: false, awaySince: seat.awaySince ?? this.sched.now(), autopilot: true, botId: seatBotId(seat),
          });
          this.note(seat.index, `${seat.name} was removed by the host; a bot plays their seat.`);
          this.leaveIntro([seat.index]);
        }
        return done();
      }
    }
    return null;
  }

  // --- Seats and connections -------------------------------------------------------

  private isHost(info: ConnInfo): boolean {
    return info.token === this.hostToken && info.seat !== null && info.seat === this.room.hostSeat;
  }

  /** Put a connection in a seat (reattaching a returning player, or seating a newcomer). */
  private attach(conn: Conn, info: ConnInfo, seat: number, name: string, rename = false): void {
    const old = this.seatConn.get(seat);
    if (old && old !== conn) {
      // The same seat connected again: from another page (another tab of the device, the same person
      // in another browser), which takes it over; or from the same page joining again by itself after
      // its link went quiet (clientSession.ts), which nobody needs to hear about.
      // Another device (another token) taking the seat is the same person by name: the page that
      // loses it is told someone joined under its name from another device, not "another tab".
      const oldInfo = this.conns.get(old);
      const why: ClosedWhy = oldInfo?.token != null && info.token !== null && oldInfo.token !== info.token ? 'name-taken' : 'replaced';
      if (why === 'name-taken' && oldInfo?.token != null) {
        // The device that held the seat may take it back with "play here", by its token at once; the
        // device that took it may not take it back again that way once it has lost it.
        if (this.nameTakenFrom.get(seat) === info.token) this.nameTakenFrom.delete(seat);
        else this.nameTakenFrom.set(seat, oldInfo.token);
      }
      const oldPage = oldInfo?.page ?? null;
      if (oldPage !== null && oldPage === info.page) {
        // A second link from the same page (it joined again quietly, or one join opened two links):
        // the new one simply takes over. The old one is forgotten without a word: a "replaced"
        // notice would reach the very page that has just been let in.
        this.forgetConn(old);
      } else {
        if (oldPage !== null) this.displacedPages.set(oldPage, why);
        this.closeWith(old, why);
      }
    }
    this.seatConn.set(seat, conn);
    this.removedSeats.delete(seat); // (a removed player who joined again counts again)
    info.seat = seat;
    if (info.page !== null) this.seatPages.set(seat, info.page);
    if (info.token !== null) this.tokens.set(info.token, seat);
    this.clearAway(seat);
    this.clearHold(seat);
    this.clearIntroReturn(seat); // back in time: still watching the introduction
    this.welcomes.add(conn);

    const r = this.room;
    const s = r.seats[seat]!;
    if (r.phase === 'lobby' || rename) {
      const keep = s.kind === 'human' && sameName(s.name, name);
      // The same player back in their own seat (still connected elsewhere, or held while their link
      // was closed) keeps their Ready; a newcomer starts not ready.
      this.patchSeat(seat, {
        kind: 'human', name: keep ? s.name : dedupeName(name, namesInUse(r, seat)),
        connected: true, ready: keep && !rename ? s.ready : false, awaySince: null, autopilot: false, botId: null,
      });
    } else {
      const wasAway = !s.connected;
      // Under "wait for the player" the step limit waited for them: it starts again with the full time.
      if (wasAway && r.settings.awayPolicy === 'wait' && this.stepFollowUp?.seat === seat) this.stepFollowUp = null;
      this.patchSeat(seat, { connected: true, awaySince: null, autopilot: false, botId: null });
      if (wasAway) this.note(seat, `${s.name} is back.`);
    }
  }

  /**
   * Seat a waiting visitor: the host's `assign` (a new person takes the seat, under their own
   * name), or an automatic match by name (the same person returning; the seat keeps its name).
   */
  private seatVisitor(conn: Conn, info: ConnInfo, seat: number, samePerson = false): void {
    const visitor = this.room.waiting.find(w => w.id === info.waitingId);
    if (!visitor) return;
    info.waitingId = null;
    this.room = { ...this.room, waiting: this.room.waiting.filter(w => w.id !== visitor.id) };
    this.forgetSeatTokens(seat);
    if (samePerson) {
      this.attach(conn, info, seat, info.name);
      return;
    }
    this.attach(conn, info, seat, visitor.name, true);
    if (this.room.phase !== 'lobby') this.note(seat, `${this.seatName(seat)} takes over seat ${seat + 1}.`);
  }

  /** A waiting visitor's connection, chosen by the name they gave in `hello`. */
  private waitingConn(pred: (helloName: string) => boolean): [Conn, ConnInfo] | null {
    for (const w of this.room.waiting) {
      const entry = [...this.conns].find(([, i]) => i.waitingId === w.id);
      if (entry && pred(entry[1].name)) return entry;
    }
    return null;
  }

  /** In the lobby, waiting visitors fill seats that open up. */
  private seatWaiting(): void {
    if (this.room.phase !== 'lobby') return;
    for (;;) {
      const open = firstOpenSeat(this.room);
      const visitor = open === null ? null : this.waitingConn(() => true);
      if (open === null || !visitor) return;
      this.seatVisitor(visitor[0], visitor[1], open);
    }
  }

  /** A seated player's connection went away (`onPurpose`: they said `bye` first). */
  private markLeft(seat: number, onPurpose = false): void {
    const r = this.room;
    const s = r.seats[seat];
    if (!s) return;
    if (r.phase === 'lobby') {
      if (seat === r.hostSeat) {
        // The host's seat is kept for the host to come back to.
        this.patchSeat(seat, { connected: false, ready: false });
        return;
      }
      // Held for the same device for LOBBY_HOLD_MS (a phone that switched apps for a moment): shown
      // as not connected, keeping its name and Ready. When the hold runs out the seat opens.
      if (s.kind === 'human' && !onPurpose) {
        this.patchSeat(seat, { connected: false });
        this.armHold(seat);
        return;
      }
      this.openHeldSeat(seat);
      return;
    }
    if (s.kind !== 'human') return;
    this.patchSeat(seat, { connected: false, ready: false, awaySince: s.awaySince ?? this.sched.now() });
    this.note(seat, `${s.name} left the table.`);
    // A player who leaves stops waiting for the introduction; coming back does not restart it.
    this.leaveIntro([seat]);
    // Someone already waiting under this seat's name (a second device) takes it at once.
    const visitor = seat === r.hostSeat ? null : this.waitingConn(n => sameName(n, s.name));
    if (visitor) { this.seatVisitor(visitor[0], visitor[1], seat, true); return; }
    this.armAway(seat);
  }

  /** In the lobby, hold a seat whose link closed; open it when LOBBY_HOLD_MS ends with nobody back. */
  private armHold(seat: number): void {
    this.clearHold(seat);
    this.holdTimers.set(seat, this.deadline(() => {
      this.holdTimers.delete(seat);
      const s = this.room.seats[seat];
      if (this.room.phase !== 'lobby' || !s || s.kind !== 'human' || s.connected || seat === this.room.hostSeat) return;
      this.openHeldSeat(seat);
      this.afterChange();
    }, LOBBY_HOLD_MS));
  }

  private clearHold(seat: number): void {
    const h = this.holdTimers.get(seat);
    if (h !== undefined) { this.sched.clearTimeout(h); this.holdTimers.delete(seat); }
  }

  /** Open a lobby seat for someone else (its device may come back as a newcomer); waiting visitors fill it. */
  private openHeldSeat(seat: number): void {
    const s = this.room.seats[seat];
    if (!s) return;
    this.forgetSeatTokens(seat);
    this.patchSeat(seat, openSeat(seat, s.color));
    this.seatWaiting();
  }

  /** Forget every token pointing at a seat (except the host's own); returns the forgotten tokens. */
  private forgetSeatTokens(seat: number): string[] {
    const out: string[] = [];
    for (const [token, s] of [...this.tokens]) {
      if (s === seat && token !== this.hostToken) { this.tokens.delete(token); out.push(token); }
    }
    return out;
  }

  /** Under the 'bot' away policy, a bot takes an away seat once the grace period ends. */
  private armAway(seat: number): void {
    const r = this.room;
    // Not while a resumed game is on hold, nor while the game waits for the introduction (the
    // countdown starts when that wait ends: leaveIntro).
    if (r.phase !== 'playing' || r.hold || introPending(r) || r.settings.awayPolicy !== 'bot') return;
    const s = r.seats[seat];
    if (!s || s.kind !== 'human' || s.connected || s.autopilot || this.awayTimers.has(seat)) return;
    const takeOver = (): void => {
      const cur = this.room.seats[seat];
      if (!cur || cur.kind !== 'human' || cur.connected || cur.autopilot) return;
      if (this.room.phase !== 'playing' || this.room.hold || introPending(this.room)) return;
      this.patchSeat(seat, { autopilot: true, botId: seatBotId(cur) });
      this.note(seat, `A bot plays for ${cur.name} until they return.`);
    };
    if (r.settings.awayGraceMs <= 0) { takeOver(); return; }
    this.awayTimers.set(seat, this.deadline(() => {
      this.awayTimers.delete(seat);
      takeOver();
      this.afterChange();
    }, r.settings.awayGraceMs));
  }

  private clearAway(seat: number): void {
    const h = this.awayTimers.get(seat);
    if (h !== undefined) { this.sched.clearTimeout(h); this.awayTimers.delete(seat); }
  }

  private patchSeat(index: number, patch: Partial<Seat>): void {
    this.room = { ...this.room, seats: this.room.seats.map(s => (s.index === index ? { ...s, ...patch, index } : s)) };
  }

  private seatName(seat: number): string {
    return this.room.seats[seat]?.name || `Seat ${seat + 1}`;
  }

  private note(seat: number | null, text: string): void {
    this.room = { ...this.room, log: appendLog(this.room.log, [{ seq: this.room.seq, seat, text }]) };
  }

  private gameOverText(winner: number | null, tied: readonly number[], reason: string | null, playerCount: number): string {
    const how = reason === 'tesseracts' ? `with ${tesseractsToWin(playerCount)} Tesseracts` : 'on points';
    if (winner !== null) return `Game over: ${this.seatName(winner)} wins ${how}.`;
    if (tied.length > 0) return `Game over: ${listWords(tied.map(t => this.seatName(t)))} share the win ${how}.`;
    return 'Game over.';
  }

  // --- After every change: bots, timers, save, broadcast ---------------------------

  private afterChange(re?: Reply): void {
    if (this.disposed) return;
    this.updatePresence();
    // (An isolated host without a lease moves nothing: its instant bots wait as its timers do.)
    if (botSpeedOf(this.room.settings) === 'instant' && !this.wake.leaseMissing) this.runBots(BOT_BATCH);
    this.updateTimers();
    this.scheduleBot();
    this.save();
    this.broadcast(re);
    this.burst = false;
    for (const fn of [...this.listeners]) {
      // A listener (the interface) that throws must not undo a change everyone already received.
      try { fn(); } catch (e) {
        // eslint-disable-next-line no-console
        console.error('HostSession: a listener failed', e);
      }
    }
  }

  /** The next seat the host must play with a bot, if any. */
  private nextBotTurn(): BotTurn | null {
    const r = this.room;
    const g = r.game;
    if (r.phase !== 'playing' || r.hold || introPending(r) || isPaused(r) || !g || g.gameOver) return null;
    // A hand over the limit (#62) comes first: a bot-played seat discards, on anyone's turn; while
    // only people are choosing, nobody else moves.
    const over = playersOverHandLimit(g);
    if (over.length > 0) {
      const seat = over.find(p => isBotControlled(r.seats[p]));
      return seat === undefined ? null : { seat, pendingPieceId: null };
    }
    for (const e of g.pendingFactoryOps) {
      if (isBotControlled(r.seats[e.ownerId])) return { seat: e.ownerId, pendingPieceId: e.pieceId };
    }
    if (g.pendingFactoryOps.length > 0) return null; // people are still choosing
    // A round end taken together (#61): every bot-played seat with a move to make acts, not only the
    // pointer; the earliest in round-end order first, one move per step. A bot-played seat whose
    // claim waits for an earlier player waits ENTIRELY until it no longer does: the claim is not
    // listed meanwhile, so the bot would give it up (finish, or spend its upgrades otherwise),
    // which one at a time it would not have done. This cannot stall: the seat it waits for is earlier
    // and unfinished, a bot that acts first or a person with a time limit.
    if (togetherRoundEnd(g)) {
      const status = roundEndSeats(g);
      const seat = g.turnOrder.find(p => isBotControlled(r.seats[p]) && (status?.seats[p]?.claimWaitsFor ?? null) === null
        && legalActions(g, p).length > 0);
      return seat === undefined ? null : { seat, pendingPieceId: null };
    }
    const a = activeSeat(g);
    if (a !== null && isBotControlled(r.seats[a])) return { seat: a, pendingPieceId: null };
    return null;
  }

  private runBots(limit: number): void {
    for (let i = 0; i < limit; i++) {
      if (this.botStalledAt === this.room.seq) return;
      const turn = this.nextBotTurn();
      if (!turn) return;
      if (!this.botStep(turn)) { this.botStalledAt = this.room.seq; return; }
    }
  }

  /** Bots with a delay play one move per tick; instant bots continue their batch on the next tick. */
  private scheduleBot(): void {
    if (this.botTimer !== null || this.botStalledAt === this.room.seq || !this.nextBotTurn()) return;
    const instant = botSpeedOf(this.room.settings) === 'instant';
    const delay = instant ? 0 : this.botPause();
    this.botTimer = this.timer(() => {
      this.botTimer = null;
      if (!instant) this.runBots(1);
      this.afterChange(); // instant bots play their next run here
    }, delay);
  }

  /** How long the next bot waits, so the previous move can be followed on the table (pacing.ts). */
  private botPause(): number {
    const turn = this.nextBotTurn();
    const g = this.room.game;
    if (!turn || !g) return 0;
    const offTurn = turn.pendingPieceId !== null && activeSeat(g) !== turn.seat;
    return botPauseMs(this.room.settings, lastMoveOf(this.room.lastEvents), offTurn);
  }

  /** One bot move. Falls back to a safe move if the bot fails; false if nothing worked. */
  private botStep(turn: BotTurn): boolean {
    const g = this.room.game!;
    const seat = turn.seat;
    // A person's seat on autopilot over the hand limit (#62) does not wait: a card drawn at random,
    // as when a person's time runs out (never the stand-in bot's valuation of their cards).
    if (this.room.seats[seat]?.kind === 'human' && playersOverHandLimit(g).includes(seat as PlayerId)) {
      return this.discardAtRandom(seat);
    }
    const bot = botById(this.room.seats[seat]?.botId ?? STAND_IN_BOT).fn;
    let action: Action | null = null;
    try { action = bot(g, seat as PlayerId); } catch { action = null; }
    if (action && this.applyMove(seat, action, null, 'bot').ok) return true;

    if (turn.pendingPieceId !== null) {
      // Skip it; a Power Plant cannot be skipped while it can run, so it runs from its own input
      // with nothing supplied. Never with anything from the inventory.
      const pieceId = turn.pendingPieceId;
      return this.applyMove(seat, { type: 'SKIP_FACTORY_ROLL', pieceId, ownerId: seat as PlayerId }, null, 'bot').ok
        || this.applyMove(seat, { type: 'OPERATE_BUILDING', pieceId, ownerId: seat as PlayerId }, null, 'bot').ok;
    }
    // A discard over the hand limit (#62): the card received last.
    const discard = defaultDiscard(g, seat as PlayerId);
    if (discard) return this.applyMove(seat, discard, null, 'bot').ok;
    if (g.phase === 'roll') return this.applyMove(seat, { type: 'ROLL_DICE', rolls: [] }, null, 'bot').ok;
    for (const a of legalActions(g, seat as PlayerId)) {
      if (this.applyMove(seat, a, null, 'bot').ok) return true;
    }
    this.note(seat, `The bot for ${this.seatName(seat)} found no move.`);
    return false;
  }

  // --- Timers ----------------------------------------------------------------------

  private clearTimer(which: 'op' | 'roundEnd' | 'bot' | 'step'): void {
    if (which === 'step') {
      if (this.stepTimer !== null) this.sched.clearTimeout(this.stepTimer);
      this.stepTimer = null;
      this.stepKey = null;
      this.stepSeat = null;
    }
    if (which === 'op' && this.opTimer !== null) { this.sched.clearTimeout(this.opTimer); this.opTimer = null; }
    if (which === 'roundEnd' && this.roundEndTimer !== null) {
      this.sched.clearTimeout(this.roundEndTimer);
      this.roundEndTimer = null;
      this.roundEndKey = null;
    }
    if (which === 'roundEnd') for (const seat of [...this.seatTimers.keys()]) this.clearSeatTimer(seat);
    if (which === 'bot' && this.botTimer !== null) { this.sched.clearTimeout(this.botTimer); this.botTimer = null; }
  }

  /** Arm or clear the two default-move timers to match the current state. */
  private updateTimers(): void {
    const r = this.room;
    const g = r.game;
    // No timer runs while a resumed game is on hold, the game waits for the introduction or a solo
    // game is paused.
    const live = r.phase === 'playing' && !r.hold && !introPending(r) && !isPaused(r) && !!g && !g.gameOver;
    const now = this.sched.now();
    const active = activeSeat(g);
    let { opDeadline, roundEndDeadline } = r;

    // Off-turn operate-or-skip: only decisions owed by people (present or away), not by the active player.
    // None runs while a discard over the hand limit (#62) holds everything up: the decision cannot be made then.
    const offTurn = live && playersOverHandLimit(g!).length === 0 && g!.pendingFactoryOps.some(e => e.ownerId !== active && isHumanControlled(r.seats[e.ownerId]));
    const opMs = r.settings.factoryOpTimeoutMs;
    if (offTurn && opMs > 0) {
      if (this.opTimer === null) {
        opDeadline = now + opMs;
        this.opTimer = this.deadline(() => this.onOpTimeout(), opMs);
      }
    } else {
      this.clearTimer('op');
      opDeadline = null;
    }

    // Idle round-end turn of a person: the setting to start with; a move never shortens what is left
    // and leaves at least the follow-up length (roundEndAfterMoveMs).
    const reMs = r.settings.roundEndTimeoutMs;
    let roundEndDeadlines: Array<number | null> | undefined;
    if (live && togetherRoundEnd(g)) {
      // A round end taken together (#61): one limit per seat, below; the single field shows the earliest.
      if (this.roundEndTimer !== null) { this.sched.clearTimeout(this.roundEndTimer); this.roundEndTimer = null; this.roundEndKey = null; }
      roundEndDeadlines = this.updateSeatTimers(g!, reMs, now);
      const running = roundEndDeadlines.filter((d): d is number => d !== null);
      roundEndDeadline = running.length > 0 ? Math.min(...running) : null;
    } else {
      for (const seat of [...this.seatTimers.keys()]) this.clearSeatTimer(seat);
    }
    // While a discard over the hand limit (#62) is due nothing else can be done: the round-end time
    // limit pauses (what was left is kept) and goes on afterwards.
    const discardDue = live && playersOverHandLimit(g!).length > 0;
    const key = !roundEndDeadlines && live && timedTurnOf(g!) && active !== null && isHumanControlled(r.seats[active]) && reMs > 0
      ? roundEndTurnKey(g!) : null;
    if (key !== null && discardDue) {
      if (this.roundEndTimer !== null && this.roundEndKey === key && r.roundEndDeadline !== null) {
        this.roundEndPaused = { key, left: Math.max(1, r.roundEndDeadline - now) };
      }
      this.clearTimer('roundEnd');
      roundEndDeadline = null;
    } else if (key !== null) {
      if (this.roundEndTimer === null || this.roundEndKey !== key) {
        this.clearTimer('roundEnd');
        this.roundEndKey = key;
        const paused = this.roundEndPaused?.key === key ? this.roundEndPaused.left : null;
        this.roundEndPaused = null;
        const ms = paused ?? (this.roundEndMoved?.key === key ? roundEndAfterMoveMs(reMs, this.roundEndMoved.left) : reMs);
        roundEndDeadline = now + ms;
        this.roundEndTimer = this.deadline(() => this.onRoundEndTimeout(), ms);
      }
    } else if (!roundEndDeadlines) {
      this.clearTimer('roundEnd');
      roundEndDeadline = null;
    }

    // A hand over the Leverage limit (#62): each person who must discard has their own time.
    const discardDeadlines = this.updateDiscardTimers(live ? g : null, now);

    // The time limit for each step: whatever else a person owes that no limit above covers.
    const stepDeadline = this.updateStepTimer(live ? g : null, now);

    const deadlinesChanged = JSON.stringify(roundEndDeadlines ?? null) !== JSON.stringify(r.roundEndDeadlines ?? null)
      || JSON.stringify(discardDeadlines ?? null) !== JSON.stringify(r.discardDeadlines ?? null)
      || JSON.stringify(stepDeadline ?? null) !== JSON.stringify(r.stepDeadline ?? null);
    if (opDeadline !== r.opDeadline || roundEndDeadline !== r.roundEndDeadline || deadlinesChanged) {
      const next: Room = withoutSeatDeadlines({ ...r, opDeadline, roundEndDeadline });
      this.room = {
        ...next, ...(roundEndDeadlines ? { roundEndDeadlines } : {}), ...(discardDeadlines ? { discardDeadlines } : {}),
        ...(stepDeadline ? { stepDeadline } : {}),
      };
    }
  }

  /**
   * The time limit for each step (settings.stepTimeoutMs), armed or cleared to match the game (null:
   * none may run); returns its deadline, or undefined when none runs. It runs for the seat the game
   * waits for (stepWaitOf) from the moment the wait began; a move of the seat's own, or a change of
   * what the game waits for, starts it again. After a step of the seat ran out, its next steps in the
   * same turn get the follow-up length (stepFollowUpMs) until it makes a move itself; the actions step
   * always starts with the full time (the owner's decision, 0.2.04: a player slow to place their piece
   * still has their actions), and only once it has run out itself has it the follow-up length too.
   * Right after a roll the actions step also gets the time the dice take to show (rollShowMs): that
   * is not the player's time.
   */
  private updateStepTimer(g: GameState | null, now: number): StepDeadline | undefined {
    const r = this.room;
    const ms = r.settings.stepTimeoutMs;
    const wait = g && ms > 0 ? stepWaitOf(r, g) : null;
    if (!wait) { this.clearTimer('step'); return undefined; }
    if (this.stepTimer !== null && this.stepKey === wait.key && r.stepDeadline?.seat === wait.seat) return r.stepDeadline;
    this.clearTimer('step');
    // No move could be made when the time last ran out here: none is tried again until the game moves.
    if (this.stepStuck === `${wait.key}@${r.seq}`) return undefined;
    const follow = this.stepFollowUp;
    const followUp = !!follow && follow.seat === wait.seat && follow.turn === wait.turn && (g!.phase !== 'actions' || follow.key === wait.key);
    const len = (followUp ? stepFollowUpMs(ms) : ms) + (g!.phase === 'actions' && this.diceShownAt !== r.seq ? rollShowMs(r.lastEvents) : 0);
    if (g!.phase === 'actions') this.diceShownAt = r.seq;
    const armed = { seat: wait.seat, key: wait.key, seq: r.seq };
    this.stepKey = wait.key;
    this.stepSeat = wait.seat;
    this.stepTimer = this.deadline(() => this.onStepTimeout(armed), len);
    return { seat: wait.seat, at: now + len };
  }

  /**
   * A seat's time limit for this step ran out: the host makes the simplest legal move for it (see
   * stepTimeoutMoves) and the seat's next steps in this turn get the follow-up length (updateStepTimer:
   * the actions step the full time). Nothing is
   * done when the game no longer waits for what the limit was armed for (`armed`: the seat, the wait
   * and the move counter then). When no move can be made, one log line says the game waits for the
   * player, and no limit runs again until the game moves.
   */
  private onStepTimeout(armed: { seat: number; key: string; seq: number }): void {
    if (this.stepKey !== armed.key || this.stepSeat !== armed.seat) return; // a stale timer
    this.stepTimer = null;
    this.stepKey = null;
    this.stepSeat = null;
    const r = this.room;
    const g = r.game;
    const seat = armed.seat;
    const live = r.phase === 'playing' && !r.hold && !introPending(r) && !isPaused(r) && !!g && !g.gameOver;
    const wait = live && r.settings.stepTimeoutMs > 0 ? stepWaitOf(r, g) : null;
    if (wait && wait.seat === seat && wait.key === armed.key && r.seq === armed.seq) {
      this.stepFollowUp = { seat, turn: wait.turn, key: wait.key };
      if (this.stepTimeoutMoves(seat, g!)) {
        this.room = { ...this.room, lastEvents: this.mergeEvents([{ kind: 'timeout', seat, what: 'step' }]) };
      } else {
        this.stepStuck = `${wait.key}@${this.room.seq}`;
        this.note(seat, `The game waits for ${this.seatName(seat)}: no move could be made for them.`);
      }
    }
    this.afterChange();
  }

  /**
   * The simplest legal move for a seat whose time for this step ran out; true when a move was made.
   *  - The roll: the dice are rolled.
   *  - The actions step, where everything is optional: the turn moves on (Done with actions); nothing
   *    is bought or built. What must be finished first is finished first: the seat's own buildings
   *    activated by its roll are answered as the host answers an off-turn one (run from their own
   *    input when they can, never with anything from the inventory, else skipped), and the pieces of
   *    an Overstock Supplies (and a dropped Mine that goes before them, #70) are placed as the
   *    seat's stand-in bot would place them.
   *  - Any other step (a setup claim, drawing and placing a piece, placing a Mine, the meeple): the move the
   *    seat's stand-in bot would make, if it is one of that step's own moves (never a Leverage card or
   *    a Production Increase), else the first such move the engine lists. With the meeple down the
   *    turn then ends (what is left is optional).
   * The first move's log lines come after a line that says the time ran out.
   */
  private stepTimeoutMoves(seat: number, g0: GameState): boolean {
    const who = this.seatName(seat);
    let preface: string | undefined = stepTimeoutText(g0, who);
    let moved = false;
    const apply = (a: Action): boolean => {
      const ok = this.applyMove(seat, a, null, 'auto', preface).ok;
      if (ok) { moved = true; preface = undefined; }
      return ok;
    };
    if (g0.phase === 'roll') return apply({ type: 'ROLL_DICE', rolls: [] });
    if (g0.phase !== 'actions') {
      const move = this.forcedMove(seat, g0, STEP_MOVE_TYPES[g0.phase] ?? []);
      if (move === null || !apply(move)) return false;
      // A piece drawn from one of several stacks is placed in the same time-out: drawing and placing
      // are one step.
      const drawn = this.room.game;
      if (move.type === 'DRAW_PIECE' && drawn && !drawn.gameOver && drawn.phase === 'placePiece' && activeSeat(drawn) === seat) {
        const place = this.forcedMove(seat, drawn, ['PLACE_PIECE', 'PLACE_MINE']);
        if (place) apply(place);
      }
      // The meeple step ends with the turn: with the meeple down, only Leverage cards are left, which
      // are optional, so the turn moves on as after the actions.
      const g = this.room.game;
      if (move.type === 'PLACE_MEEPLE' && g && !g.gameOver && g.phase === 'placeMeeple' && activeSeat(g) === seat
        && legalActions(g, seat as PlayerId).some(a => a.type === 'END_TURN')) apply({ type: 'END_TURN' });
      return true;
    }
    for (let i = 0; i < STEP_TIMEOUT_MOVES; i++) {
      const g = this.room.game;
      if (!g || g.gameOver || g.phase !== 'actions' || activeSeat(g) !== seat || playersOverHandLimit(g).length > 0) break;
      const own = g.pendingFactoryOps.find(e => e.ownerId === seat);
      if (own) {
        const runs = apply({ type: 'OPERATE_BUILDING', pieceId: own.pieceId, ownerId: seat as PlayerId })
          || apply({ type: 'SKIP_FACTORY_ROLL', pieceId: own.pieceId, ownerId: seat as PlayerId });
        if (!runs) break;
        continue;
      }
      if (g.overstockPieces.length > 0) {
        const move = this.forcedMove(seat, g, OVERSTOCK_MOVES);
        if (!move || !apply(move)) break;
        continue;
      }
      // Another player's building still waits for its owner's answer (it has its own time limit).
      if (g.pendingFactoryOps.length > 0) break;
      apply({ type: 'END_ACTIONS' });
      break;
    }
    return moved;
  }

  /**
   * The move of one of `types` for `seat`: the seat's stand-in bot's choice when it is one of them,
   * else the first one the engine lists; null when there is none.
   */
  private forcedMove(seat: number, g: GameState, types: readonly Action['type'][]): Action | null {
    const s = this.room.seats[seat];
    let move: Action | null = null;
    try { move = s ? botById(seatBotId(s)).fn(g, seat as PlayerId) : null; } catch { move = null; }
    if (move && types.includes(move.type) && isListedMove(g, seat as PlayerId, move)) return move;
    return legalActions(g, seat as PlayerId).find(a => types.includes(a.type)) ?? null;
  }

  /**
   * The discard time limits (#62), armed or cleared to match the game (null: none may run); returns
   * each seat's deadline, or undefined when none runs. A seat has one while it holds more Leverage
   * cards than the limit and a person plays it (present or away, as the operate timer; a bot or a
   * seat on autopilot discards at once, nextBotTurn). It runs the round-end time limit's full time
   * (settings.roundEndTimeoutMs; none when that is off; a new value applies to the next discard) from the moment the
   * seat went over the limit; a discard that leaves the seat still over the limit starts a new one.
   */
  private updateDiscardTimers(g: GameState | null, now: number): Array<number | null> | undefined {
    const r = this.room;
    // The host's round-end time limit (its full time) is also the time to discard; off: no limit.
    const ms = r.settings.roundEndTimeoutMs;
    const over = new Set(g && ms > 0 ? playersOverHandLimit(g) : []);
    const out: Array<number | null> = r.seats.map(() => null);
    for (const seat of r.seats) {
      const i = seat.index;
      const held = g?.players[i]?.hand.length ?? 0;
      if (!over.has(i as PlayerId) || !isHumanControlled(seat)) { this.clearDiscardTimer(i); continue; }
      const t = this.discardTimers.get(i);
      if (t && t.held === held) { out[i] = t.deadline; continue; }
      this.clearDiscardTimer(i);
      const handle = this.deadline(() => this.onDiscardTimeout(i), ms);
      this.discardTimers.set(i, { handle, held, deadline: now + ms });
      out[i] = now + ms;
    }
    return out.some(d => d !== null) ? out : undefined;
  }

  private clearDiscardTimer(seat: number): void {
    const t = this.discardTimers.get(seat);
    if (!t) return;
    this.sched.clearTimeout(t.handle);
    this.discardTimers.delete(seat);
  }

  /** A seat's discard time ran out (#62): one card of its hand, drawn at random, is discarded for it. */
  private onDiscardTimeout(seat: number): void {
    this.discardTimers.delete(seat);
    const r = this.room;
    const g = r.game;
    if (r.phase === 'playing' && !r.hold && !introPending(r) && g && !g.gameOver && isHumanControlled(r.seats[seat])
      && this.discardAtRandom(seat, `${this.seatName(seat)} did not choose in time: a Leverage card was discarded at random.`)) {
      this.room = { ...this.room, lastEvents: this.mergeEvents([{ kind: 'timeout', seat, what: 'discard' }]) };
    }
    this.afterChange();
  }

  /**
   * Discard for `seat` one card of its hand drawn at random (randomDiscard: a seeded stream of its
   * own from the game's seed, the move counter and the seat; never the dice stream): the same card
   * on every device, after a save and after a host change; the move carries the card for a replay.
   * False when nothing was due.
   */
  private discardAtRandom(seat: number, preface?: string): boolean {
    const g = this.room.game;
    if (!g) return false;
    const drawn = randomDiscard(g, seat as PlayerId, this.room.seq);
    if (!drawn) return false;
    return this.applyMove(seat, drawn, null, 'auto', preface).ok;
  }

  /**
   * The per-seat limits of a round end taken together (#61), armed or cleared to match the game;
   * returns each seat's deadline (null: no running limit). A seat has a running limit while a person
   * plays it (not a bot, not on autopilot), it has not finished and its claim does not wait for an
   * earlier player. It starts with the full time (the setting); a move of the seat's own keeps
   * what is left, and at least the follow-up length (roundEndAfterMoveMs). While its claim waits it has none, and afterwards the full time again.
   */
  private updateSeatTimers(g: GameState, reMs: number, now: number): Array<number | null> {
    const r = this.room;
    const status = roundEndSeats(g);
    const out: Array<number | null> = r.seats.map(() => null);
    for (const seat of r.seats) {
      const s = status?.seats[seat.index];
      const runs = reMs > 0 && !!s && !s.finished && s.claimWaitsFor === null && isHumanControlled(seat);
      const t = this.seatTimers.get(seat.index);
      if (!runs) {
        this.clearSeatTimer(seat.index);
        // Waiting for a claim (or under a bot): the next limit is a full one.
        if (s && !s.finished) this.seatMoved.delete(seat.index);
        continue;
      }
      // A discard over the hand limit (#62) is due: the limit pauses, keeping what was left.
      if (playersOverHandLimit(g).length > 0) {
        if (t && t.round === g.round) this.seatPausedLeft.set(seat.index, Math.max(1, t.deadline - now));
        this.clearSeatTimer(seat.index);
        continue;
      }
      if (t && t.round === g.round) { out[seat.index] = t.deadline; continue; }
      this.clearSeatTimer(seat.index);
      const left = this.seatPausedLeft.get(seat.index);
      this.seatPausedLeft.delete(seat.index);
      const moved = this.seatMoved.get(seat.index);
      const ms = left ?? (moved?.round === g.round ? roundEndAfterMoveMs(reMs, moved.left) : reMs);
      const index = seat.index;
      const handle = this.deadline(() => this.onSeatRoundEndTimeout(index), ms);
      this.seatTimers.set(index, { handle, round: g.round, deadline: now + ms });
      out[index] = now + ms;
    }
    return out;
  }

  private clearSeatTimer(seat: number): void {
    const t = this.seatTimers.get(seat);
    if (!t) return;
    this.sched.clearTimeout(t.handle);
    this.seatTimers.delete(seat);
  }

  /** A seat's limit in a round end taken together ran out: that seat's round-end steps end (#61). */
  private onSeatRoundEndTimeout(seat: number): void {
    this.seatTimers.delete(seat);
    const r = this.room;
    const g = r.game;
    const s = roundEndSeats(g)?.seats[seat];
    if (r.phase === 'playing' && !r.hold && g && !g.gameOver && s && !s.finished && s.claimWaitsFor === null
      && isHumanControlled(r.seats[seat])) {
      // The note comes before the move's own lines (and before "Round N begins." when it was the last).
      if (this.applyMove(seat, { type: 'END_ACTIONS', by: seat as PlayerId }, null, 'auto', `${this.seatName(seat)}'s round-end steps timed out.`).ok) {
        this.room = { ...this.room, lastEvents: this.mergeEvents([{ kind: 'timeout', seat, what: 'round-end' }]) };
      }
    }
    this.afterChange();
  }

  /**
   * Default for unanswered off-turn activations: run the building from its own input when it can
   * (a Power Plant: with nothing supplied), otherwise skip. The default never takes anything from
   * the player's inventory through an input teleporter (RULES_CHANGES.md #45): the plain
   * OPERATE_BUILDING carries no supply, and the engine takes nothing without one.
   */
  private onOpTimeout(): void {
    this.opTimer = null;
    const r = this.room;
    const g = r.game;
    if (r.phase === 'playing' && !r.hold && g && !g.gameOver) {
      const active = activeSeat(g);
      const owed = g.pendingFactoryOps.filter(e => e.ownerId !== active && isHumanControlled(r.seats[e.ownerId]));
      for (const e of owed) {
        const applied = this.applyMove(e.ownerId, { type: 'OPERATE_BUILDING', pieceId: e.pieceId, ownerId: e.ownerId }, null, 'auto').ok
          || this.applyMove(e.ownerId, { type: 'SKIP_FACTORY_ROLL', pieceId: e.pieceId, ownerId: e.ownerId }, null, 'auto').ok;
        if (!applied) continue;
        this.note(e.ownerId, `${this.seatName(e.ownerId)} did not choose in time.`);
        this.room = { ...this.room, lastEvents: this.mergeEvents([{ kind: 'timeout', seat: e.ownerId, what: 'factory-op' }]) };
      }
    }
    this.afterChange();
  }

  /** Default for an idle round-end turn: end it. */
  private onRoundEndTimeout(): void {
    this.roundEndTimer = null;
    this.roundEndKey = null;
    const r = this.room;
    const g = r.game;
    const active = activeSeat(g);
    // A free Overstock Supplies between the rounds (#63): the piece (or the dropped Mine that goes
    // before it, #70) goes where the stand-in bot would put it, as on autopilot; the next piece gets
    // the time again.
    if (r.phase === 'playing' && !r.hold && g && !g.gameOver && g.phase === 'cardDeal' && timedTurnOf(g)
      && active !== null && isHumanControlled(r.seats[active])) {
      let move: Action | null = null;
      try { move = botById(STAND_IN_BOT).fn(g, active); } catch { move = null; }
      if (!move || !OVERSTOCK_MOVES.includes(move.type)) move = legalActions(g, active).find(a => OVERSTOCK_MOVES.includes(a.type)) ?? null;
      const what = move?.type === 'PLACE_MINE' ? 'the Mine' : 'their Overstock piece';
      if (move && this.applyMove(active, move, null, 'auto', `${this.seatName(active)} did not place ${what} in time.`).ok) {
        this.room = { ...this.room, lastEvents: this.mergeEvents([{ kind: 'timeout', seat: active, what: 'round-end' }]) };
      }
    } else if (r.phase === 'playing' && !r.hold && g && !g.gameOver && g.phase === 'roundEnd'
      && active !== null && isHumanControlled(r.seats[active])) {
      if (this.applyMove(active, { type: 'END_ACTIONS' }, null, 'auto', `${this.seatName(active)}'s round-end turn timed out.`).ok) {
        this.room = { ...this.room, lastEvents: this.mergeEvents([{ kind: 'timeout', seat: active, what: 'round-end' }]) };
      }
    }
    this.afterChange();
  }

  // --- Output ----------------------------------------------------------------------

  /** Save on every room change while a game is on (moves, seats, hold, log). */
  private save(): void {
    const r = this.room;
    if (!this.store || r.phase === 'lobby' || !r.game || r === this.savedRoom) return;
    writeSave(this.store, r, { savedAt: this.realClock.now(), app: this.app });
    this.savedRoom = r;
  }

  private broadcast(re?: Reply): void {
    const now = this.sched.now();
    const moves = this.movesSinceBroadcast();
    // While the host clock stands still the players' countdowns stand still too (wakeHold.ts).
    const stopped = this.wake.stopped ? { clockStopped: true as const } : {};
    for (const [conn, info] of this.conns) {
      if (info.token === null) continue;
      if (this.welcomes.has(conn)) {
        // A player who joins (or joins again) while the host's page is hidden learns it here.
        this.send(conn, {
          t: 'welcome', v: PROTOCOL, seat: info.seat, room: this.room, now, ...moves, app: this.app,
          ...(this.hidden ? { hostHidden: true } : {}), ...(info.newSeat ? { newSeat: true } : {}), ...stopped,
        });
        info.newSeat = false;
      } else {
        const id = re && re.conn === conn ? re.id : null;
        this.send(conn, id !== null ? { t: 'room', room: this.room, now, re: id, ...moves, ...stopped } : { t: 'room', room: this.room, now, ...moves, ...stopped });
      }
    }
    this.welcomes.clear();
    this.broadcastSeq = this.moveJournal ? journalEnd(this.moveJournal) : null;
    this.broadcasts++;
    this.forgetOldPeeks();
  }

  private sendRoom(conn: Conn, re: string | null): void {
    const now = this.sched.now();
    const stopped = this.wake.stopped ? { clockStopped: true as const } : {};
    this.send(conn, re !== null ? { t: 'room', room: this.room, now, re, ...stopped } : { t: 'room', room: this.room, now, ...stopped });
  }

  /** The moves a client's journal lacks; the whole journal when its own cannot be continued. */
  private sendJournal(conn: Conn, msg: Extract<ClientMsg, { t: 'journal' }>, re: string | null): void {
    const j = this.moveJournal;
    const reId = re !== null ? { re } : {};
    if (!j || !this.room.game) { this.send(conn, { t: 'journal', ...reId }); return; }
    const have = msg.have;
    if (have !== null && msg.seed === journalSeed(j) && have >= journalFrom(j) && have <= journalEnd(j)) {
      this.send(conn, { t: 'journal', ...reId, from: have, moves: movesAfter(j, have) });
      return;
    }
    this.send(conn, { t: 'journal', ...reId, from: journalFrom(j), moves: [...j.moves], start: j.start });
  }

  /** The moves applied since the last broadcast, when the journal still holds them. */
  private movesSinceBroadcast(): { moves?: { from: number; list: Action[] } } {
    const j = this.moveJournal;
    const from = this.broadcastSeq;
    if (!j || from === null || from < journalFrom(j) || from >= journalEnd(j)) return {};
    return { moves: { from, list: movesAfter(j, from) } };
  }

  private send(conn: Conn, msg: HostMsg): void {
    conn.send(msg);
  }

  private nope(conn: Conn, id: string | null, error: WireError): void {
    this.send(conn, { t: 'nope', id, error });
  }

  /** Stop listening to a connection without closing it or telling it anything (its page uses another link). */
  private forgetConn(conn: Conn): void {
    this.dropPeeks(conn);
    this.chatLimits.delete(conn);
    this.conns.delete(conn);
    this.welcomes.delete(conn);
  }

  /** Tell a connection why it is being closed, then close it shortly after so the message gets out. */
  private closeWith(conn: Conn, why: ClosedWhy): void {
    this.dropPeeks(conn);
    this.chatLimits.delete(conn);
    this.conns.delete(conn);
    this.welcomes.delete(conn);
    // A page of another version is told the host's (it names both versions to its player).
    this.send(conn, why === 'version' ? { t: 'closed', why, app: this.app } : { t: 'closed', why });
    this.closing.add(conn);
    this.sched.setTimeout(() => { this.closing.delete(conn); conn.close(); }, CLOSE_DELAY_MS);
  }
}

/**
 * The room without per-seat round-end deadlines (they belong to a running round end taken together,
 * #61), without the discard deadlines (#62) and without the time limit for this step: timers of the
 * host that set them.
 */
function withoutSeatDeadlines(room: Room): Room {
  if (room.roundEndDeadlines === undefined && room.discardDeadlines === undefined && room.stepDeadline === undefined) return room;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
  const { roundEndDeadlines: _d, discardDeadlines: _x, stepDeadline: _s, ...rest } = room;
  return rest;
}

/** Placing the pieces of an Overstock Supplies, and the dropped Mine that goes before those from under it (#70). */
const OVERSTOCK_MOVES: readonly Action['type'][] = ['PLACE_MINE', 'PLACE_OVERSTOCK_PIECE'];

/** The moves of each step a time-out may make for a player (stepTimeoutMoves; the roll and the actions are handled apart). */
const STEP_MOVE_TYPES: Partial<Record<GameState['phase'], readonly Action['type'][]>> = {
  setupClaimPF: ['SETUP_CLAIM'],
  setupClaimPP: ['SETUP_CLAIM'],
  placePiece: ['DRAW_PIECE', 'PLACE_PIECE', 'PLACE_MINE'],
  placeMeeple: ['PLACE_MEEPLE', 'END_TURN'],
};

/**
 * What the time limit for each step waits for now, or null when it does not run: the active seat,
 * played by a person (present, or away under the rule "a bot takes over" until the bot does; not a
 * bot, not a seat on autopilot; under "wait for the player" only while connected), in one of the steps no
 * other limit covers (STEP_PHASES: not the round end, not the time between the rounds), while no
 * discard over the hand limit is due and no building of another player waits for its owner's answer
 * (those have their own limits, and the player can only wait). `key` names the wait (the seat, the
 * step and the turn); `turn` names the seat's turn (a setup claim is a turn of its own).
 */
function stepWaitOf(room: Room, g: GameState): { seat: number; key: string; turn: string } | null {
  if (!STEP_PHASES.has(g.phase)) return null;
  const seat = activeSeat(g);
  if (seat === null || !isHumanControlled(room.seats[seat])) return null;
  // "If a player drops: wait for the player": the table waits for a player who is not connected
  // (their steps are not timed; the older limits, round end and operate, still are).
  if (room.settings.awayPolicy === 'wait' && !room.seats[seat]!.connected) return null;
  if (playersOverHandLimit(g).length > 0 || g.pendingFactoryOps.some(e => e.ownerId !== seat)) return null;
  const setup = g.phase === 'setupClaimPF' || g.phase === 'setupClaimPP';
  const turn = setup ? `${g.phase}:${g.activePlayerIndex}` : `turn:${g.round}:${g.activePlayerIndex}`;
  return { seat, key: `${seat}:${g.phase}:${turn}`, turn };
}

/** The log line before the move a time-out makes for a player, in the words of the step that ran out. */
function stepTimeoutText(g: GameState, who: string): string {
  switch (g.phase) {
    case 'setupClaimPF': return `${who} did not claim a Plate Factory in time.`;
    case 'setupClaimPP': return `${who} did not claim a Power Plant in time.`;
    case 'placePiece': return g.pendingMineIds.length > 0 ? `${who} did not place the Mine in time.` : `${who} did not place a piece in time.`;
    case 'roll': return `${who} did not roll in time.`;
    case 'placeMeeple': {
      // With the meeple already down, only the end of the turn was left.
      const seat = activeSeat(g);
      const down = seat !== null && !legalActions(g, seat).some(a => a.type === 'PLACE_MEEPLE');
      return down ? `${who}'s turn timed out.` : `${who} did not place their meeple in time.`;
    }
    default: return `${who}'s actions timed out.`;
  }
}

/** Every seat's ready flag cleared, except the host's own. */
function unreadyOthers(seats: readonly Seat[], hostSeat: number): Seat[] {
  return seats.map(s => (s.index === hostSeat ? s : { ...s, ready: false }));
}

/** The host is the only person at the table (the other seats are bots or open). */
export function onlyHostPlays(room: Room): boolean {
  const humans = room.seats.filter(s => s.kind === 'human');
  return humans.length === 1 && humans[0]!.index === room.hostSeat;
}

/**
 * Whether a game may be paused now (HostSession.setPaused): a solo game (the host is the only person
 * at the table) under way: started, not over, not on hold in its lobby and not waiting for the
 * introduction (nothing runs then anyway).
 */
export function mayPause(room: Room | null | undefined): boolean {
  if (!room || room.phase !== 'playing' || room.hold || introPending(room) || !room.game || room.game.gameOver) return false;
  return onlyHostPlays(room);
}

/** The first line of a game's log: who goes first, as the rulebook decides it, by a roll. */
export function firstPlayerText(game: GameState, seats: readonly Seat[]): string {
  const first = game.turnOrder[0];
  const name = first === undefined ? 'A player' : seats[first]?.name || `Seat ${first + 1}`;
  return `${name} goes first: a roll of the dice decided the order of play.`;
}

/** Names one round-end turn: the round and the player whose turn it is. */
function roundEndTurnKey(game: GameState): string {
  return `${game.phase}:${game.round}:${game.activePlayerIndex}`;
}

/**
 * Whether a person's round-end time limit runs for the active seat now (one at a time): their
 * round-end turn, or placing the pieces of their free Overstock Supplies between the rounds (#63)
 * while no discard is due.
 */
function timedTurnOf(game: GameState): boolean {
  if (game.phase === 'roundEnd') return true;
  return game.phase === 'cardDeal' && game.overstockPieces.length > 0 && playersOverHandLimit(game).length === 0;
}

/** Apply a partial settings change, clamped to sensible ranges; null if a value is not usable. */
function mergeSettings(cur: RoomSettings, patch: Partial<RoomSettings>): RoomSettings | null {
  const next: RoomSettings = { ...cur };
  if (patch.playerCount !== undefined) {
    if (!isPlayerCount(patch.playerCount)) return null;
    next.playerCount = patch.playerCount;
  }
  for (const k of Object.keys(SETTING_RANGES) as (keyof typeof SETTING_RANGES)[]) {
    const v: unknown = patch[k];
    if (v === undefined) continue;
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    const [lo, hi] = SETTING_RANGES[k];
    next[k] = Math.min(hi, Math.max(lo, v));
  }
  if (patch.awayPolicy !== undefined) {
    if (patch.awayPolicy !== 'bot' && patch.awayPolicy !== 'wait') return null;
    next.awayPolicy = patch.awayPolicy;
  }
  if (patch.botSpeed !== undefined) {
    if (!BOT_SPEEDS.includes(patch.botSpeed)) return null;
    next.botSpeed = patch.botSpeed;
  } else if (patch.botDelayMs !== undefined) {
    // A fixed pause asked for directly (tests, the network bench): 0 is instant, more is fast.
    next.botSpeed = next.botDelayMs > 0 ? 'fast' : 'instant';
  }
  if (patch.intro !== undefined) {
    if (typeof patch.intro !== 'boolean') return null;
    next.intro = patch.intro;
  }
  if (patch.theme !== undefined) {
    if (!isThemeId(patch.theme)) return null;
    next.theme = patch.theme;
  }
  return next;
}

/**
 * A name the host gave a bot seat automatically: a bot kind's label, or that label with the
 * number dedupeName adds ("Medium Bot", "Hard Bot 2"), also of the bots older rooms and saves
 * name ("Smart Bot", "Random Bot 2"). Any other name was chosen by a person
 * (a player's seat handed to a bot keeps the player's name) and is never replaced.
 */
export function isAutoBotName(name: string): boolean {
  const t = name.trim().toLowerCase();
  return [...BOT_TYPES.map(b => b.label), ...SIM_ONLY_BOTS.map(b => b.label), ...LEGACY_BOT_LABELS].some(label => {
    const l = label.trim().toLowerCase();
    return t === l || (t.startsWith(`${l} `) && /^[1-9]\d*$/.test(t.slice(l.length + 1)));
  });
}
