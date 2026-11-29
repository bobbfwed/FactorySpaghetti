// Chat in saves: device saves and save files keep the whole chat (up to 40); a save link carries
// only the newest few (LINK_CHAT_MAX, LINK_CHAT_CHARS); a save from before chat loads with none.

import { describe, it, expect } from 'vitest';
import type { ChatEntry, Room } from '../room';
import { CHAT_CAP } from '../room';
import {
  LINK_CHAT_CHARS, LINK_CHAT_MAX, linkChat, packLink, packSaveFile, parseSaveFile, readSaveFile, serializeSaveFile, toSave, unpackLink, validateSave,
} from '../save';
import { chatLength } from '../chat';
import { memoryStore, saveKey, writeSave } from '../store';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import { ManualScheduler, findState, playingRoom, settle } from './helpers';

const META = { savedAt: 1_800_000_000_000, app: '0.1.10+abcdef0' };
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
    const short = chatOf(40, i => `m${i}`);
    expect(linkChat(short)).toEqual(short.slice(-LINK_CHAT_MAX));
    const long = chatOf(40, i => `${i}`.padEnd(200, 'x'));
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

  it('a save from before chat (no chat field) loads with an empty chat, as a file and as a link', async () => {
    const save = toSave(base(), { savedAt: 1, app: '0.1.9+abc1234' });
    const oldRoom: Partial<Room> = { ...save.room };
    delete oldRoom.chat;
    const old = { ...save, room: oldRoom };
    expect(validateSave(JSON.parse(JSON.stringify(old))).room.chat).toEqual([]);
    expect(parseSaveFile(JSON.stringify(old)).room.chat).toEqual([]);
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
