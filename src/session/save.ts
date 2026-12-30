// The portable save: a stripped copy of the room in a small envelope, carried as a
// link (`#save=v2.<text>`, older links `#save=v1.<text>`), a file, or an automatic save on each
// player's device.

import * as config from '../engine/config';
import type { GameState, PieceType, PlayerCount } from '../engine/state';
import { makeBuffers } from '../engine/rules/pieces';
import { settleLostClaims } from '../engine/rules/ownership';
import { HIDDEN as GO_BACK_HIDDEN, restoreActions, restorePlacement, withoutGoBack } from '../engine/rules/goBack';
import { withoutRoundEndRecord } from '../engine/rules/roundEndTogether';
import { inOneBucket } from '../engine/rules/roundEndUpgrades';
import type { RoundEndTogether } from '../engine/state';
import { createGame } from '../engine';
import type { ChatEntry, Room, SeatColor } from './room';
import { LOG_TEXT_MAX, NAME_MAX, SEAT_COLORS, cleanName } from './room';
import { shownRound } from './rounds';
import type { JournalData } from './journal';
import { parseJournal } from './journal';
import { versionDisplay } from './versionText';
import { BadLinkData, NewerLinkLayout, OldLinkLayout, decodeSave, encodeSave } from './linkCodec';
import { chatLength, normalizeChat } from './chat';
import { normalizeCardPlays } from './cardPlays';
import { isThemeId, successorOf } from '../themes';

export const SAVE_FORMAT = 'factory-spaghetti-save';

export interface SaveEnvelope {
  format: 'factory-spaghetti-save';
  v: 1;
  savedAt: number;
  app: string;
  rules: string;
  room: Room;
  /**
   * The moves of this game so far (for the replay tool). Only in save files, never in save links;
   * older saves have none. A damaged journal is dropped on loading; the save itself still loads.
   */
  journal?: JournalData;
}

/**
 * The newest app version whose saves no longer load. Saves, links, files, replays and reports
 * recorded by this app version or an older one are refused, with one sentence and no other
 * explanation. Raise it whenever a change makes older saves unusable (and update CLAUDE.md,
 * "Old saves"). 0.1.0 and older can hold a building shared by two players (RULES_CHANGES.md #57);
 * 0.1.14 and older wrote save links with 2-bit player ids and colours (linkCodec.ts layout
 * revision 3 and older), before games of 5 and 6 players (#64, app 0.2.0).
 */
export const SAVES_BROKEN_THROUGH = '0.1.14';

/** major, minor, patch of an app version such as "0.1.1+abc1234", or null when it is not one ("dev", "test", ""). */
export function parseAppVersion(app: unknown): [number, number, number] | null {
  if (typeof app !== 'string') return null;
  const m = /^\s*v?(\d+)\.(\d+)\.(\d+)(?:[+\-.\s].*)?$/.exec(app);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/**
 * Whether something recorded by this app version is refused: it is `SAVES_BROKEN_THROUGH` or
 * older (compared on major.minor.patch; the "+sha" suffix is ignored). A missing version, or one
 * that is not a version ("dev", "test"), counts as current.
 */
export function isRefusedAppVersion(app: unknown): boolean {
  const v = parseAppVersion(app);
  const cut = parseAppVersion(SAVES_BROKEN_THROUGH)!;
  if (!v) return false;
  for (let i = 0; i < 3; i++) if (v[i]! !== cut[i]!) return v[i]! < cut[i]!;
  return true;
}

/** The one statement about refused saves: "Saves from 0.1.00 or older will not load in this version of the game." */
export function oldSavesText(noun: 'Saves' | 'Replays' = 'Saves'): string {
  return `${noun} from ${versionDisplay(SAVES_BROKEN_THROUGH).text} or older will not load in this version of the game.`;
}

export type SaveErrorKind = 'truncated' | 'corrupt' | 'unsupported-version' | 'invalid' | 'shared-building' | 'old-version';

export class SaveError extends Error {
  constructor(public readonly kind: SaveErrorKind, message: string) {
    super(message);
    this.name = 'SaveError';
  }
}

const SAVE_ERROR_TEXT: Record<SaveErrorKind, string> = {
  truncated: 'This save is incomplete. The link was probably cut off; try the save file instead.',
  corrupt: 'This is not a Factory Spaghetti save.',
  'unsupported-version': 'This save was made by a newer version of the game.',
  invalid: 'This save is damaged and cannot be resumed.',
  'shared-building': oldSavesText(), // a safety check; players see the same statement
  'old-version': oldSavesText(),
};

function fail(kind: SaveErrorKind, detail?: string): never {
  // The old-saves statement is said alone, with no detail.
  throw new SaveError(kind, detail && kind !== 'shared-building' && kind !== 'old-version' ? `${SAVE_ERROR_TEXT[kind]} (${detail})` : SAVE_ERROR_TEXT[kind]);
}

/**
 * Longest save link text accepted (characters after any '#save=' part): a limit for damaged or
 * made-up links. Links made by the game are far shorter: a compact (v2) link of the heaviest
 * 4-player game the rules allow is under 2,800 characters (heavyLink.test.ts); CLAUDE.md asks
 * for under 6,000. The old v1 form needed over 7,000 for a heavy game of legal play.
 */
export const MAX_LINK_CHARS = 64_000;
/** Largest save text accepted, from a file or after inflating a link. */
export const MAX_SAVE_BYTES = 2 * 1024 * 1024;

// --- Making a save -------------------------------------------------------------

/** A save link carries at most this many chat messages (the newest)... */
export const LINK_CHAT_MAX = 10;
/** ...and their texts at most this many characters in all (links must stay short). */
export const LINK_CHAT_CHARS = 600;

/**
 * The chat messages a save link carries: the newest ones, dropping the oldest until at most
 * LINK_CHAT_MAX remain and their texts total at most LINK_CHAT_CHARS characters. Device saves and
 * save files keep the room's whole chat.
 */
export function linkChat(chat: readonly ChatEntry[]): ChatEntry[] {
  const out: ChatEntry[] = [];
  let chars = 0;
  for (let i = chat.length - 1; i >= 0 && out.length < LINK_CHAT_MAX; i--) {
    const e = chat[i]!;
    chars += chatLength(e.text);
    if (chars > LINK_CHAT_CHARS) break;
    out.unshift(e);
  }
  return out;
}

/** Strip what must not travel (presence, timers, move ids) and wrap the room. */
export function toSave(
  room: Room, meta: { savedAt: number; app: string }, opts: { forLink?: boolean; journal?: JournalData | null } = {},
): SaveEnvelope {
  // The chat is always the room's last field in a save (the compact link form reads it back there).
  // The record of Leverage cards played (cardPlays.ts) is kept in device saves and save files; a
  // save link carries none of it, like the log, so links stay short (a 4-player link must stay
  // under 6,000 characters). A game continued from a link starts with an empty record.
  // The per-seat round-end deadlines (#61) are timers, like roundEndDeadline: a resumed game starts them again.
  // The introduction before the first move (Room.introWait, the setting `intro`) is never saved: a
  // game resumed from a save never waits for it, and the setting only matters in the lobby. Saves
  // keep the shape they had before it (old builds and the compact link form read them unchanged).
  // The discard deadlines (#62) likewise: a resumed game starts the time again. So is the time limit
  // for each step (its deadline; the setting itself is kept). The pause of a solo game (Room.paused)
  // is never saved either: a loaded game waits for "Continue game" (saves keep their shape).
  const {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
    chat, cardPlays, roundEndDeadlines: _deadlines, discardDeadlines: _discard, stepDeadline: _step, introWait: _intro, paused: _paused, gen, ...rest
  } = room;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
  const { intro: _introSetting, ...settings } = room.settings;
  const clean: Room = {
    ...rest,
    settings: settings as Room['settings'],
    ...(cardPlays && !opts.forLink ? { cardPlays: [...cardPlays] } : {}),
    // The host generation (Room.gen) is kept in a save file; a save link leaves it out (its compact
    // form has no place for it, and a game loaded from a link is a new session anyway).
    ...(gen !== undefined && !opts.forLink ? { gen } : {}),
    seats: room.seats.map(s => ({
      ...s, connected: false, ready: false, awaySince: null, autopilot: false,
      // The stand-in bot of an away human is presence, not a seat setting.
      botId: s.kind === 'human' ? null : s.botId,
    })),
    waiting: [],
    recent: [],
    lastEvents: [],
    opDeadline: null,
    roundEndDeadline: null,
    log: opts.forLink ? [] : room.log,
    // Going back a step (to the actions, #59; to place the piece again, #69) is not kept in a save: a resumed game does not offer it.
    // The record of a round end taken together (#61) is kept: who has finished, the base measures.
    game: room.game && withoutGoBack(room.game),
    // Like the journal and the log, a link carries only part of the chat.
    chat: Array.isArray(chat) ? (opts.forLink ? linkChat(chat) : [...chat]) : [],
  };
  const save: SaveEnvelope = { format: SAVE_FORMAT, v: 1, savedAt: meta.savedAt, app: meta.app, rules: rulesFingerprint(), room: clean };
  // The journal grows with the game, so it never goes into a link (links must stay short).
  if (!opts.forLink && opts.journal) save.journal = opts.journal;
  return save;
}

// --- Rules fingerprint -----------------------------------------------------------

function stable(x: unknown): unknown {
  // A Set as its sorted members, a Map as its [key, value] pairs sorted by key (JSON gives {} for both).
  if (x instanceof Set) return [...x].map(stable).sort();
  if (x instanceof Map) {
    return [...x.entries()].map(([k, v]) => [stable(k), stable(v)])
      .sort((a, b) => (JSON.stringify(a[0]) < JSON.stringify(b[0]) ? -1 : JSON.stringify(a[0]) > JSON.stringify(b[0]) ? 1 : 0));
  }
  if (Array.isArray(x)) return x.map(stable);
  if (x && typeof x === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(x).sort()) out[k] = stable((x as Record<string, unknown>)[k]);
    return out;
  }
  return x;
}

