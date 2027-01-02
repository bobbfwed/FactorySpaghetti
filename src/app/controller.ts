// The app controller: every decision the app shell makes, with no DOM access, so it runs in
// Vitest. It knows the current screen, who this device is (name + device token), the room it
// is in (through OnlineRoom), saving and resuming, and how to word every failure. Views read
// `state`, call methods, and re-render on `subscribe`.
//
// Everything external is injected: transports, storage, clipboard, sharing, downloads, the
// page address, and the clock.

import type { Action } from '../engine/actions';
import type { JoinErrorKind, Transport } from '../net/conn';
import { JoinError } from '../net/conn';
import { CODE_LETTERS, codeFromLocation, inviteLink, normalizeCode } from '../net/roomCode';
import type { OnlineOptions, OnlineStatus } from '../online/onlineRoom';
import { HOST_DEVICE_TEXT, OnlineRoom, REPLACED_TEXT, nameTakenText } from '../online/onlineRoom';
import { sameRelease, versionDisplay, versionMismatchText } from '../session/versionText';
import { autoplay } from '../online/autoplay';
import { DEFAULT_BOT_ID } from './lobby';
import type { ActResult, ChatRefusal, ChatSend } from '../session/clientSession';
import { chooseSuccessor } from '../session/seating';
import type { ChatEntry, Room, RoomSettings, SeatColor } from '../session/room';
import { NAME_MAX, botRoleOf, cleanName, introPending, introWaitingSeats, isPaused, sameName, seatBotId } from '../session/room';
import { HOST_OFFLINE_TEXT, LOBBY_HOLD_MS, mayPause } from '../session/hostSession';
import type { SaveEnvelope, SaveErrorKind } from '../session/save';
import {
  SaveError, compressedSaveJson, isCompressedSaveText, oldSavesText, packLink, packSaveFile, parseSaveFile, readSaveFile, sameRules, saveFromHash,
  saveSummary, toSave, unpackLink,
} from '../session/save';
import type { SaveListing, SaveStore } from '../session/store';
import { findJournals, listSaves, readJournal, removeJournals, saveKey } from '../session/store';
import type { Scheduler } from '../session/scheduler';
import { realScheduler } from '../session/scheduler';
import type { BotSpeed } from '../session/pacing';
import { botPauseMs, lastMoveOf } from '../session/pacing';
import type { JournalData } from '../session/journal';
import { journalFrom, journalMatches, partialJournal, sameGame } from '../session/journal';
import type { RefusedMove } from '../session/clientSession';
import type { ReplayCursor, ReplayFile } from '../session/replay';
import { ReplayError, makeReplay, replayFileName, serializeReplay, verifyReplay } from '../session/replay';
import { roundFileTag, roundLabel } from '../session/rounds';
import type { ReportFile } from '../session/report';
import type { Preview } from '../session/preview';
import { makeReport, openPlaytestText, reportFileName, serializeReport } from '../session/report';
import { NEW_GAME_THEME, isThemeId, themeOf, type ThemeId } from '../themes';

export type Screen = 'menu' | 'lobby' | 'game' | 'resume-setup' | 'replay';

/** The replay viewer: a replay being checked, then ready to step through. */
export interface ReplayScreen {
  status: 'checking' | 'ready';
  /** Share of the moves checked so far (0 to 1). */
  progress: number;
  /** What was opened: a replay file, a rules-problem report, a save file, or the game on this device. */
  kind: 'replay' | 'report' | 'save' | 'this-game';
  replay: ReplayFile;
  cursor: ReplayCursor | null;
  report: ReportFile | null;
  /** The look of the board of the game shown, when what was opened says it (a replay file does not). */
  theme?: ThemeId;
  /** For a report: the replay's last position is the reported position (null until checked). */
  matchesReport: boolean | null;
}

/** The "Report a rules problem" dialog. */
export interface ReportDialog {
  /** The file name once it was made (the dialog then says what to do with it). */
  saved: string | null;
}
export type TransportKind = 'internet' | 'local' | 'solo';

export interface AppLocation {
  /** `location.search`, e.g. "?join=ABCDE&t=local". */
  search: string;
  /** `location.hash`, e.g. "#save=v2.…". */
  hash: string;
  /** The page address without query or fragment, used to build invite and save links. */
  base: string;
  /** Remove the fragment from the address bar (so a reload does not open the save again). */
  clearHash(): void;
}

export interface ShareData {
  title: string;
  text: string;
  url?: string;
  file?: { name: string; text: string };
}

export interface AppDeps {
  /** A transport of the given kind. 'solo' must need no network (an in-memory hub). */
  transport(kind: TransportKind): Transport;
  /** Where this device keeps its automatic saves. */
  saves: SaveStore;
  /** Where this device keeps its name and device token. */
  identity: SaveStore;
  location: AppLocation;
  appVersion: string;
  /** Write text to the clipboard; reject when not allowed. Absent: the link is shown instead. */
  clipboard?: (text: string) => Promise<void>;
  /** The Web Share API, when the browser has it. Reject with name 'AbortError' when cancelled. */
  share?: (data: ShareData) => Promise<void>;
  /** Hand the browser a file to save. */
  download?: (name: string, text: string) => void;
  scheduler?: Scheduler;
  /** 32 hexadecimal characters; defaults to the platform's cryptographic random source. */
  randomToken?: () => string;
  /** Overrides for every OnlineRoom (tests shorten retries and timeouts). */
  online?: Partial<OnlineOptions>;
  /** Pause before each autoplay move. Default: the room's bot speed (see session/pacing.ts). */
  autoplayDelayMs?: number;
  /** True when the device knows it has no connection (navigator.onLine === false). */
  isOffline?: () => boolean;
}

export interface ResumeSetup {
  save: SaveEnvelope;
  source: 'device' | 'link' | 'file';
  summary: ReturnType<typeof saveSummary>;
  sameRules: boolean;
  /** The saved player (human) seats; one of them is "you". */
  seats: { index: number; name: string; color: SeatColor }[];
  chosen: number | null;
}

export interface LinkBox {
  title: string;
  text: string;
  hint: string;
}

export interface AppState {
  name: string;
  /** A room code to show in the join boxes (from `?join=` or typed). */
  joinCode: string;
  /** Which menu field to focus first (from `?join=`). */
  focus: 'name' | 'join' | null;
  transportKind: 'internet' | 'local';
  busy: string | null;
  error: string | null;
  /** The error is that the host runs another version: the menu offers to refresh the page. */
  errorReload?: boolean;
  notice: string | null;
  linkBox: LinkBox | null;
  saves: SaveListing[];
  resume: ResumeSetup | null;
  online: OnlineRoom | null;
  /**
   * The room's connection status (null with no room). Kept in the state, not only read from the
   * room, so that a change of it (the host closed the connection, a reconnect began) is a change
   * of the state: views redraw on that even when the room itself did not change.
   */
  connection: OnlineStatus | null;
  solo: boolean;
  autoplay: boolean;
  /** The last refused move of this player (the code says why; see refusalText in gameText.ts). */
  moveError: { code: string; message: string } | null;
  installAvailable: boolean;
  /** How to install on this browser when it offers no install button, or null. */
  installNote: string | null;
  /** The replay viewer, when open (it shows over whatever else is going on). */
  replay: ReplayScreen | null;
  /**
   * This device could not store the automatic save of the current game (its storage is full or
   * blocked): the interface should say "use Save link or Download save file".
   */
  cannotStore: boolean;
  /** The rules-problem dialog, when open. */
  report: ReportDialog | null;
}

