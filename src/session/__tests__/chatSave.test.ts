// Chat in saves: device saves and save files keep the whole chat (up to CHAT_CAP, 100); a save link
// carries only the newest few (LINK_CHAT_MAX, LINK_CHAT_CHARS); a save from before chat loads with
// none, and a save from when the room kept only 40 loads unchanged.

import { describe, it, expect } from 'vitest';
import type { ChatEntry, Room } from '../room';
import { CHAT_CAP, CHAT_TEXT_MAX } from '../room';
import {
  LINK_CHAT_CHARS, LINK_CHAT_MAX, MAX_SAVE_BYTES, linkChat, packLink, packSaveFile, parseSaveFile, readSaveFile, serializeSaveFile, toSave, unpackLink, validateSave,
} from '../save';
import { chatLength, normalizeChat } from '../chat';
import { MAX_MESSAGE_BYTES, utf8Length } from '../../net/chunk';
import { memoryStore, saveKey, writeSave } from '../store';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import { ManualScheduler, findState, playingRoom, settle } from './helpers';

const META = { savedAt: 1_800_000_000_000, app: '0.2.0+abcdef0' };
const game = findState(2, s => s.phase === 'actions' && s.round >= 2);
const base = (): Room => playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0);

function chatOf(n: number, text: (i: number) => string = i => `message number ${i}`): ChatEntry[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1, seat: i % 3 === 2 ? null : i % 2, name: i % 3 === 2 ? 'Visitor' : ['Ann', 'Bea'][i % 2]!, text: text(i + 1), at: META.savedAt - 60_000 + i * 1_500,
  }));
}

describe('linkChat', () => {
  it('keeps the newest messages: at most 10, and at most 600 characters of text', () => {
    expect(linkChat([])).toEqual([]);
    const short = chatOf(CHAT_CAP, i => `m${i}`);
    expect(linkChat(short)).toEqual(short.slice(-LINK_CHAT_MAX));
    const long = chatOf(CHAT_CAP, i => `${i}`.padEnd(200, 'x'));
    const tail = linkChat(long);
    expect(tail).toEqual(long.slice(-3)); // 3 × 200 = 600
    expect(tail.reduce((n, e) => n + chatLength(e.text), 0)).toBeLessThanOrEqual(LINK_CHAT_CHARS);
    // Characters, not UTF-16 units: 200 two-unit characters count 200.
    const wide = chatOf(5, () => String.fromCodePoint(0x1f3ed).repeat(200));
    expect(linkChat(wide)).toHaveLength(3);
  });
});