/**
 * The revision of the rules that live in code rather than in engine/config.ts. RAISE IT BY ONE
 * WHENEVER A RULE CHANGES IN CODE (a new step, a new legality check, a changed effect), so saves,
 * links and replays made before the change read as "different rules" instead of failing later.
 * Changes to config data are picked up by the fingerprint on their own.
 *   1: the rules before the revision existed (saves without it in their fingerprint).
 *   2: the draw step (DRAW_PIECE, one of several open stacks) and reserved belt points (POINT_RESERVED).
 *   3: the designer's answers to the open rules questions and paying with change (RULES_CHANGES.md
 *      #35–#43): teleporters return when the claim is lost, belt dead ends at reserved points, the
 *      Mine-belt limit counts ore exits only, a pending factory decision blocks other moves,
 *      Scouting Drone takes any piece by type, payment keeps the highest materials, and the
 *      engine refuses the moves the move list never offered (unfunded claims, re-placing the
 *      meeple, ending the turn without placing it, a Mine touching the board only by its lean hex);
 *      and, not yet released either, the designer's second set (#44–#50): the round is finished
 *      when the pieces run out, input teleporters supply only what their owner names (and Power
 *      Plants with one become a decision), Short Sale and Changing Priorities only onto unclaimed
 *      or own buildings, a Mine may touch the board with either hex, the discard pile is
 *      reshuffled, a Mine's upgrade point gives its printed number, and cards in every step.
 *   4: the designer's third set (#51–#56): a building's output touching an input moves material
 *      only between buildings of the same player, picking up this turn's Mine belt frees the
 *      one-Mine-belt limit, a teleporter cuts its buffer off from belts and direct contact, a
 *      removed belt goes back to the bank unless it was laid this turn, a teleporter sits on one
 *      input of a building and cuts off and supplies only that input (#55; also room format 2),
 *      and the belts Sink Hole removes go back to the bank (#56); one owner per building, with
 *      saves holding a building shared by two players refused (#57), and a building that loses
 *      its owner forfeiting its material to the bank (#58). Released with 0.1.06.
 *   5: Belt Weaver counts the longest chain the way material travels (#60): a link runs from a
 *      Mine or an output of the player's to an input of the player's, a chain passes through the
 *      player's buildings (and buildings of theirs that touch directly), loose belts count nothing,
 *      a Teleporter breaks the chain at the input or output it sits on, and a run counts only into
 *      a building whose recipes can take its material. Released in 0.1.x (rules v0.70).
 *   6: rules v0.71: a hand of at most 5 Leverage cards with a discard over it (#62), a free Leverage
 *      card for every player at the end of each round, with play-on-draw cards and a free Overstock
 *      Supplies resolved before the next round (#63), games of up to 6 players (#64), and the whole
 *      board settled as the round's last turn ends (#65). Released with 0.2.0. Also unreleased before
 *      0.2.0, so in the same revision: 3 Tesseracts to win and no Belt Weaver with 5 or 6 players
 *      (#66) and the new stacks (#67), which are config data (TESSERACTS_TO_WIN,
 *      BONUS_TESSERACTS_NOT_USED, STACK_COMPOSITION) and change the fingerprint on their own.
 *   7: Ore instead of the free Leverage card (#68; app 0.2.0 deployed again, rules v0.71): the shipped
 *      value of ROUND_END_CARD.oreInstead (config data, in the fingerprint on its own) and a new
 *      legality check in code: the choice is not offered to a player who holds the most Ore allowed.
 *      Saves, links and replays of the first 0.2.0 deploy open with the "different rules" note and
 *      play on under the new rule.
 *   8: a dropped Mine is placed before the Overstock Supplies pieces from the stack under it, by the
 *      player placing them, and Scouting Drone takes nothing from under it either (#70; app 0.2.4,
 *      still rules v0.71: a correction). Saves of 0.2.0 to 0.2.3
 *      open with the "different rules" note and play on, also in the middle of such a placement (the
 *      Mine is then next); a replay in which those pieces went first stops at the first of them.
 *   9: Mine 3 drops when stack 2 runs out, no longer when stack 1 runs out after Mine 2 was bought
 *      (#73; app 0.2.7, still rules v0.71: a correction). Older saves open with the "different rules"
 *      note and play on, also with a Mine 3 that dropped too early; a replay stops where it is placed.
 *      Released with it, so in the same revision: one amount of upgrades at the round end (#74, rules
 *      v0.72), which is config data (ROUND_END_UPGRADES) and changes the fingerprint on its own. A save
 *      from the middle of a round end gets its two amounts added up (upgradesTogether); a replay stops
 *      at the first upgrade paid with Mine credits.
 */
export const RULES_REVISION = 9;

/**
 * Exports of engine/config.ts that are not rules, left out of the fingerprint on purpose. Every
 * other export is in it (fingerprintInput), so a rule tunable added to config can never be dropped
 * silently (session/__tests__/rulesFingerprint.test.ts checks the list).
 */
export const FINGERPRINT_EXCLUDED: Readonly<Record<string, string>> = {
  RULES_VERSION: 'the name of the rules version, shown to players; the rules themselves are below',
  PRINTED_RULES_VERSION: 'the printed rulebook\'s version, shown in the guide',
  FACTORY_OP_TIMEOUT_MS: 'a time limit of the online game (also a host setting), not a rule',
  ROUND_END_TIMEOUT_MS: 'a time limit of the online game (also a host setting), not a rule',
  ROUND_END_FOLLOW_UP_MS: 'a time limit of the online game, not a rule',
  STEP_TIMEOUT_MS: 'a time limit of the online game (also a host setting), not a rule',
  BOT_WEIGHTS: 'how the bots play, not what is allowed',
  isPlayerCount: 'a type check (PLAYER_COUNTS is in the fingerprint)',
  pieceTemplate: 'a lookup into PIECE_TEMPLATES and MINE_TEMPLATES (both in the fingerprint)',
  GO_BACK_TO_PLACEMENT: 'a convenience of the digital game (#69): no position or result depends on it',
  GO_BACK_TO_MEEPLE: 'a convenience of the digital game (#75): no position or result depends on it',
  tesseractsToWin: 'a lookup into TESSERACTS_TO_WIN (in the fingerprint)',
  bonusInPlay: 'a lookup into BONUS_TESSERACTS_NOT_USED and bonusesEnabled (both in the fingerprint)',
};

/** Config exports that are functions of a number: put in the fingerprint as their values at these arguments. */
const SAMPLED: Readonly<Record<string, readonly number[]>> = {
  cardCost: [1, 2, 3],
  teleporterCost: [0, 1, 2, 3],
};

/**
 * Everything the fingerprint is made from: RULES_REVISION and every export of engine/config.ts not
 * on FINGERPRINT_EXCLUDED, by its export name (functions of a number by their values at SAMPLED).
 * Read when the fingerprint is first made; a simulator variant that changes a switch later does not
 * change it.
 */
export function fingerprintInput(): Record<string, unknown> {
  const c = config as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = { revision: RULES_REVISION };
  for (const key of Object.keys(c).sort()) {
    if (key in FINGERPRINT_EXCLUDED) continue;
    const v = c[key];
    out[key] = typeof v === 'function' ? (SAMPLED[key] ?? []).map(n => (v as (n: number) => unknown)(n)) : v;
  }
  return out;
}

/** The text the fingerprint hashes: fingerprintInput as JSON, objects with sorted keys, Sets and Maps as sorted lists. */
export function fingerprintText(): string {
  return JSON.stringify(stable(fingerprintInput()));
}

let fingerprint: string | null = null;

/** A short hash of every rules input (fingerprintInput): the config values that define the rules and RULES_REVISION. */
export function rulesFingerprint(): string {
  if (fingerprint) return fingerprint;
  const text = fingerprintText();
  let h = 0x811c9dc5; // FNV-1a, 32 bit
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  fingerprint = h.toString(16).padStart(8, '0');
  return fingerprint;
}

/** True when the save was played with the same rules as this build. */
export function sameRules(save: SaveEnvelope): boolean {
  return save.rules === rulesFingerprint();
}

// --- Old link form: 'v1.' + base64url(deflate-raw(JSON)) -----------------------

