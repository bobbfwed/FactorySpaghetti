// The record of Leverage cards played: which card went onto the discard pile, who played it, and
// how it was used, in the rulebook's words. The host adds an entry for every accepted move that
// puts a card on the discard pile (PLAY_CARD, and buying a card that is played as soon as it is
// drawn) and adds to that entry the later moves that carry the card out (the claims and upgrades
// of Production Increase, the pieces of Overstock Supplies). It lives in the room (room.cardPlays),
// so every player, visitor, device save and save file has it; save links leave it out (save.ts).
//
// Only public information goes into it: what every player saw happen at the table. A card still
// in a hand is never named, and nothing is said about the order or contents of a stack.

import type { Action } from '../engine/actions';
import type { GameState, PlayerId } from '../engine/state';
import type { CardType, Material } from '../engine/config';
import {
  CARD_COUNTS, INVENTORY_CAP, LEVERAGE_HAND, PLAY_ON_DRAW_CARDS, POWER_TOKEN_CAP, cardCost,
} from '../engine/config';
import { nextCardDrawn } from '../engine/rules/cards';
import { payMaterials } from '../engine/rules/flow';
import { buildingOwner, lossIfModuleLeaves } from '../engine/rules/ownership';
import { BUILDING_NAME, MATERIAL_NAME, STACK_ORDINAL, pieceName, teleporterSpot } from './describe';
import { mineDropText, waitingMineLabel } from './mineDrop';
import { whereWords } from './where';

/** One Leverage card that went onto the discard pile. */
export interface CardPlay {
  /** The move (room.seq) that played it. */
  seq: number;
  /** The seat that played it. */
  seat: number | null;
  card: CardType;
  /** How it was used: short, complete sentences in the rulebook's words (at most CARD_HOW_MAX characters). */
  how: string;
  /** Discarded from a hand over the limit (#62), not played: absent for a card played. */
  discarded?: true;
}

/** The room keeps this many card plays (the newest). */
export const CARD_PLAYS_CAP = 20;
/** The longest `how` text, in characters (code points, counted with Array.from). */
export const CARD_HOW_MAX = 300;

const MATS: readonly Material[] = ['ore', 'plate', 'sphere', 'tesseract'];
const KNOWN_CARDS = new Set<string>(Object.keys(CARD_COUNTS));
/**
 * Plain text: no control characters (C0, DEL, C1), line or paragraph separators or direction
 * controls. Never in a text the host wrote, so an entry holding one did not come from the game.
 */
function plainText(text: string): boolean {
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f) || (c >= 0x2028 && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)) return false;
  }
  return true;
}

const cnt = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const article = (name: string): string => (/^[AEIOU]/i.test(name) ? `an ${name}` : `a ${name}`);
const length = (text: string): number => Array.from(text).length;

/** "2 Plates", "1 Sphere", "3 Ore". */
function matCount(m: Material, n: number): string {
  return m === 'ore' ? `${n} Ore` : cnt(n, MATERIAL_NAME[m], `${MATERIAL_NAME[m]}s`);
}

