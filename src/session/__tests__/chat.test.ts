// Chat (chat.ts): cleaning, the cap, the rate limit, who a message is from, and that a message is
// never a game move. Through the in-memory connection, like every session test.

import { describe, it, expect } from 'vitest';
import { CHAT_CAP, CHAT_TEXT_MAX, type ChatEntry } from '../room';
import {
  CHAT_CLIENT_WINDOW_MS, CHAT_RATE_COUNT, CHAT_RATE_WINDOW_MS, ChatRateLimit, appendChat, chatLength, cleanChatName, cleanChatText, nextChatId, normalizeChat,
} from '../chat';
import { PROTOCOL, parseClientMsg, type HostMsg } from '../protocol';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import { memoryPair } from '../memoryConn';
import { acceptHostRoom } from '../save';
import { ManualScheduler, findState, newLobby, playingRoom, settle } from './helpers';

const QUIET = { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait' as const };
const ZW = String.fromCharCode(0x200b);
const RLO = String.fromCharCode(0x202e);
const ISOLATE = String.fromCharCode(0x2066);
const BOM = String.fromCharCode(0xfeff);
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

describe('cleanChatText', () => {
  it('turns control characters and line breaks into single spaces, and trims', () => {
    expect(cleanChatText('  hello\nworld\r\n\tagain  ')).toBe('hello world again');
    expect(cleanChatText('a\u0000b\u0007c\u007fd\u0085e')).toBe('a b c d e');
    expect(cleanChatText(`one${LS}two${PS}three`)).toBe('one two three');
    expect(cleanChatText('lots     of\n\n\n   space')).toBe('lots of space');
  });

  it('removes direction embeddings, overrides and isolates, the zero-width space, the word joiner and the byte-order mark', () => {
    expect(cleanChatText(`${RLO}evil${ISOLATE}text${String.fromCharCode(0x2069)}`)).toBe('eviltext');
    expect(cleanChatText(`a${ZW}b${String.fromCharCode(0x2060)}c${BOM}d`)).toBe('abcd');
    for (let c = 0x202a; c <= 0x202e; c++) expect(cleanChatText(`x${String.fromCharCode(c)}y`)).toBe('xy');
    for (let c = 0x2066; c <= 0x2069; c++) expect(cleanChatText(`x${String.fromCharCode(c)}y`)).toBe('xy');
  });

  it('cuts to 200 characters by code point, never splitting a surrogate pair', () => {
    const emoji = String.fromCodePoint(0x1f3ed); // a factory, two UTF-16 units
    const long = emoji.repeat(250);
    const cut = cleanChatText(long);
    expect(chatLength(cut)).toBe(CHAT_TEXT_MAX);
    expect(cut.length).toBe(2 * CHAT_TEXT_MAX);
    expect(cut).toBe(emoji.repeat(CHAT_TEXT_MAX));
    // Odd offset: one plain letter first, so a cut by UTF-16 units would land inside a pair.
    const mixed = cleanChatText(`a${emoji.repeat(250)}`);
    expect(Array.from(mixed).every(ch => ch === 'a' || ch === emoji)).toBe(true);
    expect(chatLength(mixed)).toBe(CHAT_TEXT_MAX);
    expect(cleanChatText('x'.repeat(500))).toBe('x'.repeat(CHAT_TEXT_MAX));
    // A cut that ends in a space leaves no space at the end.
    expect(cleanChatText(`${'y'.repeat(199)} zzz`)).toBe('y'.repeat(199));
  });

  it('keeps the zero-width non-joiner and joiner and the direction marks, which some scripts and emoji need', () => {
    const cp = (...codes: number[]): string => codes.map(c => String.fromCodePoint(c)).join('');
    const family = cp(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467);
    const pilot = cp(0x1f9d1, 0x200d, 0x2708, 0xfe0f);
    expect(cleanChatText(family)).toBe(family);
    expect(cleanChatText(`hello ${pilot}!`)).toBe(`hello ${pilot}!`);
    const persian = cp(0x0645, 0x06cc, 0x200c, 0x062e, 0x0648, 0x0627, 0x0647, 0x0645); // "mi-khaham", with a non-joiner
    expect(cleanChatText(persian)).toBe(persian);
    const marks = `a${cp(0x200e)}b${cp(0x200f)}c${cp(0x061c)}d`;
    expect(cleanChatText(marks)).toBe(marks);
  });

  it('gives an empty text for nothing but spaces and invisible characters', () => {
    const only = [0x200d, 0x200c, 0x200e, 0x200f, 0x061c].map(c => String.fromCharCode(c));
    const cases = ['', '   ', '\n\n', `${ZW}${BOM} ${RLO}`, '\u0000\u0001', only.join(''), ` ${only.join(' ')} `];
    for (const t of cases) expect(cleanChatText(t)).toBe('');
  });

  it('replaces half a surrogate pair on its own', () => {
    expect(cleanChatText(`a${String.fromCharCode(0xd83c)}b`)).toBe('a\ufffdb');
  });
});

describe('the chat list', () => {
  const entry = (id: number): ChatEntry => ({ id, seat: 0, name: 'Ann', text: `m${id}`, at: 1000 + id });

  it('numbers messages 1, 2, 3 and keeps the newest 100', () => {
    expect(CHAT_CAP).toBe(100);
    expect(nextChatId([])).toBe(1);
    let chat: ChatEntry[] = [];
    for (let i = 0; i < CHAT_CAP + 5; i++) chat = appendChat(chat, entry(nextChatId(chat)));
    expect(chat).toHaveLength(CHAT_CAP);
    expect(chat[0]!.id).toBe(6);
    expect(chat.at(-1)!.id).toBe(CHAT_CAP + 5);
    expect(nextChatId(chat)).toBe(CHAT_CAP + 6);
  });

  it('a list from outside: missing is empty, malformed entries are dropped, a good list is unchanged', () => {
    expect(normalizeChat(undefined, 2)).toEqual([]);
    expect(normalizeChat('nope', 2)).toEqual([]);
    const good = [entry(1), { ...entry(2), seat: null, name: 'Visitor' }, entry(5)];
    expect(normalizeChat(JSON.parse(JSON.stringify(good)), 2)).toEqual(good);
    const bad = [
      entry(1),
      { ...entry(2), seat: 7 },              // no such seat
      { ...entry(3), text: 5 },              // not text
      { ...entry(4), text: `${ZW}  ` },      // nothing left
      { ...entry(1), text: 'again' },        // id not increasing
      { ...entry(6), at: 'soon' },           // no time
      null,
      { ...entry(7), text: `hi${RLO}\nthere`, name: '' },
    ];
    expect(normalizeChat(bad, 2)).toEqual([entry(1), { ...entry(7), text: 'hi there', name: 'Seat 1' }]);
    const many = Array.from({ length: CHAT_CAP + 30 }, (_, i) => entry(i + 1));
    expect(normalizeChat(many, 2).map(e => e.id)).toEqual(many.slice(-CHAT_CAP).map(e => e.id));
  });

  it('names lose direction controls and are cut by character; times are whole milliseconds', () => {
    const emoji = String.fromCodePoint(0x1f3ed);
    const out = normalizeChat([
      { id: 1, seat: 0, name: `${RLO}Ann${ISOLATE}`, text: 'hi', at: 1000.6 },
      { id: 2, seat: null, name: `a${emoji.repeat(45)}`, text: 'hi', at: 2000 },
      { id: 3, seat: null, name: 'Cy', text: 'hi', at: 1e300 },
    ], 2);
    expect(out[0]).toEqual({ id: 1, seat: 0, name: 'Ann', text: 'hi', at: 1001 });
    expect(out[1]!.name).toBe(`a${emoji.repeat(39)}`);
    expect(out).toHaveLength(2); // a time beyond a safe integer is dropped
    expect(cleanChatName(`${RLO}  Bea ${String.fromCharCode(0x202c)}`)).toBe('Bea');
  });

  it('a host room with a damaged chat is still accepted, without the damaged messages', () => {
    const game = findState(2, s => s.round >= 2);
    const room = playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0);
    const sent = JSON.parse(JSON.stringify({ ...room, chat: [entry(1), { id: 'x' }, { ...entry(2), seat: 3 }] }));
    expect(acceptHostRoom(sent)!.chat).toEqual([entry(1)]);
    const without = JSON.parse(JSON.stringify(room)) as Record<string, unknown>;
    delete without.chat;
    expect(acceptHostRoom(without)!.chat).toEqual([]);
  });
});

