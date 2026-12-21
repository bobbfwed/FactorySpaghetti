// The client session: one player's view of a hosted room. Sends intents, keeps the latest
// room, keeps at most one unconfirmed move so it can be re-sent after a reconnect or a host
// change, and stores the latest room as an automatic save on this device.

import type { Conn } from '../net/conn';
import type { Action } from '../engine/actions';
import type { Room, RoomSettings, SeatColor } from './room';
import { introPending } from './room';
import type { ClientMsg, ClosedWhy, HostMsg, MovesBlock, WireError } from './protocol';
import { PROTOCOL, parseHostMsg } from './protocol';
import { sameBuild } from './versionText';
import type { Scheduler } from './scheduler';
import { randomId, realScheduler } from './scheduler';
import { acceptHostRoom } from './save';
import type { SaveStore } from './store';
import { pruneJournals, readJournal, writeJournal, writeSave } from './store';
import type { JournalData } from './journal';
import type { AheadEntry } from './recovery';
import { RECOVERY_WAIT_MS, aheadEntries, resendable, sameAction } from './recovery';
import {
  capJournal, copyJournal, extendJournal, journalEnd, journalFrom, journalSeed, partialJournal, replayTo, sameGame,
} from './journal';
import type { HostOptions } from './hostSession';
import { HostSession } from './hostSession';
import { chooseSuccessor } from './seating';
import type { Preview } from './preview';
import { PREVIEW_INTERVAL_MS, mayPreview } from './preview';
import { CHAT_CLIENT_WINDOW_MS, ChatRateLimit, cleanChatText } from './chat';

export { chooseSuccessor };

export type ActResult = { ok: true } | { ok: false; error: WireError };

/**
 * What became of a chat message: 'sent' (it appears when the room comes back from the host),
 * 'empty' (nothing left after cleaning), 'too-fast' (over the rate limit; keep the draft),
 * 'offline' (not connected to the host).
 */
export type ChatSend = 'sent' | 'empty' | 'too-fast' | 'offline';

/** A chat message the host refused (it was not kept): the refusal's code and the text that was sent. */
export interface ChatRefusal { code: string; text: string }

export interface ClientOptions {
  name: string;
  /** 16 to 64 characters; keep it in this browser's storage so a reload gets the seat back. */
  token: string;
  store?: SaveStore;
  /** This device's clock; injectable for tests. */
  now?: () => number;
  /** Timers (the throttled journal write); defaults to the real clock. */
  scheduler?: Scheduler;
  appVersion?: string;
}

/**
 * The stored journal is written at most this often while moves arrive (it can be 100 KB or
 * more). A crash loses at most this much of it; the host fills such a gap on the next visit.
 */
export const JOURNAL_WRITE_MS = 2000;

/** A journal request starts this many moves before the device's end, to check they agree. */
export const JOURNAL_OVERLAP = 16;
/** A journal request refused as too soon is asked again after this long. */
export const JOURNAL_RETRY_MS = 5000;
/** Recovery after a host change ends (as failed, with the notice) after this long at most. */
export const RECOVERY_DEADLINE_MS = 30_000;

// A request the host does not answer (point 3 of the phone-session lessons). The host answers every
// request (the room sent back to the sender carries its id, a refusal echoes it), so a request with
// no answer means the link no longer works, even when it still looks open (it may work one way only).
/** After this long without an answer the control says "Sending…" (`sending`). */
export const SENDING_MS = 1000;
/** After this long without an answer in the lobby the page joins again by itself, quietly (`onStale`). */
export const STALE_LOBBY_MS = 4000;
/** The same during a game (a move may take the host a moment longer). */
export const STALE_GAME_MS = 8000;
/** A page that goes stale again within this long after joining again waits twice as long (up to STALE_FACTOR_MAX times). */
export const STALE_CALM_MS = 60_000;
const STALE_FACTOR_MAX = 8;
/** How often the wait for answers is counted (only while a request waits). */
const ANSWER_TICK_MS = 500;
/** A gap this long between two counts means this page slept: only one tick of it counts (see heartbeat.ts). */
const ANSWER_SLEPT_MS = 5000;
/** Requests that set a value, sent again by themselves after a quiet rejoin when they never got an answer. */
const RESENDABLE: ReadonlySet<string> = new Set(['ready', 'color', 'introDone', 'autopilot', 'cfg', 'botLevel']);

/** The move waiting for the host's answer. */
export interface PendingMove {
  id: string;
  action: Action;
  /** room.seq when the move was first sent (null until it has been sent). */
  seq: number | null;
  /**
   * Set while lost moves are being made again (see recovery.ts): 'own' is this seat's lost move,
   * sent again; 'wait' stands for another seat's lost move this device is waiting for. Either way
   * the interface sees a move in flight and offers no new moves.
   */
  recovery?: 'own' | 'wait';
}

interface Recovery {
  /** The furthest move number this device had seen. */
  from: number;
  /** The move number where the host's game and this device's parted (the first lost move follows it). */
  pos: number;
  /** True until the journals have been compared (input is held meanwhile). */
  verifying: boolean;
  entries: AheadEntry[];
  /** False when this device lacked some lost moves (or they did not fit): those are not made again. */
  complete: boolean;
  /** A move of the player that was in flight when the host changed: sent once recovery ends. */
  deferred: { move: PendingMove; done: ((r: ActResult) => void) | null } | null;
  waitPos: number | null;
  waitTimer: unknown;
  /** The connection the current 'own' move was sent on. */
  sentOn: Conn | null;
  /** Recovery ends as failed at this timer, whatever happens. */
  deadline: unknown;
  /** Move numbers already taken as one of the lost round-end moves of a round end taken together. */
  matched: Set<number>;
}

/** A move of this player that the host (or the engine behind it) refused. */
export interface RefusedMove {
  action: Action;
  error: WireError;
  /** room.seq when it was refused. */
  seq: number;
}

type CommandMsg = Exclude<ClientMsg, { t: 'hello' | 'act' }>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

const closedError = (message: string): ActResult => ({ ok: false, error: { code: 'CLOSED', message } });
/** Ids of previews start with this (other ids are hex), so an older host's refusal of one is recognised. */
const PEEK_ID = 'pk-';

