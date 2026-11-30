// When the game waits for the player on this device (the turn reminder counts only then).

import { describe, it, expect } from 'vitest';
import { createGame } from '../../../engine';
import type { GameState, PlayerId } from '../../../engine/state';
import { legalFor } from '../../../play/info';
import type { Room } from '../../../session/room';
import { activeSeat } from '../../../session/room';
import { findState, playingRoom } from '../../../session/__tests__/helpers';
import type { WaitingFacts } from '../waiting';
import { waitingForMe } from '../waiting';
import { ROUND_END_PROCEDURE } from '../../../engine/config';
import { caseFinished } from '../../../play/__tests__/roundEndFixtures';

const SEATS = [{ kind: 'human' as const, name: 'Ann' }, { kind: 'human' as const, name: 'Bea' }, { kind: 'human' as const, name: 'Cy' }];

function facts(room: Room, mySeat: number | null, patch: Partial<WaitingFacts> = {}): WaitingFacts {
  return { screen: 'game', solo: false, replay: false, resume: false, autoplay: false, connection: 'online', room, mySeat, ...patch };
}

const game = createGame(7, 3);
const turn = activeSeat(game)!;
const other = ((turn + 1) % 3) as PlayerId;
const room = playingRoom(game, SEATS, 0);

describe('the game waits for this player', () => {
  it('at a round end taken together: every player with steps left, not one who has finished (#61)', () => {
    const was = ROUND_END_PROCEDURE.together;
    ROUND_END_PROCEDURE.together = true;
    try {
      // Round-end order Bea, Ann, Cy with the pointer on Ann: Bea has finished; Ann and Cy are busy.
      const g = caseFinished();
      const r = playingRoom(g, SEATS, 0);
      expect(waitingForMe(facts(r, 0))).toBe(true);
      expect(waitingForMe(facts(r, 2))).toBe(true);
      expect(waitingForMe(facts(r, 1))).toBe(false);
    } finally { ROUND_END_PROCEDURE.together = was; }
  });

  it('on their turn in an online game', () => {
    expect(waitingForMe(facts(room, turn))).toBe(true);
  });

  it('not when it is someone else\'s turn and they owe nothing', () => {
    expect(legalFor(game, other)).toEqual([]);
    expect(waitingForMe(facts(room, other))).toBe(false);
  });

  it('when they owe an off-turn decision (operate or skip a factory)', () => {
    const g: GameState = findState(3, s => s.pendingFactoryOps.some(e => e.ownerId !== activeSeat(s)));
    const owner = g.pendingFactoryOps.find(e => e.ownerId !== activeSeat(g))!.ownerId;
    expect(owner).not.toBe(activeSeat(g));
    expect(waitingForMe(facts(playingRoom(g, SEATS, 0), owner))).toBe(true);
  });

  it('never in a solo game, the replay viewer, the resume screen or the lobby', () => {
    expect(waitingForMe(facts(room, turn, { solo: true }))).toBe(false);
    expect(waitingForMe(facts(room, turn, { replay: true }))).toBe(false);
    expect(waitingForMe(facts(room, turn, { resume: true }))).toBe(false);
    expect(waitingForMe(facts(room, turn, { screen: 'lobby' }))).toBe(false);
    expect(waitingForMe(facts({ ...room, hold: true }, turn))).toBe(false);
    expect(waitingForMe(facts({ ...room, phase: 'lobby' }, turn))).toBe(false);
  });

  it('never for a visitor without a seat', () => {
    expect(waitingForMe(facts(room, null))).toBe(false);
  });

  it('not while "Autoplay my seat" is on or a bot plays the seat', () => {
    expect(waitingForMe(facts(room, turn, { autoplay: true }))).toBe(false);
    const seats = room.seats.map(s => s.index === turn ? { ...s, autopilot: true } : s);
    expect(waitingForMe(facts({ ...room, seats }, turn))).toBe(false);
    const bot = room.seats.map(s => s.index === turn ? { ...s, kind: 'bot' as const } : s);
    expect(waitingForMe(facts({ ...room, seats: bot }, turn))).toBe(false);
  });

  it('not at game over', () => {
    expect(waitingForMe(facts({ ...room, game: { ...game, gameOver: true } }, turn))).toBe(false);
    expect(waitingForMe(facts({ ...room, phase: 'finished' }, turn))).toBe(false);
  });

  it('not once the host has closed this device\'s connection, but still while reconnecting', () => {
    expect(waitingForMe(facts(room, turn, { connection: 'closed' }))).toBe(false);
    expect(waitingForMe(facts(room, turn, { connection: 'reconnecting' }))).toBe(true);
  });
});
