// Development page for checking the chat's look without two browsers (not part of the production
// build). A made-up room of four players (one of each colour) and a visitor, with sample messages;
// buttons add a message from someone else, a burst of messages, a long one, 100 at once (the cap),
// one of your own, a right-to-left one, make the host refuse the next message, drop the connection,
// mute, or show the global notice at the bottom (the feed of recent lines stays above it).
// Run: npx vite, then open /dev/chat.html (?open=1 opens the panel, ?empty=1 starts with no messages,
// ?muted=1 starts muted, ?feedms=5000 makes the lines on the screen last 5 seconds instead of 30,
// ?bg=1 puts bright and dark patches behind the lines to judge how they read).
// window.__chat is the fake source.

import '../src/app/style.css';
import '../src/ui/app.css';
import type { ChatEntry, Room } from '../src/session/room';
import { CHAT_CAP, SEAT_COLORS, newLobbyRoom } from '../src/session/room';
import { appendChat, cleanChatText, nextChatId } from '../src/session/chat';
import type { ChatRefusal, ChatSend } from '../src/session/clientSession';
import { chatSlot, createChatDock, type ChatSource } from '../src/ui/chat/chatDock';
import { chatMuted, setChatMuted } from '../src/ui/chat/mutePref';
import { FEED_MS } from '../src/session/chatFeed';
import { h } from '../src/ui/dom';

declare global {
  interface Window { __chat?: unknown }
}

const params = new URLSearchParams(location.search);
const names = ['Ann', 'Bea', 'Cyrus', 'Dee'];
const base = newLobbyRoom('DEVCH', 'Ann');
let room: Room = {
  ...base,
  seats: base.seats.map((s, i) => ({ ...s, kind: 'human' as const, name: names[i]!, color: SEAT_COLORS[i]!, connected: true })),
  waiting: [{ id: 'w1', name: 'Visitor' }],
};
const now = Date.now();
const samples: [number | null, string][] = [
  [1, 'Hello everyone!'], [1, 'Ready when you are.'], [2, 'One moment, getting coffee.'], [null, 'Can I join the next game?'],
  [3, 'Sure, there is room after this one.'], [0, 'Good luck all'],
  [2, 'averyveryveryveryveryveryveryveryverylongwordwithoutanyspacesatallthatmustwrapsomewhere'],
];
if (params.get('empty') !== '1') {
  samples.forEach(([seat, text], i) => {
    room = { ...room, chat: appendChat(room.chat, { id: nextChatId(room.chat), seat, name: seat === null ? 'Visitor' : names[seat]!, text, at: now - (samples.length - i) * 40_000 }) };
  });
}
if (params.get('muted') === '1') setChatMuted(true);

const listeners = new Set<() => void>();
const emit = (): void => { for (const fn of [...listeners]) fn(); };
let connected = true;
let refuseNext: string | null = null;
const refusedListeners = new Set<(r: ChatRefusal) => void>();
const src: ChatSource = {
  chatAvailable: true,
  get chatConnected() { return connected; },
  get room() { return room; },
  get banner() { return connected ? null : { text: 'Lost the connection to the host. Reconnecting… If the host has left, Bea will take over.' }; },
  sendChat(raw: string): ChatSend {
    const text = cleanChatText(raw);
    if (!text) return 'empty';
    if (!connected) return 'offline';
    const code = refuseNext;
    refuseNext = null;
    // As if the room (or the host's refusal) came back from the host.
    setTimeout(() => { if (code) for (const fn of refusedListeners) fn({ code, text }); else add(0, text); }, 150);
    return 'sent';
  },
  isOwnChat: (e: ChatEntry) => e.seat === 0,
  subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  onChatRefused(fn) { refusedListeners.add(fn); return () => { refusedListeners.delete(fn); }; },
};
function add(seat: number | null, text: string): void {
  room = { ...room, chat: appendChat(room.chat, { id: nextChatId(room.chat), seat, name: seat === null ? 'Visitor' : names[seat]!, text, at: Date.now() }) };
  emit();
}

