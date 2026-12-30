// The 4-player save link must stay under 6,000 characters (CLAUDE.md). Two kinds of evidence:
//
// 1. Heavy late games made by legal play (heavyGame.ts): a nearly full board, then 30, 40 and 60
//    belts per player, all Teleporters, hands of Leverage cards and full buffers. In the old link
//    form (v1, deflated JSON) these took 5,523, 6,077 and 7,134 characters.
//
// 2. An upper bound: the heaviest 4-player game the rules and the board allow, built directly (it
//    passes every check a save gets). Every count is at its limit or beyond it:
//    - all 105 pieces on the board (3 Mines and the 102 pieces of the three stacks), laid out in a
//      straight diagonal line, the widest a board of 105 pieces can be (the link spends bits per
//      coordinate by the width of the board);
//    - belts on every belt point of every piece: one belt per point and two points per belt, so
//      half the belt points of each piece (PIECE_TEMPLATES), 475 belts. Belts in the bank are
//      unlimited (RULES_CHANGES.md #54), so the board's points are the only limit;
//    - every one of those belts counted as laid this turn (beyond legal play: only the active
//      player's belts can be, and only as many as they could pay for), once in the cheap form legal
//      play always has (the last belts, in order: just a count) and once listed one by one;
//    - every building claimed with 3 Control Modules (beyond legal play: a player has 18
//      modules, so 72 claims in all, not 159), while every player still holds all 18 modules,
//      in an order that costs the most to write;
//    - all 16 Teleporters placed, each on the last input of a building of its player;
//    - every buffer slot full; all 62 Leverage cards in the players' hands;
//    - every building waiting for its owner's decision to operate (beyond legal play: only
//      factories whose module matches the roll);
//    - names at the 20-character limit, in characters that take 3 bytes each; three bot seats
//      with a long bot id; the largest counters (move counter, round, belts in hand, dice and
//      card generators at their highest values).
// So the real heaviest game is lighter than this state; the test asserts the bound's link fits.

import { describe, it, expect } from 'vitest';

import { PIECE_TEMPLATES } from '../../engine/config';
import type { BoardPiece, GameState, PlayerId } from '../../engine/state';
import { CHAT_CAP, CHAT_TEXT_MAX, NAME_MAX, defaultSettings, type ChatEntry, type Room } from '../room';
import { LINK_CHAT_CHARS, LINK_CHAT_MAX, linkChat, packLink, packLinkV1, toSave, unpackLink, validateSave, type SaveEnvelope } from '../save';
import { chatLength } from '../chat';
import { playingRoom } from './helpers';
import { beltsOf, buffered, heavyGame, heaviestGame, maxBelts, teleportersOf } from './heavyGame';

const LIMIT = 6000;
const META = { savedAt: 1_700_000_000_000, app: '0.2.0+abcdef0' };
const NAMES = ['Alexandria Montague', 'Bartholomew Kingsle', 'Christabel Fairweat', 'Dominic Ashcroft-Ve'].map(n => n.padEnd(NAME_MAX, 'x').slice(0, NAME_MAX));

function linkSave(game: GameState, room: Partial<Room> = {}, names = NAMES, meta = META): SaveEnvelope {
  const base = playingRoom(game, names.map(name => ({ kind: 'human' as const, name })), 0);
  return toSave({ ...base, seq: 2400, ...room }, meta, { forLink: true });
}

