// Whether the game is waiting for the player on this device: the turn reminder (turnReminder.ts)
// counts only then. Pure: everything it needs is passed in (factsOf reads it from the controller).

import type { AppController, Screen } from '../../app/controller';
import type { PlayerId } from '../../engine/state';
import type { OnlineStatus } from '../../online/onlineRoom';
import { legalFor } from '../../play/info';
import type { Room } from '../../session/room';
import { introPending, isHumanControlled } from '../../session/room';

export interface WaitingFacts {
  screen: Screen;
  solo: boolean;
  /** The replay viewer is open. */
  replay: boolean;
  /** The resume screen is open. */
  resume: boolean;
  /** "Autoplay my seat" is on. */
  autoplay: boolean;
  connection: OnlineStatus | null;
  room: Room | null;
  /** This device's seat, or null for a visitor. */
  mySeat: number | null;
}

export function factsOf(ctrl: AppController): WaitingFacts {
  const s = ctrl.state;
  return {
    screen: ctrl.screen, solo: s.solo, replay: !!s.replay, resume: !!s.resume, autoplay: s.autoplay,
    connection: s.connection, room: ctrl.room, mySeat: ctrl.mySeat,
  };
}

/**
 * An online game (not solo, not the replay viewer, the resume screen, the lobby or game over) in
 * which this device has a seat its player controls (not a visitor, not on autoplay, not played by
 * a bot) and the engine lists at least one move for that seat: their turn, or an off-turn decision
 * they owe. A game whose connection the host closed is not live any more, so it waits for no one.
 */
export function waitingForMe(f: WaitingFacts): boolean {
  if (f.screen !== 'game' || f.solo || f.replay || f.resume || f.autoplay) return false;
  if (f.connection === 'closed') return false;
  const room = f.room;
  const game = room?.game;
  if (!room || !game || room.phase !== 'playing' || room.hold || introPending(room) || game.gameOver) return false;
  if (f.mySeat === null || !isHumanControlled(room.seats[f.mySeat])) return false;
  return legalFor(game, f.mySeat as PlayerId).length > 0;
}
