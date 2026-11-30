// Development page for the turn reminder (not part of the production build). It mounts the real
// reminder (src/ui/reminder/turnReminder.ts) with a short period instead of 45 seconds, and buttons
// for "the game starts / stops waiting for me" and the player's colour, plus the Sound and Turn
// reminder switches of the text view's game menu.
// Run: npx vite, then open /dev/reminder.html (?s=8 sets the period in seconds; default 5;
// ?wait=1 starts waiting at once). Every click or key press counts as input and restarts the time,
// so press a button and then keep your hands off. window.__reminder is the reminder.

import '../src/app/style.css';
import '../src/ui/app.css';
import { h } from '../src/ui/dom';
import { COLORS } from '../src/ui/icons';
import type { SeatColor } from '../src/session/room';
import { SEAT_COLORS } from '../src/session/room';
import { createTurnReminder, type ReminderSource } from '../src/ui/reminder/turnReminder';
import { textFeelItems } from '../src/ui/reminder/textMenu';

declare global {
  interface Window { __reminder?: unknown }
}

const params = new URLSearchParams(location.search);
const periodS = Math.max(1, Number(params.get('s')) || 5);
let waiting = params.get('wait') === '1';
let color: SeatColor | null = 'blue';

const listeners = new Set<() => void>();
const emit = (): void => { for (const fn of [...listeners]) fn(); };
const src: ReminderSource = {
  waiting: () => waiting,
  color: () => (color ? COLORS[color] : null),
  subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
};

const root = document.getElementById('app')!;
document.body.style.cssText = 'font:15px/1.5 system-ui,sans-serif';
const status = h('p', { class: 'muted', style: 'margin:0 16px', attrs: { 'data-state': '1' } });
const switches = h('div', { class: 'tray', style: 'display:flex;flex-direction:column;max-width:320px;margin:16px;padding:6px' });
const drawSwitches = (): void => { switches.replaceChildren(...textFeelItems(false, drawSwitches)); };
drawSwitches();

const tools = h('div', { class: 'row', style: 'padding:0 16px;flex-wrap:wrap;gap:8px' },
  h('button', { class: 'btn btn-gold', attrs: { 'data-wait': 'start' }, onclick: () => { waiting = true; emit(); } }, 'Game starts waiting for me'),
  h('button', { class: 'btn btn-dark', attrs: { 'data-wait': 'stop' }, onclick: () => { waiting = false; emit(); } }, 'Game stops waiting'),
  ...SEAT_COLORS.map(c => h('button', { class: 'btn btn-dark', attrs: { 'data-color': c }, onclick: () => { color = c; } }, c)),
  h('button', { class: 'btn btn-dark', attrs: { 'data-color': 'none' }, onclick: () => { color = null; } }, 'no colour (accent)'));

const head = h('header', { style: 'padding:16px' },
  h('h1', { style: 'margin:0 0 6px;font-size:20px', text: 'Turn reminder dev page' }),
  h('p', { class: 'muted', style: 'margin:0', text: `The reminder comes after ${periodS} s without input here (45 s in the game). Press "Game starts waiting for me", then keep your hands off the page, or switch to another tab and listen.` }));
const area = h('div', { style: 'margin:16px;height:240px;border-radius:12px;background:#1c1c20;display:grid;place-items:center;color:#777', text: 'A stand-in for the game table' });

const reminderRoot = h('div');
root.replaceChildren(head, tools, status, switches, area, reminderRoot);
const reminder = createTurnReminder(reminderRoot, src, { periodMs: periodS * 1000 });
window.__reminder = { reminder, src, setWaiting: (on: boolean) => { waiting = on; emit(); } };

setInterval(() => {
  const c = reminder.clock;
  status.textContent = !c.waiting ? 'Not waiting.'
    : `Waiting. Next reminder in ${Math.max(0, Math.ceil((c.anchor + periodS * 1000 - performance.now()) / 1000))} s · reminders given: ${c.fired} · ${c.showing ? 'shown, waiting for input' : 'not shown'} · title: ${document.title}`;
}, 250);