describe('the rate limit', () => {
  it('allows 5 messages in any 10 seconds', () => {
    const limit = new ChatRateLimit();
    for (let i = 0; i < CHAT_RATE_COUNT; i++) expect(limit.take(1000 + i)).toBe(true);
    expect(limit.take(1005)).toBe(false);
    expect(limit.take(1000 + CHAT_RATE_WINDOW_MS - 1)).toBe(false);
    expect(limit.take(1000 + CHAT_RATE_WINDOW_MS)).toBe(true); // the first has left the window
    expect(limit.take(1000 + CHAT_RATE_WINDOW_MS)).toBe(false);
  });
});

describe('the chat message', () => {
  it('is understood with a text of up to 1,000 units; anything else is not', () => {
    expect(parseClientMsg({ t: 'chat', text: 'hi' })).toEqual({ t: 'chat', text: 'hi' });
    expect(parseClientMsg({ t: 'chat', text: 'x'.repeat(1000), id: 'a' })).not.toBeNull();
    expect(parseClientMsg({ t: 'chat', text: 'x'.repeat(1001) })).toBeNull();
    expect(parseClientMsg({ t: 'chat', text: 5 })).toBeNull();
    expect(parseClientMsg({ t: 'chat' })).toBeNull();
    expect(PROTOCOL).toBeGreaterThanOrEqual(3); // 3 brought chat (4: the introduction)
  });
});

