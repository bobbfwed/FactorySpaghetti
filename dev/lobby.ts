// Development page for checking the room lobby without two devices (not part of the production
// build): a made-up room seen as the host, as a guest with a seat, or as a visitor without one, and
// a saved game waiting to continue (resuming). The views share one room, so a setting the host
// changes shows at once in the guest's and the visitor's summary.
// Run: npx vite, then open /dev/lobby.html. ?as=host|guest|visitor picks the viewer, ?resume=1 shows
// the saved game, ?hold=0 a saved game the host can no longer change, ?chat=1 adds the chat with
// three lines from others on the screen. window.__lobby has the room.

import '../src/app/style.css';
import '../src/ui/app.css';
import type { AppController } from '../src/app/controller';
import type { ChatEntry, Room, RoomSettings } from '../src/session/room';
import { SEAT_COLORS, newLobbyRoom } from '../src/session/room';
import { appendChat, nextChatId } from '../src/session/chat';
import { createChatDock, type ChatSource } from '../src/ui/chat/chatDock';
import { botSpeedOf, type BotSpeed } from '../src/session/pacing';
import { lobbyView } from '../src/ui/lobbyView';
import { h } from '../src/ui/dom';
import type { PlayerCount } from '../src/engine/config';
import type { ThemeId } from '../src/themes';

declare global {
  interface Window { __lobby?: unknown }
}

type Viewer = 'host' | 'guest' | 'visitor';
const params = new URLSearchParams(location.search);
let viewer: Viewer = (['host', 'guest', 'visitor'] as const).find(v => v === params.get('as')) ?? 'host';
let resuming = params.get('resume') === '1';
const hold = params.get('hold') !== '0';

// ?players=2..6 (default 4).
const base = newLobbyRoom('DEVLB', 'Ann', { ...newLobbyRoom('X', 'X').settings, playerCount: Math.min(6, Math.max(2, Number(params.get('players') ?? 4))) as PlayerCount });
let room: Room = {
  ...base,
  seats: base.seats.map((s, i) => i === 0 ? { ...s, connected: true, ready: true }
    : i === 1 ? { ...s, kind: 'human' as const, name: 'Bea', color: SEAT_COLORS[i]!, connected: true, ready: false }
    : i === 2 ? { ...s, kind: 'bot' as const, name: 'Cyrus', botId: null, ready: true }
    : s),
  waiting: [{ id: 'w1', name: 'Visitor' }],
};

/** The room as each view sees it: the lobby, or the same room as a saved game on hold. */
const shown = (): Room => resuming
  ? { ...room, phase: 'playing', hold, seats: room.seats.map(s => s.index === 1 ? { ...s, connected: false } : s) }
  : room;
const mySeat = (): number | null => viewer === 'host' ? 0 : viewer === 'guest' ? 1 : null;

const listeners = new Set<() => void>();
const changed = (): void => { for (const fn of [...listeners]) fn(); };
const configure = (patch: Partial<RoomSettings>): Promise<boolean> => {
  const settings = { ...room.settings, ...patch };
  // As the host session does: one seat per player (extra seats open, cut seats go).
  const seats = Array.from({ length: settings.playerCount }, (_, i) => room.seats[i] ?? { ...base.seats[i]!, index: i });
  room = { ...room, settings, seats };
  changed();
  return Promise.resolve(true);
};
const noop = (): Promise<boolean> => Promise.resolve(true);

// Only what the lobby reads; everything else does nothing.
const ctrl = {
  get room() { return shown(); },
  get mySeat() { return mySeat(); },
  get state() {
    return {
      solo: false, busy: null, error: null,
      online: { code: room.code, status: 'online', role: viewer === 'host' ? 'host' : 'client' },
    };
  },
  chatAvailable: false,
  banner: null,
  configure,
  setBotSpeed: (v: BotSpeed) => configure({ botSpeed: v }),
  setTheme: (theme: ThemeId) => configure({ theme }),
  setBotKind: noop, setBotLevel: noop, seatToBot: noop, openSeat: noop, kick: noop, assign: noop, setColor: noop,
  setReady: noop, start: noop, continueGame: noop, copyInvite: noop, copySaveLink: noop,
  leave: () => undefined, dismissError: () => undefined,
} as unknown as AppController;

