// The compact form of a save inside a `v2.` save link: the save written field by field as packed
// bits, instead of JSON text. save.ts wraps the bits (marker, length, checksum, optional deflate)
// and checks that every save it writes this way reads back exactly; anything this form cannot hold
// (an unknown field, a piece id that does not follow the engine's pattern, a list the link does
// not carry) is written as a `v1.` link instead, so no save is ever changed by packing.
//
// How it stays small:
//  - Pieces are numbered. Setup names every piece by its stack and a running number
//    (`s1-sphereFact-7`, rules/setup.ts); the link carries the stack composition (15 small
//    numbers) and then refers to each piece by its number, 7 bits in a 4-player game. The type
//    of a piece follows from its number.
//  - A belt is its owner, its piece and its two points (17 bits); its id follows the engine's
//    pattern `belt-p<owner>-<piece>-<from>-<to>` and is rebuilt.
//  - Coordinates use only as many bits as the board is wide; buffers have the slot counts of
//    their piece type; names, cards, phases and colours are numbers from fixed lists.
//
// THE LISTS AND THE FIELD SEQUENCE BELOW ARE THE LINK FORMAT. Any change to the order of the
// fields, a bit width, a count's grouping, or the meaning of a value in a list needs a new layout
// revision (LAYOUT_REVISION, carried as the first field of every link), with the old reader kept
// for the links already sent. Raise it even for a value added at the end of a list (a new card
// type), so an older build says "made by a newer version" instead of "damaged".

import type { SaveEnvelope } from './save';
import type { ChatEntry, LogEntry, Room, RoomSettings, Seat } from './room';
import type { Belt, BoardPiece, Buffer, FreeCard, FreeCardDeal, GameState, PieceStack, Player, PlayerId, RoundEndTogether, UnplacedPiece } from '../engine/state';
import type { CardType, Material, PieceType } from '../engine/config';
import { MAX_PLAYERS, MINE_COUNT, STACK_COMPOSITION, isPlayerCount } from '../engine/config';
import { PLAYER_COLOR_IDS } from './playerColors';
import { themeOf, type RetiredThemeId, type ThemeId } from '../themes';

const STACK_TYPES = ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant', 'blank'] as const satisfies readonly PieceType[];
const MATERIALS = ['ore', 'plate', 'sphere', 'tesseract'] as const satisfies readonly Material[];
const CARDS = [
  'scoutingDrone', 'shortSale', 'embezzlement', 'sinkHole', 'overstockSupplies', 'netSurplusSellOff', 'changingPriorities',
  'productionIncrease', 'mineInspection', 'personalJetPack', 'assetForfeiture', 'rdTaxWriteOff', 'solarFlare',
] as const satisfies readonly CardType[];
const PHASES = ['setupClaimPF', 'setupClaimPP', 'placePiece', 'roll', 'actions', 'placeMeeple', 'roundEnd', 'cardDeal'] as const satisfies readonly GameState['phase'][];
const ROOM_PHASES = ['lobby', 'playing', 'finished'] as const satisfies readonly Room['phase'][];
const SEAT_KINDS = ['human', 'bot', 'open'] as const satisfies readonly Seat['kind'][];
/** Seat colours by their place in playerColors.ts (that list's order is part of this format). */
const COLORS: readonly Seat['color'][] = PLAYER_COLOR_IDS;
/** Bits of a seat colour, and of a player id (players 1 to 6, RULES_CHANGES.md #64). */
const COLOR_BITS = 3;
const PID_BITS = 3;
const AWAY = ['bot', 'wait'] as const satisfies readonly RoomSettings['awayPolicy'][];
const BOT_SPEEDS = [undefined, 'instant', 'fast', 'normal'] as const;
/**
 * The look of the board (settings.theme) by its number; 0: the room has no such setting. This order
 * is part of the format (the lobby's order in src/themes is not): add new themes at the end. That
 * needs no new layout revision: a number this build does not know reads as "none" (the printed look).
 * A look that leaves the game keeps its number here ('mainboard', 3), and reads as its successor.
 */
const THEME_CODES = [undefined, 'printed', 'survey', 'mainboard', 'colony', 'frost'] as const satisfies readonly (ThemeId | RetiredThemeId | undefined)[];
/** Bits of that number: a whole byte, so the bits after it keep their place within the byte. */
const THEME_BITS = 8;
const END_REASONS = [null, 'tesseracts', 'boardExhausted'] as const satisfies readonly GameState['gameOverReason'][];
/** Slot counts of [input, output] per piece type (null: no buffer), as setup makes them. */
const BUFFER_SLOTS: Record<PieceType, [number | null, number | null]> = {
  mine: [null, 1], plateFact: [1, 1], sphereFact: [2, 1], tesseractFact: [3, 1], powerPlant: [1, null], blank: [null, null],
};
const SAVE_FORMAT = 'factory-spaghetti-save';

/** Thrown while writing: this save does not fit the compact form (save.ts then writes a v1 link). */
class CannotPack extends Error {}
/** Thrown while reading: the bits are not a save in the compact form. */
export class BadLinkData extends Error {}
/** Thrown while reading: the link was written by a newer build (save.ts: 'unsupported-version'). */
export class NewerLinkLayout extends Error {}
/** Thrown while reading: the link was written in an older layout, by a build whose saves no longer load (save.ts: 'old-version'). */
export class OldLinkLayout extends Error {}

