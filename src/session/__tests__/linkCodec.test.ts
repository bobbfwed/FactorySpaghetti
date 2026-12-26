// The compact save link (v2): every save of a real game reads back as exactly the same save, to
// the same JSON text (key order included: game states are compared as JSON text), at every kind
// of moment of games of 2 to 6 players; and a damaged, cut-off or made-up link gives a SaveError
// of a known kind, never another exception or a hang.

import { describe, it, expect } from 'vitest';
import type { GameState } from '../../engine/state';
import { newLobbyRoom, type Room } from '../room';
import { ROOM_FORMAT, SaveError, oldSavesText, packLink, packLinkV1, toSave, unpackLink, type SaveEnvelope } from '../save';
import { PLAYER_COUNTS, ROUND_END_PROCEDURE } from '../../engine/config';
import { applyAction, legalActions } from '../../engine';
import { LAYOUT_REVISION, decodeSave, encodeSave } from '../linkCodec';
import { randomGame, greedyGame, roomAt } from './sampledGames';

const META = { savedAt: 1_764_000_000_000, app: '0.2.0+abc1234' };

async function expectExact(save: SaveEnvelope, what: string): Promise<number> {
  const bytes = encodeSave(save);
  expect(bytes, `${what}: the compact form holds it`).not.toBeNull();
  expect(JSON.stringify(decodeSave(bytes!, ROOM_FORMAT)), what).toBe(JSON.stringify(save));
  const link = await packLink(save);
  expect(link.startsWith('v2.'), what).toBe(true);
  expect(JSON.stringify(await unpackLink(link)), what).toBe(JSON.stringify(save));
  return link.length;
}

describe('the compact save link (v2) round-trips exactly', () => {
  for (const pc of PLAYER_COUNTS) {
    it(`over seeded random and Smart Bot games of ${pc} players, at every kind of moment`, async () => {
      const samples = [
        ...[11, 12, 13].flatMap(seed => randomGame(pc, seed * pc, 1500, 40)),
        ...[21, 22].flatMap(seed => greedyGame(pc, seed, 15)),
      ];
      const whys = new Set(samples.map(x => x.why));
      // The moments the test means to reach (Production Increase depends on the cards drawn).
      for (const why of ['phase setupClaimPF', 'phase setupClaimPP', 'phase placePiece', 'phase roll', 'phase actions', 'phase placeMeeple',
        'phase roundEnd', 'pending factory decision', 'belts this turn', 'teleporters', 'game over', 'modules out of order']) {
        expect(whys, why).toContain(why);
      }
      let i = 0;
      for (const x of samples) {
        const room = roomAt(x, i++);
        await expectExact(toSave(room, META, { forLink: true }), `${pc} players, move ${x.n} (${x.why})`);
      }
      expect(samples.length).toBeGreaterThan(100);
    }, 240_000);
  }

  it('a lobby, a save with log lines and waiting people, and odd numbers', async () => {
    const lobby = newLobbyRoom('LOBBY', 'Ann');
    await expectExact(toSave(lobby, META, { forLink: true }), 'lobby');
    const s = randomGame(3, 5, 300, 300).at(-1)!;
    const room: Room = {
      ...roomAt(s, 1),
      waiting: [{ id: 'w1', name: 'Sam' }],
      recent: [{ seat: 0, id: 'abc' }],
      log: [{ seq: 1, seat: null, text: 'Ann ended their turn' }, { seq: 2, seat: 2, text: 'ünïcödé ✓' }],
      opDeadline: 123.5,
      roundEndDeadline: -7,
    };
    const save = { ...toSave(room, META), room: { ...toSave(room, META).room, log: room.log, waiting: room.waiting, recent: room.recent } };
    await expectExact(save, 'lists the link does not usually carry');
    await expectExact({ ...toSave(room, META, { forLink: true }), savedAt: 0.25 }, 'a fractional save time');
  });

  it('writes a v1 link for what the compact form cannot hold, and that still opens', async () => {
    const x = randomGame(2, 3, 200, 200).at(-1)!;
    const s = x.s;
    const save = toSave(roomAt(x, 0), META, { forLink: true });
    // A piece id that does not follow the engine's pattern (a hand-made test board).
    const odd = { ...save, room: { ...save.room, game: { ...s, board: s.board.map((p, i) => (i === 1 ? { ...p, id: 'my-piece' } : p)) } } };
    const link = await packLink(odd);
    expect(link.startsWith('v1.')).toBe(true);
    expect(await unpackLink(link)).toEqual(odd);
    // A field the compact form does not know: written as v1, so nothing is lost.
    const extra = { ...save, room: { ...save.room, game: { ...s, somethingNew: 1 } } } as unknown as SaveEnvelope;
    expect((await packLink(extra)).startsWith('v1.')).toBe(true);
    // Keys in another order than the engine's (compared as JSON text): also v1.
    const { seed, ...rest } = s;
    const reordered = { ...save, room: { ...save.room, game: { ...rest, seed } as GameState } };
    expect((await packLink(reordered)).startsWith('v1.')).toBe(true);
  });
});