export class ClientSession {
  status: 'connecting' | 'joined' | 'closed' = 'connecting';
  closedWhy: ClosedWhy | null = null;
  room: Room | null = null;
  seat: number | null = null;
  /** A move sent (or about to be sent) but not yet confirmed by the host. */
  pending: PendingMove | null = null;
  /** The last move of ours the host refused in this session (for a rules-problem report). */
  lastRefused: RefusedMove | null = null;
  /**
   * Set when a new host turned out to be behind this device: it never received the last moves this
   * device saw (the old host closed while sending them), so the game goes on without them. The
   * interface says so once (see takeRollback); nothing else is lost or applied twice.
   */
  rolledBack: { at: number; lost: number } | null = null;
  /** The last automatic save could not be stored on this device (its storage is full or blocked). */
  storageFailed = false;
  /** The host's clock stands still (it could not show it still hosts: wakeHold.ts); countdowns stand still too. */
  clockStopped = false;
  /** The host's time in its last room message (what a stopped countdown counts from). */
  private frozenNow = 0;
  /** With closedWhy 'version': the host's app version, or null when the host did not say it (an older build). */
  hostApp: string | null = null;
  /** The host said its page is hidden (a phone locked or switched apps), and has not said it is back. */
  hostHidden = false;
  /** This page's id, new on every page load: lets the host tell two pages of one device apart. */
  readonly page = randomId();
  /** Requests sent on this connection and not answered yet: id → running time waited (see SENDING_MS). */
  private readonly unanswered = new Map<string, number>();
  private answerTimer: unknown = null;
  private answerCounted = 0;
  /** The host of this connection has welcomed us: from now on a request without an answer counts. */
  private welcomed = false;
  private staleSaid = false;
  private staleFactor = 1;
  private lastQuietRejoin = -Infinity;
  private readonly staleListeners = new Set<() => void>();
  /** The messages of commands not answered yet (some are sent again after a quiet rejoin). */
  private readonly commandMsgs = new Map<string, { msg: ClientMsg; on: Conn }>();
  /** After a quiet rejoin: the old connection, closed once the host has welcomed us on the new one. */
  private abandoned: Conn | null = null;
  /** The next hello says the player chose "play here" (a page that was told it was replaced). */
  private playHere = false;
  /** The host generation this page hosted, until the next welcome (supersededAfter). */
  private hostedGen: number | null = null;
  private rejoinedFresh = false;
  private seen: { seed: number; seq: number } | null = null;
  /** Lost moves being made again, after a new host turned out to be behind (recovery.ts). */
  private recovery: Recovery | null = null;
  /**
   * This device's copy of the game's moves (see journal.ts). It reaches room.seq, except
   * briefly while the missing part is being fetched from the host.
   */
  private moveJournal: JournalData | null = null;
  private journalAsk: string | null = null;      // id of the unanswered journal request
  private journalRetry: unknown = null;          // timer: ask again after a "too soon" refusal
  /** This device's journal has not yet been compared with this host's (after a (re)connection). */
  private unverified = false;
  private storedJournalTried = false;
  private persisted: { j: JournalData; end: number; code: string } | null = null;
  private lastJournalWrite = -Infinity;
  private journalTimer: unknown = null;
  private readonly sched: Scheduler;

  private conn: Conn;
  private readonly name: string;
  private readonly token: string;
  private readonly store: SaveStore | undefined;
  private readonly clock: () => number;
  private readonly app: string;
  private offset = 0;              // host clock minus this device's clock
  private pendingDone: ((r: ActResult) => void) | null = null;
  private readonly commands = new Map<string, (r: ActResult) => void>();
  private readonly listeners = new Set<() => void>();
  private readonly hostLost = new Set<() => void>();
  private readonly previewListeners = new Set<(seat: number, p: Preview | null) => void>();
  /** Seats whose preview is showing here, with the move number it is for. */
  private readonly livePreviews = new Map<number, number>();
  /** Outgoing previews: the latest held back, when the last left, and the last sent (to skip repeats). */
  private peekNext: { seq: number; p: Preview | null } | null = null;
  private peekTimer: unknown = null;
  private peekLast = -Infinity;
  private peekSent: { seq: number; key: string } | null = null;
  private peekCount = 0;
  /** The connection whose host refused a preview (an older build): no more are sent on it. */
  private peeksRefusedOn: Conn | null = null;
  /** The same limit the host applies, so its CHAT_TOO_FAST is only a backstop. */
  private readonly chatLimit = new ChatRateLimit(CHAT_CLIENT_WINDOW_MS);
  /** Chat messages sent and not yet answered by the host: id → text. */
  private readonly chatSent = new Map<string, string>();
  private readonly chatRefusedListeners = new Set<(r: ChatRefusal) => void>();
  /**
   * Ids of the room's chat entries this device sent, learnt from the host's reply (the room that
   * answers a chat message ends with it). A visitor without a seat is known by nothing else.
   */
  readonly ownChat = new Set<number>();

  constructor(conn: Conn, opts: ClientOptions) {
    this.name = opts.name;
    this.token = opts.token;
    this.store = opts.store;
    this.clock = opts.now ?? ((): number => Date.now());
    this.sched = opts.scheduler ?? realScheduler;
    this.app = opts.appVersion ?? 'dev';
    this.conn = conn;
    this.attach(conn);
  }

  // --- Connection ----------------------------------------------------------------

  private attach(conn: Conn): void {
    conn.onmessage = (m): void => { if (this.conn === conn) this.onMessage(m); };
    conn.onclose = (): void => { if (this.conn === conn) this.onConnClose(); };
    // Returning with a seat: name the seat and use its (possibly de-duplicated) name, so the
    // host can match us even when our token is new to it (after a host change).
    const seatName = this.seat !== null ? this.room?.seats[this.seat]?.name : undefined;
    const who = { app: this.app, page: this.page, ...(this.playHere ? { here: true } : {}) };
    this.playHere = false;
    const hello: ClientMsg = this.seat !== null && seatName
      ? { t: 'hello', v: PROTOCOL, name: seatName, token: this.token, seat: this.seat, ...who }
      : { t: 'hello', v: PROTOCOL, name: this.name, token: this.token, ...who };
    conn.send(hello);
  }

  /**
   * After a reconnect or a host change: say hello again; the pending move is re-sent if the host lacks it.
   * `quiet`: this page joins again by itself because its link stopped answering (onStale). The old
   * link is not closed first (the host would tell everyone this player left); the host replaces it
   * when the new one arrives, and it is closed once the host has welcomed us. Commands that never got
   * an answer and only set a value (Ready, colour, ...) are sent again then; the others fail.
   * `playHere`: the player chose "play here" on a page told it was replaced.
   */
  reattach(conn: Conn, opts: { quiet?: boolean; playHere?: boolean } = {}): void {
    if (this.status === 'closed' && this.closedWhy === null) return; // disposed
    const old = this.conn;
    this.conn = conn;
    if (old !== conn && old.open) {
      if (opts.quiet) { this.abandoned?.close(); this.abandoned = old; } else old.close();
    }
    if (opts.quiet) {
      this.staleFactor = this.sched.now() - this.lastQuietRejoin < STALE_CALM_MS ? Math.min(STALE_FACTOR_MAX, this.staleFactor * 2) : 2;
      this.lastQuietRejoin = this.sched.now();
    } else {
      this.failAll('Lost the connection to the host.', false);
    }
    this.playHere = opts.playHere === true;
    this.status = 'connecting';
    this.closedWhy = null;
    this.hostApp = null;
    this.welcomed = false;
    this.staleSaid = false;
    this.unanswered.clear();
    this.stopAnswerClock();
    this.journalAsk = null; // a request to the old connection will not be answered
    this.chatSent.clear();  // nor will chat messages sent on it
    this.flushJournal();
    this.resetPreviews();
    this.attach(conn);
    this.emit();
  }

