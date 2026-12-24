// The notice when the free Leverage cards of a round end are handed out (RULES_CHANGES.md #63): the
// card I received, with its effect (unless my hand is now over the limit: the discard prompt shows
// it, marked "New") or the Ore I took instead (#68), and every free card that was played as soon as
// it was drawn, with whose it was.
// A card that went into another player's hand is never named. Shown in the notice strip over the
// table, which closes by itself (no tap needed).

import { PLAY_ON_DRAW_CARDS } from '../../engine/config';
import { mineBeforeOverstock, playersOverHandLimit } from '../../engine';
import { waitingMineLabel } from '../../session/mineDrop';
import type { Room } from '../../session/room';
import { CARD_NAME, CARD_TEXT, W } from '../../play/words';

const EFFECT: Record<string, (you: boolean) => string> = {
  solarFlare: () => 'every player gets 2 Power Tokens',
  mineInspection: you => `${you ? 'you take' : 'they take'} 1 Plate for each Mine in play`,
  overstockSupplies: you => `${you ? 'you place' : 'they place'} 3 board pieces before the next round`,
};

/** The notice for the move that handed out the free cards, or null (another move, or nothing to say). */
export function freeCardNotice(room: Room, me: number | null): { seat: number; text: string } | null {
  const g = room.game;
  if (!g || !g.freeCards || !room.lastEvents.some(e => e.kind === 'freeCard')) return null;
  const parts: string[] = [];
  let seat: number | null = null;
  const mine = me === null ? undefined : g.freeCards.dealt.find(d => d.player === me);
  if (mine?.card && !PLAY_ON_DRAW_CARDS.has(mine.card) && !playersOverHandLimit(g).includes(mine.player)) {
    parts.push(`Your free Leverage card: ${CARD_NAME[mine.card]}. ${CARD_TEXT[mine.card]}`);
    seat = mine.player;
  }
  // Ore instead of the free card (#68).
  if (mine && mine.card === null && mine.ore > 0) {
    parts.push(`You took ${mine.ore} Ore instead of a Leverage card.`);
    seat = mine.player;
  }
  for (const d of g.freeCards.dealt) {
    if (!d.card || !PLAY_ON_DRAW_CARDS.has(d.card)) continue;
    const who = d.player === me ? 'Your' : `${room.seats[d.player]?.name ?? `Player ${d.player + 1}`}'s`;
    parts.push(`${who} free card is ${CARD_NAME[d.card]}: ${EFFECT[d.card]?.(d.player === me) ?? 'it takes effect at once'}.`);
    // A dropped Mine goes before the pieces of the player who places first (#70).
    if (d.card === 'overstockSupplies' && mineBeforeOverstock(g) && d.player === g.turnOrder[g.activePlayerIndex]) parts.push(W.mineComesFirst(waitingMineLabel(g)));
    seat ??= d.player;
  }
  return parts.length > 0 && seat !== null ? { seat, text: parts.join(' ') } : null;
}