/**
 * The revision of the bit layout below, the first field of every compact link. RAISE IT BY ONE
 * FOR ANY CHANGE to the order of the fields, a bit width, a count's grouping or the meaning of a
 * value in the lists above; keep the old reader for the links already sent. An older build then
 * says "made by a newer version" instead of misreading the bits. linkCodec.test.ts pins the
 * revision with a link stored as text.
 *   1: the first layout (app 0.1.6).
 *   2: the room's chat after the game (app 0.1.10).
 *   3: a round end taken together (RULES_CHANGES.md #61): the game's record (who has finished, in
 *      order, and each player's three base measures) after the game's last field. The per-seat
 *      round-end deadlines are not in a link (toSave drops them, like roundEndDeadline's value).
 *   4: games of up to 6 players (#64, app 0.2.0): a player id and a seat colour take 3 bits (2
 *      before). Links of revisions 1 to 3 were made by app 0.1.14 or older, whose saves no longer
 *      load (save.ts SAVES_BROKEN_THROUGH): they are not read (OldLinkLayout).
 *   5: the free Leverage cards of a round end (#63): the last hand-out (GameState.freeCards) and,
 *      between the round end and the next round, who still has a free Overstock Supplies to place
 *      (GameState.cardDeal); the phase list gained cardDeal. In revision 5 the Ore choices of what
 *      was then a simulator variant (GameState.oreInstead) were not in a link (revision 6 carries
 *      them). Revision 4
 *      links (app 0.2.0 before the release) are not read either: no released build made them.
 *   6: Ore instead of the free Leverage card (#68, app 0.2.0 deployed again): the players who chose
 *      Ore with their round-end Done (GameState.oreInstead), after the game's last field. Revision 5
 *      links (the first 0.2.0 deploy) are still read: they hold no such choice.
 *   7: the time limit for each step (app 0.2.1, settings.stepTimeoutMs): after the bot speed, a bit
 *      saying whether the setting is there, then its value. Revision 5 and 6 links (app 0.2.0) are
 *      still read: they hold no such setting, and the game loads with the limit off.
 *   8: the look of the board (app 0.2.5, settings.theme): one byte after the time limit for each step
 *      (THEME_CODES). Revision 5 to 7 links (app 0.2.0 to 0.2.4) are still read: they hold no such
 *      setting, and the game shows the 3D-printed look.
 */
export const LAYOUT_REVISION = 8;
/** The oldest layout revision still read (older ones: OldLinkLayout). */
const OLDEST_READ = 5;

const cannot = (what: string): never => { throw new CannotPack(what); };
const bad = (what: string): never => { throw new BadLinkData(what); };

/** Bits needed for the numbers 0..n. */
function bitsFor(n: number): number {
  let b = 0;
  while (n > 0) { b++; n = Math.floor(n / 2); }
  return b;
}

const isUint = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;

// --- Bits ------------------------------------------------------------------------------

class BitWriter {
  private readonly out: number[] = [];
  private acc = 0;
  private n = 0;

  /** The number of bits written so far. */
  get bitCount(): number { return this.out.length * 8 + this.n; }
  bit(b: boolean | number): void {
    this.acc = (this.acc << 1) | (b ? 1 : 0);
    if (++this.n === 8) { this.out.push(this.acc); this.acc = 0; this.n = 0; }
  }
  /** `v` (0 ≤ v < 2^w) in `w` bits, most significant first. */
  bits(v: number, w: number): void {
    if (!isUint(v) || v >= 2 ** w) cannot(`${v} in ${w} bits`);
    for (let i = w - 1; i >= 0; i--) this.bit(Math.floor(v / 2 ** i) % 2);
  }
  /** A whole number of any size, in groups of `chunk` bits each followed by a "more" bit. */
  uint(v: unknown, chunk = 4): void {
    if (!isUint(v)) cannot(`not a whole number: ${String(v)}`);
    let n = v as number;
    const base = 2 ** chunk;
    do {
      this.bits(n % base, chunk);
      n = Math.floor(n / base);
      this.bit(n > 0);
    } while (n > 0);
  }
  sint(v: unknown): void {
    if (typeof v !== 'number' || !Number.isSafeInteger(v)) cannot('not an integer');
    const n = v as number;
    this.uint(n >= 0 ? n * 2 : -n * 2 - 1);
  }
  bool(v: unknown): void {
    if (typeof v !== 'boolean') cannot('not a flag');
    this.bit(v as boolean);
  }
  /** Any JSON number: a whole number (either sign) or, rarely, a float in 64 bits. */
  num(v: unknown): void {
    if (typeof v !== 'number' || !Number.isFinite(v)) cannot('not a number');
    const n = v as number;
    if (Number.isSafeInteger(n) && !Object.is(n, -0)) {
      this.bit(0);
      this.bit(n < 0);
      this.uint(Math.abs(n), 7);
    } else {
      this.bit(1);
      const view = new DataView(new ArrayBuffer(8));
      view.setFloat64(0, n);
      for (let i = 0; i < 8; i++) this.bits(view.getUint8(i), 8);
    }
  }
  str(v: unknown): void {
    if (typeof v !== 'string') cannot('not text');
    const bytes = new TextEncoder().encode(v as string);
    this.uint(bytes.length);
    for (const b of bytes) this.bits(b, 8);
  }
  pick<T>(v: T, list: readonly T[], w: number): void {
    const i = list.indexOf(v);
    if (i < 0) cannot(`unknown value ${String(v)}`);
    this.bits(i, w);
  }
  /** A list: its length (in groups of `chunk` bits, see uint), then each element. */
  list<T>(xs: unknown, each: (x: T, i: number) => void, chunk = 4): void {
    if (!Array.isArray(xs)) cannot('not a list');
    this.uint((xs as T[]).length, chunk);
    (xs as T[]).forEach(each);
  }
  done(): Uint8Array {
    const out = [...this.out];
    if (this.n > 0) out.push(this.acc << (8 - this.n));
    return Uint8Array.from(out);
  }
}