describe('chat in saves', () => {
  it('a save file and a device save keep the whole chat; a link carries only the trimmed tail', async () => {
    const chat = chatOf(CHAT_CAP, i => `hello ${i} — ${'ü'.repeat(i)}`);
    const room: Room = { ...base(), chat };
    const save = toSave(room, META);
    expect(save.room.chat).toEqual(chat);
    expect(parseSaveFile(serializeSaveFile(save)).room.chat).toEqual(chat);
    expect((await readSaveFile(await packSaveFile(save))).room.chat).toEqual(chat);
    const store = memoryStore();
    expect(writeSave(store, room, META)).toBe(true);
    expect(parseSaveFile(store.get(saveKey(room.code))!).room.chat).toEqual(chat);

    const forLink = toSave(room, META, { forLink: true });
    expect(forLink.room.chat).toEqual(linkChat(chat));
    expect(forLink.room.chat.length).toBeGreaterThan(0);
    expect(forLink.room.chat.length).toBeLessThanOrEqual(LINK_CHAT_MAX);
    const link = await packLink(forLink);
    expect(link.startsWith('v2.')).toBe(true); // the compact form holds the chat
    const back = await unpackLink(link);
    expect(back.room.chat).toEqual(linkChat(chat));
    expect(JSON.stringify(back)).toBe(JSON.stringify(forLink));
  });

  // Saves from before chat (0.1.9) no longer load (SAVES_BROKEN_THROUGH); a room without the field still reads.
  it('a save without a chat field (the shape from before chat) loads with an empty chat', async () => {
    const save = toSave(base(), { savedAt: 1, app: '0.2.0+abc1234' });
    const oldRoom: Partial<Room> = { ...save.room };
    delete oldRoom.chat;
    const old = { ...save, room: oldRoom };
    expect(validateSave(JSON.parse(JSON.stringify(old))).room.chat).toEqual([]);
    expect(parseSaveFile(JSON.stringify(old)).room.chat).toEqual([]);
  });

  it('a save with only 40 messages (as rooms kept before) loads unchanged, and the resumed room then keeps up to 100', async () => {
    // The format did not change with the cap of 100 (app 0.1.10 kept 40).
    const old40 = chatOf(40, i => `old ${i}`);
    const save = toSave({ ...base(), chat: old40 }, { savedAt: 1, app: '0.2.0+abc1234' });
    expect(validateSave(JSON.parse(JSON.stringify(save))).room.chat).toEqual(old40);
    expect(parseSaveFile(serializeSaveFile(save)).room.chat).toEqual(old40);
    expect((await readSaveFile(await packSaveFile(save))).room.chat).toEqual(old40);
    const link = toSave({ ...base(), chat: old40 }, { savedAt: 1, app: '0.2.0+abc1234' }, { forLink: true });
    expect((await unpackLink(await packLink(link))).room.chat).toEqual(old40.slice(-LINK_CHAT_MAX));

    // Resumed by a host: the old 40 stay, new messages are added until the room holds CHAT_CAP.
    const sched = new ManualScheduler();
    const room = playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait' });
    const host = new HostSession({
      code: 'OLDCH', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: { ...room, chat: parseSaveFile(serializeSaveFile(save)).room.chat },
      mode: 'takeover', hostSeat: 0, scheduler: sched, store: memoryStore(),
    });
    const me = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789', now: (): number => sched.t });
    await settle();
    expect(host.room.chat).toEqual(old40);
    const more = CHAT_CAP - 40 + 5;
    for (let i = 1; i <= more; i++) {
      sched.t += 2_500; // 4 in any 10 s: within the limit
      expect(me.sendChat(`new ${i}`)).toBe('sent');
      await settle();
    }
    expect(host.room.chat).toHaveLength(CHAT_CAP);
    expect(host.room.chat[0]).toMatchObject({ id: 6, text: 'old 6' });
    expect(host.room.chat.at(-1)).toMatchObject({ id: 40 + more, text: `new ${more}` });
    host.dispose();
  }, 30_000); // 65 messages through the host, each settled

  it('a full chat of the longest, widest messages fits a room message and a save (worst case in bytes)', () => {
    // 200 characters outside the basic plane (4 bytes each in UTF-8, the most a cleaned text takes),
    // a 40-character name of the same, visitor entries (seat null), large ids and times.
    const wide = String.fromCodePoint(0x1f3ed);
    const chat: ChatEntry[] = Array.from({ length: CHAT_CAP }, (_, i) => ({
      id: 1_000_000 + i, seat: null, name: wide.repeat(40), text: wide.repeat(CHAT_TEXT_MAX), at: 4_102_444_800_000 + i,
    }));
    const room: Room = { ...base(), chat };
    expect(normalizeChat(JSON.parse(JSON.stringify(chat)), 2)).toEqual(chat);
    const chatBytes = utf8Length(JSON.stringify(chat));
    const roomBytes = utf8Length(JSON.stringify(room));
    // eslint-disable-next-line no-console
    console.log(`worst-case chat: ${CHAT_CAP} messages, ${chatBytes} bytes of JSON; the room with it ${roomBytes} bytes (room message limit ${MAX_MESSAGE_BYTES}, save limit ${MAX_SAVE_BYTES})`);
    expect(chatBytes).toBeLessThan(110_000);
    expect(roomBytes).toBeLessThan(MAX_MESSAGE_BYTES / 16);
    const file = serializeSaveFile(toSave(room, META));
    expect(utf8Length(file)).toBeLessThan(MAX_SAVE_BYTES / 8);
    expect(parseSaveFile(file).room.chat).toEqual(chat);
    const store = memoryStore();
    expect(writeSave(store, room, META)).toBe(true);
    expect(parseSaveFile(store.get(saveKey(room.code))!).room.chat).toEqual(chat);
  });

  it('solo games never have chat: their saves carry an empty chat', async () => {
    const store = memoryStore();
    const sched = new ManualScheduler();
    const room = { ...playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'bot', name: 'Hard Bot' }], 0, { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0 }) };
    const host = new HostSession({ code: 'SOLOA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched, store });
    const me = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
    await settle();
    await me.sync();
    expect(parseSaveFile(store.get(saveKey('SOLOA'))!).room.chat).toEqual([]);
    host.dispose();
  });

  it('a host saving during a game keeps chat messages in the device save', async () => {
    const store = memoryStore();
    const sched = new ManualScheduler();
    const room = playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, { factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait' });
    const host = new HostSession({ code: 'SAVEA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched, store });
    const me = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
    await settle();
    expect(me.sendChat('saved with the game')).toBe('sent');
    await settle();
    expect(parseSaveFile(store.get(saveKey('SAVEA'))!).room.chat.map(e => e.text)).toEqual(['saved with the game']);
    host.dispose();
  });
});