  // --- Answers (a link that no longer works, even if it looks open) ---------------------------

  /**
   * True while a request has waited SENDING_MS or more for the host's answer: the control that sent
   * it says "Sending…".
   */
  get sending(): boolean {
    for (const waited of this.unanswered.values()) if (waited >= SENDING_MS) return true;
    return false;
  }

  /**
   * A request has had no answer for STALE_LOBBY_MS in the lobby (STALE_GAME_MS in a game; twice as
   * long each time it happens again soon after joining again): the link does not work. The online
   * room then joins again quietly (reattach with `quiet`). Said once per connection.
   */
  onStale(fn: () => void): () => void {
    this.staleListeners.add(fn);
    return () => { this.staleListeners.delete(fn); };
  }

  /**
   * Check that the link still works (after this page was hidden or slept): a request whose answer is
   * awaited like any other. Nothing is sent while another request is waiting or before the welcome.
   */
  probe(): void {
    if (this.status !== 'joined' || !this.conn.open || !this.welcomed || this.unanswered.size > 0) return;
    void this.command({ t: 'sync' });
  }

  /** Count a request sent on the current connection (only once its host has shown that it answers). */
  private awaitAnswer(id: string): void {
    if (!this.welcomed || this.status !== 'joined') return;
    if (this.unanswered.size === 0) this.answerCounted = this.sched.now();
    this.unanswered.set(id, 0);
    if (this.answerTimer === null) this.answerTimer = this.sched.setTimeout(() => this.countWait(), ANSWER_TICK_MS);
  }

  private answered(id: string | null): void {
    if (id === null || !this.unanswered.delete(id)) return;
    if (this.unanswered.size === 0) this.stopAnswerClock();
  }

  private stopAnswerClock(): void {
    if (this.answerTimer !== null) { this.sched.clearTimeout(this.answerTimer); this.answerTimer = null; }
  }

  /** One count of the wait: only time this page was running counts (a page that slept counts one tick). */
  private countWait(): void {
    this.answerTimer = null;
    if (this.unanswered.size === 0 || this.status === 'closed') return;
    const now = this.sched.now();
    const gap = Math.max(0, now - this.answerCounted);
    const add = gap >= ANSWER_SLEPT_MS ? ANSWER_TICK_MS : gap;
    this.answerCounted = now;
    const wasSending = this.sending;
    for (const [id, waited] of this.unanswered) this.unanswered.set(id, waited + add);
    const room = this.room;
    const factor = now - this.lastQuietRejoin < STALE_CALM_MS ? this.staleFactor : 1;
    const limit = (room && room.phase !== 'lobby' && !room.hold ? STALE_GAME_MS : STALE_LOBBY_MS) * factor;
    let longest = 0;
    for (const waited of this.unanswered.values()) longest = Math.max(longest, waited);
    if (longest >= limit && !this.staleSaid) {
      this.staleSaid = true;
      for (const fn of [...this.staleListeners]) {
        try { fn(); } catch (e) {
          // eslint-disable-next-line no-console
          console.error('ClientSession: stale listener failed', e);
        }
      }
    }
    if (this.unanswered.size > 0 && this.answerTimer === null) this.answerTimer = this.sched.setTimeout(() => this.countWait(), ANSWER_TICK_MS);
    if (this.sending !== wasSending) this.emit();
  }

  /**
   * This page hosted host generation `gen` (Room.gen) and is about to join another host (a player took
   * over while this page could not be reached). If that host's room is of a newer generation, this
   * page's own copy is behind whatever its move counter: the moves it made alone are dropped (its
   * journal and what it saw), never re-made, and its player is told how many were dropped.
   */
  supersededAfter(gen: number): void {
    this.hostedGen = gen;
  }

  /** Back in the lobby as a newcomer after the lobby's hold ran out, once (see the welcome's `newSeat`). */
  takeRejoinedFresh(): boolean {
    const r = this.rejoinedFresh;
    this.rejoinedFresh = false;
    return r;
  }

  private discardLocalHistory(room: Room): void {
    const lost = this.seen && room.game && this.seen.seed === room.game.seed ? this.seen.seq - room.seq : 0;
    this.dropRecovery();
    this.seen = null;
    this.moveJournal = null;
    this.unverified = false;
    this.storedJournalTried = true; // the journal stored on this device holds the lonely moves too
    this.journalAsk = null;
    if (this.pending) this.finishPending({ ok: false, error: { code: 'STALE', message: 'The game moved on; that move was not applied.' } });
    if (lost > 0) this.rolledBack = { at: room.seq, lost };
  }

  /** The last undone moves, once (see rolledBack). */
  takeRollback(): { at: number; lost: number } | null {
    const r = this.rolledBack;
    this.rolledBack = null;
    return r;
  }

  /** A copy of this device's journal of the current game, or null. */
  get journal(): JournalData | null {
    return this.moveJournal ? copyJournal(this.moveJournal) : null;
  }

  /** True while this device's journal reaches the room's current move. */
  get journalCurrent(): boolean {
    const j = this.moveJournal;
    return !!j && !this.unverified && !!this.room?.game && journalEnd(j) === this.room.seq;
  }