describe('heavy 4-player late games from legal play', () => {
  // The lengths move by a character or two when the rules fingerprint in the save changes
  // (RULES_REVISION 5: 5523, 6077, 7134 before), and grew by 5 to 7 with the empty chat of app 0.1.10
  // (5522, 6075, 7133 before), and moved again with the larger piece pool of 5- and 6-player games
  // in the fingerprint (5527, 6082, 7139 before). With the hand of at most 5 Leverage cards (#62;
  // one card fewer each, the limit in the rules fingerprint) and the free Leverage card at every
  // round end (#63; different games, the last hand-out in the state): 5526, 6079, 7138 before.
  // RULES_REVISION 6 and a fingerprint over every rule tunable of the config: 5567, 6130, 7262 before.
  // The stacks of #67 (34 a stack with 4 players, a different game) and 3 Tesseracts to win with 5 or 6
  // players (in the fingerprint): 5565, 6129, 7261 before. Ore instead of the free Leverage card (#68;
  // a different game, the choice in the fingerprint, RULES_REVISION 7): 5647, 6222, 7314 before.
  // The time limit for each step (app 0.2.1, one more setting in the room): 5626, 6135, 7315 before.
  // RULES_REVISION 8 (#70; only the fingerprint differs): 5637, 6147, 7325 before.
  // The look of the board (app 0.2.5, one more setting in the room, Orbital Survey in a new one): 5635, 6146, 7325 before.
  // Regolith Colony in a new room (app 0.2.5; only those letters differ): 5649, 6159, 7338 before.
  // RULES_REVISION 9 (#73: Mine 3 waits for stack 2, a different game): 5647, 6158, 7337 before.
  // One amount of upgrades at the round end (#74; a different game, the switch in the fingerprint; with
  // the switch off these are within one character): 5670, 6246, 7359 before.
  for (const [beltsEach, v1Length] of [[30, 5607], [40, 6165], [60, 7291]] as const) {
    it(`${beltsEach} belts per player: the link is far under ${LIMIT} characters, and it round-trips`, async () => {
      const s = heavyGame(beltsEach);
      // The room's timers as they were when these lengths were measured (8 s and 20 s then).
      const save = linkSave(s, { settings: { ...defaultSettings(), playerCount: 4, factoryOpTimeoutMs: 8_000, roundEndTimeoutMs: 20_000 } });
      const v1 = await packLinkV1(save);
      const link = await packLink(save);
      // eslint-disable-next-line no-console
      console.log(`heavy game, ${beltsEach} belts per player: v1 link ${v1.length}, v2 link ${link.length} characters; board ${s.board.length} pieces, ${s.belts.length} belts, Teleporters ${s.players.map((_, p) => teleportersOf(s, p as PlayerId)).join('/')}, hands ${s.players.map(p => p.hand.length).join('/')}, ${buffered(s)} materials in buffers`);
      // It is the heavy case it claims to be, the same state the old test measured.
      expect(s.board.length).toBeGreaterThanOrEqual(60);
      expect(s.players.map((_, p) => beltsOf(s, p as PlayerId))).toEqual([beltsEach, beltsEach, beltsEach, beltsEach]);
      expect(s.players.map((_, p) => teleportersOf(s, p as PlayerId))).toEqual([4, 4, 4, 4]);
      expect(v1.length).toBe(v1Length);
      // A real game state: it passes every check a save gets, and the link round-trips exactly.
      expect(validateSave(save).room.game).toEqual(s);
      expect(link.startsWith('v2.')).toBe(true);
      expect(JSON.stringify(await unpackLink(link))).toBe(JSON.stringify(save));
      expect(link.length).toBeLessThan(LIMIT / 3);
    }, 120_000);
  }
});

// --- The upper bound ------------------------------------------------------------------

