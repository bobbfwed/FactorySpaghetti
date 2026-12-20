// Which lines a change of the game brings for this device's player (shared by the 3D table and the
// text view): game over by result, your turn, the round end, the last round, a Leverage card played
// on you, each once; nothing for a bot's seat, autoplay or a spectator except the game over.

import { describe, expect, it } from 'vitest';
import { createGame } from '../../../engine';
import type { GameState, PlayerId } from '../../../engine/state';
import { ROUND_END_PROCEDURE } from '../../../engine/config';
import { playingRoom } from '../../../session/__tests__/helpers';
import type { Room } from '../../../session/room';
import { GameVoiceTracker, cuedLine, overLine } from '../gameEvents';

const SEATS = [{ kind: 'human' as const, name: 'Ann' }, { kind: 'human' as const, name: 'Bea' }, { kind: 'bot' as const, name: 'Cy' }];

function base(): GameState {
  const g = createGame(7, 3);
  // Seats 0 and 1 are people, seat 2 a bot; turn positions follow the seats here.
  return { ...g, phase: 'actions', activePlayerIndex: 0, turnOrder: [0, 1, 2] as PlayerId[] };
}

function room(g: GameState, seq: number, extra: Partial<Room> = {}): Room {
  return { ...playingRoom(g, SEATS, 0), seq, ...extra };
}

/** The seat of the player at turn position i. */
const at = (g: GameState, i: number): number => g.turnOrder[i]!;