  /** The connection closed without the host saying why (the host is gone). */
  onHostLost(fn: () => void): () => void {
    this.hostLost.add(fn);
    return () => { this.hostLost.delete(fn); };
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /**
   * Tell the host this player leaves on purpose (the link closes next), so a lobby seat opens at
   * once instead of being held for this device's return.
   */
  bye(): void {
    if (this.conn.open && this.status !== 'closed') this.conn.send({ t: 'bye' } satisfies ClientMsg);
  }

  /** Leave for good: close the connection; a waiting move and commands settle as CLOSED. */
  dispose(): void {
    if (this.status === 'closed' && this.closedWhy === null) return;
    this.bye();
    this.stopAnswerClock();
    this.abandoned?.close();
    this.abandoned = null;
    this.flushJournal();
    if (this.journalRetry !== null) { this.sched.clearTimeout(this.journalRetry); this.journalRetry = null; }
    this.status = 'closed';
    this.closedWhy = null;
    this.failAll('This session was closed.', true);
    if (this.conn.open) this.conn.close();
    this.emit();
    this.resetPreviews();
    this.listeners.clear();
    this.hostLost.clear();
    this.previewListeners.clear();
  }

  /** Milliseconds until a host-clock deadline, corrected for the clock difference. */
  msLeft(deadline: number | null): number | null {
    if (deadline === null) return null;
    // While the host's clock stands still, so does every countdown: the time left when it stopped.
    if (this.clockStopped) return Math.max(0, deadline - this.frozenNow);
    return Math.max(0, deadline - (this.clock() + this.offset));
  }

  // --- Moves -----------------------------------------------------------------------

  /** Ask the host to make a move. One move at a time; resolves when the host confirms or refuses. */
  act(action: Action): Promise<ActResult> {
    if (this.status === 'closed') return Promise.resolve(closedError('The room is closed.'));
    if (this.pending || this.recovery) {
      return Promise.resolve({ ok: false, error: { code: 'BUSY', message: 'Still waiting for the host to confirm the last move.' } });
    }
    this.pending = { id: randomId(), action, seq: null };
    const result = new Promise<ActResult>(resolve => { this.pendingDone = resolve; });
    // Before the welcome (or while reconnecting) it is sent once the host has welcomed us.
    if (this.status === 'joined' && this.conn.open) this.sendPending();
    this.emit();
    return result;
  }

  /** First send carries the room.seq we saw; a re-send says so, keeping the original seq. */
  private sendPending(): void {
    const p = this.pending;
    if (!p) return;
    if (p.seq === null) {
      p.seq = this.room?.seq ?? 0;
      this.conn.send({ t: 'act', id: p.id, action: p.action, seq: p.seq } satisfies ClientMsg);
    } else {
      // A move sent again: the host applies it only if it never got it and nothing happened since
      // (it knows a move it applied by its id, and refuses a stale one): never twice.
      this.conn.send({ t: 'act', id: p.id, action: p.action, seq: p.seq, resend: true } satisfies ClientMsg);
    }
    this.awaitAnswer(p.id);
  }

  // --- Previews (preview.ts) ---------------------------------------------------------

  /**
   * Show the other players what this player is considering (null: nothing any more). Sent only
   * while it is this seat's turn to place a piece, a Mine or the meeple, for the current move
   * number, and at most one every PREVIEW_INTERVAL_MS (the latest wins). Never throws.
   * Returns true when it was taken (sent, waiting its turn, or the same as the last one sent);
   * false when it may not be sent now (the room on hold, in recovery, a move in flight, not this
   * seat's turn, ...), so the caller can offer it again later.
   */
  sendPreview(p: Preview | null): boolean {
    try {
      const room = this.room;
      if (!room?.game || !this.mayPreviewNow(p)) return false;
      const key = JSON.stringify(p);
      if (!this.peekNext && this.peekSent?.seq === room.seq && this.peekSent.key === key) return true; // nothing new
      this.peekNext = { seq: room.seq, p };
      if (this.peekTimer !== null) return true;
      const wait = this.peekLast + PREVIEW_INTERVAL_MS - this.sched.now();
      if (wait <= 0) { this.flushPreview(); return true; }
      this.peekTimer = this.sched.setTimeout(() => { this.peekTimer = null; this.flushPreview(); }, wait);
      return true;
    } catch {
      // A preview is never worth an error.
      return false;
    }
  }

  /** Previews from other players: (seat, preview), or (seat, null) when that seat's preview is gone. */
  onPreview(fn: (seat: number, p: Preview | null) => void): () => void {
    this.previewListeners.add(fn);
    return () => { this.previewListeners.delete(fn); };
  }

  private mayPreviewNow(p: Preview | null): boolean {
    const room = this.room;
    if (this.status !== 'joined' || !this.conn.open || this.seat === null || this.peeksRefusedOn === this.conn) return false;
    if (!room?.game || room.phase !== 'playing' || room.hold || introPending(room) || this.pending || this.recovery) return false;
    const s = room.seats[this.seat];
    return !!s && s.kind === 'human' && !s.autopilot && mayPreview(room.game, this.seat, p?.k ?? null);
  }

  private flushPreview(): void {
    try {
      const next = this.peekNext;
      this.peekNext = null;
      if (!next || next.seq !== this.room?.seq || !this.mayPreviewNow(next.p)) return;
      this.peekLast = this.sched.now();
      this.peekSent = { seq: next.seq, key: JSON.stringify(next.p) };
      this.conn.send({ t: 'peek', seq: next.seq, p: next.p, id: PEEK_ID + String(++this.peekCount) } satisfies ClientMsg);
    } catch {
      // A preview that cannot leave is simply not shown.
    }
  }

  private onPeek(msg: Extract<HostMsg, { t: 'peek' }>): void {
    const room = this.room;
    if (!room?.game || msg.seq !== room.seq || msg.seat === this.seat || msg.seat >= room.seats.length) return;
    if (msg.p) this.livePreviews.set(msg.seat, msg.seq);
    else if (!this.livePreviews.delete(msg.seat)) return; // nothing was showing
    this.emitPreview(msg.seat, msg.p);
  }

  /** The previews showing are gone; listeners hear (seat, null) for each. */
  private clearPreviews(): void {
    for (const seat of [...this.livePreviews.keys()]) {
      this.livePreviews.delete(seat);
      this.emitPreview(seat, null);
    }
  }

  /** A new or lost connection: nothing showing or waiting to leave carries over. */
  private resetPreviews(): void {
    if (this.peekTimer !== null) { this.sched.clearTimeout(this.peekTimer); this.peekTimer = null; }
    this.peekNext = null;
    this.peekSent = null;
    this.clearPreviews();
  }

  private emitPreview(seat: number, p: Preview | null): void {
    for (const fn of [...this.previewListeners]) {
      try { fn(seat, p); } catch (e) {
        // eslint-disable-next-line no-console
        console.error('ClientSession: preview listener failed', e);
      }
    }
  }

  // --- Chat (chat.ts) ---------------------------------------------------------------

  /**
   * Send a chat message to everyone in the room. Cleaned as the host cleans it; nothing is shown
   * until the room comes back from the host (no echo of our own). See ChatSend.
   */
  sendChat(raw: string): ChatSend {
    const text = cleanChatText(raw);
    if (!text) return 'empty';
    if (this.status !== 'joined' || !this.conn.open) return 'offline';
    if (!this.chatLimit.take(this.clock())) return 'too-fast';
    const id = randomId();
    this.chatSent.set(id, text);
    this.conn.send({ t: 'chat', text, id } satisfies ClientMsg);
    this.awaitAnswer(id);
    return 'sent';
  }

  /** Chat messages of ours the host refused (too fast, or no longer in the room): they were not kept. */
  onChatRefused(fn: (r: ChatRefusal) => void): () => void {
    this.chatRefusedListeners.add(fn);
    return () => { this.chatRefusedListeners.delete(fn); };
  }

  // --- Commands --------------------------------------------------------------------

  setReady(ready: boolean): Promise<ActResult> { return this.command({ t: 'ready', ready }); }
  setColor(color: SeatColor): Promise<ActResult> { return this.command({ t: 'color', color }); }
  sync(): Promise<ActResult> { return this.command({ t: 'sync' }); }
  configure(settings: Partial<RoomSettings>): Promise<ActResult> { return this.command({ t: 'cfg', settings }); }
  setSeat(index: number, kind: 'bot' | 'open', botId?: string): Promise<ActResult> {
    return this.command(botId === undefined ? { t: 'setSeat', index, kind } : { t: 'setSeat', index, kind, botId });
  }
  start(): Promise<ActResult> { return this.command({ t: 'start' }); }
  resumeGame(): Promise<ActResult> { return this.command({ t: 'resume' }); }
  assign(waitingId: string, seat: number): Promise<ActResult> { return this.command({ t: 'assign', waitingId, seat }); }
  /** The host may set any seat; a player may only turn their own autopilot off. */
  setAutopilot(seat: number, on: boolean): Promise<ActResult> { return this.command({ t: 'autopilot', seat, on }); }
  kick(seat: number): Promise<ActResult> { return this.command({ t: 'kick', seat }); }
  /** Host only: the level (a BOT_TYPES id) of the bot playing, or about to play, a seat. */
  setBotLevel(seat: number, botId: string): Promise<ActResult> { return this.command({ t: 'botLevel', seat, botId }); }
  /** This player has finished (or skipped) the introduction before the first move (see Room.introWait). */
  introDone(): Promise<ActResult> { return this.command({ t: 'introDone' }); }
  /** Host only: start the game now for everyone still watching the introduction. */
  introSkipAll(): Promise<ActResult> { return this.command({ t: 'introSkipAll' }); }

  private command(msg: DistributiveOmit<CommandMsg, 'id'>): Promise<ActResult> {
    if (this.status === 'closed' || !this.conn.open) return Promise.resolve(closedError('Not connected to the host.'));
    const id = randomId();
    const result = new Promise<ActResult>(resolve => { this.commands.set(id, resolve); });
    const full = { ...msg, id } as ClientMsg;
    this.commandMsgs.set(id, { msg: full, on: this.conn });
    this.conn.send(full);
    this.awaitAnswer(id);
    return result;
  }

  // --- Inbound ---------------------------------------------------------------------

  private onMessage(raw: unknown): void {
    if (this.status === 'closed') return;
    const msg: HostMsg | null = parseHostMsg(raw);
    if (msg?.t === 'peek') { this.onPeek(msg); return; } // not part of the room: no room listeners
    if (msg?.t === 'nope' && msg.id?.startsWith(PEEK_ID)) { this.peeksRefusedOn = this.conn; return; } // an older host
    if (msg?.t === 'hostAway') { this.hostHidden = msg.hidden; this.emit(); return; }
    if (msg?.t === 'room' || msg?.t === 'nope' || msg?.t === 'journal') this.answered(msg.t === 'nope' ? msg.id : msg.re ?? null);
    if (!msg) {
      // A journal answer that cannot be read must not leave the request open (and input held).
      if (typeof raw === 'object' && raw !== null && (raw as { t?: unknown }).t === 'journal' && this.journalAsk !== null) {
        this.journalAsk = null;
        this.journalUnavailable();
        this.stepRecovery();
        this.emit();
      }
      return;
    }
    switch (msg.t) {
      case 'welcome': {
        // The host is another browser: a room of the wrong shape is refused, seats are cleaned.
        // A host of another build (it should have refused us): do not play with it.
        const hostApp = (msg as { app?: unknown }).app;
        if (typeof hostApp === 'string' && !sameBuild(hostApp, this.app)) {
          this.status = 'closed';
          this.closedWhy = 'version';
          this.hostApp = hostApp;
          this.resetPreviews();
          this.failAll('The host runs another version of the game.', true);
          if (this.conn.open) this.conn.close();
          break;
        }
        const room = acceptHostRoom(msg.room);
        if (!room || (msg.seat !== null && (msg.seat < 0 || msg.seat >= room.seats.length))) return;
        // This page hosted an older host generation and joins the game that replaced it: what it did
        // alone may not enter this game, whatever its move counter (supersededAfter).
        if (this.hostedGen !== null) {
          if ((room.gen ?? 0) > this.hostedGen) this.discardLocalHistory(room);
          this.hostedGen = null;
        }
        // Back in the lobby as a newcomer (its own seat was not kept for it): the page says so once.
        if ((msg as { newSeat?: unknown }).newSeat === true && this.seat !== null && room.phase === 'lobby') this.rejoinedFresh = true;
        this.seat = msg.seat;
        this.status = 'joined';
        this.welcomed = true;
        this.hostHidden = (msg as { hostHidden?: unknown }).hostHidden === true;
        // After joining again quietly: the old link goes now (the host has already replaced it), and
        // what never got an answer is sent again when it only sets a value; anything else fails.
        if (this.abandoned) { const old = this.abandoned; this.abandoned = null; if (old.open) old.close(); }
        for (const [id, sent] of [...this.commandMsgs]) {
          if (sent.on === this.conn) continue; // sent on this link: its answer comes
          if (RESENDABLE.has(sent.msg.t)) {
            sent.on = this.conn;
            this.conn.send(sent.msg);
            this.awaitAnswer(id);
          } else this.finishCommand(id, closedError('Not connected to the host.'));
        }
        // A (new) connection: what this device holds is checked against this host's journal first.
        if (this.moveJournal) this.unverified = true;
        if (this.recovery && !this.recovery.verifying) this.endRecovery(false);
        this.clockStopped = (msg as { clockStopped?: unknown }).clockStopped === true;
        this.setRoom(room, msg.now, null, msg.moves ?? null);
        // Send the unconfirmed move: for the first time, or again if the host never applied it.
        if (this.pending && !this.pending.recovery && this.conn.open && this.seat !== null) this.sendPending();
        else this.sendRecoveryMove();
        break;
      }
      case 'room': {
        const room = acceptHostRoom(msg.room);
        if (!room) return;
        this.clockStopped = (msg as { clockStopped?: unknown }).clockStopped === true;
        this.setRoom(room, msg.now, msg.re ?? null, msg.moves ?? null);
        break;
      }
      case 'journal':
        this.onJournal(msg);
        break;
      case 'nope':
        if (msg.id !== null && msg.id === this.journalAsk) {
          this.onJournalRefused(msg.error.code);
          this.stepRecovery();
        } else if (msg.id !== null && this.pending?.id === msg.id) {
          const p = this.pending;
          this.lastRefused = { action: p.action, error: msg.error, seq: this.room?.seq ?? 0 };
          this.finishPending({ ok: false, error: msg.error });
          // A lost move of ours the new host would not take again: recovery stops here.
          if (p.recovery === 'own') this.endRecovery(false);
        } else if (msg.id !== null && this.chatSent.has(msg.id)) {
          // A chat message the host refused (too fast, or no longer in the room): it was not kept.
          const text = this.chatSent.get(msg.id)!;
          this.chatSent.delete(msg.id);
          for (const fn of [...this.chatRefusedListeners]) {
            try { fn({ code: msg.error.code, text }); } catch (e) {
              // eslint-disable-next-line no-console
              console.error('ClientSession: chat listener failed', e);
            }
          }
        } else if (msg.id !== null) this.finishCommand(msg.id, { ok: false, error: msg.error });
        break;
      case 'closed':
        // A deliberate end (full, kicked, replaced, ...): not a lost host.
        this.status = 'closed';
        this.closedWhy = msg.why;
        this.hostApp = msg.why === 'version' ? msg.app ?? null : null;
        this.stopAnswerClock();
        this.unanswered.clear();
        this.resetPreviews();
        this.failAll(`The room closed (${msg.why}).`, true);
        break;
    }
    this.emit();
  }

  private setRoom(room: Room, hostNow: number, re: string | null, moves: MovesBlock | null): void {
    const g = room.game;
    // A host behind what this device saw (a new host who missed the last moves): until the overlap
    // of the journals is checked, nothing is trusted and no new move is made (see onJournal).
    const behind = !!g && !!this.seen && this.seen.seed === g.seed && room.seq < this.seen.seq;
    if (g && (!this.seen || this.seen.seed !== g.seed || room.seq > this.seen.seq)) this.seen = { seed: g.seed, seq: room.seq };
    if (!g) this.seen = null;
    const prev = this.room;
    this.room = room;
    // Previews belong to one move number of one game; a new one ends them.
    if (!g || prev?.game?.seed !== g.seed || prev.seq !== room.seq) this.clearPreviews();
    if (this.peekNext && this.peekNext.seq !== room.seq) this.peekNext = null;
    this.offset = hostNow - this.clock();
    this.frozenNow = hostNow;
    const p = this.pending;
    if (p && p.recovery !== 'wait' && (re === p.id || room.recent.some(r => r.id === p.id && r.seat === this.seat))) {
      this.answered(p.id);
      this.finishPending({ ok: true });
    }
    if (re !== null) this.finishCommand(re, { ok: true });
    if (re !== null && this.chatSent.delete(re)) {
      const own = room.chat[room.chat.length - 1];
      if (own) this.ownChat.add(own.id);
    }
    if (behind && !this.recovery) this.startRecovery(this.seen!.seq, room.seq);
    this.syncJournal(moves);
    if (this.store && room.phase !== 'lobby' && room.game) {
      this.storageFailed = !writeSave(this.store, room, { savedAt: this.clock(), app: this.app });
    }
    this.stepRecovery();
  }

  // --- Making lost moves again (recovery.ts) -----------------------------------------

  /** The move number `n` as the host applied it (from this device's checked journal), if known. */
  private journalMoveAt(n: number): Action | undefined {
    const j = this.moveJournal;
    if (!j || this.unverified || !this.room?.game || journalSeed(j) !== this.room.game.seed) return undefined;
    const i = n - journalFrom(j) - 1;
    return i >= 0 && i < j.moves.length ? j.moves[i] : undefined;
  }

  /**
   * A new host may be behind: hold the player's input (a move in flight waits) until the journals
   * are compared (onJournal), and give up after RECOVERY_DEADLINE_MS whatever happens.
   */
  private startRecovery(from: number, pos: number): void {
    const old = this.recovery;
    let deferred = old?.deferred ?? null;
    this.dropRecovery();
    const p = this.pending;
    if (p && !p.recovery) {
      deferred = { move: p, done: this.pendingDone };
      this.pending = null;
      this.pendingDone = null;
    }
    const rec: Recovery = {
      from, pos, entries: [], verifying: true, complete: false, deferred,
      waitPos: null, waitTimer: null, sentOn: null, deadline: null, matched: new Set(),
    };
    rec.deadline = this.sched.setTimeout(() => {
      rec.deadline = null;
      if (this.recovery === rec) { this.endRecovery(false); this.emit(); }
    }, RECOVERY_DEADLINE_MS);
    this.recovery = rec;
  }

  /**
   * The journals have been compared: the moves only this device saw, from move number `pos` on
   * (or none). They are made again where possible (stepRecovery), otherwise the notice.
   */
  private lostMoves(pos: number, lost: Action[], theirs: JournalData): void {
    const mineEnd = pos + lost.length;
    if (!this.recovery) this.startRecovery(mineEnd, pos);
    const rec = this.recovery!;
    const state = replayTo(theirs, pos);
    const entries = state ? aheadEntries(state, pos, lost) : [];
    rec.from = Math.max(rec.from, mineEnd);
    rec.pos = pos;
    rec.entries = entries;
    rec.complete = entries.length === rec.from - pos;
    rec.verifying = false;
  }

  /** Move recovery on: confirm what the host applied, send our own lost move, or wait for another seat's. */
  private stepRecovery(): void {
    const rec = this.recovery;
    const room = this.room;
    if (!rec || !room?.game) return;
    if (rec.verifying) { this.holdInput(rec); return; } // the journals are still being compared
    for (;;) {
      const e = rec.entries[0];
      if (!e) { this.endRecovery(rec.complete); return; }
      // A round-end move of a round end taken together (#61; it names its player): the players move
      // at the same time, so it is looked for anywhere after its place, not only at it.
      const together = e.together === true;
      if (together) {
        const found = this.findLostRoundEndMove(rec, e, room.seq);
        if (found === undefined) { this.holdInput(rec); return; } // the journal is still being fetched
        if (found !== null) {
          rec.matched.add(found);
          rec.entries.shift();
          this.clearRecoveryWait();
          if (this.pending?.recovery) { this.pending = null; this.pendingDone = null; }
          continue;
        }
      } else if (room.seq > e.pos) {
        const applied = this.journalMoveAt(e.pos + 1);
        if (applied === undefined) {
          // A journal that cannot show that move (it starts later): the move cannot be checked.
          const j = this.moveJournal;
          if (j && !this.unverified && journalFrom(j) > e.pos) { this.endRecovery(false); return; }
          this.holdInput(rec);
          return; // the journal is still being fetched; the deadline ends this if it never comes
        }
        if (!sameAction(applied, e.action)) { this.endRecovery(false); return; }
        rec.entries.shift();
        this.clearRecoveryWait();
        if (this.pending?.recovery) { this.pending = null; this.pendingDone = null; }
        continue;
      }
      if (!together && room.seq < e.pos) { this.endRecovery(false); return; }
      if (e.seat === this.seat) {
        if (this.pending?.recovery !== 'own') {
          this.clearRecoveryWait();
          // Sent again as the player would send it: a roll without dice (the host rolls them from
          // the same point of the seeded dice stream), marked as a re-send at this move number. A
          // round-end move of a round end taken together is sent at the room's move number: the
          // others may have moved meanwhile, and the host judges it as a new move.
          this.pending = { id: randomId(), action: resendable(e.action), seq: together ? room.seq : e.pos, recovery: 'own' };
          this.pendingDone = null;
          rec.sentOn = null;
        }
        this.sendRecoveryMove();
        return;
      }
      // Another seat's lost move: its own device (or the bot) makes it again; wait, but not forever.
      this.holdInput(rec);
      if (rec.waitPos !== e.pos) {
        this.clearRecoveryWait();
        rec.waitPos = e.pos;
        rec.waitTimer = this.sched.setTimeout(() => {
          rec.waitTimer = null;
          if (this.recovery === rec && rec.entries[0] === e) { this.endRecovery(false); this.emit(); }
        }, RECOVERY_WAIT_MS);
      }
      return;
    }
  }

  /**
   * Where the lost round-end move `e` (a round end taken together) was applied by the new host:
   * the first move number after the point where the games parted, not yet taken for another lost
   * move, holding the same move; null when it is not there (yet); undefined when the journal cannot show those moves.
   */
  private findLostRoundEndMove(rec: Recovery, e: AheadEntry, upTo: number): number | null | undefined {
    // From the first lost place on: a lost move may be made again before its old place (another
    // seat's, or the new host's own move in flight, may come first). `matched` keeps each place once.
    for (let n = rec.pos + 1; n <= upTo; n++) {
      if (rec.matched.has(n)) continue;
      const applied = this.journalMoveAt(n);
      if (applied === undefined) return undefined;
      if (sameAction(applied, e.action)) return n;
    }
    return null;
  }

  /** The interface shows a move in flight while recovery waits. */
  private holdInput(rec: Recovery): void {
    if (!this.pending) this.pending = { id: `recovery-${rec.pos}`, action: { type: 'END_TURN' }, seq: rec.pos, recovery: 'wait' };
  }

  private sendRecoveryMove(): void {
    const rec = this.recovery;
    const p = this.pending;
    if (!rec || p?.recovery !== 'own' || rec.sentOn === this.conn || this.status !== 'joined' || !this.conn.open) return;
    rec.sentOn = this.conn;
    this.sendPending();
  }

  private clearRecoveryWait(): void {
    const rec = this.recovery;
    if (rec?.waitTimer != null) this.sched.clearTimeout(rec.waitTimer);
    if (rec) { rec.waitTimer = null; rec.waitPos = null; }
  }

  /** Forget recovery without a word. Input is never left held. */
  private dropRecovery(): void {
    const rec = this.recovery;
    this.clearRecoveryWait();
    if (rec?.deadline != null) this.sched.clearTimeout(rec.deadline);
    this.recovery = null;
    if (this.pending?.recovery) { this.pending = null; this.pendingDone = null; }
  }

  /** Recovery is over: silent when every lost move was made again, otherwise the notice. */
  private endRecovery(ok: boolean): void {
    const rec = this.recovery;
    if (!rec) return;
    this.dropRecovery();
    if (!ok) {
      // Where the games parted, and how many moves seen on this device were not made again.
      const at = rec.entries[0]?.pos ?? rec.pos + (rec.verifying ? 0 : rec.entries.length);
      const lost = Math.max(1, rec.from - at);
      this.rolledBack = { at, lost };
    }
    if (this.room?.game) this.seen = { seed: this.room.game.seed, seq: this.room.seq };
    const d = rec.deferred;
    if (d) {
      // The move that was in flight goes now; the host applies it if it still fits, else refuses it.
      this.pending = d.move;
      this.pendingDone = d.done;
      if (this.status === 'joined' && this.conn.open) this.sendPending();
    }
  }

  // --- The move journal --------------------------------------------------------------

  /** Follow the room: add the broadcast's moves, and ask the host for anything missing. */
  private syncJournal(moves: MovesBlock | null): void {
    const room = this.room;
    const game = room?.game;
    if (!room || !game || room.phase === 'lobby') { this.moveJournal = null; this.journalAsk = null; this.unverified = false; return; }
    let j = this.moveJournal;
    if (j && journalSeed(j) !== game.seed) j = null; // a journal of another game
    if (!j && !this.storedJournalTried && this.store) {
      // After a reload, this device's stored journal of the room usually only lacks the last moves.
      this.storedJournalTried = true;
      const stored = readJournal(this.store, room.code);
      if (stored && journalSeed(stored) === game.seed) { j = stored; this.unverified = true; }
    }
    this.moveJournal = j;
    if (!j) this.unverified = false;
    // A journal not yet checked against this host's is neither extended nor trusted: ask.
    if (j && (this.unverified || journalEnd(j) > room.seq)) {
      this.unverified = true;
      this.askForJournal();
      return;
    }
    if (j && moves) extendJournal(j, moves.from, moves.list);
    if (j && journalEnd(j) === room.seq) {
      this.moveJournal = capJournal(j, game, room.seq);
      this.persistJournal();
      return;
    }
    this.askForJournal();
  }

  private askForJournal(): void {
    const game = this.room?.game;
    if (!game || this.journalAsk !== null || this.journalRetry !== null || this.status !== 'joined' || !this.conn.open) return;
    const j = this.moveJournal;
    const id = randomId();
    this.journalAsk = id;
    // Ask from a little before what both have: the overlap shows whether the host's game is ours.
    const have = j ? Math.max(journalFrom(j), Math.min(journalEnd(j), this.room!.seq) - JOURNAL_OVERLAP) : null;
    this.conn.send({ t: 'journal', seed: game.seed, have, id } satisfies ClientMsg);
    this.awaitAnswer(id);
  }

  /** The host refused the journal request. Too soon: ask again later. Otherwise keep a partial one. */
  private onJournalRefused(code: string): void {
    this.journalAsk = null;
    if (code === 'BUSY') {
      if (this.journalRetry === null) {
        this.journalRetry = this.sched.setTimeout(() => {
          this.journalRetry = null;
          if (this.status !== 'closed') this.askForJournal();
        }, JOURNAL_RETRY_MS);
      }
      return;
    }
    this.journalUnavailable(); // a host without journals (an older build)
  }

  /** No usable journal from the host: keep one from here on; anything this device saw beyond is lost. */
  private journalUnavailable(): void {
    const wasUnverified = this.unverified;
    this.unverified = false;
    this.startPartialJournal();
    if (this.recovery) this.endRecovery(false);
    else if (wasUnverified && this.seen && this.room && this.seen.seq > this.room.seq) {
      this.rolledBack = { at: this.room.seq, lost: this.seen.seq - this.room.seq };
      this.seen = { ...this.seen, seq: this.room.seq };
    }
  }

  private onJournal(msg: Extract<HostMsg, { t: 'journal' }>): void {
    if (msg.re !== undefined && msg.re !== this.journalAsk) return; // an answer to an older request
    this.journalAsk = null;
    const room = this.room;
    const game = room?.game;
    if (!room || !game) return;
    if (msg.from === undefined || !msg.moves) { this.journalUnavailable(); this.stepRecovery(); return; }
    const mine = this.moveJournal && journalSeed(this.moveJournal) === game.seed ? this.moveJournal : null;
    const before = mine ? journalEnd(mine) : -1;
    const wasUnverified = this.unverified;
    // The host's journal, as far as this answer tells it.
    let theirs: JournalData | null;
    if (msg.start) theirs = { start: msg.start, moves: [...msg.moves] };
    else if (mine && journalFrom(mine) <= msg.from && msg.from <= journalEnd(mine)) {
      theirs = { start: mine.start, moves: [...mine.moves.slice(0, msg.from - journalFrom(mine)), ...msg.moves] };
    } else theirs = null;
    if (!theirs || journalSeed(theirs) !== game.seed || journalEnd(theirs) > room.seq) { this.journalUnavailable(); this.stepRecovery(); return; }

    if (mine) {
      // Where both have moves, they must agree; the first difference is where the games parted.
      const lo = Math.max(journalFrom(mine), msg.start ? journalFrom(theirs) : msg.from);
      const hi = Math.min(journalEnd(mine), journalEnd(theirs));
      let parted: number | null = null;
      for (let n = lo; n < hi; n++) {
        if (!sameAction(mine.moves[n - journalFrom(mine)]!, theirs.moves[n - journalFrom(theirs)]!)) { parted = n; break; }
      }
      const hostStart = msg.start ? journalFrom(theirs) : msg.from;
      if (journalEnd(mine) < hostStart) {
        // The answer does not cover what we hold: nothing can be checked, nothing is made again.
        this.unverified = false;
        this.adopt(theirs, room);
        if (this.recovery) this.endRecovery(false);
        else if (wasUnverified && this.seen && this.seen.seq > room.seq) this.rolledBack = { at: room.seq, lost: this.seen.seq - room.seq };
        this.stepRecovery();
        return;
      }
      if (parted === null && journalEnd(mine) > journalEnd(theirs)) parted = journalEnd(theirs);
      // Our own beginning is kept when it starts earlier and agrees.
      let spliced = !msg.start;
      if (journalFrom(mine) < journalFrom(theirs) && journalEnd(mine) >= journalFrom(theirs) && (parted === null || parted >= journalFrom(theirs))) {
        theirs = { start: mine.start, moves: [...mine.moves.slice(0, journalFrom(theirs) - journalFrom(mine)), ...theirs.moves] };
        spliced = true;
      }
      // A journal made of our beginning and the host's moves must lead to the room's game (our
      // beginning may differ further back than the overlap shows).
      if (spliced && journalEnd(theirs) === room.seq && !sameGame(replayTo(theirs, room.seq), game)) {
        this.unverified = false;
        this.journalUnavailable();
        this.stepRecovery();
        return;
      }
      if (parted !== null) {
        const lost = mine.moves.slice(parted - journalFrom(mine));
        this.unverified = false;
        if (lost.length > 0) this.lostMoves(parted, lost, theirs);
      }
    }
    this.unverified = false;
    if (this.recovery?.verifying) {
      // Nothing was lost after all (the host had every move): no notice, the move in flight goes.
      this.endRecovery(true);
    }
    this.adopt(theirs, room);
    const j = this.moveJournal;
    if (j && journalEnd(j) < room.seq && journalEnd(j) > before) this.askForJournal(); // the game moved on meanwhile
    else if (!j || journalEnd(j) < room.seq) this.startPartialJournal();
    this.stepRecovery();
  }

  /** Take the host's journal as this device's, when it reaches the room's move. */
  private adopt(j: JournalData, room: Room): void {
    this.moveJournal = j;
    if (journalEnd(j) === room.seq && room.game) {
      this.moveJournal = capJournal(j, room.game, room.seq);
      this.persistJournal();
    }
  }

  private startPartialJournal(): void {
    const room = this.room;
    if (!room?.game || room.phase === 'lobby') return;
    this.moveJournal = partialJournal(room.game, room.seq);
    this.persistJournal();
  }

  /** Store the journal: at once when the game is over, otherwise at most every JOURNAL_WRITE_MS. */
  private persistJournal(): void {
    if (!this.store || !this.moveJournal || !this.room) return;
    if (this.room.game?.gameOver) { this.flushJournal(); return; }
    if (this.journalTimer !== null) return; // a write is already due
    const wait = this.lastJournalWrite + JOURNAL_WRITE_MS - this.sched.now();
    if (wait <= 0) { this.flushJournal(); return; }
    this.journalTimer = this.sched.setTimeout(() => { this.journalTimer = null; this.flushJournal(); }, wait);
  }

  /**
   * Write this device's journal now, if it changed since the last write. The app calls this
   * when the page is hidden or closed; the session calls it when it ends or changes host.
   */
  flushJournal(): void {
    if (this.journalTimer !== null) { this.sched.clearTimeout(this.journalTimer); this.journalTimer = null; }
    const j = this.moveJournal;
    const room = this.room;
    if (!this.store || !j || !room) return;
    const end = journalEnd(j);
    const p = this.persisted;
    if (p && p.j === j && p.end === end && p.code === room.code) return;
    // The first write of a room's journal also clears out journals of older saved games.
    if (!this.persisted || this.persisted.code !== room.code) pruneJournals(this.store, room.code);
    writeJournal(this.store, room.code, j);
    this.persisted = { j, end, code: room.code };
    this.lastJournalWrite = this.sched.now();
  }

  /** The move number this device's journal starts from (0 for the whole game), or null. */
  get journalStart(): number | null {
    return this.moveJournal ? journalFrom(this.moveJournal) : null;
  }

  private onConnClose(): void {
    if (this.status === 'closed') return;
    this.status = 'connecting';
    // Nothing sent on the closed link will be answered; the reconnect has its own way back.
    this.unanswered.clear();
    this.stopAnswerClock();
    this.welcomed = false;
    this.resetPreviews();
    this.failAll('Lost the connection to the host.', false);
    for (const fn of [...this.hostLost]) fn();
    this.emit();
  }

  private finishPending(r: ActResult): void {
    const done = this.pendingDone;
    this.pending = null;
    this.pendingDone = null;
    done?.(r);
  }

  private finishCommand(id: string, r: ActResult): void {
    const done = this.commands.get(id);
    this.commandMsgs.delete(id);
    if (!done) return;
    this.commands.delete(id);
    done(r);
  }

  /** Commands are not re-sent after a reconnect, so they fail; the pending move fails only when the session ends. */
  private failAll(message: string, includingMove: boolean): void {
    for (const id of [...this.commands.keys()]) this.finishCommand(id, closedError(message));
    if (includingMove && this.pending) this.finishPending(closedError(message));
    if (includingMove && this.recovery) {
      const d = this.recovery.deferred;
      this.recovery.deferred = null;
      this.dropRecovery();
      d?.done?.(closedError(message));
    }
  }

  private emit(): void {
    for (const fn of [...this.listeners]) fn();
  }
}

/** Turn this client's copy of the room into the new host (when the old host is gone). */
export function promoteToHost(
  room: Room,
  mySeat: number,
  opts: Omit<HostOptions, 'code' | 'room' | 'mode' | 'hostSeat' | 'hostName'> & { hostName?: string },
): HostSession {
  return new HostSession({
    ...opts,
    code: room.code,
    hostName: opts.hostName ?? room.seats[mySeat]?.name ?? 'Host',
    room,
    mode: 'takeover',
    hostSeat: mySeat,
  });
}