const LINK_PREFIX = 'v1.';
const JSON_PREFIX = `{"format":"${SAVE_FORMAT}"`;

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  let b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  if (b64.length % 4 === 1) b64 = b64.slice(0, -1); // a cut-off link can end mid-character
  b64 += '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

interface PipeResult { bytes: Uint8Array; error: boolean; overflow: boolean }

/** Push `input` through a (de)compression stream, stopping once the output passes `limit` bytes. */
async function pipeAll(input: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream, limit = Infinity): Promise<PipeResult> {
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let overflow = false;
  const reading = (async (): Promise<boolean> => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return false;
        const chunk = value as Uint8Array;
        size += chunk.length;
        if (size > limit) {
          overflow = true;
          reader.cancel().catch(() => undefined);
          return false;
        }
        chunks.push(chunk);
      }
    } catch {
      return true;
    }
  })();
  writer.write(input).catch(() => undefined);
  writer.close().catch(() => undefined);
  const error = await reading;
  const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.length; }
  return { bytes, error, overflow };
}

/**
 * Pack a save into link text. Written in the compact form ('v2.', see below) whenever that form
 * reads back as exactly this save; otherwise (a save with a journal, a hand-made test board, a
 * field the compact form does not know yet) in the old form, 'v1.'. Either opens anywhere.
 */
export async function packLink(save: SaveEnvelope): Promise<string> {
  return (await packCompactLink(save)) ?? packLinkV1(save);
}

/** The old link form: 'v1.' + base64url(deflate-raw(JSON)). Still read, and written when the compact form cannot hold a save. */
export async function packLinkV1(save: SaveEnvelope): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(save));
  const { bytes, error } = await pipeAll(json, new CompressionStream('deflate-raw'));
  if (error) throw new Error('Compression failed');
  return LINK_PREFIX + toBase64Url(bytes);
}

// --- Compact link form: 'v2.' + base64url(container) -----------------------------
// The container: one marker byte (MARKER, whose low bit says the body is deflated; the other two
// low bits must be 0), the body length (7 bits a byte, high bit = more), the body, and a 32-bit
// FNV-1a checksum of everything before it. The body is the save in the compact form
// (linkCodec.ts), deflated when that is shorter. The length tells a cut-off link from a damaged
// one; the checksum catches changed characters.

const COMPACT_PREFIX = 'v2.';
const MARKER = 0xb0;
const MARKER_MASK = 0xf8;
const DEFLATED = 0x01;
/** Largest compact body accepted, before and after inflating. */
const MAX_COMPACT_BYTES = 256 * 1024;

function fnv1a(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** The compact link, or null when the compact form cannot hold this save exactly. */
async function packCompactLink(save: SaveEnvelope): Promise<string | null> {
  const payload = encodeSave(save);
  if (!payload) return null;
  // Written only when it reads back as this very save, to the same JSON text (key order too:
  // game states are compared as JSON text, journal.ts journalMatches), as a v1 link does.
  let back: unknown;
  try { back = decodeSave(payload, ROOM_FORMAT); } catch { return null; }
  if (JSON.stringify(back) !== JSON.stringify(save)) return null;
  const { bytes: deflated, error } = await pipeAll(Uint8Array.from(payload), new CompressionStream('deflate-raw'));
  const useDeflate = !error && deflated.length < payload.length;
  const body = useDeflate ? deflated : payload;
  const head = [MARKER | (useDeflate ? DEFLATED : 0)];
  for (let n = body.length; ; n = Math.floor(n / 128)) {
    head.push((n % 128) | (n >= 128 ? 0x80 : 0));
    if (n < 128) break;
  }
  const out = new Uint8Array(head.length + body.length + 4);
  out.set(head, 0);
  out.set(body, head.length);
  new DataView(out.buffer).setUint32(head.length + body.length, fnv1a(out.subarray(0, head.length + body.length)));
  return COMPACT_PREFIX + toBase64Url(out);
}

/** Unpack the text after 'v2.' (already checked for characters and size). Throws SaveError. */
async function unpackCompact(text: string): Promise<SaveEnvelope> {
  let bytes: Uint8Array<ArrayBuffer>;
  try { bytes = fromBase64Url(text); } catch { fail('corrupt', 'bad encoding'); }
  if (bytes.length === 0) fail('truncated', 'empty link');
  if ((bytes[0]! & MARKER_MASK) !== MARKER) fail('corrupt', 'no marker');
  let length = 0;
  let at = 1;
  for (let scale = 1; ; scale *= 128, at++) {
    if (at >= bytes.length) fail('truncated', 'no length');
    if (scale > MAX_COMPACT_BYTES) fail('corrupt', 'length');
    length += (bytes[at]! & 0x7f) * scale;
    if (!(bytes[at]! & 0x80)) { at++; break; }
  }
  if (length > MAX_COMPACT_BYTES) fail('invalid', 'save too large');
  const end = at + length;
  if (bytes.length < end + 4) fail('truncated');
  if (bytes.length > end + 4) fail('corrupt', 'data after the save');
  if (new DataView(bytes.buffer).getUint32(end) !== fnv1a(bytes.subarray(0, end))) fail('corrupt', 'checksum');
  // Only an undamaged link may say it was made by a newer version.
  if ((bytes[0]! & ~MARKER_MASK & ~DEFLATED) !== 0) fail('unsupported-version', 'link flags');
  let payload: Uint8Array = bytes.slice(at, end);
  if (bytes[0]! & DEFLATED) {
    const { bytes: out, error, overflow } = await pipeAll(bytes.slice(at, end), new DecompressionStream('deflate-raw'), MAX_COMPACT_BYTES);
    if (overflow) fail('invalid', 'save too large');
    if (error) fail('corrupt', 'cannot decompress');
    payload = out;
  }
  let decoded: unknown;
  try {
    decoded = decodeSave(payload, ROOM_FORMAT);
  } catch (e) {
    if (e instanceof NewerLinkLayout) fail('unsupported-version', e.message);
    if (e instanceof OldLinkLayout) fail('old-version');
    fail('invalid', e instanceof BadLinkData ? e.message : 'unreadable');
  }
  return validateSave(decoded);
}

/** Text that could be the start of a save, or a save with more after it. */
function looksLikeSaveStart(text: string): boolean {
  return text.length > 0 && (JSON_PREFIX.startsWith(text) || text.startsWith(JSON_PREFIX));
}

/** Unpack link text (with or without the '#save=' part). Throws SaveError. */
export async function unpackLink(text: string): Promise<SaveEnvelope> {
  let body = text.trim();
  const fromHash = saveFromHash(body);
  if (fromHash !== null) body = fromHash;
  if (body.length > MAX_LINK_CHARS) fail('invalid', 'link too long');
  const version = /^v(\d+)\./.exec(body);
  if (!version) fail('corrupt', 'no version marker');
  const compact = body.startsWith(COMPACT_PREFIX);
  if (!compact && !body.startsWith(LINK_PREFIX)) fail('unsupported-version', `link version ${version[1]}`);
  body = body.slice(LINK_PREFIX.length);
  if (!/^[A-Za-z0-9_-]*$/.test(body)) fail('corrupt', 'unexpected characters');
  if (body.length === 0) fail('truncated', 'empty link');
  if (compact) return unpackCompact(body);

  let bytes: Uint8Array<ArrayBuffer>;
  try { bytes = fromBase64Url(body); } catch { fail('corrupt', 'bad encoding'); }
  const { bytes: out, error, overflow } = await pipeAll(bytes, new DecompressionStream('deflate-raw'), MAX_SAVE_BYTES);
  if (overflow) fail('invalid', 'save too large');
  const json = new TextDecoder().decode(out);
  if (error) {
    // A cut-off link still inflates to the start of a save before the stream ends early.
    // Too short to have produced anything at all also counts as cut off.
    if (looksLikeSaveStart(json) || (out.length === 0 && body.length < 200)) fail('truncated');
    fail('corrupt', 'cannot decompress');
  }
  return parseJsonSave(json);
}

function parseJsonSave(json: string): SaveEnvelope {
  if (json.length > MAX_SAVE_BYTES) fail('invalid', 'save too large');
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    if (looksLikeSaveStart(json.trimStart())) fail('truncated');
    fail('corrupt', 'not JSON');
  }
  return validateSave(parsed);
}

// --- File form -------------------------------------------------------------------
// A save as plain JSON text: what saves stored on the device hold, and what every save file made
// up to app 0.1.05 holds (file format 1; still read).

export function serializeSaveFile(save: SaveEnvelope): string {
  return JSON.stringify(save);
}

/** A save in plain JSON text (a stored save, or a save file of format 1). Throws SaveError. */
export function parseSaveFile(text: string): SaveEnvelope {
  if (typeof text !== 'string' || text.length > MAX_SAVE_BYTES) fail('invalid', 'save too large');
  return parseJsonSave(text);
}

// --- Compressed file form (file format 2) ------------------------------------------
// What "Download save file" writes since app 0.1.6: plain text, so the download, sharing, the
// file picker and the "copy this text" fallback all work as with JSON files, and the same text
// can be pasted where the start menu asks for a save link:
//
//   fsgame.2.<base64url of: the length of the compressed data (4 bytes, big-endian), then the
//   JSON text of serializeSaveFile compressed with zlib deflate (its Adler-32 checksum catches
//   damage)>
//
// The header names the format and its number; the length tells a cut-off file from a damaged one.
// Whitespace inside the text (a hand copy that wrapped lines) is ignored.