// --- Damaged links -----------------------------------------------------------------

const ALLOWED = new Set(['truncated', 'corrupt', 'unsupported-version', 'invalid', 'shared-building', 'old-version']);

async function kindOf(text: string): Promise<string> {
  try {
    await unpackLink(text);
    return 'opened';
  } catch (e) {
    if (!(e instanceof SaveError)) throw new Error(`not a SaveError: ${String(e)}`);
    return e.kind;
  }
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const toB64 = (bytes: Uint8Array): string => {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** A v2 container around `body` with a correct checksum (what a careful attacker could make). */
function container(body: Uint8Array, flags = 0): string {
  const head = [0xb0 | flags];
  for (let n = body.length; ; n = Math.floor(n / 128)) {
    head.push((n % 128) | (n >= 128 ? 0x80 : 0));
    if (n < 128) break;
  }
  const out = new Uint8Array(head.length + body.length + 4);
  out.set(head, 0);
  out.set(body, head.length);
  let h = 0x811c9dc5;
  for (const b of out.subarray(0, head.length + body.length)) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
  new DataView(out.buffer).setUint32(head.length + body.length, h);
  return `v2.${toB64(out)}`;
}

describe('a damaged v2 link', () => {
  const sample = (): SaveEnvelope => toSave(roomAt(randomGame(4, 9, 400, 400).at(-1)!, 0), META, { forLink: true });

  it('cut off anywhere says it is incomplete', async () => {
    const link = await packLink(sample());
    expect(link.startsWith('v2.')).toBe(true);
    expect(await kindOf('v2.')).toBe('truncated');
    for (let keep = 4; keep < link.length; keep++) {
      expect(await kindOf(link.slice(0, keep)), `kept ${keep} of ${link.length}`).toBe('truncated');
    }
  });

  it('with any one character changed is refused (the checksum), never opened as another game', async () => {
    const link = await packLink(sample());
    let x = 99;
    for (let at = 3; at < link.length; at++) {
      x = (x * 1103515245 + 12345) >>> 0;
      let c = B64[x % 64]!;
      if (c === link[at]) c = B64[(x + 1) % 64]!;
      const kind = await kindOf(link.slice(0, at) + c + link.slice(at + 1));
      expect(kind === 'opened' || ALLOWED.has(kind), `changed at ${at}: ${kind}`).toBe(true);
      // A change in the last character may only touch padding bits; anywhere else it is refused.
      if (at < link.length - 1) expect(kind, `changed at ${at}`).not.toBe('opened');
    }
  });

  it('made of random characters, or of random bytes behind a correct checksum, is refused', async () => {
    let x = 12345;
    const rand = (): number => { x = (x * 1103515245 + 12345) >>> 0; return x; };
    for (let t = 0; t < 200; t++) {
      const len = 1 + (rand() % 900);
      const junk = Array.from({ length: len }, () => B64[rand() % 64]).join('');
      expect(ALLOWED.has(await kindOf(`v2.${junk}`)), junk).toBe(true);
      const body = Uint8Array.from({ length: rand() % 1200 }, () => rand() % 256);
      const kind = await kindOf(container(body));
      // (A random first field above the layout revision reads as a link of a newer version, one
      // below it as a link of an old version, whose saves no longer load.)
      expect(['invalid', 'corrupt', 'truncated', 'unsupported-version', 'old-version'], `random body ${t}`).toContain(kind);
    }
  });

  it('that is a real save with its bits changed behind a correct checksum is refused or checked, never a crash', async () => {
    const bytes = encodeSave(sample())!;
    let x = 7;
    for (let t = 0; t < 300; t++) {
      x = (x * 1103515245 + 12345) >>> 0;
      const changed = Uint8Array.from(bytes);
      const at = x % changed.length;
      changed[at] = changed[at]! ^ (1 << (x % 8));
      const kind = await kindOf(container(changed));
      expect(kind === 'opened' || ALLOWED.has(kind), kind).toBe(true);
    }
    // Counts that claim more than any game has stop at once.
    expect(await kindOf(container(new Uint8Array(4000).fill(0xff)))).toBe('invalid');
    expect(await kindOf(container(bytes.slice(0, bytes.length - 20)))).toBe('invalid');
  });

  it('with flags of a newer version, or a body that inflates too far, is refused', async () => {
    expect(await kindOf(container(encodeSave(sample())!, 0x02))).toBe('unsupported-version');
    const big = new Uint8Array(4 * 1024 * 1024);
    const deflated = new Uint8Array(await new Response(new Blob([big]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    expect(await kindOf(container(deflated, 0x01))).toBe('invalid');
    expect(await kindOf(container(Uint8Array.from([1, 2, 3, 4, 5]), 0x01))).toBe('corrupt');
  });

  it('with its flag bits damaged says damaged, not "made by a newer version": the checksum is checked first', async () => {
    const link = await packLink(sample());
    const bin = atob(link.slice(3).replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    for (const flag of [0x02, 0x04, 0x06]) {
      const damaged = Uint8Array.from(bytes);
      damaged[0] = damaged[0]! | flag;
      expect(await kindOf(`v2.${toB64(damaged)}`), `flag ${flag}`).toBe('corrupt');
    }
  });
});

describe('the v2 layout', () => {
  /** A save's bits with the layout revision (the first field, 4 bits and a "more" bit) set to `rev`. */
  const withRevision = (bytes: Uint8Array, rev: number): Uint8Array => {
    const out = Uint8Array.from(bytes);
    out[0] = (out[0]! & 0x07) | (rev << 4);
    return out;
  };
  const save = (): SaveEnvelope => toSave(roomAt(randomGame(3, 8, 200, 200).at(-1)!, 0), META, { forLink: true });

  it('carries its revision; a newer revision or room format is "made by a newer version", never misread', async () => {
    const bytes = encodeSave(save())!;
    expect(LAYOUT_REVISION).toBe(8);
    expect(bytes[0]! >> 3).toBe(LAYOUT_REVISION << 1); // the first field: the revision, no "more" bit
    expect(await kindOf(container(bytes))).toBe('opened');
    expect(await kindOf(container(withRevision(bytes, LAYOUT_REVISION + 1)))).toBe('unsupported-version');
    expect(await kindOf(container(withRevision(bytes, 15)))).toBe('unsupported-version');
    expect(await kindOf(container(withRevision(bytes, 0)))).toBe('invalid');
    const s = save();
    const newerRoom = encodeSave({ ...s, room: { ...s.room, v: ROOM_FORMAT + 1 } as unknown as Room })!;
    expect(await kindOf(container(newerRoom))).toBe('unsupported-version');
  });

  it('an older revision (made by app 0.1.14 or older) is refused with the old-saves statement, never misread', async () => {
    const bytes = encodeSave(save())!;
    for (const rev of [1, 2, 3, 4]) {
      await expect(unpackLink(container(withRevision(bytes, rev)))).rejects.toMatchObject({ kind: 'old-version', message: oldSavesText() });
    }
  });

  it('links written by app 0.1.6 and 0.1.10 (layout revisions 1 and 2, kept as text) are refused with the old-saves statement', async () => {
    for (const link of [V2_LINK_FROM_0_1_6, V2_LINK_FROM_0_1_10]) {
      await expect(unpackLink(link)).rejects.toMatchObject({ kind: 'old-version', message: oldSavesText() });
    }
  });

  it('a link of layout revision 4 (6 players, made before the free Leverage card) is refused with the old-saves statement', async () => {
    await expect(unpackLink(V2_LINK_REVISION_4)).rejects.toMatchObject({ kind: 'old-version', message: oldSavesText() });
  });

  it('is pinned: a link of a 6-player game written in layout revision 5 (kept as text) reads back to the same save', async () => {
    const back = await unpackLink(V2_LINK_REVISION_5);
    // The whole save, through a hash of its JSON text.
    const text = JSON.stringify(back);
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    expect(h.toString(16)).toBe('e20c6ede');
    expect(back.app).toBe('0.2.0+abc1234');
    expect(back.room.code).toBe('PINVG');
    expect(back.room.seats.map(s => s.color)).toEqual(['blue', 'red', 'orange', 'green', 'purple', 'teal']);
    const g = back.room.game!;
    expect(g.playerCount).toBe(6);
    expect(g.board.length).toBe(122);
    expect(g.freeCards).toEqual({ round: 13, dealt: [
      { player: 0, card: 'mineInspection', ore: 0 }, { player: 4, card: 'changingPriorities', ore: 0 }, { player: 1, card: 'solarFlare', ore: 0 },
      { player: 5, card: 'rdTaxWriteOff', ore: 0 }, { player: 3, card: 'personalJetPack', ore: 0 }, { player: 2, card: 'personalJetPack', ore: 0 },
    ] });
    expect(back.room.seq).toBe(999);
    // The link carries its own stack counts, so it opens although the stacks changed (#67: 40 a
    // stack with 6 players, 42 then). Its game holds more pieces than a 6-player game has today,
    // so today's writer cannot write it compactly and falls back to the long form.
    expect((await packLink(back)).startsWith('v1.')).toBe(true);
  });

  it('is pinned: a link of a 6-player game with the stacks of RULES_CHANGES.md #67 (kept as text) reads back to the same save, and is written the same way', async () => {
    const back = await unpackLink(V2_LINK_REVISION_5_STACKS_67);
    const text = JSON.stringify(back);
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    expect(h.toString(16)).toBe('69c67ef2');
    expect(back.app).toBe('0.2.0+abc1234');
    expect(back.room.code).toBe('PINVH');
    expect(back.room.seats.map(s => s.color)).toEqual(['blue', 'red', 'orange', 'green', 'purple', 'teal']);
    const g = back.room.game!;
    expect(g.playerCount).toBe(6);
    expect(g.round).toBe(13);
    expect(g.board.length).toBe(116);
    expect(g.freeCards).toEqual({ round: 12, dealt: [
      { player: 0, card: 'sinkHole', ore: 0 }, { player: 5, card: 'netSurplusSellOff', ore: 0 }, { player: 4, card: 'changingPriorities', ore: 0 },
      { player: 3, card: 'scoutingDrone', ore: 0 }, { player: 1, card: 'solarFlare', ore: 0 }, { player: 2, card: 'solarFlare', ore: 0 },
    ] });
    expect(back.room.seq).toBe(999);
    // Today's writer writes it in layout revision 8 (#68: one more bit, no Ore choice; the time limit
    // for each step and the look of the board: one more byte each, no setting), which reads back to the same save.
    const again = await packLink(back);
    expect(again.startsWith('v2.')).toBe(true);
    expect(again).not.toBe(V2_LINK_REVISION_5_STACKS_67);
    expect(JSON.stringify(await unpackLink(again))).toBe(text);
  });

  it('carries the Ore chosen instead of the free card (revision 6), in both round-end procedures', async () => {
    for (const together of [true, false]) {
      const keep = ROUND_END_PROCEDURE.together;
      ROUND_END_PROCEDURE.together = together;
      try {
        const sample = randomGame(4, 41, 3000, 1).find(x => x.s.phase === 'roundEnd' && !x.s.gameOver
          && legalActions(x.s, x.s.turnOrder[x.s.activePlayerIndex]!).some(a => a.type === 'END_ACTIONS' && a.take === 'ore'));
        expect(sample).toBeDefined();
        const g = sample!.s;
        const chose = applyAction(g, { type: 'END_ACTIONS', take: 'ore' });
        if (!chose.ok) throw new Error(chose.error.message);
        expect(chose.state.oreInstead).toEqual([g.turnOrder[g.activePlayerIndex]]);
        const s = toSave(roomAt({ ...sample!, s: chose.state }, 0), META, { forLink: true });
        const link = await packLink(s);
        expect(link.startsWith('v2.'), `together: ${together}`).toBe(true);
        const back = await unpackLink(link);
        expect(JSON.stringify(back)).toBe(JSON.stringify(s));
        expect(back.room.game!.oreInstead).toEqual(chose.state.oreInstead);
      } finally {
        ROUND_END_PROCEDURE.together = keep;
      }
    }
  }, 60_000); // (3 s alone; a busy machine needs more than the usual 5)
});

// The same kind of game with the stacks of RULES_CHANGES.md #67: 6 players of Random Bots (seed 606;
// sampledGames.randomGame(6, 606, 4000, 1), its last sample, move 2002 in round 13; roomAt variant 0
// with room PINVH and move counter 999) saved as a link by the v2 writer of app 0.2.0 (layout revision 5).
const V2_LINK_REVISION_5_STACKS_67 = [
  'v2.sf8Gjc3bT1MHAAfg32lpaWnF0tYDLZfUdlagxfSyrUUWc5B2HsouQMrSDjEohYE6I6UjqIs5q5ZRxrhESCpsBiZhwnBBVhCyoYXIJiCsLiU',
  'xdXOQOoRNk-GetizLHvYP7PV7-YrZBed_-HL5KiumjLEmSbVRojLSRr1elqqXy7ts_KzFBZEQLnJjjeCLJYJLVwvOVZ07oZlmlRc15PVVaRYI0',
  'l93O3H0QuLRG8v3lxLXgzdJzup13_KWY-Xx4uLd51zDqfKzR94WvGHWXDHnZpg1-8zmA2bzKXP2gf_hZBzX2ljNlN5QGaZNupsGU6diMk83bZg',
  'hh_cHZ8plP152OjMoIc63JIuog_9Itd6aptPu8Z8fSSEphNsyv7tQLBp8xbpJ7Y1FG1O-1ZG5gjOrZNutiA7gISOU6pfkN6zLeJsy--3jIkCIn',
  'ZX8AX-___uLtGe42jQBgIv4MQTvhIsnLRZb75OOaDPAZrEfEEeP1eo7W3w92oY3n1EAAeIptCU6Mnfb1qu8khHBf4ekQFzxLIsSNSH7oEK6fzc',
  'Ny5OIg4jIKXufqKtYqiy5Ji7ZJvBxZqiez1Bb3feoBrW9yUFKDDlqZH4XHIT9_Q0mh8OA232Y9VaFdZCjJOsA5zsTNDGh9HqGvBc1xKUvqNi-s',
  'ALERhkDvuMEz_Z1gr2PTX7CzCrQX3c5IcALI_gAwvfmxgWUy74J2K_dUbCsIzBOVqdTxHGXqWDu5SRdUunrREqgsJ_gtQ7kP-6czQ6Bs_KbuLI',
  'Ibb_CeOYkcMzhAFY1YbCi9xXA1LwtS4HMQDQtdBbgJ-wRDNcMeSg2vfrZQPLIKLRdvcBJzdq7zOChltOlmlHNC_Vm7FrxKxyaSmAGm4ApSaxOG',
  '9ebHyoHGE_kNXc1W5bOF_LatP76XZyRIwyeW8JPh6jQnkWabfERUw8VQDNdW2uiQbwU65z5KIyd9lzkqdYIjmpsqpZBUqBVJM2SNQcErG-Av0d',
  'Df37eTb-6vTe-xBCv7PW55RR2uLrb1c0dh2ra3RzhH1LhB2UdcLX_npPoa99RVNF6T52pwy3TXSBH-BdQVv4iuEkqSOc-BREqnu2p6rrAhfwnJ',
  'c2kH_7Km2KMtuWNGJdUv1wXOEMuOmSNt3icH_JGeUsySl4k2FLVFTcGFT1OPlk_z3Q_6kleqslfaOEycUBq3Lq3ciJuLA1NnBD-BXQhEkE',
].join('');

// A 6-player game of Random Bots (seed 606, round 14, room PINVG) saved as a link by the v2 writer of
// app 0.2.0 (layout revision 5: the free Leverage cards, #63). Kept as text: if this stops opening,
// links already sent stop opening too. Change the layout only with a new LAYOUT_REVISION.
const V2_LINK_REVISION_5 = [
  'v2.sZgHjcpbTFN3AAfg3__QG23pCm2PRQHLpQ7aoqUloxQ0h1K0ghpg0yAdG4gyKIYwyZyOaE6lEGBkK4oKYy4VnOFSCSUNlzlcYUgqC4YhbOr',
  'QMWiMS_Zg3LJki1n2tue9fvkKw3LPL48s9lObCZvUOL3DKEs02pQ-Y1rPNuO2zvzwlIXgCzGO08_WSXiUTHSpP7exsrFWO0XZCxqyeiu19wjdV',
  'vONxNskqfAtfv-d5Bf_BM1dvdW8-GvJ_dDCQvAlz1Bn_-idUtEhk_YLU2acSbvTZNpjMtWZNHv-h9McXt7pE2yxL9EwlaGfMGS4VeNZ-inDND1',
  'o9k_bo9d6jh6NY8Q437pFylj-kesuVJ2pL53_-akcsgq2_i4vJS-qK6TLe87Mv9vbp5_X0bO5ts9f9nGtSgCEIs1y65J1Ivs9Q_fDBC4DEEIoK',
  'Eu6RZvxEQW1rd0KADxwBFR9X3Wau6XyusbxiPIAYOGEOCnfHOm2-pOXNFKAQwmk1LLVYx3PHD176b-UeuDwh19_iXgpEiz1otjMxPLZ2co-mF9',
  'LUWlw7nX3G_1rYz4020bNXYEki0cSW8oTe_e7-NFmQBrseqpgeQ1rkXwhuDmDBhaWg7YgbtRUrawpOrx_XgjoStPlKQZh8TCn-m0qbIS53lMOt',
  'F11ZIMO944NBkj1xQetyVzCNEawQG0BA9gGoI7-IbJlUDh_zrU6TMXb2bDf7yyzgLKhBBxqR6etWHxqow24KjtcCPpK1BBIhGvlmKV3vyd5aVU',
  'AznCS81lCgP2RAelrq4mB8P494UgM9f7NmTdFqjKxax3Sn8CZG5vZiB3Skw4S-pgdq3oI3l0JNZPY3gHJ3DBAMU-cPe1dNkB5bRzENeAGkrPdo',
  's-uveXhem_ksSDsAQ_IakFgJOTgCWGWjQKHCvxp6X83RYIfmZHj_DRcjtg4k2QxjkvvojT2CrXa49jrOK7CJyslGWdDQPGxk9GSI8Aj7RIwveu',
  'yEAJ1FSt1v7IFTMwZ2WNvBPmAVXC6-UnNAH9BAZDfdKNBdRDYOnu7cN14Uw5wfXuBjO7lLa1_MSy2XolBqu40yKtC9-NAsEz-HGBlf-zmjm1HU',
  'NTaPMRAUhTL36SbbufET_o8LwZsNdkncWeyGpjfl68Gth-ZVOrLyVSUQpBg-Yo88WSveyp3R7c7v83aqU8vEtRt7Dt1q6jzYIOuxU_m9LbGVPa',
  'EqgICQB_-gEd0YYEyZ0ikwr8CeH2L',
].join('');

// A 6-player game (seed 606, room PINVF) saved by app 0.2.0 before the free Leverage card (layout
// revision 4): no released build wrote this layout, and it is no longer read.
const V2_LINK_REVISION_4 = [
  'v2.sdYHBcF_UFMFAAfw79vvPba58WMMmPS2wBYCN0AEO48eP8QBkxs_JCH0EIfuCBKUUru6e44hIDi3EJgG-RC5IjhvYOcRZx2_hAGVxK8mpx4',
  'hN6Ius-7qOv7q86G5Gz-Pzv3Qy3mhfcF5oNyTEPB6gkEVEurucg2HKbLFb855PBKYlb514mDJ2ckBatJVdb7u3ORI9f6Eb-KHhw9eFrV0PO_ss',
  'C7ZyS277LCdnLfLdtllYXbyGmadIcXHW18aBwevU4zn3vdu0ti6-KzqzLmKCvMl6IkdqjSV8PvPNCy--cujbkOujsWRK8RkoKovMLvAMRTcw70',
  'nDRX1qu6Hbk3EyycM_k0n5QBPBJQX220lfwWajeIxiLgcDg-o1SkTH9vMcbQDsOpB0Qgvi37vtshTrikzgqFVIjkFmXomLd7CFsIGiiengOayo',
  'cc2c7zYpCU4-iaI5BA2-l0SwcIQAblERZeBDYimhWduyGlTyp_U--FLel6cUniizD-RVpcs6NuvurDZnbcOkVPnAVb-KHIorffzK4HGyiwae6V',
  'Ng5f7q_MyJPNrJIZPpWYYrZ0DvOoakXKTLFgTUtB-QPKAWyl35OBkXby5AOHoXD0Q7Adwc83AyWkGAuPUIk3EftrsQZQ_A_9lOrydKbqA1JLlY',
  'xTnw2P8olf8uf5CB-czhtfrFc27g9rYPbfpjKSp1dSdxAg3SEekRouSARqB22xouAX8_BGxxR0Qw4YrC8V-MDDsy9P5BsBRgOkOQCcbi73rgLB',
  'o1DmGN6R0-tRyK9G1DOi_ZkBGyhWZ68SBXwmfjJOj5ndGF27iCR8r0ys0-FYvcD0Iz79S0BCcDj1aBmV_Mh3f74AkyXQL2Ltf3S4BvhOMgZqdE',
  'FD_-hZpYL6FVAPJI1NGEKI1Rrz5KkhFqTfXGoBPrpERwPkV5vck4ng2EHd0IgromwnnCh7oaMjaHLtdbHIFbfEwXG-V4NCRQhbcUh5C5vszAD-',
  'LA8TDjzj_PGUgzd6Hkidu7NpxhKWzsVcMIPAFsT3M9an5M98C6sb1t4voC4nMs8PERjY362MEb6wDpx7aSCBle2y8HtJY1xB9Ynr3mOKs1uLzS',
  'tc-X631wvtIcyfPv6HGyf4mkchXmdpIo9CLNA8_0hajrxp0Jip-SktjcyTi1IbXWthtS_O4v0ozGxFX02BvFo-HHeCZKMcN2aI1kI2_66ckdF9',
  'G9VgXTOW5Qb3jEa5kxaE-XV27tLj-b71Gy-meuDiiyZx1qbRLkrbKmBiqp-Xpvq1MZ9VklTfiXUmD7UeTxBcZl55jeEcTVMr1vAU5UCfH_20_S',
  'sE',
].join('');

// The same game as V2_LINK_FROM_0_1_6 with three chat messages, saved as a link by the v2 writer of
// app 0.1.10 (layout revision 2). Kept as text, for the same reason.
const V2_LINK_FROM_0_1_10 = [
  'v2.sKsGIANDftKuzcMC4xLjEwK2FiYzEyMzSDGyMTExmxsyEUoJKcrGSAgAZBbm4AJ4tN-HVkGHMNjm6OWHcNrYzuTKysjyBCIuW3peWgtOOCu',
  'eODkeOCsuODg-ODhuOCo4BgyIysuACCBfBBOQIEL-FCyCYJhgto7f3hQAE0kAVxikI0hCjBEEqEfsC234IhDUAiOQr0RUthiijGMAADGsBcQDG',
  'AgQpGgiOljXQUMhX41GMYAAGKBuwAGMBRGxKBiJKjuKhc9RjGAABh0zioBjAUQsjAUPaJ0DEOleNRjGAABisxVVBjAQIMm1DF5SgCUQAAyUwhx',
  'UShZCZBJCLXErhUnxciulyKjxGSgqmFngE1omUqCWKKTKGtQQlWpiVUqZQqwdOrQhOmQKOiFPSyWNIPgPJNoRKNgHJLYAAAMy6RIqIECrmRpqW',
  'FrTAAACIXqykIFzrsB2HlTGEDh2aEBWaDbDSB5kQsZS7A0x6WwsMATJ0AHzKwCUGwAAMFqsAAAJ1mwAADGJkAAAqduAEosAB001ieklKGyhBXI',
  'ygoGyQABbE2QvWSQAABhajAuOegAABDcjAABBejA8UvAlIqoJBkINSJkAXnGsTXppKymrA4C3RQQylqYWjTgAAFx5oCxpbAAAYmNIAAAZNJYAr',
  'FPYqkRYshZovmZATOPgAAUkbAAAD8xaCpI4SYoMQhowOzlsXRnwTENgAAAYhIkI1CkAANlhwSFDgAABIJ2AABoh0AC0JdCIpWgACc4tAAACS8l',
  'KIyGGYlSAFYHaAAA3WChAGuRLMSQAAA5A3RGC-wAA-C7RRgiABUUChTYjA9DChgwYAGCKooMDbKgzlCvHl1i3AJHE3GZCQiIiCcxxREQXWgYdB',
  'kmMQGIQUvEqYSl-LKA5UpQmTtcgsaNpkVV4Eqg1LTmPxeHStsD9oqxCxk1nNgiABAAAAANMkBkFubsiR29vZCBnYW1lLCBzZWUgeW91IHRvbW9',
  'ycm93ISBTbFpV2YBSO6srm6TEtN-HVkDmwvLmdEGHTsJA7MJ-QctvS8tBaB_nIhTGRGVlGJSZW1hdGNoIGF0IDgg8J-PrQ5TsQFehZrU',
].join('');

// A heavy 4-player game (heavyGame(6) of heavyGame.ts, room PINV2) saved as a link by the v2 writer
// of app 0.1.6 (layout revision 1). Kept as text: if this stops opening, links already sent stop
// opening too. Change the layout only with a new LAYOUT_REVISION and a reader for this one.
const V2_LINK_FROM_0_1_6 = [
  'v2.sMIFEANDftKuzaMC4xLjYrYWJjMTIzNIMbIxMTGbGzIRSgkpysZICABkFubgAni034dWQYcw2Obo5Ydw2tjO5MrKyPIEIi5bel5aC044K54',
  '4OR44Ky44OD44OG44KjgGDIjKy4AIIF8EE5AgQv4ULIJgmGC2jt_eFAATSQBXGKQjSEKMEQSoR-wLbfgiENQCI5CvRFS2GKKMYwAAMawFxAMYC',
  'BCkaCI6WNdBQyFfjUYxgAAYoG7AAYwFEbEoGIkqO4qFz1GMYAAGHTOKgGMBRCyMBQ9onQMQ6V41GMYAAGKzFVUGMBAgybUMXlKAJRAADJTCHFR',
  'KFkJkEkItcSuFSfFyK6XIqPEZKCqYWeATWiZSoJYopMoa1BCVamJVSplCrB06tCE6ZAo6IU9LJY0g-A8k2hEo2AcktgAAAzLpEiogQKuZGmpYW',
  'tMAAAIherKQgXOuwHYeVMYQOHZoQFZoNsNIHmRCxlLsDTHpbCwwBMnQAfMrAJQbAAAwWqwAAAnWbAAAMYmQAACp24ASiwAHTTWJ6SUobKEFcjK',
  'CgbJAAFsTZC9ZJAAAGFqMC456AAAENyMAAEF6MDxS8CUiqgkGQg1ImQBecaxNemkrKasDgLdFBDKWphaNOAAAXHmgLGlsAABiY0gAABk0lgCsU',
  '9iqRFiyFmi-ZkBM4-AABSRsAAAPzFoKkjhJigxCGjA7OWxdGfBMQ2AAABiEiQjUKQAA2WHBIUOAAAEgnYAAGiHQALQl0IilaAAJzi0AAAJLyUo',
  'jIYZiVIAVgdoAADdYKEAa5EsxJAAADkDdEYL7AAD4LtFGCIAFRQKFNiMD0MKGDBgAYIqigwNsqDOUK8eXWLcAkcTcZkJCIiIJzHFERBdaBh0GS',
  'YxAYhBS8SphKX4soDlSlCZO1yCxo2mRVXgSqDUtOY_F4dK2wP2irELGTWc2CIAEAAAAAF-wTt8',
].join('');

describe('old links', () => {
  it('a v1 link written by the old form still opens', async () => {
    const save = sample2();
    const v1 = await packLinkV1(save);
    expect(v1.startsWith('v1.')).toBe(true);
    expect(await unpackLink(v1)).toEqual(save);
    expect(await unpackLink(`https://x.test/fs/#save=${v1}`)).toEqual(save);
  });

  it('a v1 link made by app 0.1.5 (kept as text) is refused with the old-saves statement', async () => {
    await expect(unpackLink(V1_LINK_FROM_0_1_5)).rejects.toMatchObject({ kind: 'old-version', message: oldSavesText() });
  });
});

function sample2(): SaveEnvelope {
  return toSave(roomAt(randomGame(2, 4, 250, 250).at(-1)!, 1), META, { forLink: true });
}

// A fresh 2-player game (seed 1, room OLDV1) saved as a link by the v1 writer of app 0.1.5 (packLinkV1
// is that writer, unchanged), kept as text so later changes cannot quietly stop old links opening.
const V1_LINK_FROM_0_1_5 = [
  'v1.7VlNc9s2EP0vuBbKCNSHbd6SOG7dacYay2kOHh0gYiVhBAEsANpxPP7vnQUpkaIokWoy00Ork7BYLh727S6B5StZGLvhnsRkwRNv7EvPpXy',
  '5Au9lz_EnIJQ8kZhRggPx3pOYXYyH_e2PEp6mJCb9d-zd6Bc-TwQs-oQSmylwJCaJmM-T8VigyJgNiV_RXERJYgSQmNz9cf0nI5SkK-5wnCr-I',
  'vWSULIySpB4wZUDHDg_BYTZp8QB947Ej69EagHfgmwttSAxWWUbrgklmm_Q2nuNg8QoY0lM5irD7cyNvxUk1plSOKc1JB7KpSxw8bIb8Wf-MpU',
  '6ge0DPPMmlcr4QuWN7mCwYzA-AK_AsCB-PooZJc9cenRd_DhDH3kcOHQ4-hTsR5NpH1xfEH2XPsgNmMx_diS-DFxak2nxSYvKRFSw_MxfJkbJ5',
  'AUdaTzJRb9angCqXeVqc-OvQfEXFA0KwTQF3BjRGGiKvFGyDG55JS5MMEoswmaXbDxkg4gN6QHkfFyQLgLjidHeGvXZiDzUHhmN6IAO6YiO6QW',
  '9pFeU9SljlEWUDSgbUjaibEzZBWWXM0o2AKmCOz2RkEBJRS6eKuNvc1ZzcWqewT6YNWjcGSVSP4FGL-I-jIUAKVXc5_9cuoJC6ME5sDzB2H2jZ',
  'A7Ku3vYcKkDWSPUUJAa68FWJ4aUrDhGE9I5NzpzD1tLgVVE4DxGVBEkaPkr8CcoRQXTnzapRDRFwJKFBfiSLi0XUF2xvzdT8wvOvE-8NPqjBSE',
  'RQ6H_UXG5-eIqwVu4NgXLPYiHlXT3GFi7eed5voeEW-EmmU0w-wtagwjpzsebnN8CFMreQsrlgfN_EPxngyA4hFuxqwlkIzX08GXiX1IoxqHuG',
  'tR6JX8FWzanwBrPcSP5eoje5V6WOs38dsMm82H0Spwy4aWD8tkeXfjYLiaJ6_dCmEwU177H-iWcUtwIiu2BGjaCaoVRIkaFKqi54nrdY1GJJ0h',
  'qUHqsM5Z9Bx1Z7rLTcufzUV8uJN0NT3xvWHH4Vtjo795Pdvh5IbLDG7XjZf8-3oLOi9N0Rt2BttBZZtBVhwSKOkfRjyfQ6LQLfih_ZqEqJuv64',
  'ZY_can4XAGJvc2AkhTLcnkaKuFF_Tq86hbyF1IIuwqTpZQ0h-igKUSbVUdtqhUI4zMg9NvsFuwMT22_0Lnq6KLLM_CxjvgGp9auvjdYY9g3WBw',
  'fWJztX0kqwVO8eQ-ihx03RkudlprVrNriGHa0suyZqzgmanEM60Az6xAurBoKw5ZQYGdxxzokK-uef6y3O13WU3tvoskBB-_nIw4YneWA5kPPc',
  'cSXZyA-qL9HELdVF9YhJes4r7rgbCta1fSMOqVndL67og4ZHR09EzbonAiUqHud3pljHZY8kcBRh2iI2k8RDQZP1KHonIpQ52x8BmcnIjI6Jyn',
  '3lAetyp2LdnRWstc90aE8RR0KZNT9fRQdL_czPHNlOlU8AfFZ6mrehetkxXS4Tu6shtlBfRZbClJD0bhilCyVmXP1sDtlFjPFHfcakjWJH0lqj',
  'cjCvfpWJxawFZobutUuhTBBKDFPYJ03yXqapamS4I7IuHPgb4xdgPSZRVMa_DSzqcrcFJS6WyywHSse-LevVnrIxwfLwWYO378r2EA4cDup178',
  'ZheYa4TqjuL1RPCxYN-4Sk2E_8tqacCc_hLj3eLLiein1cmKlsdLn22oUNu2_dWcpWGc0V7-Dn_Bk3Sip7f6fM9QIu4mQpocbl-3siMNdHSBut',
  'OVWxvopD1y3M3fo3ibQTTtuktXXq2JpiJoyKKt_q_ircVWdaA7iipEakGZP1dGWz7elwD6wSnLVSJsVpUK6JO924a01s_rOCmzyPTLan1HCEy-',
  'fILTM7O3u4mjzjhsrv6848FkamnWTG0KJ4s7fG6W219HQmMzXQFo_gPKTUBuxf_eQWb3XaHT1OXwuBS2kXmIxvRWFLWH5s57i1Xa_n5qr3my_R',
  'xTale5fabpfCfHJ9oQ0a6LxQyaWkNfYw8mw9Ybt4CeJu2rX9FlqjcMcqZcgvgZJsexW_x64wzt-3i0gDvL-kpAJ3IePGqOraDwc9tkAv-kkWEz',
  'C88oUH2qQgU_YRi4Mm_QauFD4NinW3n6U2Ze_vf0N',
].join('');