/** "a, b and c". */
function listWords(items: readonly string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]!}`;
}

/** A text cut to CARD_HOW_MAX characters (code points), ending in "…" when cut. */
export function clipHow(text: string): string {
  const chars = Array.from(text);
  return chars.length > CARD_HOW_MAX ? `${chars.slice(0, CARD_HOW_MAX - 1).join('').trimEnd()}…` : text;
}

function activeOf(s: GameState): PlayerId | null {
  return s.turnOrder[s.activePlayerIndex] ?? null;
}

/** Board pieces on `after` that were not on `before`. */
function newPieces(before: GameState, after: GameState): GameState['board'] {
  const known = new Set(before.board.map(p => p.id));
  return after.board.filter(p => !known.has(p.id));
}

/** A sentence when a move dropped a Mine (a stack ran out), else ''. */
function mineDropped(before: GameState, after: GameState): string {
  const text = mineDropText(before, after);
  return text === null ? '' : ` ${text}`;
}

/**
 * The card a move puts on the discard pile, or null: the card of PLAY_CARD, or the card a purchase
 * draws when it is one that is played as soon as it is drawn. A card bought into a hand is never
 * named (it is secret).
 */
export function discardedCard(before: GameState, action: Action): CardType | null {
  if (action.type === 'PLAY_CARD') return action.cardType;
  if (action.type === 'BUY_CARD') {
    const card = nextCardDrawn(before);
    return card && PLAY_ON_DRAW_CARDS.has(card) ? card : null;
  }
  return null;
}

/**
 * How a card was used, in short complete sentences without a subject (the panel says who played
 * it; the log line puts it after "<name> played <card>:"). `before` and `after` are the states
 * around the move; `names` gives a seat's name. Null when the move puts no card on the discard pile.
 * `brief`: buildings by their kind alone, without where they are (for a log line that must be short).
 */
export function cardHow(before: GameState, action: Action, after: GameState, names: (seat: number) => string, brief = false): string | null {
  const card = discardedCard(before, action);
  if (!card) return null;
  const me = activeOf(before);
  if (me === null) return null;
  const b = before.players[me];
  const a = after.players[me];
  if (!a || !b) return null;
  const p = action.type === 'PLAY_CARD' ? action : null;
  // The player by name, never "they": several players come up in one text.
  const who = names(me);
  const named = (id: string | undefined): string => {
    const piece = brief ? before.board.find(x => x.id === id) : undefined;
    return piece && piece.type !== 'mine' ? `the ${BUILDING_NAME[piece.type]}` : pieceName(before, id);
  };

  switch (card) {
    case 'scoutingDrone': {
      const placed = newPieces(before, after).find(x => x.type !== 'mine') ?? newPieces(before, after)[0];
      if (!placed || !p || p.stackIndex === undefined) return 'Took a board piece from a stack and placed it.';
      return `Took ${article(BUILDING_NAME[placed.type])} from the ${STACK_ORDINAL[p.stackIndex]} stack and placed it ${whereWords(before, placed.coord)}.${mineDropped(before, after)}`;
    }
    case 'shortSale': {
      const claims = after.board.find(x => x.id === p?.pieceId)?.claims ?? [];
      const added = claims[claims.length - 1];
      return added && added.ownerId === me
        ? `Claimed ${named(p?.pieceId)} for free with Control Module ${added.controlModule}.`
        : `Claimed ${named(p?.pieceId)} for free.`;
    }
    case 'embezzlement': {
      const got = a.inventory.sphere - b.inventory.sphere;
      return got > 0 ? `Took ${matCount('sphere', got)} from the bank.` : `Took no Sphere: ${who} already held the limit of ${INVENTORY_CAP}.`;
    }
    case 'sinkHole': {
      const piece = before.board.find(x => x.id === p?.pieceId);
      if (!piece) return 'Removed a board piece.';
      const parts = [`Removed ${named(piece.id)} from the board.`];
      const belts = before.belts.filter(x => x.pieceId === piece.id);
      if (belts.length > 0) {
        const byOwner = new Map<number, number>();
        for (const x of belts) byOwner.set(x.ownerId, (byOwner.get(x.ownerId) ?? 0) + 1);
        const whose = [...byOwner].map(([o, n]) => (belts.length === 1 ? `${names(o)}'s` : `${n} of ${names(o)}'s`));
        parts.push(belts.length === 1
          ? `The belt on it went back to the bank (${whose[0]!}).`
          : `The ${belts.length} belts on it went back to the bank (${listWords(whose)}).`);
      }
      const held = [...(piece.input?.slots ?? []), ...(piece.output?.slots ?? [])].filter(x => x !== null).length;
      if (held > 0) parts.push(`${held === 1 ? 'The material' : `The ${held} materials`} on it went back to the bank.`);
      return parts.join(' ');
    }
    case 'overstockSupplies': {
      const n = after.overstockPieces.length - before.overstockPieces.length; // others may wait already (#71)
      const drew = n === 0 ? 'No board pieces were left to draw.' : `Drew ${cnt(n, 'board piece', 'board pieces')} from the stacks to place.`;
      return `${drew}${mineDropped(before, after)}`;
    }
    case 'netSurplusSellOff': {
      const from = before.turnOrder.filter(id => id !== me).flatMap((id) => {
        const lost = (before.players[id]?.powerTokens ?? 0) - (after.players[id]?.powerTokens ?? 0);
        return lost > 0 ? [{ id, lost }] : [];
      });
      if (from.length === 0) {
        return b.powerTokens >= POWER_TOKEN_CAP
          ? `Took no Power Tokens: ${who} already held the limit of ${POWER_TOKEN_CAP}.`
          : 'Took no Power Tokens: the other players had none.';
      }
      const words = from.map((x, i) => (i === 0 ? `${cnt(x.lost, 'Power Token', 'Power Tokens')} from ${names(x.id)}` : `${x.lost} from ${names(x.id)}`));
      const cap = a.powerTokens >= POWER_TOKEN_CAP ? ` ${who} now holds the limit of ${POWER_TOKEN_CAP}.` : '';
      return `Took ${listWords(words)}.${cap}`;
    }
    case 'changingPriorities': {
      if (!p || p.toPieceId === undefined || p.controlModule === undefined) return 'Moved a Control Module to another building.';
      const from = before.board.find(x => x.id === p.pieceId);
      const loss = from ? lossIfModuleLeaves(from, me) : { materials: 0, teleporters: 0 };
      const parts = [
        ...(loss.materials > 0 ? [`${cnt(loss.materials, 'material', 'materials')} went to the bank`] : []),
        ...(loss.teleporters > 0 ? [`${who}'s ${loss.teleporters === 1 ? 'teleporter' : `${loss.teleporters} teleporters`} on it went back to ${who}`] : []),
      ];
      const lost = parts.length > 0 ? ` The building it left has no owner now: ${parts.join(' and ')}.` : '';
      return `Moved Control Module ${p.controlModule} from ${named(p.pieceId)} to ${named(p.toPieceId)}.${lost}`;
    }
    case 'productionIncrease':
      return `Got ${cnt(after.productionIncreaseBudget, 'upgrade', 'upgrades')} to spend this turn on claims and upgrades (at most one claim).`;
    case 'mineInspection': {
      const paid = payMaterials(b.inventory, cardCost(before.mineCount));
      const got = a.inventory.plate - (paid?.plate ?? b.inventory.plate);
      const due = before.mineCount;
      if (got <= 0) return `Took no Plates: ${who} already held the limit of ${INVENTORY_CAP}.`;
      return got >= due
        ? `Took ${matCount('plate', got)} from the bank, 1 for each Mine in play.`
        : `Took ${got} of ${matCount('plate', due)} from the bank (1 for each Mine in play); the rest did not fit under the limit of ${INVENTORY_CAP}.`;
    }
    case 'personalJetPack': {
      const got = MATS.flatMap(m => (a.inventory[m] > b.inventory[m] ? [matCount(m, a.inventory[m] - b.inventory[m])] : []));
      const left = after.board.reduce((n, x) => (x.type !== 'mine' && x.type !== 'blank' && x.type !== 'powerPlant' && x.claims.some(c => c.ownerId === me)
        ? n + (x.output?.slots.filter(s => s !== null).length ?? 0) : n), 0);
      const stayed = left > 0 ? ` ${left === 1 ? '1 material stayed' : `${left} materials stayed`} in the output buffers: no room under the limit of ${INVENTORY_CAP}.` : '';
      return got.length === 0
        ? `Collected nothing: the output buffers of ${who}'s factories were empty.${stayed}`
        : `Collected ${listWords(got)} from the output buffers of ${who}'s factories.${stayed}`;
    }
    case 'assetForfeiture': {
      const byOwner = new Map<number | null, number>();
      let total = 0;
      for (const x of before.board) {
        const n = x.output?.slots.filter(s => s === 'plate').length ?? 0;
        if (n === 0) continue;
        total += n;
        const o = buildingOwner(x);
        byOwner.set(o, (byOwner.get(o) ?? 0) + n);
      }
      if (total === 0) return 'There were no Plates in any output buffer, so nothing was taken.';
      const place = (o: number | null): string => (o === null ? 'unclaimed buildings' : o === me ? `${who}'s own buildings` : `${names(o)}'s buildings`);
      const groups = [...byOwner];
      const kept = a.inventory.plate - b.inventory.plate;
      const rest = total - kept;
      const tail = rest > 0 ? ` Kept ${kept}; the other ${rest} went to the bank (the limit is ${INVENTORY_CAP}).` : '';
      if (total === 1) return `Took the only Plate in the output buffers, from ${place(groups[0]![0])}.${kept === 0 ? ` It went to the bank (the limit is ${INVENTORY_CAP}).` : ''}`;
      if (groups.length === 1) return `Took all ${total} Plates from the output buffers, all from ${place(groups[0]![0])}.${tail}`;
      return `Took all ${total} Plates from the output buffers: ${listWords(groups.map(([o, n]) => `${n} from ${place(o)}`))}.${tail}`;
    }
    case 'rdTaxWriteOff':
      return p?.pieceId !== undefined && p.bufferType !== undefined
        ? `Placed a free teleporter on ${teleporterSpot(before, p.pieceId, p.bufferType, p.inputIndex)} of ${named(p.pieceId)}.`
        : 'Placed a free teleporter.';
    case 'solarFlare': {
      const gains = before.turnOrder.map(id => ({ id, got: (after.players[id]?.powerTokens ?? 0) - (before.players[id]?.powerTokens ?? 0) }));
      if (gains.every(g => g.got === 2)) return 'Every player got 2 Power Tokens.';
      return `Every player got 2 Power Tokens, up to the limit of ${POWER_TOKEN_CAP}: ${gains.map(g => `${names(g.id)} ${g.got}`).join(', ')}.`;
    }
  }
}