export const SAVE_FILE_HEADER = 'fsgame.';
export const SAVE_FILE_FORMAT = 2;
const FILE_FORMAT_RE = /^fsgame\.(\d+)\./;

/** True when the text starts like a compressed save file (whatever its format number). */
export function isCompressedSaveText(text: string): boolean {
  return text.trimStart().startsWith(SAVE_FILE_HEADER);
}

/** The text of a downloaded save file: the save compressed (see above), with its journal and log. */
export async function packSaveFile(save: SaveEnvelope): Promise<string> {
  const json = new TextEncoder().encode(serializeSaveFile(save));
  const { bytes, error } = await pipeAll(json, new CompressionStream('deflate'));
  if (error) throw new Error('Compression failed');
  const out = new Uint8Array(4 + bytes.length);
  new DataView(out.buffer).setUint32(0, bytes.length);
  out.set(bytes, 4);
  return `${SAVE_FILE_HEADER}${SAVE_FILE_FORMAT}.${toBase64Url(out)}`;
}

/** The JSON text inside a compressed save file, not yet checked as a save. Throws SaveError. */
export async function compressedSaveJson(text: string): Promise<string> {
  if (typeof text !== 'string' || text.length > MAX_SAVE_BYTES) fail('invalid', 'save too large');
  const t = text.trim();
  const m = FILE_FORMAT_RE.exec(t);
  if (!m) fail(t.length > 0 && SAVE_FILE_HEADER.startsWith(t) ? 'truncated' : 'corrupt', 'no file header');
  // A number of any length: one above the known format is from a newer version (Number() of a
  // very long one is Infinity, still above it).
  const format = Number(m[1]);
  if (format > SAVE_FILE_FORMAT) fail('unsupported-version', `save file format ${(m[1] ?? '').slice(0, 20)}`);
  if (format !== SAVE_FILE_FORMAT) fail('corrupt', `save file format ${format}`);
  const body = t.slice(m[0].length).replace(/\s+/g, '');
  if (!/^[A-Za-z0-9_-]*$/.test(body)) fail('corrupt', 'unexpected characters');
  let bytes: Uint8Array<ArrayBuffer>;
  try { bytes = fromBase64Url(body); } catch { fail('corrupt', 'bad encoding'); }
  if (bytes.length < 4) fail('truncated', 'no length');
  const length = new DataView(bytes.buffer).getUint32(0);
  // A length no save file can have, or data longer than it: the length itself is damaged.
  if (length > MAX_SAVE_BYTES) fail('corrupt', 'impossible length');
  if (bytes.length - 4 > length) fail('corrupt', 'data after the save');
  const short = bytes.length - 4 < length;
  const { bytes: out, error, overflow } = await pipeAll(bytes.slice(4), new DecompressionStream('deflate'), MAX_SAVE_BYTES);
  if (overflow) fail('invalid', 'save too large');
  // Shorter than its length: cut off when the data really ends early (it does not inflate to its
  // end and checksum); data that is all there means a damaged length.
  if (short) fail(error ? 'truncated' : 'corrupt', error ? 'cut off' : 'wrong length');
  if (error) fail('corrupt', 'cannot decompress');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(out);
  } catch {
    fail('corrupt', 'not text');
  }
}

/** A save file of either form: compressed (format 2, told by its header) or plain JSON (format 1). Throws SaveError. */
export async function readSaveFile(text: string): Promise<SaveEnvelope> {
  const start = typeof text === 'string' ? text.trim() : '';
  // The start of the header alone is a compressed file cut off (compressedSaveJson says so).
  if (isCompressedSaveText(start) || (start.length > 0 && SAVE_FILE_HEADER.startsWith(start))) {
    return parseJsonSave(await compressedSaveJson(text));
  }
  return parseSaveFile(text);
}

/**
 * The save text in a location hash such as '#save=v1.abc' (also inside '#a=b&save=...'), in
 * 'save=v1.abc', or in a whole pasted address such as 'https://host/path?x=1#a=b&save=v1.abc'.
 * Surrounding whitespace (a trailing newline from a paste) is ignored. Bare 'v1.abc' text has
 * no 'save=' part, so this returns null and the caller uses the text as it is.
 */
export function saveFromHash(hash: string): string | null {
  const text = hash.trim();
  const at = text.indexOf('#');
  const h = at >= 0 ? text.slice(at + 1) : text;
  for (const part of h.split('&')) {
    if (part.startsWith('save=')) {
      const value = part.slice('save='.length);
      try { return decodeURIComponent(value).trim(); } catch { return value.trim(); }
    }
  }
  return null;
}

/**
 * What a save list shows about a save (worked out when listing, never stored). `round` is the round
 * as players see it (session/rounds.ts): during the round-end turns, the round that has just ended,
 * with `roundEnd` true.
 */
export function saveSummary(save: SaveEnvelope): { code: string; round: number; roundEnd: boolean; names: string[]; savedAt: number; phase: Room['phase'] } {
  const room = save.room;
  const shown = room.game ? shownRound(room.game) : { round: 0, roundEnd: false };
  return {
    code: room.code,
    round: shown.round,
    roundEnd: shown.roundEnd,
    names: room.seats.map(s => s.name),
    savedAt: save.savedAt,
    phase: room.phase,
  };
}

// --- Validation --------------------------------------------------------------------
// Saves arrive from links and files, so every value is checked before the room is used.
// Any malformed input ends as SaveError('invalid'), never as a TypeError.

type Obj = Record<string, unknown>;

function isObj(x: unknown): x is Obj {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}
const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isStr = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max;

const PIECE_TYPES = new Set(Object.keys(config.PIECE_COUNTS));
const CARD_TYPES = new Set(Object.keys(config.CARD_COUNTS));
const MATERIALS = new Set(Object.keys(config.MATERIAL_VALUES));
const PHASES = new Set(['setupClaimPF', 'setupClaimPP', 'placePiece', 'roll', 'actions', 'placeMeeple', 'roundEnd', 'cardDeal']);

const MAX_NAME = 40;
const MAX_LOG_TEXT = LOG_TEXT_MAX;
const MAX_ID = 64;

function check(cond: boolean, what: string): asserts cond {
  if (!cond) fail('invalid', what);
}

/** An array of at most `max` elements, each passing `each`. */
function checkList(x: unknown, max: number, what: string, each: (el: unknown) => boolean): unknown[] {
  check(Array.isArray(x) && x.length <= max, what);
  for (const el of x) check(each(el), what);
  return x;
}

/** Check shape, versions, seat count against the game, and that the pieces add up. */
export function validateSave(x: unknown): SaveEnvelope {
  try {
    return validateUnsafe(x);
  } catch (e) {
    if (e instanceof SaveError) throw e;
    fail('invalid', 'unreadable');
  }
}

function validateUnsafe(x: unknown): SaveEnvelope {
  if (!isObj(x) || x.format !== SAVE_FORMAT) fail('corrupt', 'not a save');
  if (isRefusedAppVersion(x.app)) fail('old-version'); // before any other check
  if (isInt(x.v) && x.v > 1) fail('unsupported-version', `save format ${x.v}`);
  check(x.v === 1, 'save format');
  check(isNum(x.savedAt) && isStr(x.app, 100) && isStr(x.rules, 100), 'envelope');
  // A save never brings the introduction with it (toSave leaves it out; one put in by hand is dropped).
  const room = withoutIntro(checkRoom(x.room));
  const save = { ...(x as unknown as SaveEnvelope), room }; // the checked room, cleaned where needed
  if (x.journal === undefined) return save;
  // A journal that is damaged, or does not belong to this game, is dropped: the save still loads.
  const { journal: rawJournal, ...rest } = save;
  const journal = room.game ? parseJournal(rawJournal) : null;
  return journal && room.game && journalFits(journal, room.game, room.seq) ? { ...rest, journal } : rest;
}

/** A save's room without the wait for the introduction and without the setting `intro` (see toSave). */
function withoutIntro(room: Room): Room {
  const settings = room.settings as Partial<Room['settings']>;
  if (room.introWait === undefined && settings.intro === undefined) return room;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
  const { introWait: _w, ...rest } = room;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
  const { intro: _i, ...plain } = settings;
  return { ...rest, settings: plain as Room['settings'] };
}

/**
 * The wait for the introduction as a room may hold it (Room.introWait): 1 to 6 different seat
 * indexes of this game, in seat order; anything else is no wait at all (undefined).
 */
function checkedIntroWait(x: unknown, pc: number): number[] | undefined {
  if (!Array.isArray(x) || x.length === 0 || x.length > pc) return undefined;
  if (!x.every(i => isInt(i) && i >= 0 && i < pc) || new Set(x).size !== x.length) return undefined;
  return [...(x as number[])].sort((a, b) => a - b);
}