/** A raw connection to the host, recording what it hears. */
function rawConn(host: HostSession): { send: (m: unknown) => void; heard: HostMsg[] } {
  const [hostEnd, clientEnd] = memoryPair();
  host.accept(hostEnd);
  const heard: HostMsg[] = [];
  clientEnd.onmessage = (m): void => { heard.push(m as HostMsg); };
  return { send: (m): void => clientEnd.send(m), heard };
}

describe('chat through the host', () => {
  it('a seated player\'s message reaches everyone with seat, name, cleaned text, time and rising ids', async () => {
    const { host, sched, me } = await newLobby();
    const bea = new ClientSession(memoryEnd(host), { name: 'Bea', token: 'tok-bea-0123456789' });
    await settle();
    const before = { seq: host.room.seq, log: host.room.log, game: host.room.game };
    sched.t = 5_000_000;
    expect(bea.sendChat('  hello\nworld  ')).toBe('sent');
    await settle();
    sched.t = 5_001_000;
    expect(me.sendChat('Hi Bea')).toBe('sent');
    await settle();
    const want: ChatEntry[] = [
      { id: 1, seat: 1, name: 'Bea', text: 'hello world', at: 5_000_000 },
      { id: 2, seat: 0, name: 'Ann', text: 'Hi Bea', at: 5_001_000 },
    ];
    expect(host.room.chat).toEqual(want);
    expect(me.room!.chat).toEqual(want);
    expect(bea.room!.chat).toEqual(want);
    // The host's answer tells each sender which message was theirs.
    expect([...bea.ownChat]).toEqual([1]);
    expect([...me.ownChat]).toEqual([2]);
    // Not a move.
    expect(host.room.seq).toBe(before.seq);
    expect(host.room.log).toBe(before.log);
    expect(host.room.game).toBe(before.game);
    host.dispose();
  });

  it('a waiting visitor\'s message arrives with no seat and the visitor\'s shown name', async () => {
    const game = findState(2, s => s.round >= 2);
    const room = playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, QUIET);
    const sched = new ManualScheduler();
    const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched });
    const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
    const cy = new ClientSession(memoryEnd(host), { name: 'Cy', token: 'tok-cy-0123456789' });
    await settle();
    expect(cy.seat).toBeNull();
    expect(host.room.waiting.map(w => w.name)).toEqual(['Cy']);
    expect(cy.sendChat('Can I play?')).toBe('sent');
    await settle();
    expect(ann.room!.chat).toEqual([{ id: 1, seat: null, name: 'Cy', text: 'Can I play?', at: sched.t }]);
    expect([...cy.ownChat]).toEqual([1]);
    expect(ann.ownChat.size).toBe(0);
    host.dispose();
  });

  it('a message before hello is refused; a malformed one is BAD_MESSAGE; an empty one is ignored', async () => {
    const { host, me } = await newLobby();
    const raw = rawConn(host);
    raw.send({ t: 'chat', text: 'hi', id: 'c1' });
    await settle();
    expect(raw.heard).toEqual([{ t: 'nope', id: 'c1', error: expect.objectContaining({ code: 'HELLO_FIRST' }) }]);
    raw.send({ t: 'hello', v: PROTOCOL, app: 'dev', name: 'Bea', token: 'tok-bea-0123456789' });
    await settle();
    raw.heard.length = 0;
    raw.send({ t: 'chat', text: 5, id: 'c2' });
    raw.send({ t: 'chat', text: 'x'.repeat(1001), id: 'c3' });
    await settle();
    expect(raw.heard.map(m => (m.t === 'nope' ? [m.id, m.error.code] : m.t))).toEqual([['c2', 'BAD_MESSAGE'], ['c3', 'BAD_MESSAGE']]);
    raw.heard.length = 0;
    raw.send({ t: 'chat', text: `  ${ZW}\n${RLO} `, id: 'c4' });
    await settle();
    expect(raw.heard).toEqual([]); // no answer, no broadcast
    expect(host.room.chat).toEqual([]);
    expect(me.sendChat(` ${ZW} `)).toBe('empty');
    host.dispose();
  });

  it('keeps the newest 100 messages', async () => {
    const { host, sched, me } = await newLobby();
    const clock = sched;
    const bea = new ClientSession(memoryEnd(host), { name: 'Bea', token: 'tok-bea-0123456789', now: (): number => clock.t });
    await settle();
    const sent = CHAT_CAP + 5;
    for (let i = 1; i <= sent; i++) {
      sched.t += 2_500; // 4 in any 10 s: within the limit
      expect(bea.sendChat(`message ${i}`)).toBe('sent');
      await settle();
    }
    expect(host.room.chat).toHaveLength(CHAT_CAP);
    expect(host.room.chat[0]).toMatchObject({ id: 6, text: 'message 6' });
    expect(host.room.chat.at(-1)).toMatchObject({ id: sent, text: `message ${sent}` });
    expect(me.room!.chat).toEqual(host.room.chat);
    host.dispose();
  }, 30_000); // 105 messages through the host, each settled: about 4 s alone, longer under a full run

  it('refuses a sixth message inside 10 seconds with CHAT_TOO_FAST, and allows one again after the window', async () => {
    const { host, sched } = await newLobby();
    const raw = rawConn(host);
    raw.send({ t: 'hello', v: PROTOCOL, app: 'dev', name: 'Bea', token: 'tok-bea-0123456789' });
    await settle();
    raw.heard.length = 0;
    const start = sched.t;
    for (let i = 1; i <= 6; i++) { raw.send({ t: 'chat', text: `m${i}`, id: `c${i}` }); await settle(); sched.t += 100; }
    expect(host.room.chat.map(e => e.text)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
    expect(raw.heard.filter(m => m.t === 'nope')).toEqual([{ t: 'nope', id: 'c6', error: expect.objectContaining({ code: 'CHAT_TOO_FAST' }) }]);
    // The window is counted from the first accepted message.
    sched.t = start + CHAT_RATE_WINDOW_MS;
    raw.send({ t: 'chat', text: 'm7', id: 'c7' });
    await settle();
    expect(host.room.chat.map(e => e.text)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm7']);
    host.dispose();
  });

  it('the client keeps the same limit, so the host\'s refusal is only a backstop', async () => {
    const { host, sched } = await newLobby();
    const clock = sched;
    const bea = new ClientSession(memoryEnd(host), { name: 'Bea', token: 'tok-bea-0123456789', now: (): number => clock.t });
    await settle();
    for (let i = 0; i < 5; i++) expect(bea.sendChat(`m${i}`)).toBe('sent');
    expect(bea.sendChat('one too many')).toBe('too-fast');
    await settle();
    expect(host.room.chat).toHaveLength(5);
    // The client's window is a little longer than the host's, so the host's refusal stays rare.
    sched.t += CHAT_RATE_WINDOW_MS;
    expect(bea.sendChat('still too soon here')).toBe('too-fast');
    sched.t += CHAT_CLIENT_WINDOW_MS - CHAT_RATE_WINDOW_MS;
    expect(bea.sendChat('later')).toBe('sent');
    bea.dispose();
    expect(bea.sendChat('gone')).toBe('offline');
    host.dispose();
  });

  it('a message the host refuses reaches the client as a refusal, with its text', async () => {
    const { host } = await newLobby();
    // This device's clock runs ahead of the host's, so its own limit lets a sixth message through.
    let deviceNow = 0;
    const bea = new ClientSession(memoryEnd(host), { name: 'Bea', token: 'tok-bea-0123456789', now: (): number => deviceNow });
    await settle();
    const refused: { code: string; text: string }[] = [];
    bea.onChatRefused(r => refused.push(r));
    for (let i = 1; i <= 6; i++) {
      expect(bea.sendChat(`  m${i}  `)).toBe('sent');
      deviceNow += 2_200;
      await settle();
    }
    expect(host.room.chat.map(e => e.text)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
    expect(refused).toEqual([{ code: 'CHAT_TOO_FAST', text: 'm6' }]);
    expect(bea.room!.chat).toHaveLength(5);
    host.dispose();
  });

  it('changes neither the move counter, the game, the log, the dice nor the journal, in the lobby and mid-game', async () => {
    const { host, me } = await newLobby({ settings: { playerCount: 2, botDelayMs: 0, ...QUIET } });
    const bea = new ClientSession(memoryEnd(host), { name: 'Bea', token: 'tok-bea-0123456789' });
    await settle();
    const lobby = JSON.stringify({ ...host.room, chat: [] });
    expect(bea.sendChat('ready?')).toBe('sent');
    await settle();
    expect(JSON.stringify({ ...host.room, chat: [] })).toBe(lobby);

    expect((await bea.setReady(true)).ok).toBe(true);
    expect((await me.setReady(true)).ok).toBe(true);
    expect((await me.start()).ok).toBe(true);
    await settle();
    const r = host.room;
    const journal = JSON.stringify(host.journal);
    const snapshot = { seq: r.seq, game: JSON.stringify(r.game), log: JSON.stringify(r.log), recent: r.recent, events: r.lastEvents, dice: r.diceRng };
    expect(me.sendChat('good luck')).toBe('sent');
    expect(bea.sendChat('you too')).toBe('sent');
    await settle();
    const after = host.room;
    expect(after.chat.map(e => e.text)).toEqual(['ready?', 'good luck', 'you too']);
    expect({ seq: after.seq, game: JSON.stringify(after.game), log: JSON.stringify(after.log), recent: after.recent, events: after.lastEvents, dice: after.diceRng })
      .toEqual(snapshot);
    expect(JSON.stringify(host.journal)).toBe(journal);
    expect(bea.room!.seq).toBe(snapshot.seq);
    expect(bea.journal ? JSON.stringify(bea.journal) : null).toBe(journal);
    host.dispose();
  });

  it('works while a resumed game waits for the host, and after the game is over', async () => {
    const game = findState(2, s => s.round >= 2);
    const saved = { ...playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, QUIET), chat: [{ id: 7, seat: 1, name: 'Bea', text: 'see you tomorrow', at: 1 }] };
    const host = new HostSession({ code: 'ROOMB', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: saved, mode: 'resume', hostSeat: 0, scheduler: new ManualScheduler() });
    const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
    await settle();
    expect(host.room.hold).toBe(true);
    expect(ann.sendChat('back again')).toBe('sent');
    await settle();
    expect(host.room.chat.map(e => [e.id, e.text])).toEqual([[7, 'see you tomorrow'], [8, 'back again']]);
    host.dispose();

    const done = { ...playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'bot', name: 'Bot' }], 0, QUIET), phase: 'finished' as const };
    const h2 = new HostSession({ code: 'ROOMC', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: done, mode: 'takeover', hostSeat: 0, scheduler: new ManualScheduler() });
    const a2 = new ClientSession(h2.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
    await settle();
    expect(a2.sendChat('gg')).toBe('sent');
    await settle();
    expect(h2.room.chat.map(e => e.text)).toEqual(['gg']);
    h2.dispose();
  });
});

function memoryEnd(host: HostSession): ReturnType<typeof memoryPair>[1] {
  const [hostEnd, clientEnd] = memoryPair();
  host.accept(hostEnd);
  return clientEnd;
}