/**
 * A later move that carries out a card played before, as a sentence to add to that card's entry:
 * a claim or upgrade paid by Production Increase, or the placement of an Overstock Supplies piece
 * (or of the dropped Mine that goes before it).
 * Read from the engine's own bookkeeping before and after the move. Null for any other move.
 * `brief`: the same, with buildings named by their kind alone (for an entry that would get too long).
 */
export function followUp(before: GameState, action: Action, after: GameState, brief = false): { card: CardType; text: string } | null {
  if (action.type === 'CLAIM_BUILDING' || action.type === 'UPGRADE_BUILDING') {
    const spent = before.productionIncreaseBudget - after.productionIncreaseBudget;
    if (spent <= 0) return null;
    const upgrades = cnt(spent, 'upgrade', 'upgrades');
    const piece = before.board.find(x => x.id === action.pieceId);
    const named = brief && piece && piece.type !== 'mine' ? `the ${BUILDING_NAME[piece.type]}` : pieceName(before, action.pieceId);
    return action.type === 'CLAIM_BUILDING'
      ? { card: 'productionIncrease', text: `Then claimed ${named} with Control Module ${action.controlModule} (${upgrades}).` }
      : { card: 'productionIncrease', text: `Then upgraded Control Module ${action.oldModule} to ${action.newModule} on ${named} (${upgrades}).` };
  }
  if (action.type === 'PLACE_OVERSTOCK_PIECE') {
    const piece = before.overstockPieces[0];
    if (!piece) return null;
    const where = brief ? '' : ` ${whereWords(before, action.coord)}`;
    return { card: 'overstockSupplies', text: `Then placed ${article(BUILDING_NAME[piece.type])}${where}.${mineDropped(before, after)}` };
  }
  // The dropped Mine that goes before the pieces from under it (#70).
  if (action.type === 'PLACE_MINE' && before.overstockPieces.length > 0) {
    return { card: 'overstockSupplies', text: `Then placed ${waitingMineLabel(before)}${brief ? '' : ` ${whereWords(before, action.coord)}`}.` };
  }
  return null;
}