/** Check a room's shape, versions, seat count against the game, and that the pieces add up. */
function checkRoom(room: unknown, keepGoBack = false): Room {
  check(isObj(room), 'room');
  if (isInt(room.v) && room.v > ROOM_FORMAT) fail('unsupported-version', `room format ${room.v}`);
  check(room.v === 1 || room.v === ROOM_FORMAT, 'room format');
  check(isStr(room.code, 16) && room.code.length > 0, 'room code');
  check(room.phase === 'lobby' || room.phase === 'playing' || room.phase === 'finished', 'room phase');
  check(typeof room.hold === 'boolean', 'hold flag');
  check(isInt(room.seq) && room.seq >= 0 && isNum(room.diceRng), 'move counter');
  check(room.opDeadline === null || isNum(room.opDeadline), 'deadline');
  check(room.roundEndDeadline === null || isNum(room.roundEndDeadline), 'deadline');
  check(room.roundEndDeadlines === undefined || (Array.isArray(room.roundEndDeadlines) && room.roundEndDeadlines.length <= config.MAX_PLAYERS
    && room.roundEndDeadlines.every(d => d === null || isNum(d))), 'deadline');
  check(room.discardDeadlines === undefined || (Array.isArray(room.discardDeadlines) && room.discardDeadlines.length <= config.MAX_PLAYERS
    && room.discardDeadlines.every(d => d === null || isNum(d))), 'deadline');
  check(room.stepDeadline === undefined || (isObj(room.stepDeadline) && isInt(room.stepDeadline.seat)
    && room.stepDeadline.seat >= 0 && room.stepDeadline.seat < config.MAX_PLAYERS && isNum(room.stepDeadline.at)), 'deadline');
  checkList(room.waiting, LIST_LIMITS.waiting, 'waiting list', w => isObj(w) && isStr(w.id, MAX_ID) && isStr(w.name, MAX_NAME));
  checkList(room.recent, LIST_LIMITS.recent, 'recent moves', r => isObj(r) && isInt(r.seat) && isStr(r.id, MAX_ID));
  checkList(room.log, LIST_LIMITS.log, 'log', e => isObj(e) && isInt(e.seq) && (e.seat === null || isInt(e.seat)) && isStr(e.text, MAX_LOG_TEXT));
  checkList(room.lastEvents, LIST_LIMITS.events, 'events', e => isObj(e) && typeof e.kind === 'string');

  const settings = room.settings;
  check(isObj(settings), 'settings');
  const pc = settings.playerCount;
  check(config.isPlayerCount(pc), 'player count');
  check(isNum(settings.factoryOpTimeoutMs) && isNum(settings.roundEndTimeoutMs)
    && isNum(settings.awayGraceMs) && isNum(settings.botDelayMs)
    && (settings.awayPolicy === 'bot' || settings.awayPolicy === 'wait'), 'settings values');

  const seats = checkList(room.seats, config.MAX_PLAYERS, 'seats', s => isObj(s));
  check(seats.length === pc, 'seat count');
  const colors = new Set<unknown>();
  seats.forEach((raw, i) => {
    const s = raw as Obj;
    check(s.index === i, `seat ${i}`);
    check(s.kind === 'human' || s.kind === 'bot' || s.kind === 'open', `seat ${i} kind`);
    check(isStr(s.name, MAX_NAME), `seat ${i} name`);
    check(SEAT_COLORS.includes(s.color as never) && !colors.has(s.color), `seat ${i} colour`);
    colors.add(s.color);
    check(s.botId === null || isStr(s.botId, MAX_ID), `seat ${i} bot`);
    check(typeof s.connected === 'boolean' && typeof s.ready === 'boolean' && typeof s.autopilot === 'boolean', `seat ${i} flags`);
    check(s.awaySince === null || isNum(s.awaySince), `seat ${i} away time`);
  });
  check(isInt(room.hostSeat) && room.hostSeat >= 0 && room.hostSeat < pc, 'host seat');

  // A room of format 1 (before #55) is read as format 2: its teleporters move to their slots.
  // Chat (app 0.1.10) is kept when well formed: a room without one (an older save) gets an empty
  // chat, and malformed messages are dropped, never the room.
  const current = { ...room, v: ROOM_FORMAT, chat: normalizeChat(room.chat, pc) };
  // The record of card plays (app 0.1.11) likewise: bad entries are dropped; none at all is an
  // empty record (an older save, a save link).
  const cardPlays = normalizeCardPlays(room.cardPlays, pc);
  if (cardPlays === undefined) delete (current as Obj).cardPlays;
  else (current as Obj).cardPlays = cardPlays;
  // The wait for the introduction (app 0.1.13), only in a game being played: kept when well formed,
  // otherwise there is none. The setting `intro` is a boolean or absent.
  const introWait = room.phase === 'playing' ? checkedIntroWait(room.introWait, pc) : undefined;
  if (introWait === undefined) delete (current as Obj).introWait;
  else (current as Obj).introWait = introWait;
  // The pause of a solo game (Room.paused, app 0.2.2) is never part of a save (toSave): one found in a
  // save is dropped. Kept (when it is `true`) only in a room the host sends during play, which is
  // also when `keepGoBack` is set (acceptHostRoom).
  if (!(keepGoBack && room.phase === 'playing' && room.paused === true)) delete (current as Obj).paused;
  // The host generation (app 0.2.3) is a small whole number or absent (0).
  if (room.gen !== undefined && !(isInt(room.gen) && room.gen >= 0 && room.gen <= 1_000_000)) delete (current as Obj).gen;
  if (settings.intro !== undefined && typeof settings.intro !== 'boolean') {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
    const { intro: _i, ...plain } = settings;
    (current as Obj).settings = plain;
  }
  // The time limit for each step (app 0.2.1) is a number or absent (a save of app 0.2.0 or older);
  // anything else is dropped, so the game loads with the limit off (pacing.ts normalizeSettings).
  if (settings.stepTimeoutMs !== undefined && !isNum(settings.stepTimeoutMs)) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped
    const { stepTimeoutMs: _s, ...plain } = (current as Obj).settings as Obj;
    (current as Obj).settings = plain;
  }
  // The look of the board (app 0.2.5) is a theme this version knows or absent (an older save, a theme
  // of a newer version): the game then shows the 3D-printed look (pacing.ts normalizeSettings). A look
  // that has left the game (themes RETIRED_THEMES) becomes its successor.
  if (settings.theme !== undefined && !isThemeId(settings.theme)) {
    const { theme: old, ...plain } = (current as Obj).settings as Obj;
    const next = successorOf(old);
    (current as Obj).settings = next ? { ...plain, theme: next } : plain;
  }
  if (room.phase === 'lobby') {
    check(room.game === null, 'lobby has no game');
  } else {
    check(isObj(room.game), 'game');
    check(!seats.some(s => (s as Obj).kind === 'open'), 'open seat in a game');
    checkGame(room.game, pc, room.v === 1);
    const game = upgradesTogether(withCheckedRoundEnd(settled(withUsableDraw(withTeleporterSlots(goBackChecked(room.game, keepGoBack, pc)))), pc));
    if (game !== room.game) return { ...current, game } as unknown as Room;
  }
  return current as unknown as Room;
}

/**
 * The room format. 2 since RULES_CHANGES.md #55 (a teleporter on each input): a buffer keeps its
 * teleporters per slot (`teleporters`, an owner per input) instead of one owner for the whole buffer
 * (`teleporterOwner` in format 1). Format 1 rooms still load (withTeleporterSlots); builds from
 * before #55 refuse format 2 as "made by a newer version".
 */
export const ROOM_FORMAT = 2;

/**
 * The game with every buffer in the teleporter shape of #55: a buffer saved before it, with one
 * `teleporterOwner` for the whole buffer, gets that teleporter on its first slot — the first input,
 * or the output — exactly as an old move that names only the buffer places it. Returns `g` itself
 * when nothing changes. Call after checkGame (the shapes are checked).
 */
export function withTeleporterSlots(g: Obj): Obj {
  const board = g.board as Obj[];
  if (!board.some(p => !isCanonicalBuffer(p.input) || !isCanonicalBuffer(p.output))) return g;
  return { ...g, board: board.map(p => ({ ...p, input: canonicalBuffer(p.input), output: canonicalBuffer(p.output) })) };
}

/**
 * A buffer in the one shape the engine makes: `teleporters` without trailing nulls, and no
 * `teleporterOwner` (a save from before #55 has only that; one with both keeps `teleporters`).
 */
function canonicalBuffer(b: unknown): unknown {
  if (isCanonicalBuffer(b)) return b;
  const { teleporterOwner, teleporters, ...rest } = b as Obj;
  const list: unknown[] = Array.isArray(teleporters) ? [...teleporters] : teleporterOwner == null ? [] : [teleporterOwner];
  while (list.length > 0 && list[list.length - 1] == null) list.pop();
  return { ...rest, teleporters: list.map(o => o ?? null) };
}

const isCanonicalBuffer = (b: unknown): boolean => {
  if (!isObj(b)) return true;
  if ('teleporterOwner' in b || !Array.isArray(b.teleporters)) return false;
  const t = b.teleporters as unknown[];
  return t.length === 0 || t[t.length - 1] != null;
};

