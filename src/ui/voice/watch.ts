// The page's "Ten seconds left" watcher, made once (mount.ts) like the turn reminder, so it covers
// the 3D table and the text view alike: while a time limit runs against the player on this device,
// twice a second it looks at it and asks the voice for "Ten seconds left." when it falls to 10 s
// (the rule is tenSeconds.ts). With no such limit it has no timer running.

import type { AppController } from '../../app/controller';
import type { PlayerId } from '../../engine/state';
import { legalFor } from '../../play/info';
import { busyAtRoundEnd, seatDeadline } from '../../play/roundEnd';
import { introPending, isHumanControlled, isPaused, stepDeadlineOf, type Room } from '../../session/room';
import { checkAll, type RunningLimits, type TenSecondsMemory } from './tenSeconds';
import { pageVoice } from './voice';
import { intervalWhile, type IntervalTimers } from '../intervalWhile';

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

/** The limits the watcher looks at now: none off the game screen, under autoplay or with the room gone. */
function limitsNow(ctrl: AppController): RunningLimits {
  const room = ctrl.room;
  const s = ctrl.state;
  if (ctrl.screen !== 'game' || !room || s.autoplay || s.connection === 'closed') return {};
  return limitsAgainst(room, ctrl.mySeat);
}

/**
 * Starts the watcher; returns the way to stop it. It ticks only while a time limit runs against the
 * player on a game screen (looked at on every change of the app, and at each tick), so the start
 * menu, the lobby and a game without time limits have no timer at all.
 */
export function createTenSecondsWatch(ctrl: AppController, timers?: IntervalTimers): () => void {
  let memory: TenSecondsMemory = {};
  const tick = (): void => {
    // The voice is optional: a failure here is dropped, and the next tick looks again.
    try {
      const room = ctrl.room;
      const limits = limitsNow(ctrl);
      if (!room || Object.keys(limits).length === 0) { memory = {}; return; }
      // (While the host's clock stands still nothing will time out: the countdowns stand still, silent.)
      const r = checkAll(memory, limits, at => ctrl.msLeft(at) ?? Infinity, gameLive(room) && !ctrl.clockStopped);
      memory = r.memory;
      if (r.say) pageVoice().say('time.ten');
    } catch { memory = {}; }
  };
  const w = intervalWhile({
    subscribe: fn => ctrl.subscribe(fn),
    wanted: () => Object.keys(limitsNow(ctrl)).length > 0,
    tick,
    ms: TICK_MS,
    // A limit's full length is the time left when it is first seen: look at once.
    tickOnStart: true,
    stopped: () => { memory = {}; },
    ...(timers ? { timers } : {}),
  });
  return () => w.dispose();
}