class BitReader {
  private at = 0;
  constructor(private readonly data: Uint8Array) {}

  /** The number of bits read so far. */
  get bitCount(): number { return this.at; }
  bit(): number {
    const byte = this.at >> 3;
    if (byte >= this.data.length) bad('ends early');
    const b = (this.data[byte]! >> (7 - (this.at & 7))) & 1;
    this.at++;
    return b;
  }
  bits(w: number): number {
    let v = 0;
    for (let i = 0; i < w; i++) v = v * 2 + this.bit();
    return v;
  }
  uint(chunk = 4): number {
    let v = 0;
    let scale = 1;
    for (;;) {
      v += this.bits(chunk) * scale;
      scale *= 2 ** chunk;
      if (!this.bit()) break;
      if (scale > Number.MAX_SAFE_INTEGER) bad('number too large');
    }
    if (!Number.isSafeInteger(v)) bad('number too large');
    return v;
  }
  /** A whole number no larger than `max`. */
  upTo(max: number, chunk = 4): number {
    const v = this.uint(chunk);
    if (v > max) bad(`${v} > ${max}`);
    return v;
  }
  sint(): number {
    const z = this.uint();
    return z % 2 === 0 ? z / 2 : -(z + 1) / 2;
  }
  bool(): boolean { return this.bit() === 1; }
  num(): number {
    if (this.bit() === 0) {
      const neg = this.bit() === 1;
      const v = this.uint(7);
      return neg ? -v : v;
    }
    const view = new DataView(new ArrayBuffer(8));
    for (let i = 0; i < 8; i++) view.setUint8(i, this.bits(8));
    const n = view.getFloat64(0);
    if (!Number.isFinite(n)) bad('not a number');
    return n;
  }
  str(maxBytes = 1000): string {
    const len = this.upTo(maxBytes);
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = this.bits(8);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return bad('not text');
    }
  }
  pick<T>(list: readonly T[], w: number): T {
    const i = this.bits(w);
    if (i >= list.length) bad('unknown value');
    return list[i]!;
  }
  list<T>(max: number, each: () => T, chunk = 4): T[] {
    const n = this.upTo(max, chunk);
    const out: T[] = [];
    for (let i = 0; i < n; i++) out.push(each());
    return out;
  }
  /** Only zero padding may follow the last field. */
  end(): void {
    if (this.at > this.data.length * 8) bad('ends early');
    if (this.data.length - Math.ceil(this.at / 8) > 0) bad('data after the save');
    const rest = this.at & 7;
    if (rest && (this.data[this.data.length - 1]! & ((1 << (8 - rest)) - 1)) !== 0) bad('data after the save');
  }
}

// --- The pieces of a game, numbered ------------------------------------------------------

interface Universe {
  readonly ids: string[];
  readonly types: PieceType[];
  readonly byId: Map<string, number>;
  readonly stackStart: number[];
  readonly stackSize: number[];
  /** Bits of a piece number; the number `ids.length` stands for "no piece". */
  readonly refBits: number;
}

/** Every piece a game can have: the mines, then each stack's pieces as setup names them. */
function universe(mines: number, counts: number[][]): Universe {
  const ids: string[] = [];
  const types: PieceType[] = [];
  for (let m = 1; m <= mines; m++) { ids.push(`mine-${m}`); types.push('mine'); }
  const stackStart: number[] = [];
  const stackSize: number[] = [];
  counts.forEach((perType, index) => {
    stackStart.push(ids.length);
    let seq = 0;
    STACK_TYPES.forEach((type, t) => {
      for (let k = 0; k < perType[t]!; k++) { ids.push(`s${index}-${type}-${seq++}`); types.push(type); }
    });
    stackSize.push(seq);
  });
  return { ids, types, byId: new Map(ids.map((id, i) => [id, i])), stackStart, stackSize, refBits: bitsFor(ids.length) };
}

// --- Writing ------------------------------------------------------------------------------

/**
 * The save in the compact form, or null when it does not fit (save.ts then writes a v1 link).
 * Pieces are numbered by this build's stack composition (engine/config.ts), which the link
 * carries, so a reader with another composition still rebuilds the same ids.
 */
export function encodeSave(save: SaveEnvelope): Uint8Array | null {
  try {
    const w = new BitWriter();
    if (save.format !== SAVE_FORMAT || save.v !== 1) cannot('envelope');
    if (save.journal !== undefined) cannot('a journal');
    w.uint(LAYOUT_REVISION);
    w.num(save.savedAt);
    w.str(save.app);
    w.str(save.rules);
    writeRoom(w, save.room);
    return w.done();
  } catch (e) {
    // A shape this form does not know ends as a TypeError (reading a field of null, ...).
    if (e instanceof CannotPack || e instanceof TypeError || e instanceof RangeError) return null;
    throw e;
  }
}