/**
 * The game without its record for going back a step (to the actions, #59; to place the piece again,
 * #69), which a save or a room from outside never brings in (it would restore a state nobody checked); kept, when well formed, only
 * in a room the host sends during play (`keep`), whose moves the host alone applies.
 *
 * Kept only so the interface can list the move (legalActions): a client must NEVER apply
 * UNDO_END_ACTIONS or UNDO_PLACE_PIECE itself from this record (engine/rules/goBack.ts trusts its
 * records); it sends the move and the host applies it. The check below only makes sure a record of
 * the wrong shape is not listed: its parts must be of the right kinds (known, non-hidden game
 * fields; board pieces and players of this game in their shapes) and putting it back must give a
 * game that passes the save checks, in its actions step (or its place-a-piece step).
 */
function goBackChecked(g: Obj, keep: boolean, pc: PlayerCount): Obj {
  if (g.actionsUndo === undefined && g.placementUndo === undefined) return g;
  const fine = keep && (g.actionsUndo === undefined || goBackWellFormed(g, g.actionsUndo, pc))
    && (g.placementUndo === undefined || placementUndoWellFormed(g, g.placementUndo, pc));
  return fine ? g : withoutGoBack(g as unknown as GameState) as unknown as Obj;
}

/** The record for placing the piece again (#69): its few fields of the right kinds, and what it puts back a sound game. */
function placementUndoWellFormed(g: Obj, rec: unknown, pc: PlayerCount): boolean {
  if (!isObj(rec) || g.phase !== 'roll') return false;
  const isStack = (x: unknown): boolean => x === 0 || x === 1 || x === 2;
  const kinds: Record<string, (x: unknown) => boolean> = {
    stack: isStack, drawn: x => isStack(x) || x === 'absent', dropped: x => x === true,
    opened: x => Array.isArray(x) && x.length <= 3 && x.every(isStack),
    bonuses: x => Array.isArray(x) && x.length === pc
      && x.every(b => isObj(b) && ['investor', 'beltWeaver', 'factoryEmpire'].every(k => typeof b[k] === 'boolean') && Object.keys(b).length === 3),
  };
  if (!Object.entries(rec).every(([k, v]) => Object.hasOwn(kinds, k) && kinds[k]!(v))) return false;
  try {
    // A record without a stack is a dropped Mine's, and only that.
    const last = (g.board as Obj[]).at(-1);
    if (!last || (last.type === 'mine') !== (rec.stack === undefined)) return false;
    if (rec.dropped === true && (g.pendingMineIds as unknown[]).length === 0) return false;
    checkGame(restorePlacement(g as unknown as GameState) as unknown as Obj, pc);
    return true;
  } catch {
    return false;
  }
}

/** The top-level fields of a game state that a going-back record may hold (not the hidden ones). */
let recordFields: ReadonlySet<string> | null = null;
function goBackFields(): ReadonlySet<string> {
  recordFields ??= new Set([...Object.keys(createGame(1, 2)), 'drawnStackIndex'].filter(k => !GO_BACK_HIDDEN.includes(k) && k !== 'actionsUndo'));
  return recordFields;
}

function goBackWellFormed(g: Obj, rec: unknown, pc: PlayerCount): boolean {
  if (!isObj(rec) || !Object.keys(rec).every(k => k === 'fields' || k === 'added' || k === 'pieces' || k === 'players')) return false;
  const known = goBackFields();
  const { fields, added, pieces, players } = rec;
  if (!isObj(fields) || !Object.keys(fields).every(k => known.has(k))) return false;
  if (added !== undefined && !(Array.isArray(added) && added.length <= known.size && added.every(k => typeof k === 'string' && known.has(k)))) return false;
  const pid = isPlayerId(pc);
  const boardIds = new Set((g.board as Obj[]).map(p => p.id));
  const playerIds = new Set((g.players as Obj[]).map(p => p.id));
  const unique = (list: unknown[]): boolean => new Set(list.map(x => (x as Obj).id)).size === list.length;
  if (!Array.isArray(pieces) || pieces.length > boardIds.size || !unique(pieces)
    || !pieces.every(p => isBoardPiece(p, pid) && boardIds.has((p as Obj).id))) return false;
  if (!Array.isArray(players) || players.length > pc || !unique(players)
    || !players.every(p => isPlayerShape(p) && isInt((p as Obj).id) && playerIds.has((p as Obj).id))) return false;
  // Put back, it must be a game that passes the checks of a save, in its actions step.
  try {
    const before = restoreActions(g as unknown as GameState) as unknown as Obj;
    if (before.phase !== 'actions') return false;
    checkGame(before, pc);
    return true;
  } catch {
    return false;
  }
}

/** A room from outside, checked the same way as a save's room. Throws SaveError('invalid'). `keepGoBack`: see goBackChecked. */
export function validateRoom(x: unknown, keepGoBack = false): Room {
  try {
    return checkRoom(x, keepGoBack);
  } catch (e) {
    if (e instanceof SaveError) throw e;
    fail('invalid', 'unreadable');
  }
}

/**
 * A room as sent by the host, made safe to show, or null when its shape is wrong. A host is
 * another person's browser, so nothing in it is trusted: a seat colour that is not one of the
 * player colours (or repeats another seat's) becomes that seat's own default colour, and
 * names are cleaned and clipped to 1 to 20 characters, as `hello` names are. Then the whole
 * room gets the checks a save gets (seat count against the game, pieces adding up, ...).
 */
export function acceptHostRoom(x: unknown): Room | null {
  if (!isObj(x) || !Array.isArray(x.seats) || x.seats.length > config.MAX_PLAYERS) return null;
  const used = new Set<SeatColor>();
  const seats = x.seats.map((raw, i) => {
    if (!isObj(raw)) return raw;
    let color = SEAT_COLORS.includes(raw.color as SeatColor) && !used.has(raw.color as SeatColor) ? raw.color as SeatColor : null;
    if (!color) color = [SEAT_COLORS[i]!, ...SEAT_COLORS].find(c => !used.has(c))!;
    used.add(color);
    const name = clipReceivedName(raw.name);
    return { ...raw, color, name: name || (raw.kind === 'open' ? '' : `Seat ${i + 1}`) };
  });
  // Lists only shown to people are trimmed to their limits and cleaned of malformed entries, so an
  // overlong one never makes the whole room unusable; only a room that cannot be used is refused.
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const waiting = list(x.waiting)
    .filter(w => isObj(w) && isStr(w.id, MAX_ID))
    .slice(0, LIST_LIMITS.waiting)
    .map(w => ({ ...(w as Obj), name: clipReceivedName((w as Obj).name) || 'Guest' }));
  const log = list(x.log)
    .filter(e => isObj(e) && isInt(e.seq) && (e.seat === null || isInt(e.seat)) && typeof e.text === 'string')
    .map(e => ({ ...(e as Obj), text: ((e as Obj).text as string).slice(0, MAX_LOG_TEXT) }))
    .slice(-LIST_LIMITS.log);
  const pc = isObj(x.settings) ? x.settings.playerCount : 4;
  const lastEvents = list(x.lastEvents).filter(e => isTableEvent(e, typeof pc === 'number' ? pc : 4)).slice(-LIST_LIMITS.events);
  const recent = list(x.recent).filter(r => isObj(r) && isInt(r.seat) && isStr(r.id, MAX_ID)).slice(-LIST_LIMITS.recent);
  try {
    return validateRoom({ ...x, seats, waiting, log, lastEvents, recent }, true);
  } catch {
    return null;
  }
}

/** The most entries a room's lists may hold (as checked in checkRoom). */
export const LIST_LIMITS = { waiting: 50, recent: 64, log: 500, events: 500 } as const;

const OUTCOMES = new Set(['awaiting-choice', 'power', 'power-capped', 'output-full', 'input-missing', 'no-power']);

/**
 * A table event with the fields the interface reads, each of the right type and range. Events
 * drive animations and notices, so a malformed one from a modified host is dropped, not shown.
 */
