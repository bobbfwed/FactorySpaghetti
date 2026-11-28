// The host's Easy / Medium / Hard buttons in a player's details during a game: for a bot seat,
// for a player's seat a bot plays, and for an away player whose seat a bot will play. Only the
// host gets the buttons; everyone else reads the level.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../../engine';
import { BOT_TYPES } from '../../../bots/registry';
import { playingRoom } from '../../../session/__tests__/helpers';
import type { Room, Seat } from '../../../session/room';
import { installFakeDom, type FakeEl } from '../../guide/__tests__/fakeDom';
import type { Ctx } from '../context';
import { initialUi } from '../context';
import { seatDetails } from '../seats';

let undo: () => void = () => undefined;
beforeAll(() => { undo = installFakeDom(); });
afterAll(() => undo());

const el = (x: unknown): FakeEl => x as FakeEl;

/** Ann (host, seat 0), Bea, and two Hard Bots; `patch` changes Bea's seat. */
function ctxFor(me: number, open: number, patch: Partial<Seat> = {}, settings: Partial<Room['settings']> = {}): { ctx: Ctx; setBotLevel: ReturnType<typeof vi.fn> } {
  const game = createGame(5, 4);
  const room = playingRoom(game, [
    { kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }, { kind: 'bot', name: 'Hard Bot' }, { kind: 'bot', name: 'Hard Bot 2' },
  ], 0, { awayPolicy: 'bot', ...settings });
  room.seats = room.seats.map(s => (s.kind === 'human' ? { ...s, connected: true } : s));
  room.seats[1] = { ...room.seats[1]!, ...patch };
  const setBotLevel = vi.fn(() => Promise.resolve(true));
  const ui = { ...initialUi(), seat: open };
  const ctx = {
    ctrl: { msLeft: () => 0, setBotLevel, mySeat: me, room }, room, game, me, view: {}, play: {}, feel: {}, busy: false, skip: () => undefined,
    upcomingOrder: null, ui, phone: true, landscape: false, redraw: () => undefined, camera: {},
  } as unknown as Ctx;
  return { ctx, setBotLevel };
}

const levelButtons = (root: FakeEl): FakeEl[] => root.querySelectorAll('.tg-level')[0]?.querySelectorAll('button[data-bot-id]') ?? [];
const levelText = (root: FakeEl): string => root.querySelector('.tg-level-txt')?.textContent ?? '';
const click = (b: FakeEl): void => { (b as unknown as { _on: { click: (ev: unknown) => void } })._on.click({ currentTarget: b }); };

describe('the bot level in a player\'s details', () => {
  it('the host sees Easy, Medium and Hard for a bot seat, the current one lit, and a tap asks the host session', () => {
    const { ctx, setBotLevel } = ctxFor(0, 2);
    const pop = el(seatDetails(ctx));
    const buttons = levelButtons(pop);
    expect(buttons.map(b => b.textContent)).toEqual(['Easy', 'Medium', 'Hard']);
    expect(buttons.map(b => b.getAttribute('data-bot-id'))).toEqual(BOT_TYPES.map(b => b.id));
    expect(buttons.map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
    expect(buttons[2]!.classList.contains('on')).toBe(true);
    // The lobby's one-line descriptions, as the title of each button and under the sentence.
    expect(buttons.map(b => b.title)).toEqual(BOT_TYPES.map(b => `${b.label}: ${b.description}`));
    expect(levelText(pop)).toBe(`A Hard Bot plays this seat.${BOT_TYPES[2]!.description}`);
    expect(pop.querySelector('.bot-level')!.getAttribute('aria-label')).toBe('Level of Hard Bot');

    click(buttons[0]!);
    expect(setBotLevel).toHaveBeenCalledWith(2, 'easy');
    // The lit one does nothing.
    click(levelButtons(el(seatDetails(ctx)))[2]!);
    expect(setBotLevel).toHaveBeenCalledTimes(1);
  });

  it('other players read the level but get no buttons', () => {
    const { ctx } = ctxFor(1, 2);
    const pop = el(seatDetails(ctx));
    expect(levelButtons(pop)).toEqual([]);
    expect(pop.querySelector('.bot-level')).toBeNull();
    expect(levelText(pop)).toContain('A Hard Bot plays this seat.');
  });

  it('a player\'s seat a bot plays: the stand-in (Medium unless chosen) with the buttons for the host', () => {
    const removed = ctxFor(0, 1, { connected: false, awaySince: 1, autopilot: true, botId: 'medium' });
    const pop = el(seatDetails(removed.ctx));
    expect(levelText(pop)).toContain('A Medium Bot plays this seat until Bea rejoins.');
    expect(levelButtons(pop).map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
    expect(pop.querySelector('.bot-level')!.getAttribute('aria-label')).toBe('Level of the bot for Bea');
    click(levelButtons(pop)[2]!);
    expect(removed.setBotLevel).toHaveBeenCalledWith(1, 'greedy');

    const viewer = ctxFor(3, 1, { connected: false, awaySince: 1, autopilot: true, botId: 'easy' });
    const seen = el(seatDetails(viewer.ctx));
    expect(levelButtons(seen)).toEqual([]);
    expect(levelText(seen)).toContain('An Easy Bot plays this seat until Bea rejoins.');
  });

  it('an away player on the countdown: the bot that will play, changeable by the host beside Remove player', () => {
    const { ctx, setBotLevel } = ctxFor(0, 1, { connected: false, awaySince: 1, autopilot: false, botId: null });
    const pop = el(seatDetails(ctx));
    expect(levelText(pop)).toContain('A Medium Bot will play this seat if Bea does not return in time.');
    expect(levelButtons(pop).map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
    expect(pop.querySelector('[data-remove-seat="1"]')).not.toBeNull();
    click(levelButtons(pop)[0]!);
    expect(setBotLevel).toHaveBeenCalledWith(1, 'easy');
  });

  it('no level for a present player, nor for an away player the game waits for', () => {
    expect(el(seatDetails(ctxFor(0, 1).ctx)).querySelector('.tg-level')).toBeNull();
    const waits = ctxFor(0, 1, { connected: false, awaySince: 1 }, { awayPolicy: 'wait' });
    expect(el(seatDetails(waits.ctx)).querySelector('.tg-level')).toBeNull();
  });
});