function writeRoom(w: BitWriter, room: Room): void {
  w.uint(room.v);
  w.str(room.code);
  w.pick(room.phase, ROOM_PHASES, 2);
  w.bool(room.hold);
  w.uint(room.hostSeat);
  w.list<Seat>(room.seats, (s) => {
    w.uint(s.index);
    w.pick(s.kind, SEAT_KINDS, 2);
    w.str(s.name);
    w.pick(s.color, COLORS, COLOR_BITS);
    w.bit(s.botId !== null);
    if (s.botId !== null) w.str(s.botId);
    w.bool(s.connected);
    w.bool(s.ready);
    w.bool(s.autopilot);
    w.bit(s.awaySince !== null);
    if (s.awaySince !== null) w.num(s.awaySince);
  });
  w.list<{ id: string; name: string }>(room.waiting, x => { w.str(x.id); w.str(x.name); });
  const st = room.settings;
  w.uint(st.playerCount);
  w.num(st.factoryOpTimeoutMs);
  w.num(st.roundEndTimeoutMs);
  w.pick(st.awayPolicy, AWAY, 1);
  w.num(st.awayGraceMs);
  w.num(st.botDelayMs);
  w.pick(st.botSpeed, BOT_SPEEDS as readonly unknown[], 2);
  // Revision 7: the time limit for each step, when the room has the setting (a room of app 0.2.0
  // read back from its save has none, and reads back without it): a whole number of seconds as a
  // count of seconds (2 bytes for the lobby's values up to 2 minutes), any other value as a number.
  // The field is padded with zero bits to whole bytes, so every bit after it keeps its place within
  // the byte and the link deflates as well as before (unpadded, a heavy game's link grew by some 20
  // characters).
  const step = (st as Partial<RoomSettings>).stepTimeoutMs;
  const from = w.bitCount;
  w.bit(step !== undefined);
  if (step !== undefined) {
    const seconds = isUint(step) && step % 1000 === 0;
    w.bit(seconds);
    if (seconds) w.uint(step / 1000, 7); else w.num(step);
  }
  while ((w.bitCount - from) % 8 !== 0) w.bit(0);
  // Revision 8: the look of the board, when the room has the setting.
  w.pick((st as Partial<RoomSettings>).theme, THEME_CODES as readonly unknown[], THEME_BITS);
  w.num(room.seq);
  w.num(room.diceRng);
  w.list<{ seat: number; id: string }>(room.recent, r => { w.uint(r.seat); w.str(r.id); });
  w.list<LogEntry>(room.log, e => {
    w.num(e.seq);
    w.bit(e.seat !== null);
    if (e.seat !== null) w.uint(e.seat);
    w.str(e.text);
  });
  // What the last moves caused is for animation only; toSave empties it for every save.
  if (!Array.isArray(room.lastEvents) || room.lastEvents.length > 0) cannot('table events');
  // The record of card plays never goes into a link (toSave leaves it out of every link save).
  if ((room.cardPlays?.length ?? 0) > 0) cannot('card plays');
  w.bit(room.opDeadline !== null);
  if (room.opDeadline !== null) w.num(room.opDeadline);
  w.bit(room.roundEndDeadline !== null);
  if (room.roundEndDeadline !== null) w.num(room.roundEndDeadline);
  // The per-seat round-end deadlines (#61) are timers that toSave drops from every save: none in a link.
  if (room.roundEndDeadlines !== undefined) cannot('round-end deadlines');
  // So are the discard deadlines (#62).
  if (room.discardDeadlines !== undefined) cannot('discard deadlines');
  w.bit(room.game !== null);
  if (room.game !== null) writeGame(w, room.game);
  // Revision 2: the chat (save.ts linkChat keeps a link's chat short). Ids go up by one as a rule
  // and times by a little, so each is written as the step from the message before.
  const chat = room.chat as unknown;
  w.list<ChatEntry>(chat, (e, i) => {
    const prev = i > 0 ? (chat as ChatEntry[])[i - 1]! : null;
    w.uint(prev ? e.id - prev.id - 1 : e.id);
    w.bit(e.seat !== null);
    if (e.seat !== null) w.uint(e.seat);
    w.str(e.name);
    w.str(e.text);
    if (prev) w.sint(e.at - prev.at); else w.num(e.at);
  });
}