export function isTableEvent(e: unknown, playerCount: number): boolean {
  if (!isObj(e)) return false;
  const seat = (v: unknown): boolean => isInt(v) && v >= 0 && v < playerCount;
  const id = (v: unknown): boolean => isStr(v, MAX_ID) && v.length > 0;
  const building = (v: unknown): boolean => PIECE_TYPES.has(v as string);
  const smallInt = (v: unknown): boolean => isInt(v) && Math.abs(v) <= 1000;
  switch (e.kind) {
    case 'roll':
      return seat(e.seat) && Array.isArray(e.dice) && e.dice.length <= 3 && e.dice.every(d => isInt(d) && d >= 1 && d <= 6) && smallInt(e.total);
    case 'activated':
      return seat(e.seat) && id(e.pieceId) && building(e.building) && OUTCOMES.has(e.outcome as string) && smallInt(e.amount);
    case 'piecePlaced': case 'skipped':
      return seat(e.seat) && id(e.pieceId) && building(e.building);
    case 'pieceDrawn':
      return seat(e.seat) && (e.stack === 0 || e.stack === 1 || e.stack === 2) && id(e.pieceId) && building(e.building);
    case 'operated':
      return seat(e.seat) && id(e.pieceId) && building(e.building) && (e.product === null || MATERIALS.has(e.product as string))
        && smallInt(e.powerChange) && typeof e.teleported === 'boolean';
    case 'collected':
      return seat(e.seat) && id(e.pieceId) && Array.isArray(e.materials) && e.materials.length <= 12 && e.materials.every(m => MATERIALS.has(m as string));
    case 'cardBought':
      return seat(e.seat) && (e.card === null || CARD_TYPES.has(e.card as string)) && typeof e.playedOnDraw === 'boolean';
    case 'freeCard':
      return seat(e.seat) && (e.card === null || CARD_TYPES.has(e.card as string)) && typeof e.playedOnDraw === 'boolean'
        && typeof e.got === 'boolean' && isInt(e.ore) && e.ore >= 0 && e.ore <= 100;
    case 'cardPlayed': case 'cardDiscarded':
      return seat(e.seat) && CARD_TYPES.has(e.card as string);
    case 'timeout':
      return seat(e.seat) && (e.what === 'factory-op' || e.what === 'round-end' || e.what === 'discard' || e.what === 'step');
    case 'gameOver':
      return (e.winner === null || seat(e.winner)) && Array.isArray(e.tied) && e.tied.length <= config.MAX_PLAYERS && e.tied.every(seat)
        && (e.reason === null || e.reason === 'tesseracts' || e.reason === 'boardExhausted');
    default:
      return false;
  }
}

function clipReceivedName(raw: unknown): string {
  return cleanName(raw).slice(0, NAME_MAX).trim();
}

/** The journal is of this game and reaches exactly this move (a cheap check; see journalMatches for the full one). */
function journalFits(j: JournalData, game: GameState, seq: number): boolean {
  const from = 'seed' in j.start ? 0 : j.start.seq;
  const seed = 'seed' in j.start ? j.start.seed : j.start.state.seed;
  return seed === game.seed && from + j.moves.length === seq;
}

/**
 * `x` as an engine state when it has the shape of one (as checked for saves), or null. A state
 * from before #55 (a replay's or a journal's starting state) comes back with its teleporters moved
 * to their slots (withTeleporterSlots), and one from the middle of a round end before #74 with its
 * upgrades in one amount (upgradesTogether).
 */
export function asGameState(x: unknown): GameState | null {
  try {
    if (!isObj(x)) return null;
    const pc = x.playerCount;
    if (!config.isPlayerCount(pc)) return null;
    checkGame(x, pc, hasOldBuffers(x));
    return upgradesTogether(withCheckedRoundEnd(settled(withTeleporterSlots(x)), pc)) as unknown as GameState;
  } catch {
    return null;
  }
}

/**
 * A state saved before #55 (room format 1): its buffers have one `teleporterOwner` each. Such a
 * state may also be from before #37 (see checkBuffersAndTeleporters).
 */
const hasOldBuffers = (x: Obj): boolean => Array.isArray(x.board)
  && x.board.some(p => isObj(p) && [p.input, p.output].some(b => isObj(b) && 'teleporterOwner' in b));

/** A board piece (of any shape) whose claims belong to more than one player (#57). */
const isSharedBuilding = (p: unknown): boolean => {
  if (!isObj(p) || !Array.isArray(p.claims)) return false;
  const owners = new Set(p.claims.map(c => (isObj(c) ? c.ownerId : undefined)));
  return owners.size > 1;
};

/**
 * True when `x` looks like an engine state whose board holds a building shared by two players
 * (#57): such a state is refused, and a replay or a report says why (asGameState only says null).
 */
export function sharedBuildingIn(x: unknown): boolean {
  return isObj(x) && Array.isArray(x.board) && x.board.some(isSharedBuilding);
}

const isPiece = (p: unknown): boolean => isObj(p) && isStr(p.id, MAX_ID) && PIECE_TYPES.has(p.type as string);
const isPlayerId = (pc: number) => (p: unknown): boolean => isInt(p) && p >= 0 && p < pc;

/** A piece in the shape of a piece on the board: a place, claims, and its buffers. */
const isBoardPiece = (p: unknown, pid: (p: unknown) => boolean): boolean => isPiece(p)
  && isObj((p as Obj).coord) && isInt(((p as Obj).coord as Obj).q) && isInt(((p as Obj).coord as Obj).r)
  && Array.isArray((p as Obj).claims) && ((p as Obj).claims as unknown[]).length <= 12
  && ((p as Obj).claims as unknown[]).every(c => isObj(c) && pid(c.ownerId) && isInt(c.controlModule))
  && isBuffer((p as Obj).input, pid) && isBuffer((p as Obj).output, pid);

/** A player in the shape of a player in the game. */
const isPlayerShape = (p: unknown): boolean => isObj(p)
  && isObj(p.inventory) && [...MATERIALS].every(m => isInt((p.inventory as Obj)[m]))
  && Array.isArray(p.controlModules) && p.controlModules.length <= 18 && p.controlModules.every(isInt)
  && Array.isArray(p.hand) && p.hand.length <= 100 && p.hand.every(c => CARD_TYPES.has(c as string))
  && isInt(p.powerTokens) && isInt(p.beltsRemaining) && isInt(p.teleportersRemaining)
  && isObj(p.bonusTesseracts) && isObj(p.stats);

/**
 * A buffer: its slots, and its teleporters — an owner (or null) per slot (`teleporters`, #55), or
 * in a save from before #55 one owner for the whole buffer (`teleporterOwner`, see
 * withTeleporterSlots).
 */
function isBuffer(b: unknown, pid: (p: unknown) => boolean): boolean {
  return b === null || (isObj(b)
    && Array.isArray(b.slots) && b.slots.length <= 4
    && b.slots.every(s => s === null || MATERIALS.has(s as string))
    && (Array.isArray(b.teleporters)
      ? b.teleporters.length <= b.slots.length && b.teleporters.every(o => o === null || pid(o))
      : b.teleporterOwner === null || pid(b.teleporterOwner)));
}

/**
 * The game with its record of a round end taken together (#61, GameState.roundEnd) kept only when
 * it is well formed and agrees with the game: in the roundEnd phase; `done` a list of distinct
 * players of this game holding every player before the active one (the pointer), not the pointer,
 * and otherwise only players after it; `base` one entry per player of three non-negative whole
 * numbers (investor, empire, chain). Anything else is dropped (the engine makes the record again
 * from the game: the players before the active one have finished). Returns `g` itself when nothing
 * changes.
 */
export function withCheckedRoundEnd(g: Obj, pc: PlayerCount): Obj {
  if (!('roundEnd' in g)) return g;
  const rec = g.roundEnd;
  if (rec === undefined) return g;
  if (g.phase === 'roundEnd' && roundEndWellFormed(rec, pc, g)) return g;
  return withoutRoundEndRecord(g as unknown as GameState) as unknown as Obj;
}

function roundEndWellFormed(rec: unknown, pc: number, g: Obj): rec is RoundEndTogether {
  if (!isObj(rec) || !Object.keys(rec).every(k => k === 'done' || k === 'base')) return false;
  const { done, base } = rec;
  const isPlayer = (x: unknown): boolean => isInt(x) && x >= 0 && x < pc;
  if (!Array.isArray(done) || done.length > pc || !done.every(isPlayer) || new Set(done).size !== done.length) return false;
  // In step with the pointer: everyone before it finished, the pointer not, the rest only after it.
  const order = g.turnOrder as unknown[];
  const pointer = g.activePlayerIndex as number;
  if (!Array.isArray(order) || !isInt(pointer) || pointer < 0 || pointer >= order.length) return false;
  if (!order.slice(0, pointer).every(p => done.includes(p)) || done.includes(order[pointer])) return false;
  if (!done.every(p => order.indexOf(p) >= 0)) return false;
  const measure = (x: unknown): boolean => isInt(x) && x >= 0 && x <= 1000;
  return Array.isArray(base) && base.length === pc && base.every(b => isObj(b)
    && Object.keys(b).length === 3 && measure(b.investor) && measure(b.empire) && measure(b.chain));
}

/**
 * The game with every building that has no owner settled, as the engine does after every move
 * (settleLostClaims, RULES_CHANGES.md #58): a save made under older rules may hold material, a
 * Teleporter or a pending decision on a building its player does not own. Settled on loading, so
 * the player sees it emptied at once, and a journal's starting state is settled the same way (the
 * engine settles any state it is given first, so the moves replay to the same states). Returns `g`
 * itself when nothing changes. Call after checkGame (the shapes are checked).
 */
function settled(g: Obj): Obj {
  return settleLostClaims(g as unknown as GameState) as unknown as Obj;
}

/**
 * The game with the upgrades of the round end as one amount (RULES_CHANGES.md #74, rules v0.72): a save
 * made in the middle of a round end under older rules holds two, which become their sum
 * (rules/roundEndUpgrades.ts inOneBucket). Returns `g` itself when nothing changes. Call after
 * checkGame (the shapes are checked).
 */
function upgradesTogether(g: Obj): Obj {
  return inOneBucket(g as unknown as GameState) as unknown as Obj;
}