let n = 0;
const root = document.getElementById('app')!;
document.body.style.cssText = 'font:15px/1.5 system-ui,sans-serif';
if (params.get('bg') === '1') {
  // Bright and dark patches, like light pieces and the dark table, under where the lines show.
  document.body.style.background = 'repeating-linear-gradient(90deg, #f4efe6 0 90px, #1d130c 90px 180px, #c9a227 180px 270px, #6d8fbf 270px 360px)';
}
const feedMs = Number(params.get('feedms')) > 0 ? Number(params.get('feedms')) : FEED_MS;
// The global notice (mount.ts), shown and hidden by a button: the lines stay above it.
const notice = h('div', { class: 'toast', attrs: { role: 'status', 'aria-live': 'polite' }, hidden: true }, 'A notice at the bottom of the screen');
const bar = h('header', { class: 'topbar', style: 'padding:16px' },
  h('b', { text: 'Chat dev page' }),
  h('div', { class: 'right' }, chatSlot('top', true), h('button', { class: 'btn btn-quiet' }, 'Leave')));
const tools = h('div', { class: 'row', style: 'padding:0 16px; flex-wrap:wrap' },
  h('button', { class: 'btn btn-dark', onclick: () => add((++n % 3) + 1, `Message ${n} from someone else`) }, 'Message from someone'),
  h('button', { class: 'btn btn-dark', onclick: () => add(null, 'A visitor says hello') }, 'From the visitor'),
  h('button', { class: 'btn btn-dark', onclick: () => add(0, `My own message ${++n} (never on the screen)`) }, 'Message from me'),
  h('button', { class: 'btn btn-dark', onclick: () => { for (let i = 0; i < 5; i++) add((i % 3) + 1, `Burst ${++n}`); } }, 'Burst of 5'),
  h('button', { class: 'btn btn-dark', onclick: () => add(2, 'x'.repeat(40) + ' ' + 'This is a long message that fills most of the two hundred characters allowed, to see how it wraps in the panel and how the line on the screen ends after two rows.') }, 'Long message'),
  h('button', { class: 'btn btn-dark', onclick: () => add(3, 'سلام به همه! بازی خوبی بود 123') }, 'Right-to-left'),
  h('button', { class: 'btn btn-dark', onclick: () => { connected = !connected; emit(); } }, 'Drop / restore connection'),
  h('button', { class: 'btn btn-dark', onclick: () => { for (let i = 0; i < CHAT_CAP; i++) add((i % 4), `Filler message ${++n}: a line of text long enough to wrap onto a second line in the phone panel.`); } }, `Add ${CHAT_CAP}`),
  h('button', { class: 'btn btn-dark', onclick: () => { refuseNext = 'CHAT_TOO_FAST'; } }, 'Host refuses next (too fast)'),
  h('button', { class: 'btn btn-dark', onclick: () => { refuseNext = 'NO_SEAT'; } }, 'Host refuses next (other)'),
  h('button', { class: 'btn btn-dark', onclick: () => setChatMuted(!chatMuted()) }, 'Mute / unmute'),
  h('button', { class: 'btn btn-dark', onclick: () => { notice.hidden = !notice.hidden; } }, 'Notice on / off'));
const help = h('p', { style: 'padding:0 16px; color:var(--text-2)', text: `Lines on the screen last ${feedMs / 1000} s (?feedms= to change). At most 3 on a phone-sized window, 5 on a larger one.` });
const chatRoot = h('div', { class: 'chat-root', id: 'chat-root' });
root.replaceChildren(bar, tools, help, notice, chatRoot);
const dock = createChatDock(chatRoot, src, { feedMs });
if (params.get('open') === '1') dock.setOpen(true);
window.__chat = { src, add, dock };
