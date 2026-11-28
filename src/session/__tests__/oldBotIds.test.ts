// Since 2026-11-28 the lobby offers three levels (Easy, Medium, Hard). A room or save from before
// may name a bot it no longer offers (a play style such as the Planner, or Random Bot): the host
// keeps playing that seat with that very bot, never with another one.

import { describe, expect, it } from 'vitest';
import { applyAction } from '../../engine';
import type { PlayerId } from '../../engine/state';
import { BOT_TYPES, SIM_ONLY_BOTS, botById } from '../../bots/registry';
import { STYLE_BOTS } from '../../bots/styles/profiles';
import { chooseAction as randomBot } from '../../bots/randomBot';
import { HostSession } from '../hostSession';
import { STAND_IN_BOT, activeSeat } from '../room';
import { ManualScheduler, findState, playingRoom } from './helpers';

const planner = STYLE_BOTS.find(b => b.style.id === 'planner')!.fn;
const medium = botById('medium').fn;

describe('bots the lobby no longer offers', () => {
  it('every older id still resolves to its own bot', () => {
    for (const { style, fn } of STYLE_BOTS) expect(botById(style.id).fn, style.id).toBe(fn);
    expect(botById('random').fn).toBe(randomBot);
    expect(botById('greedy').label).toBe('Hard Bot');
    expect(botById('greedy-classic').id).toBe('greedy-classic');
    for (const b of SIM_ONLY_BOTS) expect(BOT_TYPES.some(t => t.id === b.id), b.id).toBe(false);
  });

  it('a saved room that names the Planner keeps playing that seat with the Planner', () => {
    // A position where seat 1 places a piece and the Planner would not do what the Medium Bot does.
    const game = findState(3, g => g.phase === 'placePiece' && activeSeat(g) === 1 && g.pendingFactoryOps.length === 0 &&
      JSON.stringify(planner(g, 1 as PlayerId)) !== JSON.stringify(medium(g, 1 as PlayerId)));
    const room = playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'bot', name: 'Planner' }, { kind: 'bot', name: 'Random Bot' }], 0,
      { awayPolicy: 'wait', botSpeed: 'normal' });
    room.seats[1] = { ...room.seats[1]!, botId: 'planner' };
    room.seats[2] = { ...room.seats[2]!, botId: 'random' };
    const sched = new ManualScheduler();
    const host = new HostSession({ code: 'ROOMA', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room, mode: 'takeover', hostSeat: 0, scheduler: sched });
    sched.runUntil(() => host.room.seq > room.seq);
    expect(host.room.seq).toBe(room.seq + 1);
    const want = applyAction(game, planner(game, 1 as PlayerId));
    expect(want.ok).toBe(true);
    if (want.ok) expect(host.room.game).toEqual(want.state);
    expect(host.room.seats[1]!.botId).toBe('planner');
    host.dispose();
  });

  it('the stand-in for an away player is the Medium Bot', () => {
    expect(STAND_IN_BOT).toBe('medium');
    expect(botById(STAND_IN_BOT).label).toBe('Medium Bot');
  });
});