export interface Banner {
  kind: 'sending' | 'reconnecting' | 'taking-over' | 'lost' | 'closed';
  text: string;
  actions: ('host-copy' | 'menu' | 'reload' | 'rejoin' | 'play-here')[];
}

/** The time limits a new solo game starts with: all three off (the solo set-up can switch them on). */
export const SOLO_TIMERS: Pick<RoomSettings, 'factoryOpTimeoutMs' | 'roundEndTimeoutMs' | 'stepTimeoutMs'> = {
  factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, stepTimeoutMs: 0,
};

export const NAME_KEY = 'fs.name';
export const TOKEN_KEY = 'fs.token';
/** The look of the board this device's player chose last as a host: their next room starts with it. */
export const THEME_KEY = 'fs.theme';
const NOTICE_MS = 5000;

// ── Words ────────────────────────────────────────────────────────────────────────

export function joinErrorMessage(kind: JoinErrorKind, code: string | null, detail?: string): string {
  switch (kind) {
    case 'no-room':
      return code ? `There is no game with the code ${code}. Check the code, or ask the host whether the room is still open.`
        : 'There is no game with that code.';
    case 'broker-unreachable':
      return 'Could not reach the matchmaking service. Check your internet connection and try again.';
    case 'no-route':
      return 'Found the room, but could not connect to the host. A router, firewall, or VPN is usually in the way. '
        + 'Try a different network (a phone on mobile data, for example), or open the network check page.';
    case 'timeout':
      return 'The connection timed out. Try again; if it keeps happening, open the network check page.';
    case 'code-taken':
      return 'That room code is already in use. Try again for a new code.';
    case 'version':
      return detail || 'The host runs another version of the game. Everyone refresh the page, then join again.';
    case 'other':
      return detail || 'Could not connect.';
  }
}

/** Plain words for any failure while hosting or joining. */
export function connectErrorMessage(e: unknown, code: string | null): string {
  if (e instanceof JoinError) return joinErrorMessage(e.kind, code, e.message);
  if (e instanceof Error && e.message) return e.message;
  return 'Something went wrong while connecting.';
}

const SAVE_TEXT: Record<SaveErrorKind, string> = {
  truncated: 'This save link is incomplete. It was probably cut off when it was sent; ask for the save file instead.',
  corrupt: 'This is not a Factory Spaghetti save.',
  'unsupported-version': 'This save was made by a newer version of the game. Reload the page to update, then try again.',
  invalid: 'This save is damaged and cannot be resumed.',
  // The old-saves statement (see SAVES_BROKEN_THROUGH). A shared building (#57) is a safety check and says the same.
  'shared-building': oldSavesText(),
  'old-version': oldSavesText(),
};

export function saveErrorMessage(e: unknown, source: 'device' | 'link' | 'file'): string {
  if (e instanceof SaveError) {
    if (e.kind === 'truncated' && source === 'file') return 'This save file is incomplete. It may not have finished downloading.';
    return SAVE_TEXT[e.kind];
  }
  return 'Could not read this save.';
}

const CLOSED_TEXT: Record<string, string> = {
  full: 'The game is full.',
  ended: 'The host ended the game.',
  replaced: REPLACED_TEXT,
  invalid: 'The host did not accept this player name or device.',
  'host-device': HOST_DEVICE_TEXT,
};

/** Said on the host's device when someone was turned away for running another version of the game. */
export function refusedVersionText(name: string, theirs: string | null, mine: string): string {
  if (theirs && sameRelease(theirs, mine)) {
    return `${name} could not join: their copy of ${versionDisplay(mine).text} differs from yours. Everyone refresh the page, then join again.`;
  }
  const v = theirs ? `version ${versionDisplay(theirs).text}` : 'an older version';
  return `${name} could not join: their game is ${v} and yours is ${versionDisplay(mine).text}. Everyone refresh the page, then join again.`;
}

/** Said once to a page that came back to the lobby after its seat's hold ran out (a newcomer again). */
export const REJOINED_FRESH_TEXT = `You were away for more than ${Math.round(LOBBY_HOLD_MS / 1000)} seconds, so you joined again. Press Ready when you are set.`;

/** The words while this page joins again by itself because its link stopped answering. */
export const NOT_CONNECTED_TEXT = 'Not connected. Joining again…';
/** The words while a request has waited a second or more for the host's answer. */
export const SENDING_TEXT = 'Sending…';
/** The words while players wait for a host whose page is hidden (its phone locked or switched apps). */
export const HOST_HIDDEN_TEXT = 'Lost the connection to the host, whose screen is off or in another app. Waiting for the host to come back…';

/**
 * Said to a player the host removed. It is not a ban: during a game a bot plays their seat
 * until they join again with the room code; in the lobby their seat was opened.
 */
export function kickedText(room: Room | null): string {
  const code = room?.code ? ` ${room.code}` : '';
  const again = `You can join again with the room code${code}.`;
  if (room && room.phase !== 'lobby') return `The host removed you from this game; a bot plays your seat. ${again}`;
  return `The host removed you from this game. ${again}`;
}

