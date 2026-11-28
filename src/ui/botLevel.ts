// The host's choice of bot level (Easy, Medium, Hard) for a seat a bot plays: the lobby's seat
// cards and solo set-up, and the seat details during a game. One component, one set of words
// (bots/registry.ts BOT_TYPES), so the two never drift apart.

import type { BotType } from '../bots/registry';
import { BOT_TYPES, botById } from '../bots/registry';
import { botChoices } from '../app/lobby';
import type { Seat } from '../session/room';
import { seatBotId } from '../session/room';
import { actionButton, h } from './dom';

/** "Medium Bot" → "Medium" on the level buttons (the seat's name and meta line say "Bot"). */
export const levelWord = (label: string): string => label.replace(/ Bot$/, '');

/**
 * Easy, Medium, Hard as three buttons (44 px touch targets), the current one lit; `pick` gets
 * the id of a level that is not the current one. A seat of an older saved game that names a bot
 * the lobby no longer offers shows it as a fourth, lit button until the host picks a level.
 * `name` labels the group for screen readers ("Level of Hard Bot", "Level of the bot for Bea").
 */
export function botLevelPicker(s: Seat, pick: (botId: string) => unknown, name = s.name): HTMLElement {
  const seat = withStandIn(s);
  return h('span', { class: 'seg bot-level', attrs: { role: 'group', 'aria-label': `Level of ${name}`, 'data-bot-kind': String(s.index) } },
    botChoices(seat).map(c => {
      const b = actionButton(levelWord(c.label), c.current ? 'on' : '', () => (c.current ? undefined : pick(c.id)), { title: `${c.label}: ${c.description}` });
      b.setAttribute('aria-pressed', String(c.current));
      b.setAttribute('data-bot-id', c.id);
      return b;
    }));
}

/** The level that plays (or will play) a seat; a player's seat without a chosen level has the stand-in. */
export function seatLevel(s: Seat): BotType {
  return botById(seatBotId(s));
}

/** One line in plain words about the level playing a bot seat. */
export function botDescription(s: Seat): string {
  const seat = withStandIn(s);
  return botChoices(seat).find(c => c.current)?.description ?? '';
}

/** What each level does, so the choice can be made without trying it (no hover needed). */
export function levelLegend(): HTMLElement {
  return h('div', { class: 'level-legend', attrs: { 'aria-label': 'Bot levels' } },
    h('div', { class: 'label', text: 'Bot levels' }),
    BOT_TYPES.map(b => h('div', { class: 'lvl' }, h('b', { text: b.label }), ` · ${b.description ?? ''}`)));
}

/** A player's seat shows the level of its (coming) stand-in; a bot seat is shown as the lobby shows it. */
function withStandIn(s: Seat): Seat {
  return s.kind === 'human' && s.botId === null ? { ...s, botId: seatBotId(s) } : s;
}
