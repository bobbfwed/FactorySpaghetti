// Words and small decisions of the chat panel, kept apart from the DOM so they are tested in Vitest.

import type { ChatEntry, Room } from '../../session/room';
import { COLORS } from '../icons';
import { mixHex } from '../../table/materialColors';

/** The unread count as the badge shows it: "9+" above 9, nothing for 0. */
export function badgeText(n: number): string {
  return n <= 0 ? '' : n > 9 ? '9+' : String(n);
}

/** The chat button's label for screen readers, with the unread count. */
export function chatButtonLabel(unread: number, muted: boolean, open: boolean): string {
  if (open) return 'Close the chat';
  if (muted) return 'Chat (muted)';
  return unread > 0 ? `Chat, ${unread} unread ${unread === 1 ? 'message' : 'messages'}` : 'Chat';
}

/** The local time of a message as HH:MM. */
export function chatTime(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** A message's text for the toast: cut to about 80 characters (by code point), with an ellipsis. */
export function toastText(text: string, max = 80): string {
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : text;
}

/** Whether `e` shares the name line of the message before it: the same sender, within a minute. */
export function sharesNameLine(prev: ChatEntry | undefined, e: ChatEntry): boolean {
  return !!prev && prev.seat === e.seat && prev.name === e.name && e.at - prev.at >= 0 && e.at - prev.at < 60_000;
}

/**
 * The colour of a sender's name: the seat's player colour (as on the seats and chips), lightened
 * so it stays readable on the dark panel; null for a visitor without a seat (neutral text colour).
 */
export function senderColor(room: Room | null, e: ChatEntry): string | null {
  if (e.seat === null) return null;
  const seat = room?.seats[e.seat];
  return seat ? mixHex(COLORS[seat.color], '#ffffff', 0.3) : null;
}

/** Said in the chat when a message was refused by the local rate limit. */
export const TOO_FAST_TEXT = 'You are sending messages too quickly.';

/** Said in the chat when the host refused a message for another reason. */
export const NOT_SENT_TEXT = 'Your message was not sent.';