describe('the heaviest 4-player game', () => {
  it(`makes a save link under ${LIMIT} characters, with a wide margin, and it round-trips`, async () => {
    const s = heaviestGame();
    // Every count at its limit.
    expect(s.board.length).toBe(105);
    expect(s.board.filter(p => p.type === 'mine').length).toBe(3);
    expect(s.belts.length).toBe(maxBelts());
    expect(s.belts.length).toBe(475);
    expect(Object.keys(PIECE_TEMPLATES).length).toBe(6);
    expect(s.players.map((_, p) => teleportersOf(s, p as PlayerId))).toEqual([4, 4, 4, 4]);
    expect(s.players.reduce((n, p) => n + p.hand.length, 0)).toBe(62);
    const span = (f: (p: BoardPiece) => number): number => Math.max(...s.board.map(f)) - Math.min(...s.board.map(f));
    expect(span(p => p.coord.q)).toBe(107);
    expect(span(p => p.coord.r)).toBe(107);

    // Names at the limit in 3-byte characters; three bot seats with a long bot id; big counters.
    const names = ['工場スパゲッティ', 'ベルトとテレポーター', '鉱山の工場長', 'テッセラクト製造'].map(n => n.padEnd(NAME_MAX, '場').slice(0, NAME_MAX));
    expect(names.every(n => n.length === NAME_MAX && new TextEncoder().encode(n).length === 3 * NAME_MAX)).toBe(true);
    const base = playingRoom(s, names.map((name, i) => ({ kind: i === 0 ? 'human' as const : 'bot' as const, name })), 0);
    const room: Room = {
      ...base,
      code: 'WWWWW',
      seats: base.seats.map(seat => (seat.kind === 'bot' ? { ...seat, botId: 'a-bot-id-of-thirty-two-letters--' } : seat)),
      seq: 10_000_000,
      diceRng: 0xffffffff,
    };
    const save = toSave(room, { savedAt: 4_102_444_800_000, app: '0.99.99+0123456789ab' }, { forLink: true });

    // A state every check of a save accepts, unchanged by loading.
    expect(validateSave(save)).toEqual(save);
    const link = await packLink(save);
    const v1 = await packLinkV1(save);
    // eslint-disable-next-line no-console
    console.log(`heaviest 4-player game: v2 link ${link.length} characters (limit ${LIMIT}, margin ${LIMIT - link.length}); the old v1 link would be ${v1.length}`);
    expect(link.startsWith('v2.')).toBe(true);
    expect(JSON.stringify(await unpackLink(link))).toBe(JSON.stringify(save));
    expect(link.length).toBeLessThan(LIMIT / 2);

    // The same game with the belts laid this turn in the costly form: in legal play they are always
    // the last belts laid, in order, and the link writes just their number; here all 475 are listed
    // one by one (reversed, so they are not the last ones in order), each by its place among the belts.
    const g = save.room.game!;
    const listed = { ...save, room: { ...save.room, game: { ...g, beltsPlacedThisTurn: [...g.beltsPlacedThisTurn].reverse() } } };
    expect(validateSave(listed)).toEqual(listed);
    const costly = await packLink(listed);
    // eslint-disable-next-line no-console
    console.log(`heaviest 4-player game, belts of this turn listed one by one: v2 link ${costly.length} characters (margin ${LIMIT - costly.length})`);
    expect(costly.startsWith('v2.')).toBe(true);
    expect(JSON.stringify(await unpackLink(costly))).toBe(JSON.stringify(listed));
    expect(costly.length).toBeGreaterThan(link.length + 500);

    // The same game in a round end taken together (RULES_CHANGES.md #61), with its record at its
    // largest: the first player finished, every base measure large; both finished players took Ore
    // instead of the free Leverage card (#68).
    const order = g.turnOrder;
    const roundEndGame = {
      ...g, phase: 'roundEnd' as const, activePlayerIndex: 1, beltsPlacedThisTurn: [], mineBeltPlacedThisTurn: false,
      roundEnd: { done: [order[0]!, order[3]!], base: g.players.map(() => ({ investor: 18, empire: 40, chain: 475 })) },
      oreInstead: [order[0]!, order[3]!],
    };
    const withRecord = { ...save, room: { ...save.room, game: roundEndGame } };
    expect(validateSave(withRecord)).toEqual(withRecord);
    const recordLink = await packLink(withRecord);
    // eslint-disable-next-line no-console
    console.log(`heaviest 4-player game in a round end taken together: v2 link ${recordLink.length} characters (margin ${LIMIT - recordLink.length})`);
    expect(recordLink.startsWith('v2.')).toBe(true);
    expect(JSON.stringify(await unpackLink(recordLink))).toBe(JSON.stringify(withRecord));
    // About half the limit; the last characters move with the rules fingerprint (3001 with RULES_REVISION 8).
    expect(recordLink.length).toBeLessThan(LIMIT / 2 + 20);
    expect(costly.length).toBeLessThan(LIMIT);
  }, 60_000);
});

// --- The heaviest 6-player game (RULES_CHANGES.md #64) ----------------------------------------
// The same upper bound for the largest game: all 123 pieces on the board in one line, belts on every
// belt point (575), every building claimed three times, all 24 Teleporters, every card in a hand,
// six names at the limit in 3-byte characters. The same 6,000-character limit.

describe('the heaviest 6-player game', () => {
  it(`makes a save link under ${LIMIT} characters, also with the belts of this turn listed one by one, and it round-trips`, async () => {
    const s = heaviestGame(6);
    expect(s.board.length).toBe(123);
    expect(s.belts.length).toBe(maxBelts(6));
    expect(s.belts.length).toBe(575);
    expect(s.players.map((_, p) => teleportersOf(s, p as PlayerId))).toEqual([4, 4, 4, 4, 4, 4]);
    const names = ['工場スパゲッティ', 'ベルトとテレポーター', '鉱山の工場長', 'テッセラクト製造', '発電所と工場', '球体工場の長'].map(n => n.padEnd(NAME_MAX, '場').slice(0, NAME_MAX));
    const base = playingRoom(s, names.map((name, i) => ({ kind: i === 0 ? 'human' as const : 'bot' as const, name })), 0);
    const room: Room = {
      ...base,
      code: 'WWWWW',
      seats: base.seats.map(seat => (seat.kind === 'bot' ? { ...seat, botId: 'a-bot-id-of-thirty-two-letters--' } : seat)),
      seq: 10_000_000,
      diceRng: 0xffffffff,
    };
    const save = toSave(room, { savedAt: 4_102_444_800_000, app: '0.99.99+0123456789ab' }, { forLink: true });
    expect(validateSave(save)).toEqual(save);
    const link = await packLink(save);
    const g = save.room.game!;
    const listed = { ...save, room: { ...save.room, game: { ...g, beltsPlacedThisTurn: [...g.beltsPlacedThisTurn].reverse() } } };
    expect(validateSave(listed)).toEqual(listed);
    const costly = await packLink(listed);
    // eslint-disable-next-line no-console
    console.log(`heaviest 6-player game: v2 link ${link.length} characters, ${costly.length} with the belts of this turn listed one by one (limit ${LIMIT}, margin ${LIMIT - costly.length})`);
    expect(link.startsWith('v2.')).toBe(true);
    expect(JSON.stringify(await unpackLink(link))).toBe(JSON.stringify(save));
    expect(JSON.stringify(await unpackLink(costly))).toBe(JSON.stringify(listed));
    // Measured: 3,621 and 4,591 characters (the 4-player bound: 2,969 and 3,695), with the stacks of #67
    // (3,942 and 4,889 before, with 129 pieces; the 4-player bound 2,842 and 3,515 with 99).
    expect(link.length).toBeLessThan(LIMIT * 0.7);
    expect(costly.length).toBeLessThan(LIMIT);
  }, 60_000);
});

