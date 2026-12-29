// The spoken lines other than the introduction's captions: fixed sentences, never a player's name
// (the clips are recorded once). Small, so the game screens can carry it; the whole catalogue with
// the introduction (lines.ts) is for the tests and the clip generator.

import type { CardType } from '../../engine/config';
import { CARD_NAME } from '../../session/describe';
import { cardLineId, type VoiceKind } from './kinds';

export interface VoiceLine {
  readonly id: string;
  readonly text: string;
  readonly kind: VoiceKind;
  /** The text with the voice's pauses in it, in seconds: "With Ore, {0.4}2." (intro/pauses.ts), when it has any. */
  readonly say?: string;
  /** Words whose time in the clip is wanted (the pictures that follow the voice). */
  readonly cues?: readonly string[];
}

/**
 * The Leverage cards that can be played on another player: they take something of theirs. Net
 * Surplus Sell-Off takes Power Tokens, Asset Forfeiture the Plates in their output buffers, and Sink
 * Hole the belts lying on the piece it removes. The other cards only touch the player who plays them,
 * the bank, unclaimed pieces, or everyone alike (Solar Flare).
 */
export const CARDS_PLAYED_ON_YOU: readonly CardType[] = ['netSurplusSellOff', 'assetForfeiture', 'sinkHole'];

export const FIXED_LINES: readonly VoiceLine[] = [
  // The banner of the table says "Your turn" (tableGameView.ts cues).
  { id: 'turn.yours', text: 'Your turn.', kind: 'turn' },
  // The banner of a round end taken together says "End of the round" (W.roundEndBanner).
  { id: 'round.end', text: 'End of the round.', kind: 'round' },
  { id: 'round.last', text: 'Last round.', kind: 'round' },
  { id: 'over', text: 'Game over.', kind: 'round' },
  { id: 'over.win', text: 'Game over. You win.', kind: 'round' },
  { id: 'over.shared', text: 'Game over. You share the win.', kind: 'round' },
  { id: 'wait.you', text: 'The other players are waiting for you.', kind: 'waiting' },
  // The notice of the game start (intro/gameStart.ts INTRO_YOURS_TEXT, word for word: a test checks).
  { id: 'wait.intro', text: 'The game is waiting for you to finish the introduction.', kind: 'waiting' },
  { id: 'time.ten', text: 'Ten seconds left.', kind: 'time' },
  ...CARDS_PLAYED_ON_YOU.map((card): VoiceLine => ({ id: cardLineId(card), text: `${CARD_NAME[card]} was played on you.`, kind: 'card' })),
];

const BY_ID = new Map(FIXED_LINES.map(l => [l.id, l]));

/** A fixed line by its id (undefined for an introduction caption or an unknown id). */
export function fixedLine(id: string): VoiceLine | undefined {
  return BY_ID.get(id);
}