/**
 * The game with its drawn stack (DRAW_PIECE, `drawnStackIndex`) usable, or reset to null so the
 * player simply draws again. A drawn stack is usable only in the placePiece phase with no Mine
 * waiting to be placed, and only when it is a stack (0, 1 or 2) that is open and not empty;
 * anything else would leave the game with no legal move. Saves from before the draw step have
 * no field, which is kept as it is. Returns `g` itself when nothing changes.
 */
function withUsableDraw(g: Obj): Obj {
  const d = g.drawnStackIndex;
  if (d === undefined || d === null) return g;
  const stack = d === 0 || d === 1 || d === 2 ? (g.stacks as Obj[])[d] : undefined;
  const usable = !!stack && g.phase === 'placePiece' && (g.pendingMineIds as unknown[]).length === 0
    && stack.available === true && (stack.pieces as unknown[]).length > 0;
  return usable ? g : { ...g, drawnStackIndex: null };
}

/**
 * The most belts a save may hold: more than a full board of the largest game can carry (half the belt
 * points of every piece: 575 at 6 players, 439 at 4; belts in the bank are unlimited, #54).
 */
const MAX_BELTS = 1000;

/** `old`: a game saved in room format 1 (before #55), which may also be from before #37. */
function checkGame(g: Obj, pc: PlayerCount, old = false): void {
  const pid = isPlayerId(pc);
  check(g.playerCount === pc, 'game player count does not match the seats');
  check(PHASES.has(g.phase as string) && isInt(g.round) && g.round >= 1 && isNum(g.rng) && isNum(g.seed), 'game phase');
  check(isInt(g.activePlayerIndex) && g.activePlayerIndex >= 0 && g.activePlayerIndex < pc, 'active player');
  check(isInt(g.mineCount) && isInt(g.globalTeleporterCount) && isInt(g.cardsPlayedThisTurn), 'counters');
  check(typeof g.gameOver === 'boolean' && (g.winner === null || pid(g.winner)), 'game over');
  checkList(g.tiedWinners, pc, 'tied winners', pid);
  checkList(g.turnOrder, pc, 'turn order', pid);
  check((g.turnOrder as unknown[]).length === pc && new Set(g.turnOrder as unknown[]).size === pc, 'turn order');
  check(g.lastRoll === null || (Array.isArray(g.lastRoll) && g.lastRoll.length <= 3 && g.lastRoll.every(isInt)), 'last roll');

  checkList(g.players, pc, 'players', isPlayerShape);
  check((g.players as unknown[]).length === pc, 'players');

  const board = checkList(g.board, 200, 'board', p => isBoardPiece(p, pid)) as Obj[];
  // One owner per building (RULES_CHANGES.md #57): a building shared by two players, which a save
  // from before #46 could hold, is refused with its own message; more claims than one player may
  // place on a building is damage.
  const shared = board.find(isSharedBuilding);
  if (shared) fail('shared-building', shared.id as string);
  for (const p of board) check((p.claims as unknown[]).length <= config.MAX_CLAIMS_PER_BUILDING, `${p.id as string}: claims`);
  const stacks =checkList(g.stacks, 3, 'stacks', s => isObj(s) && isInt(s.index) && typeof s.available === 'boolean') as Obj[];
  check(stacks.length === 3, 'stacks');
  for (const s of stacks) checkList(s.pieces, 200, 'stack pieces', isPiece);
  checkList(g.unplacedMines, 3, 'unplaced mines', isPiece);
  checkList(g.pendingMineIds, 3, 'dropped mines', id => isStr(id, MAX_ID));
  checkList(g.overstockPieces, 200, 'overstock pieces', isPiece); // several cards' worth can wait at once (#71)
  checkList(g.cardDeck, 200, 'card deck', c => CARD_TYPES.has(c as string));
  checkList(g.cardDiscard, 200, 'discard pile', c => CARD_TYPES.has(c as string));
  checkList(g.belts, MAX_BELTS, 'belts', b => isObj(b) && isStr(b.id, MAX_ID) && pid(b.ownerId) && isStr(b.pieceId, MAX_ID)
    && isInt(b.fromPoint) && isInt(b.toPoint));
  checkList(g.beltsPlacedThisTurn, MAX_BELTS, 'belts this turn', id => isStr(id, MAX_ID));
  checkList(g.pendingFactoryOps, 200, 'pending operations', e => isObj(e) && isStr(e.pieceId, MAX_ID) && pid(e.ownerId));
  // The free Leverage cards of a round end (#63): the last hand-out, the free Overstock Supplies
  // still to place (only between the round end and the next round), and who chose Ore instead (#68).
  if (g.freeCards !== undefined) {
    check(isObj(g.freeCards) && isInt(g.freeCards.round), 'free cards');
    checkList(g.freeCards.dealt, pc, 'free cards', d => isObj(d) && pid(d.player) && (d.card === null || CARD_TYPES.has(d.card as string)) && isInt(d.ore) && d.ore >= 0);
  }
  check(g.cardDeal === undefined ? g.phase !== 'cardDeal' : g.phase === 'cardDeal' && isObj(g.cardDeal), 'free card deal');
  if (g.cardDeal !== undefined) checkList((g.cardDeal as Obj).overstock, pc, 'free card deal', pid);
  if (g.oreInstead !== undefined) checkList(g.oreInstead, pc, 'ore choices', pid);

  // The pieces add up: ids are unique, three mines exist, no more pieces than the game has.
  const ids = new Set<string>();
  const seen = (id: unknown): void => {
    check(typeof id === 'string' && !ids.has(id), 'piece ids repeat');
    ids.add(id);
  };
  let minesOnBoard = 0;
  let otherPieces = 0;
  for (const p of board) {
    seen(p.id);
    if (p.type === 'mine') minesOnBoard++; else otherPieces++;
  }
  for (const s of stacks) for (const p of s.pieces as Obj[]) { seen(p.id); otherPieces++; }
  for (const p of g.overstockPieces as Obj[]) { seen(p.id); otherPieces++; }
  for (const p of g.unplacedMines as Obj[]) seen(p.id);
  for (const id of g.pendingMineIds as unknown[]) seen(id);
  check(minesOnBoard + (g.unplacedMines as unknown[]).length + (g.pendingMineIds as unknown[]).length === config.MINE_COUNT, 'mine count');
  check(g.mineCount === minesOnBoard, 'mines in play');
  const pool = config.STACK_COMPOSITION[pc].reduce(
    (n, c) => n + c.plateFact + c.sphereFact + c.tesseractFact + c.powerPlant + c.blank, 0);
  check(otherPieces <= pool, 'more pieces than the game has');

  checkBuffersAndTeleporters(withTeleporterSlots(g), pc, old);
}

/**
 * Every buffer and Teleporter adds up, as in every state the engine makes (pinned by a test that
 * runs whole games through this check):
 *   - each piece's input and output have the slot counts of its piece type (rules/pieces.ts
 *     makeBuffers: none on a blank tile, an output only on a Mine, …);
 *   - a Teleporter sits only on a building where its owner holds a claim — never on a Mine or a
 *     blank tile (settleLostClaims takes back any other after every move, #37, #58);
 *   - each player's Teleporters on the board plus those still in hand make TELEPORTER_COUNT;
 *   - globalTeleporterCount, which sets the price, is the number on the board.
 * `g` is in the shape of #55 (withTeleporterSlots) and has passed the shape checks.
 *
 * `old` (room format 1, app 0.1.1 and earlier): rules from before #37 did not give a Teleporter
 * back when Changing Priorities moved its player's last Control Module off the building, so such
 * a save may hold a Teleporter on a building its player holds no claim on. It is not damage there:
 * settled() gives it back on loading. Every other check (still never on a Mine or a blank tile,
 * the totals, the price count, the slot counts) holds for every format.
 */
function checkBuffersAndTeleporters(g: Obj, pc: PlayerCount, old = false): void {
  const onBoard = new Array<number>(pc).fill(0);
  for (const p of g.board as Obj[]) {
    const want = makeBuffers(p.type as PieceType);
    const claims = p.claims as Array<{ ownerId: number }>;
    for (const side of ['input', 'output'] as const) {
      const buf = p[side] as { slots: unknown[]; teleporters: Array<number | null> } | null;
      const slots = want[side]?.slots.length ?? null;
      check((buf === null ? null : buf.slots.length) === slots, `${p.id as string}: ${side} slots`);
      for (const owner of buf?.teleporters ?? []) {
        if (owner === null) continue;
        check(p.type !== 'mine' && p.type !== 'blank' && (old || claims.some(c => c.ownerId === owner)), `${p.id as string}: teleporter without a claim`);
        onBoard[owner] = onBoard[owner]! + 1;
      }
    }
  }
  (g.players as Array<{ teleportersRemaining: number }>).forEach((pl, i) => {
    check(pl.teleportersRemaining >= 0 && onBoard[i]! + pl.teleportersRemaining === config.TELEPORTER_COUNT, `player ${i + 1}: teleporters`);
  });
  check(g.globalTeleporterCount === onBoard.reduce((a, b) => a + b, 0), 'teleporters on the board');
}