/**
 * The record after an accepted move: a new entry when the move put a card on the discard pile, the
 * follow-up added to the newest entry of that card and seat, or `plays` itself when nothing
 * changed. Keeps the newest CARD_PLAYS_CAP entries.
 */
export function nextCardPlays(
  plays0: CardPlay[] | undefined, before: GameState, action: Action, after: GameState,
  seq: number, seat: number, names: (seat: number) => string,
): CardPlay[] | undefined {
  // The free cards of a round end (#63) that were played as soon as they were drawn, as bought ones.
  const plays = freeCardPlays(plays0, before, after, seq, names);
  // A card discarded from a hand over the limit (#62): face up on the pile, so it is recorded too,
  // marked as discarded (never as played).
  if (action.type === 'DISCARD_CARD') {
    const by = action.by ?? seat;
    const held = before.players[by]?.hand.length ?? 0;
    const how = `Discarded, not played: ${names(by)} held ${held} Leverage cards and may keep ${LEVERAGE_HAND.limit}.`;
    const next = [...(plays ?? []), { seq, seat: by, card: action.cardType, how: clipHow(how), discarded: true as const }];
    return next.length > CARD_PLAYS_CAP ? next.slice(next.length - CARD_PLAYS_CAP) : next;
  }
  let how: string | null;
  try { how = cardHow(before, action, after, names); } catch { how = null; }
  const card = discardedCard(before, action);
  if (card && how !== null) {
    const next = [...(plays ?? []), { seq, seat, card, how: clipHow(how) }];
    return next.length > CARD_PLAYS_CAP ? next.slice(next.length - CARD_PLAYS_CAP) : next;
  }
  let more: ReturnType<typeof followUp>;
  try { more = followUp(before, action, after); } catch { more = null; }
  if (!more || !plays || plays.length === 0) return plays;
  for (let i = plays.length - 1; i >= 0; i--) {
    const e = plays[i]!;
    if (e.card !== more.card || e.seat !== seat || e.discarded) continue;
    // A text already cut short stays as it is: the follow-up would not be seen.
    if (e.how.endsWith('…')) return plays;
    // Too long with where the building is: the building by its kind alone, then cut if still too long.
    let text = `${e.how} ${more.text}`;
    if (length(text) > CARD_HOW_MAX) {
      let brief: ReturnType<typeof followUp>;
      try { brief = followUp(before, action, after, true); } catch { brief = null; }
      if (brief) text = `${e.how} ${brief.text}`;
    }
    const out = [...plays];
    out[i] = { ...e, how: clipHow(text) };
    return out;
  }
  return plays;
}

