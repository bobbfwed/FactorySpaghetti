// The animation, sound and vibration settings in the game menu, and the room's look of
// the board and bot speed (the host chooses them; everyone else sees them).

import type { BotSpeed } from '../../session/pacing';
import type { AnimSpeed } from '../../table/playback';
import { themeInfo, themeOf } from '../../themes';
import { THEME_FAILED } from '../tableTheme';
import { THEME_SETTING_NAME, themePicker } from '../themePicker';
import { h } from '../dom';
import type { Ctx } from './context';
import { movingPortals, setMovingPortals } from '../portalPref';
import { REMINDER_NOTE } from '../reminder/timing';
import { cardsOn, setCardsOn } from './aboutCard';
import { VOICE_KINDS, VOICE_NOTE } from '../voice/kinds';
import { voiceKindSwitch } from '../voice/menuSwitches';

const SPEEDS: readonly [AnimSpeed, string][] = [['off', 'Off'], ['fast', 'Fast'], ['normal', 'Normal']];
const BOT_SPEEDS: readonly [BotSpeed, string][] = [['instant', 'Instant'], ['fast', 'Fast'], ['normal', 'Normal']];

function toggle(label: string, on: boolean, attr: string, flip: () => void): HTMLElement {
  return h('button', {
    class: `item switch-item${on ? ' on' : ''}`, attrs: { role: 'switch', 'aria-checked': String(on), [attr]: '1' },
    onclick: flip,
  }, label, h('span', { class: 'knob' }));
}

/** A switch with a short note under its label (what turning it on costs). */
function noted(label: string, note: string, on: boolean, attr: string, flip: () => void): HTMLElement {
  return h('button', {
    class: `item switch-item noted${on ? ' on' : ''}`, attrs: { role: 'switch', 'aria-checked': String(on), [attr]: '1' },
    onclick: flip,
  }, h('span', { class: 'lb2' }, label, h('small', { text: note })), h('span', { class: 'knob' }));
}

function segmented<T extends string>(label: string, options: readonly [T, string][], value: T, attr: string, pick: (v: T) => void): HTMLElement {
  return h('div', { class: 'tg-feel', attrs: { role: 'group', 'aria-label': label } },
    h('span', { class: 'lbl', text: label }),
    h('div', { class: 'tg-seg', attrs: { role: 'radiogroup', 'aria-label': label } },
      options.map(([v, text]) => h('button', {
        class: `seg${value === v ? ' on' : ''}`, attrs: { role: 'radio', 'aria-checked': String(value === v), [attr]: v },
        onclick: () => pick(v),
      }, text))));
}

/** Menu entries: animation speed, sound, voice and its kinds, vibration (where the device can), turn reminder (online), moving portals, look of the board, bot speed. */
export function feelItems(ctx: Ctx): HTMLElement[] {
  const f = ctx.feel.settings;
  const set = (patch: Parameters<Ctx['feel']['set']>[0]): void => { ctx.feel.set(patch); ctx.redraw(); };
  const items: HTMLElement[] = [
    segmented('Animation', SPEEDS, f.speed, 'data-speed', v => set({ speed: v })),
    toggle('Sound', f.sound, 'data-sound', () => set({ sound: !f.sound })),
    // Spoken prompts (ui/voice), and under it one switch per kind of line (greyed while Voice is off).
    noted('Voice', VOICE_NOTE, f.voice, 'data-voice', () => set({ voice: !f.voice })),
    ...VOICE_KINDS.map(k => voiceKindSwitch(k, f.voice, !f.voiceOff.includes(k), on => set({ voiceOff: on ? f.voiceOff.filter(x => x !== k) : [...f.voiceOff, k] }), 'item switch-item')),
  ];
  if (ctx.feel.canVibrate) items.push(toggle('Vibration', f.vibrate, 'data-vibrate', () => set({ vibrate: !f.vibrate })));
  // The turn reminder (ui/reminder) only ever comes in online games, so its switch is shown only there.
  if (!ctx.ctrl.state.solo) items.push(noted('Turn reminder', REMINDER_NOTE, f.reminder, 'data-reminder', () => set({ reminder: !f.reminder })));
  // Information cards on a tap on the board (aboutCard.ts): for this game on this page only.
  const cards = cardsOn(ctx.ui, ctx.game);
  items.push(noted('Information cards', 'When you tap the board', cards, 'data-aboutcards', () => { setCardsOn(ctx.ui, ctx.game, !cards); ctx.redraw(); }));
  // Remembered on this device (portalPref.ts); takes effect on the table at once.
  const portals = movingPortals();
  items.push(noted('Moving Teleporter portals', 'Uses more battery', portals, 'data-portals', () => { setMovingPortals(!portals); ctx.redraw(); }));
  const host = ctx.ctrl.state.online?.role === 'host';
  const theme = themeOf(ctx.room.settings.theme);
  if (host) {
    items.push(h('div', { class: 'tg-theme' },
      h('span', { class: 'lbl', text: THEME_SETTING_NAME }),
      themePicker(theme, id => { void ctx.ctrl.setTheme(id).then(() => ctx.redraw()); }, ctx.themeFailed ?? undefined),
      ctx.themeFailed ? h('small', { class: 'tg-theme-failed', attrs: { role: 'status' }, text: THEME_FAILED }) : null));
  } else {
    items.push(h('div', { class: 'tg-feel ro' }, h('span', { class: 'lbl', text: THEME_SETTING_NAME }), h('span', { class: 'v', text: `${themeInfo(theme).name} · set by the host` })));
  }
  const bots = ctx.room.seats.some(s => s.kind === 'bot' || s.autopilot);
  const botSpeed = ctx.room.settings.botSpeed;
  if (bots && host) {
    items.push(segmented('Bot speed', BOT_SPEEDS, botSpeed, 'data-botspeed', v => { void ctx.ctrl.setBotSpeed(v).then(() => ctx.redraw()); }));
  } else if (bots) {
    const word = BOT_SPEEDS.find(([v]) => v === botSpeed)?.[1] ?? botSpeed;
    items.push(h('div', { class: 'tg-feel ro' }, h('span', { class: 'lbl', text: 'Bot speed' }), h('span', { class: 'v', text: `${word} · set by the host` })));
  }
  return items;
}
