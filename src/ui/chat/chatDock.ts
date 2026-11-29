// The chat: one button, one panel and one toast, made once and kept for the whole visit. The views
// are rebuilt on every change (the lobby whole, the game per frame); a text field rebuilt with them
// would lose its focus, its draft and, on a phone, the on-screen keyboard. So the panel and the toast
// live in their own layer (#chat-root, made once by mount.ts) and are updated in place: new messages
// are appended, the badge changes, and the input is never made again.
//
// The button is the same element on every screen. A view marks where it goes with an empty slot
// (chatSlot(): a <span data-keep> that redraws leave alone); the dock moves the button into the slot
// of the screen on show, and floats it at the top right when a screen has no slot.
//
// Shown on the screens of an online room (lobby, resume lobby, table and text game views, game
// over); hidden in solo games, on the start menu and in the replay viewer (ChatSource.chatAvailable).

import './chat.css';
import type { ChatSend } from '../../session/clientSession';
import type { ChatEntry, Room } from '../../session/room';
import { ChatUnread } from '../../session/chatUnread';
import { h } from '../dom';
import { icon } from '../icons';
import { chatMuted, onChatMuteChange, setChatMuted } from './mutePref';
import { TOO_FAST_TEXT, badgeText, chatButtonLabel, chatTime, senderColor, sharesNameLine, toastText } from './chatText';

/** What the chat needs from the app (AppController has all of it). */
export interface ChatSource {
  readonly chatAvailable: boolean;
  readonly chatConnected: boolean;
  readonly room: Room | null;
  readonly banner: { text: string } | null;
  sendChat(text: string): ChatSend;
  isOwnChat(e: ChatEntry): boolean;
  subscribe(fn: () => void): () => void;
}

export interface ChatDock {
  /** Look at the source again (mount.ts calls it after every redraw; the dock also listens itself). */
  update(): void;
  /** Open or close the panel (for dev pages and checks). */
  setOpen(open: boolean): void;
}

const SLOT_CLASS = 'chat-slot';
const TOAST_MS = 4000;
const TOO_FAST_MS = 3500;
/** How close to the end of the list counts as "at the newest message". */
const BOTTOM_SLACK = 24;

/**
 * The place a view keeps for the chat button. `wide`: room for the word "Chat" beside the icon
 * (where the screen is wide enough). Redraws keep it as it is (data-keep), with the button in it.
 */
export function chatSlot(where: string, wide = false): HTMLElement {
  return h('span', { class: `${SLOT_CLASS}${wide ? ' wide' : ''}`, attrs: { 'data-keep': `chat-${where}`, 'data-chat-slot': where } });
}

