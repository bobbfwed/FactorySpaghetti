// The chat panel's words and small decisions: the badge, the button label, the time, the toast
// text, shared name lines and readable sender colours.

import { describe, it, expect } from 'vitest';
import type { ChatEntry, Room } from '../../session/room';
import { SEAT_COLORS, newLobbyRoom } from '../../session/room';
import { badgeText, chatButtonLabel, chatTime, senderColor, sharesNameLine, toastText } from '../chat/chatText';

const e = (id: number, seat: number | null, at: number, name = seat === null ? 'Guest' : `P${seat}`): ChatEntry => ({ id, seat, name, text: 'hi', at });

function luminance(hex: string): number {
  const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
}
const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

describe('chat words', () => {
  it('the badge shows the count, "9+" above 9, nothing for none', () => {
    expect(badgeText(0)).toBe('');
    expect(badgeText(1)).toBe('1');
    expect(badgeText(9)).toBe('9');
    expect(badgeText(10)).toBe('9+');
  });

  it('the button label carries the unread count', () => {
    expect(chatButtonLabel(0, false, false)).toBe('Chat');
    expect(chatButtonLabel(1, false, false)).toBe('Chat, 1 unread message');
    expect(chatButtonLabel(12, false, false)).toBe('Chat, 12 unread messages');
    expect(chatButtonLabel(3, true, false)).toBe('Chat (muted)');
    expect(chatButtonLabel(3, false, true)).toBe('Close the chat');
  });

  it('the time is HH:MM', () => {
    expect(chatTime(new Date(2026, 10, 29, 9, 5).getTime())).toBe('09:05');
    expect(chatTime(new Date(2026, 10, 29, 23, 59).getTime())).toBe('23:59');
  });

  it('the toast cuts long text at about 80 characters with an ellipsis, never inside a character', () => {
    expect(toastText('short')).toBe('short');
    const long = toastText('x'.repeat(200));
    expect(long).toBe(`${'x'.repeat(79)}…`);
    const emoji = String.fromCodePoint(0x1f3ed);
    expect(Array.from(toastText(emoji.repeat(100)))).toHaveLength(80);
  });

  it('messages from one sender within a minute share a name line', () => {
    expect(sharesNameLine(undefined, e(1, 0, 0))).toBe(false);
    expect(sharesNameLine(e(1, 0, 0), e(2, 0, 59_000))).toBe(true);
    expect(sharesNameLine(e(1, 0, 0), e(2, 0, 60_000))).toBe(false);
    expect(sharesNameLine(e(1, 0, 0), e(2, 1, 1_000))).toBe(false);
    expect(sharesNameLine(e(1, null, 0, 'Cy'), e(2, null, 1_000, 'Dee'))).toBe(false);
  });

  it('sender names use the seat colour, readable on the panel; visitors the neutral colour', () => {
    const room: Room = newLobbyRoom('ROOMA', 'Ann');
    for (const [i, color] of SEAT_COLORS.entries()) {
      const c = senderColor({ ...room, seats: room.seats.map(s => (s.index === 0 ? { ...s, color } : s)) }, e(i, 0, 0))!;
      expect(contrast(c, '#141416'), color).toBeGreaterThanOrEqual(4.5);
    }
    expect(senderColor(room, e(1, null, 0))).toBeNull();
  });
});