describe('the lines a game change brings', () => {
  it('says "Your turn." when the turn passes to this player, and nothing to the others', () => {
    const a = base();
    const b: GameState = { ...a, activePlayerIndex: 1 };
    const me = at(a, 1);
    expect(new GameVoiceTracker({ lastRound: false }).lines(room(a, 1), room(b, 2), { me, autoplay: false })).toEqual(['turn.yours']);
    expect(new GameVoiceTracker({ lastRound: false }).lines(room(a, 1), room(b, 2), { me: at(a, 2), autoplay: false })).toEqual([]);
    // The same room again (a redraw): nothing.
    expect(new GameVoiceTracker({ lastRound: false }).lines(room(b, 2), room(b, 2), { me, autoplay: false })).toEqual([]);
    // No room on screen before (just joined or loaded): nothing.
    expect(new GameVoiceTracker({ lastRound: false }).lines(null, room(b, 2), { me, autoplay: false })).toEqual([]);
  });

  it('says nothing for a seat a bot plays or with Autoplay on', () => {
    const a = base();
    const b: GameState = { ...a, activePlayerIndex: 1 };
    const me = at(a, 1);
    expect(new GameVoiceTracker({ lastRound: false }).lines(room(a, 1), room(b, 2), { me, autoplay: true })).toEqual([]);
    const auto = room(b, 2);
    auto.seats = auto.seats.map(s => (s.index === me ? { ...s, autopilot: true } : s));
    expect(new GameVoiceTracker({ lastRound: false }).lines(room(a, 1), auto, { me, autoplay: false })).toEqual([]);
  });

  it('picks the game-over line by this player\'s result; a spectator hears "Game over."', () => {
    const a = base();
    const won: GameState = { ...a, gameOver: true, winner: 0 as PlayerId };
    expect(overLine(won, 0)).toBe('over.win');
    expect(overLine(won, 1)).toBe('over');
    expect(overLine(won, null)).toBe('over');
    const tie: GameState = { ...a, gameOver: true, winner: null, tiedWinners: [0, 1] as PlayerId[] };
    expect(overLine(tie, 1)).toBe('over.shared');
    expect(overLine(tie, 2)).toBe('over');
    expect(new GameVoiceTracker({ lastRound: false }).lines(room(a, 1), room(won, 2), { me: 0, autoplay: false })).toEqual(['over.win']);
    // Also for autoplay and a spectator: the game is over for everyone.
    expect(new GameVoiceTracker({ lastRound: false }).lines(room(a, 1), room(won, 2), { me: null, autoplay: false })).toEqual(['over']);
    expect(new GameVoiceTracker({ lastRound: false }).lines(room(a, 1), room(won, 2), { me: 1, autoplay: true })).toEqual(['over']);
  });

  it('says "End of the round." when the round end taken together starts', () => {
    if (!ROUND_END_PROCEDURE.together) return;
    const a = base();
    const b: GameState = { ...a, phase: 'roundEnd' };
    expect(new GameVoiceTracker({ lastRound: false }).lines(room(a, 1), room(b, 2), { me: at(a, 0), autoplay: false })).toContain('round.end');
  });

  it('says that a Leverage card was played on this player only when it took something of theirs, once', () => {
    const a = base();
    const victim = at(a, 1), player = at(a, 0);
    const players = a.players.map((p, i) => (i === victim ? { ...p, powerTokens: 5 } : p));
    const a2: GameState = { ...a, players };
    const b: GameState = { ...a2, players: a2.players.map((p, i) => (i === victim ? { ...p, powerTokens: 2 } : p)) };
    const events: Room['lastEvents'] = [{ kind: 'cardPlayed', seat: player, card: 'netSurplusSellOff' }];
    const t = new GameVoiceTracker({ lastRound: false });
    expect(t.lines(room(a2, 1), room(b, 2, { lastEvents: events }), { me: victim, autoplay: false })).toEqual(['card.net-surplus-sell-off']);
    // The player who played it, and a player who lost nothing, hear nothing.
    expect(new GameVoiceTracker({ lastRound: false }).lines(room(a2, 1), room(b, 2, { lastEvents: events }), { me: player, autoplay: false })).toEqual([]);
    expect(new GameVoiceTracker({ lastRound: false }).lines(room(a2, 1), room(b, 2, { lastEvents: events }), { me: at(a, 2), autoplay: false })).toEqual([]);
    // A card that only helps its player is never "played on you".
    const solar: Room['lastEvents'] = [{ kind: 'cardPlayed', seat: player, card: 'embezzlement' }];
    expect(new GameVoiceTracker({ lastRound: false }).lines(room(a2, 1), room(b, 2, { lastEvents: solar }), { me: victim, autoplay: false })).toEqual([]);
  });

  it('says nothing about a card when the screen jumps several moves at once (the player may have spent the tokens)', () => {
    const a = base();
    const victim = at(a, 1), player = at(a, 0);
    const a2: GameState = { ...a, players: a.players.map((p, i) => (i === victim ? { ...p, powerTokens: 5 } : p)) };
    const b: GameState = { ...a2, players: a2.players.map((p, i) => (i === victim ? { ...p, powerTokens: 2 } : p)) };
    const events: Room['lastEvents'] = [{ kind: 'cardPlayed', seat: player, card: 'netSurplusSellOff' }];
    expect(new GameVoiceTracker({ lastRound: false }).lines(room(a2, 1), room(b, 4, { lastEvents: events }), { me: victim, autoplay: false })).toEqual([]);
  });

  it('says "Last round." to a player but not to a spectator (the text view; the table does the same)', () => {
    const a = base();
    const b: GameState = { ...a, stacks: a.stacks.map(s => ({ ...s, pieces: [] })) as unknown as GameState['stacks'] };
    expect(new GameVoiceTracker({ lastRound: true }).lines(room(a, 1), room(b, 2), { me: 0, autoplay: false })).toContain('round.last');
    expect(new GameVoiceTracker({ lastRound: true }).lines(room(a, 1), room(b, 2), { me: null, autoplay: false })).toEqual([]);
  });

  it('marks the lines that follow a cue on the table', () => {
    expect(cuedLine('turn.yours')).toBe(true);
    expect(cuedLine('round.end')).toBe(true);
    expect(cuedLine('over.shared')).toBe(true);
    expect(cuedLine('card.sink-hole')).toBe(false);
    expect(cuedLine('wait.you')).toBe(false);
  });
});