/** The connection banner for a room, or null while all is well. */
export function connectionBanner(online: OnlineRoom, appVersion = 'dev'): Banner | null {
  const room = online.client.room;
  switch (online.status) {
    case 'online':
      // A host with no player's link alive whose check with the matchmaking service got no answer:
      // the game waits (wakeHold.ts).
      if (online.waitingForConnection) return { kind: 'reconnecting', text: HOST_OFFLINE_TEXT, actions: [] };
      // A request that has waited a second for the host's answer (a quiet rejoin follows if none comes).
      // (Also the host's own move waiting for the answer to a check of the room code.)
      return online.client.sending ? { kind: 'sending', text: SENDING_TEXT, actions: [] } : null;
    case 'reconnecting': {
      if (online.quiet) return { kind: 'reconnecting', text: NOT_CONNECTED_TEXT, actions: [] };
      if (online.client.hostHidden) return { kind: 'reconnecting', text: HOST_HIDDEN_TEXT, actions: [] };
      const next = room ? chooseSuccessor(room) : null;
      const name = next !== null ? room?.seats[next]?.name : undefined;
      const who = next !== null && next === online.client.seat ? 'you will take over as host' : name ? `${name} will take over` : 'another player will take over';
      return { kind: 'reconnecting', text: `Lost the connection to the host. Reconnecting… If the host has left, ${who}.`, actions: [] };
    }
    case 'taking-over':
      return { kind: 'taking-over', text: 'The host left. You are taking over as host…', actions: [] };
    case 'lost':
      return {
        kind: 'lost',
        text: 'Could not reach anyone hosting this game. This device still holds the game as it was; you can host it from this copy.',
        actions: room && online.client.seat !== null ? ['host-copy', 'menu'] : ['menu'],
      };
    case 'closed': {
      const why = online.closedWhy;
      const mine = online.client.seat !== null ? room?.seats[online.client.seat]?.name ?? null : null;
      const text = why === 'kicked' ? kickedText(room)
        : why === 'version' ? versionMismatchText(online.client.hostApp, appVersion)
          : why === 'name-taken' ? nameTakenText(mine)
            : (why && CLOSED_TEXT[why]) || 'The room closed.';
      return {
        kind: 'closed',
        text,
        actions: why === 'version' ? ['reload', 'menu'] : why === 'kicked' ? ['rejoin', 'menu']
          : why === 'replaced' || why === 'name-taken' ? ['play-here', 'menu'] : ['menu'],
      };
    }
  }
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "saved today 14:05", "saved yesterday", "saved Tuesday", "saved 3 Nov". */
export function savedWhen(savedAt: number, now: number): string {
  const d = new Date(savedAt);
  const n = new Date(now);
  const day = (x: Date): number => Math.floor(new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime() / 86_400_000);
  const diff = day(n) - day(d);
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (diff <= 0) return `saved today ${hhmm}`;
  if (diff === 1) return 'saved yesterday';
  if (diff < 7) return `saved ${DAY_NAMES[d.getDay()]}`;
  return `saved ${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() !== n.getFullYear() ? ` ${d.getFullYear()}` : ''}`;
}

/** Five code letters from whatever was typed or pasted (an invite link gives its code). */
export function cleanCodeInput(text: string): string {
  const full = normalizeCode(text);
  if (full) return full;
  let out = '';
  for (const ch of text.toUpperCase()) {
    if (CODE_LETTERS.includes(ch)) out += ch;
    if (out.length === 5) break;
  }
  return out;
}

/** The notice when a new host never had moves this device saw, and they could not all be made again. */
export function rollbackText(r: { at: number; lost: number }): string {
  const moves = r.lost === 1 ? 'move' : `${r.lost} moves`;
  return `The new host had not received ${r.lost === 1 ? 'a move' : `${r.lost} moves`} seen on this device after move ${r.at}, `
    + `so the game went on without ${r.lost === 1 ? 'it' : 'them'}. Make your ${moves} again if still allowed.`;
}

/** The page's own address: origin and path only (no query such as ?debug, no fragment). */
export function pageAddress(base: string): string {
  try {
    const url = new URL(base);
    return url.origin + url.pathname;
  } catch {
    return base.replace(/[?#].*$/, '');
  }
}

/**
 * An invite link: the page plus ?join=CODE. A room on the same-browser transport (tabs of one
 * browser, for testing) keeps t=local, since its invite only works that way.
 */
export function inviteUrl(base: string, code: string, sameBrowser: boolean): string {
  const link = inviteLink(pageAddress(base), code);
  return sameBrowser ? `${link}&t=local` : link;
}

/** A save link: the page plus #save=…, and nothing else (a save opens on any device and transport). */
export function saveUrl(base: string, packed: string): string {
  return `${pageAddress(base)}#save=${packed}`;
}

/** Whether anyone has rolled the dice yet in this game (from the journal when it starts at the beginning). */
export function hasRolled(room: Room, journal: JournalData | null): boolean {
  const g = room.game;
  if (!g) return false;
  if (journal && journalFrom(journal) === 0) return journal.moves.some(m => m.type === 'ROLL_DICE');
  return true; // a resumed game, or no journal: assume it has, and keep it
}

/** A saved game with a single person and bots in every other seat (it needs no network). */
export function isSoloSave(save: SaveEnvelope): boolean {
  return save.room.seats.filter(s => s.kind === 'human').length === 1;
}

export function makeDeviceToken(): string {
  const a = new Uint8Array(16);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}

// ── Controller ─────────────────────────────────────────────────────────────────────

export class AppController {
  state: AppState;
  readonly token: string;
  /** Settles once the start-up work (a save in the address) is done. */
  readonly ready: Promise<void>;

  private readonly deps: AppDeps;
  private readonly sched: Scheduler;
  private readonly listeners = new Set<() => void>();
  private offRoom: (() => void) | null = null;
  private offVersion: (() => void) | null = null;
  private offPreview: (() => void) | null = null;
  private offChatRefused: (() => void) | null = null;
  private readonly chatRefusedListeners = new Set<(r: ChatRefusal) => void>();
  private readonly previewListeners = new Set<(seat: number, p: Preview | null) => void>();
  /** Seats whose preview the listeners were last told is showing. */
  private readonly livePreviews = new Set<number>();
  private stopAuto: (() => void) | null = null;
  private noticeTimer: unknown = null;
  private installer: (() => void) | null = null;

  constructor(deps: AppDeps) {
    this.deps = deps;
    this.sched = deps.scheduler ?? realScheduler;
    const savedName = cleanName(deps.identity.get(NAME_KEY) ?? '').slice(0, NAME_MAX);
    let token = deps.identity.get(TOKEN_KEY) ?? '';
    if (!/^[0-9a-f]{32}$/.test(token)) {
      token = (deps.randomToken ?? makeDeviceToken)();
      deps.identity.set(TOKEN_KEY, token);
    }
    this.token = token;
    const params = new URLSearchParams(deps.location.search);
    const joinCode = codeFromLocation(deps.location.search) ?? '';
    this.state = {
      name: savedName,
      joinCode,
      focus: joinCode ? (savedName ? 'join' : 'name') : null,
      transportKind: params.get('t') === 'local' ? 'local' : 'internet',
      busy: null,
      error: null,
      notice: null,
      linkBox: null,
      saves: listSaves(deps.saves),
      resume: null,
      online: null,
      connection: null,
      solo: false,
      autoplay: false,
      moveError: null,
      installAvailable: false,
      installNote: null,
      replay: null,
      cannotStore: false,
      report: null,
    };
    const fromHash = saveFromHash(deps.location.hash);
    if (fromHash !== null) {
      deps.location.clearHash();
      this.ready = this.loadSaveText(fromHash, 'link');
    } else {
      this.ready = Promise.resolve();
    }
  }

  // ── Plumbing ────────────────────────────────────────────────────────────────────

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private emit(): void {
    for (const fn of [...this.listeners]) fn();
  }

  private set(patch: Partial<AppState>): void {
    // The offer to refresh belongs to the version error only.
    if ('error' in patch && !('errorReload' in patch)) patch = { ...patch, errorReload: false };
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  get screen(): Screen {
    if (this.state.replay) return 'replay';
    if (this.state.resume) return 'resume-setup';
    const room = this.state.online?.client.room;
    if (!this.state.online || !room) return 'menu';
    if (room.phase === 'lobby' || room.hold) return 'lobby';
    return 'game';
  }

  /** The room as this device last saw it. */
  get room(): Room | null {
    return this.state.online?.client.room ?? null;
  }

  get mySeat(): number | null {
    return this.state.online?.client.seat ?? null;
  }

  get banner(): Banner | null {
    return this.state.online ? connectionBanner(this.state.online, this.deps.appVersion) : null;
  }

  /** Milliseconds until a host-clock deadline. */
  msLeft(deadline: number | null): number | null {
    return this.state.online ? this.state.online.client.msLeft(deadline) : null;
  }

  get canShare(): boolean {
    return !!this.deps.share;
  }

  /** The app's full version label, e.g. "0.1.1+abc1234" (the views show it without the build). */
  get appVersion(): string {
    return this.deps.appVersion;
  }

  /** A short notice in the toast (for the screens, e.g. when the introduction could not be opened). */
  showNotice(text: string): void {
    this.notify(text);
  }

  private notify(text: string): void {
    if (this.noticeTimer !== null) this.sched.clearTimeout(this.noticeTimer);
    this.noticeTimer = this.sched.setTimeout(() => {
      this.noticeTimer = null;
      if (this.state.notice === text) this.set({ notice: null });
    }, NOTICE_MS);
    this.set({ notice: text });
  }

  dismissError(): void { this.set({ error: null, errorReload: false, moveError: null }); }
  dismissLinkBox(): void { this.set({ linkBox: null }); }

  // ── Identity ────────────────────────────────────────────────────────────────────

  setName(raw: string): void {
    const name = raw.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, NAME_MAX);
    this.deps.identity.set(NAME_KEY, name.trim());
    this.state = { ...this.state, name };
    // No emit: the name field owns its text while the player types.
  }

  /** The name to use, or null (with an error shown) when it is empty. */
  private validName(): string | null {
    const name = cleanName(this.state.name).slice(0, NAME_MAX).trim();
    if (name.length === 0) {
      this.set({ error: 'Enter your name first (1 to 20 characters).', focus: 'name' });
      return null;
    }
    return name;
  }

  setJoinCode(text: string): string {
    const code = cleanCodeInput(text);
    this.state = { ...this.state, joinCode: code };
    return code;
  }

  // ── Install hint ───────────────────────────────────────────────────────────────

  /** Called by the install shell when the browser offers (or withdraws) installing. */
  setInstaller(fn: (() => void) | null): void {
    this.installer = fn;
    this.set({ installAvailable: fn !== null });
  }

  install(): void {
    const fn = this.installer;
    this.setInstaller(null);
    fn?.();
  }

  /** A short "how to install" note for browsers that never offer an install button (see install.ts). */
  setInstallNote(text: string | null): void {
    this.set({ installNote: text });
  }

  dismissInstall(): void { this.set({ installAvailable: false, installNote: null }); }

  // ── Rooms ───────────────────────────────────────────────────────────────────────

  private options(kind: TransportKind, name: string): OnlineOptions {
    return {
      transport: this.deps.transport(kind),
      name,
      token: this.token,
      store: this.deps.saves,
      appVersion: this.deps.appVersion,
      ...(this.deps.scheduler ? { scheduler: this.deps.scheduler } : {}),
      ...this.deps.online,
    };
  }

  private attach(online: OnlineRoom, solo: boolean): void {
    this.detach();
    this.offRoom = online.subscribe(() => this.onRoomChange());
    // The host hears who was turned away for running another version of the game.
    this.offVersion = online.onVersionRefused(r => this.notify(refusedVersionText(r.name, r.app, this.deps.appVersion)));
    // The room's ClientSession stays the same across reconnects and a host change.
    this.offPreview = online.client.onPreview((seat, p) => this.emitPreview(seat, p));
    this.offChatRefused = online.client.onChatRefused((r) => { for (const fn of [...this.chatRefusedListeners]) fn(r); });
    this.set({ online, connection: online.status, solo, busy: null, error: null, resume: null, moveError: null, autoplay: false });
  }

  private detach(): void {
    this.offRoom?.();
    this.offRoom = null;
    this.offVersion?.();
    this.offVersion = null;
    this.offPreview?.();
    this.offPreview = null;
    this.offChatRefused?.();
    this.offChatRefused = null;
    for (const seat of [...this.livePreviews]) this.emitPreview(seat, null);
    this.stopAutoplay();
  }

  private onRoomChange(): void {
    const o = this.state.online;
    if (o && o.status === 'closed') this.stopAutoplay();
    const cannotStore = !!o?.client.storageFailed;
    if (cannotStore !== this.state.cannotStore) this.state = { ...this.state, cannotStore };
    const connection = o?.status ?? null;
    if (connection !== this.state.connection) this.state = { ...this.state, connection };
    const undone = o?.client.takeRollback();
    if (undone) {
      this.notify(rollbackText(undone));
    }
    if (o?.client.takeRejoinedFresh()) this.notify(REJOINED_FRESH_TEXT);
    this.emit();
  }

  private async connect(busy: string, code: string | null, fn: () => Promise<OnlineRoom>, solo = false): Promise<OnlineRoom | null> {
    if (this.state.busy) return null;
    this.set({ busy, error: null });
    try {
      const online = await fn();
      this.attach(online, solo);
      return online;
    } catch (e) {
      this.set({ busy: null, error: connectErrorMessage(e, code), errorReload: e instanceof JoinError && e.kind === 'version' });
      return null;
    }
  }

  async host(): Promise<void> {
    const name = this.validName();
    if (!name) return;
    if (this.needsConnection(this.state.transportKind, 'Hosting a game')) return;
    const online = await this.connect('Opening a room…', null, () => OnlineRoom.host(this.options(this.state.transportKind, name)));
    if (online) await this.startWithLastTheme(online);
  }

  async join(text?: string): Promise<void> {
    const name = this.validName();
    if (!name) return;
    const code = normalizeCode(text ?? this.state.joinCode);
    if (!code) {
      this.set({ error: 'A room code is five letters (there is no I or O).', focus: 'join' });
      return;
    }
    this.state = { ...this.state, joinCode: code };
    if (this.needsConnection(this.state.transportKind, 'Joining a game')) return;
    await this.connect(`Joining ${code}…`, code, () => OnlineRoom.join({ ...this.options(this.state.transportKind, name), code }));
  }

  /** A game against bots on this device only: an in-memory room with bots in every other seat. */
  async solo(): Promise<void> {
    const name = this.validName();
    if (!name) return;
    const online = await this.connect('Setting up the table…', null, () => OnlineRoom.host(this.options('solo', name)), true);
    if (!online) return;
    // A solo game starts with no time limits at all (nobody waits for the player): no operate timer,
    // no round-end timer and no time limit for each step. Set once here: the solo set-up has the same
    // three steppers as the lobby, and what the player chooses there stands (also through a change of
    // the player count). A solo game resumed from a save keeps what was saved.
    const st = online.client.room?.settings;
    if (st && (st.factoryOpTimeoutMs !== 0 || st.roundEndTimeoutMs !== 0 || st.stepTimeoutMs !== 0)) {
      await online.client.configure(SOLO_TIMERS);
    }
    await this.startWithLastTheme(online);
    await this.fillSolo();
  }

  /** A new room (never a resumed one) starts with the look its host chose last on this device. */
  private async startWithLastTheme(online: OnlineRoom): Promise<void> {
    const stored = this.deps.identity.get(THEME_KEY);
    const last = isThemeId(stored) ? stored : NEW_GAME_THEME;
    const room = online.client.room;
    if (room && last !== themeOf(room.settings.theme)) await online.client.configure({ theme: last });
  }

  private async fillSolo(): Promise<void> {
    const online = this.state.online;
    const room = online?.client.room;
    if (!online || !room || room.phase !== 'lobby') return;
    for (const s of room.seats) {
      if (s.kind === 'open') await online.client.setSeat(s.index, 'bot', DEFAULT_BOT_ID);
    }
    await online.client.setReady(true);
  }

  /** Leave the room on purpose and go back to the menu. A solo room ends; a host hands over. */
  leave(): void {
    const online = this.state.online;
    const solo = this.state.solo;
    // A solo game left before its first roll is not worth keeping: nothing has happened yet.
    const room = online?.client.room ?? null;
    const untouched = solo && !!room?.game && !room.game.gameOver && !hasRolled(room, online?.client.journal ?? null);
    this.detach();
    online?.leave(solo ? { endRoom: true } : {});
    if (untouched && room) this.forget(saveKey(room.code), room.code);
    this.set({
      online: null, connection: null, solo: false, error: null, moveError: null, linkBox: null, report: null, saves: listSaves(this.deps.saves), focus: null,
    });
  }

  backToMenu(): void {
    this.leave();
  }

  /** After the host removed this player: join the same room again (they get their seat back). */
  async rejoin(): Promise<void> {
    const code = this.state.online?.code ?? null;
    this.leave();
    if (code) await this.join(code);
  }

  // ── Previews (what the active player is considering) ──────────────────────────────

  /**
   * Show the other players the piece, Mine or meeple this player is considering, or the belts they
   * are planning (null: nothing any more). Sent only when it is this player's turn to place one (for
   * belts: their actions step); never in a solo game or while the autopilot plays. Never throws.
   * Returns false when the session could not take it now (offer it again later); true when it was
   * taken, or when nothing is to be sent here at all (solo, autopilot, no session).
   */
  sendPreview(p: Preview | null): boolean {
    if (this.state.solo || this.state.autoplay || !this.client) return true;
    return this.client.sendPreview(p);
  }

  /**
   * Another player's preview: (seat, preview), or (seat, null) when it is gone (the move was made,
   * the turn moved on, the connection changed, or the room was left). Follows whichever room is
   * open; the returned function stops listening.
   */
  onPreview(fn: (seat: number, p: Preview | null) => void): () => void {
    this.previewListeners.add(fn);
    return () => { this.previewListeners.delete(fn); };
  }

  private emitPreview(seat: number, p: Preview | null): void {
    if (p) this.livePreviews.add(seat);
    else this.livePreviews.delete(seat);
    for (const fn of [...this.previewListeners]) {
      try { fn(seat, p); } catch (e) {
        // eslint-disable-next-line no-console
        console.error('AppController: preview listener failed', e);
      }
    }
  }

  // ── Chat ────────────────────────────────────────────────────────────────────────

  /**
   * Whether this screen has the chat: a room online (internet or same-browser tabs), in the lobby,
   * the game and at game over. Never in a solo game, on the start menu or in the replay viewer.
   */
  get chatAvailable(): boolean {
    const s = this.state;
    return !!s.online && !s.solo && !s.replay && !s.resume && !!s.online.client.room;
  }

  /** Whether chat messages can be sent now (connected to the host). */
  get chatConnected(): boolean {
    const o = this.state.online;
    return !!o && o.status === 'online' && o.client.status === 'joined';
  }

  /** Send a chat message to everyone in the room (see ChatSend). Never in a solo game. */
  sendChat(text: string): ChatSend {
    if (!this.chatAvailable) return 'offline';
    return this.client?.sendChat(text) ?? 'offline';
  }

  /**
   * A chat message of the host's refusing (too fast, or this device is no longer in the room): its
   * code and text. Follows whichever room is open; the returned function stops listening.
   */
  onChatRefused(fn: (r: ChatRefusal) => void): () => void {
    this.chatRefusedListeners.add(fn);
    return () => { this.chatRefusedListeners.delete(fn); };
  }

  /**
   * A chat message this device's player sent: one the host confirmed as ours, or one from our seat
   * under our seat's name (a person who takes over a seat is not the one who wrote before).
   */
  isOwnChat(e: ChatEntry): boolean {
    const client = this.client;
    if (!client) return false;
    if (client.ownChat.has(e.id)) return true;
    if (e.seat === null || e.seat !== client.seat) return false;
    const name = client.room?.seats[e.seat]?.name;
    return name !== undefined && sameName(name, e.name);
  }

  // ── Lobby ───────────────────────────────────────────────────────────────────────

  private async command(p: Promise<ActResult> | null): Promise<boolean> {
    if (!p) return false;
    const res = await p;
    if (!res.ok) { this.set({ error: res.error.message }); return false; }
    return true;
  }

  private get client(): OnlineRoom['client'] | null {
    return this.state.online?.client ?? null;
  }

  setReady(ready: boolean): Promise<boolean> { return this.command(this.client?.setReady(ready) ?? null); }
  setColor(color: SeatColor): Promise<boolean> { return this.command(this.client?.setColor(color) ?? null); }
  kick(seat: number): Promise<boolean> { return this.command(this.client?.kick(seat) ?? null); }
  start(): Promise<boolean> { return this.command(this.client?.start() ?? null); }
  continueGame(): Promise<boolean> { return this.command(this.client?.resumeGame() ?? null); }
  assign(waitingId: string, seat: number): Promise<boolean> { return this.command(this.client?.assign(waitingId, seat) ?? null); }
  /** The host puts a bot in a seat (an open seat, or an absent player's): the Medium Bot unless another level is named. */
  seatToBot(seat: number, botId: string = DEFAULT_BOT_ID): Promise<boolean> { return this.command(this.client?.setSeat(seat, 'bot', botId) ?? null); }
  /**
   * The host changes which kind of bot (bots/registry.ts) plays a bot seat. In the lobby the seat
   * takes the new bot's name; in a resumed game waiting to continue, the seat keeps its name.
   */
  setBotKind(seat: number, botId: string): Promise<boolean> {
    const s = this.room?.seats[seat];
    if (!s || s.kind !== 'bot' || s.botId === botId) return Promise.resolve(false);
    return this.command(this.client?.setSeat(seat, 'bot', botId) ?? null);
  }
  /**
   * The host changes the level (Easy, Medium, Hard) of the bot that plays a seat during a game: a
   * bot seat, or a player's seat a bot plays or will play (botRoleOf). Takes effect from that
   * seat's next decision.
   */
  setBotLevel(seat: number, botId: string): Promise<boolean> {
    const room = this.room;
    const s = room?.seats[seat];
    if (!room || !s || !botRoleOf(room, s) || seatBotId(s) === botId) return Promise.resolve(false);
    return this.command(this.client?.setBotLevel(seat, botId) ?? null);
  }
  openSeat(seat: number): Promise<boolean> { return this.command(this.client?.setSeat(seat, 'open') ?? null); }

  /** The host sets how fast bots move (lobby or game): 'instant', 'fast' or 'normal'. */
  setBotSpeed(speed: BotSpeed): Promise<boolean> {
    return this.command(this.client?.configure({ botSpeed: speed }) ?? null);
  }

  /**
   * The host chooses the look of the board for everyone (lobby or game). Remembered on this device
   * for the next room it hosts.
   */
  async setTheme(theme: ThemeId): Promise<boolean> {
    const ok = await this.command(this.client?.configure({ theme }) ?? null);
    if (ok) this.deps.identity.set(THEME_KEY, theme);
    return ok;
  }

  async configure(patch: Partial<RoomSettings>): Promise<boolean> {
    const ok = await this.command(this.client?.configure(patch) ?? null);
    if (ok && this.state.solo) await this.fillSolo();
    return ok;
  }

  // ── The introduction before the first move (the host's lobby setting) ────────────

  /**
   * The host, in the lobby (also of a solo game): whether the game starts with the introduction,
   * which every person at the table then watches before the first move.
   */
  setIntroAtStart(on: boolean): void {
    void this.configure({ intro: on });
  }

  /** The current room is held for the introduction: no move, bot or timer until everyone has finished it. */
  get introPending(): boolean {
    return introPending(this.room);
  }

  /** This device's seat is still in the room's list of people watching the introduction. */
  get introWaitingForMe(): boolean {
    const seat = this.mySeat;
    return seat !== null && introWaitingSeats(this.room).includes(seat);
  }

  /** The names of the seats still watching the introduction, in seat order. */
  get introWaitingNames(): string[] {
    const room = this.room;
    return introWaitingSeats(room).map(i => room?.seats[i]?.name || `Seat ${i + 1}`);
  }

  /** This player has finished (or skipped) the introduction. Does nothing when the room is not held for it. */
  introDone(): void {
    if (!this.introPending) return;
    void this.client?.introDone();
  }

  /** The host starts the game now for everyone still watching the introduction. Does nothing when the room is not held. */
  introSkipAll(): void {
    const room = this.room;
    if (!room || !introPending(room) || this.mySeat !== room.hostSeat) return;
    void this.command(this.client?.introSkipAll() ?? null);
  }

  copyInvite(): Promise<void> {
    const online = this.state.online;
    if (!online) return Promise.resolve();
    const link = inviteUrl(this.deps.location.base, online.code, this.state.transportKind === 'local' && !this.state.solo);
    return this.copy(link, 'Invite link copied. Send it to the other players.', 'Invite link');
  }

  inviteText(): string {
    const online = this.state.online;
    if (!online) return '';
    return inviteUrl(this.deps.location.base, online.code, this.state.transportKind === 'local' && !this.state.solo);
  }

  private async copy(text: string, done: string, title: string): Promise<void> {
    const write = this.deps.clipboard;
    if (write) {
      try {
        await write(text);
        this.notify(done);
        return;
      } catch {
        // fall through to the text box
      }
    }
    this.set({ linkBox: { title, text, hint: 'Copying is not available here. Select the text and copy it by hand.' } });
  }

  // ── Playing ─────────────────────────────────────────────────────────────────────

  async act(action: Action): Promise<boolean> {
    const client = this.client;
    if (!client) return false;
    const res = await client.act(action);
    if (!res.ok) { this.set({ moveError: res.error }); return false; }
    if (this.state.moveError) this.set({ moveError: null });
    return true;
  }

  roll(): Promise<boolean> {
    return this.act({ type: 'ROLL_DICE', rolls: [] });
  }

  toggleAutoplay(): void {
    if (this.stopAuto) { this.stopAutoplay(); this.emit(); return; }
    const client = this.client;
    if (!client) return;
    this.stopAuto = autoplay(client, {
      // As fast as the room's bot speed: paced so each move can be followed on the table.
      delayMs: this.deps.autoplayDelayMs ?? ((room, offTurn): number => botPauseMs(room.settings, lastMoveOf(room.lastEvents), offTurn)),
      ...(this.deps.scheduler ? { scheduler: this.deps.scheduler } : {}),
    });
    this.set({ autoplay: true });
  }

  private stopAutoplay(): void {
    if (!this.stopAuto) return;
    this.stopAuto();
    this.stopAuto = null;
    this.state = { ...this.state, autoplay: false };
  }

  /** Take a seat back from the host's stand-in bot. */
  takeSeatBack(): Promise<boolean> {
    const seat = this.mySeat;
    return this.command(seat === null ? null : this.client?.setAutopilot(seat, false) ?? null);
  }

  // ── Pausing a solo game ─────────────────────────────────────────────────────────

  /**
   * "Pause game" is offered: a solo game under way on this device (started, not over, not waiting
   * in its lobby or for the introduction), not paused yet. Never in a game with other people. (Also
   * while the replay viewer is open over the game: a hidden page then pauses the game under it.)
   */
  get canPause(): boolean {
    return this.state.solo && !!this.state.online?.hostSession && mayPause(this.room) && !this.paused;
  }

  /** The solo game on screen is paused (Room.paused): the "Game paused" panel shows, with Resume. */
  get paused(): boolean {
    return this.state.solo && isPaused(this.room);
  }

  /**
   * Pause the solo game: the bots stop and no time limit runs until resume(); no move can be made
   * meanwhile. Does nothing in any other game.
   */
  pause(): void {
    if (!this.canPause) return;
    this.state.online?.hostSession?.setPaused(true);
  }

  /** Play on after a pause: every time limit starts again with its full time, and the bots carry on. */
  resume(): void {
    if (!this.paused) return;
    this.state.online?.hostSession?.setPaused(false);
  }

  /**
   * The page was hidden (another app or tab, the screen turned off): a solo game under way pauses
   * itself, so no time limit can run out unseen and the player finds the game where it stood. It
   * stays paused when the player comes back, until they press Resume. A game with other people goes on.
   */
  pageHidden(): void {
    this.pause();
  }

  /**
   * The page was hidden or shown again (online rooms): a host tells the players its page is hidden,
   * so they wait for it longer before anyone takes over; a player's page shown again checks that its
   * link still answers (and joins again quietly if not).
   */
  pageVisibility(hidden: boolean): void {
    if (this.state.solo) return;
    this.state.online?.setPageHidden(hidden);
  }

  /** The host's clock stands still (wakeHold.ts): countdowns stand still and the ten-second call stays silent. */
  get clockStopped(): boolean {
    return !!this.state.online?.client.clockStopped;
  }

  /** The browser came back online or its network changed (main.ts): a host checks its room code. */
  networkChanged(): void {
    this.state.online?.networkChanged();
  }

  /** A request of this player has waited a second or more for the host's answer ("Sending…"). */
  get sending(): boolean {
    const o = this.state.online;
    return !!o && o.status === 'online' && o.client.sending;
  }

  /** On a page told "You joined from another tab or device": play on this page instead. */
  async playHere(): Promise<void> {
    await this.state.online?.playHere();
  }

  // ── Saving ──────────────────────────────────────────────────────────────────────

  private currentSave(forLink: boolean): SaveEnvelope | null {
    const room = this.room;
    if (!room || !room.game) {
      this.set({ error: 'There is no game to save yet.' });
      return null;
    }
    // A save file carries the moves so far (for the replay tool); a save link never does.
    return toSave(room, { savedAt: this.sched.now(), app: this.deps.appVersion }, { forLink, journal: forLink ? null : this.journal });
  }

  /** This device's journal of the current game, when it reaches the current move. */
  get journal(): JournalData | null {
    const client = this.client;
    return client && client.journalCurrent ? client.journal : null;
  }

  /** Write this device's move journal now (the page is being hidden or closed). */
  flushJournal(): void {
    this.state.online?.client.flushJournal();
  }

  /** The last move of this player the host refused in this session, with the reason. */
  get lastRefused(): RefusedMove | null {
    return this.client?.lastRefused ?? null;
  }

  /** The save link for the current game, or null. */
  async saveLink(): Promise<string | null> {
    const save = this.currentSave(true);
    if (!save) return null;
    return saveUrl(this.deps.location.base, await packLink(save));
  }

  async copySaveLink(): Promise<void> {
    const link = await this.saveLink();
    if (!link) return;
    const long = link.length > 2000 ? ' It is long: if a message app cuts it off, send the save file instead.' : '';
    await this.copy(link, `Save link copied (${link.length.toLocaleString('en-US')} characters).${long}`, 'Save link');
  }

  /** The save file of the current game (`.fsgame`, compressed text: save.ts packSaveFile), or null. */
  async saveFile(): Promise<{ name: string; text: string } | null> {
    const save = this.currentSave(false);
    if (!save) return null;
    const round = save.room.game ? roundFileTag(save.room.game) : 'round-0';
    return { name: `factory-spaghetti-${save.room.code}-${round}.fsgame`, text: await packSaveFile(save) };
  }

  async downloadSave(): Promise<void> {
    const file = await this.saveFile();
    if (!file) return;
    if (!this.deps.download) {
      this.set({ linkBox: { title: 'Save file', text: file.text, hint: 'Downloading is not available here. Copy this text into a file ending in .fsgame, or paste it into "Load a save" on the start menu of the other device.' } });
      return;
    }
    this.deps.download(file.name, file.text);
    this.notify(`Saved ${file.name}.`);
  }

  async shareSave(): Promise<void> {
    const link = await this.saveLink();
    const file = await this.saveFile();
    if (!link || !file) return;
    const room = this.room!;
    const text = `Factory Spaghetti, room ${room.code}, ${room.game ? roundLabel(room.game).toLowerCase() : 'round 0'}`;
    if (!this.deps.share) {
      this.set({ linkBox: { title: 'Save link', text: link, hint: 'Sharing is not available here. Select the link and copy it by hand.' } });
      return;
    }
    try {
      await this.deps.share({ title: 'Factory Spaghetti save', text, url: link, file });
    } catch (e) {
      if ((e as { name?: string } | null)?.name === 'AbortError') return;
      this.set({ linkBox: { title: 'Save link', text: link, hint: 'Sharing did not work. Select the link and copy it by hand.' } });
    }
  }

  // ── Replays ─────────────────────────────────────────────────────────────────────

  /** A replay of the current game: from the start when this device has every move. */
  private currentReplay(): ReplayFile | null {
    const room = this.room;
    if (!room || !room.game) {
      this.set({ error: 'There is no game to replay yet.' });
      return null;
    }
    const journal = this.journal ?? partialJournal(room.game, room.seq);
    return makeReplay(room, journal, { savedAt: this.sched.now(), app: this.deps.appVersion });
  }

  /** The replay file of the current game (`.fsreplay`, JSON). */
  replayFile(): { name: string; text: string } | null {
    const replay = this.currentReplay();
    if (!replay) return null;
    return { name: replayFileName(replay, this.room?.game ?? null), text: serializeReplay(replay) };
  }

  /** "Save replay": hand the browser the replay file. */
  downloadReplay(): void {
    const file = this.replayFile();
    if (!file) return;
    this.handOver(file, 'Replay file', 'Downloading is not available here. Copy this text into a file ending in .fsreplay.');
  }

  private handOver(file: { name: string; text: string }, title: string, hint: string): void {
    if (!this.deps.download) {
      this.set({ linkBox: { title, text: file.text, hint } });
      return;
    }
    this.deps.download(file.name, file.text);
    this.notify(`Saved ${file.name}.`);
  }

  /** "Watch this game again": open the viewer on the game this device is in. */
  watchThisGame(): Promise<void> {
    const replay = this.currentReplay();
    if (!replay) return Promise.resolve();
    return this.openReplay({ kind: 'this-game', replay, report: null, theme: themeOf(this.room?.settings.theme) });
  }

  /** A replay, report or save file, pasted or read from a file, opened in the viewer. */
  async openReplayText(text: string, source: 'paste' | 'file'): Promise<void> {
    let opened: ReturnType<typeof openPlaytestText>;
    let json = text;
    if (isCompressedSaveText(text)) {
      // A compressed save file: its JSON, then the same checks as a plain one.
      try {
        json = await compressedSaveJson(text);
      } catch (e) {
        this.set({ error: saveErrorMessage(e, 'file') });
        return;
      }
    }
    try {
      opened = openPlaytestText(json);
    } catch (e) {
      const msg = e instanceof ReplayError ? e.message : 'Could not read this replay.';
      const empty = e instanceof ReplayError && e.kind === 'empty' && source === 'file';
      this.set({ error: empty ? 'That file is empty.' : msg });
      return;
    }
    return this.openReplay(opened);
  }

  /** A replay file over the size limit was chosen (refused before it is read). */
  replayFileTooLarge(): void {
    this.set({ error: 'This file is too large to be a Factory Spaghetti replay.' });
  }

  private async openReplay(opened: { kind: ReplayScreen['kind']; replay: ReplayFile; report: ReportFile | null; theme?: ThemeId }): Promise<void> {
    const screen: ReplayScreen = {
      status: 'checking', progress: 0, kind: opened.kind, replay: opened.replay, cursor: null, report: opened.report, matchesReport: null,
      ...(opened.theme ? { theme: opened.theme } : {}),
    };
    this.set({ replay: screen, error: null, report: null });
    const cursor = await verifyReplay(opened.replay, {
      // Let the page draw the progress between batches of moves (on the app's clock, so tests control it).
      pause: () => new Promise<void>(resolve => { this.sched.setTimeout(resolve, 0); }),
      onProgress: (done, total) => {
        if (this.state.replay?.replay !== opened.replay) return;
        this.set({ replay: { ...this.state.replay, progress: total > 0 ? done / total : 1 } });
      },
    });
    const cur = this.state.replay;
    if (cur?.replay !== opened.replay) return; // closed (or replaced) while checking
    const reported = opened.report?.room.room.game ?? null;
    const matchesReport = reported && !cursor.refused
      ? sameGame(cursor.stateAt(cursor.length), reported) : null;
    this.set({ replay: { ...cur, status: 'ready', progress: 1, cursor, matchesReport } });
  }

  closeReplay(): void {
    this.set({ replay: null, error: null, saves: listSaves(this.deps.saves) });
  }

  // ── Report a rules problem ─────────────────────────────────────────────────────

  openReport(): void {
    if (!this.room?.game) return;
    this.set({ report: { saved: null } });
  }

  closeReport(): void {
    this.set({ report: null });
  }

  /** The report file for the current game, with the player's note. */
  reportFile(note: string): { name: string; text: string } | null {
    const room = this.room;
    if (!room || !room.game) return null;
    const report = makeReport({
      room, journal: this.journal, seat: this.mySeat, note, lastRefused: this.lastRefused,
      now: this.sched.now(), app: this.deps.appVersion,
    });
    return { name: reportFileName(report), text: serializeReport(report) };
  }

  /** Make the report file and hand it to the browser to save; the player sends it on. */
  saveReport(note: string): void {
    const file = this.reportFile(note);
    if (!file) { this.set({ report: null, error: 'There is no game to report on.' }); return; }
    if (!this.deps.download) {
      this.set({
        report: null,
        linkBox: { title: 'Rules problem report', text: file.text, hint: 'Downloading is not available here. Copy this text into a file ending in .fsreport and send it to the designer.' },
      });
      return;
    }
    this.deps.download(file.name, file.text);
    this.set({ report: { saved: file.name } });
  }

  // ── Saved games and resuming ───────────────────────────────────────────────────

  refreshSaves(): void {
    this.set({ saves: listSaves(this.deps.saves) });
  }

  /** "Watch replay" for a finished game on this device: its save and its stored moves. */
  watchSaved(key: string): Promise<void> {
    const text = this.deps.saves.get(key);
    if (text === null) { this.refreshSaves(); return Promise.resolve(); }
    try {
      const save = this.withJournal(parseSaveFile(text), readJournal(this.deps.saves, parseSaveFile(text).room.code));
      if (!save.journal || !save.room.game) {
        this.set({ error: 'The moves of this game are not kept on this device, so it cannot be replayed.' });
        return Promise.resolve();
      }
      const replay = makeReplay(save.room, save.journal, { savedAt: save.savedAt, app: save.app });
      return this.openReplay({ kind: 'save', replay, report: null, theme: themeOf(save.room.settings.theme) });
    } catch (e) {
      this.set({ error: saveErrorMessage(e, 'device') });
      return Promise.resolve();
    }
  }

  /** Remove a save and its stored moves, without a word (an untouched solo game). */
  private forget(key: string, code: string): void {
    this.deps.saves.remove(key);
    removeJournals(this.deps.saves, code);
  }

  deleteSave(key: string): void {
    const text = this.deps.saves.get(key);
    this.deps.saves.remove(key);
    if (text !== null) {
      try { removeJournals(this.deps.saves, parseSaveFile(text).room.code); } catch { /* an unreadable save has no journal to find */ }
    }
    this.refreshSaves();
  }

  /** Open a save from this device's list in the resume screen. */
  resumeStored(key: string): void {
    const text = this.deps.saves.get(key);
    if (text === null) { this.refreshSaves(); return; }
    try {
      const save = parseSaveFile(text);
      this.openResume(this.withJournal(save, readJournal(this.deps.saves, save.room.code)), 'device');
    } catch (e) {
      this.set({ error: saveErrorMessage(e, 'device') });
    }
  }

  /**
   * The save with the moves that lead to it, for the replay tool: the save file's own journal,
   * or one kept on this device (a save link carries none). Each candidate is replayed to the
   * saved position first; a journal that does not lead there is not used.
   */
  private withJournal(save: SaveEnvelope, ...candidates: (JournalData | null | undefined)[]): SaveEnvelope {
    const { journal: own, ...rest } = save;
    const game = save.room.game;
    if (!game) return rest;
    const fit = (list: (JournalData | null | undefined)[]): JournalData | null => {
      for (const j of list) {
        const fits = j ? journalMatches(j, game, save.room.seq) : null;
        if (fits) return fits;
      }
      return null;
    };
    const journal = fit([own, ...candidates]) ?? fit(findJournals(this.deps.saves, game.seed));
    return journal ? { ...rest, journal } : rest;
  }

  /** A pasted link (whole address, `#save=…` part or bare text), or a save file's text. */
  async loadSaveText(text: string, source: 'link' | 'file'): Promise<void> {
    const t = text.trim();
    if (!t) {
      this.set({ error: source === 'file' ? 'That file is empty.' : 'Paste a save link first, or choose a save file.' });
      return;
    }
    // The text of a compressed save file (pasted, or read from a file) is a save file, whatever the box.
    const from = isCompressedSaveText(t) ? 'file' : source;
    // Read by what the text is: plain JSON or a compressed save file is a save file; a save link
    // (a whole address, its '#save=' part, or bare 'v1.'/'v2.' text) is a link, also when a file
    // holds it; anything else gets the error of the box it came from.
    const linkText = saveFromHash(t) !== null || /^v\d+\./.test(t);
    try {
      let save: SaveEnvelope;
      if (t.startsWith('{') || isCompressedSaveText(t) || (from === 'file' && !linkText)) save = await readSaveFile(t);
      else {
        const at = t.indexOf('#');
        save = await unpackLink(at >= 0 ? t.slice(at) : t);
      }
      this.openResume(save, from);
    } catch (e) {
      this.set({ error: saveErrorMessage(e, from) });
    }
  }

  private openResume(loaded: SaveEnvelope, source: ResumeSetup['source']): void {
    const save = source === 'device' ? loaded : this.withJournal(loaded);
    const seats = save.room.seats.filter(s => s.kind === 'human').map(s => ({ index: s.index, name: s.name, color: s.color }));
    const mine = cleanName(this.state.name).toLowerCase();
    const match = seats.find(s => s.name.trim().toLowerCase() === mine && mine.length > 0);
    this.set({
      resume: {
        save, source, summary: saveSummary(save), sameRules: sameRules(save), seats,
        chosen: match ? match.index : seats.length === 1 ? seats[0]!.index : null,
      },
      error: null,
    });
  }

  chooseResumeSeat(index: number): void {
    const r = this.state.resume;
    if (!r || !r.seats.some(s => s.index === index)) return;
    this.set({ resume: { ...r, chosen: index } });
  }

  cancelResume(): void {
    this.set({ resume: null, error: null, saves: listSaves(this.deps.saves) });
  }

  /** Host the chosen save under a new room code; the game waits until the host continues it. */
  async hostResume(): Promise<void> {
    const r = this.state.resume;
    if (!r) return;
    if (r.chosen === null) { this.set({ error: 'Choose which player you are first.' }); return; }
    await this.hostSave(r.save, r.chosen);
  }

  private async hostSave(save: SaveEnvelope, seat: number): Promise<void> {
    const name = save.room.seats[seat]?.name || cleanName(this.state.name) || 'Host';
    // A game with one player and bots needs nobody else: it resumes on this device, with no
    // network (so it also works offline). Anything else is hosted for the others to join.
    const solo = isSoloSave(save);
    const kind: TransportKind = solo ? 'solo' : this.state.transportKind;
    if (this.needsConnection(kind, 'Hosting a saved game with other players')) return;
    await this.connect('Opening the saved game…', null, () => OnlineRoom.host({
      ...this.options(kind, name), resume: save, seat,
    }), solo);
  }

  /** True (with the error shown) when `kind` needs the internet and this device is offline. */
  private needsConnection(kind: TransportKind, what: string): boolean {
    if (kind !== 'internet' || !this.deps.isOffline?.()) return false;
    this.set({ error: `${what} needs an internet connection, and this device is offline. Play solo vs bots works without one.` });
    return true;
  }

  /** A game is on screen and running: the screen should stay on (see wakeLock.ts). */
  get wantsScreenOn(): boolean {
    // Not while a solo game is paused: nothing happens until the player presses Resume.
    return this.screen === 'game' && !this.room?.game?.gameOver && !this.paused;
  }

  /** After the room was lost: host the last room this device holds, as a resumed game. */
  async hostFromMyCopy(): Promise<void> {
    const online = this.state.online;
    const room = online?.client.room ?? null;
    const seat = online?.client.seat ?? null;
    if (!online || !room || seat === null) return;
    this.detach();
    online.leave();
    this.set({ online: null });
    if (room.phase === 'lobby' || !room.game) { await this.host(); return; }
    const journal = online.client.journalCurrent ? online.client.journal : null;
    const save = toSave(room, { savedAt: this.sched.now(), app: this.deps.appVersion }, { journal });
    await this.hostSave(save, seat);
  }
}
