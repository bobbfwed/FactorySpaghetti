// Which spoken lines a change of the game brings, for the player on this device: the same rules for
// the 3D table (tableGameView.ts, when the picture reaches the move) and the text view (gameView.ts,
// when the room arrives). Pure apart from its own small memory (each event is spoken once).
//
// - Game over: "Game over." with "You win." or "You share the win." for this device's player (a
//   spectator or a player who lost hears "Game over.").
// - "Your turn." when the turn passes to this player; "End of the round." instead when their
//   round-end steps begin (a round end taken together starts, or their own round-end turn).
// - "Last round." when the last round begins (the text view; the table says it with its banner).
// - "<Card> was played on you." when another player's Leverage card took something of this player's
//   (decided only for a single move: the room one move after the one before).
// - "The other players are waiting for you." once per round end, when this player is the only
//   person who has not finished the round-end steps and at least one other person plays.
// Only for a seat its person plays: nothing but the game over for a bot, autoplay or a spectator.

import type { GameState, PlayerId } from '../../engine/state';
import { togetherActive } from '../../engine/rules/roundEndTogether';
import { buildingOwner } from '../../engine/rules/ownership';
import { roundEndFacts } from '../../play/roundEnd';
import { isHumanControlled, type Room } from '../../session/room';
import { togetherStarts } from '../game/roundEndLive';
import { enteredLastRound } from '../game/tesseractFanfare';
import { CARDS_PLAYED_ON_YOU } from './fixedLines';
import { cardLineId } from './kinds';

export interface VoiceFacts {
  /** This device's seat, or null for a spectator. */
  readonly me: number | null;
  /** "Autoplay my seat" is on (a bot plays it). */
  readonly autoplay: boolean;
}

const activeOf = (g: GameState): PlayerId | null => g.turnOrder[g.activePlayerIndex] ?? null;

/**
 * Whether the 3D table plays a sound-effect cue with this line (tableGameView.ts cues: 'turn' with
 * "Your turn." and "End of the round.", 'over' with the game-over lines): the line then starts a
 * moment after the cue.
 */
export function cuedLine(id: string): boolean {
  return id === 'turn.yours' || id === 'round.end' || id === 'over' || id.startsWith('over.');
}

/** The game-over line for this device's player. */
export function overLine(g: GameState, me: number | null): string {
  if (me === null) return 'over';
  if (g.winner === me) return 'over.win';
  if (g.winner === null && g.tiedWinners.includes(me as PlayerId)) return 'over.shared';
  return 'over';
}

/** Plates in the output buffers of `me`'s buildings. */
function platesOf(g: GameState, me: number): number {
  let n = 0;
  for (const p of g.board) if (p.output && buildingOwner(p) === me) n += p.output.slots.filter(s => s === 'plate').length;
  return n;
}

/** Whether another player's card (played between a and b) took something of `me`'s. */
function tookFrom(card: string, a: GameState, b: GameState, me: number): boolean {
  if (card === 'netSurplusSellOff') return (b.players[me]?.powerTokens ?? 0) < (a.players[me]?.powerTokens ?? 0);
  if (card === 'assetForfeiture') return platesOf(b, me) < platesOf(a, me);
  if (card === 'sinkHole') return b.belts.filter(x => x.ownerId === me).length < a.belts.filter(x => x.ownerId === me).length;
  return false;
}

/** This player is the only person left in a round end taken together, and another person plays. */
export function lastPersonAtRoundEnd(room: Room, me: number): boolean {
  const g = room.game;
  if (!g || g.gameOver || !togetherActive(g)) return false;
  const f = roundEndFacts(g, me);
  if (!f?.mine || f.mine.finished) return false;
  const people = room.seats.filter(s => isHumanControlled(s)).map(s => s.index);
  if (people.length < 2) return false;
  return f.busy.filter(p => people.includes(p)).every(p => p === me);
}

export class GameVoiceTracker {
  private readonly lastRoundSeen = new Set<number>();
  private waitKey: string | null = null;
  private cardSeq = -1;

  /** `lastRound`: whether this screen speaks the last round from here (the table does it with its banner). */
  constructor(private readonly opts: { readonly lastRound: boolean }) {}

  /** The lines for the move from `prev` to `next` (both on screen, in that order). */
  lines(prev: Room | null, next: Room, f: VoiceFacts): string[] {
    const a = prev?.game, b = next.game;
    if (!prev || !a || !b || a.seed !== b.seed || prev.seq === next.seq) return [];
    if (!a.gameOver && b.gameOver) return [overLine(b, f.me)];
    const me = f.me;
    if (me === null || b.gameOver || f.autoplay || !isHumanControlled(next.seats[me])) return [];
    const out: string[] = [];
    if (this.opts.lastRound && enteredLastRound(a, b) && !this.lastRoundSeen.has(b.seed)) {
      this.lastRoundSeen.add(b.seed);
      out.push('round.last');
    }
    if (togetherStarts(a, b)) {
      if (b.turnOrder.includes(me as PlayerId)) out.push('round.end');
    } else if (!togetherActive(b) && activeOf(a) !== me && activeOf(b) === me) {
      out.push(b.phase === 'roundEnd' ? 'round.end' : 'turn.yours');
    }
    // Only for a single move: across several (the table catching up after the page was hidden),
    // what this player lost may have gone some other way, so nothing is said.
    if (next.seq === prev.seq + 1 && next.seq > this.cardSeq) {
      for (const e of next.lastEvents) {
        if (e.kind !== 'cardPlayed' || e.seat === me || !CARDS_PLAYED_ON_YOU.includes(e.card)) continue;
        if (!tookFrom(e.card, a, b, me)) continue;
        this.cardSeq = next.seq;
        out.push(cardLineId(e.card));
        break;
      }
    }
    if (lastPersonAtRoundEnd(next, me)) {
      const key = `${b.seed}:${b.round}`;
      if (this.waitKey !== key) { this.waitKey = key; out.push('wait.you'); }
    }
    return out;
  }
}
