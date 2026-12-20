// The page's "Ten seconds left" watcher, made once (mount.ts) like the turn reminder, so it covers
// the 3D table and the text view alike: twice a second it looks at the time limits running against
// the player on this device and asks the voice for "Ten seconds left." when one falls to 10 s
// (the rule is tenSeconds.ts).

import type { AppController } from '../../app/controller';
import type { PlayerId } from '../../engine/state';
import { legalFor } from '../../play/info';
import { busyAtRoundEnd, seatDeadline } from '../../play/roundEnd';
import { introPending, isHumanControlled, isPaused, stepDeadlineOf, type Room } from '../../session/room';
import { checkAll, type RunningLimits, type TenSecondsMemory } from './tenSeconds';
import { pageVoice } from './voice';

const TICK_MS = 500;

/** The time limits running against `me` now (none for a spectator, a bot's seat, or a game not live). */
export function limitsAgainst(room: Room, me: number | null): RunningLimits {
  const g = room.game;
  if (me === null || !g || g.gameOver || room.phase !== 'playing' || !isHumanControlled(room.seats[me])) return {};
  const out: RunningLimits = {};
  const step = stepDeadlineOf(room, me);
  if (step !== null) out.step = step;
  const active = g.turnOrder[g.activePlayerIndex] ?? null;
  // An operate question put to this player on another player's turn.
  if (room.opDeadline !== null && active !== me && legalFor(g, me as PlayerId).some(a => a.type === 'OPERATE_BUILDING' || a.type === 'SKIP_FACTORY_ROLL')) {
    out.operate = room.opDeadline;
  }
  // Their round-end steps (taken together, or their own round-end turn).
  if (g.phase === 'roundEnd' && (busyAtRoundEnd(g, me) || active === me)) {
    const d = seatDeadline(room, g, me);
    if (d !== null) out.roundEnd = d;
  }
  const discard = room.discardDeadlines?.[me] ?? null;
  if (discard !== null) out.discard = discard;
  return out;
}

/** Whether the game runs now (not held for "Continue game", paused, or waiting for the introduction). */
export function gameLive(room: Room): boolean {
  return !room.hold && !isPaused(room) && !introPending(room);
}

export function createTenSecondsWatch(ctrl: AppController): () => void {
  let memory: TenSecondsMemory = {};
  const tick = (): void => {
    // The voice is optional: a failure here is dropped, and the next tick looks again.
    try {
      const room = ctrl.room;
      const s = ctrl.state;
      if (ctrl.screen !== 'game' || !room || s.autoplay || s.connection === 'closed') { memory = {}; return; }
      const limits = limitsAgainst(room, ctrl.mySeat);
      const r = checkAll(memory, limits, at => ctrl.msLeft(at) ?? Infinity, gameLive(room));
      memory = r.memory;
      if (r.say) pageVoice().say('time.ten');
    } catch { memory = {}; }
  };
  const timer = setInterval(tick, TICK_MS);
  return () => clearInterval(timer);
}