function writeGame(w: BitWriter, g: GameState): void {
  if (!isPlayerCount(g.playerCount)) cannot('player count');
  const counts = STACK_COMPOSITION[g.playerCount].map(c => STACK_TYPES.map(t => c[t]));
  const u = universe(MINE_COUNT, counts);
  w.uint(MINE_COUNT);
  for (const row of counts) for (const c of row) w.uint(c);

  const ref = (id: unknown): void => {
    const i = u.byId.get(id as string);
    if (i === undefined) cannot(`piece ${String(id)}`);
    w.bits(i!, u.refBits);
  };
  const nullableRef = (id: unknown): void => {
    if (id === null) w.bits(u.ids.length, u.refBits); else ref(id);
  };
  const unplaced = (p: UnplacedPiece): void => {
    ref(p.id);
    if (u.types[u.byId.get(p.id)!] !== p.type) cannot('piece type');
  };
  const pid = (p: unknown): void => w.bits(p as number, PID_BITS);
  const card = (c: CardType): void => w.pick(c, CARDS, 4);

  w.num(g.seed);
  w.num(g.rng);
  w.uint(g.playerCount);
  w.list<Player>(g.players, (p, i) => writePlayer(w, p, i, nullableRef, card));

  // The board: piece, place, turn, claims, buffers.
  const qs = g.board.map(p => p.coord.q);
  const rs = g.board.map(p => p.coord.r);
  const qMin = qs.length ? Math.min(...qs) : 0;
  const rMin = rs.length ? Math.min(...rs) : 0;
  const qBits = bitsFor((qs.length ? Math.max(...qs) : 0) - qMin);
  const rBits = bitsFor((rs.length ? Math.max(...rs) : 0) - rMin);
  w.uint(g.board.length);
  w.sint(qMin); w.sint(rMin); w.uint(qBits); w.uint(rBits);
  for (const p of g.board) {
    ref(p.id);
    const type = u.types[u.byId.get(p.id)!]!;
    if (p.type !== type) cannot('piece type');
    w.bits(p.coord.q - qMin, qBits);
    w.bits(p.coord.r - rMin, rBits);
    w.bit(p.rotation !== undefined);
    if (p.rotation !== undefined) w.bits(p.rotation, 3);
    w.list<BoardPiece['claims'][number]>(p.claims, c => { pid(c.ownerId); w.bits(c.controlModule, 5); }, 2);
    const [inSlots, outSlots] = BUFFER_SLOTS[type];
    writeBuffer(w, p.input, inSlots);
    writeBuffer(w, p.output, outSlots);
  }

  for (const [i, s] of g.stacks.entries()) {
    if (s.index !== i) cannot('stack index');
    w.bool(s.available);
    // A stack's own pieces take fewer bits than a number among all pieces.
    const start = u.stackStart[i] ?? 0;
    const size = u.stackSize[i] ?? 0;
    const own = s.pieces.every(p => { const k = u.byId.get(p.id); return k !== undefined && k >= start && k < start + size; });
    w.bit(own);
    const ownBits = bitsFor(size - 1);
    w.list<UnplacedPiece>(s.pieces, p => {
      if (!own) { unplaced(p); return; }
      w.bits(u.byId.get(p.id)! - start, ownBits);
      if (u.types[u.byId.get(p.id)!] !== p.type) cannot('piece type');
    });
  }
  w.list<UnplacedPiece>(g.unplacedMines, unplaced);
  w.uint(g.mineCount);
  w.uint(g.globalTeleporterCount);
  w.list<CardType>(g.cardDeck, card);
  w.list<CardType>(g.cardDiscard, card);
  w.list<PlayerId>(g.turnOrder, pid);
  w.uint(g.activePlayerIndex);
  w.uint(g.round);
  w.pick(g.phase, PHASES, 3);
  w.bit(g.lastRoll !== null);
  if (g.lastRoll !== null) w.list<number>(g.lastRoll, d => w.uint(d));

  w.list<Belt>(g.belts, b => {
    pid(b.ownerId);
    ref(b.pieceId);
    const pointBits = u.types[u.byId.get(b.pieceId)!] === 'mine' ? 5 : 4;
    w.bits(b.fromPoint, pointBits);
    w.bits(b.toPoint, pointBits);
    if (b.id !== beltId(b)) cannot('belt id');
  });
  w.bool(g.mineBeltPlacedThisTurn);
  // The belts laid this turn are the last ones laid, in order (belts are only ever added at the
  // end), so usually just their number; otherwise each one's place among the belts.
  const thisTurn = g.beltsPlacedThisTurn;
  const tail = g.belts.slice(g.belts.length - thisTurn.length);
  const isTail = thisTurn.length <= g.belts.length && thisTurn.every((id, i) => tail[i]!.id === id);
  w.bit(isTail);
  if (isTail) {
    w.uint(thisTurn.length);
  } else {
    const beltBits = bitsFor(g.belts.length - 1);
    const beltAt = new Map(g.belts.map((b, i) => [b.id, i]));
    w.list<string>(thisTurn, id => {
      const i = beltAt.get(id);
      if (i === undefined) cannot('belt of this turn');
      w.bits(i!, beltBits);
    });
  }
  w.list<string>(g.pendingMineIds, ref);
  const drawn = g.drawnStackIndex;
  w.bits(drawn === undefined ? 0 : drawn === null ? 1 : [0, 1, 2].includes(drawn) ? drawn + 2 : cannot('drawn stack'), 3);
  w.list<GameState['pendingFactoryOps'][number]>(g.pendingFactoryOps, e => { ref(e.pieceId); pid(e.ownerId); });
  w.uint(g.cardsPlayedThisTurn);
  w.list<UnplacedPiece>(g.overstockPieces, unplaced);
  w.uint(g.productionIncreaseBudget);
  w.bool(g.productionIncreaseClaimedThisTurn);
  w.bool(g.gameOver);
  w.bit(g.winner !== null);
  if (g.winner !== null) pid(g.winner);
  w.list<PlayerId>(g.tiedWinners, pid);
  w.pick(g.gameOverReason, END_REASONS as readonly unknown[], 2);
  // Revision 3: the record of a round end taken together (#61).
  const rec = g.roundEnd;
  if (rec === null) cannot('round-end record');
  w.bit(rec !== undefined);
  if (rec) {
    w.list<PlayerId>(rec.done, pid);
    if (rec.base.length !== g.players.length) cannot('round-end record');
    for (const b of rec.base) { w.uint(b.investor); w.uint(b.empire); w.uint(b.chain); }
  }
  // Revision 4: the free Leverage cards (#63). Read back in the key order the engine makes:
  // ..., gameOverReason, freeCards, cardDeal, roundEnd, oreInstead (packCompactLink checks it reads
  // back exactly).
  const free = g.freeCards;
  w.bit(free !== undefined);
  if (free) {
    w.uint(free.round);
    w.list<FreeCard>(free.dealt, d => { pid(d.player); w.bit(d.card !== null); if (d.card !== null) card(d.card); w.uint(d.ore); });
  }
  w.bit(g.cardDeal !== undefined);
  if (g.cardDeal) w.list<PlayerId>(g.cardDeal.overstock, pid);
  // Revision 6: who chose Ore instead of the free card (#68).
  w.bit(g.oreInstead !== undefined);
  if (g.oreInstead) w.list<PlayerId>(g.oreInstead, pid);
}