// --- The heaviest game with a full chat ---------------------------------------------------------
// The costly case above (the heaviest link there is) plus a room chat at its cap: 100 messages of
// 200 characters of text that compresses badly (seeded pseudo-random letters, digits and non-ASCII
// characters, some of them outside the basic plane). The link carries only the newest messages
// (save.ts linkChat: LINK_CHAT_MAX messages, LINK_CHAT_CHARS characters), and must still fit.

/** Seeded pseudo-random text: letters, digits, accented and CJK characters, a few emoji. */
function noisyText(seed: number, length: number): string {
  let x = seed >>> 0 || 1;
  const next = (): number => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; };
  const plain = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    const r = next() % 100;
    if (r < 55) out += plain[next() % plain.length];
    else if (r < 75) out += String.fromCharCode(0xc0 + (next() % 0x180));    // Latin-1 and Latin Extended
    else if (r < 95) out += String.fromCharCode(0x4e00 + (next() % 0x5000)); // CJK
    else out += String.fromCodePoint(0x1f300 + (next() % 0x200));          // emoji, two UTF-16 units
  }
  return out;
}

describe('the heaviest 4-player game with a full chat', () => {
  it(`still makes a save link under ${LIMIT} characters, with at least 300 to spare`, async () => {
    const s = heaviestGame();
    const names = ['工場スパゲッティ', 'ベルトとテレポーター', '鉱山の工場長', 'テッセラクト製造'].map(n => n.padEnd(NAME_MAX, '場').slice(0, NAME_MAX));
    const base = playingRoom(s, names.map((name, i) => ({ kind: i === 0 ? 'human' as const : 'bot' as const, name })), 0);
    const room: Room = {
      ...base,
      code: 'WWWWW',
      seats: base.seats.map(seat => (seat.kind === 'bot' ? { ...seat, botId: 'a-bot-id-of-thirty-two-letters--' } : seat)),
      seq: 10_000_000,
      diceRng: 0xffffffff,
    };
    const meta = { savedAt: 4_102_444_800_000, app: '0.99.99+0123456789ab' };
    const costly = (r: Room): SaveEnvelope => {
      const save = toSave(r, meta, { forLink: true });
      const g = save.room.game!;
      return { ...save, room: { ...save.room, game: { ...g, beltsPlacedThisTurn: [...g.beltsPlacedThisTurn].reverse() } } };
    };
    const without = await packLink(costly(room));

    const chat: ChatEntry[] = Array.from({ length: CHAT_CAP }, (_, i) => ({
      id: 1000 + i,
      seat: i % 5 === 4 ? null : i % 4,
      name: i % 5 === 4 ? 'Visitör ' + 'é'.repeat(12) : names[i % 4]!,
      text: noisyText(7919 * (i + 1), CHAT_TEXT_MAX),
      at: meta.savedAt - 3_600_000 + i * 61_337,
    }));
    expect(chat.every(e => chatLength(e.text) === CHAT_TEXT_MAX)).toBe(true);
    const save = costly({ ...room, chat });
    expect(save.room.chat).toEqual(linkChat(chat));
    expect(save.room.chat.length).toBeLessThanOrEqual(LINK_CHAT_MAX);
    expect(save.room.chat.reduce((n, e) => n + chatLength(e.text), 0)).toBeLessThanOrEqual(LINK_CHAT_CHARS);
    expect(validateSave(save)).toEqual(save);
    const link = await packLink(save);
    // eslint-disable-next-line no-console
    console.log(`heaviest 4-player game, belts listed one by one: v2 link ${without.length} characters without chat, ${link.length} with a full chat (${save.room.chat.length} messages in the link; limit ${LIMIT}, margin ${LIMIT - link.length}); LINK_CHAT_MAX ${LINK_CHAT_MAX}, LINK_CHAT_CHARS ${LINK_CHAT_CHARS}`);
    expect(link.startsWith('v2.')).toBe(true);
    expect(JSON.stringify(await unpackLink(link))).toBe(JSON.stringify(save));
    expect(link.length).toBeLessThanOrEqual(LIMIT - 300);
  }, 60_000);
});