/**
 * The words after "<name> " in the log for a move that puts a card on the discard pile: "played
 * Sink Hole: removed the …" (or for a purchase, "bought Solar Flare, which is played at once: …").
 * Kept within `room` characters when it can be: the first sentence only, when all of them are too long.
 */
export function playedWords(lead: string, how: string, room: number): string {
  const body = how.replace(/\.$/, '');
  const line = (text: string): string => `${lead}: ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
  const full = line(body);
  if (length(full) <= room) return full;
  const first = /^.*?\.(?=\s|$)/.exec(how)?.[0]?.replace(/\.$/, '');
  return first && first !== body ? line(first) : full;
}

/** `plays` with an entry for each free card of a hand-out in this move (#63) played as soon as drawn. */
function freeCardPlays(plays: CardPlay[] | undefined, before: GameState, after: GameState, seq: number, names: (seat: number) => string): CardPlay[] | undefined {
  const deal = after.freeCards;
  if (!deal || deal.round === before.freeCards?.round) return plays;
  const HOW: Partial<Record<CardType, string>> = {
    solarFlare: 'A free card at the end of the round: every player received 2 Power Tokens (up to the limit).',
    mineInspection: 'A free card at the end of the round: took 1 Plate from the bank for each Mine in play (up to the limit).',
    overstockSupplies: 'A free card at the end of the round: drew 3 board pieces to place before the next round.',
  };
  const added = deal.dealt.flatMap(d => (d.card !== null && PLAY_ON_DRAW_CARDS.has(d.card)
    ? [{ seq, seat: d.player, card: d.card, how: clipHow(`${HOW[d.card] ?? 'A free card at the end of the round.'} (${names(d.player)})`) }]
    : []));
  if (added.length === 0) return plays;
  const next = [...(plays ?? []), ...added];
  return next.length > CARD_PLAYS_CAP ? next.slice(next.length - CARD_PLAYS_CAP) : next;
}

/**
 * A record from outside (a save, a room the host sent), made safe: entries of the wrong shape, of an
 * unknown card, of a seat outside the game or with a text that is too long or not plain text are
 * dropped, never the room; at most the newest CARD_PLAYS_CAP are kept. Not an array: no record.
 */
export function normalizeCardPlays(x: unknown, playerCount: number): CardPlay[] | undefined {
  if (x === undefined) return undefined;
  if (!Array.isArray(x)) return [];
  const out: CardPlay[] = [];
  for (const e of x.slice(-4 * CARD_PLAYS_CAP)) {
    if (!e || typeof e !== 'object') continue;
    const { seq, seat, card, how, discarded } = e as Record<string, unknown>;
    if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0) continue;
    if (seat !== null && !(typeof seat === 'number' && Number.isInteger(seat) && seat >= 0 && seat < playerCount)) continue;
    if (typeof card !== 'string' || !KNOWN_CARDS.has(card)) continue;
    if (typeof how !== 'string' || length(how) > CARD_HOW_MAX || !plainText(how)) continue;
    if (discarded !== undefined && discarded !== true) continue;
    out.push({ seq, seat: seat as number | null, card: card as CardType, how, ...(discarded === true ? { discarded: true as const } : {}) });
  }
  return out.slice(-CARD_PLAYS_CAP);
}

/** The card play of move `seq`, or null. */
export function playAt(plays: readonly CardPlay[] | undefined, seq: number): CardPlay | null {
  return plays?.find(e => e.seq === seq) ?? null;
}