function writePlayer(w: BitWriter, p: Player, index: number, nullableRef: (id: unknown) => void, card: (c: CardType) => void): void {
  if (p.id !== index) cannot('player id');
  // Unplaced Control Modules: as a set of 1..18 when they are in rising order (always, today).
  const mods = p.controlModules;
  const rising = mods.every((m, i) => isUint(m) && m >= 1 && m <= 31 && (i === 0 || m > mods[i - 1]!));
  w.bit(rising);
  if (rising) {
    for (let m = 1; m <= 31; m++) w.bit(mods.includes(m));
  } else {
    w.list<number>(mods, m => w.bits(m, 5));
  }
  nullableRef(p.meepleOnPieceId);
  w.bit(p.meepleSlotIndex !== null);
  if (p.meepleSlotIndex !== null) w.uint(p.meepleSlotIndex);
  w.uint(p.powerTokens);
  for (const m of MATERIALS) w.uint(p.inventory[m]);
  w.uint(p.beltsRemaining);
  w.uint(p.teleportersRemaining);
  w.list<CardType>(p.hand, card);
  w.bool(p.bonusTesseracts.investor);
  w.bool(p.bonusTesseracts.beltWeaver);
  w.bool(p.bonusTesseracts.factoryEmpire);
  w.uint(p.freeUpgradesRemaining);
  nullableRef(p.freeUpgradePieceId);
  w.uint(p.freeActionCredits);
  w.bool(p.freeClaimUsed);
  w.bool(p.meepleOperatedThisRound);
  w.uint(p.stats.cardsPurchased);
  w.uint(p.stats.cardsPlayed);
  w.uint(p.stats.modulesUpgraded);
}

function writeBuffer(w: BitWriter, b: Buffer | null, slots: number | null): void {
  if (slots === null) {
    if (b !== null) cannot('a buffer this piece does not have');
    return;
  }
  if (b === null || b.slots.length !== slots) cannot('buffer slots');
  for (const m of b!.slots) w.pick(m, [null, ...MATERIALS] as readonly unknown[], 3);
  w.list<PlayerId | null>(b!.teleporters, o => {
    w.bit(o !== null);
    if (o !== null) w.bits(o, PID_BITS);
  }, 2);
}

/** The id the engine gives a belt (rules/flow.ts applyPlaceBelt). */
const beltId = (b: Pick<Belt, 'ownerId' | 'pieceId' | 'fromPoint' | 'toPoint'>): string =>
  `belt-p${b.ownerId}-${b.pieceId}-${b.fromPoint}-${b.toPoint}`;

// --- Reading ------------------------------------------------------------------------------
// The bits come from a link, so every count is capped before anything is built; the result is
// then checked by validateSave like any other save. Throws BadLinkData.

/**
 * The save the compact form holds (unchecked: pass it to validateSave). `roomFormat` is the newest
 * room format this build reads (save.ts ROOM_FORMAT). Throws NewerLinkLayout for a link written in
 * a layout revision or room format newer than this build knows, BadLinkData for anything else.
 */
export function decodeSave(bytes: Uint8Array, roomFormat: number): unknown {
  const r = new BitReader(bytes);
  const revision = r.uint();
  if (revision > LAYOUT_REVISION) throw new NewerLinkLayout(`link layout ${revision}`);
  if (revision < 1) bad('link layout');
  if (revision < OLDEST_READ) throw new OldLinkLayout(`link layout ${revision}`);
  const save = {
    format: SAVE_FORMAT,
    v: 1,
    savedAt: r.num(),
    app: r.str(),
    rules: r.str(),
    room: readRoom(r, roomFormat, revision),
  };
  r.end();
  return save;
}