export function createChatDock(root: HTMLElement, src: ChatSource): ChatDock {
  const unread = new ChatUnread();
  let open = false;
  let muted = chatMuted();
  let lastCode: string | null = null;
  let shown: ChatEntry[] = [];
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  let tooFastTimer: ReturnType<typeof setTimeout> | null = null;
  let frame = 0;

  // ── The button ────────────────────────────────────────────────────────────────────
  const badge = h('span', { class: 'chat-badge', attrs: { 'aria-hidden': 'true' }, hidden: true });
  const mutedMark = h('span', { class: 'chat-muted-mark', attrs: { 'aria-hidden': 'true' }, hidden: true }, icon('chatOff'));
  const button = h('button', {
    class: 'chat-btn', title: 'Chat',
    attrs: { 'aria-expanded': 'false', 'aria-controls': 'chat-panel', 'aria-label': 'Chat' },
    onclick: () => setOpen(!open),
  }, icon('chat'), h('span', { class: 'chat-btn-label', text: 'Chat' }), badge, mutedMark);

  // ── The panel ─────────────────────────────────────────────────────────────────────
  const muteBtn = h('button', {
    class: 'chat-mute', attrs: { 'aria-pressed': String(muted) },
    title: 'No toast and no unread count for new messages on this device',
    onclick: () => setChatMuted(!muted),
  }, h('span', { class: 'knob', attrs: { 'aria-hidden': 'true' } }), 'Mute');
  const closeBtn = h('button', { class: 'chat-close', title: 'Close', attrs: { 'aria-label': 'Close the chat' }, onclick: () => setOpen(false) }, icon('cross'));
  const empty = h('p', { class: 'chat-empty', text: 'No messages yet.' });
  const list = h('div', { class: 'chat-list', attrs: { role: 'log', 'aria-live': 'polite', 'aria-label': 'Chat messages', tabindex: '0' } });
  const jump = h('button', { class: 'chat-jump', hidden: true, onclick: () => { toBottom(); markRead(); } }, 'New messages');
  const status = h('div', { class: 'chat-status', attrs: { role: 'status' }, hidden: true });
  const input = h('input', {
    class: 'chat-input', type: 'text', placeholder: 'Message everyone',
    attrs: { maxlength: '200', enterkeyhint: 'send', autocomplete: 'off', autocorrect: 'on', spellcheck: 'true', 'aria-label': 'Message everyone' },
  });
  const sendBtn = h('button', { class: 'chat-send', onclick: () => send() }, 'Send');
  const panel = h('section', {
    class: 'chat-panel', id: 'chat-panel', hidden: true,
    attrs: { role: 'region', 'aria-label': 'Chat' },
  },
  h('header', { class: 'chat-head' }, h('b', { class: 'chat-title', text: 'Chat' }), muteBtn, closeBtn),
  h('div', { class: 'chat-body' }, empty, list, jump),
  status,
  h('div', { class: 'chat-row' }, input, sendBtn));

  // ── The toast ─────────────────────────────────────────────────────────────────────
  const toastName = h('b', { class: 'chat-toast-name' });
  const toastBody = h('span', { class: 'chat-toast-text' });
  const toast = h('button', {
    class: 'chat-toast', hidden: true, attrs: { 'aria-label': 'Open the chat' },
    onclick: () => setOpen(true),
  }, icon('chat'), h('span', { class: 'chat-toast-line' }, toastName, toastBody));

  const floatHome = h('div', { class: 'chat-float' });
  root.replaceChildren(floatHome, toast, panel);
  root.hidden = true;

  // ── Events stay in the chat ───────────────────────────────────────────────────────
  // Nothing done in the panel or on the toast reaches the table behind (picking, camera) or the
  // game's keyboard shortcuts; Escape in the chat closes the chat and nothing else.
  for (const el of [panel, toast]) {
    for (const type of ['pointerdown', 'pointerup', 'click', 'wheel', 'touchstart', 'touchmove', 'contextmenu']) {
      el.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    }
  }
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); button.focus({ preventScroll: true }); }
    e.stopPropagation();
  };
  panel.addEventListener('keydown', onKey);
  button.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); }
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(); }
  });
  // Pressing Send must not take the focus (and the phone keyboard) away from the text field.
  sendBtn.addEventListener('pointerdown', (e) => { if (document.activeElement === input) e.preventDefault(); });
  list.addEventListener('scroll', () => {
    if (atBottom()) { jump.hidden = true; if (open) markRead(); }
  }, { passive: true });

  // ── Behaviour ─────────────────────────────────────────────────────────────────────

  function send(): void {
    if (input.disabled) return;
    const res = src.sendChat(input.value);
    if (res === 'sent' || res === 'empty') input.value = '';
    if (res === 'too-fast') showTooFast();
    input.focus({ preventScroll: true });
  }

  function showTooFast(): void {
    status.textContent = TOO_FAST_TEXT;
    status.hidden = false;
    status.classList.add('warn');
    if (tooFastTimer) clearTimeout(tooFastTimer);
    tooFastTimer = setTimeout(() => { tooFastTimer = null; status.classList.remove('warn'); refreshInput(); }, TOO_FAST_MS);
  }

  function setOpen(next: boolean): void {
    if (next && !src.chatAvailable) return;
    if (open === next) return;
    open = next;
    panel.hidden = !open;
    button.classList.toggle('open', open);
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      hideToast();
      toBottom();
      markRead();
      place();
      // A phone keyboard opens only when the player taps the field; elsewhere it is ready to type in.
      if (!coarsePointer()) input.focus({ preventScroll: true });
    } else if (panel.contains(document.activeElement)) {
      button.focus({ preventScroll: true });
    }
    refreshButton();
  }

  function markRead(): void {
    unread.markRead(src.room?.chat ?? []);
    jump.hidden = true;
    refreshButton();
  }

  function atBottom(): boolean {
    return list.scrollHeight - list.scrollTop - list.clientHeight <= BOTTOM_SLACK;
  }

  function toBottom(): void {
    list.scrollTop = list.scrollHeight;
  }

  function hideToast(): void {
    toast.hidden = true;
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
  }

  function showToast(e: ChatEntry): void {
    const color = senderColor(src.room, e);
    toastName.textContent = `${e.name}: `;
    toastName.style.color = color ?? '';
    toastBody.textContent = toastText(e.text);
    toast.hidden = false;
    placeToast();
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastTimer = null; toast.hidden = true; }, TOAST_MS);
  }

  function refreshButton(): void {
    const chat = src.room?.chat ?? [];
    const count = muted ? 0 : unread.count(chat, (e) => src.isOwnChat(e));
    badge.textContent = badgeText(count);
    badge.hidden = muted || count === 0;
    mutedMark.hidden = !muted;
    button.classList.toggle('muted', muted);
    button.setAttribute('aria-label', chatButtonLabel(count, muted, open));
    muteBtn.setAttribute('aria-pressed', String(muted));
    muteBtn.classList.toggle('on', muted);
  }

  function refreshInput(): void {
    const connected = src.chatConnected;
    input.disabled = !connected;
    sendBtn.disabled = !connected;
    if (tooFastTimer && connected) return; // the "too quickly" line stays for its few seconds
    const text = connected ? '' : src.banner?.text ?? 'Not connected to the host.';
    status.textContent = text;
    status.hidden = !text;
  }

  /** One message as a list item: the sender's name in their colour (unless it shares the line above), the text, the time. */
  function messageEl(e: ChatEntry, prev: ChatEntry | undefined, room: Room | null): HTMLElement {
    const own = src.isOwnChat(e);
    const cont = sharesNameLine(prev, e);
    const color = senderColor(room, e);
    const name = cont ? null : h('div', { class: `chat-name${color ? '' : ' visitor'}`, text: own ? `${e.name} (you)` : e.name, ...(color ? { style: `color:${color}` } : {}) });
    return h('div', { class: `chat-msg${cont ? ' cont' : ''}${own ? ' own' : ''}`, attrs: { 'data-id': String(e.id) } },
      name,
      h('div', { class: 'chat-line' }, h('span', { class: 'chat-text', text: e.text }), h('time', { class: 'chat-time', text: chatTime(e.at) })));
  }

  /** Bring the list in step with the room: append new messages; rebuild only when older ones left or the room changed. */
  function syncList(room: Room | null, chat: readonly ChatEntry[]): boolean {
    const wasBottom = atBottom();
    const prevLast = shown[shown.length - 1]?.id ?? 0;
    const sameStart = shown.length === 0 || chat.length === 0 || (chat[0]!.id === shown[0]!.id);
    const grows = chat.length >= shown.length && sameStart && shown.every((e, i) => chat[i]?.id === e.id);
    let added = false;
    if (grows) {
      for (let i = shown.length; i < chat.length; i++) {
        list.appendChild(messageEl(chat[i]!, chat[i - 1], room));
        added = true;
      }
    } else {
      list.replaceChildren(...chat.map((e, i) => messageEl(e, chat[i - 1], room)));
      added = (chat[chat.length - 1]?.id ?? 0) > prevLast;
    }
    shown = [...chat];
    empty.hidden = chat.length > 0;
    if (added) {
      if (wasBottom || !open) toBottom();
      else jump.hidden = false;
    }
    return added && wasBottom;
  }

  function update(): void {
    frame = 0;
    const available = src.chatAvailable;
    const room = src.room;
    root.hidden = !available;
    if (!available || !room) {
      if (open) setOpen(false);
      hideToast();
      if (!available) { unread.reset(); lastCode = null; shown = []; list.replaceChildren(); empty.hidden = false; }
      button.remove();
      return;
    }
    if (room.code !== lastCode) {
      // Another room: start its list afresh (its messages so far count as read).
      lastCode = room.code;
      shown = [];
      list.replaceChildren();
    }
    const chat = room.chat ?? [];
    const fresh = unread.observe(room.code, chat, (e) => src.isOwnChat(e));
    const stuck = syncList(room, chat);
    if (open && stuck) markRead();
    if (fresh.length > 0 && !open && !muted) showToast(fresh[fresh.length - 1]!);
    refreshInput();
    refreshButton();
    place();
  }

  // ── Where things go ───────────────────────────────────────────────────────────────

  /** The button into the current screen's slot (or floating at the top right when there is none). */
  function placeButton(): void {
    const slots = [...document.querySelectorAll<HTMLElement>(`.${SLOT_CLASS}`)].filter(s => !root.contains(s) && s.isConnected);
    // The last slot in the page is the current screen's (a screen being replaced may still hold one).
    const slot = slots[slots.length - 1] ?? null;
    const home = slot ?? floatHome;
    if (button.parentElement !== home) home.appendChild(button);
    floatHome.hidden = slot !== null;
  }

  function coarsePointer(): boolean {
    try { return matchMedia('(pointer: coarse)').matches; } catch { return false; }
  }

  /** The visible part of the page (the part above a phone's on-screen keyboard). */
  function viewport(): { top: number; height: number; width: number } {
    const vv = window.visualViewport;
    return vv ? { top: vv.offsetTop, height: vv.height, width: vv.width } : { top: 0, height: window.innerHeight, width: window.innerWidth };
  }

  function phoneLayout(): boolean {
    return Math.min(window.innerWidth, window.innerHeight) < 500;
  }

  function placePanel(): void {
    if (!open) return;
    const vp = viewport();
    const s = panel.style;
    if (phoneLayout()) {
      // A sheet across the width, about 60% of the visible height, its input row above the keyboard.
      const height = Math.min(vp.height - 8, Math.max(220, Math.round(vp.height * 0.6)));
      const bottom = Math.max(0, window.innerHeight - (vp.top + vp.height));
      panel.classList.add('sheet');
      s.left = '0px'; s.right = '0px'; s.width = ''; s.top = ''; s.maxHeight = '';
      s.bottom = `${bottom}px`;
      s.height = `${height}px`;
      return;
    }
    // A floating panel near the button, above the turn bar.
    panel.classList.remove('sheet');
    const b = button.getBoundingClientRect();
    const visible = b.width > 0 && b.bottom > 0 && b.top < vp.height;
    const top = visible ? Math.round(b.bottom + 8) : 16;
    const turnBar = document.querySelector('.tg-turnbar')?.getBoundingClientRect();
    const limit = turnBar && turnBar.top > top + 160 ? turnBar.top - 8 : vp.height - 16;
    const width = Math.min(340, vp.width - 16);
    const right = visible ? Math.max(8, Math.round(window.innerWidth - b.right)) : 16;
    s.left = ''; s.bottom = ''; s.height = '';
    s.right = `${Math.min(right, window.innerWidth - width - 8)}px`;
    s.top = `${top}px`;
    s.width = `${width}px`;
    s.maxHeight = `${Math.max(200, Math.min(Math.round(vp.height * 0.6), limit - top))}px`;
  }

  /**
   * The toast: on the phone table over the row of player chips (between the menu and chat buttons),
   * clear of the turn order, the roll and the round buttons below it; elsewhere under the top of the
   * screen (below the text view's sticky bar and the desktop seat plates), never at the bottom where
   * the notice toast and the turn bar are.
   */
  function placeToast(): void {
    if (toast.hidden) return;
    const s = toast.style;
    s.left = ''; s.right = ''; s.top = ''; s.width = ''; s.transform = ''; s.height = '';
    const row = document.querySelector('.tg-hud.phone .tg-toprow');
    const menu = document.querySelector('.tg-hud.phone .tg-menubtn');
    if (row && menu) {
      const r = row.getBoundingClientRect();
      const m = menu.getBoundingClientRect();
      const b = button.getBoundingClientRect();
      const right = b.width > 0 ? b.left - 6 : r.right;
      toast.classList.add('over-chips');
      s.top = `${Math.round(r.top)}px`;
      s.height = `${Math.round(r.height)}px`;
      s.left = `${Math.round(m.right + 6)}px`;
      s.width = `${Math.max(120, Math.round(right - m.right - 12))}px`;
      return;
    }
    toast.classList.remove('over-chips');
    let top = 8;
    const b = button.getBoundingClientRect();
    if (b.width > 0 && b.bottom > 0) top = b.bottom + 8;
    for (const sel of ['.gb-wrap', '.tg-hud.desk .tg-seats']) {
      const el = document.querySelector(sel);
      if (el) top = Math.max(top, el.getBoundingClientRect().bottom + 8);
    }
    s.top = `${Math.round(top)}px`;
    s.left = '50%';
    s.transform = 'translateX(-50%)';
  }

  function place(): void {
    placeButton();
    placePanel();
    placeToast();
  }

  const schedule = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(update);
  };

  src.subscribe(schedule);
  onChatMuteChange(() => { muted = chatMuted(); if (muted) hideToast(); refreshButton(); });
  window.addEventListener('resize', () => place());
  window.visualViewport?.addEventListener('resize', () => placePanel());
  window.visualViewport?.addEventListener('scroll', () => placePanel());
  // The game redraws on its own clock; when a redraw took the button's slot away or made a new one,
  // put the button back where it belongs.
  new MutationObserver(() => {
    const inSlot = button.parentElement?.classList.contains(SLOT_CLASS) && button.isConnected;
    const slotCount = document.querySelectorAll(`.${SLOT_CLASS}`).length;
    if (src.chatAvailable && (!button.isConnected || (!inSlot && slotCount > 0))) placeButton();
  }).observe(document.body, { childList: true, subtree: true });

  update();
  return { update: schedule, setOpen };
}