// ?chat=1: the chat as in the app, and three lines from others shown on the screen over the seat
// list (the "3 chat lines" button adds three more). They stay 10 minutes (?feedms= to change).
const withChat = params.get('chat') === '1';
const chatLines = (): void => {
  const from: [number | null, string][] = [[1, 'Ready in a minute, just getting coffee.'], [2, 'Cyrus here, good luck all!'], [null, 'Can I take the open seat?']];
  for (const [seat, text] of from) {
    const name = seat === null ? 'Visitor' : room.seats[seat]?.name || 'Player';
    room = { ...room, chat: appendChat(room.chat, { id: nextChatId(room.chat), seat, name, text, at: Date.now() }) };
  }
  changed();
};
if (withChat) (ctrl as unknown as { chatAvailable: boolean }).chatAvailable = true;

const view = lobbyView(ctrl);
listeners.add(() => view.update());

const tabs = h('div', { class: 'row', style: 'padding:12px 16px 0;gap:8px;flex-wrap:wrap' });
function drawTabs(): void {
  const tab = (label: string, on: boolean, go: () => void): HTMLElement =>
    h('button', { class: `btn ${on ? 'btn-gold' : 'btn-dark'}`, attrs: { 'aria-pressed': String(on) }, onclick: () => { go(); drawTabs(); changed(); } }, label);
  tabs.replaceChildren(
    tab('Host', viewer === 'host', () => { viewer = 'host'; }),
    tab('Guest (Bea)', viewer === 'guest', () => { viewer = 'guest'; }),
    tab('Visitor', viewer === 'visitor', () => { viewer = 'visitor'; }),
    tab(resuming ? 'Saved game: on' : 'Saved game: off', resuming, () => { resuming = !resuming; }),
    h('button', {
      class: 'btn btn-quiet',
      title: 'Change the settings as if the host did (to see the summary follow)',
      onclick: () => {
        const st = room.settings;
        const speeds: BotSpeed[] = ['instant', 'fast', 'normal'];
        void configure({
          playerCount: st.playerCount === 4 ? 2 : (st.playerCount + 1) as 3 | 4,
          botSpeed: speeds[(speeds.indexOf(botSpeedOf(st)) + 1) % 3]!,
          awayPolicy: st.awayPolicy === 'bot' ? 'wait' : 'bot',
          awayGraceMs: st.awayGraceMs === 60_000 ? 0 : 60_000,
          roundEndTimeoutMs: st.roundEndTimeoutMs > 0 ? 0 : 40_000,
        });
      },
    }, 'Host changes settings'),
    ...(withChat ? [h('button', { class: 'btn btn-dark', onclick: chatLines }, '3 chat lines')] : []));
}
drawTabs();
document.getElementById('app')!.replaceChildren(tabs, view.el);
view.update();
if (withChat) {
  const chatRoot = h('div', { class: 'chat-root', id: 'chat-root' });
  document.body.appendChild(chatRoot);
  const src: ChatSource = {
    chatAvailable: true,
    chatConnected: true,
    get room() { return shown(); },
    banner: null,
    sendChat: () => 'offline',
    isOwnChat: (e: ChatEntry) => e.seat === mySeat(),
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
  const feedMs = Number(params.get('feedms')) > 0 ? Number(params.get('feedms')) : 600_000;
  const dock = createChatDock(chatRoot, src, { feedMs });
  listeners.add(() => dock.update());
  setTimeout(chatLines, 300);
}
window.__lobby = { get room() { return room; }, configure };