function readRoom(r: BitReader, roomFormat: number, revision: number): Room {
  const v = r.uint() as Room['v'];
  // A newer room format may be followed by fields this build cannot read: stop before misreading them.
  if (v > roomFormat) throw new NewerLinkLayout(`room format ${v}`);
  const code = r.str();
  const phase = r.pick(ROOM_PHASES, 2);
  const hold = r.bool();
  const hostSeat = r.uint();
  const seats = r.list(8, (): Seat => {
    const index = r.uint();
    const kind = r.pick(SEAT_KINDS, 2);
    const name = r.str();
    const color = r.pick(COLORS, COLOR_BITS);
    const botId = r.bool() ? r.str() : null;
    const connected = r.bool();
    const ready = r.bool();
    const autopilot = r.bool();
    const awaySince = r.bool() ? r.num() : null;
    return { index, kind, name, color, botId, connected, ready, awaySince, autopilot };
  });
  const waiting = r.list(64, () => ({ id: r.str(), name: r.str() }));
  const playerCount = r.uint() as RoomSettings['playerCount'];
  const factoryOpTimeoutMs = r.num();
  const roundEndTimeoutMs = r.num();
  const awayPolicy = r.pick(AWAY, 1);
  const awayGraceMs = r.num();
  const botDelayMs = r.num();
  const botSpeed = r.pick(BOT_SPEEDS, 2);
  const settings = { playerCount, factoryOpTimeoutMs, roundEndTimeoutMs, awayPolicy, awayGraceMs, botDelayMs } as RoomSettings;
  if (botSpeed !== undefined) settings.botSpeed = botSpeed;
  // Revision 7: the time limit for each step, padded to whole bytes with zero bits; none in a
  // revision 5 or 6 link (app 0.2.0).
  if (revision >= 7) {
    const from = r.bitCount;
    if (r.bool()) settings.stepTimeoutMs = r.bool() ? r.uint(7) * 1000 : r.num();
    while ((r.bitCount - from) % 8 !== 0) if (r.bit() !== 0) bad('padding');
  }
  // Revision 8: the look of the board.
  if (revision >= 8) {
    const theme = THEME_CODES[r.bits(THEME_BITS)];
    if (theme !== undefined) settings.theme = themeOf(theme);
  }
  const seq = r.num();
  const diceRng = r.num();
  const recent = r.list(64, () => ({ seat: r.uint(), id: r.str() }));
  const log = r.list(500, (): LogEntry => {
    const s = r.num();
    const seat = r.bool() ? r.uint() : null;
    return { seq: s, seat, text: r.str() };
  });
  const opDeadline = r.bool() ? r.num() : null;
  const roundEndDeadline = r.bool() ? r.num() : null;
  const game = r.bool() ? readGame(r, revision) : null;
  const chat: ChatEntry[] = [];
  const n = r.upTo(64);
  for (let i = 0; i < n; i++) {
    const prev = chat[i - 1];
    const id = prev ? prev.id + 1 + r.uint() : r.uint();
    const seat = r.bool() ? r.uint() : null;
    const name = r.str();
    const text = r.str();
    const at = prev ? prev.at + r.sint() : r.num();
    if (!Number.isSafeInteger(id) || !Number.isFinite(at)) bad('chat');
    chat.push({ id, seat, name, text, at });
  }
  const room: Room = { v, code, phase, hold, hostSeat, seats, waiting, settings, game, seq, diceRng, recent, log, lastEvents: [], opDeadline, roundEndDeadline, chat };
  return room;
}

function readGame(r: BitReader, revision: number): GameState {
  const mines = r.upTo(9);
  const counts = [0, 1, 2].map(() => STACK_TYPES.map(() => r.upTo(200)));
  if (counts.flat().reduce((a, b) => a + b, 0) > 400) bad('too many pieces');
  const u = universe(mines, counts);

  const refIndex = (): number => {
    const i = r.bits(u.refBits);
    if (i >= u.ids.length) bad('no such piece');
    return i;
  };
  const ref = (): string => u.ids[refIndex()]!;
  const nullableRef = (): string | null => {
    const i = r.bits(u.refBits);
    if (i === u.ids.length) return null;
    if (i > u.ids.length) bad('no such piece');
    return u.ids[i]!;
  };
  const unplacedAt = (i: number): UnplacedPiece => ({ id: u.ids[i]!, type: u.types[i]! });
  const unplaced = (): UnplacedPiece => unplacedAt(refIndex());
  const pid = (): PlayerId => r.bits(PID_BITS) as PlayerId;
  const card = (): CardType => r.pick(CARDS, 4);

  const seed = r.num();
  const rng = r.num();
  const playerCount = r.uint() as GameState['playerCount'];
  const players = r.list(MAX_PLAYERS, () => readPlayer(r, nullableRef, card)).map((p, id) => ({ id: id as PlayerId, ...p }));

  const boardLength = r.upTo(400);
  const qMin = r.sint();
  const rMin = r.sint();
  const qBits = r.upTo(16);
  const rBits = r.upTo(16);
  const board: BoardPiece[] = [];
  for (let n = 0; n < boardLength; n++) {
    const i = refIndex();
    const type = u.types[i]!;
    const q = qMin + r.bits(qBits);
    const rr = rMin + r.bits(rBits);
    const rotation = r.bool() ? r.bits(3) : undefined;
    const claims = r.list(12, () => ({ ownerId: pid(), controlModule: r.bits(5) }), 2);
    const [inSlots, outSlots] = BUFFER_SLOTS[type];
    const input = readBuffer(r, inSlots);
    const output = readBuffer(r, outSlots);
    board.push(rotation === undefined
      ? { id: u.ids[i]!, type, coord: { q, r: rr }, claims, input, output }
      : { id: u.ids[i]!, type, coord: { q, r: rr }, rotation, claims, input, output });
  }

  const stacks = [0, 1, 2].map((index): PieceStack => {
    const available = r.bool();
    const own = r.bool();
    const start = u.stackStart[index]!;
    const size = u.stackSize[index]!;
    const ownBits = bitsFor(size - 1);
    const pieces = r.list(400, () => {
      if (!own) return unplaced();
      const k = r.bits(ownBits);
      if (k >= size) bad('no such piece');
      return unplacedAt(start + k);
    });
    return { index: index as PieceStack['index'], available, pieces };
  }) as unknown as GameState['stacks'];
  const unplacedMines = r.list(9, unplaced);
  const mineCount = r.uint();
  const globalTeleporterCount = r.uint();
  const cardDeck = r.list(200, card);
  const cardDiscard = r.list(200, card);
  const turnOrder = r.list(MAX_PLAYERS, pid);
  const activePlayerIndex = r.uint();
  const round = r.uint();
  const phase = r.pick(PHASES, 3);
  const lastRoll = r.bool() ? r.list(9, () => r.uint()) : null;

  const belts = r.list(1000, (): Belt => {
    const ownerId = pid();
    const i = refIndex();
    const pointBits = u.types[i] === 'mine' ? 5 : 4;
    const b = { ownerId, pieceId: u.ids[i]!, fromPoint: r.bits(pointBits), toPoint: r.bits(pointBits) };
    return { id: beltId(b), ...b };
  });
  const mineBeltPlacedThisTurn = r.bool();
  let beltsPlacedThisTurn: string[];
  if (r.bool()) {
    const n = r.upTo(belts.length);
    beltsPlacedThisTurn = belts.slice(belts.length - n).map(b => b.id);
  } else {
    const beltBits = bitsFor(belts.length - 1);
    beltsPlacedThisTurn = r.list(1000, () => {
      const i = r.bits(beltBits);
      if (i >= belts.length) bad('no such belt');
      return belts[i]!.id;
    });
  }
  const pendingMineIds = r.list(9, ref);
  const drawn = r.bits(3);
  if (drawn > 4) bad('drawn stack');
  const pendingFactoryOps = r.list(400, () => ({ pieceId: ref(), ownerId: pid() }));
  const cardsPlayedThisTurn = r.uint();
  const overstockPieces = r.list(400, unplaced);
  const productionIncreaseBudget = r.uint();
  const productionIncreaseClaimedThisTurn = r.bool();
  const gameOver = r.bool();
  const winner = r.bool() ? pid() : null;
  const tiedWinners = r.list(MAX_PLAYERS, pid);
  const gameOverReason = r.pick(END_REASONS, 2);

  // In the key order of createGame (rules/setup.ts): states are compared as JSON text.
  const head = {
    seed, rng, playerCount, players, board, stacks, unplacedMines, mineCount, globalTeleporterCount, cardDeck, cardDiscard,
    turnOrder, activePlayerIndex, round, phase, lastRoll, belts, mineBeltPlacedThisTurn, beltsPlacedThisTurn, pendingMineIds,
  };
  // Revision 3: the record of a round end taken together (#61), the game's last field.
  let roundEnd: RoundEndTogether | undefined;
  if (r.bool()) {
    const done = r.list(MAX_PLAYERS, pid);
    const base = players.map(() => ({ investor: r.uint(), empire: r.uint(), chain: r.uint() }));
    roundEnd = { done, base };
  }
  // Revision 5: the free Leverage cards (#63).
  let freeCards: FreeCardDeal | undefined;
  let cardDeal: { overstock: PlayerId[] } | undefined;
  if (r.bool()) {
    const round = r.uint();
    const dealt = r.list(MAX_PLAYERS, (): FreeCard => { const player = pid(); const c = r.bool() ? card() : null; return { player, card: c, ore: r.uint() }; });
    freeCards = { round, dealt };
  }
  if (r.bool()) cardDeal = { overstock: r.list(MAX_PLAYERS, pid) };
  // Revision 6: who chose Ore instead of the free card (#68); none in a revision 5 link.
  const oreInstead = revision >= 6 && r.bool() ? r.list(MAX_PLAYERS, pid) : undefined;
  const tail = {
    pendingFactoryOps, cardsPlayedThisTurn, overstockPieces, productionIncreaseBudget, productionIncreaseClaimedThisTurn,
    gameOver, winner, tiedWinners, gameOverReason, ...(freeCards ? { freeCards } : {}), ...(cardDeal ? { cardDeal } : {}),
    ...(roundEnd ? { roundEnd } : {}), ...(oreInstead ? { oreInstead } : {}),
  };
  return drawn === 0 ? { ...head, ...tail } : { ...head, drawnStackIndex: drawn === 1 ? null : (drawn - 2) as 0 | 1 | 2, ...tail };
}

