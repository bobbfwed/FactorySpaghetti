// A bot seat's name follows its kind: when the host changes the kind of a bot seat that still has
// its automatic name, the seat is renamed after the new kind with the usual numbering ("Medium Bot",
// "Medium Bot 2"); a name a person chose is never replaced. Through the in-memory transport.

import { describe, it, expect } from 'vitest';
import { BOT_TYPES } from '../../bots/registry';
import { isAutoBotName } from '../hostSession';
import { join, newLobby, settle } from './helpers';

const label = (id: string): string => BOT_TYPES.find(b => b.id === id)!.label;
const MEDIUM = label('medium');
const EASY = label('easy');

describe('a bot seat is named after its kind', () => {
  it('recognises the names the host gives bots, and nothing else', () => {
    for (const b of BOT_TYPES) {
      expect(isAutoBotName(b.label)).toBe(true);
      expect(isAutoBotName(`${b.label} 2`)).toBe(true);
      expect(isAutoBotName(` ${b.label.toLowerCase()} 12 `)).toBe(true);
    }
    for (const name of ['Ann', `${MEDIUM} 0`, `${MEDIUM} two`, `${MEDIUM}2`, `My ${MEDIUM}`, `${MEDIUM} 2 3`, '']) {
      expect(isAutoBotName(name)).toBe(false);
    }
    // Names older rooms and saves gave their bots are automatic too (renamed when the level changes).
    for (const name of ['Smart Bot', 'Smart Bot 2', 'Random Bot 3', 'Planner Bot']) expect(isAutoBotName(name), name).toBe(true);
  });

  it('in the lobby, changing a bot\'s kind renames it, with the usual numbering', async () => {
    const { host, me } = await newLobby({ settings: { playerCount: 4, botDelayMs: 0 } });
    expect((await me.setSeat(1, 'bot')).ok).toBe(true);
    expect((await me.setSeat(2, 'bot')).ok).toBe(true);
    expect(host.room.seats.slice(1, 3).map(s => s.name)).toEqual([MEDIUM, `${MEDIUM} 2`]);

    expect((await me.setSeat(2, 'bot', 'easy')).ok).toBe(true);
    expect((await me.setSeat(3, 'bot', 'easy')).ok).toBe(true);
    expect(host.room.seats.slice(1).map(s => s.name)).toEqual([MEDIUM, EASY, `${EASY} 2`]);
    expect((await me.setSeat(1, 'bot', 'easy')).ok).toBe(true);
    expect(host.room.seats[1]).toMatchObject({ botId: 'easy', name: `${EASY} 3` });
    host.dispose();
  });

  it('during a game: an automatic name follows the kind; a player\'s name is kept', async () => {
    const { host, me } = await newLobby({ settings: { playerCount: 4, botDelayMs: 0, factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait' } });
    const bea = join(host, 'Bea', 'tok-bea-0123456789');
    await settle();
    expect((await me.setSeat(2, 'bot')).ok).toBe(true);
    expect((await me.setSeat(3, 'bot')).ok).toBe(true);
    await bea.client.setReady(true);
    await me.setReady(true);
    expect((await me.start()).ok).toBe(true);
    expect(host.room.phase).toBe('playing');
    expect(host.room.seats.map(s => s.name)).toEqual(['Ann', 'Bea', MEDIUM, `${MEDIUM} 2`]);

    // Medium Bot 2 becomes an Easy Bot: renamed, and the log says so.
    expect((await me.setSeat(3, 'bot', 'easy')).ok).toBe(true);
    expect(host.room.seats[3]).toMatchObject({ kind: 'bot', botId: 'easy', name: EASY });
    expect(host.room.log.some(e => e.text === `${MEDIUM} 2 is replaced by ${EASY}.`)).toBe(true);
    // Choosing the kind it already has changes nothing.
    expect((await me.setSeat(3, 'bot', 'easy')).ok).toBe(true);
    expect(host.room.seats[3]!.name).toBe(EASY);
    // Medium Bot becomes an Easy Bot too: numbered.
    expect((await me.setSeat(2, 'bot', 'easy')).ok).toBe(true);
    expect(host.room.seats[2]!.name).toBe(`${EASY} 2`);
    // And back: Medium Bot is free again.
    expect((await me.setSeat(2, 'bot', 'medium')).ok).toBe(true);
    expect(host.room.seats[2]!.name).toBe(MEDIUM);

    // Bea leaves; the host gives her seat to a bot, then changes its kind: it stays "Bea".
    bea.clientEnd.close();
    await settle();
    expect((await me.setSeat(1, 'bot')).ok).toBe(true);
    expect(host.room.seats[1]).toMatchObject({ kind: 'bot', botId: 'medium', name: 'Bea' });
    expect((await me.setSeat(1, 'bot', 'easy')).ok).toBe(true);
    expect(host.room.seats[1]).toMatchObject({ kind: 'bot', botId: 'easy', name: 'Bea' });
    // Every client holds the same names.
    await settle();
    expect(me.room!.seats.map(s => s.name)).toEqual(host.room.seats.map(s => s.name));
    host.dispose();
  }, 30_000);
});
