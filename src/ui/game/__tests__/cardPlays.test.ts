// The Leverage cards played on the game screen (cardPlaysPanel.ts): which play the panel shows,
// and the notice on the table when another player plays a card: shown once, to the others only.

import { describe, expect, it } from 'vitest';
import type { CardPlay } from '../../../session/cardPlays';
import type { Room, TableEvent } from '../../../session/room';
import { createGame } from '../../../engine';
import { NOTICE_MAX, noticeText, playNotice, shorten, shownPlay } from '../cardPlaysPanel';
import { playingRoom } from '../../../session/__tests__/helpers';

const sink: CardPlay = { seq: 12, seat: 1, card: 'sinkHole', how: 'Removed the blank tile 2 spaces to the left of the first Mine from the board. The belt on it went back to the bank (Ann\'s).' };
const emb: CardPlay = { seq: 30, seat: 0, card: 'embezzlement', how: 'Took 1 Sphere from the bank.' };
const flare: CardPlay = { seq: 31, seat: 1, card: 'solarFlare', how: 'Every player got 2 Power Tokens.' };

describe('which play the panel shows', () => {
  it('the card on top of the pile with its entry, a chosen earlier play, or the newest when the pile is empty', () => {
    expect(shownPlay([sink, emb], ['sinkHole', 'embezzlement'], null)).toEqual({ card: 'embezzlement', play: emb });
    expect(shownPlay([sink, emb], ['sinkHole', 'embezzlement'], 12)).toEqual({ card: 'sinkHole', play: sink });
    // The pile was shuffled back into the deck: the record still shows the plays.
    expect(shownPlay([sink, emb], [], null)).toEqual({ card: 'embezzlement', play: emb });
    expect(shownPlay([], [], null)).toBeNull();
  });

  it('a card on the pile without an entry (a game continued from a save link) has none', () => {
    expect(shownPlay(undefined, ['shortSale'], null)).toEqual({ card: 'shortSale', play: null });
    expect(shownPlay([sink], ['sinkHole', 'shortSale'], null)).toEqual({ card: 'shortSale', play: null });
    // A move number not in the record: the top of the pile.
    expect(shownPlay([sink], ['sinkHole'], 99)).toEqual({ card: 'sinkHole', play: sink });
  });
});

describe('the notice when a card is played', () => {
  const base = playingRoom(createGame(3, 2), [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0);
  const at = (seq: number, plays: CardPlay[], events: TableEvent[]): Room => ({ ...base, seq, cardPlays: plays, lastEvents: events });
  const prev = at(11, [], []);
  const next = at(12, [sink], [{ kind: 'cardPlayed', seat: 1, card: 'sinkHole' }]);

  it('is shown to the other players and visitors, with who played what and how', () => {
    const forAnn = playNotice(prev, next, 0, -1);
    expect(forAnn).toEqual({ seq: 12, seat: 1, text: noticeText('Bea', sink) });
    expect(forAnn!.text).toMatch(/^Bea played Sink Hole: removed the blank tile /);
    expect(Array.from(forAnn!.text).length).toBeLessThanOrEqual(NOTICE_MAX);
    expect(playNotice(prev, next, null, -1)?.seq).toBe(12);
  });

  it('is not shown to the player who played the card', () => {
    expect(playNotice(prev, next, 1, -1)).toBeNull();
  });

  it('is shown once: not again on a redraw, a reconnection or a loaded save', () => {
    expect(playNotice(next, next, 0, -1)).toBeNull(); // the same room again
    expect(playNotice(prev, next, 0, 12)).toBeNull(); // already announced
    // A later move that is no card play keeps the old entry in the record but has no event.
    expect(playNotice(next, at(13, [sink], [{ kind: 'piecePlaced', seat: 1, pieceId: 'x', building: 'blank' }]), 0, 12)).toBeNull();
    // A loaded save has no events.
    expect(playNotice(at(0, [], []), at(12, [sink], []), 0, -1)).toBeNull();
  });

  it('a card played as soon as it is bought keeps its own notice (one notice, not two)', () => {
    const bought = at(31, [emb, flare], [{ kind: 'cardBought', seat: 1, card: 'solarFlare', playedOnDraw: true }]);
    expect(playNotice(at(30, [emb], []), bought, 0, -1)).toBeNull();
  });

  it('after a run of moves, the newest play of another player', () => {
    const run = at(31, [sink, { ...emb, seat: 1, seq: 30 }], [{ kind: 'cardPlayed', seat: 1, card: 'sinkHole' }, { kind: 'cardPlayed', seat: 1, card: 'embezzlement' }]);
    expect(playNotice(prev, run, 0, -1)?.seq).toBe(30);
  });

  it('shortens long texts at a word', () => {
    expect(shorten('a b c', 10)).toBe('a b c');
    const s = shorten('word '.repeat(60), 40);
    expect(Array.from(s).length).toBeLessThanOrEqual(40);
    expect(s.endsWith('word…')).toBe(true);
  });
});