function readPlayer(r: BitReader, nullableRef: () => string | null, card: () => CardType): Omit<Player, 'id'> {
  let controlModules: number[];
  if (r.bool()) {
    controlModules = [];
    for (let m = 1; m <= 31; m++) if (r.bool()) controlModules.push(m);
  } else {
    controlModules = r.list(31, () => r.bits(5));
  }
  const meepleOnPieceId = nullableRef();
  const meepleSlotIndex = r.bool() ? r.uint() : null;
  const powerTokens = r.uint();
  const [ore, plate, sphere, tesseract] = MATERIALS.map(() => r.uint()) as [number, number, number, number];
  const beltsRemaining = r.uint();
  const teleportersRemaining = r.uint();
  const hand = r.list(200, card);
  const bonusTesseracts = { investor: r.bool(), beltWeaver: r.bool(), factoryEmpire: r.bool() };
  const freeUpgradesRemaining = r.uint();
  const freeUpgradePieceId = nullableRef();
  const freeActionCredits = r.uint();
  const freeClaimUsed = r.bool();
  const meepleOperatedThisRound = r.bool();
  const stats = { cardsPurchased: r.uint(), cardsPlayed: r.uint(), modulesUpgraded: r.uint() };
  return {
    controlModules, meepleOnPieceId, meepleSlotIndex, powerTokens, inventory: { ore, plate, sphere, tesseract },
    beltsRemaining, teleportersRemaining, hand, bonusTesseracts, freeUpgradesRemaining, freeUpgradePieceId,
    freeActionCredits, freeClaimUsed, meepleOperatedThisRound, stats,
  };
}

function readBuffer(r: BitReader, slots: number | null): Buffer | null {
  if (slots === null) return null;
  const s: Array<Material | null> = [];
  for (let i = 0; i < slots; i++) s.push(r.pick([null, ...MATERIALS] as const, 3));
  const teleporters = r.list(8, () => (r.bool() ? r.bits(PID_BITS) as PlayerId : null), 2);
  return { slots: s, teleporters };
}
