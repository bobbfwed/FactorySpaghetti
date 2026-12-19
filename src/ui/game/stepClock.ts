// The countdown of the time limit for each step (Room.stepDeadline, the host's setting "Time limit
// for each step") in the turn line, beside the round-end countdown and in the same style. It shows
// whenever the limit runs, like the other countdowns: for the player whose step it is, and for
// everyone else beside whose turn it is.

import type { Child } from '../dom';
import type { Ctx } from './context';
import { activePlayer } from './context';
import { countdownText } from './pieces';
import { stepDeadlineOf } from '../../session/room';

/** The words around the clock (the clock itself goes between prefix and suffix). */
export const STEP_CLOCK_WORDS = {
  /** My own step, on a computer: "No move for 1:12 and the game moves for you". */
  mine: { prefix: 'No move for ', suffix: ' and the game moves for you' },
  /** My own step, on a phone (the sheet is narrow): "The game moves for you in 1:12". */
  minePhone: { prefix: 'The game moves for you in ', suffix: '' },
  /** Another player's step: "The game moves for them in 1:12". */
  other: { prefix: 'The game moves for them in ', suffix: '' },
} as const;

/** The countdown of the step the game waits for now, or null when no such limit runs. */
export function stepClock(ctx: Ctx): Child {
  if (ctx.game.gameOver) return null;
  // The seat whose turn the table shows (the picture may lag the newest room by a move or two).
  const seat = activePlayer(ctx.game);
  const d = stepDeadlineOf(ctx.room, seat);
  if (d === null) return null;
  const w = seat === ctx.me ? (ctx.phone ? STEP_CLOCK_WORDS.minePhone : STEP_CLOCK_WORDS.mine) : STEP_CLOCK_WORDS.other;
  return countdownText(ctx.ctrl, d, w.prefix, 'tg-countdown', w.suffix);
}

/** The countdown beside a player's status on their seat plate ("their turn 1:12"), or null. */
export function stepClockInline(ctx: Ctx, seat: number): Child {
  if (ctx.game.gameOver || seat !== activePlayer(ctx.game)) return null;
  const d = stepDeadlineOf(ctx.room, seat);
  return d === null ? null : countdownText(ctx.ctrl, d, '', 'tg-cd-inline');
}
